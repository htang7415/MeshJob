import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { BENCH_TIME, seededRandom } from '../scripts/discover-bench.mjs';
import { db } from '../src/db.js';
import { hash } from '../src/domain.js';
import { materialFor } from '../src/materials.js';
import { makeBackup, previewBackup, restoreBackup } from '../src/portability.js';

test('backup round trips and material ID collisions preserve PDF history and references',async t=>{
  t.after(()=>db.delete());
  const random=seededRandom(15703);
  const at=new Date(BENCH_TIME).toISOString();
  for(let i=0;i<8;i++) {
    const mode=i===0?'replace':'merge';
    const revision=2+Math.floor(random()*30);
    const example=JSON.stringify({mode,i,revision});
    const pdf=async (id,revision,text,other={})=>{
      const blob=new Blob(['%PDF-1.4\n% '+text+'\n%%EOF'],{type:'application/pdf'});
      return {id,revision,type:'resume',name:'resume.pdf',label:text,text,tags:[],updatedAt:at,blob,
        hash:await hash(new Uint8Array(await blob.arrayBuffer())),...other};
    };
    const current=await pdf('resume',revision,'Imported current');
    const archived=await pdf('resume@1',1,'Imported archived',{parentId:'resume',archived:true});
    const ref=({revision,name,hash})=>({id:'resume',revision,name,hash});
    const material=row=>({resume:ref(row)});
    const url='https://boards.greenhouse.io/example/jobs/123';
    const job={id:'job',url,urls:[url],keys:[],company:'Example',title:'Engineer',sourceIds:[],firstSeenAt:at,active:true,official:true,
      manual:true,members:{},match:{score:60,skills:60,experience:60,seniority:60,domain:60,strengths:[],gaps:[],
        confidence:'High',resumeId:'resume',resumeRevision:revision,coverId:null,at}};
    const app={id:'app',jobId:job.id,company:job.company,title:job.title,url,createdAt:at,updatedAt:at,
      status:'Applied',submission:'submitted',appliedAt:at,materials:material(current),originalMaterials:material(archived),
      notes:'Preserve this note.'};
    await Promise.all(db.tables.map(table=>table.clear()));
    await db.settings.put({id:'settings',defaultResume:'resume'});
    await db.materials.bulkPut([current,archived]);
    await db.jobs.put(job);
    await db.applications.put(app);
    await db.events.put({id:'materials',at,kind:'materials',applicationId:app.id,materials:material(current)});
    const archive=await previewBackup(await makeBackup());

    await Promise.all(db.tables.map(table=>table.clear()));
    // Exercise a collision on the current PDF and, independently, on the archive key alone.
    const local=i%2?await pdf('resume',revision,'Local current'):current;
    const localArchived=await pdf('resume@1',1,'Local archived',{parentId:'resume',archived:true});
    await db.materials.bulkPut([local,localArchived]);
    await restoreBackup(archive,mode);
    const imported=await db.applications.get(app.id);
    const event=await db.events.get('materials');
    const id=imported.materials.resume.id;
    assert.equal(imported.notes,app.notes,example);
    assert.equal(id==='resume',mode==='replace',example);
    assert.equal((await db.settings.get('settings')).defaultResume,id,example);
    assert.equal((await db.jobs.get(job.id)).match.resumeId,id,example);
    assert.equal((await db.jobs.get(job.id)).match.resumeRevision,revision,example);
    for(const [reference,original] of [[imported.materials.resume,current],[event.materials.resume,current],[imported.originalMaterials.resume,archived]]) {
      assert.equal(reference.id,id,example);
      const resolved=await materialFor(reference);
      assert.equal(resolved?.hash,original.hash,example);
      assert.equal(resolved.revision,original.revision,example);
      assert.deepEqual(await resolved.blob.arrayBuffer(),await original.blob.arrayBuffer(),example);
    }
    assert.equal((await db.materials.get(id+'@1')).parentId,id,example);
    if(mode==='merge') {
      assert.equal((await db.materials.get(local.id)).hash,local.hash,example);
      assert.equal((await db.materials.get(localArchived.id)).hash,localArchived.hash,example);
    }
  }
});

test('a local current PDF cannot shadow an imported archive with the same revision',async t=>{
  t.after(()=>db.delete());
  await db.open();
  const at=new Date(BENCH_TIME).toISOString();
  const archived={id:'resume@1',parentId:'resume',archived:true,revision:1,hash:'a'.repeat(64),blob:new Blob(['imported'])};
  const local={id:'resume',revision:1,hash:'b'.repeat(64),blob:new Blob(['local'])};
  await Promise.all(db.tables.map(table=>table.clear()));
  await db.materials.add(local);
  const job={id:'job',url:'https://example.com/jobs/12',keys:[],urls:[],sourceIds:[],firstSeenAt:at};
  const app={id:'app',jobId:'job',status:'Applied',materials:{resume:{id:'resume',revision:1,name:'resume.pdf'}}};
  await restoreBackup({records:{jobs:[job],applications:[app],materials:[archived],sources:[],events:[],answers:[],settings:{}}},'merge');
  const {materials}=await db.applications.get('app');
  assert.equal(await (await materialFor(materials.resume)).blob.text(),'imported');
  assert.equal(await (await materialFor(app.materials.resume)).blob.text(),'local');
});
