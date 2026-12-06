import 'fake-indexeddb/auto';
import { test,beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db, settings, updateSettings } from '../src/db.js';
import { hash, matchesJobQuery, normalized, nowISO, preferenceDecision } from '../src/domain.js';
import { monitorSource, retainRecords, saveSnapshot, sourceFailure } from '../src/discovery.js';
import { appendEvent, applicationHistory, changeStage, channelSources, deleteApplication, findJob, levelRanges, platformJobIndex, repairBoardSlugCompanies, repairWorkdayChromeCompanies, repairWorkdayCompanies, saveApplication, trackedJobs, undoEvent } from '../src/tracker.js';
import { repairApplications151 } from '../src/application-repair.js';
import { applicationCSV, csvPreview, importApplicationCSV, makeBackup, previewBackup, restoreBackup } from '../src/portability.js';
import { addMail, classifyMail, linkMail, linkStoredMail, mailCandidates, mailEvent, parseMailText, relinkMail, syncMail } from '../src/mail.js';
import { newClaude } from '../src/intelligence.js';
import { detectSource } from '../src/sources.js';
import { analyze } from '../src/stats.js';
import { materialFor, storeMaterial, versionLabel } from '../src/materials.js';
import { candidateBatch, completeScreening } from '../src/service.js';
import { mailCorpus, mailFixtures, nvidiaConfirmation, nvidiaTitle } from './fixtures/mail.mjs';
import { beaconReposts, megazonePostings } from './fixtures/ashby-recall.mjs';
import { seededRandom } from '../scripts/discover-bench.mjs';

beforeEach(async()=>{await db.open();await Promise.all(db.tables.map(table=>table.clear()));});

test('Discover recognizes tracked jobs across posting identities, URLs and application details',()=>{
  const apps=[
    {id:'direct',jobId:'direct-job',status:'Preparing'},
    {id:'canonical',jobId:'legacy-canonical',url:'https://example.com/jobs/100/?utm_source=mail#details',status:'Applied'},
    {id:'apply',jobId:'legacy-apply',url:'https://example.com/forms/26',status:'Interview'},
    {id:'ats',jobId:'legacy-ats',url:'https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/TX/Engineer_R42/apply',status:'OA'},
    {id:'req',jobId:'legacy-req',company:'Acme, Inc.',requisition:'REQ-42',status:'Rejected'},
    {id:'title',jobId:'legacy-title',company:'Acme, Inc.',title:'Manager, Data Science',requisition:'R9',status:'Offer'}
  ];
  const jobs=[
    {id:'direct-job'},
    {id:'canonical-job',url:'https://example.com/jobs/100'},
    {id:'apply-job',url:'https://example.com/jobs/26',applyUrl:'https://example.com/forms/26/'},
    {id:'ats-job',url:'https://acme.wd5.myworkdayjobs.com/Careers/job/TX/Engineer_R42'},
    {id:'req-job',company:'ACME Inc',requisition:'req 42',title:'Updated title'},
    {id:'title-job',company:'Acme Inc',title:'Manager – Data Science'},
    {id:'other-job',company:'Acme Inc',title:'Manager – Data Science',requisition:'R10'},
    {id:'different-employer',company:'Another company',requisition:'REQ-42'}
  ];
  const tracked=trackedJobs(jobs,apps);
  assert.deepEqual(jobs.map(job=>tracked.get(job.id)?.id),[...apps.map(app=>app.id),undefined,undefined]);
});

test('1.5.1 repairs only automatically rejected applications with misread receipts',async()=>{
  const at='2026-11-20T12:00:00Z', received='2026-11-21T12:00:00Z', after='2026-11-22T12:00:00Z';
  const confirmation='Thank you for taking the time to submit your application. If the job moves to an inactive state, that means you were not selected.';
  for(const [id,source] of [['rules','rules'],['ai','ai'],['manual-stage','rules'],['manual-mail','user'],['actual-rejection','rules'],['mixed','rules'],['undone','rules']]) {
    const {application}=await saveApplication({company:'Microsoft',title:id,url:'https://example.org/jobs/'+id},{submittedAt:at});
    const {id:appId}=application;
    const falseId='gmail:'+id;
    await appendEvent({...mailEvent({id,subject:'Your application',text:id==='actual-rejection'?'Unfortunately, you were not selected.':confirmation,at:received},
      {category:'rejection',confidence:'High',urgent:false},application,null,false,{source}),notice:true});
    if(id==='manual-stage') await changeStage(appId,'Rejected',after);
    if(id==='mixed') await appendEvent({id:'gmail:genuine',messageId:'genuine',kind:'email',category:'rejection',
      stage:'Rejected',source:'rules',applicationId:appId,subject:'Your application',excerpt:'You were not selected.',at:after});
    if(id==='undone') await undoEvent(falseId);
    assert.equal((await db.applications.get(appId)).status,id==='undone'?'Applied':'Rejected');
  }
  assert.equal(await repairApplications151(),2);
  for(const event of await db.events.where('messageId').notEqual('').toArray()) {
    const fixed=['rules','ai'].includes(event.messageId);
    const app=await db.applications.get(event.applicationId);
    assert.equal(event.kind,fixed?'email-confirmation':'email',event.id);
    assert.equal(event.category,fixed?'confirmation':'rejection',event.id);
    assert.equal(app.status,fixed||event.messageId==='undone'?'Applied':'Rejected',event.id);
    if(fixed) {
      assert.equal(event.notice,false);
      assert.equal(app.submission,'confirmed');
      assert.equal(app.appliedAt,at);
    }
  }
  assert.equal(await repairApplications151(),0);
});

test('1.5.1 repairs captured chrome per field and preserves manual details',async()=>{
  const junk={company:'Build your Career at Tesla',title:'Tesla homepageCareersSkip to main content'};
  const capture=async(id,{signal=true}={})=>{
    const {application}=await saveApplication({...junk,url:'https://www.tesla.com/careers/search/job/'+id});
    if(signal) await appendEvent({id:'submit:'+id,kind:'needs-check',url:application.url,applicationId:application.id});
    return application;
  };
  const recovered=await capture('recovered');
  await appendEvent({id:'gmail:tesla',messageId:'tesla',kind:'email-confirmation',category:'confirmation',stage:'Applied',
    applicationId:recovered.id,subject:'Application received: Software Engineer, Autopilot'});
  const cleared=await capture('cleared');
  const editedTitle=await capture('edited-title');
  const editedCompany=await capture('edited-company');
  const standalone=await capture('standalone',{signal:false});
  await saveApplication({...editedTitle,title:'My homepage migration role'},{existingId:editedTitle.id});
  await saveApplication({...editedCompany,company:'Careers at a partner'},{existingId:editedCompany.id});
  assert.equal(await repairApplications151(),4);
  const fields=async(id)=>{const {company,title}=await db.applications.get(id);return {company,title};};
  assert.deepEqual(await fields(recovered.id),{company:'Tesla',title:'Software Engineer, Autopilot'});
  assert.deepEqual(await fields(cleared.id),{company:'Tesla',title:''});
  assert.deepEqual(await fields(editedTitle.id),{company:'Tesla',title:'My homepage migration role'});
  assert.deepEqual(await fields(editedCompany.id),{company:'Careers at a partner',title:''});
  assert.deepEqual(await fields(standalone.id),junk);
  await previewBackup(await makeBackup());
  assert.equal(await repairApplications151(),0);
});

const fixtureJob={company:'Acme Health',title:'Clinical Coordinator',url:'https://jobs.example.com/careers/1234',requisition:'REQ-1234'};
const fixtureMail={
  id:'m1',threadId:'thread1',at:'2026-11-20T12:00:00Z',subject:'Acme Health Clinical Coordinator · Application received',
  snippet:'Thanks for applying to the Clinical Coordinator position at Acme Health. REQ-1234',from:'jobs@acmehealth.example.com',unread:true
};
const source={...detectSource('https://job-boards.greenhouse.io/example'),name:'Example'};
function row(id,title='Data analyst') {const key=source.id+':'+id;return {key,keys:[key],externalId:String(id),url:source.url+'/jobs/'+id,company:source.name,title,official:true};}
function officialRow(id) {
  const key='official-career:amd:'+id;
  return {...row(id),key,keys:[key],url:'https://careers.amd.com/careers-home/jobs/'+id,company:'AMD'};
}

test('a board keeps US jobs and tracked foreign jobs, and stops refreshing unprotected foreign jobs',async()=>{
  await db.sources.add(source);
  const us={...row(1),location:'Denver CO'}, foreign={...row(2),location:'Toronto, ON'};
  const [{job}]=await saveSnapshot(source,{items:[us,foreign]},0);
  assert.deepEqual((await db.jobs.toArray()).map(item=>item.location),['Denver CO']);
  const {application}=await saveApplication(null,{jobId:job.id});
  const untracked={...row(3),location:'New York, NY'};
  const [{job:prior}]=await saveSnapshot(source,{items:[untracked],partial:true},0);
  await db.runtime.add({id:'candidate:'+prior.id,sourceId:source.id,jobId:prior.id,kind:'candidate'});
  const updated=await saveSnapshot(source,{items:[{...us,location:'Toronto, ON',title:'Updated analyst'},foreign,
    {...untracked,countries:['Canada'],title:'Foreign analyst'}],partial:true},0);
  assert.deepEqual(updated.map(row=>row.job.id),[application.jobId]);
  assert.equal((await db.jobs.get(job.id)).title,'Updated analyst');
  assert.equal((await db.jobs.get(job.id)).location,'Toronto, ON');
  assert.equal((await db.jobs.get(job.id)).active,true);
  assert.equal((await db.jobs.get(prior.id)).active,false);
  assert.equal((await db.jobs.get(prior.id)).title,prior.title);
  assert.equal(await db.runtime.get('candidate:'+prior.id),undefined);
});

test('daily retention deletes foreign jobs and protects hidden and applied jobs',async()=>{
  const base={...row(1),location:'London, UK',active:true,firstSeenAt:nowISO()};
  await db.jobs.bulkAdd([{...base,id:'expired'},{...base,id:'hidden',hidden:true},{...base,id:'applied'}]);
  await saveApplication(null,{jobId:'applied',submittedAt:nowISO()});
  await retainRecords(await settings(),null);
  assert.deepEqual(await db.jobs.toCollection().primaryKeys(),['applied','hidden']);
});

test('indexed platform fallback finds the first legacy job and reads its current record',async()=>{
  const item=officialRow(1), url='https://careers.amd.com/jobs/1';
  const legacy={keys:['legacy:1'],url,urls:[url]};
  await db.jobs.bulkAdd([{...legacy,id:'z-last'},{...legacy,id:'a-first'}]);
  const index=await platformJobIndex();
  await db.jobs.update('a-first',{title:'Updated title'});
  const original=await findJob(item.keys,[item.url]);
  assert.equal(original.id,'a-first');
  assert.equal(original.title,'Updated title');
  assert.deepEqual(await findJob(item.keys,[item.url],{platformIndex:()=>index}),original);
});

test('a snapshot with many platform misses scans the jobs table once',async t=>{
  await db.sources.add(source);
  await db.jobs.bulkAdd(Array.from({length:1000},(_,i)=>({...row(i),id:'unrelated:'+i})));
  const items=Array.from({length:200},(_,i)=>officialRow(i+1));
  const scan=t.mock.method(db.jobs,'toCollection');
  const saved=await saveSnapshot(source,{items},0);
  assert.equal(scan.mock.callCount(),1);
  assert.equal(saved.length,items.length);
  assert.ok(saved.every(result=>result.newJob));
});

test('snapshot platform fallback updates legacy and newly inserted jobs in place',async()=>{
  await db.sources.add(source);
  const first=officialRow(1), second=officialRow(2);
  const url='https://careers.amd.com/jobs/1';
  await db.jobs.add({id:'legacy',keys:['legacy:1'],url,urls:[url],title:'Old title'});
  const alias={...second,key:'legacy:2',keys:['legacy:2'],url:'https://careers.amd.com/jobs/2'};
  const saved=await saveSnapshot(source,{items:[first,alias,second]},0);
  assert.deepEqual(saved.map(result=>result.newJob),[false,true,false]);
  assert.equal(await db.jobs.count(),2);
  assert.equal(saved[2].job.id,saved[1].job.id);
  const legacy=await db.jobs.get('legacy');
  assert.equal(legacy.title,first.title);
  assert.equal(legacy.members[source.id].key,first.key);
  assert.deepEqual(legacy.keys,['legacy:1',first.key]);
});

test('Amazon status instructions leave an existing application unverified',async()=>{
  const {application}=await saveApplication({company:'Amazon',title:'Software Dev Engineer',
    url:'https://www.amazon.jobs/en/jobs/90000132/software-dev-engineer'},{stage:'Preparing'});
  const {event}=await addMail(`From: Amazon Recruiting Team <recruiting@example.invalid>
Subject: Application confirmation for Software Dev Engineer

Thank you for your interest in Software Dev Engineer (ID: 90000132).
If you have completed the application:
Great! You can now check the application status here.
If you are still working on the application:
You can complete it here when you're ready.`);
  assert.equal(event.applicationId,application.id);
  assert.equal(event.category,'update');
  assert.equal((await db.applications.get(application.id)).submission,'unverified');
});

test('AI screens only relevant public excerpts, checks quotations and shares the result by description',async()=>{
  const quote='Minimum five years of industry experience.';
  const visa='Work visa sponsorship inquiries are handled by the talent team.';
  const job={...row(101),id:'one',active:true,jd:quote+'\n'+visa+'\nAbout the company',jdHash:'shared',minYears:null,sponsorship:{status:'Unknown',items:[]}};
  await db.jobs.bulkAdd([job,{...job,id:'two'}]);
  let calls=0;
  const provider={readScreening:async input=>{
    calls++;
    assert.deepEqual(input,{excerpts:[quote,visa],visa:true,experience:true});
    return {visa:{status:'Not Supported',quote:'We do not provide visa sponsorship.'},experience:{years:5,quote}};
  }};
  const config={preferences:{maxYears:3,sponsorship:'Required'}};
  for(const id of ['one','two']){
    const screened=await completeScreening({...job,id},config,provider);
    assert.equal(screened.sponsorship.status,'Unknown');
    assert.equal(screened.minYears,5);
    assert.equal(screened.experienceEvidence,quote);
    assert.equal(preferenceDecision(screened,config.preferences).eligible,false);
  }
  assert.equal(calls,1);
});

test('baseline, complete diff, failures, reopening and lifecycle commit gate',async()=>{
  await db.sources.add(source);
  const older=new Date(Date.now()-4*60_000).toISOString();
  await saveSnapshot(source,{items:[row(1)]},0,older);
  assert.equal((await db.jobs.toArray())[0].lastAbsentAt,null);
  await saveSnapshot(source,{items:[row(1),row(2)]},0);
  const newJob=(await db.jobs.toArray()).find(job=>job.externalId==='2');
  assert.ok(newJob.lastAbsentAt);
  assert.equal(newJob.repost,false,'separate postings that are both live are independently actionable');
  await sourceFailure(source,new Error('HTTP 500'),0,nowISO());
  assert.equal((await db.jobs.get(newJob.id)).active,true);
  const afterError=(await db.sources.get(source.id));
  assert.ok(afterError.lastCompleteAt);assert.equal(afterError.error,'HTTP 500');
  await saveSnapshot(source,{items:[row(1),row(3)]},0);
  assert.equal((await db.jobs.get(newJob.id)).active,false);
  assert.equal((await db.jobs.filter(job=>job.externalId==='3').first()).lastAbsentAt,null);
  await saveSnapshot(source,{items:[row(1),row(2,'Chief Scientist'),row(3)]},0);
  assert.equal((await db.jobs.get(newJob.id)).identityReview,true);
  assert.ok((await db.jobs.get(newJob.id)).reopenedAt);
  await updateSettings({mode:'Finished',generation:1});
  assert.equal(await saveSnapshot(source,{items:[]},0),null);
  assert.equal((await db.jobs.get(newJob.id)).active,true);
});
test('a new board adds no backlog and a same-role relisting is a repost',async()=>{
  await db.sources.add(source);
  const old=new Date(Date.now()-4*60_000).toISOString();
  await saveSnapshot(source,{items:[row(1,'Engineer'),row(2,'Designer')]},0,old);
  const {freshness}=await import('../src/domain.js');
  const later=Date.now()+25*3600_000;
  assert.ok((await db.jobs.toArray()).every(job=>freshness(job,24,later)==='older'&&freshness(job,24)==='unknown'));
  await saveSnapshot(source,{items:[row(2,'Designer'),row(3,'Engineer')]},0);
  await saveSnapshot(source,{items:[row(2,'Designer'),row(3,'Engineer'),row(4,'Analyst')]},0);
  const jobs=await db.jobs.toArray();
  assert.equal(jobs.find(job=>job.externalId==='3').repost,true);
  const fresh=jobs.find(job=>job.externalId==='4');
  assert.equal(fresh.repost,false);assert.equal(freshness(fresh,24),'detected');
});
test('a legacy Beacon AI board stores reposts under their new Ashby IDs and preserves the old closed records',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-06T00:20:00Z')});
  await updateSettings({preferences:{titles:['Software Engineer']}});
  const board={...detectSource('https://jobs.ashbyhq.com/beaconai'),auto:true,etag:'W/"beacon"',
    matchedAt:'2026-12-01T00:03:52.871Z',lastCompleteAt:'2026-12-05T23:34:23.217Z',fetched:false};
  const closed=beaconReposts.map(({oldId,closedAt,posting})=>{
    const key=board.id+':'+oldId, url=board.url+'/'+oldId;
    return {id:oldId,key,keys:[key],url,urls:[url],title:posting.title,location:posting.location,active:false,closedAt,
      sourceIds:[board.id],members:{[board.id]:{key,official:true,active:false}}};
  });
  await db.sources.add(board);
  await db.jobs.bulkAdd(closed);
  const fetcher=t.mock.fn(async (url,{etag,modified})=>{
    assert.equal(url,board.endpoint);
    assert.equal(etag,undefined);
    assert.equal(modified,undefined);
    return Response.json({jobs:beaconReposts.map(row=>row.posting)},{headers:{etag:board.etag}});
  });
  assert.equal(await monitorSource(board,{generation:0,fetcher}),beaconReposts.length);
  assert.equal(fetcher.mock.callCount(),1);
  for(const job of closed) assert.deepEqual(await db.jobs.get(job.id),job);
  const active=await db.jobs.where('sourceIds').equals(board.id).filter(job=>job.active).toArray();
  assert.deepEqual(active.map(job=>job.externalId).sort(),beaconReposts.map(({posting})=>posting.jobUrl.split('/').at(-1)).sort());
  assert.ok(active.every(job=>job.repost&&job.members[board.id].active));
  assert.equal((await db.sources.get(board.id)).lastFullAt,nowISO());
});
test('repeated Ashby 304s cannot reset the six-hour deadline for a full read',async t=>{
  const start=Date.parse('2026-12-03T20:00:00Z'), minute=60_000;
  t.mock.timers.enable({apis:['Date'],now:start});
  await updateSettings({preferences:{titles:['Full Stack Engineer','AI FDE']}});
  const board={...detectSource('https://jobs.ashbyhq.com/megazone'),auto:true,matchedAt:'2026-11-25T17:25:21.156Z'};
  await db.sources.add(board);
  const validators={etag:'W/"same"','last-modified':'Thu, 03 Dec 2026 20:00:00 GMT'};
  const requests=[];
  t.mock.method(globalThis,'fetch',async (url,{headers})=>{
    assert.equal(url,board.endpoint);
    const sent=[headers['If-None-Match'],headers['If-Modified-Since']];
    requests.push(sent);
    if(sent.some(Boolean)) return new Response(null,{status:304,headers:validators});
    const jobs=Date.now()===start?megazonePostings.slice(0,1):megazonePostings;
    return Response.json({jobs},{headers:validators});
  });
  const check=async()=>monitorSource(await db.sources.get(board.id),{generation:0});
  assert.equal(await check(),1);
  const firstFullAt=nowISO();
  for(const minutes of [30,345]) {
    t.mock.timers.setTime(start+minutes*minute);
    assert.equal(await check(),0);
    const saved=await db.sources.get(board.id);
    assert.equal(saved.lastCompleteAt,nowISO());
    assert.equal(saved.lastFullAt,firstFullAt);
    assert.equal(saved.nextAt,start+Math.min(minutes+30,360)*minute);
    assert.equal(await db.jobs.count(),1);
  }
  t.mock.timers.setTime(start+360*minute);
  assert.equal(await check(),2);
  assert.deepEqual(requests,[[undefined,undefined],[validators.etag,validators['last-modified']],
    [validators.etag,validators['last-modified']],[undefined,undefined]]);
  assert.equal((await db.sources.get(board.id)).lastFullAt,nowISO());
  const added=await db.jobs.filter(job=>job.url===megazonePostings[1].jobUrl).first();
  assert.equal(added.active,true);
  assert.equal(added.repost,false);
});
test('repost flags match the pairwise rule across randomized board snapshots',async t=>{
  const at=Date.now(), day=86_400_000;
  t.mock.method(Date,'now',()=>at);
  const ago=days=>new Date(at-days*day).toISOString();
  const random=seededRandom(42);
  const pick=values=>values[Math.floor(random()*values.length)];
  const neighbor=detectSource('https://job-boards.greenhouse.io/neighbor');
  await db.sources.bulkAdd([source,neighbor]);

  for(const hasBaseline of [false,true]) for(const partial of [false,true]) for(const since of [undefined,ago(4)]) {
    await db.jobs.clear();
    const lastCompleteAt=hasBaseline?ago(0.01):null;
    await db.sources.update(source.id,{lastCompleteAt});
    const items=[], previous=[];
    const addPrevious=(item,{board=source,active=true,official=true,closedAt=null,otherMember=false}={})=>{
      const members={[board.id]:{key:item.key,active,official}};
      if(otherMember) members[neighbor.id]={key:'neighbor:'+item.key,active:!active,official:true};
      previous.push({...item,id:item.key,urls:[item.url],sourceIds:Object.keys(members),members,active,official,closedAt,repost:true});
    };
    const item=(id,fields)=>({...row(id,'Data Analyst'),location:'Austin, TX',countries:['United States'],postedAfter:ago(2),...fields});
    // Isolate eligibility and requisition edge cases so another match cannot hide a mismatch.
    for(const [label,prior,next,membership] of [
      ['same requisition',{requisition:'REQ-42'},{requisition:'req 42'}],
      ['different requisition',{requisition:'REQ-42'},{requisition:'REQ-43'}],
      ['missing old requisition',{}, {requisition:'REQ-43'}],
      ['missing new requisition',{requisition:'REQ-42'},{}],
      ['recent close',{},{},{active:false,closedAt:ago(29)}],
      ['at cutoff',{},{},{active:false,closedAt:ago(30)}],
      ['older close',{},{},{active:false,closedAt:ago(31)}],
      ['covered',{postedAfter:ago(3)},{}],
      ['uncovered',{postedAfter:ago(3.1)},{}],
      ['undated',{postedAfter:null},{}],
      ['unofficial',{},{},{official:false,otherMember:true}],
      ['other source',{},{},{board:neighbor}],
      ['listed key',{},{},{}],
      ['separator collision',{location:'West\u0000Austin'},{title:'Data Analyst separator collision\u0000West',location:'Austin'}],
      ['embedded separator',{location:'West\u0000Austin'},{location:'West\u0000Austin'}]
    ]) {
      const title='Data Analyst '+label;
      const old=item(previous.length+1,{title,...prior});
      addPrevious(old,membership);
      items.push(item(101+items.length,{title,...next}));
      if(label==='listed key') items.push(old);
    }
    const randomFields=()=>({title:pick(['Data Analyst',' DATA–ANALYST ','Staff Data Analyst','Data Engineer']),
      location:pick(['Austin, TX',' AUSTIN TX ','Boston, MA',undefined]),requisition:pick([undefined,null,'','R-1','r 1','R-2']),
      postedAfter:pick([ago(2),ago(3),ago(4),null])});
    for(let i=0;i<24;i++) {
      const old=item(30+i,randomFields());
      addPrevious(old,{board:pick([source,source,neighbor]),active:pick([true,false]),
        official:pick([true,true,false]),closedAt:pick([ago(29),ago(31),null])});
      items.push(item(140+i,randomFields()));
      if(previous.at(-1).members[source.id] && random()<0.25) items.push(old);
    }
    await db.jobs.bulkAdd(previous);

    // Reference repost check before indexing, using the original pre-read rows.
    const listedKeys=new Set(items.map(item=>item.key));
    const expected=items.map(item=>{
      const existing=previous.find(other=>other.key===item.key);
      if(existing) return existing.repost;
      return hasBaseline && previous.some(other=>{
        const member=other.members[source.id];
        return member?.official && !listedKeys.has(member.key) &&
          (member.active ? !partial && (!since || Date.parse(other.postedAfter)>=Date.parse(since)+day) : Date.parse(other.closedAt??'')>at-30*day) &&
          normalized(other.title)===normalized(item.title) && normalized(other.location)===normalized(item.location) &&
          (!other.requisition || !item.requisition || normalized(other.requisition)===normalized(item.requisition));
      });
    });
    const changed=await saveSnapshot(source,{items,partial,since},0);
    assert.deepEqual(changed.map(({item})=>item.key),items.map(item=>item.key));
    const context=`baseline=${hasBaseline}, partial=${partial}, since=${since}`;
    assert.deepEqual(changed.map(({job})=>job.repost),expected,context);
    const stored=await db.jobs.bulkGet(changed.map(({job})=>job.id));
    assert.deepEqual(stored.map(job=>job.repost),expected,context);
  }
});
test('applications record level, source and the exact resume version they used',async()=>{
  await db.sources.add(source);
  await saveSnapshot(source,{items:[row(7,'Senior Data Analyst')]},0);
  const job=(await db.jobs.toArray())[0];
  const discovered=(await saveApplication(null,{jobId:job.id})).application;
  // Found on the employer's own board: the company site, not the board's name.
  assert.equal(discovered.source,'Company site');assert.equal(discovered.seniority,'Senior');
  // Applications saved before 1.4.5 drop the board name; a list keeps its name.
  await db.sources.add({...source,id:'github:list',provider:'github',name:'SimplifyJobs New Grad',url:'https://github.com/SimplifyJobs/New-Grad-Positions/blob/dev/.github/scripts/listings.json'});
  await db.applications.bulkAdd([{...discovered,id:'old-board',jobId:'x1',source:'MeshJob · Example'},{...discovered,id:'old-list',jobId:'x2',source:'MeshJob · SimplifyJobs New Grad'},
    {...discovered,id:'old-plain',jobId:'x3',source:'MeshJob'},{...discovered,id:'manual',jobId:'x4',source:'LinkedIn'}]);
  assert.equal(await channelSources(),3);
  assert.deepEqual((await db.applications.bulkGet(['old-board','old-list','old-plain','manual'])).map(app=>app.source),['Company site','Simplify','Company site','LinkedIn']);
  await db.applications.bulkDelete(['old-board','old-list','old-plain','manual']);await db.sources.delete('github:list');
  // 1.4.6: a job whose title names several levels keeps the range; other levels stay as they are.
  await db.jobs.bulkAdd([{id:'range',title:'Senior/Staff Software Engineer',seniority:'Staff+',keys:[],urls:[]},
    {id:'single',title:'Senior Software Engineer',seniority:'Senior',keys:[],urls:[]},{id:'claude',title:'Member of Technical Staff',seniority:'Mid',keys:[],urls:[]}]);
  assert.equal(await levelRanges(),1);
  assert.deepEqual((await db.jobs.bulkGet(['range','single','claude'])).map(job=>job.seniority),['Senior–Staff+','Senior','Mid']);
  await db.jobs.bulkDelete(['range','single','claude']);
  const manual=(await saveApplication({...fixtureJob,url:'https://job-boards.greenhouse.io/acme/jobs/55',attribution:'job-boards.greenhouse.io'})).application;
  assert.equal(manual.source,'Company site');
  const {item}=await storeMaterial({file:new File(['%PDF-1.4\nA'],'resume.pdf',{type:'application/pdf'}),text:'v1',type:'resume',label:'ML resume'});
  await appendEvent({id:'m',applicationId:manual.id,kind:'materials',materials:{resume:{id:item.id,name:item.name,label:item.label,revision:1,hash:item.hash}}});
  await storeMaterial({id:item.id,file:new File(['%PDF-1.4\nB'],'resume.pdf',{type:'application/pdf'}),text:'v2',type:'resume',label:'ML resume'});
  const used=await materialFor((await db.applications.get(manual.id)).materials.resume);
  assert.equal(await used.blob.text(),'%PDF-1.4\nA');assert.equal(used.archived,true);
  assert.equal((await db.materials.get(item.id)).revision,2);
  assert.equal(versionLabel({label:'ML resume',revision:1}),'ML resume · v1');
});
test('renaming a resume keeps its PDF version and older rename references can still open',async()=>{
  const app=(await saveApplication(fixtureJob)).application;
  const pdf=content=>new File([content],'resume.pdf',{type:'application/pdf'});
  const original='%PDF-1.4\noriginal';
  const {item}=await storeMaterial({type:'resume',label:'AI Engineer',file:pdf(original),text:'Original content'});
  const ref={id:item.id,name:item.name,label:item.label,revision:item.revision,hash:item.hash};
  await appendEvent({id:'resume-use',applicationId:app.id,kind:'materials',materials:{resume:ref}});
  const renamed=await storeMaterial({id:item.id,type:'resume',label:'Applied AI Engineer'});
  assert.equal(renamed.item.label,'Applied AI Engineer');
  assert.equal(renamed.item.revision,1);
  assert.equal(await (await materialFor(ref)).blob.text(),original);
  assert.deepEqual((await db.applications.get(app.id)).materials.resume,ref);

  // The previous save path advanced the revision on a rename without archiving the PDF.
  await db.materials.update(item.id,{revision:2});
  assert.equal(await (await materialFor(ref)).blob.text(),original);
  const replaced=await storeMaterial({id:item.id,type:'resume',label:'Applied AI Engineer',file:pdf('%PDF-1.4\nreplacement'),text:'New content'});
  assert.equal(replaced.item.revision,3);
  const used=await materialFor(ref);
  assert.equal(await used.blob.text(),original);
  assert.equal(used.archived,true);
  assert.equal(await materialFor({...ref,hash:'different'}),null);
});
test('boards found by search are added automatically, skipping removed, empty and known ones',async()=>{
  const {autoAddBoards}=await import('../src/service.js');
  await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Software Engineer']}}));
  const uuid=n=>'a1b2c3d4-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
  await db.runtime.put({id:'removed:'+detectSource('https://jobs.lever.co/nope').id,kind:'removed',expiresAt:8.64e15});
  const boards=[{...detectSource('https://jobs.ashbyhq.com/rillet'),name:'Rillet'},{...detectSource('https://jobs.ashbyhq.com/acme-ai'),name:'Acme AI'},
    {...detectSource('https://jobs.ashbyhq.com/empty'),name:'Empty'},{...detectSource('https://jobs.lever.co/nope'),name:'Nope'}];
  const requested=[];
  globalThis.chrome={permissions:{contains:async()=>true}};
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    requested.push(String(url));
    const jobs=String(url).includes('/empty')?[]:[{title:'Software Engineer',jobUrl:'https://jobs.ashbyhq.com/x/'+uuid(9),publishedAt:'2026-11-27T00:00:00Z'}];
    return Response.json({jobs});
  };
  try {
    assert.equal(await autoAddBoards(boards,0,null,'Claude search'),2);
    assert.equal(await autoAddBoards(boards,0,null,'Claude search'),0);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  const added=await db.sources.toArray();
  assert.deepEqual(added.map(source=>source.name).sort(),['Acme AI','Rillet']);
  // A search lead is a current posting: the board starts at its interval.
  assert.ok(added.every(source=>source.auto&&source.enabled&&source.matchedAt&&source.addedBy==='Claude search'&&source.nextAt<=Date.now()));
  // The removed board is never fetched; the empty one is probed once and then left alone for a week.
  assert.equal(requested.filter(url=>url.includes('/empty')).length,1);
  assert.ok(!requested.some(url=>url.includes('nope')));
  assert.ok((await db.runtime.get('probe:'+detectSource('https://jobs.ashbyhq.com/empty').id)).expiresAt>Date.now()+6*86_400_000);
  // A rate limit pauses that provider for the run and is retried within the hour.
  const limited=['one','two'].map(name=>({...detectSource('https://jobs.ashbyhq.com/limited-'+name),name}));
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async url=>{requested.push(String(url));return new Response('',{status:429});};
  try {assert.equal(await autoAddBoards(limited,0),0);} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.equal(requested.filter(url=>url.includes('limited-')).length,1);
  assert.ok((await db.runtime.get('probe:'+limited[0].id)).expiresAt<=Date.now()+3_600_000);
});
test('the employer directory: lists and the bundled copy fill it, boards with recent leads are looked at first',async()=>{
  const {directoryFrom,mergeDirectory,seedDirectory,pruneDirectory}=await import('../src/directory.js');
  const uuid=n=>'a1b2c3d4-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
  const job=(url,title,company,listedAt)=>({job:{url,title,company,listedAt}});
  const {entries,due}=directoryFrom([job('https://jobs.ashbyhq.com/rillet/'+uuid(1),'Software Engineer','Rillet','2026-11-20T00:00:00.000Z'),
    job('https://jobs.ashbyhq.com/rillet/'+uuid(2),'Backend Engineer','Rillet','2026-11-26T00:00:00.000Z'),
    job('https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/NY/Accountant_R1','Accountant','Acme',null),
    job('https://careers.example.com/jobs/1','Software Engineer','Example',null)],Date.parse('2026-12-01T00:00:00Z'));
  assert.deepEqual(entries.map(entry=>[entry.provider,entry.url,entry.titles.length,entry.listedAt]),
    [['ashby','https://jobs.ashbyhq.com/rillet',2,'2026-11-26T00:00:00.000Z'],['workday','https://acme.wd5.myworkdayjobs.com/Careers',1,null]]);
  assert.deepEqual([...due],[entries[0].id],'only the board with a recent row is due soon');
  const now=Date.parse('2026-12-01T00:00:00Z'), fixed=()=>.5;
  assert.equal(await mergeDirectory(entries,0,{due,now,random:fixed}),2);
  const rillet=await db.directory.get(entries[0].id), acme=await db.directory.get(entries[1].id);
  assert.equal(rillet.state,'waiting');assert.ok(rillet.nextAt<=now+5*60_000);
  assert.equal(acme.nextAt,now+3*3_600_000,'an unrelated board waits up to 6 hours');
  // The bundled directory is merged once per build; known boards keep their state.
  const bundle={format:'meshjob.directory',version:1,built:'2026-11-28',boards:[{u:'https://jobs.ashbyhq.com/rillet',n:'Rillet',t:['Data Engineer']},
    {u:'https://job-boards.greenhouse.io/stripe',n:'Stripe',t:['Software Engineer, New Grad'],d:'2026-11-25'},{u:'https://not-a-board.example.com/',n:'X'}]};
  assert.equal(await seedDirectory(0,async()=>bundle,{now,random:fixed}),1);
  assert.equal(await seedDirectory(0,async()=>bundle,{now,random:fixed}),0,'once per build');
  const stripe=await db.directory.get(detectSource('https://job-boards.greenhouse.io/stripe').id);
  assert.equal(stripe.from,'Bundled');assert.equal(stripe.nextAt,now+15*60_000,'its lead is recent, so it is looked at within 30 minutes');
  assert.deepEqual((await db.directory.get(entries[0].id)).titles,['Data Engineer','Software Engineer','Backend Engineer']);
  // Boards no list has shown for 180 days and that never matched leave the directory.
  await db.directory.update(entries[1].id,{lastSeenAt:new Date(now-200*86_400_000).toISOString()});
  await pruneDirectory(0,now);
  assert.equal(await db.directory.get(entries[1].id),undefined);
  assert.equal(await db.directory.count(),2);
});
test('directory promotion uses recent openings regardless of display preferences',async()=>{
  const {sweepDirectory}=await import('../src/service.js');
  const {mergeDirectory,entryOf}=await import('../src/directory.js');
  const config=await updateSettings(current=>({...current,mode:'Active',preferences:{...current.preferences,titles:['Software Engineer'],seniority:['Entry']}}));
  const now=Date.now(), day=86_400_000, iso=ms=>new Date(now-ms).toISOString();
  const boards={fresh:[{id:1,title:'Software Engineer, New Grad',first_published:iso(2*day)}],old:[{id:2,title:'Software Engineer, New Grad',first_published:iso(40*day)}],
    other:[{id:3,title:'Accountant',first_published:iso(day)}],senior:[{id:4,title:'Senior Software Engineer',first_published:iso(day)}]};
  const entries=[...Object.keys(boards),'gone','busy'].map(name=>entryOf('https://job-boards.greenhouse.io/'+name,{name:name+' Inc'}));
  // Oldest due first; the rate-limited board comes last, because a rate limit pauses its platform for the run.
  for (const [index,entry] of entries.entries())
    await mergeDirectory([entry],config.generation,{due:new Set([entry.id]),now:now-(20-index)*60_000,random:()=>0});
  const originalFetch=globalThis.fetch, seen=[];
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async(url,options)=>{
    const tenant=/boards\/([^/]+)\/jobs/.exec(String(url))?.[1];seen.push(tenant);
    if(tenant==='gone') return new Response('',{status:404});
    if(tenant==='busy') return new Response('',{status:429,headers:{'retry-after':'57224'}});
    return Response.json({name:tenant,meta:{total:boards[tenant].length},jobs:boards[tenant].map(job=>({...job,internal_job_id:job.id,updated_at:job.first_published,
      absolute_url:'https://job-boards.greenhouse.io/'+tenant+'/jobs/'+job.id,location:{name:'New York, NY'}}))},{headers:{etag:'W/"'+tenant+'"'}});
  };
  try {assert.equal(await sweepDirectory(await settings(),config.generation),3);} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.deepEqual(seen.sort(),['busy','fresh','gone','old','other','senior']);
  const sources=await db.sources.toArray();
  assert.deepEqual(sources.map(row=>[row.name,row.addedBy,row.auto]),['fresh Inc','other Inc','senior Inc'].map(name=>[name,'Directory',true]));
  assert.ok(Math.abs(Date.parse(sources[0].matchedAt)-(now-2*day))<1000,'the board starts with the date of its matching job');
  const row=async name=>db.directory.get(entries.find(entry=>entry.name===name+' Inc').id);
  assert.equal((await row('fresh')).state,'tracked');
  // A board with only old jobs is looked at again later using its ETag.
  const old=await row('old');
  assert.equal(old.state,'waiting');assert.equal(old.etag,'W/"old"');assert.ok(old.nextAt>now+5*3_600_000&&old.nextAt<now+7*3_600_000);
  assert.equal((await row('senior')).state,'tracked');assert.equal((await row('other')).state,'tracked');
  assert.equal((await row('gone')).state,'gone');assert.ok((await row('gone')).nextAt>now+29*day);
  // The platform rests for as long as it asked: about 16 hours here, so no other Greenhouse board is tried meanwhile.
  const busy=await row('busy');
  assert.equal(busy.failures,1);assert.ok(Math.abs(busy.nextAt-(now+57_224_000))<5000);
  assert.ok((await db.runtime.get('pause:boards-api.greenhouse.io')).expiresAt>now+15*3_600_000);
  await db.directory.update((await row('old')).id,{nextAt:0});
  globalThis.chrome={permissions:{contains:async()=>true}};
  try {assert.equal(await sweepDirectory(await settings(),config.generation),0);} finally {delete globalThis.chrome;}
  assert.equal((await row('old')).nextAt,0,'a resting platform is skipped');
  assert.equal(await db.jobs.count(),2,'promoted boards store their recent openings with a wanted title, without another fetch');
  assert.equal((await db.jobs.toArray())[0].official,true);
});
test('directory 304s leave the deadline for a Last-Modified recheck in place',async t=>{
  const {sweepDirectory}=await import('../src/service.js');
  const {entryOf}=await import('../src/directory.js');
  const start=Date.parse('2026-12-03T20:00:00Z');
  t.mock.timers.enable({apis:['Date'],now:start});
  t.mock.method(Math,'random',()=>0);
  const config=await updateSettings({preferences:{titles:['AI FDE']}});
  const entry={...entryOf('https://jobs.ashbyhq.com/megazone'),nextAt:start};
  await db.directory.add(entry);
  const previousChrome=globalThis.chrome;
  globalThis.chrome={permissions:{contains:async()=>true}};
  t.after(()=>{globalThis.chrome=previousChrome;});
  const modified='Thu, 03 Dec 2026 20:00:00 GMT', headers={'last-modified':modified};
  const requests=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,detectSource(entry.url).endpoint);
    const sent=options.headers['If-Modified-Since'];
    requests.push(sent);
    if(sent) return new Response(null,{status:304,headers});
    return Response.json({jobs:Date.now()===start?[]:megazonePostings.slice(1)},{headers});
  });
  const sweep=()=>sweepDirectory(config,config.generation);
  assert.equal(await sweep(),0);
  const baseline=await db.directory.get(entry.id);
  t.mock.timers.setTime(baseline.nextAt);
  assert.equal(await sweep(),0);
  const unchanged=await db.directory.get(entry.id);
  assert.equal(unchanged.lastFullAt,baseline.lastFullAt);
  assert.equal(unchanged.nextAt,start+6*3_600_000);
  t.mock.timers.setTime(unchanged.nextAt);
  assert.equal(await sweep(),1);
  assert.deepEqual(requests,[undefined,modified,undefined]);
  assert.equal((await db.jobs.toArray())[0].url,megazonePostings[1].jobUrl);
});
test('directory keeps sweeping past 419 sources and caps enabled additions in the last day at 40',async t=>{
  const {sweepDirectory}=await import('../src/service.js');
  const {entryOf}=await import('../src/directory.js');
  const config=await updateSettings(current=>({...current,mode:'Active'}));
  const now=Date.now(), day=86_400_000;
  await db.sources.bulkPut(Array.from({length:419},(_,i)=>({
    ...detectSource('https://job-boards.greenhouse.io/existing'+i),addedBy:'Directory',
    addedAt:new Date(now-(i<39?day/2:2*day)).toISOString()
  })));
  await db.sources.put({...detectSource('https://job-boards.greenhouse.io/disabled'),addedBy:'Directory',
    enabled:false,addedAt:new Date(now).toISOString()});
  await db.sources.put({...detectSource('https://job-boards.greenhouse.io/manual'),addedBy:'You',addedAt:new Date(now).toISOString()});
  const entries=['first','second'].map((name,i)=>({...entryOf('https://job-boards.greenhouse.io/'+name),nextAt:now-2+i}));
  await db.directory.bulkPut(entries);
  const previousChrome=globalThis.chrome;
  globalThis.chrome={permissions:{contains:async()=>true}};
  t.after(()=>{globalThis.chrome=previousChrome;});
  const seen=[];
  t.mock.method(globalThis,'fetch',async url=>{
    const tenant=/boards\/([^/]+)\/jobs/.exec(url)[1];
    seen.push(tenant);
    return Response.json({jobs:[{id:1,internal_job_id:1,title:'Software Engineer',first_published:new Date(now).toISOString(),
      absolute_url:'https://job-boards.greenhouse.io/'+tenant+'/jobs/1',location:{name:'New York, NY'}}]});
  });
  assert.equal(await sweepDirectory(config,config.generation),1);
  assert.equal((await db.directory.get(entries[0].id)).state,'tracked');
  const directory=await db.directory.toArray();
  assert.deepEqual(await db.directory.get(entries[1].id),entries[1]);
  assert.equal(await sweepDirectory(config,config.generation),0);
  assert.deepEqual(await db.directory.toArray(),directory);
  assert.deepEqual(seen,['first']);
  await db.sources.update(detectSource('https://job-boards.greenhouse.io/existing0').id,
    {addedAt:new Date(now-day-1).toISOString()});
  assert.equal(await sweepDirectory(config,config.generation),1);
  assert.deepEqual(seen,['first','second']);
});
test('manual tracking changes survive backups and deletion retains the job and mail deduplication',async()=>{
  const {application}=await saveApplication(fixtureJob,{stage:'Preparing'});
  const applicationId=application.id;
  await appendEvent({id:'mail-proof',kind:'email-confirmation',applicationId,messageId:'mail1',stage:'Applied',at:'2020-01-02T00:00:00Z'});
  const submissionDate='2020-02-02T00:00:00.000Z';
  const {application:edited}=await saveApplication({...fixtureJob,notes:'Follow-up scheduled'},{existingId:applicationId,
    tracking:{stage:'Interview',submissionDate}});
  assert.equal(edited.status,'Interview');
  assert.equal(edited.appliedAt,submissionDate);
  assert.equal(edited.notes,'Follow-up scheduled');
  const backup=await previewBackup(await makeBackup());
  assert.ok(backup.records.events.some(event=>event.submissionDate===submissionDate));
  const {application:cleared}=await saveApplication(fixtureJob,{existingId:applicationId,tracking:{stage:'Preparing',submissionDate:null}});
  assert.equal(cleared.appliedAt,null);
  assert.equal(cleared.status,'Preparing');
  await db.runtime.add({id:'form-tab:19',kind:'form',appId:applicationId});
  assert.equal(await deleteApplication(applicationId),true);
  assert.equal(await deleteApplication(applicationId),false);
  assert.ok(await db.jobs.get(application.jobId));
  assert.equal(await db.applications.get(applicationId),undefined);
  assert.equal(await db.runtime.get('form-tab:19'),undefined);
  assert.equal(await db.events.where('applicationId').equals(applicationId).count(),0);
  assert.equal((await db.events.get('mail-proof')).pendingRead,false);
  assert.ok(await db.events.where('messageId').equals('mail1').first());
});

