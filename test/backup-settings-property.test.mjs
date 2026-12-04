import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { seededRandom } from '../scripts/discover-bench.mjs';
import { createFillPlan } from '../src/form-rules.js';
import { standardApplicationQuestions } from './fixtures/workday-application-questions.mjs';
import { db, settings } from '../src/db.js';
import { hash } from '../src/domain.js';
import { makeBackup, previewBackup, restoreBackup } from '../src/portability.js';

test('backups export an explicit decision and restore legacy or explicit preferences',async t=>{
  t.after(()=>db.delete());
  const random=seededRandom(15733);
  const factFields=standardApplicationQuestions.filter(([, , ,expected])=>expected===null)
    .map(([id,label,options])=>({id,label,options,type:'select'}));
  const assertFactsStayEmpty=async()=>assert.deepEqual(createFillPlan(factFields,{profile:(await settings()).profile}),[]);
  for(const preference of [undefined,true,false]) {
    const givenName='Candidate '+Math.floor(random()*1000);
    const profile={givenName,...(preference===undefined?{}:{autoConfirmAttestations:preference})};
    await db.settings.put({id:'settings',profile,mode:'Paused'});
    const backup=await makeBackup();
    const exported=await previewBackup(backup);
    assert.deepEqual(exported.records.settings.profile,{givenName,autoConfirmAttestations:preference??false});
    let snapshot=exported;
    if(preference===undefined) {
      const files=unzipSync(new Uint8Array(await backup.arrayBuffer()));
      const records=JSON.parse(strFromU8(files['records.json']));
      delete records.settings.profile.autoConfirmAttestations;
      files['records.json']=strToU8(JSON.stringify(records));
      const manifest=JSON.parse(strFromU8(files['manifest.json']));
      manifest.checksums['records.json']=await hash(files['records.json']);
      files['manifest.json']=strToU8(JSON.stringify(manifest));
      snapshot=await previewBackup(new Blob([zipSync(files)]));
    }
    const example=JSON.stringify({profile});
    await restoreBackup(snapshot,'replace');
    assert.deepEqual((await db.settings.get('settings')).profile,{givenName,autoConfirmAttestations:preference??true},example);
    await assertFactsStayEmpty();
    await db.settings.delete('settings');
    await restoreBackup(snapshot,'merge');
    await assertFactsStayEmpty();
    await db.settings.put({id:'settings',mode:'Paused',profile:{givenName:'Local',autoConfirmAttestations:false}});
    await restoreBackup(snapshot,'merge');
    assert.deepEqual((await db.settings.get('settings')).profile,{givenName:'Local',autoConfirmAttestations:false},example);
    await assertFactsStayEmpty();
  }
});