test('requisitions deduplicate without merging same-company different roles',async()=>{
  const first=await saveApplication(fixtureJob,{stage:'Preparing'});
  const same=await saveApplication({...fixtureJob,url:fixtureJob.url+'?utm_source=x'});
  const different=await saveApplication({...fixtureJob,url:fixtureJob.url+'5',requisition:'REQ-12345'});
  assert.equal(first.application.id,same.application.id);
  assert.equal(same.duplicate,true);
  assert.equal(different.similar,true);
  assert.notEqual(first.application.id,different.application.id);
  assert.equal(await db.applications.count(),2);
});
test('confirmation does not regress later stages, conflicting terminal events go to review and sync is undoable',async()=>{
  const {application:{id}}=await saveApplication(fixtureJob,{stage:'Preparing'});
  await appendEvent({id:'intent',kind:'needs-check',applicationId:id,at:'2026-11-15T00:00:01Z'});
  assert.equal((await db.applications.get(id)).submission,'needs_check');
  await appendEvent({id:'interview',kind:'email',stage:'Interview',applicationId:id,at:'2026-11-20T00:00:00Z',messageId:'b'});
  await appendEvent({id:'applied',kind:'email-confirmation',stage:'Applied',applicationId:id,at:'2026-11-18T00:00:00Z',messageId:'a'});
  assert.equal((await db.applications.get(id)).status,'Interview');
  assert.equal((await db.applications.get(id)).submission,'confirmed');
  await appendEvent({id:'reject',kind:'email',stage:'Rejected',applicationId:id,at:'2026-11-21T00:00:00Z'});
  await appendEvent({id:'accept',kind:'email',stage:'Accepted',applicationId:id,at:'2026-11-22T00:00:00Z'});
  assert.equal((await db.applications.get(id)).review,true);
  await undoEvent('reject');
  assert.equal((await db.applications.get(id)).status,'Accepted');
  assert.equal((await appendEvent({id:'repeat',kind:'email',applicationId:id,messageId:'a'})).duplicate,true);
});
test('materials undo restores the preceding selection and preserves original materials through backups',async()=>{
  const original={resume:{name:'original.pdf'},cover:{name:'original-cover.pdf'}};
  const first={resume:{name:'first.pdf'},cover:null};
  const second={resume:{name:'second.pdf'},cover:{name:'second-cover.pdf'}};
  const {application:{id}}=await saveApplication(fixtureJob);
  await db.applications.update(id,{materials:original});
  const before=await previewBackup(await makeBackup());
  const record=(eventId,day,materials)=>appendEvent({
    id:eventId,applicationId:id,kind:'materials',at:`2026-11-${day}T00:00:00Z`,materials
  });
  await record('first',20,first);
  await record('second',21,second);
  assert.deepEqual((await undoEvent('second')).application.materials,first);
  await record('latest',22,second);
  assert.deepEqual((await undoEvent('first')).application.materials,second);

  const after=await previewBackup(await makeBackup());
  await restoreBackup(after,'replace');
  assert.deepEqual((await undoEvent('latest')).application.materials,original);
  await restoreBackup(before,'replace');
  await restoreBackup(after,'merge');
  assert.deepEqual((await undoEvent('latest')).application.materials,original);
});
test('legacy material history replays without mistaking cached materials for originals',async()=>{
  const {application:{id}}=await saveApplication(fixtureJob);
  const first={resume:{name:'first.pdf'}},latest={cover:{name:'latest.pdf'}};
  await db.applications.update(id,{materials:latest});
  await db.events.bulkAdd([
    {id:'first',applicationId:id,kind:'materials',at:'2026-11-20T00:00:00.000Z',materials:first},
    {id:'latest',applicationId:id,kind:'materials',at:'2026-11-21T00:00:00.000Z',materials:latest}
  ]);
  assert.deepEqual((await undoEvent('latest')).application.materials,first);
  assert.deepEqual((await undoEvent('first')).application.materials,{});
  assert.equal(await db.events.count(),5);
});
test('undo can reopen a PDF replaced while an application used a different resume',async()=>{
  const {application:{id}}=await saveApplication(fixtureJob);
  const savePdf=(name,content,materialId)=>storeMaterial({
    id:materialId,type:'resume',file:new File([content],name,{type:'application/pdf'}),text:'Example content'
  });
  const original='%PDF-1.4\nOriginal';
  const {item}=await savePdf('first.pdf',original);
  const {id:resumeId,name,revision,hash}=item;
  await appendEvent({id:'first',applicationId:id,kind:'materials',at:'2026-11-20T00:00:00Z',
    materials:{resume:{id:resumeId,name,revision,hash}}});
  await appendEvent({id:'second',applicationId:id,kind:'materials',at:'2026-11-21T00:00:00Z',
    materials:{resume:{name:'external.pdf',external:true}}});
  await savePdf('first.pdf','%PDF-1.4\nReplacement',resumeId);
  const {application}=await undoEvent('second');
  assert.equal(await (await materialFor(application.materials.resume))?.blob.text(),original);
});
test('undo replays submission evidence, submission date, status, review and stage update time',async()=>{
  const {application:{id,createdAt}}=await saveApplication(fixtureJob);
  const record=(idSuffix,day,kind,fields={})=>appendEvent({
    id:idSuffix,applicationId:id,kind,at:`2026-11-${day}T00:00:00Z`,...fields
  });
  const state=({status,appliedAt,submission,review,updatedAt})=>({status,appliedAt,submission,review,updatedAt});
  await record('prompt',19,'needs-check');
  const {application:submitted}=await record('submit',20,'ats-receipt',{stage:'Applied'});
  await record('date',21,'submission-date',{submissionDate:'2026-11-18T00:00:00.000Z'});
  await record('reject',22,'email',{stage:'Rejected'});
  assert.equal((await record('accept',23,'email',{stage:'Accepted'})).application.review,true);
  assert.equal((await undoEvent('accept')).application.review,false);
  await undoEvent('reject');
  assert.deepEqual(state((await undoEvent('date')).application),state(submitted));
  assert.deepEqual(state((await undoEvent('submit')).application),{
    status:'Preparing',appliedAt:null,submission:'needs_check',review:false,updatedAt:createdAt
  });
  assert.equal((await undoEvent('prompt')).application.submission,'unverified');
});
test('mail advances the pipeline from the current stage, including after a correction',async()=>{
  const {application:{id}}=await saveApplication(fixtureJob);
  const at=day=>`2026-11-${day}T00:00:00Z`;
  const append=(day,stage,kind='email',extra={})=>appendEvent({id:'stage:'+day,applicationId:id,at:at(day),kind,stage,...extra});
  assert.equal((await append(10,'Applied','email-confirmation')).application.status,'Applied');
  assert.equal((await append(11,'OA')).application.status,'OA');
  assert.equal((await append(12,'Interview')).application.status,'Interview');
  assert.equal((await append(13,'OA','update',{messageId:'late-oa'})).application.status,'Interview');
  assert.equal((await append(14,'OA')).application.status,'Interview');
  assert.equal((await append(15,'Offer')).application.status,'Offer');
  assert.equal((await append(16,'Interview','update',{sibling:true})).application.status,'Offer');
  assert.equal((await changeStage(id,'Applied',at(17))).application.status,'Applied');
  assert.equal((await append(18,'Interview')).application.status,'Interview');
  assert.equal((await append(19,'Applied','email-confirmation')).application.status,'Interview');
  assert.equal((await append(20,'OA','update')).application.status,'OA');
});
test('CSV round-trips Unicode, formulas, quotes, multiline notes and skips duplicates',async()=>{
  const {application}=await saveApplication({company:'Clinique·联合',title:'Data Scientist',notes:'=formula("⚕")\n\'quoted\' "',url:fixtureJob.url});
  await changeStage(application.id,'Applied','2026-11-20T01:00:00Z');
  const csv=applicationCSV(await db.applications.toArray());
  assert.match(csv,/"'=formula\(""⚕""\)/);
  const source=csvPreview(csv,{unescape:true});
  assert.equal(source.entries[0].notes,application.notes);
  assert.equal((await importApplicationCSV(source)).duplicates,1);
  await Promise.all([db.jobs.clear(),db.events.clear(),db.applications.clear()]);
  const result=await importApplicationCSV(source);
  assert.deepEqual(result,{added:1,duplicates:0,errors:[]});
  const [restored]=await db.applications.toArray();
  assert.equal(restored.id,application.id);
  assert.equal(restored.company,application.company);
  assert.equal(restored.appliedAt,'2026-11-20T01:00:00.000Z');
});
test('backup round-trip preserves linked history, job description, PDF and mail settings while stripping credentials',async()=>{
  const description='Design APIs.\nVerify releases.';
  const {application}=await saveApplication(fixtureJob,{pageDescription:description});
  await saveApplication(fixtureJob,{existingId:application.id,pageDescription:'Revised posting'});
  await changeStage(application.id,'Applied');
  const locations='New York, NY · Boston, MA · '.repeat(22);
  await db.jobs.update(application.jobId,{locationDetails:locations,salary:{min:102_000,max:130_000,period:'year'},dateEvidence:null});
  await db.settings.put({id:'settings',profile:{givenName:'Example',futurePreference:'example'},gmail:true,markRead:true,claudeKey:'not-a-real-key',password:'sentinel'});
  const material=await storeMaterial({file:new File(['%PDF-1.4\n%%EOF'],'resume.pdf',{type:'application/pdf'}),text:'An example',type:'resume'});
  const backup=await makeBackup();
  const pack=await previewBackup(backup);
  assert.equal(pack.records.settings.profile.givenName,'Example');
  assert.equal(pack.records.settings.profile.futurePreference,'example');
  assert.equal(pack.records.applications[0].jobDescription,description);
  assert.equal(pack.records.jobs[0].locationDetails,locations);
  assert.equal(pack.records.jobs[0].salary.min,102_000);
  assert.equal('claudeKey' in pack.records.settings,false);
  assert.equal('password' in pack.records.settings,false);
  assert.equal(pack.records.settings.gmail,true);
  assert.equal(pack.records.materials[0].hash,material.item.hash);
  assert.equal(await pack.records.materials[0].blob.text(),'%PDF-1.4\n%%EOF');
  assert.equal((await restoreBackup(pack,'replace')).applications,1);
  assert.equal((await db.applications.get(application.id)).jobDescription,description);
  assert.equal((await settings()).mode,'Paused');
  assert.equal((await db.events.where('applicationId').equals(application.id).toArray()).length,2);
  assert.equal((await restoreBackup(pack,'merge')).applications,0);
});
test('backup round-trips user settings after the mail repair and restore preserves its flag',async()=>{
  const config={profile:{givenName:'Example'},preferences:{locations:['Seattle']},slots:['09:00']};
  await db.settings.put({...config,id:'settings'});
  await relinkMail();
  const repair={id:'repair:confirmation-invite'};
  assert.deepEqual(await db.settings.get(repair.id),repair);

  const pack=await previewBackup(await makeBackup());
  const exported={...config,profile:{...config.profile,autoConfirmAttestations:false}};
  assert.deepEqual(pack.records.settings,exported);

  await restoreBackup(pack,'replace');
  const {profile,preferences,slots}=await db.settings.get('settings');
  assert.deepEqual({profile,preferences,slots},exported);
  assert.deepEqual(await db.settings.get(repair.id),repair);
  await restoreBackup(pack,'merge');
  assert.deepEqual(await db.settings.get(repair.id),repair);
});
test('legacy country and currency preferences disappear on settings reads, writes and backup restores',async()=>{
  const preferences={countries:['Canada'],currency:'CAD',locations:['Seattle'],minimumPay:90_000};
  const legacyAnswers=['Countries where you want to work','Are you legally authorized to work in Canada?'].map((question,i)=>
    ({id:'legacy:'+i,question,questionKey:normalized(question),scope:'global',context:'',type:'any',verified:true,value:i?'Yes':'Canada',revision:1,updatedAt:nowISO()}));
  await db.settings.put({id:'settings',preferences});
  await db.answers.bulkAdd(legacyAnswers);
  const expectCurrent=value=>{
    assert.equal('countries' in value,false);
    assert.equal('currency' in value,false);
    assert.deepEqual(value.locations,['Seattle']);
    assert.equal(value.minimumPay,90_000);
  };
  expectCurrent((await settings()).preferences);
  const exported=await makeBackup();
  expectCurrent((await previewBackup(exported)).records.settings.preferences);
  expectCurrent((await updateSettings({preferences})).preferences);
  expectCurrent((await db.settings.get('settings')).preferences);
  const files=unzipSync(new Uint8Array(await exported.arrayBuffer()));
  const records=JSON.parse(strFromU8(files['records.json']));
  records.settings.preferences=preferences;
  files['records.json']=strToU8(JSON.stringify(records));
  const manifest=JSON.parse(strFromU8(files['manifest.json']));
  manifest.checksums['records.json']=await hash(files['records.json']);
  files['manifest.json']=strToU8(JSON.stringify(manifest));
  const old=await previewBackup(new Blob([zipSync(files)]));
  expectCurrent(old.records.settings.preferences);
  await restoreBackup(old,'replace');
  expectCurrent((await db.settings.get('settings')).preferences);
  assert.deepEqual((await db.answers.toArray()).map(({question,value})=>({question,value})),legacyAnswers.map(({question,value})=>({question,value})));
});
test('Gmail sync is read-only, idempotent for replayed history, and links the right account',async()=>{
  const {application}=await saveApplication(fixtureJob);
  const since=Date.now()-3600_000;
  await updateSettings({gmail:true,gmailSince:new Date(since).toISOString()});
  const examples={
    old:{...fixtureMail,id:'old',threadId:'thread0',subject:'Interview invitation',at:new Date(Date.now()-7200_000).toISOString()},
    m1:{...fixtureMail,at:new Date().toISOString()},
    m2:{...fixtureMail,id:'m2',threadId:'thread2',subject:'CodeSignal assessment invitation',snippet:'Please complete by 2026-12-05 at 10:00 EST.',at:new Date().toISOString()},
    m3:{...fixtureMail,id:'m3',threadId:'thread3',subject:'Acme Health recruitment next steps',snippet:'Please respond about your application.',at:new Date().toISOString()}
  };
  let reads=0,notifies=0,query='';
  const api=async (path,args={})=>{
    assert.ok(!path.endsWith('/modify')&&!args.body,'MeshJob must not write to Gmail');
    if(path==='/profile')return {historyId:'100',emailAddress:'person@example.invalid'};
    if(path==='/history')return {historyId:'101',history:[{messagesAdded:Object.keys(examples).map(id=>({message:{id}}))}]};
    if(path==='/messages'){query=args.query.q;return {messages:Object.keys(examples).map(id=>({id}))};}
    const id=path.split('/')[2],row=examples[id];
    assert.equal(args.query.format,'full');
    assert.ok(!/body|parts|raw|attachments/.test(args.query.fields));
    reads++;
    return {id,threadId:row.threadId,internalDate:String(Date.parse(row.at)),snippet:row.snippet,labelIds:['UNREAD'],
      payload:{headers:[{name:'Subject',value:row.subject},{name:'From',value:row.from}]}};
  };
  const config=await settings();
  await syncMail({config,api,notify:()=>{notifies++;}});
  await syncMail({config,api,notify:()=>{notifies++;}});
  // The mock replays the pre-connection message on both syncs; it is read for its date and ignored.
  assert.equal(reads,5);assert.equal(notifies,2);
  assert.equal(await db.events.get('gmail:old'),undefined,'mail from before the connection is ignored');
  // Gmail's after: takes whole seconds, so the query may start up to 1 s before gmailSince.
  assert.ok(Number(/after:(\d+)/.exec(query)[1])*1000>since-1000);
  assert.match(query,/from:greenhouse\.io/);assert.match(query,/"Acme Health"/);assert.match(query,/-category:promotions/);
  assert.equal((await db.applications.get(application.id)).status,'Applied');
  const confirmation=await db.events.get('gmail:m1');
  assert.equal(confirmation.url,'https://mail.google.com/mail/?authuser=person%40example.invalid#all/m1');
  const actions=await db.events.filter(e=>e.urgent).toArray();
  assert.equal(actions.length,2);assert.ok(actions.every(e=>!e.applicationId));
});
test('Gmail sign-in accepts any account and checks state, scope and redirect',async()=>{
  const {authUrl,parseRedirect,redirectUri,CLIENT_ID}=await import('../src/mail.js');
  const redirect=redirectUri('abcdefghijklmnopabcdefghijklmnop');
  assert.equal(redirect,'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/');
  const url=new URL(authUrl({clientId:'1-a.apps.googleusercontent.com',redirect,interactive:true,state:'s1'}));
  assert.equal(url.searchParams.get('prompt'),'select_account');assert.equal(url.searchParams.get('response_type'),'token');
  assert.equal(url.searchParams.get('scope'),'https://www.googleapis.com/auth/gmail.readonly');assert.equal(url.searchParams.get('login_hint'),null);
  const silent=new URL(authUrl({clientId:'1-a.apps.googleusercontent.com',redirect,interactive:false,account:'other@example.invalid',state:'s2'}));
  assert.equal(silent.searchParams.get('prompt'),'none');assert.equal(silent.searchParams.get('login_hint'),'other@example.invalid');
  const ok=parseRedirect(redirect+'#access_token=t&expires_in=3599&state=s1&scope=https://www.googleapis.com/auth/gmail.readonly',"s1",redirect);
  assert.equal(ok.token,'t');assert.ok(ok.expiresAt>Date.now());
  assert.throws(()=>parseRedirect(redirect+'#access_token=t&expires_in=3599&state=x&scope=https://www.googleapis.com/auth/gmail.readonly','s1',redirect),/state/);
  assert.throws(()=>parseRedirect(redirect+'#access_token=t&expires_in=3599&state=s1&scope=email','s1',redirect),/not granted/);
  assert.throws(()=>parseRedirect('https://evil.example/#access_token=t','s1',redirect),/unexpected/);
  assert.ok(CLIENT_ID.test('123-abc.apps.googleusercontent.com'));assert.ok(!CLIENT_ID.test('abc'));
});
test('Outlook sync reads only new inbox mail through Graph and opens it in Outlook',async()=>{
  const {syncMail,authUrl,parseRedirect}=await import('../src/mail.js');
  const url=new URL(authUrl({provider:'outlook',clientId:'00000000-0000-0000-0000-000000000000',redirect:'https://x.chromiumapp.org/',interactive:true,state:'s'}));
  assert.equal(url.origin+url.pathname,'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.match(url.searchParams.get('scope'),/Mail\.Read/);assert.equal(url.searchParams.get('response_mode'),'fragment');
  assert.equal(parseRedirect('https://x.chromiumapp.org/#access_token=t&expires_in=3600&state=s&scope=Mail.Read%20User.Read','s','https://x.chromiumapp.org/','outlook').token,'t');
  await saveApplication(fixtureJob);
  const since=new Date(Date.now()-3600_000).toISOString();
  await updateSettings({gmail:true,mailProvider:'outlook',gmailSince:since});
  const row=(id,subject,minutes,preview=fixtureMail.snippet)=>({id:'AAMkAD'+id+'==/long+id',conversationId:'conv'+id,subject,bodyPreview:preview,
    receivedDateTime:new Date(Date.now()-minutes*60_000).toISOString(),from:{emailAddress:{name:'Acme Health',address:'jobs@acmehealth.example.com'}},isRead:false,
    webLink:'https://outlook.live.com/owa/?ItemID='+id});
  const paths=[];
  const api=async path=>{
    paths.push(path);
    if(path.includes('$skiptoken')) return {value:[row(3,'Schedule your interview with Acme Health',5)]};
    return {value:[row(0,'Acme Health Clinical Coordinator · Application received',120),row(1,'Acme Health Clinical Coordinator · Application received',30),row(2,'Weekly newsletter',20,'Our favorite recipes this week.')],
      '@odata.nextLink':'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$skiptoken=abc'};
  };
  const result=await syncMail({config:await settings(),api});
  assert.equal(result.accepted,2);assert.equal(result.urgent,1);
  assert.match(decodeURIComponent(paths[0]),/receivedDateTime ge /);
  const events=(await db.events.toArray()).filter(event=>event.id.startsWith('outlook:'));
  assert.equal(events.length,2);assert.ok(events.every(event=>/^o[\da-f]{40}$/.test(event.messageId)&&event.url.startsWith('https://outlook.live.com/')));
  assert.equal((await db.applications.toArray())[0].status,'Interview');
  const cursor=await db.runtime.get('outlook-cursor');assert.equal(cursor.nextLink,null);assert.ok(cursor.after);
});
test('any mailbox: pasted text and saved .eml files are classified and linked once',async()=>{
  const {addMail,parseMailText}=await import('../src/mail.js');
  const {application}=await saveApplication(fixtureJob);
  // Dated an hour ago with a deadline three days out, so the mail links and stays urgent whenever the test runs.
  const sent=new Date(Math.floor(Date.now()/1000-3600)*1000);
  const due=new Date(Date.now()+3*86400000).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  const eml='From: Acme Health <jobs@acmehealth.example.com>\r\nSubject: Acme Health Clinical Coordinator interview\r\nDate: '+sent.toUTCString().replace('GMT','+0000')+'\r\n'+
    'Content-Type: multipart/alternative; boundary="b1"\r\n\r\n--b1\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n'+
    'We would like to invite you to an interview for REQ-1234. Please share your availability by '+due+' at 5pm EST.=\r\n Thanks\r\n--b1--\r\n';
  const parsed=parseMailText(eml);
  assert.equal(parsed.subject,'Acme Health Clinical Coordinator interview');assert.equal(parsed.at,sent.toISOString());
  assert.ok(parsed.snippet.includes('availability by '+due+' at 5pm EST. Thanks'));
  const first=await addMail(eml);
  assert.equal(first.event.category,'interview');assert.equal(first.event.urgent,true);assert.equal(first.event.applicationId,application.id);
  assert.equal((await addMail(eml)).duplicate,true);
  const pasted=await addMail('Acme Health Clinical Coordinator · Application received\nThanks for applying to the Clinical Coordinator position at Acme Health. REQ-1234');
  assert.equal(pasted.event.category,'confirmation');assert.equal(pasted.event.applicationId,application.id);
  await assert.rejects(()=>addMail('   '),/Paste the email/);
});
test('a confirmation read before its application was tracked links once one application matches it',async()=>{
  const mail={id:'c1',threadId:'tc',at:new Date().toISOString(),provider:'gmail',subject:'Thanks for applying to Lumora!',
    snippet:'Hi Sam, Thank you for applying for the Software Engineer, Media Services role at Lumora! We will review your application.'};
  await appendEvent(mailEvent(mail,classifyMail(mail),null));
  await appendEvent(mailEvent({...mail,id:'c2',threadId:'td'},classifyMail(mail),null));
  await undoEvent('gmail:c2');
  assert.equal(await relinkMail(),0);
  const other=(await saveApplication({company:'Lumora',title:'Automation Engineer, Partner Integrations (Software Engineer)',url:'https://jobs.ashbyhq.com/lumora/1'})).application;
  const video=(await saveApplication({company:'Lumora',title:'Software Engineer, Media Services',url:'https://jobs.ashbyhq.com/lumora/2'})).application;
  assert.equal(await relinkMail(),1);
  const linked=await db.events.get('gmail:c1');
  assert.deepEqual([linked.applicationId,linked.kind,linked.review],[video.id,'email-confirmation',false]);
  assert.equal((await db.applications.get(video.id)).status,'Applied');
  assert.equal((await db.applications.get(other.id)).status,'Preparing');
  assert.equal((await db.events.get('gmail:c2')).applicationId,undefined);
});
test('a confirmation once read as a follow-up stops waiting on the user and links to its application',async()=>{
  const mail={id:'f1',threadId:'tf',at:new Date().toISOString(),provider:'gmail',subject:'Thanks for applying to Lumora!',from:'Lumora <no-reply@ashbyhq.com>',
    snippet:'Hi Sam, Thank you for applying for the Research Engineer, Model Quality role at Lumora! We will review your application and get back to you if there are next steps.'};
  const evals=(await saveApplication({company:'Lumora',title:'Research Engineer, Model Quality',url:'https://jobs.ashbyhq.com/lumora/9'})).application;
  const staff=(await saveApplication({company:'Lumora',title:'Member of Technical Staff',url:'https://jobs.ashbyhq.com/lumora/8'})).application;
  const urgentEvent=(message,category,app,extra)=>({...mailEvent(message,{category,urgent:false,confidence:'Medium'},null),urgent:true,remindAt:message.at,
    ...(app?{applicationId:app.id}:{}),...extra});
  // As 1.4.22 recorded them: an open follow-up the rules guessed, not linked ...
  await db.events.put(urgentEvent(mail,'follow-up',null,{source:'rules'}));
  // ... a confirmation Claude linked that kept the follow-up flag ...
  const staffMail={...mail,id:'f3',threadId:'th',snippet:'Hi Sam, Thank you for applying for the Member of Technical Staff role at Lumora! We will get back to you if there are next steps.'};
  await db.events.put({...mailEvent(staffMail,{category:'confirmation',urgent:false,confidence:'High'},staff),urgent:true,remindAt:staffMail.at,source:'ai'});
  // ... and a follow-up whose action Claude named, which stays open.
  await db.events.put(urgentEvent({...mail,id:'f2',threadId:'tg'},'follow-up',null,{source:'ai',action:'Send your transcript'}));
  await relinkMail();
  const fixed=await db.events.get('gmail:f1');
  assert.deepEqual([fixed.category,fixed.urgent,fixed.applicationId,fixed.review,fixed.remindAt],['confirmation',false,evals.id,false,undefined]);
  assert.equal((await db.applications.get(evals.id)).status,'Applied');
  const linked=await db.events.get('gmail:f3');
  assert.deepEqual([linked.urgent,linked.applicationId,linked.kind,linked.source],[false,staff.id,'email-confirmation','ai']);
  assert.equal((await db.applications.get(staff.id)).status,'Applied');
  assert.equal((await db.events.get('gmail:f2')).urgent,true);
  // News never opens an action, whatever read it.
  assert.equal(mailEvent(mail,{category:'confirmation',urgent:true,confidence:'High'},null).urgent,false);
});
test('the one-time Workday company repair lets a confirmation match by title and company',async()=>{
  const company='2100 NVIDIA USA', requisition='JR9000001';
  const url='https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/Engineer_'+requisition;
  const {application:app}=await saveApplication({company,title:nvidiaTitle,url,requisition});
  const {application:greenhouse}=await saveApplication({company:'2100 Labs',title:'Engineer',url:'https://job-boards.greenhouse.io/labs/jobs/123'});
  const {application:distinct}=await saveApplication({company:'0010 - Acme, Inc.',title:'Engineer',url:'https://wd5.myworkdaysite.com/recruiting/acme/roles/job/Engineer_R1'});
  await db.jobs.update(distinct.jobId,{company:'Acme Labs'});
  const [subject,text]=nvidiaConfirmation;
  const mail={id:'nvidia',at:nowISO(),subject,text:text.replace(requisition+' ',''),from:'NVIDIA <recruiting@myworkday.com>'};
  assert.equal(linkMail(mail,[app],[],'confirmation'),null);

  assert.deepEqual((await Promise.all([repairWorkdayCompanies(),repairWorkdayCompanies()])).sort(),[0,2]);
  const apps=await db.applications.bulkGet([app.id,greenhouse.id,distinct.id]);
  assert.deepEqual(apps.map(app=>app.company),['NVIDIA','2100 Labs','Acme']);
  assert.deepEqual((await db.jobs.bulkGet([app.jobId,greenhouse.jobId,distinct.jobId])).map(job=>job.company),['NVIDIA','2100 Labs','Acme Labs']);
  const [match]=mailCandidates(mail,apps,[],'confirmation');
  assert.deepEqual([match.app.id,match.score,match.byTitle,match.byCompany,match.byReq],[app.id,3,true,true,false]);
  assert.equal(linkMail(mail,apps,[],'confirmation')?.id,app.id);

  await db.applications.update(app.id,{company});
  assert.equal(await repairWorkdayCompanies(),0);
  assert.equal((await db.applications.get(app.id)).company,company);
});
test('the one-time Workday logo-label repair restores the employer from a job on the same tenant',async()=>{
  const base='https://hpe.wd5.myworkdayjobs.com/Jobsathpe/job/Spring-Texas/';
  const {application:junk}=await saveApplication({company:'Logo search for',title:'Software Engineer (HPC)',url:base+'Software-Engineer_1199001'});
  await db.applications.update(junk.id,{jobId:null});
  const {application:other}=await saveApplication({company:'Hewlett Packard Enterprise',title:'Data Engineer',url:base+'Data-Engineer_1199002'});
  const {application:typed}=await saveApplication({company:'Logos Technologies',title:'Engineer',url:'https://logos.wd1.myworkdayjobs.com/External/job/X/Engineer_R1'});
  assert.deepEqual((await Promise.all([repairWorkdayChromeCompanies(),repairWorkdayChromeCompanies()])).sort(),[0,1]);
  const apps=await db.applications.bulkGet([junk.id,other.id,typed.id]);
  assert.deepEqual(apps.map(app=>app.company),['Hewlett Packard Enterprise','Hewlett Packard Enterprise','Logos Technologies']);
  await db.applications.update(junk.id,{company:'Logo search for'});
  assert.equal(await repairWorkdayChromeCompanies(),0);
});
test('board-name repair uses only exact URL tokens and the linked employer',async()=>{
  const lever='https://jobs.lever.co/fantom-corporation/';
  const {application:linked}=await saveApplication({company:'fantom-corporation',title:'Engineer',url:lever+'3cb69581-2fd5-411d-936c-4b0fad80e1d8/apply'});
  await db.jobs.update(linked.jobId,{company:'Fantom Corporation'});
  const {application:unlinked}=await saveApplication({company:'fantom-corporation',title:'ML Engineer',url:lever+'c18e4501-b853-4397-a689-e5ff415a82ce/apply'});
  await db.applications.update(unlinked.id,{jobId:null});
  const {application:alone}=await saveApplication({company:'raydar',title:'Engineer',url:'https://apply.workable.com/raydar/j/D4F92B0CFD/apply'});
  const {application:embed}=await saveApplication({company:'embed',title:'Software Engineer',url:'https://job-boards.greenhouse.io/embed/job_app?for=example&token=8431792'});
  await db.jobs.update(embed.jobId,{company:'Example'});
  const {application:typed}=await saveApplication({company:'My Glean',title:'PM',url:'https://job-boards.greenhouse.io/gleanwork/jobs/4760878005'});
  await db.jobs.update(typed.jobId,{company:'Glean'});
  const {application:stripe}=await saveApplication({company:'Stripe',title:'Engineer',url:'https://job-boards.greenhouse.io/stripe/jobs/123'});
  await db.jobs.update(stripe.jobId,{company:'Stripe Payments Canada'});
  assert.deepEqual((await Promise.all([repairBoardSlugCompanies(),repairBoardSlugCompanies()])).sort(),[0,2]);
  const apps=await db.applications.bulkGet([linked.id,unlinked.id,alone.id,embed.id,typed.id,stripe.id]);
  assert.deepEqual(apps.map(app=>app.company),['Fantom Corporation','fantom-corporation','raydar','Example','My Glean','Stripe']);
});
test('board-name repair reruns once for profiles that ran the 1.5.8 repair',async()=>{
  await db.settings.put({id:'repair:board-slug-company'});
  const {application:slug}=await saveApplication({company:'affirm',title:'Software Engineer I',url:'https://job-boards.greenhouse.io/affirm/jobs/7012345'});
  await db.jobs.update(slug.jobId,{company:'Affirm'});
  const {application:typed}=await saveApplication({company:'Stripe',title:'Engineer',url:'https://job-boards.greenhouse.io/stripe/jobs/124'});
  await db.jobs.update(typed.jobId,{company:'Stripe Payments Canada'});
  assert.equal(await repairBoardSlugCompanies(),1);
  assert.deepEqual((await db.applications.bulkGet([slug.id,typed.id])).map(app=>app.company),['Affirm','Stripe']);
  await db.applications.update(slug.id,{company:'affirm'});
  assert.equal(await repairBoardSlugCompanies(),0);
});
test('the company diff console lists only mismatched linked applications without edits',async()=>{
  const {application:mismatch}=await saveApplication({company:'Example',title:'Engineer'});
  const {application:match}=await saveApplication({company:'Example',title:'Data Engineer'});
  const {application:unlinked}=await saveApplication({company:'Example',title:'Research Engineer'});
  await db.jobs.update(mismatch.jobId,{company:'Example Corp'});
  await db.jobs.delete(unlinked.jobId);
  const before=await Promise.all([db.applications.toArray(),db.jobs.toArray()]);
  const script=await readFile(new URL('../scripts/company-diff-console.js',import.meta.url),'utf8');
  const tables=[];
  await runInNewContext(script,{indexedDB,console:{table:rows=>tables.push(structuredClone(rows))}});
  assert.deepEqual(tables,[[{applicationId:mismatch.id,jobId:mismatch.jobId,
    title:mismatch.title,applicationCompany:'Example',jobCompany:'Example Corp'}]]);
  assert.deepEqual(await Promise.all([db.applications.toArray(),db.jobs.toArray()]),before);
  assert.equal((await db.jobs.get(match.jobId)).company,'Example');
});
test('relink repairs a stored confirmation once and leaves later genuine invites alone',async()=>{
  const {application:app}=await saveApplication({company:'NVIDIA',title:nvidiaTitle,requisition:'JR9000001'});
  const [subject,text]=nvidiaConfirmation;
  const mail={id:'nvidia',at:nowISO(),subject,text,from:'NVIDIA <recruiting@myworkday.com>'};
  const old=mailEvent(mail,{category:'interview',urgent:true,confidence:'High'},app,null,false,{source:'rules'});
  await appendEvent({...old,review:true,acknowledgedAt:mail.at,deadline:{text:'December 5'}});
  assert.equal((await db.applications.get(app.id)).status,'Interview');
  assert.equal((await db.events.get(old.id)).urgent,true);
  const {application:other}=await saveApplication({company:'NVIDIA',title:'Data Engineer'});
  const {messageId,...copy}=old;
  const sibling={...copy,id:old.id+':'+other.id,applicationId:other.id,sibling:true,of:messageId,source:undefined,urgent:false};
  await appendEvent(sibling);
  await changeStage(other.id,'Rejected',mail.at,'Manual correction');

  await relinkMail();
  const fixed=await db.events.get(old.id);
  assert.deepEqual([fixed.kind,fixed.category,fixed.stage,fixed.applicationId],['email-confirmation','confirmation','Applied',app.id]);
  assert.deepEqual([fixed.urgent,fixed.review,fixed.deadline,fixed.remindAt,fixed.acknowledgedAt],[false,false,null,undefined,undefined]);
  assert.equal((await db.applications.get(app.id)).status,'Applied');
  assert.equal(await db.events.filter(event=>event.urgent&&!event.resolvedAt).count(),0);
  const fixedSibling=await db.events.get(sibling.id);
  assert.deepEqual([fixedSibling.category,fixedSibling.sibling,fixedSibling.of],['confirmation',true,messageId]);
  assert.equal((await db.applications.get(other.id)).status,'Rejected');

  // The genuine invite is beyond the excerpt, so a second repair would mistake it for a receipt.
  const invite={...mail,id:'nvidia-invite',text:text+' We appreciate your interest.'.repeat(5)+' We would like to invite you to interview.'};
  const event=mailEvent(invite,classifyMail(invite),app,null,false,{source:'rules'});
  assert.equal(event.category,'interview');
  assert.equal(classifyMail({subject, text:event.excerpt}).category,'confirmation');
  await appendEvent(event);
  const recorded=await db.events.get(event.id);
  await relinkMail();
  assert.deepEqual(await db.events.get(old.id),fixed);
  assert.deepEqual(await db.events.get(event.id),recorded);
  assert.equal((await db.applications.get(app.id)).status,'Interview');
});
test('confirmations match a reworded title, or the one recent unconfirmed submission at the company',()=>{
  const at='2026-11-29T08:09:00Z', hours=h=>new Date(Date.parse(at)-h*3_600_000).toISOString();
  const app=(id,title,applied,extra={})=>({id,company:'Lumora',title,url:'https://jobs.ashbyhq.com/lumora/'+id,createdAt:applied,appliedAt:applied,status:'Applied',submission:'submitted',...extra});
  const video=app('v','Software Engineer, Media Services',hours(1)), other=app('o','Automation Engineer, Partner Integrations (Software Engineer)',hours(70));
  const mail=(snippet,subject='Thanks for applying to Lumora!')=>({id:'m',threadId:'t',at,subject,snippet});
  // The title in another order or with other punctuation.
  assert.equal(linkMail(mail('Thank you for applying for our Media Services Software Engineer opening.'),[video,other],[],'confirmation').id,'v');
  // No title at all: the submission two days before it, unconfirmed, is the one it answers.
  const bare=mail('We received your application and will be in touch.');
  assert.equal(linkMail(bare,[video,other],[],'confirmation').id,'v');
  assert.equal(linkMail(bare,[video,{...other,appliedAt:hours(3),createdAt:hours(3)}],[],'confirmation'),null);
  assert.equal(linkMail(bare,[video,{...other,appliedAt:hours(3),createdAt:hours(3),submission:'confirmed'}],[],'confirmation').id,'v');
  // Never for a status-changing email: company and timing alone do not decide a rejection.
  assert.equal(linkMail(mail('Unfortunately we will not be moving forward.','Your application to Lumora'),[video,other],[],'rejection'),null);
  // A generic title is not "covered" by a longer one at another company.
  assert.equal(linkMail(mail('Thanks for applying to the Senior Software Engineer role at Acme.','Acme application'),[app('g','Software Engineer',hours(1),{company:'Lumora'})],[],'confirmation'),null);
  // Suggestions list the company's applications for a one-click link, best first.
  assert.deepEqual(mailCandidates(mail('Unfortunately we will not be moving forward.','Your application to Lumora'),[other,video],[],'rejection').map(entry=>entry.app.id),['v','o']);
});
test('an undecidable confirmation for already submitted applications leaves Email review; a chosen link applies the email stage',async()=>{
  const a=(await saveApplication({company:'Lumora',title:'Software Engineer, Media Services',url:'https://jobs.ashbyhq.com/lumora/2'})).application;
  const b=(await saveApplication({company:'Lumora',title:'Automation Engineer',url:'https://jobs.ashbyhq.com/lumora/1'})).application;
  for(const app of [a,b]) await changeStage(app.id,'Applied',new Date(Date.now()-3*86400000).toISOString(),'Submitted');
  const mail={id:'c9',threadId:'t9',at:new Date().toISOString(),provider:'gmail',subject:'Thanks for applying to Lumora!',snippet:'We received your application.'};
  await appendEvent(mailEvent(mail,classifyMail(mail),null));
  assert.equal(await relinkMail(),0);
  assert.equal((await db.events.get('gmail:c9')).review,false);
  // An interview email linked by hand moves the application on; a late confirmation linked by hand does not move it back.
  const invite={id:'i9',threadId:'ti',at:new Date(Date.now()+1000).toISOString(),provider:'gmail',subject:'Interview invitation',snippet:'We would love to invite you to interview at Lumora.'};
  await appendEvent(mailEvent(invite,classifyMail(invite),null));
  await linkStoredMail(await db.events.get('gmail:i9'),a.id);
  assert.equal((await db.applications.get(a.id)).status,'Interview');
  assert.equal((await db.events.get('gmail:i9')).applicationId,a.id);
  await linkStoredMail({...await db.events.get('gmail:c9'),review:true},a.id);
  assert.deepEqual([(await db.applications.get(a.id)).status,(await db.applications.get(a.id)).submission],['Interview','confirmed']);
  assert.equal((await db.applications.get(b.id)).status,'Applied');
});
test('mail already read is matched again when reading new mail fails',async()=>{
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-86400000).toISOString()});
  const mail={id:'c8',threadId:'t8',at:new Date().toISOString(),provider:'gmail',subject:'Thanks for applying to Lumora!',
    snippet:'Thank you for applying for the Software Engineer, Media Services role at Lumora!'};
  await appendEvent(mailEvent(mail,classifyMail(mail),null));
  const app=(await saveApplication({company:'Lumora',title:'Software Engineer, Media Services',url:'https://jobs.ashbyhq.com/lumora/2'})).application;
  const api=async()=>{throw Object.assign(new Error('Sign-in expired'),{status:401});};
  await assert.rejects(()=>syncMail({config,api}),/Sign-in expired/);
  assert.equal((await db.events.get('gmail:c8')).applicationId,app.id);
});
test('company alone does not link multiple or single applications',async()=>{
  const examples=[{...fixtureJob,id:'a',createdAt:'2026-11-19T00:00:00Z'},
    {...fixtureJob,id:'b',title:'Data scientist',requisition:'REQ-1235',createdAt:'2026-11-19T00:00:00Z'}];
  assert.equal(linkMail(fixtureMail,examples).id,'a');
  assert.equal(linkMail({...fixtureMail,subject:'From Acme Health',snippet:'Please give us availability.'},examples),null);
  const action={...fixtureMail,subject:'Your offer letter',snippet:'Please sign by November 25, 2026 at 9:00 EST.'};
  const event=mailEvent(action,classifyMail(action),null);
  assert.equal(event.urgent,true);assert.equal(event.deadline.timezone,'EST');
});
test('Claude reserves budget, caps search tool uses, and reconciles actual estimated cost',async()=>{
  const config=await updateSettings({budget:.1,dailyBudget:.1,searchesPerRound:3});
  let calls=0;
  const fetcher=async (url,req)=>{
    calls++;
    const body=JSON.parse(req.body);
    assert.equal(body.tools[0].max_uses,3);
    assert.match(JSON.stringify(body.system),/When targetEmployers is present, spend the search budget on roles at those employers first/);
    assert.ok(body.tools[0].blocked_domains.includes('linkedin.com'));assert.equal(body.tools[0].allowed_domains,undefined);assert.equal(body.output_config.effort,'low');assert.equal(body.output_config.format,undefined);
    assert.equal(req.headers['x-api-key'],'fixture-key');
    return Response.json({usage:{input_tokens:1000,output_tokens:900,server_tool_use:{web_search_requests:2}},stop_reason:'end_turn',content:[
      {type:'server_tool_use',name:'web_search'},
      {type:'text',text:JSON.stringify({jobs:[{title:'Teacher',company:'North District',location:'Remote',url:'https://jobs.example.com/vacancy/4',evidence:'Official source link'}]})}
    ]});
  };
  const claude=newClaude({config,key:'fixture-key',generation:0,fetcher});
  assert.equal((await claude.searchJobs({titles:['Teacher'],targetEmployers:['Google']})).length,1);
  assert.ok((await db.usage.toArray())[0].cost<.03);
  await updateSettings({budget:0});
  await assert.rejects(()=>claude.searchJobs({titles:['Teacher']}),/budget/);
  assert.equal(calls,1);
});
test('Claude refuses paid requests at the monthly limit and after settlement exceeds it',async()=>{
  const config=await updateSettings({model:'claude-haiku-5-5',budget:.0625,dailyBudget:2});
  let calls=0;
  const fetcher=async()=>{
    calls++;
    return Response.json({usage:{input_tokens:125000,output_tokens:0},stop_reason:'end_turn',
      content:[{type:'text',text:'{"titles":[]}'}]});
  };
  const claude=newClaude({config,key:'fixture-key',generation:0,fetcher});
  const request=()=>claude.suggestTitles(['Software Engineer']);
  await request();
  const [first]=await db.usage.toArray();
  assert.equal(first.state,'estimated');
  assert.equal(first.cost,config.budget);
  await assert.rejects(request,/Claude budget reached/);
  assert.equal(calls,1);

  const {budget}=await updateSettings({budget:.075});
  await request();
  const rows=await db.usage.toArray();
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.state==='estimated'));
  assert.ok(rows.reduce((total,row)=>total+row.cost,0)>budget);
  await assert.rejects(request,/Claude budget reached/);
  assert.equal(calls,2);
  assert.equal(await db.usage.count(),2);
});
test('matching uses structured output, caches profile facts and ignores discovery preferences',async()=>{
  const config=await settings();
  let body;
  const fetcher=async (url,req)=>{
    body=JSON.parse(req.body);
    return Response.json({usage:{input_tokens:800,output_tokens:200},stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify({
      skills:80,experience:60,seniority:70,domain:50,strengths:['Python'],gaps:[],confidence:'High',levels:['Mid'],minYears:2,visaAssessment:{status:'Unknown',refs:[]},countries:[]})}]});
  };
  const claude=newClaude({config,key:'fixture-key',generation:null,fetcher});
  const result=await claude.evaluateJob({role:{title:'Engineer'}},{facts:{skills:'Python'}});
  assert.equal(result.skills,80);
  assert.equal(body.output_config.format.type,'json_schema');assert.equal(body.output_config.format.schema.additionalProperties,false);
  assert.ok(!JSON.stringify(body.output_config.format.schema).includes('maxLength'));
  assert.deepEqual(body.messages[0].content[0].cache_control,{type:'ephemeral'});
  const {scoringKey}=await import('../src/intelligence.js');
  // Scores depend only on the profile, materials and model: no discovery preference changes the key.
  assert.equal(await scoringKey({...config,preferences:{...config.preferences,seniority:['Senior'],titles:['Designer'],freshnessHours:720}}),await scoringKey(config));
  assert.notEqual(await scoringKey({...config,profile:{...config.profile,skills:['Go']}}),await scoringKey(config));
});
test('a Workday quick check adds new jobs without closing absent ones',async()=>{
  const workday={...detectSource('https://example.wd5.myworkdayjobs.com/Careers'),permitted:true,name:'Example'};
  await db.sources.add(workday);
  const item=(n,title)=>{const key=workday.id+':R'+n;return {key,keys:[key],externalId:'R'+n,url:'https://example.wd5.myworkdayjobs.com/Careers/job/Remote/Role_R'+n,company:'Example',title,official:true};};
  await saveSnapshot(workday,{items:[item(1,'Analyst'),item(2,'Designer')]},0);
  await saveSnapshot(workday,{items:[item(3,'Engineer')],partial:true},0);
  const jobs=await db.jobs.toArray();
  assert.equal(jobs.length,3);assert.ok(jobs.every(job=>job.active));
  assert.ok(jobs.find(job=>job.externalId==='R3').lastAbsentAt);
  const {quickCheck}=await import('../src/discovery.js');
  assert.equal(quickCheck(await db.sources.get(workday.id)),true);
});
test('cohorts count distinct submitted applications and use event history',async()=>{
  const first=(await saveApplication(fixtureJob)).application;
  await changeStage(first.id,'Applied');
  // Mail arrives after the submit; the same millisecond would make the order a tie.
  const later=new Date(Date.now()+60_000).toISOString();
  await appendEvent({id:'screen-1',applicationId:first.id,kind:'email',stage:'Interview',at:later});
  await appendEvent({id:'screen-2',applicationId:first.id,kind:'email',stage:'Interview',at:later});
  const second=(await saveApplication({...fixtureJob,title:'Nurse',url:fixtureJob.url+'5'})).application;
  await changeStage(second.id,'Interview');
  const data=analyze({applications:await db.applications.toArray(),events:await db.events.toArray(),jobs:[],sources:[],usage:[]});
  assert.equal(data.overall.applications,1);assert.equal(data.overall.interviews,1);assert.equal(data.drafts,1);
});

test('Tracker history and Stats agree after undo, duplicate mail and out-of-order updates',async()=>{
  const {application:{id}}=await saveApplication(fixtureJob);
  const append=(eventId,day,kind,fields)=>appendEvent({
    id:eventId,applicationId:id,at:`2026-11-${day}T00:00:00Z`,kind,...fields
  });
  const read=async()=>{
    const application=await db.applications.get(id);
    const events=await db.events.where('applicationId').equals(id).toArray();
    return {application,history:applicationHistory(events).filter(({event})=>event.kind!=='stage'),
      overall:analyze({applications:[application],events}).overall};
  };
  await append('submit',20,'ats-receipt',{stage:'Applied'});
  await append('interview',22,'email',{stage:'Interview',messageId:'interview-mail'});
  assert.equal((await read()).overall.interviews,1);
  await undoEvent('interview');
  const first={resume:{name:'A.pdf'},cover:{name:'A-cover.pdf'}};
  await append('materials-a',21,'materials',{materials:first});
  await append('materials-b',23,'materials',{materials:{resume:{name:'B.pdf'},cover:null}});
  await undoEvent('materials-b');
  assert.deepEqual(await append('duplicate',22,'email',{stage:'Interview',messageId:'interview-mail'}),{duplicate:true});
  const undone=await read();
  assert.equal(undone.application.status,'Applied');
  assert.deepEqual(undone.application.materials,first);
  assert.equal(undone.overall.applications,1);
  assert.equal(undone.overall.interviews,0);
  assert.deepEqual(undone.history.map(({event,undone})=>[event.id,undone]),[
    ['materials-b',true],['interview',true],['materials-a',false],['submit',false]
  ]);

  await append('correction',25,'correction',{stage:'OA'});
  await append('earlier-confirmation',24,'email-confirmation',{stage:'Applied',messageId:'confirmation-mail'});
  assert.equal((await read()).application.status,'OA');
  await append('rejection',26,'email',{stage:'Rejected',messageId:'rejection-mail'});
  const final=await read();
  assert.equal(final.application.status,'Rejected');
  assert.deepEqual(final.application.materials,first);
  assert.deepEqual(final.overall,{applications:1,OA:1,interviews:0,offers:0,rejected:1,withdrawn:0,accepted:0});
  assert.deepEqual(final.history.filter(row=>!row.undone).map(({event})=>event.id),[
    'rejection','correction','earlier-confirmation','materials-a','submit'
  ]);
});

test('mode changes abort running attempts and suppress later request or notification starts',async()=>{
  const calls=[];
  const state={alarm:false,badge:null};
  globalThis.chrome={
    permissions:{contains:async()=>true},
    alarms:{get:async()=>state.alarm,create:async()=>{state.alarm=true;},clear:async()=>{state.alarm=false;}},
    action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async({text})=>{state.badge=text;}},
    notifications:{getAll:async()=>({'meshjob:job:example':true}),clear:async id=>{calls.push('clear:'+id);return true;},
      create:async id=>{calls.push('notify:'+id);return id;}}
  };
  const originalFetch=globalThis.fetch;
  let request;
  const started=new Promise(resolve=>{request=resolve;});
  globalThis.fetch=async (_url,{signal})=>{
    calls.push('fetch');request();
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  };
  try {
    const {runSource,setMode,notifyUrgent,arm,scopedFetch}=await import('../src/service.js');
    await db.sources.add(source);
    await appendEvent({id:'urgent-1',kind:'email',urgent:true,subject:'Schedule your interview'});
    await arm(); assert.equal(state.alarm,true);
    const running=runSource(source.id,{generation:0});
    const cancelled=assert.rejects(running,/abort/i);
    await started;
    await setMode('Paused');await cancelled;
    await notifyUrgent(0);await notifyUrgent(null);
    await assert.rejects(()=>scopedFetch(0)(source.endpoint),/stopped/);
    assert.deepEqual(calls,['fetch','clear:meshjob:job:example']);assert.equal(state.badge,'');assert.equal(state.alarm,false);
    const paused=await db.settings.get('settings');
    state.alarm=true;
    await setMode('Paused',{cleanupOnly:true});
    assert.equal(state.alarm,false);
    assert.deepEqual(await db.settings.get('settings'),paused);
    await setMode('Finished');
    assert.equal((await settings()).mode,'Finished');
    assert.equal((await settings()).generation,2);
    assert.equal((await db.sources.get(source.id)).lastCompleteAt,undefined);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
});

test('cross-source aliases converge and same-title different requisitions remain distinct',async()=>{
  const list=detectSource('https://github.com/example/jobs');
  await db.sources.bulkAdd([source,list]);
  const official=row(123);
  await saveSnapshot(list,{items:[{...official,key:list.id+':123',keys:[list.id+':123',...official.keys],official:false}]},0);
  await saveSnapshot(source,{items:[official,row(124)]},0);
  assert.equal(await db.jobs.count(),2);
  const actual=await db.jobs.where('keys').equals(official.key).first();
  assert.ok(actual.official);assert.equal(actual.sourceIds.length,2);
  const rows=await Promise.all([
    saveApplication({company:'Example',title:'Data analyst',url:official.url},{stage:'Preparing'}),
    saveApplication({company:'Example',title:'Data analyst',url:official.url},{stage:'Preparing'})
  ]);
  assert.equal(rows[0].application.id,rows[1].application.id);
  assert.equal(await db.applications.count(),1);
});

test('Gmail cursor recovers from expired history and leaves mailbox unchanged in read-only mode',async()=>{
  await updateSettings({gmail:true,markRead:false,gmailDays:7});
  await db.runtime.put({id:'gmail-cursor',kind:'gmail',base:'old',recover:false});
  const calls=[];
  const request=async (path,{query}={})=>{
    calls.push(path);
    if(path==='/history'){const error=new Error('expired');error.status=404;throw error;}
    if(path==='/profile') return {historyId:'recent'};
    if(path==='/messages'){
      assert.match(query.q,/after:\d+/);assert.match(query.q,/-in:spam/);
      return {messages:[]};
    }
    throw new Error('unexpected request');
  };
  await syncMail({config:await settings(),api:request});
  assert.deepEqual(calls,['/history','/profile','/messages']);
  assert.equal((await db.runtime.get('gmail-cursor')).base,'recent');
  assert.equal((await db.runtime.get('gmail-cursor')).recover,false);
});

test('older saved browser autofill payloads cannot pollute profile or preferences',async()=>{
  await db.settings.put({id:'settings',preferences:{titles:['Software Engineer','[{"id":"bad"}]'],industries:['[{"id":"1056"','"type":"INDUSTRY"']},
    profile:{givenName:'{"id":"wrong field"}',skills:['PyTorch','pytorch','C++'],summary:'{"example":true}'}});
  const state=await settings();
  assert.deepEqual(state.preferences.titles,['Software Engineer']);
  assert.deepEqual(state.preferences.industries,[]);
  assert.equal(state.profile.givenName,'');
  assert.deepEqual(state.profile.skills,['PyTorch','C++']);
  assert.equal(state.profile.summary,'{"example":true}');
});

test('mail failures name the cause and the fix',async()=>{
  const {signInError,mailStatusMessage,gmailHttp}=await import('../src/mail.js');
  assert.match(signInError('access_denied','','gmail'),/not allowed/);
  assert.match(signInError('invalid_request','AADSTS50011: The redirect URI specified does not match','outlook'),/redirect URI is missing.*AADSTS50011/);
  assert.match(signInError('unsupported_response_type',"AADSTS700054: response_type 'token' is not enabled for the application.",'outlook'),/Access tokens/);
  assert.match(signInError('invalid_client','','gmail'),/Client ID and redirect URI.*invalid_client/);
  assert.match(signInError('interaction_required','','outlook'),/sign in again/);
  assert.match(mailStatusMessage(403,'gmail'),/Gmail API is not enabled.*HTTP 403/);
  assert.match(mailStatusMessage(401,'outlook'),/Outlook sign-in expired/);
  await assert.rejects(gmailHttp('t',null,async()=>new Response('{}',{status:403}))('/profile'),/Gmail API is not enabled/);
  await assert.rejects(gmailHttp('t',null,async()=>{throw new TypeError('Failed to fetch');})('/profile'),/Could not reach Gmail/);
});

test('recent matches set a 30-minute floor for automatic boards outside the priority list',async()=>{
  const {checkMinutes}=await import('../src/domain.js');
  const board={provider:'greenhouse',interval:10,matchedAt:new Date().toISOString()};
  assert.equal(checkMinutes({...board,auto:true}),30);
  assert.equal(checkMinutes({...board,auto:true,interval:45}),45);
  assert.equal(checkMinutes({...board,auto:true,priority:true}),10);
  assert.equal(checkMinutes({...board,auto:false}),10);
});

test('quiet boards slow to every hour or 6 hours, unchanged jobs are not rewritten, jobs expire after a month',async()=>{
  const {checkMinutes}=await import('../src/domain.js');
  const {retainRecords}=await import('../src/discovery.js');
  const day=86_400_000, ago=ms=>new Date(Date.now()-ms).toISOString();
  assert.equal(checkMinutes({provider:'greenhouse',interval:10,matchedAt:ago(3*day)}),10);
  // A quiet board answering 304 Not Modified is checked hourly; others every 6 hours. Feeds keep their interval.
  assert.equal(checkMinutes({provider:'greenhouse',interval:10,addedAt:ago(20*day)}),60);
  assert.equal(checkMinutes({provider:'workday',interval:10,matchedAt:ago(3*day)}),10);
  assert.equal(checkMinutes({provider:'workday',interval:10,addedAt:ago(20*day)}),360);
  assert.equal(checkMinutes({provider:'github',interval:30,auto:true}),30);
  assert.equal(checkMinutes({provider:'github',interval:10,auto:true,matchedAt:ago(day)}),10);
  // A board the user just added starts fast; one added automatically from old listings starts quiet.
  assert.equal(checkMinutes({provider:'ashby',interval:10,addedAt:ago(day)}),10);
  assert.equal(checkMinutes({provider:'ashby',interval:10,auto:true,addedAt:ago(day),matchedAt:null}),60);
  assert.equal(checkMinutes({provider:'ashby',interval:10,auto:true,addedAt:ago(day),matchedAt:ago(2*day)}),30);
  await db.sources.add(source);
  await saveSnapshot(source,{items:[row(1)]},0,ago(60_000));
  const first=(await db.jobs.toArray())[0];
  let writes=0;
  const hook=()=>{writes++;};
  db.jobs.hook('updating',hook);db.jobs.hook('creating',hook);
  try {await saveSnapshot(source,{items:[row(1)]},0);} finally {db.jobs.hook('updating').unsubscribe(hook);db.jobs.hook('creating').unsubscribe(hook);}
  assert.equal(writes,0);
  assert.equal((await db.jobs.get(first.id)).members[source.id].lastSeenAt,undefined);
  await db.jobs.bulkAdd([
    {id:'closed-old',keys:['a'],urls:[],sourceIds:[],active:false,closedAt:ago(31*day),firstSeenAt:ago(40*day)},
    {id:'closed-new',keys:['b'],urls:[],sourceIds:[],active:false,closedAt:ago(5*day),firstSeenAt:ago(40*day)},
    {id:'closed-applied',keys:['c'],urls:[],sourceIds:[],active:false,closedAt:ago(90*day),firstSeenAt:ago(99*day)},
    {id:'closed-hidden',keys:['d'],urls:[],sourceIds:[],active:false,hidden:true,closedAt:ago(90*day),firstSeenAt:ago(99*day)},
    {id:'old-lead',keys:['e'],urls:[],sourceIds:[],active:true,lead:true,firstSeenAt:ago(45*day)}
  ]);
  await db.applications.add({id:'app-1',jobId:'closed-applied',status:'Applied'});
  await db.usage.bulkAdd([{id:'u-old',month:'2020-01',day:'2020-01-02',kind:'match',cost:.01},{id:'u-now',month:nowISO().slice(0,7),day:nowISO().slice(0,10),kind:'match',cost:.01}]);
  await retainRecords(await settings(),null);
  assert.deepEqual((await db.jobs.toArray()).map(job=>job.id).filter(id=>id!==first.id).sort(),['closed-applied','closed-hidden'],
    'a job first seen more than a month ago leaves even if it closed recently; applied and hidden jobs stay');
  assert.deepEqual((await db.usage.toArray()).map(row=>row.id),['u-now'],'usage records are kept for 13 months');
});

test('only jobs with a wanted title are stored; a title change drops the rest and reads every board in full',async()=>{
  const {retainRecords,refreshBoards}=await import('../src/discovery.js');
  const {removeSource}=await import('../src/service.js');
  await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Data Analyst']}}));
  const auto={...source,auto:true,addedBy:'SimplifyJobs New Grad',enabled:true};
  await db.sources.add(auto);
  const older=new Date(Date.now()-4*60_000).toISOString();
  const expired={...row(3,'Old opening'),postedAt:new Date(Date.now()-40*86_400_000).toISOString()};
  await saveSnapshot(auto,{items:[row(1),row(2,'Line Cook'),expired]},0,older);
  assert.deepEqual((await db.jobs.toArray()).map(job=>job.title),['Data analyst']);
  assert.equal((await db.sources.get(auto.id)).count,3,'the board counts every open job');
  const analyst=(await db.jobs.toArray())[0];
  await db.jobs.add({...analyst,id:'hidden-analyst',keys:['ha'],urls:[],hidden:true});
  await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Accountant'],freshnessHours:24}}));
  await retainRecords(await settings(),null);
  assert.deepEqual((await db.jobs.toArray()).map(job=>job.id),['hidden-analyst'],'a hidden job stays; an unwanted title leaves');
  await refreshBoards();
  assert.equal((await db.sources.get(auto.id)).fullNext,true);
  // A removed board closes the jobs it listed.
  const mine={...detectSource('https://job-boards.greenhouse.io/mine'),name:'Mine',enabled:true};
  await db.sources.add(mine);
  await saveSnapshot(mine,{items:[{...row(7,'Staff Accountant'),key:mine.id+':7',keys:[mine.id+':7'],url:mine.url+'/jobs/7'}]},0);
  assert.ok(await db.jobs.filter(job=>job.sourceIds.includes(mine.id)).first());
  await removeSource(mine.id);
  assert.ok(await db.runtime.get('removed:'+mine.id));
  assert.equal((await db.jobs.filter(job=>job.url===mine.url+'/jobs/7').first()).active,false);
});

test('shown jobs heal themselves: missing descriptions are queued and one description is scored once',async()=>{
  const {backfillCandidates}=await import('../src/service.js');
  const {evaluateCandidate,scoringKey}=await import('../src/intelligence.js');
  const config=await updateSettings(current=>({...current,onboarded:true,autoMatch:false,preferences:{...current.preferences,titles:['Software Engineer'],seniority:['Entry']}}));
  await db.sources.add(source);
  const now=new Date().toISOString();
  const base={urls:[],active:true,official:true,company:'Stripe',title:'Software Engineer, Backend',postedAt:now,firstSeenAt:now,
    members:{[source.id]:{active:true,official:true,key:'k'}},sourceIds:[source.id]};
  await db.jobs.bulkAdd([{...base,id:'sf',keys:['k1'],location:'South San Francisco'},{...base,id:'sea',keys:['k2'],location:'Seattle'},
    {...base,id:'old',keys:['k3'],postedAt:'2020-01-01T00:00:00Z',firstSeenAt:'2020-01-01T00:00:00Z'},
    {...base,id:'senior',keys:['k4'],title:'Senior Software Engineer',seniority:'Senior'}]);
  assert.equal(await backfillCandidates(config,config.generation),2);
  assert.equal(await backfillCandidates(config,config.generation),0,'runs at most every 10 minutes');
  assert.deepEqual((await db.runtime.where('kind').equals('candidate').toArray()).map(row=>row.jobId).sort(),['sea','sf']);
  // Both cities share one description: Claude is asked once, and the level it reads fills the gap.
  await db.jobs.where('id').anyOf('sf','sea').modify({jd:'Build payment systems.',jdHash:'same-jd',
    sponsorship:{status:'Confirmed',items:[{text:'We offer visa sponsorship.',scope:'visa sponsorship',status:'Confirmed'}]}});
  let calls=0;
  const provider={evaluateJob:async()=>{calls++;return {skills:70,experience:60,seniority:40,domain:50,strengths:['APIs'],gaps:['Payments'],confidence:'Medium',
    levels:['Mid'],minYears:null,visaAssessment:{status:'Unknown',refs:[]}};}};
  const first=await evaluateCandidate(await db.jobs.get('sf'),config,provider,null);
  const second=await evaluateCandidate(await db.jobs.get('sea'),config,provider,null);
  assert.equal(calls,1);assert.equal(first.score,second.score);
  const sea=await db.jobs.get('sea');
  assert.equal(sea.seniority,'Mid');assert.equal(sea.seniorityBasis,'claude');
  assert.ok(sea.matchKey.startsWith(await scoringKey(config)+':'));
  // Filtering on Entry now hides the role Claude read as Mid.
  assert.equal(preferenceDecision(sea,config.preferences).eligible,false);
});
test('Claude reads the country of a job whose location and title do not say, and then excludes the foreign job',async()=>{
  const {evaluateCandidate}=await import('../src/intelligence.js');
  const config=await updateSettings(current=>({...current,onboarded:true,preferences:{...current.preferences,titles:['Account Executive'],seniority:[]}}));
  const now=new Date().toISOString();
  const base={urls:[],active:true,official:true,company:'Cloud',postedAt:now,firstSeenAt:now,members:{},sourceIds:[],jd:'Sell to enterprises.',jdHash:'jd-ae'};
  await db.jobs.bulkAdd([{...base,id:'ae-hybrid',keys:['ae1'],title:'Account Executive',location:'Hybrid'},
    {...base,id:'ae-us',keys:['ae2'],title:'Account Executive',location:'Austin, TX'},
    {...base,id:'ae-title',keys:['ae3'],title:'Account Executive - UK & NL',location:'DTNL, DTUK',jdHash:'jd-ae-foreign'}]);
  assert.equal(preferenceDecision(await db.jobs.get('ae-title'),config.preferences).eligible,false,'the title names the countries');
  const sent=[];
  const provider={evaluateJob:async payload=>{sent.push(payload);return {skills:70,experience:60,seniority:50,domain:40,strengths:[],gaps:[],confidence:'High',
    levels:[],minYears:null,visaAssessment:{status:'Unknown',refs:[]},countries:['Mexico']};}};
  assert.equal(preferenceDecision(await db.jobs.get('ae-hybrid'),config.preferences).eligible,true,'unknown country passes until read');
  await evaluateCandidate(await db.jobs.get('ae-hybrid'),config,provider,null);
  await evaluateCandidate(await db.jobs.get('ae-us'),config,provider,null);
  assert.equal(await evaluateCandidate(await db.jobs.get('ae-title'),config,provider,null),null);
  assert.equal(sent.length,2,'unknown and known locations use separate reads; confirmed foreign jobs are skipped');
  assert.equal(sent[0].role.location,'Hybrid');
  assert.equal(sent[1].role.location,undefined);
  assert.deepEqual(sent.map(row=>row.readCountries),[true,false]);
  const hybrid=await db.jobs.get('ae-hybrid'), us=await db.jobs.get('ae-us');
  assert.deepEqual(hybrid.aiCountries,['Mexico']);
  assert.equal(us.aiCountries,undefined,'the location already names the country');
  assert.equal(preferenceDecision(hybrid,config.preferences).eligible,false);
  assert.ok(preferenceDecision(hybrid,config.preferences).reasons.includes('Outside the United States'));
  assert.equal(preferenceDecision(us,config.preferences).eligible,true);
  await saveApplication(null,{jobId:'ae-title'});
  assert.ok(await evaluateCandidate(await db.jobs.get('ae-title'),config,provider,null));
  assert.equal(sent.length,3);
  assert.equal(sent[2].readCountries,false);
});
test('shared match scores distinguish title, company, prompt text and ordered visa evidence',async()=>{
  const {evaluateCandidate}=await import('../src/intelligence.js');
  const config=await settings();
  const jd='Build payment systems in C++.';
  const citation={text:'We offer visa sponsorship.',scope:'visa sponsorship',status:'Confirmed'};
  const policy={text:'No sponsorship for this role.',scope:'visa sponsorship',status:'Not Supported'};
  const base={active:true,official:true,company:'Stripe',title:'C++ Software Engineer',location:'Seattle, WA',jd,jdHash:await hash(normalized(jd)),
    sponsorship:{status:'Confirmed',items:[citation,policy]}};
  const jobs=[
    {...base,id:'original'},
    {...base,id:'title',title:'C# Software Engineer'},
    {...base,id:'company',company:'Cloud'},
    {...base,id:'description',jd:'Build payment systems in C#.'},
    {...base,id:'shorter',sponsorship:{status:'Confirmed',items:[citation]}},
    {...base,id:'reordered',sponsorship:{status:'Confirmed',items:[policy,citation]}},
    {...base,id:'scope',sponsorship:{status:'Confirmed',items:[{...citation,scope:'employer policy'},policy]}},
    {...base,id:'status',sponsorship:{status:'Confirmed',items:[{...citation,status:'Likely'},policy]}},
    {...base,id:'text',sponsorship:{status:'Confirmed',items:[{...citation,text:'We sponsor work visas.'},policy]}}
  ];
  await db.jobs.bulkAdd(jobs);
  const sent=[];
  const provider={evaluateJob:async payload=>{
    sent.push(payload);
    return {skills:70,experience:60,seniority:50,domain:40,levels:[],visaAssessment:{refs:[payload.visa.length-1,6]}};
  }};
  for(const [index,job] of jobs.entries()) {
    const match=await evaluateCandidate(job,config,provider,null);
    assert.equal(sent.length,index+1,job.id);
    assert.deepEqual(match.visaAssessment.refs,[job.sponsorship.items.length-1],job.id);
    assert.deepEqual((await db.jobs.get(job.id)).match,match,job.id);
  }
  const twin={...base,id:'twin',title:' C++  Software Engineer ',location:'Austin, TX'};
  await db.jobs.add(twin);
  await evaluateCandidate(twin,config,provider,null);
  assert.equal(sent.length,jobs.length,'title spacing and a known-country city preserve the same prompt');
});
test('shared match scores reuse the six clipped visa citations and keep each job’s sponsorship status',async()=>{
  const {evaluateCandidate}=await import('../src/intelligence.js');
  const config=await settings();
  const citation={text:'a'.repeat(150)+' first suffix',scope:'visa sponsorship',status:'Confirmed'};
  const items=Array.from({length:6},()=>citation);
  const base={active:true,official:true,company:'Stripe',title:'Software Engineer',location:'Seattle, WA',jd:'Build payment systems.',
    sponsorship:{status:'Confirmed',items}};
  const first={...base,id:'first'};
  const second={...base,id:'second',sponsorship:{status:'Not Supported',items:[
    {...citation,text:'a'.repeat(150)+' second suffix'},...items.slice(1),{...citation,status:'Not Supported'}
  ]}};
  await db.jobs.bulkAdd([first,second]);
  let calls=0;
  const provider={evaluateJob:async({visa})=>{
    calls++;
    assert.equal(visa.length,6);
    assert.equal(visa[0].text,'a'.repeat(150));
    return {skills:70,experience:60,seniority:50,domain:40,levels:[],visaAssessment:{refs:[5,6]}};
  }};
  assert.deepEqual((await evaluateCandidate(first,config,provider,null)).visaAssessment,{status:'Confirmed',refs:[5],evidenceHash:await hash(JSON.stringify(first.sponsorship.items))});
  assert.deepEqual((await evaluateCandidate(second,config,provider,null)).visaAssessment,{status:'Not Supported',refs:[5],evidenceHash:await hash(JSON.stringify(second.sponsorship.items))});
  assert.equal(calls,1);
});
test('cached matches clear stale evidence references without rescoring',async()=>{
  const {evaluateCandidate}=await import('../src/intelligence.js');
  const config=await settings();
  const items=[{text:'We offer visa sponsorship.',status:'Confirmed',scope:'visa sponsorship'},
    {text:'See the employer policy.',status:'Likely',scope:'employer policy'}];
  const job={id:'visa',active:true,official:true,company:'Example',title:'Engineer',location:'Seattle, WA',
    jd:'Build payment systems.',sponsorship:{status:'Confirmed',items}};
  await db.jobs.add(job);
  const scored=await evaluateCandidate(job,config,{evaluateJob:async()=>({
    skills:70,experience:60,seniority:50,domain:40,levels:[],visaAssessment:{refs:[0]}
  })},null);
  const stored=await db.jobs.get(job.id);
  assert.equal(scored.visaAssessment.evidenceHash,await hash(JSON.stringify(items)));
  const provider={evaluateJob:()=>assert.fail('the match must be reused')};
  assert.deepEqual((await evaluateCandidate(stored,config,provider,null)).visaAssessment.refs,[0]);
  const refreshed={...stored,sponsorship:{status:'Likely',items:items.toReversed()}};
  const match=await evaluateCandidate(refreshed,config,provider,null);
  assert.equal(match.score,scored.score);
  assert.deepEqual(match.visaAssessment,{...scored.visaAssessment,status:'Likely',refs:[]});
  const legacy={...stored,match:{...stored.match,visaAssessment:{status:'Confirmed',refs:[0]}}};
  assert.deepEqual((await evaluateCandidate(legacy,config,provider,null)).visaAssessment.refs,[]);
  assert.deepEqual((await db.jobs.get(job.id)).match,scored);
});

test('match writes reject changes to company or visa evidence during a Claude call',async()=>{
  const {evaluateCandidate}=await import('../src/intelligence.js');
  const config=await settings();
  const base={active:true,official:true,company:'Stripe',title:'Software Engineer',location:'Seattle, WA',jd:'Build payment systems.',
    sponsorship:{status:'Confirmed',items:[{text:'We offer visa sponsorship.',scope:'visa sponsorship',status:'Confirmed'}]}};
  const changes=[{company:'Cloud'},{sponsorship:{status:'Unknown',items:[]}}];
  for(const [index,change] of changes.entries()) {
    const job={...base,id:'job-'+index,jdHash:'jd-'+index,jd:base.jd+' Team '+index};
    await db.jobs.add(job);
    let calls=0;
    const provider={evaluateJob:async({visa})=>{
      if(++calls===1) await db.jobs.update(job.id,change);
      return {skills:70,experience:60,seniority:50,domain:40,levels:[],visaAssessment:{refs:visa.length?[0]:[]}};
    }};
    await evaluateCandidate(job,config,provider,null);
    const current=await db.jobs.get(job.id);
    assert.equal(current.match,undefined);
    const match=await evaluateCandidate(current,config,provider,null);
    assert.equal(calls,2);
    assert.deepEqual(match.visaAssessment.refs,change.sponsorship?[]:[0]);
    assert.deepEqual((await db.jobs.get(job.id)).match,match);
  }
});
test('an existing match with the pre-upgrade job key needs no Claude call',async()=>{
  const {evaluateCandidate,relevantFacts}=await import('../src/intelligence.js');
  const config=await settings();
  const job={id:'existing',active:true,official:true,company:'Stripe',title:'Software Engineer',location:'Seattle, WA',jd:'Build payment systems.'};
  const jdHash=await hash(normalized(job.jd));
  const oldBasis=JSON.stringify(['rubric:5',config.model,relevantFacts(config.profile)])+JSON.stringify(config.defaultResume??'')+'[]';
  const matchKey=(await hash(oldBasis)).slice(0,24)+':'+jdHash+':'+(await hash(normalized(job.title))).slice(0,12);
  const match={score:75,visaAssessment:{status:'Unknown',refs:[]}};
  const stored={...job,jdHash,matchKey,match};
  await db.jobs.add(stored);
  let calls=0;
  const provider={evaluateJob:async()=>{calls++;return {skills:70,experience:60,seniority:50,domain:40,visaAssessment:{refs:[]}};}};
  assert.deepEqual(await evaluateCandidate(await db.jobs.get(job.id),config,provider,null),match);
  assert.equal(calls,0);
  assert.deepEqual(await db.jobs.get(job.id),stored);
});
test('each job is scored with its closest resume, and resume updates rescore only what changed',async()=>{
  const {evaluateCandidate,pickResume,scoringKey}=await import('../src/intelligence.js');
  const config=await updateSettings(current=>({...current,onboarded:true,preferences:{...current.preferences,titles:['Machine Learning Engineer','Data Analyst']}}));
  const now=new Date().toISOString();
  const base={urls:[],active:true,official:true,company:'Acme',location:'Seattle, WA',postedAt:now,firstSeenAt:now,members:{},sourceIds:[]};
  await db.jobs.bulkAdd([
    {...base,id:'ml',keys:['k1'],title:'Machine Learning Engineer',jd:'Train ranking models with PyTorch and ship them to production.',jdHash:'jd-ml'},
    {...base,id:'data',keys:['k2'],title:'Data Analyst',jd:'Build SQL dashboards and explain metrics to the business.',jdHash:'jd-data'}]);
  const pdf=body=>new File(['%PDF-1.4\n'+body],'resume.pdf',{type:'application/pdf'});
  const mlText='Machine learning engineer. Trained PyTorch ranking models, built feature pipelines and shipped models to production. '.repeat(3);
  const dataText='Data analyst. Wrote SQL, built dashboards in Looker and explained metrics to business partners every week. '.repeat(3);
  const A=(await storeMaterial({file:pdf('A'),text:mlText,type:'resume',label:'Machine Learning Engineer'})).item;
  const B=(await storeMaterial({file:pdf('B'),text:dataText,type:'resume',label:'Data Analyst'})).item;
  const sent=[];
  const provider={evaluateJob:async(payload,stable)=>{sent.push({title:payload.role.title,resume:stable.resume});
    return {skills:70,experience:60,seniority:50,domain:40,strengths:[],gaps:[],confidence:'High',levels:[],minYears:null,visaAssessment:{status:'Unknown',refs:[]}};}};
  const score=async()=>{for(const id of ['ml','data']) await evaluateCandidate(await db.jobs.get(id),await settings(),provider,null);};
  await score();
  assert.equal(sent.length,2);
  assert.equal((await db.jobs.get('ml')).match.resumeId,A.id);assert.equal((await db.jobs.get('data')).match.resumeId,B.id);
  assert.match(sent.find(call=>call.title==='Machine Learning Engineer').resume,/PyTorch/);
  // Re-exporting the same resume marks scores stale and triggers a check, but Claude is not asked again.
  await db.runtime.put({id:'run:backfill',kind:'lease',expiresAt:Date.now()+600_000});
  await storeMaterial({id:A.id,file:pdf('A2'),text:mlText,type:'resume',label:'Machine Learning Engineer'});
  assert.equal(await db.runtime.get('run:backfill'),undefined);
  const stale=await db.jobs.get('ml');
  assert.ok(stale.match,'old score stays visible');assert.ok(!stale.matchKey.startsWith(await scoringKey(config)+':'));
  await score();
  assert.equal(sent.length,2);assert.equal((await db.jobs.get('ml')).match.resumeRevision,2);
  // Changing A's text rescores only the job A was chosen for; reverting it reuses the cached result.
  await storeMaterial({id:A.id,file:pdf('A3'),text:mlText+' Also led an LLM evaluation project.',type:'resume',label:'Machine Learning Engineer'});
  await score();
  assert.deepEqual(sent.slice(2).map(call=>call.title),['Machine Learning Engineer']);
  await storeMaterial({id:A.id,file:pdf('A4'),text:mlText,type:'resume',label:'Machine Learning Engineer'});
  await score();
  assert.equal(sent.length,3);
  // A resume without usable text never triggers Claude; deleting B moves its job to A, which is scored once.
  await storeMaterial({file:pdf('C'),text:'Scanned.',type:'resume',label:'Data Analyst scan'});
  await score();
  assert.equal(sent.length,3);
  const {removeMaterial}=await import('../src/materials.js');
  await removeMaterial(B.id);
  await score();
  assert.equal(sent.length,4);assert.equal((await db.jobs.get('data')).match.resumeId,A.id);
  // Ties go to the default resume; long non-Latin text is cut to a safe byte size.
  const twin=[{id:'r1',type:'resume',label:'Resume',text:mlText},{id:'r2',type:'resume',label:'Resume',text:mlText}];
  assert.equal(pickResume({title:'Engineer',jd:''},twin,'r2').id,'r2');
  await storeMaterial({id:A.id,file:pdf('A5'),text:'机器学习工程师'.repeat(1000),type:'resume',label:'Machine Learning Engineer'});
  await score();
  assert.ok(new TextEncoder().encode(sent.at(-1).resume).length<=6000);
});
test('early-career lists are added for the preferred levels only when they hold a matching job, and leave when they no longer do',async()=>{
  const {ensureFeeds}=await import('../src/service.js');
  const originalFetch=globalThis.fetch, requested=[];
  const listing=(title,level)=>JSON.stringify([{url:'https://job-boards.greenhouse.io/acme/jobs/'+(level==='Intern'?2:1),title,company_name:'Acme',active:true,is_visible:true,locations:['Remote']}]);
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async url=>{url=String(url);requested.push(url);
    return new Response(url.includes('New-Grad')?listing('Software Engineer'):url.includes('Internships')?listing('Software Engineer Intern','Intern'):'# empty',{status:200});};
  const again=()=>db.runtime.delete('run:feeds');
  try {
    // Lists without a job for these titles are not added, and are read again after a week.
    let config=await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Registered Nurse'],seniority:['Entry']}}));
    assert.equal(await ensureFeeds(config,null),0);
    assert.equal(await db.sources.count(),0);
    assert.equal(requested.length,3);
    await again();assert.equal(await ensureFeeds(config,null),0);assert.equal(requested.length,3,'not read again within the week');
    await db.runtime.where('kind').equals('probe').delete();await again();
    config=await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Software Engineer'],seniority:['Entry']}}));
    assert.equal(await ensureFeeds(config,null),1,'only the list with a matching job');
    const grad=(await db.sources.toArray())[0];
    assert.ok(grad.provider==='github'&&grad.auto&&grad.addedBy==='Your levels'&&grad.enabled&&grad.tenant==='SimplifyJobs/New-Grad-Positions');
    await again();assert.equal(await ensureFeeds(config,null),0,'idempotent');
    // A removed list stays removed.
    await db.sources.delete(grad.id);await db.runtime.put({id:'removed:'+grad.id,kind:'removed',expiresAt:8.64e15});
    await db.runtime.where('kind').equals('probe').delete();await again();
    config=await updateSettings(current=>({...current,preferences:{...current.preferences,seniority:['Entry','Intern']}}));
    assert.equal(await ensureFeeds(config,null),1,'only the internship list is new');
    assert.ok(!await db.sources.get(grad.id));
    // A list added for the levels leaves when nothing in it passes the filters any more.
    const intern=(await db.sources.toArray())[0];
    await db.sources.update(intern.id,{lastCompleteAt:nowISO()});
    await db.jobs.add({id:'intern-job',keys:['k'],urls:[],sourceIds:[intern.id],members:{[intern.id]:{active:true}},active:true,title:'Software Engineer Intern',company:'Acme',seniority:'Intern'});
    await again();assert.equal(await ensureFeeds(config,null),0);
    assert.ok(await db.sources.get(intern.id),'kept while it has a matching job');
    config=await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Accountant']}}));
    await again();await ensureFeeds(config,null);
    assert.ok(!await db.sources.get(intern.id));
    assert.ok(!await db.runtime.get('removed:'+intern.id),'it may come back when the titles change');
    assert.equal((await db.jobs.get('intern-job')).active,false);
    config=await updateSettings(current=>({...current,preferences:{...current.preferences,seniority:[]}}));
    await db.sources.clear();await again();
    assert.equal(await ensureFeeds(config,null),0,'no level preference adds nothing');
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
});
test('a board that stays gone for a day is retried weekly and leaves the attention count until it recovers',async()=>{
  const {SourceError}=await import('../src/sources.js');
  const {DORMANT_RETRY_MS}=await import('../src/discovery.js');
  await db.sources.add({...source,lastCompleteAt:new Date(Date.now()-3*86400000).toISOString()});
  const gone=new SourceError('Source returned HTTP 404',404);
  await sourceFailure(source,gone,0,new Date(Date.now()-25*3600000).toISOString());
  assert.equal((await db.sources.get(source.id)).dormant,false);
  await sourceFailure(source,gone,0,nowISO());
  let stored=await db.sources.get(source.id);
  assert.equal(stored.dormant,true);assert.ok(stored.nextAt>Date.now()+DORMANT_RETRY_MS-60000);
  await sourceFailure(source,new SourceError('Source returned HTTP 503',503),0,nowISO());
  await db.sources.update(source.id,{failingSince:null,dormant:false,failures:0});
  await sourceFailure(source,new SourceError('Source returned HTTP 503',503),0,new Date(Date.now()-48*3600000).toISOString());
  await sourceFailure(source,new SourceError('Source returned HTTP 503',503),0,nowISO());
  assert.equal((await db.sources.get(source.id)).dormant,false,'outages are not treated as gone');
  await db.sources.update(source.id,{dormant:true,failingSince:nowISO()});
  await saveSnapshot(source,{items:[row(1)]},0);
  stored=await db.sources.get(source.id);
  assert.equal(stored.dormant,false);assert.equal(stored.failingSince,null);
});
test('candidate batches take recent rows newest-first and fill remaining slots with the oldest backlog',async()=>{
  const source=detectSource('https://job-boards.greenhouse.io/example');
  await db.sources.put({...source,enabled:true});
  const config={...await settings(),autoMatch:false};
  const now=Date.now();
  const queue=async(prefix,count,firstCreatedAt)=>{
    const rows=Array.from({length:count},(_,index)=>{
      const id=prefix+index, createdAt=firstCreatedAt+index*60_000;
      const job={id,active:true,official:true,title:'Software Engineer',company:'Example',location:'Seattle, WA',
        url:source.url+'/jobs/'+index,firstSeenAt:new Date(createdAt).toISOString()};
      return {job,candidate:{id:'candidate:'+id,kind:'candidate',jobId:id,sourceId:source.id,
        createdAt,expiresAt:createdAt+86_400_000,nextAt:0,item:{...job,jd:'Build and maintain software.'}}};
    });
    await db.jobs.bulkAdd(rows.map(row=>row.job));
    await db.runtime.bulkAdd(rows.map(row=>row.candidate));
    return rows.map(row=>row.job.id);
  };
  const readIds=async()=>new Set((await db.jobs.toArray()).filter(job=>job.jd).map(job=>job.id));
  const old=await queue('old-',200,now-6*3_600_000);
  const recent=await queue('recent-',3,now-30*60_000);

  await candidateBatch(config,null);
  assert.deepEqual(await readIds(),new Set([...recent,...old.slice(0,9)]));
  await candidateBatch(config,null);
  assert.deepEqual(await readIds(),new Set([...recent,...old.slice(0,21)]));

  const moreRecent=await queue('more-recent-',13,now-20*60_000);
  await candidateBatch(config,null);
  assert.deepEqual(await readIds(),new Set([...recent,...old.slice(0,21),...moreRecent.slice(1)]));
});

test('jobs confirmed only by their posting page (career index, list lead) are scored instead of stuck in Scoring',async()=>{
  const {backfillCandidates,POSTING_CHECK}=await import('../src/service.js');
  const config=await updateSettings(current=>({...current,onboarded:true,autoMatch:true,preferences:{...current.preferences,titles:['Software Engineer'],seniority:[]}}));
  const now=nowISO();
  // Stored the way storeOfficialCareerPosting stores a Google Careers index job: only the posting-check member.
  await db.jobs.add({id:'google-index',keys:['google:1'],urls:[],active:true,official:true,lead:true,company:'Google',
    title:'Software Engineer, Core Query Optimization',location:'Kirkland, WA, USA',firstSeenAt:now,lastAbsentAt:now,updatedAt:now,
    url:'https://www.google.com/about/careers/applications/jobs/results/1-software-engineer',careerIndexId:'careers:google',
    members:{[POSTING_CHECK]:{active:true,official:true,key:'google:1',firstSeenAt:now}},sourceIds:[POSTING_CHECK],
    jd:'Build query optimizers in C++.',jdHash:'google-jd',jdAt:now});
  let scored=0;
  const originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async()=>{scored++;return Response.json({usage:{input_tokens:3000,output_tokens:300},stop_reason:'end_turn',
    content:[{type:'text',text:JSON.stringify({skills:80,experience:70,seniority:90,domain:60,strengths:[],gaps:[],confidence:'High',levels:[],minYears:null,visaAssessment:{status:'Unknown',refs:[]},countries:[]})}]});};
  try {
    assert.equal(await backfillCandidates(config,null),1);
    await candidateBatch(config,null);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  const job=await db.jobs.get('google-index');
  assert.equal(scored,1);assert.ok(job.match?.score>0,'the stored description is scored');
  assert.equal(await db.runtime.get('candidate:google-index'),undefined);
  assert.equal(job.jd,'Build query optimizers in C++.','no board read replaces the description');
  await db.jobs.delete('google-index');
});
test('postings on sites without an adapter are read by Claude through web fetch, then scored; closed search leads are dropped',async()=>{
  const {readPendingPostings}=await import('../src/service.js');
  const config=await updateSettings(current=>({...current,onboarded:true,autoMatch:true,preferences:{...current.preferences,titles:['Software Engineer'],seniority:[]}}));
  const now=nowISO();
  const base={active:true,official:false,members:{},sourceIds:[],firstSeenAt:now,company:'Oracle Example',location:'Austin, TX'};
  await db.jobs.bulkAdd([
    {...base,id:'listed',keys:['list:1'],url:'https://careers.example-hcm.com/jobs/101',urls:[],title:'Software Engineer',listedAt:now},
    {...base,id:'lead',keys:['lead:2'],url:'https://jobs.example.org/roles/7',urls:[],title:'Software Engineer II',lead:true,pendingRead:true},
    {...base,id:'ats',keys:['ats:3'],url:'https://job-boards.greenhouse.io/acme/jobs/123',urls:[],title:'Software Engineer',listedAt:now}]);
  const bodies=[];
  const originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);bodies.push(body);
    const reading=body.system.includes('Fetch the posting url');
    const page=reading?JSON.parse(body.messages[0].content).url:'';
    const text=reading ? (page.endsWith('/101')
      ? {found:true,open:true,title:'Software Engineer',company:'Oracle Example',location:'Austin, TX',country:'United States',workMode:'Hybrid',employmentType:'Full-time',postedDate:null,description:'Build billing services in Java. 0-1 years of experience. We sponsor visas.'}
      : {found:true,open:false,title:null,company:null,location:null,country:null,workMode:null,employmentType:null,postedDate:null,description:null})
      : {skills:80,experience:70,seniority:90,domain:60,strengths:[],gaps:[],confidence:'High',levels:[],minYears:null,visaAssessment:{status:'Unknown',refs:[]},countries:[]};
    return Response.json({usage:{input_tokens:3000,output_tokens:300},stop_reason:'end_turn',
      content:[...(reading?[{type:'server_tool_use',name:'web_fetch',input:{url:page}}]:[]),{type:'text',text:JSON.stringify(text)}]});
  };
  try {
    assert.equal(await readPendingPostings(config,null),1);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  const reads=bodies.filter(body=>body.tools?.[0]?.name==='web_fetch');
  assert.equal(reads.length,2,'the ATS-listed job waits for its board instead');
  assert.ok(reads.every(body=>body.tools[0].type==='web_fetch_20250910'&&body.tools[0].max_uses===1));
  assert.deepEqual(reads.map(body=>body.tools[0].allowed_domains[0]).sort(),['careers.example-hcm.com','jobs.example.org']);
  const listed=await db.jobs.get('listed');
  assert.match(listed.jd,/billing services/);assert.equal(listed.verifiedBy,'Claude read careers.example-hcm.com');
  assert.equal(listed.seniority,'Entry');assert.deepEqual(listed.countries,['United States']);assert.equal(listed.workMode,'Hybrid');
  assert.equal(listed.match.score,matchScoreOf({skills:80,experience:70,seniority:90,domain:60}));
  assert.equal(await db.jobs.get('lead'),undefined,'a closed search lead is dropped');
  assert.equal((await db.jobs.get('ats')).jd,undefined);
  function matchScoreOf(s){return Math.round(s.skills*.5+s.experience*.3+s.seniority*.15+s.domain*.05);}
});
test('an Ashby source may read its hosted board, but scoped fetches stay on the provider',async()=>{
  const {scopedFetch}=await import('../src/service.js');
  const originalFetch=globalThis.fetch, seen=[];
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async url=>{seen.push(url);return new Response('ok');};
  try {
    const fetcher=scopedFetch(null,null,'https://api.ashbyhq.com');
    await fetcher('https://jobs.ashbyhq.com/evenup');
    await assert.rejects(()=>fetcher('https://job-boards.greenhouse.io/evenup'),/not granted/);
    await assert.rejects(()=>scopedFetch(null,null,'https://boards-api.greenhouse.io')('https://jobs.ashbyhq.com/evenup'),/not granted/);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.deepEqual(seen,['https://jobs.ashbyhq.com/evenup']);
});
test('Claude names other titles once per target title; only useful ones are kept, they leave with their title and stay deleted',async()=>{
  const {ensureTitleAliases}=await import('../src/service.js');
  const {titleMatch}=await import('../src/domain.js');
  const originalFetch=globalThis.fetch;
  let calls=0;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{calls++;
    const asked=JSON.parse(JSON.parse(options.body).messages[0].content).titles;
    const answers={'Data Scientist':['Applied Scientist','Research Scientist','DS','Data Science','data scientist','Analyst','Quantitative Scientist'],'Product Manager':['Product Owner','APM','Product Lead','Product Strategist','Solutions Engineer']};
    return Response.json({usage:{input_tokens:200,output_tokens:80},stop_reason:'end_turn',
      content:[{type:'text',text:JSON.stringify({titles:asked.map(title=>({title,alternatives:answers[title]}))})}]});};
  try {
    // Saved by an earlier version: a broad title and one the built-in matching already covers are cleaned away.
    let config=await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Data Scientist'],aliases:['Quant researcher','Field Engineer','Applied Scientist']}}));
    assert.equal(await ensureTitleAliases(config,null),2);
    config=await settings();
    // Kept: titles the built-in matching misses. Dropped: covered ones (Applied Scientist, Data Science) and broad ones (Analyst).
    assert.deepEqual(config.preferences.aliases,['Quant researcher','Research Scientist','Quantitative Scientist']);
    assert.ok(titleMatch('Applied Scientist, Ads',config.preferences));
    await db.runtime.delete('run:aliases');
    assert.equal(await ensureTitleAliases(config,null),0);assert.equal(calls,1,'asked once per title');
    // The user deletes one; it does not come back.
    config=await updateSettings(current=>({...current,preferences:{...current.preferences,aliases:current.preferences.aliases.filter(alias=>alias!=='Research Scientist')}}));
    await ensureTitleAliases(config,null);
    assert.ok(!(await settings()).preferences.aliases.includes('Research Scientist'));
    // Switching titles drops the old title's aliases and asks about the new one.
    config=await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Product Manager']}}));
    await db.runtime.delete('run:aliases');
    await ensureTitleAliases(config,null);
    assert.deepEqual((await settings()).preferences.aliases,['Quant researcher','Product Strategist']);
    assert.equal(calls,2);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
});
test('field forms and role groups widen recall without joining separate title parts',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Product Manager','Product Management Intern (2027)');yes('Product Manager','Product Lead, Payments');
  yes('Product Manager','Manager, Product - Engineering');yes('Developer Advocate','Developer Evangelist, Cloud');
  yes('Data Scientist','Data Science Intern');yes('Data Scientist','AI Applied Scientist');
  yes('DevOps Engineer','Site Reliability Engineer');yes('Product Designer','Product Design New Grad');
  no('Product Designer','Product/Design Recruiter');no('Data Analyst','Data & Analytics Consultant');
  no('Software Engineer','Principal Product Marketing Manager, Application Development');
  no('Product Manager','Service Technician (PM Shift)');no('Manager','Product Management Intern');
});
test('a pricier model can still search: each call only has to fit the daily and monthly budget',async()=>{
  const config=await updateSettings({model:'claude-sonnet-5-5',budget:10,dailyBudget:2});
  const fetcher=async()=>Response.json({usage:{input_tokens:1000,output_tokens:400},stop_reason:'end_turn',content:[
    {type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs:[]})}]});
  const claude=newClaude({config,key:'fixture-key',generation:0,fetcher});
  assert.deepEqual(await claude.searchJobs({titles:['Nurse']}),[]);
  await updateSettings({dailyBudget:.2});
  await assert.rejects(()=>claude.searchJobs({titles:['Nurse']}),/budget/,'a ceiling above the daily budget is still refused');
});
test('with "Match new jobs" off, Claude still reads postings on other sites but does not score them',async()=>{
  const {readPendingPostings}=await import('../src/service.js');
  const config=await updateSettings(current=>({...current,onboarded:true,autoMatch:false,preferences:{...current.preferences,titles:['Software Engineer'],seniority:[]}}));
  await db.jobs.add({id:'lead',keys:['lead:1'],url:'https://jobs.example.org/roles/1',urls:[],title:'Software Engineer',company:'Example',active:true,official:false,
    members:{},sourceIds:[],firstSeenAt:nowISO(),lead:true,pendingRead:true});
  const kinds=[], originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{const body=JSON.parse(options.body);kinds.push(body.tools?.[0]?.name??'score');
    return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_fetch'},{type:'text',text:JSON.stringify(
      {found:true,open:true,title:'Software Engineer',company:'Example',location:'Remote',country:null,workMode:'Remote',employmentType:null,postedDate:null,description:'Build services.'})}]});};
  try {assert.equal(await readPendingPostings(config,null),1);} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.deepEqual(kinds,['web_fetch']);
  const read=await db.jobs.get('lead');
  assert.equal(read.pendingRead,false);assert.match(read.jd,/Build services/);assert.equal(read.match,undefined);
});
test('site titles replace search titles on both first read and recheck, and are used for Discover filtering',async()=>{
  const {readPendingPostings}=await import('../src/service.js');
  const config=await updateSettings(current=>({...current,autoMatch:false,
    preferences:{...current.preferences,titles:['Forward Deployed Engineer'],seniority:['Entry']}}));
  const now=nowISO(), title='Forward Deployed AI Engineer – Technical Program Management';
  const first={id:'new',keys:['lead:new'],url:'https://careers.example.org/job/new',active:true,official:false,lead:true,pendingRead:true,
    title,seniority:'Entry',firstSeenAt:now};
  const officialTitle='Senior Analyst, Technical Program Management — AI Delivery and Enablement';
  const jd='As a Forward Deployed AI Engineer, you will build production systems.';
  await db.jobs.bulkAdd([first,{...first,id:'cached',keys:['lead:cached'],url:'https://careers.example.org/job/cached',
    pendingRead:false,listedAt:now,verifiedBy:'Claude read careers.example.org',jd,jdHash:await hash(normalized(jd)),match:{score:90},matchKey:'old-score'},
    {...first,id:'fallback',keys:['lead:fallback'],url:'https://careers.example.org/job/fallback'}]);
  const originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  let reads=0;
  globalThis.fetch=async(url,options)=>{
    const request=JSON.parse(JSON.parse(options.body).messages[0].content);
    assert.deepEqual(Object.keys(request),['url'],'the search title does not bias the page reader');
    reads++;
    const title=request.url.endsWith('/fallback')?null:officialTitle;
    return Response.json({usage:{input_tokens:700,output_tokens:200},stop_reason:'end_turn',
      content:[{type:'server_tool_use',name:'web_fetch'},{type:'text',text:JSON.stringify(
        {found:true,open:true,title,company:'Example',location:'Austin, TX',country:'United States',workMode:null,
          employmentType:null,postedDate:now.slice(0,10),description:jd})}]});
  };
  try {
    assert.equal(await readPendingPostings(config,null),3);
    await db.runtime.delete('run:read-scan');
    assert.equal(await readPendingPostings(config,null),0);
  } finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.equal(reads,3);
  for(const id of ['new','cached']){
    const job=await db.jobs.get(id);
    assert.equal(job.title,officialTitle);
    assert.equal(job.seniority,'Senior');
    assert.equal(job.match,null);
    assert.equal(job.matchKey,null);
    assert.equal(preferenceDecision(job,config.preferences).eligible,false);
  }
  assert.equal((await db.jobs.get('fallback')).title,title);
});
test('search times default to 10:00, 14:00 and 18:00, can be changed, and set the daily round limit',async()=>{
  const {searchTimes}=await import('../src/domain.js');
  assert.deepEqual(searchTimes('9:30, 18:00 18:00;7:05 25:00 noon'),['07:05','09:30','18:00']);
  assert.deepEqual(searchTimes(['1:00','2:00','3:00','4:00','5:00','6:00','7:00']).length,6);
  // Times saved before 1.3, when they were fixed, give way to the new defaults; times the user set are kept.
  await db.settings.put({id:'settings',slots:['09:00']});
  assert.deepEqual((await settings()).slots,['10:00','14:00','18:00']);
  await updateSettings({slots:['08:00','20:00'],slotsSet:true});
  assert.deepEqual((await settings()).slots,['08:00','20:00']);
  // Two times allow three rounds a day: one per time and one for a manual search or new titles.
  const config=await updateSettings({model:'claude-haiku-5-5',budget:10,dailyBudget:2});
  const fetcher=async()=>Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs:[]})}]});
  const claude=newClaude({config,key:'fixture-key',generation:0,fetcher});
  for (let round=0;round<3;round++) await claude.searchJobs({titles:['Nurse']});
  await assert.rejects(()=>claude.searchJobs({titles:['Nurse']}),/round limit/);
});
test('search rounds use six web searches by default and the former default of three is raised',async()=>{
  await db.settings.put({id:'settings',searchesPerRound:3});
  assert.equal((await settings()).searchesPerRound,6);
  await db.settings.put({id:'settings',searchesPerRound:8});
  assert.equal((await settings()).searchesPerRound,8);
  await db.settings.delete('settings');
  assert.equal((await settings()).searchesPerRound,6);
});
test('default search rounds rotate titles and employers and exclude selected employers from the skip list',async()=>{
  const {searchNow}=await import('../src/service.js');
  await updateSettings(current=>({...current,onboarded:true,mode:'Active',model:'claude-haiku-5-5',budget:10,dailyBudget:2,slots:['10:00','14:00','18:00','20:00'],slotsSet:true,
    preferences:{...current.preferences,titles:['Data Scientist','Data Engineer','ML Engineer']}}));
  const board=(name,overrides={})=>({id:name,name,enabled:true,provider:'greenhouse',consecutiveChecks:2,...overrides});
  await db.sources.bulkAdd([
    board('Red Hat'),board('Core-Weave'),board('Qualcomm Technologies Inc',{provider:'oracle'}),board('Arm'),board('Acme'),
    board('NVIDIA',{consecutiveChecks:1}),board('Google',{provider:'careers'}),board('IBM',{error:'failed'}),
    board('Microsoft Corporation',{dormant:true}),board('Databricks',{enabled:false})
  ]);
  const requests=[], originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{requests.push(JSON.parse(JSON.parse(options.body).messages[0].content));
    return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs:[]})}]});};
  try {for (let round=0;round<4;round++) await searchNow({});} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.deepEqual(requests.map(row=>row.focus),['Data Scientist','Data Engineer','ML Engineer','Data Scientist']);
  const {TARGET_EMPLOYERS}=await import('../src/priority-employers.js');
  const covered=['Red Hat','CoreWeave','Qualcomm','Arm'], gaps=TARGET_EMPLOYERS.filter(name=>!covered.includes(name));
  // Four search times split the 96 gap employers into four rounds of 24, each followed by one of the four covered employers.
  assert.deepEqual(requests[0].targetEmployers,[...gaps.slice(0,24),'Red Hat']);
  assert.deepEqual(requests.flatMap(row=>row.targetEmployers).sort(),[...TARGET_EMPLOYERS].sort());
  assert.deepEqual(requests[0].knownEmployers.sort(),['Acme','Arm','Core-Weave','Qualcomm Technologies Inc']);
  assert.deepEqual(requests[1].knownEmployers.sort(),['Acme','Arm','IBM','Microsoft Corporation','NVIDIA','Qualcomm Technologies Inc','Red Hat']);
});
test('Claude receives preferred companies before the default employer rotation',async t=>{
  const {searchNow}=await import('../src/service.js');
  await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Data Scientist'],companies:['Example Robotics','Microsoft']}}));
  t.mock.method(globalThis,'fetch',async (_url,options)=>{
    const {targetEmployers}=JSON.parse(JSON.parse(options.body).messages[0].content);
    assert.deepEqual(targetEmployers.slice(0,2),['Example Robotics','Microsoft']);
    assert.equal(targetEmployers.filter(name=>name==='Microsoft').length,1);
    return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs:[]})}]});
  });
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  try {await searchNow({});} finally {delete globalThis.chrome;}
  assert.equal(globalThis.fetch.mock.callCount(),1);
});

test('a temporary Discover query preserves preferences and separates verified jobs from leads',async()=>{
  assert.equal(matchesJobQuery({title:'Senior Software Engineer'},'New Grad Software Engineer'),false);
  const {searchNow}=await import('../src/service.js');
  const config=await updateSettings(current=>({...current,model:'claude-haiku-5-5',budget:10,dailyBudget:2,
    preferences:{...current.preferences,titles:['Data Scientist'],freshnessHours:72}}));
  const company='Acme Health', title='RN Clinical Coordinator';
  const locations=['New York, NY, United States','London, United Kingdom'];
  const board='https://job-boards.greenhouse.io/acmehealth';
  const lead=(url,location)=>({company,title,location,url,evidence:'Employer posting'});
  const jobs=[lead(board+'/jobs/1',locations[0]),lead(board+'/jobs/2',locations[1]),
    lead('https://careers.example.com/jobs/coordinator',locations[0]),lead(board+'/jobs/3',locations[0])];
  const requests=[], realFetch=globalThis.fetch, realChrome=globalThis.chrome;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{
    const host=new URL(url).hostname;
    requests.push(host);
    if(host==='api.anthropic.com') {
      const input=JSON.parse(JSON.parse(options.body).messages[0].content);
      assert.equal(input.query,'Clinical Coordinator');
      assert.equal('targetEmployers' in input,false);
      assert.equal('countries' in input,false);
      assert.match(JSON.stringify(JSON.parse(options.body).system),/United States/);
      return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[
        {type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs})}]});
    }
    return Response.json({jobs:jobs.slice(0,2).map((job,i)=>({id:i+1,title,location:{name:job.location},
      absolute_url:job.url,first_published:new Date(Date.now()-3600_000).toISOString()}))});
  };
  try {
    assert.deepEqual(await searchNow({query:'Clinical Coordinator'}),{verified:1,pending:1,boards:1});
    const stored=await db.jobs.toArray();
    assert.equal(stored.filter(job=>job.official).length,1);
    assert.equal(stored.find(job=>job.official).attribution,'Claude search');
    assert.equal(stored.find(job=>job.pendingRead).searchQuery,'Clinical Coordinator');
    assert.equal(requests.filter(host=>host==='boards-api.greenhouse.io').length,1);
    assert.deepEqual((await settings()).preferences,config.preferences);
    assert.equal(await db.runtime.get('search:focus'),undefined);
  } finally {globalThis.fetch=realFetch;globalThis.chrome=realChrome;}
});
test('a Jobright hint adds a verified board and future checks preserve the original publication date',async()=>{
  const {searchNow,runSource}=await import('../src/service.js');
  const {JOBRIGHT_LIST}=await import('../src/jobright.js');
  await updateSettings(current=>({...current,model:'claude-haiku-5-5',budget:10,dailyBudget:2,
    preferences:{...current.preferences,titles:['Software Engineer'],freshnessHours:72}}));
  const jobright={...detectSource(JOBRIGHT_LIST),name:'Jobright SWE New Grad'};
  const company='Sample Labs', title='Software Engineer', location='New York, NY, United States';
  const board=detectSource('https://job-boards.greenhouse.io/samplelabs');
  const listedAt=nowISO(), postedAt=new Date(Date.now()-3600_000).toISOString();
  const hintId='0123456789abcdef01234567';
  const hintUrl='https://jobright.ai/jobs/info/'+hintId;
  await db.sources.add(jobright);
  await saveSnapshot(jobright,{items:[{keys:[jobright.id+':'+hintId],key:jobright.id+':'+hintId,url:hintUrl,
    company,title,location,listedAt,official:false,attribution:'Jobright'}]},0);
  const realFetch=globalThis.fetch, realChrome=globalThis.chrome;
  let rounds=0, reads=0;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{
    const host=new URL(url).hostname;
    if(host==='api.anthropic.com') {
      rounds++;
      const input=JSON.parse(JSON.parse(options.body).messages[0].content);
      assert.deepEqual(input.jobrightHints,rounds===1?[{company,title,location}]:undefined);
      const jobs=[{company,title,location,url:board.url+'/jobs/11',evidence:'Employer posting'}];
      return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[
        {type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs})}]});
    }
    assert.equal(host,'boards-api.greenhouse.io');
    const first=reads++===0;
    const positions=first?[11]:[11,12];
    return Response.json({jobs:positions.map(id=>({id,title,location:{name:location},
      absolute_url:board.url+'/jobs/'+id,first_published:first?postedAt:nowISO()}))});
  };
  try {
    assert.deepEqual(await searchNow(),{verified:1,pending:0,boards:1});
    assert.equal(reads,1);
    assert.equal((await db.sources.get(board.id)).addedBy,'Jobright');
    const before=await db.jobs.where('urls').equals(board.url+'/jobs/11').first();
    assert.equal(before.postedAt,postedAt);
    assert.equal(before.attribution,'Jobright');
    await runSource(board.id,{generation:0});
    assert.equal((await db.jobs.where('urls').equals(board.url+'/jobs/12').first()).official,true);
    const after=await db.jobs.get(before.id);
    assert.equal(after.firstSeenAt,before.firstSeenAt);
    assert.equal(after.postedAt,postedAt);
    assert.deepEqual(await searchNow(),{verified:0,pending:0,boards:0});
    assert.equal((await db.jobs.where('urls').equals(board.url+'/jobs/11').toArray()).length,1);
  } finally {globalThis.fetch=realFetch;globalThis.chrome=realChrome;}
});
test('a list-lead Jobright row resolves to its official posting: Claude finds and reads it, and Discover shows only the official job',async()=>{
  const {searchNow,readPendingPostings}=await import('../src/service.js');
  const {JOBRIGHT_LIST}=await import('../src/jobright.js');
  const {computeDiscover}=await import('../src/discover-results.js');
  const config=await updateSettings(current=>({...current,model:'claude-haiku-5-5',budget:10,dailyBudget:2,autoMatch:false,onboarded:true,
    preferences:{...current.preferences,titles:['Software Engineer'],seniority:[],freshnessHours:72}}));
  const jobright={...detectSource(JOBRIGHT_LIST),name:'Jobright SWE New Grad'};
  const company='Capgemini', title='Software Engineer', location='Chicago, IL, United States';
  const listedAt=nowISO(), hintId='0123456789abcdef0123456a', hintUrl='https://jobright.ai/jobs/info/'+hintId;
  const official='https://www.capgemini.com/us-en/jobs/12345-software-engineer/';
  await db.sources.add(jobright);
  await saveSnapshot(jobright,{items:[{keys:[jobright.id+':'+hintId],key:jobright.id+':'+hintId,url:hintUrl,
    company,title,location,listedAt,official:false,attribution:'Jobright'}]},0);
  // Applied before this change: the Jobright row stays tracked and is not touched.
  const lead=await db.jobs.where('urls').equals(hintUrl).first();
  assert.ok(lead,'the list row is stored');
  const realFetch=globalThis.fetch, realChrome=globalThis.chrome;
  const hints=[], reads=[];
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{
    assert.equal(new URL(url).hostname,'api.anthropic.com','jobright.ai and the employer site are never fetched directly');
    const body=JSON.parse(options.body), input=JSON.parse(body.messages[0].content);
    if(body.tools?.[0]?.name==='web_fetch') {
      reads.push(input.url);
      return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_fetch'},
        {type:'text',text:JSON.stringify({found:true,open:true,title,company:'Capgemini America Inc',location,country:'United States',workMode:'Hybrid',employmentType:'Full-time',
          postedDate:null,description:'Build Java services for clients. 0-2 years of experience.'})}]});
    }
    hints.push(input.jobrightHints);
    return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[
      {type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs:[{company,title,location,url:official,evidence:'Employer posting'}]})}]});
  };
  try {
    const visibleUrls=async()=>{
      const jobs=await db.jobs.toArray();
      return computeDiscover({config:await settings(),jobs,apps:[],sources:await db.sources.toArray(),screening:new Set()},
        {query:'',sort:'match',now:()=>Date.now()}).sections.flatMap(section=>section.rows.map(row=>row.job.url));
    };
    assert.deepEqual(await visibleUrls(),[hintUrl],'unresolved, the lead is still shown');
    assert.deepEqual(await searchNow(),{verified:0,pending:1,boards:0});
    assert.deepEqual(hints[0],[{company,title,location}],'list-lead employers are looked up too');
    const pending=(await db.jobs.toArray()).find(job=>job.jobrightMatch);
    assert.equal(pending.url,official.replace(/\/$/,''));assert.equal(pending.pendingRead,true);assert.equal(pending.attribution,'Jobright');
    assert.equal(await readPendingPostings(await settings(),null),1);
    assert.deepEqual(reads,[pending.url]);
    const resolved=await db.jobs.get(pending.id);
    assert.equal(resolved.pendingRead,false);assert.match(resolved.jd,/Java services/);
    assert.equal(resolved.verifiedBy,'Claude read www.capgemini.com');
    assert.deepEqual(await visibleUrls(),[pending.url],'only the official posting is shown, so Apply opens the employer site');
    assert.ok(await db.jobs.get(lead.id),'the Jobright row is kept');
  } finally {globalThis.fetch=realFetch;globalThis.chrome=realChrome;}
});
test('a list row at a list-lead employer that already links the official page is read by Claude for its description',async()=>{
  const {readPendingPostings}=await import('../src/service.js');
  const simplify=detectSource('https://github.com/SimplifyJobs/New-Grad-Positions/blob/dev/.github/scripts/listings.json');
  const config=await updateSettings(current=>({...current,onboarded:true,autoMatch:false,preferences:{...current.preferences,titles:['Software Engineer'],seniority:[]}}));
  const now=nowISO(), base={active:true,official:false,firstSeenAt:now,listedAt:now,title:'Software Engineer',location:'Austin, TX',
    sourceIds:[simplify.id],members:{[simplify.id]:{active:true,official:false}}};
  await db.jobs.bulkAdd([
    {...base,id:'infosys',keys:['list:infosys'],url:'https://career.infosys.com/jobdesc?jobReferenceCode=INFSYS-123',urls:[],company:'Infosys Limited'},
    // Routed employers are confirmed only on their known hosts, never by a Claude read.
    {...base,id:'goldman',keys:['list:gs'],url:'https://example-recruiter.com/goldman/1',urls:[],company:'Goldman Sachs'},
    {...base,id:'jobright',keys:['list:jr'],url:'https://jobright.ai/jobs/info/0123456789abcdef0123456b',urls:[],company:'Akamai'}]);
  const pages=[], originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({claudeKey:'fixture-key'})}}};
  globalThis.fetch=async(url,options)=>{const body=JSON.parse(options.body);pages.push(JSON.parse(body.messages[0].content).url);
    return Response.json({usage:{input_tokens:900,output_tokens:200},stop_reason:'end_turn',content:[{type:'server_tool_use',name:'web_fetch'},{type:'text',text:JSON.stringify(
      {found:true,open:true,title:'Software Engineer',company:'Infosys',location:'Austin, TX',country:'United States',workMode:null,employmentType:null,postedDate:null,description:'Build services.'})}]});};
  try {assert.equal(await readPendingPostings(config,null),1);} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.deepEqual(pages,['https://career.infosys.com/jobdesc?jobReferenceCode=INFSYS-123']);
  const read=await db.jobs.get('infosys');
  assert.match(read.jd,/Build services/);assert.equal(read.verifiedBy,'Claude read career.infosys.com');
  assert.equal(read.url,'https://career.infosys.com/jobdesc?jobReferenceCode=INFSYS-123');
});
test('due Workday boards waiting for a busy Workday slot do not hold up other platforms',async()=>{
  const {sweepDirectory}=await import('../src/service.js');
  const {mergeDirectory,entryOf}=await import('../src/directory.js');
  const config=await updateSettings(current=>({...current,mode:'Active',preferences:{...current.preferences,titles:['Software Engineer']}}));
  const now=Date.now();
  const workday=Array.from({length:30},(_,i)=>entryOf('https://t'+i+'.wd5.myworkdayjobs.com/en-US/Careers',{name:'W'+i}));
  for (const [index,entry] of workday.entries()) await mergeDirectory([entry],config.generation,{due:new Set([entry.id]),now:now-(60-index)*60_000,random:()=>0});
  const later=entryOf('https://job-boards.greenhouse.io/later',{name:'Later'});
  await mergeDirectory([later],config.generation,{due:new Set([later.id]),now:now-60_000,random:()=>0});
  // Workday is rate-limiting: every look there is refused, so Workday rests and the Greenhouse board is still looked at.
  const seen=[], originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async url=>{seen.push(new URL(url).hostname);
    return /myworkdayjobs/.test(url)?new Response('',{status:429}):Response.json({name:'Later',meta:{total:0},jobs:[]});};
  try {await sweepDirectory(await settings(),config.generation);} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.ok(seen.includes('boards-api.greenhouse.io'));
  assert.equal(seen.filter(host=>/myworkdayjobs/.test(host)).length,1,'one refusal skips Workday for the rest of the run');
  assert.ok((await db.directory.get(later.id)).sweptAt);
  // Only that employer's Workday site rests; the next run tries another Workday employer.
  assert.ok(await db.runtime.get('pause:t0.wd5.myworkdayjobs.com'));assert.equal(await db.runtime.get('pause:workday'),undefined);
  seen.length=0;
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async url=>{seen.push(new URL(url).hostname);return new Response('',{status:404});};
  try {await sweepDirectory(await settings(),config.generation);} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.ok(seen.some(host=>/^t1\.wd5/.test(host)),'another Workday employer is looked at');
  assert.ok(!seen.some(host=>/^t0\.wd5/.test(host)),'the resting one is not');
});
test('a partial first Workday read is kept as a baseline, and a quick read works on any board size',async()=>{
  const wd={...detectSource('https://big.wd5.myworkdayjobs.com/en-US/Careers'),name:'Big',permitted:true,enabled:true};
  await db.sources.add(wd);
  const row=n=>{const key=wd.id+':R'+n;return {key,keys:[key],externalId:'R'+n,url:wd.url+'/job/X/Role_R'+n,company:'Big',title:'Software Engineer',official:true};};
  await saveSnapshot(wd,{items:[row(1),row(2)],partial:true},0);
  const stored=await db.sources.get(wd.id);
  assert.equal(await db.jobs.count(),2);assert.equal(stored.lastCompleteAt,undefined);assert.equal(stored.error,null);
  const {collect}=await import('../src/sources.js');
  const page=from=>Array.from({length:20},(_,i)=>({title:'Role '+(from+i),externalPath:'/job/X/Role_R'+(from+i),postedOn:'Posted Today'}));
  const quick=await collect(wd,{quick:true,fetcher:async(url,options)=>Response.json({total:options.body.offset?0:6500,jobPostings:page(options.body.offset)})});
  assert.equal(quick.items.length,40);assert.equal(quick.partial,true);
});
test('robots 429 keeps a priority board active and shares Retry-After with manual checks and the directory',async()=>{
  const {runSource,sweepDirectory}=await import('../src/service.js');
  const {entryOf}=await import('../src/directory.js');
  const wd={...detectSource('https://example.wd5.myworkdayjobs.com/jobs'),name:'Red Hat',permitted:true};
  const neighbor=entryOf(wd.origin+'/other',{name:'Other board'});
  await db.sources.add(wd);
  const existing={...row(101),url:wd.url+'/job/Remote/Software-Engineer_R101',company:wd.name};
  await saveSnapshot(wd,{items:[existing]},0);
  await db.sources.update(wd.id,{failingSince:new Date(Date.now()-25*3600_000).toISOString(),failures:3,dormant:true});
  await db.directory.add({...neighbor,state:'waiting',nextAt:0});
  const originalFetch=globalThis.fetch;
  const originalChrome=globalThis.chrome;
  const requests=[];
  let limited=true;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({})}}};
  globalThis.fetch=async url=>{
    requests.push(url);
    if(url.endsWith('/robots.txt')) return limited
      ?new Response('',{status:429,headers:{'Retry-After':'3600'}})
      :new Response('User-agent: *\nAllow: /');
    return Response.json({total:0,jobPostings:[]});
  };
  try {
    await assert.rejects(()=>runSource(wd.id,{generation:0}),/HTTP 429/);
    const failed=await db.sources.get(wd.id);
    assert.equal(failed.errorStatus,429);
    assert.equal(failed.dormant,false);
    assert.ok(Math.abs(failed.nextAt-Date.now()-3600_000)<1000);
    await assert.rejects(()=>runSource(wd.id,{full:true}),/Next check after/);
    await sweepDirectory(await settings(),0);
    assert.equal(requests.length,1);
    assert.equal((await db.sources.get(wd.id)).failures,4);
    assert.equal((await db.directory.get(neighbor.id)).state,'waiting');
    assert.equal((await db.jobs.toArray())[0].active,true);
    limited=false;
    await db.runtime.update('pause:example.wd5.myworkdayjobs.com',{expiresAt:0});
    await runSource(wd.id,{generation:0});
    await runSource(wd.id,{full:true});
    assert.equal((await db.sources.get(wd.id)).consecutiveChecks,1);
    await runSource(wd.id,{generation:0});
    const recovered=await db.sources.get(wd.id);
    assert.equal(recovered.error,null);
    assert.equal(recovered.consecutiveChecks,2);
  } finally {globalThis.fetch=originalFetch;globalThis.chrome=originalChrome;}
});
test('a run of due Workday boards waiting for a busy Workday slot does not hold up other sources',async()=>{
  const {tick}=await import('../src/service.js');
  await updateSettings(current=>({...current,onboarded:true,mode:'Active',gmail:false,dailySearch:false,autoMatch:false,preferences:{...current.preferences,titles:[]}}));
  const old=Date.now()-60*60_000;
  const workday=Array.from({length:14},(_,i)=>({...detectSource('https://w'+i+'.wd5.myworkdayjobs.com/en-US/Careers'),name:'W'+i,permitted:true,enabled:true,nextAt:old+i}));
  const greenhouse={...detectSource('https://job-boards.greenhouse.io/later'),name:'Later',enabled:true,nextAt:Date.now()-1000};
  await db.sources.bulkAdd([...workday,greenhouse]);
  const seen=[], originalFetch=globalThis.fetch;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({})}},runtime:{getURL:path=>'https://extension.test/'+path},
    action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},notifications:{create:async()=>{},clear:async()=>{},getAll:async()=>({})}};
  globalThis.fetch=async(url,options)=>{url=String(url);seen.push(new URL(url).hostname);
    if(url.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    if(url.endsWith('/robots.txt')) return new Response('',{status:404});
    if(/myworkdayjobs/.test(url)) {await new Promise(resolve=>setTimeout(resolve,30));return Response.json({total:0,jobPostings:[]});}
    return Response.json({name:'Later',meta:{total:0},jobs:[]});};
  try {await tick();} finally {globalThis.fetch=originalFetch;delete globalThis.chrome;}
  assert.ok(seen.includes('boards-api.greenhouse.io'),'the Greenhouse board is checked in the same tick');
  assert.ok((await db.sources.get(greenhouse.id)).lastCompleteAt);
});
test('an upgrade from another connection closes this one quietly, and its next query opens the new version',async()=>{
  await db.open();
  const warnings=[], warn=console.warn;
  console.warn=(...args)=>warnings.push(args.join(' '));
  try {
    const {default:Dexie}=await import('dexie');
    const newer=new Dexie('meshjob');
    newer.version(2).stores({directory:'id, nextAt'});
    newer.version(3).stores({extra:'id'});
    await newer.open();
    assert.equal(newer.verno,3);
    newer.close();
    assert.equal(await db.settings.count()>=0,true,'the old connection reopens by itself');
    assert.deepEqual(warnings.filter(text=>/Another connection/.test(text)),[]);
  } finally {
    console.warn=warn;
    db.close();
    await new Promise((resolve,reject)=>{const request=indexedDB.deleteDatabase('meshjob');request.onsuccess=resolve;request.onerror=()=>reject(request.error);});
  }
});

// 1.4.10 email: read the body, decide several applications at once, close what is done, remind once, learn senders.
const b64=text=>Buffer.from(text).toString('base64url');
const gmailRow=(id,{threadId=id,at=new Date().toISOString(),from,subject,body,snippet=body.slice(0,180),labels=['UNREAD'],html=false})=>({id,threadId,internalDate:String(Date.parse(at)),snippet,labelIds:labels,
  payload:{mimeType:'multipart/alternative',headers:[{name:'Subject',value:subject},{name:'From',value:from}],
    parts:[{mimeType:html?'text/html':'text/plain',body:{data:b64(body)}}]}});
function gmailApi(rows,calls=[]) {
  return async(path,args={})=>{
    assert.ok(!path.endsWith('/modify')&&!args.body,'MeshJob must not write to Gmail');
    calls.push(path);
    if(path==='/profile')return {historyId:'100',emailAddress:'person@example.invalid'};
    if(path==='/history')return {historyId:'101',history:[{messagesAdded:Object.keys(rows).map(id=>({message:{id}}))}]};
    if(path==='/messages')return {messages:Object.keys(rows).map(id=>({id}))};
    return rows[path.split('/')[2]];
  };
}
const claraBody="Quick update on your Example Labs applications:\n\nThe Automation Engineer, Partner Integrations role won't move forward after our review.\n\n"+
  "The Software Engineer, Media Services role won't move forward either. I don't have a specific reason for either decision.\n\n"+
  "The Platform Engineer role at Lumora is still on your page and covers agentic systems, RAG and evaluation infrastructure.\n\nHave a good weekend,\nTaylor\n\n"+
  "On Fri, Nov 27, 2026 at 9:00 AM Lumora <hello@connect-lumora.example> wrote:\n> Acme and other great companies are looking for candidates just like you!";

test('one email that rejects two applications is read from its body and decides both, quietly',async()=>{
  const lumora=async(title,id)=>{
    const {application}=await saveApplication({company:'Lumora',title,url:'https://jobs.ashbyhq.com/lumora/'+id});
    await changeStage(application.id,'Applied',new Date(Date.now()-86400000).toISOString());
    return application;
  };
  const automation=await lumora('Automation Engineer, Partner Integrations (Software Engineer)','1'), video=await lumora('Software Engineer, Media Services','2');
  const odyssey=(await saveApplication({company:'Odyssey',title:'Member of Technical Staff, Product Engineer',url:'https://jobs.ashbyhq.com/odyssey/3'})).application;
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  // Gmail's preview stops before "Lumora"; only the body names the company, and the sender's domain does too.
  const rows={r1:gmailRow('r1',{from:'Taylor Example <taylor@connect-lumora.example>',
    subject:'Re: Acme, ONETRACK.AI and other great companies are looking for candidates just like you!',body:claraBody,
    snippet:'Quick update on your Example Labs applications: The Automation Engineer, Partner Integrations role won&#39;t move forward after our review.'})};
  await syncMail({config,api:gmailApi(rows)});
  assert.equal((await db.applications.get(automation.id)).status,'Rejected');
  assert.equal((await db.applications.get(video.id)).status,'Rejected');
  assert.equal((await db.applications.get(odyssey.id)).status,'Preparing');
  const ofR1=event=>event.messageId==='r1'||event.of==='r1';
  const events=(await db.events.toArray()).filter(ofR1);
  assert.equal(events.length,2);
  assert.ok(events.every(event=>event.category==='rejection'&&!event.review&&!event.urgent&&!event.notice&&event.sender==='connect-lumora.example'));
  assert.equal(events.filter(event=>event.sibling).length,1);
  // Only the message's own words are kept as evidence, never the quoted earlier email.
  assert.ok(events[0].excerpt.startsWith('Quick update on your Example Labs applications'));assert.ok(!events.some(event=>/Acme/.test(event.excerpt)));
  // A backup keeps both.
  await restoreBackup(await previewBackup(await makeBackup()),'replace');
  assert.equal((await db.events.toArray()).filter(ofR1).length,2);
  // Reading it again changes nothing.
  await syncMail({config:await updateSettings({gmail:true,gmailSince:config.gmailSince}),api:gmailApi(rows)});
  assert.equal((await db.events.toArray()).filter(ofR1).length,2);
});

test('rejections are recognised in their common wordings, and finished steps are not new actions',()=>{
  const mail=(snippet,subject='Your application')=>({id:'m',threadId:'t',at:'2026-11-29T08:00:00Z',subject,snippet});
  for(const text of ["The Software Engineer role won't move forward.","We have decided not to proceed with your application.","We will not be moving forward with your candidacy.",
    "Your application is no longer under consideration.","We won't be progressing your application.","We will not be able to move forward at this time."])
    assert.equal(classifyMail(mail(text)).category,'rejection',text);
  assert.deepEqual(classifyMail(mail('Thank you for completing the HackerRank assessment for the Data Engineer role.','Assessment received')),{category:'assessment',urgent:false,confidence:'High',closes:true});
  assert.equal(classifyMail(mail('Your interview has been scheduled for December 3 at 10:00 EST.','Interview confirmed')).urgent,false);
  assert.equal(classifyMail(mail('Please complete the HackerRank assessment by Dec 5.','Online assessment')).urgent,true);
  // Confirmations say "next steps", "due to" and "please let us know" without asking anything; other mail with them still asks.
  for(const text of ['Thank you for applying for the Research Engineer role at Lumora! We will review your application and get back to you if there are next steps.',
    'Thank you for your application. Due to the high volume of applications, only shortlisted candidates will be contacted.',
    'We received your application. If you have any questions, please let us know. Please review our privacy notice.'])
    assert.deepEqual(classifyMail(mail(text,'Thanks for applying')),{category:'confirmation',urgent:false,confidence:'High'},text);
  assert.equal(classifyMail(mail('Thanks for applying to the Data Engineer role! Please complete the short questionnaire by Dec 5.','Thanks for applying')).category,'follow-up');
  assert.equal(classifyMail(mail('Next steps for your application with our recruiting team.','Your Acme application')).category,'follow-up');
  // The body decides when it was read; the preview is the fallback.
  assert.equal(classifyMail({...mail('Quick update on your applications'),text:"The Data Engineer role won't move forward."}).category,'rejection');
});

test('application receipts do not turn possible next steps into invitations',()=>{
  for (const category of ['confirmation','interview','assessment','offer']) {
    for (const [subject,text] of mailFixtures[category]) {
      const reading=classifyMail(parseMailText(subject+'\n'+text));
      assert.deepEqual([reading.category,reading.urgent,reading.confidence],[category,category!=='confirmation','High'],subject+' '+text);
    }
  }
  const [subject,text]=nvidiaConfirmation;
  assert.deepEqual(classifyMail({subject,text}),{category:'confirmation',urgent:false,confidence:'High',held:true});
  assert.equal(classifyMail({text:'We received your application. If your address changed, please send your new address.'}).held,true);
  assert.equal(classifyMail({subject:'Thank you for your interest',text:'Unfortunately we are unable to proceed.'}).category,'rejection');
});

test('mail rules classify the recruiting corpus and its urgency',()=>{
  for (const [category,urgent,subject,text,from] of mailCorpus) {
    const reading=classifyMail({subject,text,from});
    assert.deepEqual([reading.category,reading.urgent],[category,urgent],subject);
  }
});

test('promotions stay quiet unless they carry news about your application',()=>{
  const subject='Career resources from the hiring team';
  const text='Please register now for our webinar. Unsubscribe here.';
  assert.deepEqual(classifyMail({subject,text}),{category:'unknown',urgent:false,confidence:'Low'});
  assert.deepEqual(classifyMail({subject:'Interview tips',text}),{category:'unknown',urgent:false,confidence:'Low'});
  assert.deepEqual(classifyMail({subject,text:'Other candidates have signed up. Improve your application with premium coaching.'}),{category:'unknown',urgent:false,confidence:'Low'});
  assert.deepEqual(classifyMail({subject,text:'We received your application. '+text}),{category:'confirmation',urgent:false,confidence:'High'});
  assert.deepEqual(classifyMail({subject,text:'Your application will no longer be considered. '+text}),{category:'rejection',urgent:false,confidence:'High'});
  assert.deepEqual(classifyMail({subject:'Career resources',text:'Prepare for your next interview with a practice partner.'}),{category:'unknown',urgent:false,confidence:'Low'});
});

test('actions close themselves: a later email, a reply in the thread, or the application moving on',async()=>{
  const {application}=await saveApplication(fixtureJob);
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const minutes=n=>new Date(Date.now()-n*60_000).toISOString();
  const from='Acme Health <jobs@acmehealth.example.com>';
  const rows={
    oa:gmailRow('oa',{at:minutes(50),from,subject:'Acme Health Clinical Coordinator online assessment',body:'Please complete the HackerRank assessment for REQ-1234 by Dec 30, 2026.'}),
    iv:gmailRow('iv',{at:minutes(40),from,subject:'Acme Health interview invitation',body:'We would love to invite you to interview for the Clinical Coordinator role (REQ-1234). Please share your availability.'}),
    done:gmailRow('done',{at:minutes(30),from,subject:'Assessment received',body:'Thank you for completing the HackerRank assessment for REQ-1234.'}),
    reply:gmailRow('reply',{threadId:'iv',at:minutes(20),from:'Me <person@example.invalid>',subject:'Re: Acme Health interview invitation',body:'Tuesday works.',labels:['SENT']})
  };
  await syncMail({config,api:gmailApi(rows)});
  const oa=await db.events.get('gmail:oa'),iv=await db.events.get('gmail:iv');
  assert.equal(oa.resolvedBy,'followup');assert.ok(oa.resolvedAt);
  assert.equal(iv.resolvedBy,'reply');
  assert.equal(await db.events.get('gmail:reply'),undefined,'the user\'s own mail is never recorded');
  assert.equal((await db.applications.get(application.id)).status,'Interview');
  // An open action ends once the application has moved past it.
  await appendEvent({...mailEvent({id:'oa2',threadId:'oa2',at:minutes(45),subject:'CodeSignal assessment invitation',snippet:'Please complete by 2026-12-30.',from},
    {category:'assessment',urgent:true,confidence:'High'},null),applicationId:application.id,stage:'OA'});
  const {closeSettledActions}=await import('../src/mail.js');
  assert.equal(await closeSettledActions(),1);
  assert.equal((await db.events.get('gmail:oa2')).resolvedBy,'stage');
});

test('only long-acknowledged actions without a pending deadline expire',async()=>{
  const now=Date.now(), days=n=>new Date(now+n*86400000).toISOString();
  const event={kind:'email',urgent:true,at:days(-23),acknowledgedAt:days(-22)};
  await db.events.bulkAdd([
    {...event,id:'no-deadline'},
    {...event,id:'open',acknowledgedAt:null},
    {...event,id:'future',deadline:{text:days(1),timezone:'UTC'}},
    {...event,id:'past',deadline:{text:days(-1),timezone:'UTC'}},
    {...event,id:'recent',acknowledgedAt:days(-20)}
  ]);
  const {closeSettledActions}=await import('../src/mail.js');
  assert.equal(await closeSettledActions(),2);
  assert.equal(await closeSettledActions(),0);
  await restoreBackup(await previewBackup(await makeBackup()),'replace');
  for (const id of ['no-deadline','past']) {
    const action=await db.events.get(id);
    assert.equal(action.resolvedBy,'stale');
    assert.ok(action.resolvedAt);
  }
  for (const id of ['open','future','recent']) assert.ok(!(await db.events.get(id)).resolvedAt);
});

test('a rejection after an interview is news; it closes that application\'s open actions',async()=>{
  const {application}=await saveApplication(fixtureJob);
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const from='Acme Health <jobs@acmehealth.example.com>', minutes=n=>new Date(Date.now()-n*60_000).toISOString();
  await syncMail({config,api:gmailApi({iv:gmailRow('iv',{at:minutes(30),from,subject:'Acme Health interview invitation',body:'We would love to invite you to interview for REQ-1234. Please share your availability.'})})});
  assert.equal((await db.applications.get(application.id)).status,'Interview');
  await syncMail({config,api:gmailApi({no:gmailRow('no',{at:minutes(10),from,subject:'Your Acme Health application',body:'Unfortunately we will not be moving forward with REQ-1234.'})})});
  const news=await db.events.get('gmail:no');
  assert.deepEqual([news.notice,news.urgent,(await db.applications.get(application.id)).status],[true,false,'Rejected']);
  assert.equal((await db.events.get('gmail:iv')).resolvedBy,'followup');
});

test('a sender linked by hand is remembered; related mail is kept for review, promotions from strangers are not',async()=>{
  const app=(await saveApplication({company:'Lumora',title:'Platform Engineer',url:'https://jobs.ashbyhq.com/lumora/9'})).application;
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const at=new Date(Date.now()-600_000).toISOString();
  await syncMail({config,api:gmailApi({
    // Names the company and talks about the candidate, but says nothing the rules can classify: kept for review.
    q1:gmailRow('q1',{at,from:'Daniel <daniel@talentbridge.example>',subject:'Following up',body:'Wanted to share some thoughts about your Lumora candidacy and the team.'}),
    // A promotion from a stranger mentioning the company is left alone.
    q2:gmailRow('q2',{at,from:'Deals <news@shop.example>',subject:'Lumora hiring event',body:'Join our hiring mixer featuring Lumora and others.',labels:['CATEGORY_PROMOTIONS']})})});
  const kept=await db.events.get('gmail:q1');
  assert.deepEqual([kept.review,kept.category,kept.urgent],[true,'unknown',false]);
  assert.equal(await db.events.get('gmail:q2'),undefined);
  await linkStoredMail(kept,app.id,null,{learn:true});
  const {mailSenders,recruitingQuery}=await import('../src/mail.js');
  assert.equal((await mailSenders()).get('talentbridge.example'),'lumora');
  assert.match(recruitingQuery(['Lumora'],[...(await mailSenders()).keys()]),/OR \{from:talentbridge\.example\}/);
  // Free mailboxes and job sites never stand for one company.
  await linkStoredMail({...kept,id:'gmail:q3',messageId:'q3',sender:'gmail.com'},app.id,null,{learn:true});
  assert.equal((await mailSenders()).has('gmail.com'),false);
  // Later mail from that domain naming the role links on its own.
  await syncMail({config,api:gmailApi({q4:gmailRow('q4',{from:'Daniel <daniel@talentbridge.example>',subject:'Update',body:"The Platform Engineer role won't move forward."})})});
  assert.equal((await db.events.get('gmail:q4')).applicationId,app.id);
});

test('Claude reads only what the rules cannot settle, and its picks change an application only when the email backs them',async()=>{
  const app=(await saveApplication({company:'Northwind',title:'Data Engineer',url:'https://jobs.ashbyhq.com/northwind/1'})).application;
  const other=(await saveApplication({company:'Northwind',title:'Analytics Engineer',url:'https://jobs.ashbyhq.com/northwind/2'})).application;
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const from='Sam <sam@northwind.example>', at=new Date(Date.now()-600_000).toISOString();
  const payloads=[];
  const replies={
    a1:{category:'interview',urgent:true,confidence:'High',action:'Pick an onsite slot',deadline:'Dec 20, 2026',roles:[{applicationId:app.id,outcome:'interview',quote:'the hiring team wants to meet you onsite for the Data Engineer role'}]},
    a2:{category:'rejection',urgent:false,confidence:'High',action:null,deadline:null,roles:[{applicationId:other.id,outcome:'rejection',quote:'we are going a different direction'}]},
    a3:{category:'update',urgent:false,confidence:'High',action:null,deadline:'Jan 1, 2027',roles:[{applicationId:app.id,outcome:'update',quote:'this sentence is not in the email at all'}]}
  };
  const ai={readEmail:async payload=>{payloads.push(payload);return replies[payload.subject];}};
  await syncMail({config,ai,api:gmailApi({
    a1:gmailRow('a1',{at,from,subject:'a1',body:'Good news: the hiring team wants to meet you onsite for the Data Engineer role. Let me know what suits you before Dec 20, 2026.'}),
    // The email never names the Analytics Engineer role, so Claude's pick is only a suggestion.
    a2:gmailRow('a2',{at,from,subject:'a2',body:'Thanks for your time with Northwind and your interest in the role; we are going a different direction.'}),
    // A quote that is not in the email is ignored.
    a3:gmailRow('a3',{at,from,subject:'a3',body:'Hope your Northwind candidacy is going well. Sharing an update on the team soon.'}),
    // Decided by the rules alone: Claude is not asked.
    a4:gmailRow('a4',{at,from,subject:'Thanks for applying',body:'Thank you for applying for the Data Engineer role at Northwind.'}),
    a5:gmailRow('a5',{at,from:'Deals <news@shop.example>',subject:'Northwind job fair',body:'Northwind is hiring! Come to our job fair.',labels:['CATEGORY_PROMOTIONS']})})});
  assert.deepEqual(payloads.map(payload=>payload.subject),['a1','a2','a3']);
  assert.ok(payloads.every(payload=>payload.candidates.some(entry=>entry.id===app.id)&&payload.text.length>20));
  const invite=await db.events.get('gmail:a1');
  assert.deepEqual([invite.applicationId,invite.urgent,invite.action,invite.deadline.text,invite.source],[app.id,true,'Pick an onsite slot','Dec 20, 2026','ai']);
  assert.equal((await db.applications.get(app.id)).status,'Interview');
  const vague=await db.events.get('gmail:a2');
  assert.deepEqual([vague.applicationId,vague.review,vague.suggest],[undefined,true,[other.id]]);
  assert.equal((await db.applications.get(other.id)).status,'Preparing');
  const unbacked=await db.events.get('gmail:a3');
  assert.deepEqual([unbacked.applicationId,unbacked.category,unbacked.deadline],[undefined,'update',null]);
});

test('Claude may settle a follow-up the rules only guessed, and only when it is sure',async()=>{
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const from='Sam <sam@northwind.example>', at=new Date(Date.now()-600_000).toISOString();
  const body='Your Northwind candidacy: our recruiting team will share next steps soon.';
  const task='Your Northwind candidacy: please send your transcript to the recruiting team.';
  const replies={
    g1:{category:'update',urgent:false,confidence:'High',quote:body,action:null,deadline:null,roles:[]},
    g2:{category:'update',urgent:false,confidence:'Medium',quote:body,action:null,deadline:null,roles:[]},
    g3:{category:'follow-up',urgent:true,confidence:'High',quote:task,action:'Send your transcript',deadline:null,roles:[]}
  };
  const asked=[];
  const ai={readEmail:async payload=>{asked.push(payload.subject);return replies[payload.subject];}};
  await syncMail({config,ai,api:gmailApi({g1:gmailRow('g1',{at,from,subject:'g1',body}),g2:gmailRow('g2',{at,from,subject:'g2',body}),
    g3:gmailRow('g3',{at,from,subject:'g3',body:task})})});
  assert.deepEqual(asked.sort(),['g1','g2','g3']);
  const [g1,g2,g3]=await Promise.all(['g1','g2','g3'].map(id=>db.events.get('gmail:'+id)));
  assert.deepEqual([g1.category,g1.urgent],['update',false]);
  assert.deepEqual([g2.category,g2.urgent],['follow-up',true]);
  assert.deepEqual([g3.category,g3.urgent,g3.action],['follow-up',true,'Send your transcript']);
});

test('Claude settles an urgent interview only with a verified quote',async()=>{
  const {application}=await saveApplication(fixtureJob);
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const from='Acme Health <jobs@acmehealth.example.com>';
  const receipt='Thank you for applying to Acme Health.';
  const body=receipt+' The next step in our process is to schedule an interview.';
  const calls=[];
  const ai={readEmail:async({subject})=>{
    calls.push(subject);
    return {category:'confirmation',urgent:false,confidence:'High',quote:subject==='Verified' ? receipt : 'We received your Acme Health application.'};
  }};
  assert.equal(classifyMail({from,text:body}).urgent,true);
  await syncMail({config,ai,api:gmailApi({verified:gmailRow('verified',{from,subject:'Verified',body})})});
  const settled=await db.events.get('gmail:verified');
  assert.deepEqual([settled.category,settled.urgent,settled.source,settled.applicationId,settled.stage],['confirmation',false,'ai',application.id,'Applied']);
  assert.equal((await db.applications.get(application.id)).status,'Applied');
  assert.equal(await db.events.filter(event=>event.urgent&&!event.resolvedAt).count(),0);
  await syncMail({config,ai,api:gmailApi({unverified:gmailRow('unverified',{from,subject:'Unverified',body:body+' REQ-1234.'})})});
  const invite=await db.events.get('gmail:unverified');
  assert.deepEqual([invite.category,invite.urgent,invite.source,invite.stage],['interview',true,'rules','Interview']);
  assert.deepEqual(calls,['Verified','Unverified']);
});

test('Claude can dismiss an urgent rule reading as unrelated or leave related mail for review',async()=>{
  await saveApplication(fixtureJob);
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const from='Training <classes@example.net>';
  const quote='Schedule an interview to practice for your job search.';
  const ai={readEmail:async()=>({category:'unknown',urgent:false,confidence:'High',quote})};
  await syncMail({config,ai,api:gmailApi({
    unrelated:gmailRow('unrelated',{from,subject:'Training',body:quote}),
    related:gmailRow('related',{from,subject:'Acme Health Clinical Coordinator',body:quote})
  })});
  assert.equal(await db.events.get('gmail:unrelated'),undefined);
  const kept=await db.events.get('gmail:related');
  assert.deepEqual([kept.category,kept.urgent,kept.review,kept.applicationId],['unknown',false,true,undefined]);
  const {event}=await addMail(`From: ${from}\nSubject: Training\n\n${quote}`,{ai});
  assert.deepEqual([event.category,event.urgent,event.review],['unknown',false,true]);
});

test('a held receipt becomes urgent only when Claude verifies the request',async()=>{
  const {application}=await saveApplication(fixtureJob);
  const from='Acme Health <jobs@acmehealth.example.com>';
  const quote='Please let us know if you are available for a phone interview on Monday.';
  const body='Thank you for your application. '+quote;
  assert.deepEqual(classifyMail({from,text:body}),{category:'confirmation',urgent:false,confidence:'High',held:true});
  const draft=subject=>`From: ${from}\nSubject: ${subject}\n\n${body}\nReference REQ-1234.`;
  for (const [subject,ai] of [['No Claude',undefined],['No reading',{readEmail:async()=>null}],
    ['Unverified',{readEmail:async()=>({category:'interview',urgent:true,confidence:'High',quote:'Please book your interview for Monday.'})}]]) {
    const {event}=await addMail(draft(subject),{ai});
    assert.deepEqual([event.category,event.urgent,event.source],['confirmation',false,'rules'],subject);
  }
  let calls=0;
  const ai={readEmail:async()=>{
    calls++;
    return {category:'interview',urgent:true,confidence:'High',quote,action:'Share your availability for Monday',deadline:'Monday'};
  }};
  const {event}=await addMail(draft('Verified'),{ai});
  assert.deepEqual([event.category,event.urgent,event.source,event.action,event.stage],['interview',true,'ai','Share your availability for Monday','Interview']);
  assert.equal(event.deadline.text,'Monday');
  assert.equal((await db.applications.get(application.id)).status,'Interview');
  assert.equal(calls,1);
});

test('job alerts and ordinary linked receipts do not call Claude',async()=>{
  await saveApplication(fixtureJob);
  const config=await updateSettings({gmail:true,gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const calls=[];
  const ai={readEmail:async({subject})=>{calls.push(subject);return null;}};
  const body='Schedule an interview for your Acme Health application (REQ-1234).';
  await syncMail({config,ai,api:gmailApi({
    linkedin:gmailRow('linkedin',{from:'jobs@linkedin.com',subject:'LinkedIn jobs',body}),
    handshake:gmailRow('handshake',{from:'jobs@mail.joinhandshake.com',subject:'Handshake jobs',body}),
    promo:gmailRow('promo',{from:'jobs@ads.example',subject:'Promotion',body,labels:['CATEGORY_PROMOTIONS']}),
    receipt:gmailRow('receipt',{from:'jobs@acmehealth.example.com',subject:'Thanks for applying',body:'We received your Acme Health application (REQ-1234).'})
  })});
  assert.deepEqual(calls,[]);
  assert.equal((await db.events.get('gmail:receipt')).source,'rules');
  await syncMail({config,ai,api:gmailApi({tracked:gmailRow('tracked',{
    threadId:'receipt',from:'jobs@linkedin.com',subject:'Tracked thread',body
  })})});
  assert.deepEqual(calls,['Tracked thread']);
});

test('reminders fall a day before a stated deadline, else a day later; notifications cover actions, reminders, news and failing checks',async()=>{
  const {reminderTime,dueTime}=await import('../src/mail.js');
  const sent='2026-11-29T15:00:00Z';
  assert.equal(new Date(dueTime({text:'December 5, 2026 at 10:00 EST'},sent)).toISOString(),'2026-12-05T15:00:00.000Z');
  assert.equal(reminderTime({text:'December 5, 2026 at 10:00 EST'},sent),'2026-12-04T15:00:00.000Z');
  assert.equal(new Date(dueTime({text:'Dec 3'},sent)).getFullYear(),2026);
  assert.equal(reminderTime(null,sent),'2026-11-30T15:00:00.000Z');
  assert.equal(reminderTime({text:'2026-11-29 at 16:00 UTC'},sent),null,'too close for a second alert');
  const calls=[],state={badge:null};
  globalThis.chrome={permissions:{contains:async()=>true},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async({text})=>{state.badge=text;}},
    notifications:{clear:async id=>{calls.push('clear:'+id);return true;},create:async(id,options)=>{calls.push(options.title+'|'+id);return id;}}};
  try {
    await updateSettings({mode:'Active',gmail:true});
    const {notifyUrgent}=await import('../src/service.js');
    const past=new Date(Date.now()-60_000).toISOString();
    await appendEvent({id:'gmail:due',kind:'email',urgent:true,subject:'Assessment',action:'Finish the assessment',deadline:{text:'tomorrow',timezone:null},remindAt:past,notifiedAt:past,acknowledgedAt:past});
    await appendEvent({id:'gmail:new',kind:'email',urgent:true,subject:'Interview invitation',remindAt:new Date(Date.now()+86400000).toISOString()});
    await appendEvent({id:'gmail:news',kind:'email',notice:true,subject:'Your Acme application'});
    await db.runtime.put({id:'health:gmail',kind:'health',error:'Your Gmail sign-in expired.',failingSince:new Date(Date.now()-3*3600_000).toISOString()});
    const config=await settings();
    await notifyUrgent(config.generation);
    assert.ok(calls.includes('MeshJob · Action required|meshjob:mail:gmail:new'));
    assert.ok(calls.includes('MeshJob · Reminder|meshjob:mail:gmail:due'));
    assert.ok(calls.includes('MeshJob · Application update|meshjob:mail:gmail:news'));
    assert.ok(calls.includes('MeshJob · Email checks are failing|meshjob:mail-health'));
    assert.equal(state.badge,'1');
    // Each is said once.
    calls.length=0;
    await notifyUrgent(config.generation);
    assert.deepEqual(calls,[]);
    // With nothing to do, a long failure shows on the badge.
    await actionDone('gmail:new');
    await notifyUrgent(config.generation);
    assert.equal(state.badge,'!');
  } finally {delete globalThis.chrome;}
});
async function actionDone(id) {const {actionState}=await import('../src/tracker.js');await actionState(id,'resolve');}

test('mail action and notification selection matches the separate event scans',async()=>{
  const now=Date.now(), at=new Date(now-60_000).toISOString(), newer=new Date(now-30_000).toISOString();
  const config=await updateSettings({gmail:true,gmailSince:new Date(now-3600_000).toISOString()});
  const action={kind:'email',category:'interview',urgent:true,threadId:'unanswered',at};
  await db.events.bulkAdd([
    {...action,id:'older'},
    {...action,id:'newer',at:newer},
    {...action,id:'answered',threadId:'answered'},
    {...action,id:'undone-reply',threadId:'answered',notice:true},
    {...action,id:'reminder',deadline:{text:'tomorrow'},notifiedAt:at,acknowledgedAt:at,remindAt:at},
    {...action,id:'resolved',resolvedAt:at},
    {id:'undo-reply',kind:'undo',reverses:'undone-reply',at},
    {id:'news',kind:'email',notice:true,urgent:false,at},
    {id:'seen-news',kind:'email',notice:true,notifiedAt:at,at}
  ]);

  // Compute the expected effects using the original independent cursor scans.
  const [entries,news,undo]=await Promise.all([
    db.events.filter(event=>event.urgent && !event.resolvedAt).toArray(),
    db.events.filter(event=>event.notice && !event.notifiedAt).toArray(),
    db.events.filter(event=>event.kind==='undo').toArray()
  ]);
  const reversed=new Set(undo.map(event=>event.reverses));
  const open=entries.filter(event=>!reversed.has(event.id));
  const closed=open.filter(event=>event.threadId==='answered');
  const remaining=open.filter(event=>!closed.includes(event));
  const pending=remaining.filter(event=>!event.acknowledgedAt).sort((a,b)=>b.at.localeCompare(a.at));
  const expected=[
    ...pending.filter(event=>!event.notifiedAt),
    ...remaining.filter(event=>event.notifiedAt && event.remindAt && Date.parse(event.remindAt)<=now && (event.deadline || !event.acknowledgedAt)),
    ...news.filter(event=>!reversed.has(event.id))
  ].map(event=>'meshjob:mail:'+event.id);

  const notifications=[],badges=[];
  globalThis.chrome={action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async({text})=>badges.push(text)},
    notifications:{create:async id=>notifications.push(id),clear:async()=>{}}};
  try {
    const {notifyUrgent}=await import('../src/service.js');
    const api=gmailApi({reply:gmailRow('reply',{threadId:'answered',at:newer,from:'Applicant <applicant@example.com>',
      subject:'Re: Interview',body:'Tuesday works for me.',labels:['SENT']})});
    await syncMail({config,generation:config.generation,api,notify:notifyUrgent});
    assert.deepEqual(notifications,expected);
    assert.deepEqual(badges,[String(pending.length)]);
    const events=await db.events.toArray();
    assert.deepEqual(events.filter(event=>event.resolvedBy==='reply').map(event=>event.id),closed.map(event=>event.id));
    assert.ok(events.find(event=>event.id==='reminder').remindedAt);
  } finally {delete globalThis.chrome;}
});

test('Outlook: the body is read, and a reply in Sent Items closes the action',async()=>{
  const {application}=await saveApplication(fixtureJob);
  await updateSettings({gmail:true,mailProvider:'outlook',gmailSince:new Date(Date.now()-3600_000).toISOString()});
  const paths=[];
  const api=async path=>{
    paths.push(path);
    if(path.includes('sentitems')) return {value:[{sentDateTime:new Date().toISOString()}]};
    return {value:[{id:'AAMkAD1',conversationId:'conv-1',subject:'Interview with Acme Health',bodyPreview:'Hi there',
      body:{contentType:'html',content:'<p>We would love to invite you to interview for REQ-1234.</p><p>Please share your availability.</p><div class="gmail_quote">On Mon someone wrote: old</div>'},
      receivedDateTime:new Date(Date.now()-600_000).toISOString(),from:{emailAddress:{name:'Acme',address:'jobs@acmehealth.example.com'}},isRead:false,webLink:'https://outlook.live.com/owa/?ItemID=1'}]};
  };
  await syncMail({config:await settings(),api});
  assert.match(decodeURIComponent(paths[0]),/\$select=.*\bbody\b/);
  assert.ok(paths.some(path=>decodeURIComponent(path).includes("conversationId eq 'conv-1'")));
  const event=(await db.events.toArray()).find(row=>row.id.startsWith('outlook:'));
  assert.deepEqual([event.applicationId,event.category,event.resolvedBy],[application.id,'interview','reply']);
  assert.ok(!event.excerpt.includes('old'));
});

test('Claude email reading asks for structured JSON every field of which is required',async()=>{
  const config=await updateSettings({budget:1,dailyBudget:1});
  let body;
  const fetcher=async(_url,request)=>{
    body=JSON.parse(request.body);
    return new Response(JSON.stringify({stop_reason:'end_turn',usage:{input_tokens:900,output_tokens:80},
      content:[{type:'text',text:JSON.stringify({category:'rejection',urgent:false,confidence:'High',quote:'We have decided to proceed with other candidates.',action:null,deadline:null,roles:[]})}]}),{status:200});
  };
  const claude=newClaude({config,key:'fixture-key',fetcher});
  const result=await claude.readEmail({subject:'s',from:'f',text:'t',candidates:[]});
  assert.equal(result.category,'rejection');
  assert.equal(result.quote,'We have decided to proceed with other candidates.');
  const schema=body.output_config.format.schema;
  assert.deepEqual(new Set(schema.required),new Set(Object.keys(schema.properties)));
});

test('public job lists stay pending until the ATS confirms the job and cannot revive a closure',async()=>{
  const {CATALOG,unverifiedListJob}=await import('../src/catalog.js');
  const lists=CATALOG.filter(entry=>/SimplifyJobs New Grad|SpeedyApply SWE/.test(entry.name));
  assert.equal(lists.length,2);
  await db.sources.bulkAdd([source,...lists]);
  const official={...row(249),postedAt:new Date(Date.now()-3*3600_000).toISOString(),location:'Chicago, IL'};
  const hint=(list)=>({...official,key:list.id+':249',keys:[list.id+':249',...official.keys],official:false,
    postedAt:null,listedAt:nowISO(),ageFloor:new Date(Date.now()-3*86_400_000).toISOString(),
    sponsorship:{status:'Not Supported'},seniority:'Entry'});
  for(const list of lists) await saveSnapshot(list,{items:[hint(list)]},0);
  const pending=await db.jobs.toCollection().first();
  assert.equal(await db.jobs.count(),1);
  assert.equal(unverifiedListJob(pending),true);
  await saveSnapshot(source,{items:[official]},0);
  const verified=await db.jobs.get(pending.id);
  assert.equal(unverifiedListJob(verified),false);
  assert.equal(verified.postedAt,official.postedAt);
  assert.equal(verified.listedAt,null);
  assert.equal(verified.sponsorship,null);
  assert.equal(verified.seniority,null);
  await saveSnapshot(source,{items:[]},0);
  for(const list of lists) await saveSnapshot(list,{items:[hint(list)]},0);
  assert.equal((await db.jobs.get(pending.id)).active,false);
  assert.equal((await db.jobs.get(pending.id)).postedAt,official.postedAt);
});

test('Discover checks a relevant official board without Claude even with unrelated saved titles',async()=>{
  const {searchNow}=await import('../src/service.js');
  const {entryOf}=await import('../src/directory.js');
  const config=await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Software Engineer']}}));
  const entry=entryOf(source.url,{name:'Example Care',titles:['Clinical Care Coordinator']});
  await db.directory.put(entry);
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  let calls=0;
  globalThis.chrome={permissions:{contains:async()=>true},storage:{local:{get:async()=>({})}}};
  globalThis.fetch=async url=>{
    assert.equal(url,source.endpoint);
    calls++;
    return Response.json({jobs:[1,2].map(id=>({id,title:'Clinical Care Coordinator',location:{name:'Chicago, IL'},
      absolute_url:source.url+'/jobs/'+id,first_published:new Date(Date.now()-3600_000).toISOString()}))});
  };
  try {
    assert.deepEqual(await searchNow({query:'Care Coordinator'}),{verified:2,boards:1,pending:0});
    assert.deepEqual(await searchNow({query:'Care Coordinator'}),{verified:0,boards:0,pending:0});
    assert.equal(calls,1);
    assert.equal(await db.jobs.count(),2);
    assert.deepEqual((await settings()).preferences,config.preferences);
  } finally {globalThis.fetch=originalFetch;globalThis.chrome=originalChrome;}
});

test('a direct list link needs permission and matching official JobPosting data before display',async()=>{
  const {CATALOG,unverifiedListJob}=await import('../src/catalog.js');
  const {verifyPostings}=await import('../src/service.js');
  const list=CATALOG.find(entry=>entry.name.startsWith('SimplifyJobs New Grad'));
  await db.sources.add(list);
  const url='https://careers.example.com/jobs/clinical-coordinator', key=list.id+':direct';
  await saveSnapshot(list,{items:[{key,keys:[key],url,title:'Clinical Coordinator',company:'Example Health',
    official:false,listedAt:nowISO(),sponsorship:{status:'Not Supported'}}]},0);
  const pending=await db.jobs.toCollection().first();
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  let permission=false, disallowed=true, calls=0, responseStatus=200;
  globalThis.chrome={permissions:{contains:async()=>permission}};
  const datePosted=new Date(Date.now()-7200_000).toISOString();
  globalThis.fetch=async request=>{
    if(String(request).endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow: '+(disallowed?'/jobs/':''));
    calls++;
    assert.equal(request,url);
    if(responseStatus!==200) return new Response('',{status:responseStatus});
    return new Response('<script type="application/ld+json">'+JSON.stringify({'@type':'JobPosting',url,datePosted,
      hiringOrganization:{name:'Example Health'},title:'Clinical Coordinator',description:'Coordinate patient care.'})+'</script>');
  };
  try {
    await verifyPostings(await settings(),0);
    assert.equal(calls,0);
    assert.equal(unverifiedListJob(await db.jobs.get(pending.id)),true);
    permission=true;
    await db.runtime.delete('run:verify');
    await verifyPostings(await settings(),0);
    assert.equal(calls,0,'robots rules prevent the posting request');
    disallowed=false;
    await db.jobs.update(pending.id,{checkedAt:null});
    await db.runtime.delete('run:verify');
    await verifyPostings(await settings(),0);
    const verified=await db.jobs.get(pending.id);
    assert.equal(verified.official,true);
    assert.equal(verified.postedAt,datePosted);
    assert.equal(verified.sponsorship.status,'Unknown');
    responseStatus=410;
    await db.jobs.update(pending.id,{checkedAt:null});
    await db.runtime.delete('run:verify');
    assert.equal(await verifyPostings(await settings(),0),1);
    assert.equal((await db.jobs.get(pending.id)).active,false);
  } finally {globalThis.fetch=originalFetch;globalThis.chrome=originalChrome;}
});

test('priority cadence advances healthy old schedules without disturbing workday cooldown or disabled boards',async()=>{
  const {applyPriorityCadence}=await import('../src/service.js');
  const {checkMinutes}=await import('../src/domain.js');
  const {PRIORITY_BOARDS,PRIORITY_CAREERS,PRIORITY_EMPLOYERS}=await import('../src/priority-employers.js');
  assert.equal(PRIORITY_EMPLOYERS.length,45);
  assert.equal(new Set([...PRIORITY_BOARDS.map(board=>board.name),...Object.keys(PRIORITY_CAREERS)]).size,45);
  const now=Date.now(), nextAt=now+360*60_000, lastCompleteAt=new Date(now-30*60_000).toISOString();
  const openai={...detectSource('https://jobs.ashbyhq.com/openai'),name:'Renamed',lastCompleteAt,nextAt};
  const nvidia={...detectSource('https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite'),name:'NVIDIA',errorStatus:429,error:'HTTP 429',lastCompleteAt,nextAt};
  const stripe={...detectSource('https://job-boards.greenhouse.io/stripe'),enabled:false,lastCompleteAt,nextAt};
  await db.sources.bulkAdd([openai,nvidia,stripe,source]);
  await applyPriorityCadence(0,now);
  assert.equal((await db.sources.get(openai.id)).nextAt,now);
  assert.equal((await db.sources.get(nvidia.id)).nextAt,nextAt);
  assert.equal((await db.sources.get(stripe.id)).enabled,false);
  assert.equal((await db.sources.get(stripe.id)).nextAt,nextAt);
  assert.equal((await db.sources.get(source.id)).priority,undefined);
  assert.equal(checkMinutes(await db.sources.get(openai.id)),10);
  assert.equal(checkMinutes(await db.sources.get(nvidia.id)),30);
});

test('xAI migration verifies the official SpaceXSI scope and keeps existing records until the replacement has two scheduled successes',async()=>{
  const {runSource}=await import('../src/service.js');
  const {collect,boardRoot}=await import('../src/sources.js');
  const old={...detectSource('https://job-boards.greenhouse.io/xai'),name:'xAI'};
  const scoped={...detectSource('https://www.spacex.com/careers/jobs?programs=SpaceXSI'),name:'xAI',priority:true};
  const unscoped=detectSource('https://job-boards.greenhouse.io/spacex');
  assert.notEqual(scoped.id,unscoped.id);
  assert.equal(boardRoot(scoped),scoped.url);
  await db.sources.bulkAdd([old,scoped,unscoped]);
  await saveSnapshot(old,{items:[{...row(101),company:'xAI'}]},0);
  const legacyJob=(await db.jobs.toArray())[0];
  await db.sources.update(old.id,{error:'HTTP 404',errorStatus:404});
  const posting=(id,program)=>({id, title:'Engineer '+id, location:{name:'Palo Alto, CA'},requisition_id:'R'+id,
    first_published:'2026-11-29T12:00:00Z',absolute_url:unscoped.url+'/jobs/'+id,metadata:[{name:'Program',value:[program]}]});
  const makeResponse=items=>Response.json({meta:{total:items.length},jobs:items});
  const items=[posting(200,'Starlink'),posting(201,'SpaceXSI')];
  const full=await collect(unscoped,{fetcher:async()=>makeResponse(items)});
  await saveSnapshot(unscoped,full,0);
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  let current=items;
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async()=>makeResponse(current);
  try {
    await runSource(scoped.id,{generation:0});
    assert.equal((await db.sources.get(old.id)).enabled,true);
    current=[items[0]];
    await assert.rejects(()=>runSource(scoped.id,{generation:0}),/SpaceXSI program could not be verified/);
    assert.equal((await db.jobs.get(legacyJob.id)).active,true);
    assert.equal((await db.jobs.where('urls').equals(items[1].absolute_url).first()).active,true);
    current=items;
    await runSource(scoped.id,{generation:0});
    assert.equal((await db.sources.get(old.id)).enabled,true);
    await runSource(scoped.id,{generation:0});
    assert.equal((await db.sources.get(old.id)).supersededBy,scoped.id);
    assert.equal((await db.jobs.get(legacyJob.id)).active,false);
    const group=await db.jobs.where('urls').equals(items[1].absolute_url).toArray();
    assert.equal(group.length,1);
    assert.equal(group[0].company,'xAI');
    assert.equal(group[0].members[scoped.id].official,true);
    const outside=await db.jobs.where('urls').equals(items[0].absolute_url).first();
    assert.equal(outside.members[scoped.id],undefined);
  } finally { globalThis.fetch=originalFetch;globalThis.chrome=originalChrome; }
});

test('priority employer links recognize exact posting identities for all eleven companies',async()=>{
  const {officialPosting}=await import('../src/official-postings.js');
  const cases=[
    ['Google','https://www.google.com/about/careers/applications/jobs/results/90000000000000159-software-engineer?gh_src=tracking'],
    ['IBM','https://careers.ibm.com/en_US/careers/JobDetail/Associate-Application-Developer/90112'],
    ['Microsoft','https://apply.careers.microsoft.com/careers/job?pid=9000000000000158&utm_source=list'],
    ['Amazon','https://www.amazon.jobs/en/jobs/90000130/software-development-engineer'],
    ['Meta','https://www.metacareers.com/profile/job_details/9000000000000157'],
    ['AMD','https://careers.amd.com/careers-home/jobs/90109'],
    ['Oracle','https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/jobsearch/job/312345'],
    ['Uber','https://jobs.uber.com/en/jobs/900113/'],
    ['Apple','https://jobs.apple.com/en-us/details/990000002-0001/software-development-engineer'],
    ['Bloomberg','https://careers.bloomberg.com/job/detail/90114'],
    ['Cursor','https://cursor.com/careers/software-engineer-pretraining-data']
  ];
  for(const [company,url] of cases) assert.equal(officialPosting(url)?.company,company);
  const key=url=>officialPosting(url)?.key;
  assert.equal(key(cases[2][1]),key('https://apply.careers.microsoft.com/careers/job/9000000000000158-role'));
  assert.equal(key(cases[6][1]),key('https://careers.oracle.com/en/sites/jobsearch/job/312345'));
  assert.notEqual(key(cases[8][1]),key('https://jobs.apple.com/en-us/details/990000002-0002/software-development-engineer'));
  for(const url of [
    'https://jobs.apple.com/en-us/search','https://jobs.apple.com.other.example/en-us/details/990000002-0001/test',
    'https://www.amazon.jobs/applicant/jobs/90000130/apply','https://www.metacareers.com/jobsearch/',
    'https://another.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/jobsearch/job/312345',
    'https://apply.careers.microsoft.com/careers/job/124-name?pid=256'
  ]) assert.equal(officialPosting(url),null);
});

test('manual career import verifies the same open job, keeps foreign jobs and rejects stale or blocked pages',async()=>{
  const {importOfficialCareerPosting}=await import('../src/service.js');
  const {officialPosting}=await import('../src/official-postings.js');
  const url='https://apply.careers.microsoft.com/careers/job/990000002-software-development-engineer';
  const alias='https://apply.careers.microsoft.com/careers/job/990000002-another-title?utm_source=list';
  const job={...officialPosting(url),title:'Development Engineer',company:'Microsoft'};
  const tracked=await saveApplication(job,{stage:'Preparing'});
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  const requests=[];
  let mode='ok', date='2026-11-30T12:00:00Z', accessible=true;
  globalThis.chrome={permissions:{contains:async()=>accessible}};
  globalThis.fetch=async requested=>{
    requests.push(requested);
    if(requested.endsWith('/robots.txt')) return new Response(mode==='blocked'?'User-agent: *\nDisallow: /careers/job':'User-agent: *\nAllow: /');
    if(mode==='limited') return new Response('',{status:429,headers:{'Retry-After':'3600'}});
    const row={'@type':'JobPosting',title:job.title,description:'<p>Build and test local software.</p>',
      hiringOrganization:mode==='missing-company'?undefined:{name:'Microsoft Corporation'},
      jobLocation:{address:{addressCountry:mode==='foreign'?'GB':'US',addressRegion:'CA',addressLocality:'Cupertino'}},
      datePosted:date,url:mode==='wrong-id'?url.replace('990000002','990000003'):url,
      validThrough:mode==='expired'?'2000-01-01T00:00:00Z':undefined};
    return new Response('<script type="application/ld+json">'+JSON.stringify(row)+'</script>');
  };
  try {
    for(const bad of ['blocked','missing-company','wrong-id','expired']) {
      mode=bad;
      await assert.rejects(()=>importOfficialCareerPosting(url));
    }
    accessible=false;
    await assert.rejects(()=>importOfficialCareerPosting(url),/Access was not granted/);
    accessible=true;
    assert.equal(await db.jobs.count(),1);
    assert.equal((await db.jobs.get(tracked.application.jobId)).official,false);
    mode='ok';
    const imported=await importOfficialCareerPosting(alias);
    assert.equal(imported.id,tracked.application.jobId);
    assert.equal(imported.added,false);
    const before=await db.jobs.get(imported.id);
    assert.equal(before.official,true);
    assert.equal(before.url,url);
    date='2026-11-30T12:15:00Z';
    mode='foreign';
    await db.jobs.update(before.id,{hidden:true});
    await importOfficialCareerPosting(url);
    assert.equal(await db.jobs.count(),1);
    const after=await db.jobs.get(imported.id);
    assert.equal(after.postedAt,before.postedAt);
    assert.equal(after.hidden,true);
    assert.deepEqual(after.countries,['United Kingdom']);
    assert.equal(after.manual,true);
    assert.equal((await db.applications.get(tracked.application.id)).jobId,after.id);
    mode='limited';
    await assert.rejects(()=>importOfficialCareerPosting(url),/429/);
    await assert.rejects(()=>importOfficialCareerPosting(url),/Next check after/);
    assert.equal(requests.filter(requested=>requested===url).length,5);
    const count=requests.length;
    await assert.rejects(()=>importOfficialCareerPosting('https://cursor.com/careers/software-engineer-pretraining-data'),/verification is unavailable/);
    assert.equal(requests.length,count);
    assert.equal((await db.jobs.get(imported.id)).active,true);
  } finally {globalThis.fetch=originalFetch;globalThis.chrome=originalChrome;}
});

test('Amazon detail markup needs the same ID on both the posting and the official Apply link',async()=>{
  const {amazonCareerPosting}=await import('../src/sources.js');
  const url='https://www.amazon.jobs/en/jobs/90000130/software-development-engineer';
  const html='<meta property="og:url" content="'+url+'"><h1>Software Development Engineer</h1>'+
    '<a href="/applicant/jobs/90000130/apply">Apply</a><div id="job-detail-body">'+
    '<div class="content"><p>Write and test software.</p></div><div class="location-icon"><ul><li>USA, WA, Seattle</li></ul></div></div>';
  assert.equal(amazonCareerPosting(html,url)[0]?.location,'USA, WA, Seattle');
  assert.equal(amazonCareerPosting(html.replace('/90000130/apply','/90000131/apply'),url).length,0);
  assert.equal(amazonCareerPosting(html.replace('<h1>Software Development Engineer</h1>',''),url).length,0);
});

test('official links from list leads reuse the verified posting and a 410 closes it',async()=>{
  const {CATALOG}=await import('../src/catalog.js');
  const {importOfficialCareerPosting, verifyPostings}=await import('../src/service.js');
  const {officialPosting}=await import('../src/official-postings.js');
  const list=CATALOG.find(entry=>entry.name.startsWith('SimplifyJobs New Grad'));
  await db.sources.add(list);
  const url='https://apply.careers.microsoft.com/careers/job/90109', key=list.id+':microsoft';
  await saveSnapshot(list,{items:[{key,keys:[key],url,title:'Software Engineer',company:'Microsoft',official:false,listedAt:nowISO()}]},0);
  const pending=await db.jobs.toCollection().first();
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  let status=200;
  const postedAt=new Date(Date.now()-3600_000).toISOString();
  globalThis.chrome={permissions:{contains:async()=>true}};
  globalThis.fetch=async target=>{
    if(target.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /');
    if(status!==200) return new Response('',{status});
    return new Response('<script type="application/ld+json">'+JSON.stringify({'@type':'JobPosting',url,datePosted:postedAt,
      title:'Software Engineer',description:'Build software.',hiringOrganization:{name:'Microsoft Corporation'},
      jobLocation:{address:{addressCountry:'US'}}})+'</script>');
  };
  try {
    await verifyPostings(await settings(),0);
    const verified=await db.jobs.get(pending.id);
    assert.equal(verified.official,true);
    assert.equal(verified.postedAt,postedAt);
    assert.equal(verified.listedAt,null);
    assert.equal(verified.key,officialPosting(url).key);
    assert.equal((await importOfficialCareerPosting(url)).id,pending.id);
    assert.equal(await db.jobs.count(),1);
    status=410;
    await db.jobs.update(pending.id,{checkedAt:null});
    await db.runtime.delete('run:verify');
    assert.equal(await verifyPostings(await settings(),0),1);
    assert.equal((await db.jobs.get(pending.id)).active,false);
  } finally {globalThis.fetch=originalFetch;globalThis.chrome=originalChrome;}
});

test('Google detail markup requires the matching section and its own Apply link',async()=>{
  const {googleCareerPosting}=await import('../src/sources.js');
  const id='129552395259519686';
  const url='https://www.google.com/about/careers/applications/jobs/results/'+id+'-software-engineer';
  const markup='<link rel="canonical" href="'+url+'"><div data-id="'+id+'"><h2>Software Engineer</h2>'+
    '<a href="./apply?jobId=official-token&amp;loc=US" aria-label="Apply"></a>'+
    '<span class="r0wTof">Mountain View, CA, USA</span><div><h3>About the job</h3><p>Develop public tools.</p></div></div>';
  assert.deepEqual(googleCareerPosting(markup,url)[0]?.countries,['United States']);
  assert.equal(googleCareerPosting(markup.replace('data-id="'+id,'" data-id="000000000'),url).length,0);
  assert.equal(googleCareerPosting(markup.replace('./apply','https://other.example/apply'),url).length,0);
});

test('the scheduler checks connected career indexes without a user-supplied posting',async()=>{
  const {CAREER_INDEXES}=await import('../src/career-indexes.js');
  const {addSources,tick}=await import('../src/service.js');
  const google=CAREER_INDEXES.find(source=>source.name==='Google');
  const amazon=CAREER_INDEXES.find(source=>source.name==='Amazon');
  const job=id=>google.origin+'/about/careers/applications/jobs/results/'+id+'-clinical-informatics';
  const [initial,added,invalid]=['123456701','123456702','123456703'];
  let googleResults=[initial],limited=false,blocked=false;
  const amazonJob=amazon.origin+'/en/jobs/123456/staff-pharmacist';
  const hits=[];
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  await updateSettings({onboarded:true,mode:'Active',dailySearch:false,preferences:{titles:[]}});
  globalThis.chrome={
    permissions:{contains:async ({origins})=>origins.every(origin=>[google.origin+'/*',amazon.origin+'/*'].includes(origin))},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    hits.push(url);
    if(url.endsWith('/robots.txt')) return new Response(blocked&&url.startsWith(google.origin)?
      'User-agent: *\nDisallow: /about/careers/applications/jobs/results':'User-agent: *\nAllow: /');
    if(url===google.endpoint) {
      if(limited) return new Response('',{status:429,headers:{'Retry-After':'3600'}});
      return new Response(googleResults.map(id=>'<a href="jobs/results/'+id+'-clinical-informatics">Job</a>').join('')+
        '<a href="https://metacareers.com/jobs/123456789">External link</a>');
    }
    if(url===amazon.endpoint) return Response.json({jobs:[{country_code:'USA',job_path:new URL(amazonJob).pathname,
      posted_date:new Date(Date.now()-24*3600_000).toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'})}]});
    if(url===amazonJob) return new Response('<meta property="og:url" content="'+url+'"><h1>Staff Pharmacist</h1>'+
      '<a href="/applicant/jobs/123456/apply">Apply</a><div id="job-detail-body"><div class="content">Serve patients.</div>'+
      '<div class="location-icon"><ul><li>USA, TX, Austin</li></ul></div></div>');
    if(googleResults.some(id=>url===job(id))) {
      if(url===job(invalid)) return new Response('Closed posting',{status:410});
      return new Response('<link rel="canonical" href="'+url+'"><div data-id="'+googleResults.find(id=>url===job(id))+
        '"><h2>Clinical Informatics</h2><a href="./apply?jobId=token&amp;loc=US">Apply</a>'+
        '<span class="r0wTof">Seattle, WA, USA</span><div><h3>About the job</h3><p>Support clinical software.</p></div></div>');
    }
    throw new Error('Unexpected network access '+url);
  };
  try {
    await addSources([{...google,auto:true}]);
    await tick();
    assert.equal(await db.sources.count(),2);
    const first=await db.jobs.filter(row=>row.company==='Google').first();
    assert.ok(first,(await db.sources.get(google.id)).error);
    assert.equal(first.official,true);
    assert.equal(first.lastAbsentAt,null);
    const pharmacist=await db.jobs.filter(row=>row.company==='Amazon').first();
    assert.equal(pharmacist.url,amazonJob);
    assert.equal(pharmacist.postedAt,null);
    assert.equal(pharmacist.dateEvidence.kind,'Amazon Careers posting date');
    assert.equal(hits.filter(url=>url===google.origin+'/robots.txt').length,1);
    googleResults=[added,invalid,initial];
    await db.sources.update(google.id,{nextAt:0});
    await tick();
    const newest=await db.jobs.filter(row=>row.url===job(added)).first();
    assert.ok(newest.lastAbsentAt);
    assert.equal(newest.postedAt,null);
    assert.equal((await db.sources.get(google.id)).consecutiveChecks,2);
    assert.equal(await db.jobs.count(),3);
    googleResults=[added];
    await db.sources.update(google.id,{nextAt:0});
    await tick();
    assert.equal((await db.jobs.get(first.id)).active,true);
    assert.equal(hits.filter(url=>url===job(added)).length,1);
    blocked=true;
    await db.sources.update(google.id,{nextAt:0});
    await tick();
    assert.match((await db.sources.get(google.id)).error,/disallows automated checks/);
    blocked=false;limited=true;
    await db.sources.update(google.id,{nextAt:0});
    await tick();
    assert.equal((await db.sources.get(google.id)).errorStatus,429);
    const cooldown=await db.runtime.get('pause:www.google.com');
    assert.ok(cooldown.expiresAt>Date.now());
    assert.equal(await db.jobs.count(),3);
  } finally {globalThis.fetch=originalFetch;globalThis.chrome=originalChrome;}
});

test('a fresh installation seeds and reads a permitted official source without user configuration',async()=>{
  const {tick,removeSource}=await import('../src/service.js');
  const {DISCOVERY_EMPLOYERS}=await import('../src/default-job-boards.js');
  const arm=DISCOVERY_EMPLOYERS.find(row=>row.name==='Arm');
  const path='/en/job/austin/engineering-operations/33099/12345', url=arm.origin+path;
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  const visits=[];
  globalThis.chrome={
    permissions:{contains:async({origins})=>origins.every(origin=>origin===arm.origin+'/*')},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async endpoint=>{
    visits.push(endpoint);
    if(endpoint===arm.origin+'/robots.txt') return new Response('User-agent: *\nAllow: /');
    if(endpoint===arm.endpoint) return new Response('<a href="'+path+'">Operations engineer</a>');
    if(endpoint===url) return new Response('<script type="application/ld+json">'+JSON.stringify({
      '@type':'JobPosting',title:'Operations engineer',url,description:'Build systems in Austin.',
      hiringOrganization:{name:'ARM'},jobLocation:{address:{addressLocality:'Austin',addressRegion:'TX',addressCountry:'US'}},
      datePosted:new Date(Date.now()-86_400_000).toISOString().slice(0,10)
    })+'</script>');
    if(endpoint.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    throw new Error('Unexpected network access '+endpoint);
  };
  try {
    assert.equal(await db.settings.count(),0);
    await tick();
    const job=await db.jobs.where('urls').equals(url).first();
    assert.ok(job);
    assert.equal(job.official,true);
    assert.equal(job.dateEvidence.precision,'day');
    assert.equal(await db.settings.count(),0);
    assert.equal((await db.sources.get(arm.id)).addedBy,'Bundled discovery');
    await removeSource(arm.id);
    await tick();
    assert.equal(await db.sources.get(arm.id),undefined);
    assert.equal(visits.filter(endpoint=>endpoint===arm.endpoint).length,1);
  } finally { globalThis.fetch=originalFetch;globalThis.chrome=originalChrome; }
});

test('a bundled source upgrade connects new boards and retires only obsolete bundled boards',async()=>{
  const {tick}=await import('../src/service.js');
  const {DISCOVERY_EMPLOYERS}=await import('../src/default-job-boards.js');
  const [existing,added]=['Roblox','Atlassian'].map(name=>DISCOVERY_EMPLOYERS.find(row=>row.name===name));
  const obsolete=['https://enterpriseplatform.dell.com/hcmUI/CandidateExperience/en/sites/careers/jobs',
    'https://www.tesla.com/careers/search'].map(url=>({...detectSource(url),auto:true,addedBy:'Bundled discovery'}));
  const manual={...detectSource('https://www.example.com/careers'),addedBy:'You'};
  const nextAt=Date.now()+600_000;
  await db.sources.bulkAdd([...obsolete,{...manual,nextAt},
    {...existing,auto:true,addedBy:'Bundled discovery',fullNext:false,lastCompleteAt:nowISO(),nextAt}]);
  await db.runtime.put({id:'default-discovery-boards',kind:'directory',version:7});
  const beforeFetch=globalThis.fetch, beforeChrome=globalThis.chrome;
  const visited=[];
  globalThis.chrome={
    permissions:{contains:async({origins})=>origins.every(origin=>origin===added.origin+'/*')},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    visited.push(url);
    if(url.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    if(url===added.origin+'/robots.txt') return new Response('User-agent: *\nDisallow: /company/careers/detail/*');
    if(url===added.endpoint) return Response.json([]);
    throw new Error('Unexpected network access '+url);
  };
  try {
    await tick();
    assert.ok((await db.sources.get(added.id)).lastCompleteAt);
    assert.equal((await db.runtime.get('default-discovery-boards')).version,12);
    for(const source of obsolete) {
      const retired=await db.sources.get(source.id);
      assert.equal(retired.enabled,false);
      assert.ok(retired.retiredAt);
      assert.ok(!visited.includes(source.endpoint));
    }
    const saved=await db.sources.get(existing.id);
    assert.equal(saved.enabled,true);
    assert.equal(saved.retiredAt,undefined);
    assert.equal(saved.nextAt,nextAt);
    assert.equal(saved.fullNext,false);
    assert.deepEqual(await db.sources.get(manual.id),{...manual,nextAt});
    assert.ok(!visited.some(url=>url.startsWith(existing.endpoint)));
    assert.equal(await db.settings.count(),0);
  } finally { globalThis.fetch=beforeFetch;globalThis.chrome=beforeChrome; }
});

test('scheduled list leads add only ByteDance jobs confirmed by their matching official apply link',async()=>{
  const {tick,verifyPostings}=await import('../src/service.js');
  const {CATALOG}=await import('../src/catalog.js');
  const {officialPosting}=await import('../src/official-postings.js');
  const ids=['7714218114375764277','7714218114375764278'];
  const title='Software Engineer - Graduate';
  const origin='https://joinbytedance.com';
  const [valid,wrong]=ids.map(id=>origin+'/search/'+id);
  const legacy='https://jobs.bytedance.com/en/position/'+ids[0]+'/detail';
  assert.deepEqual(officialPosting(legacy),officialPosting(valid));
  const html=applyId=>`<meta property="og:title" content="${title}"><h2>${title}</h2>
    <div><p>Location:</p><p>San Jose</p></div><div><p>Responsibilities</p><p>Build distributed systems.</p></div>
    <a href="https://jobs.bytedance.com/en/resume/${applyId}/apply">Apply to this job</a>`;
  const beforeFetch=globalThis.fetch, beforeChrome=globalThis.chrome;
  const endpoints=CATALOG.filter(row=>row.tenant.startsWith('SimplifyJobs/')).map(row=>row.endpoint);
  const visits=[];
  let closed=false;
  globalThis.chrome={
    permissions:{contains:async({origins})=>origins.every(value=>[origin+'/*','https://raw.githubusercontent.com/*'].includes(value))},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    if(endpoints.includes(url)) return Response.json([legacy,valid,wrong].map(url=>({url,title,company_name:'ByteDance',
      locations:['San Jose, CA'],date_posted:Math.floor(Date.now()/1000)-60,active:true})));
    if(url===origin+'/robots.txt') return new Response('User-agent: *\nAllow: /search');
    if([valid,wrong].includes(url)) {
      visits.push(url);
      return closed?new Response('',{status:410}):new Response(html(ids[0]));
    }
    if(url.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    throw new Error('Unexpected network access '+url);
  };
  try {
    await tick();
    const jobs=await db.jobs.filter(row=>row.company==='ByteDance'&&row.official).toArray();
    assert.equal(jobs.length,1);
    assert.equal(jobs[0].url,valid);
    assert.equal(jobs[0].listedAt,null);
    assert.equal(jobs[0].dateEvidence,null);
    assert.equal(jobs[0].postedAt,null);
    assert.equal(jobs[0].active,true);
    assert.equal(visits.filter(url=>url===valid).length,1);
    assert.equal(await db.settings.count(),0);
    closed=true;
    await db.jobs.update(jobs[0].id,{checkedAt:new Date(Date.now()-2*86_400_000).toISOString()});
    await db.runtime.update('run:verify',{expiresAt:0});
    assert.equal(await verifyPostings(await settings(),0),1);
    assert.equal((await db.jobs.get(jobs[0].id)).active,false);
  } finally { globalThis.fetch=beforeFetch;globalThis.chrome=beforeChrome; }
});

test('manual employers stay unverified list leads even with permission',async()=>{
  const {importOfficialCareerPosting,previewSource,tick}=await import('../src/service.js');
  const {CATALOG,unverifiedListJob}=await import('../src/catalog.js');
  const {leadHealthId,LEAD_PERMISSION_ORIGINS,PRIORITY_CAREERS,PRIORITY_LEAD_SCAN,SUPPLEMENTAL_EMPLOYERS}=await import('../src/priority-employers.js');
  const {listLeadEmployer}=await import('../src/official-postings.js');
  const {routedEmployer}=await import('../src/list-lead.js');
  const {discoverVisibility}=await import('../src/discover-visibility.js');
  const dell='https://enterpriseplatform.dell.com', root='/hcmUI/CandidateExperience', title='Platform Engineer';
  const detail=id=>dell+root+'/en/sites/careers/job/'+id;
  const legacy='https://iawmqy.fa.ocs.oraclecloud.com'+root+'/en/sites/CX_1001/job/900123';
  const tesla='https://www.tesla.com/careers/search/job/engineering-technician-900122';
  const apple='https://jobs.apple.com/en-us/details/990000002';
  const appleCareers='https://jobs.apple.com/en-us/search';
  const manual=[
    ['Meta','Meta Platforms Inc.','https://www.metacareers.com/jobs/90000000123'],
    ['Bloomberg','Bloomberg L.P.','https://careers.bloomberg.com/job/detail/90114'],
    ['Cursor','Anysphere','https://cursor.com/careers/software-engineer-platform'],
    ['Apple','Apple Inc.',apple]
  ];
  const unrelated=[
    ['Bloomberg Industry Group','https://careers.bloomberg.com/job/detail/90115'],
    ['Apple Bank',apple.replace('990000002','990000003')],
    ['Applied Materials',apple.replace('990000002','990000004')],
    ['Applied Intuition',apple.replace('990000002','990000005')]
  ];
  const previousFetch=globalThis.fetch,previousChrome=globalThis.chrome;
  const employerOrigins=[dell,new URL(legacy).origin,new URL(tesla).origin,...manual.map(([, ,url])=>new URL(url).origin)];
  const visits=[];
  const listEndpoints=CATALOG.filter(row=>row.tenant.startsWith('SimplifyJobs/')).map(row=>row.endpoint);
  const delta=()=>Math.floor(Date.now()/1000)-60;
  const lead=(company_name,url)=>({company_name,url,title,locations:['Round Rock, TX'],date_posted:delta(),active:true});
  globalThis.chrome={
    permissions:{contains:async({origins})=>origins.every(origin=>['https://raw.githubusercontent.com/*',...employerOrigins.map(url=>url+'/*')].includes(origin))},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    visits.push(url);
    if(listEndpoints.includes(url)) return Response.json([lead('Dell Technologies',legacy),lead('Dell',detail('900123')),
      lead('Dell',detail('900124')),lead('Tesla',tesla),
      lead('Tesla Motors','https://www.tesla.com/careers/search/job/900122'),
      ...manual.map(([,alias,url])=>lead(alias,url)),...unrelated.map(([company,url])=>lead(company,url))]);
    if(url.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    throw new Error('Unexpected request '+url);
  };
  try {
    const appleHealth=leadHealthId('Apple');
    await db.runtime.put({id:appleHealth,error:'Failed to fetch',nextAt:Date.now()-1});
    await tick();
    assert.equal(await db.runtime.get(appleHealth),undefined);
    assert.equal(LEAD_PERMISSION_ORIGINS.Apple,undefined);
    assert.equal(PRIORITY_CAREERS.Apple,appleCareers);
    const scan=await db.runtime.get(PRIORITY_LEAD_SCAN);
    assert.equal(scan.counts['Dell Technologies'],2);
    assert.equal(scan.counts.Tesla,1);
    const dellJobs=await db.jobs.filter(row=>row.company==='Dell Technologies').toArray();
    assert.equal(dellJobs.length,2);
    assert.ok(dellJobs.every(job=>job.active&&unverifiedListJob(job)));
    assert.equal(dellJobs.filter(job=>job.urls.includes(legacy)&&job.urls.includes(detail('900123'))).length,1);
    const teslaJobs=await db.jobs.filter(row=>row.company==='Tesla').toArray();
    assert.equal(teslaJobs.length,1);
    assert.equal(teslaJobs[0].official,false);
    assert.equal(new Set(SUPPLEMENTAL_EMPLOYERS).size,SUPPLEMENTAL_EMPLOYERS.length);
    const at=Date.now(), preferences={freshnessHours:24,titles:[title]};
    for(const [company,alias,url] of manual) {
      assert.equal(scan.counts[company],1);
      assert.equal(routedEmployer(alias),company);
      const job=await db.jobs.where('urls').equals(url).first();
      assert.equal(job?.company,company);
      assert.ok(unverifiedListJob(job));
      assert.equal(discoverVisibility(job,preferences,{at}),'visible');
      assert.equal(discoverVisibility(job,{...preferences,titles:['Accountant']},{at}),'hidden');
      assert.equal(discoverVisibility({...job,location:'Toronto, Canada'},preferences,{at}),'hidden');
      assert.equal(discoverVisibility(job,preferences,{at:at+25*3_600_000}),'hidden');
      await assert.rejects(importOfficialCareerPosting(url),/Automatic verification is unavailable/);
    }
    for(const [company,aliases] of [['Meta',['meta','meta platforms','meta platforms inc']],
      ['Bloomberg',['bloomberg','bloomberg lp','bloomberg l p']],['Cursor',['cursor','anysphere','anysphere inc']],
      ['Apple',['apple','apple inc']]]) {
      for(const alias of aliases) assert.equal(listLeadEmployer(alias),company);
    }
    for(const company of ['Bloomberg Law',...unrelated.map(([company])=>company)]) {
      assert.equal(listLeadEmployer(company),undefined);
      assert.equal(routedEmployer(company),undefined);
    }
    for(const [,url] of unrelated)
      assert.equal(discoverVisibility(await db.jobs.where('urls').equals(url).first(),preferences,{at}),'hidden');
    for(const url of [dell+root+'/en/sites/careers/jobs',legacy.replace(/\/job\/\d+$/,'/jobs'),new URL('/careers/search',tesla).href,appleCareers])
      await assert.rejects(previewSource({url}),/public job lists or manual entry/);
    await assert.rejects(importOfficialCareerPosting(detail('900123')),/Automatic verification is unavailable/);
    assert.deepEqual(visits.filter(url=>employerOrigins.includes(new URL(url).origin)),[]);
  } finally {globalThis.fetch=previousFetch;globalThis.chrome=previousChrome;}
});

test('the old Cursor Ashby board still goes dormant on sustained 404s',async t=>{
  const {runSource}=await import('../src/service.js');
  const source=detectSource('https://jobs.ashbyhq.com/anysphere');
  await db.sources.put({...source,name:'Cursor',auto:true,failingSince:new Date(Date.now()-2*86_400_000).toISOString()});
  const previousChrome=globalThis.chrome;
  globalThis.chrome={permissions:{contains:async()=>true}};
  t.after(()=>{globalThis.chrome=previousChrome;});
  const visits=[];
  t.mock.method(globalThis,'fetch',async url=>{
    visits.push(url);
    assert.ok([source.endpoint,source.url].includes(url));
    return new Response('',{status:404});
  });
  await assert.rejects(runSource(source.id),{status:404});
  const current=await db.sources.get(source.id);
  assert.equal(current.dormant,true);
  assert.equal(current.errorStatus,404);
  assert.deepEqual(visits,[source.endpoint,source.url]);
});

test('Microsoft list leads and Claude results converge on one verified job per requisition',async()=>{
  const {CATALOG}=await import('../src/catalog.js');
  const {LEAD_PERMISSION_ORIGINS,leadHealthId}=await import('../src/priority-employers.js');
  const {searchNow,tick,verifyPostings}=await import('../src/service.js');
  const {freshness}=await import('../src/domain.js');
  const origin=LEAD_PERMISSION_ORIGINS.Microsoft, healthId=leadHealthId('Microsoft');
  const endpoint=origin+'/careers/job/';
  const urls=[endpoint+'1001',endpoint+'1002',endpoint+'1003',endpoint+'1004',endpoint+'1005'];
  const listEndpoints=CATALOG.filter(row=>row.tenant.startsWith('SimplifyJobs/')).map(row=>row.endpoint);
  const [official,foreign,conflict,closed,other]=urls;
  const title='Supply Chain Operations Manager';
  const date=new Date(Date.now()-5*86_400_000).toISOString().slice(0,10);
  const listed=Math.floor(Date.now()/1000)-3600;
  const row=(url)=>({url,title,company_name:'Microsoft',locations:['Seattle, WA'],date_posted:listed,active:true});
  const hits=[];
  let permission=false, gone=false, searches=0;
  const oldFetch=globalThis.fetch,oldChrome=globalThis.chrome;
  globalThis.chrome={
    storage:{local:{get:async()=>({claudeKey:'fixture-key'})}},
    permissions:{contains:async({origins})=>origins.every(value=>value==='https://raw.githubusercontent.com/*'||
      value==='https://api.anthropic.com/*'||permission&&value===origin+'/*')},
    action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async (url,options)=>{
    hits.push(url);
    if(listEndpoints.includes(url)) return Response.json([row(official+'?utm_source=one'),row(foreign),row(conflict),row(closed),
      {...row(endpoint+'1006'),date_posted:listed-14*86_400},
      {...row('https://www.metacareers.com/jobs/5000'),company_name:'Meta'}]);
    if(url===origin+'/robots.txt') return new Response('User-agent: *\nAllow: /careers');
    if(url==='https://api.anthropic.com/v1/messages') {
      const input=JSON.parse(JSON.parse(options.body).messages[0].content);
      // A verified job is then scored from its stored description; only searches count here.
      if(!input.targetEmployers) return Response.json({usage:{input_tokens:800,output_tokens:200},stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(
        {skills:60,experience:60,seniority:60,domain:60,strengths:[],gaps:[],confidence:'High',levels:[],minYears:null,visaAssessment:{status:'Unknown',refs:[]},countries:[]})}]});
      searches++;
      assert.ok(input.targetEmployers.includes('Microsoft'));
      const jobs=[other,other+'?utm_source=duplicate',official,'https://jobright.ai/jobs/info/65c1adb4339265c1adb43392',
        'https://other.example/jobs/1005'].map(url=>({url,title,company:'Microsoft',location:'Seattle, WA, United States',evidence:'Search result'}));
      return Response.json({usage:{input_tokens:800,output_tokens:300},stop_reason:'end_turn',content:[
        {type:'server_tool_use',name:'web_search'},{type:'text',text:JSON.stringify({jobs})}]});
    }
    if(url===closed||gone&&url===official) return new Response('Gone',{status:410});
    if(urls.includes(url)) return new Response('<script type="application/ld+json">'+JSON.stringify({
      '@type':'JobPosting',url,title:url===conflict?'Another role':title,description:'Run local supply chain operations.',
      hiringOrganization:{name:'Microsoft Corporation'},jobLocation:{address:{addressCountry:url===foreign?'GB':'US',addressRegion:'WA'}},
      datePosted:date+'T23:02:09'})+'</script>');
    throw new Error('Unexpected network access '+url);
  };
  try {
    await updateSettings({onboarded:true,mode:'Active',dailySearch:false,model:'claude-haiku-5-5',budget:10,dailyBudget:2,
      preferences:{titles:[],seniority:['Senior'],freshnessHours:168}});
    await tick();
    assert.equal(await db.runtime.get(healthId),undefined);
    assert.equal(hits.filter(url=>url.startsWith(origin)).length,0);
    permission=true;
    await tick();
    const first=await db.jobs.where('urls').equals(official).first();
    assert.ok(first,(await db.runtime.get(healthId))?.error);
    assert.equal(await db.jobs.filter(job=>job.official).count(),2);
    assert.equal(first.url,official);
    assert.equal(first.official,true);
    assert.equal(first.postedAt,null);
    assert.equal(first.dateEvidence.date,date);
    assert.equal(first.dateEvidence.precision,'day');
    assert.equal(first.listedAt,null);
    assert.equal(freshness(first,72),'older');
    assert.equal(freshness(first,168),'detected');
    assert.equal(hits.filter(url=>url===official).length,1);
    assert.equal((await db.jobs.where('urls').equals(conflict).first()).title,'Another role');
    assert.equal((await db.runtime.get(healthId)).result.verified,2);
    await updateSettings(current=>({...current,preferences:{...current.preferences,titles:[title],seniority:[]}}));
    await db.runtime.bulkPut([
      {id:'search:focus',kind:'search',turn:-1,expiresAt:8.64e15},
      {id:'aliases:'+normalized(title),kind:'aliases',title:normalized(title),aliases:[],expiresAt:8.64e15}
    ]);
    const extra=await searchNow({generation:0});
    assert.equal(extra.verified,1);
    assert.equal(searches,1);
    assert.equal(hits.filter(url=>url===other).length,1);
    assert.equal(await db.jobs.filter(job=>job.official).count(),3);
    assert.equal(await db.jobs.where('urls').equals(official).count(),1);
    assert.equal((await db.jobs.get(first.id)).dateEvidence.date,date);
    gone=true;
    await db.runtime.delete('run:verify');
    await db.jobs.update(first.id,{checkedAt:null});
    await verifyPostings(await settings(),0);
    assert.equal((await db.jobs.get(first.id)).active,false);
    await db.runtime.update(healthId,{nextAt:0});
    await tick();
    assert.equal((await db.jobs.get(first.id)).active,false);
    assert.equal(hits.filter(url=>url.startsWith('https://jobright')||url.includes('other.example')).length,0);
    permission=false;
    await tick();
    assert.equal(await db.runtime.get(healthId),undefined);
    await db.runtime.update('search:focus',{turn:-1});
    const postingRequests=hits.filter(url=>url.startsWith(origin)).length;
    assert.deepEqual(await searchNow({generation:0}),{verified:0,pending:0,boards:0});
    assert.equal(searches,2);
    assert.equal(hits.filter(url=>url.startsWith(origin)).length,postingRequests);
  } finally {globalThis.fetch=oldFetch;globalThis.chrome=oldChrome;}
});

test('one job-list scan covers priority employers with independent permissions and failures',async()=>{
  const {CATALOG,isLeadList}=await import('../src/catalog.js');
  const {leadHealthId,PRIORITY_LEAD_SCAN,SUPPLEMENTAL_EMPLOYERS}=await import('../src/priority-employers.js');
  const {officialPosting}=await import('../src/official-postings.js');
  const {CAREER_INDEXES}=await import('../src/career-indexes.js');
  const {tick}=await import('../src/service.js');
  const urls={
    Microsoft:'https://apply.careers.microsoft.com/careers/job/12345',
    Oracle:'https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_45001/job/90102',
    Apple:'https://jobs.apple.com/en-us/details/300123',
    Meta:'https://www.metacareers.com/jobs/345678',
    Google:'https://www.google.com/about/careers/applications/jobs/results/123456789-software-engineer',
    Uber:'https://jobs.uber.com/en-US/jobs/45567'
  };
  const allowed=new Set(['raw.githubusercontent.com','apply.careers.microsoft.com','eeho.fa.us2.oraclecloud.com','www.metacareers.com','jobs.uber.com']);
  const listed=Math.floor(Date.now()/1000)-3600, title='Software Engineer';
  const hits=[];
  const oldFetch=globalThis.fetch,oldChrome=globalThis.chrome;
  const lists=CATALOG.filter(row=>isLeadList(row.id));
  globalThis.chrome={
    permissions:{contains:async ({origins})=>origins.every(url=>allowed.has(new URL(url).hostname))},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    hits.push(url);
    const list=lists.find(source=>source.endpoint===url);
    if(list?.name.startsWith('Simplify')) return Response.json(Object.entries(urls).map(([company,link])=>({
      url:link,title,company_name:company,locations:['Seattle, WA'],date_posted:company==='Google'?listed-14*86_400:listed
    })));
    if(list?.name.startsWith('SpeedyApply')) return new Response('| Company | Position | Location | Posting | Age |\n' +
      '| Microsoft | Software Engineer | Seattle, WA | [Apply]('+urls.Microsoft+'?utm_source=speedy) | 1d |\n'+
      '| Microsoft | Software Engineer | Seattle, WA | [Apply]('+urls.Microsoft+'6) | 2d |');
    if(list?.name.startsWith('Jobright')) return new Response('| Company | Job Title | Location | Work Model | Date Posted |\n'+
      '| IBM | [Software Engineer](https://jobright.ai/jobs/info/65c1adb4339265c1adb43392) | Austin, TX | Hybrid | '+
      new Date().toLocaleDateString('en-US',{month:'short',day:'2-digit',timeZone:'UTC'})+' |');
    if(url.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /');
    const employer=url===urls.Microsoft+'6'?'Microsoft':Object.keys(urls).find(name=>officialPosting(urls[name])?.url===url);
    if(employer==='Uber') return new Response('',{status:429,headers:{'Retry-After':'3600'}});
    if(['Microsoft','Oracle','Google'].includes(employer)) return new Response('<script type="application/ld+json">'+JSON.stringify({
      '@type':'JobPosting',url,title,hiringOrganization:{name:employer},jobLocation:{address:{addressCountry:'US',addressRegion:'WA'}},
      description:'Build local software.',datePosted:employer==='Google'?undefined:new Date(Date.now()-3_600_000).toISOString()
    })+'</script>');
    throw new Error('Unexpected network access '+url);
  };
  try {
    await updateSettings({onboarded:true,mode:'Active',dailySearch:false,preferences:{titles:[]}});
    await tick();
    const jobs=await db.jobs.toArray();
    const verified=jobs.filter(job=>job.official);
    assert.deepEqual(verified.map(job=>job.company).sort(),['Microsoft','Microsoft','Oracle']);
    assert.deepEqual(jobs.filter(job=>!job.official).map(job=>job.company).sort(),['Apple','Meta','Uber']);
    assert.match(jobs.find(job=>job.url===urls.Microsoft+'6').attribution,/SpeedyApply/);
    assert.equal(verified.every(job=>job.supplemental),true);
    assert.equal(hits.filter(url=>url===urls.Microsoft).length,1);
    assert.equal(hits.includes(officialPosting(urls.Uber).url),true);
    assert.equal(hits.some(url=>/metacareers|www\.google\.com|jobs\.apple\.com|jobright\.ai/.test(url)),false);
    assert.equal((await db.runtime.get(leadHealthId('Uber')))?.error.includes('429'),true);
    const scan=await db.runtime.get(PRIORITY_LEAD_SCAN);
    assert.equal(Object.keys(scan.counts).length,SUPPLEMENTAL_EMPLOYERS.length);
    assert.equal(scan.counts.Meta,1);
    assert.equal(scan.counts.Microsoft,2);
    assert.equal(scan.hints[0]?.company,'IBM');
    await tick();
    assert.equal(hits.filter(url=>lists.some(source=>source.endpoint===url)).length,lists.length);
    allowed.add('www.google.com');
    await tick();
    const google=await db.jobs.where('urls').equals(urls.Google).first();
    assert.equal(google?.official,true);
    assert.equal(google?.supplemental,true);
    assert.equal(google?.postedAt,null);
    assert.equal(google?.listedAt,null);
    const index=CAREER_INDEXES.find(source=>source.name==='Google');
    assert.equal(await db.sources.get(index.id),undefined);
    assert.equal(hits.includes(index.endpoint),false);
    assert.equal((await db.runtime.get(leadHealthId('Google'))).result.verified,1);
  } finally {globalThis.fetch=oldFetch;globalThis.chrome=oldChrome;}
});

test('the second audit boards are bundled once each on public board APIs',async()=>{
  const {DISCOVERY_EMPLOYERS,JIBE_BOARD_ORIGINS}=await import('../src/default-job-boards.js');
  const names=['Figma','Jane Street','Optiver','DRW','Hudson River Trading','IMC Trading','Nasdaq','Lucid Motors','Instacart','Lyft',
    'Okta','Rubrik','Samsara','Zscaler','Samsung','AbbVie','Bosch','AUMOVIO'];
  const rows=names.map(name=>DISCOVERY_EMPLOYERS.find(row=>row.name===name));
  assert.ok(rows.every(row=>row&&['greenhouse','smartrecruiters'].includes(row.provider)));
  const jibe=DISCOVERY_EMPLOYERS.filter(row=>row.provider==='jibe');
  assert.deepEqual(jibe.map(row=>row.name).sort(),['AMD','Booking Holdings','Costco','DocuSign','Rivian','SIG','Schneider Electric']);
  assert.deepEqual(JIBE_BOARD_ORIGINS,[...new Set(jibe.map(row=>row.origin+'/*'))]);
  assert.equal(new Set(DISCOVERY_EMPLOYERS.map(row=>row.id)).size,DISCOVERY_EMPLOYERS.length);
});

test('the third audit boards are bundled once each on their public boards',async()=>{
  const {DISCOVERY_EMPLOYERS}=await import('../src/default-job-boards.js');
  const expected={greenhouse:11,ashby:35,smartrecruiters:2,oracle:2,workday:39,jibe:1};
  const start=DISCOVERY_EMPLOYERS.findIndex(row=>row.name==='Thinking Machines Lab');
  const rows=DISCOVERY_EMPLOYERS.slice(start,DISCOVERY_EMPLOYERS.findIndex(row=>row.name==='DocuSign')+1);
  assert.equal(rows.length,90);
  const counts={};for(const row of rows) counts[row.provider]=(counts[row.provider]??0)+1;
  assert.deepEqual(counts,expected);
  assert.equal(DISCOVERY_EMPLOYERS.find(row=>row.name==='Texas Instruments').id,'oracle:edbz:cx');
  assert.equal(new Set(DISCOVERY_EMPLOYERS.map(row=>row.name)).size,DISCOVERY_EMPLOYERS.length);
});

test('the bundled Workday boards use hourly or two-hour intervals',async()=>{
  const {DISCOVERY_EMPLOYERS}=await import('../src/default-job-boards.js');
  const expected=[
    ['Morgan Stanley','ms.wd5','ms','External'],
    ['Citigroup','citi.wd5','citi','2'],
    ['Fidelity Investments','fmr.wd1','fmr','fidelitycareers'],
    ['BlackRock','blackrock.wd1','blackrock','BlackRock_Professional'],
    ['State Street','statestreet.wd1','statestreet','Global'],
    ['Deutsche Bank','db.wd3','db','DBWebsite'],
    ['CVS Health','cvshealth.wd1','cvshealth','cvs_health_careers',120],
    ['Abbott','abbott.wd5','abbott','abbottcareers',120],
    ['Target','target.wd5','target','targetcareers',120],
    ['Cigna','cigna.wd5','cigna','cignacareers'],
    ['Humana','humana.wd5','humana','humana_external_career_site'],
    ['Toyota','toyota.wd503','toyota','tmna'],
    ['Merck','msd.wd5','msd','searchjobs'],
    ['S&P Global','spgi.wd5','spgi','SPGI_Careers'],
    ['eBay','ebay.wd5','ebay','apply'],
    ['Pfizer','pfizer.wd1','pfizer','PfizerCareers'],
    ['Etsy','etsy.wd5','etsy','Etsy_Careers'],
    ['GE HealthCare','gehc.wd5','gehc','GEHC_ExternalSite'],
    ['CME Group','cmegroup.wd1','cmegroup','cme_careers'],
    ['Expedia','expedia.wd108','expedia','search'],
    ['FactSet','factset.wd108','factset','FactSetCareers'],
    ['Palo Alto Networks','paloaltonetworks.wd5','paloaltonetworks','panwexternalcareers',120],
    ['CrowdStrike','crowdstrike.wd5','crowdstrike','crowdstrikecareers'],
    ['Caterpillar','cat.wd5','cat','CaterpillarCareers'],
    ['Rockwell Automation','rockwellautomation.wd1','rockwellautomation','External_Rockwell_Automation'],
    ['Home Depot','homedepot.wd5','homedepot','CareerDepot',120],
    ['Yahoo','ouryahoo.wd5','ouryahoo','careers'],
    ['Analog Devices','analogdevices.wd1','analogdevices','External'],
    ['GlobalFoundries','globalfoundries.wd1','globalfoundries','External'],
    ['Fiserv','fiserv.wd5','fiserv','ext'],
    ['Vanguard','vanguard.wd5','vanguard','vanguard_external'],
    ['U.S. Bank','usbank.wd1','usbank','US_Bank_Careers',120],
    ['T-Mobile','tmobile.wd1','tmobile','External',120],
    ['AT&T','att.wd1','att','ATTGeneral',120],
    ['Nike','nike.wd1','nike','nke'],
    ['Medtronic','medtronic.wd1','medtronic','MedtronicCareers'],
    ['Amgen','amgen.wd1','amgen','careers',120],
    ['Gilead Sciences','gilead.wd1','gilead','gileadcareers'],
    ['Bristol Myers Squibb','bristolmyerssquibb.wd5','bristolmyerssquibb','bms']
  ];
  const end=DISCOVERY_EMPLOYERS.findIndex(row=>row.name==='DocuSign');
  const rows=DISCOVERY_EMPLOYERS.slice(end-expected.length,end);
  assert.deepEqual(rows.map(({name,provider,endpoint,site,interval})=>({name,provider,endpoint,site,interval})),
    expected.map(([name,host,tenant,site,interval=60])=>({name,provider:'workday',site,interval,
      endpoint:`https://${host}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`})));
  assert.equal(DISCOVERY_EMPLOYERS.some(row=>row.name==='Bank of America'),false);
  const newBoards=rows.slice(6), twoHour=new Set(['CVS Health','Abbott','Target','Palo Alto Networks','Home Depot','U.S. Bank','T-Mobile','AT&T','Amgen']);
  const {LIST_LEAD_EMPLOYERS}=await import('../src/official-postings.js');
  const {PRIORITY_BOARDS}=await import('../src/priority-employers.js');
  const {CATALOG}=await import('../src/catalog.js');
  for(const row of newBoards) {
    assert.equal(detectSource(row.url).name,row.name);
    assert.equal([...PRIORITY_BOARDS,...CATALOG].some(board=>board.id===row.id||normalized(board.name)===normalized(row.name)),false,row.name);
    assert.equal(LIST_LEAD_EMPLOYERS.includes(row.name),false,row.name);
  }
  for(const row of DISCOVERY_EMPLOYERS.filter(row=>row.provider==='workday'))
    assert.equal(row.interval,twoHour.has(row.name)?120:60,row.name);
  assert.equal(DISCOVERY_EMPLOYERS.find(row=>row.name==='MongoDB').interval,10);
});

test('the version 12 upgrade seeds every granted discovery board and merges existing AMD postings',async()=>{
  const {DISCOVERY_EMPLOYERS,PUBLIC_CAREER_INDEXES}=await import('../src/default-job-boards.js');
  const {BOARD_PROVIDERS}=await import('../src/discovery.js');
  const {officialEmployerFeed}=await import('../src/sources.js');
  const {tick}=await import('../src/service.js');
  const amd=DISCOVERY_EMPLOYERS.find(row=>row.name==='AMD');
  const prior={...officialRow(90109),id:'legacy-amd',title:'Software Engineer',firstSeenAt:nowISO()};
  const unrelated={...detectSource('https://example.com/jobs'),addedBy:'Bundled discovery',nextAt:Date.now()+600_000};
  await db.jobs.add({...prior,urls:[prior.url],active:true,official:true,checkedAt:nowISO()});
  await db.sources.add(unrelated);
  await db.runtime.put({id:'default-discovery-boards',kind:'directory',version:11});
  const beforeFetch=globalThis.fetch, beforeChrome=globalThis.chrome;
  globalThis.chrome={
    permissions:{contains:async()=>true},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    if(url.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    if(url===amd.origin+'/robots.txt') return new Response('User-agent: *\nAllow: /\nCrawl-delay: 5');
    if(url.startsWith(amd.endpoint+'?')) return Response.json({totalCount:1,jobs:[{data:{
      req_id:90109,title:prior.title,city:'Austin',country:'United States',posted_date:nowISO(),description:'Build software.'
    }}]});
    return new Response('',{status:404});
  };
  try {
    await tick();
    assert.equal((await db.runtime.get('default-discovery-boards')).version,12);
    assert.deepEqual(await db.sources.get(unrelated.id),unrelated);
    assert.equal((await db.sources.get(amd.id)).priority,true);
    const seeded=new Set(await db.sources.toCollection().primaryKeys());
    const boards=DISCOVERY_EMPLOYERS.filter(row=>BOARD_PROVIDERS.has(row.provider)||officialEmployerFeed(row));
    for(const row of [...boards,...PUBLIC_CAREER_INDEXES]) assert.ok(seeded.has(row.id),row.name);
    assert.equal(await db.jobs.count(),1);
    const saved=await db.jobs.get(prior.id);
    assert.equal(saved.members[amd.id].key,amd.id+':90109');
    assert.ok(saved.keys.includes(prior.key));
  } finally {globalThis.fetch=beforeFetch;globalThis.chrome=beforeChrome;}
});

test('jobs leave after a month by posting date, outside the U.S. at once, and an old posting is never stored',async()=>{
  const {retainRecords}=await import('../src/discovery.js');
  const day=86_400_000, ago=ms=>new Date(Date.now()-ms).toISOString();
  await updateSettings(current=>({...current,preferences:{...current.preferences,titles:['Data Analyst']}}));
  await db.sources.add({...source,enabled:true});
  await saveSnapshot(source,{items:[{...row(1),postedAt:ago(2*day)},{...row(2),postedAt:ago(45*day)},row(3)]},0,ago(60_000));
  assert.deepEqual((await db.jobs.toArray()).map(job=>job.externalId).sort(),['1','3'],'a posting already older than a month is not stored');
  const undated=(await db.jobs.toArray()).find(job=>job.externalId==='3');
  await db.jobs.update(undated.id,{firstSeenAt:ago(40*day)});
  await db.jobs.bulkAdd([
    {id:'old-active',title:'Data Analyst',keys:['x'],urls:[],sourceIds:[source.id],active:true,postedAt:ago(31*day),firstSeenAt:ago(31*day)},
    {id:'abroad',title:'Data Analyst',location:'London, United Kingdom',countries:['United Kingdom'],keys:['y'],urls:[],sourceIds:[source.id],active:true,postedAt:ago(day),firstSeenAt:ago(day)},
    {id:'old-applied',title:'Data Analyst',keys:['z'],urls:[],sourceIds:[],active:true,postedAt:ago(90*day),firstSeenAt:ago(90*day)}
  ]);
  await db.applications.add({id:'app-old',jobId:'old-applied',status:'Applied'});
  await retainRecords(await settings(),null);
  const left=(await db.jobs.toArray()).map(job=>job.externalId??job.id).sort();
  assert.deepEqual(left,['1','3','old-applied'],'an undated job a tracked board still lists in full stays until it closes');
});

test('a receipt that explains what an inactive status would mean is a confirmation, not a rejection',()=>{
  const text=`Hi Sam,

Thank you for taking the time to submit your application for Software Engineer - Red Team (Job number: 900000136). We’re glad you’re interested in a career at Microsoft, and we’re here to help you find your next role.

You may not receive feedback from us on your application directly, but please know that it’s being evaluated, and you’ll hear from us as soon as the review process is complete. If you’re selected for an interview, you’ll be notified by the recruiting team.

Updates regarding your application status can be viewed through your Action Center. If you see the job moved to an inactive state, that means the position is either no longer open, you withdrew from consideration, or you were not selected for the role.`;
  const mail={id:'ms',threadId:'ms',at:'2026-12-03T06:00:00Z',subject:'Thank you for applying to Microsoft',from:'Microsoft Careers <careers@microsoft.com>',text};
  assert.equal(classifyMail(mail).category,'confirmation');
  // Real rejections still read as rejections, including ones with an "if" after the decision.
  for(const body of ['Unfortunately, you were not selected for the role. If you have questions, please contact us.',
    'We have decided not to move forward with your application, and we will keep your resume on file in case a new role opens.'])
    assert.equal(classifyMail({...mail,subject:'Your application',text:body}).category,'rejection',body);
});
