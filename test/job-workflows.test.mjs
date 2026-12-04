import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db, settings, updateSettings } from '../src/db.js';
import { retainRecords } from '../src/discovery.js';
import { recentJobDay, recentJobTime } from '../src/discover-visibility.js';
import { freshness, hash } from '../src/domain.js';
import { newClaude, pickResume } from '../src/intelligence.js';
import { matchesMailSearch, relinkMail } from '../src/mail.js';
import { applicationCSV, csvPreview, makeBackup, previewBackup, restoreBackup } from '../src/portability.js';
import { workdayAgeLabel } from '../src/sources.js';
import { changeStage, saveApplication, stageChangeMessage } from '../src/tracker.js';

beforeEach(async()=>{await db.open();await Promise.all(db.tables.map(table=>table.clear()));});

test('pre-1.5.5 Workday relative labels without a read day render no calendar claim',()=>{
  const job={official:true,provider:'workday',postingLabel:'Posted Today',postedAfter:'2026-12-03T03:37:00Z',ageFloor:null};
  assert.equal(workdayAgeLabel(job,Date.parse('2026-12-04T03:37:00Z')),null);
});

test('Recent groups and sorts Workday dates by the same local day as the row',()=>{
  const prior=process.env.TZ;
  process.env.TZ='America/Chicago';
  try {
    const at=Date.parse('2026-12-03T18:00:00Z');
    const midnight='2026-12-03T06:00:00Z';
    const job={active:true,official:true,provider:'workday',postedAt:'2026-12-03T00:00:00Z',postingLabel:'Posted Today',
      postedAfter:midnight,postingLabelDay:midnight,dateEvidence:{date:'2026-12-03T00:00:00Z',kind:'Workday.startDate'}};
    const yesterday={postedAt:'2026-12-03T02:00:00Z'};
    assert.equal(workdayAgeLabel(job,at),'Today');
    assert.equal(freshness(job,24,at,at),'detected');
    assert.equal(recentJobDay(job,at),'Today');
    assert.equal(recentJobDay(yesterday,at),'Yesterday');
    assert.ok(recentJobTime(job,at)>recentJobTime(yesterday,at));
    const dateOnly={postedAt:job.postedAt,dateEvidence:{precision:'day',date:job.postedAt}};
    assert.equal(recentJobDay(dateOnly,at),'Today');
    assert.equal(recentJobTime(dateOnly,at),Date.parse(midnight));
    assert.equal(recentJobDay({postedAt:'2026-12-03'},at),'Today');
  } finally {
    if(prior===undefined) delete process.env.TZ;
    else process.env.TZ=prior;
  }
});

test('Tracker treats a new application with a submission date as Applied and keeps the date',async()=>{
  const submissionDate='2026-11-20T16:00:00.000Z';
  const data={company:'Acme',title:'Platform Engineer'};
  const {application}=await saveApplication(data,{tracking:{stage:'Preparing',submissionDate}});
  assert.equal(application.status,'Applied');
  assert.equal(application.appliedAt,submissionDate);
  const later=await saveApplication({company:'Acme',title:'Data Engineer'},{tracking:{stage:'Interview',submissionDate}});
  assert.equal(later.application.status,'Interview');
  assert.equal(later.application.appliedAt,submissionDate);
  const edited=await saveApplication(data,{existingId:application.id,tracking:{stage:'Preparing',submissionDate:null}});
  assert.equal(edited.application.appliedAt,null);
  assert.equal(edited.application.status,'Preparing');
});

test('Tracker reports the replayed stage when a backdated correction only changes history',async()=>{
  const {application}=await saveApplication({company:'Acme',title:'Platform Engineer'});
  const later=await changeStage(application.id,'Interview','2026-12-02T18:00:00Z');
  assert.equal(later.status,'Interview');
  assert.equal(stageChangeMessage('Interview',later.status),'Stage updated.');
  const earlier=await changeStage(application.id,'Rejected','2026-12-01T18:00:00Z','Reviewed email');
  assert.equal(earlier.event.stage,'Rejected');
  assert.equal(earlier.status,'Interview');
  assert.equal(stageChangeMessage('Rejected',earlier.status),'Saved to history. Current stage stays Interview.');
  assert.equal((await db.applications.get(application.id)).status,'Interview');
});

const resume=(id,label,title,bullets)=>({id,type:'resume',label,text:`Taylor Example
Professional Experience
${title} | Example Systems | 2020–Present
${bullets}
Education
BS Computer Science, Example University`});
const fde=resume('fde','FDE','Forward Deployed Engineer',
  'Built customer-facing integrations with TypeScript and React. Led customer onboarding, deployed Kubernetes solutions on AWS, and integrated partner APIs. Coordinated stakeholders through rollout and production handoff.');
const ai=resume('ai','AI Engineer','Machine Learning Engineer',
  'Trained and evaluated ranking models in Python using PyTorch and Spark. Fine-tuned LLMs with Hugging Face and built model training and model serving pipelines on AWS, monitoring drift in live experiments.');
const backend=resume('backend','Backend Engineer','Senior Software Engineer, Back End',
  'Designed Go and Java microservices with gRPC and Kafka. Scaled distributed systems backed by Postgres and Redis and reduced API latency. Operated services on AWS and led incident reviews.');

test('resume selection favors relevant skills and experience over a generic or misleading label',()=>{
  const forward={title:'Senior Forward Deployed Engineer II',jd:'Build customer-facing integrations in TypeScript and React. Own deployment, solutions, and customer onboarding on AWS.'};
  const ml={title:'Staff MLE, Artificial Intelligence',jd:'Build PyTorch model training and serving pipelines in Python. Fine-tune LLMs with Hugging Face and work in Spark.'};
  const api={title:'Principal Back-End Software Engineer',jd:'Develop distributed systems with Go, gRPC, Kafka, PostgreSQL and Redis on AWS.'};
  for(const label of ['FDE','Resume 3']) {
    const rows=[{...ai,tags:['Forward Deployed Engineer']},{...fde,label},backend];
    for(const order of [rows,[rows[2],rows[0],rows[1]],[...rows].reverse()]) {
      assert.equal(pickResume(forward,order,ai.id).id,fde.id);
      assert.equal(pickResume(ml,order,fde.id).id,ai.id);
      assert.equal(pickResume(api,order,ai.id).id,backend.id);
    }
  }
  assert.equal(pickResume({...forward,title:'FDE'},[ai,fde],ai.id).id,fde.id);
});
test('resume selection weighs skills 50%, experience 30% and labels 20%',()=>{
  const filler='Wrote quarterly reports, organized team planning meetings, and mentored new hires across three offices during the year.';
  const job={title:'FDE',jd:'Python, Kubernetes and Terraform. Own customer onboarding.'};
  const labelOnly={...resume('label','FDE','Data Analyst',filler)};
  const experienceOnly={...resume('experience','Resume 1','FDE',filler)};
  const skillsOnly={...resume('skills','Resume 2','Data Analyst',filler+' Used Python, Kubernetes and Terraform for customer onboarding.')};
  const rows=[labelOnly,experienceOnly,skillsOnly];
  for(const order of [rows,[...rows].reverse(),[rows[1],rows[2],rows[0]]]) {
    assert.equal(pickResume(job,order,'label').id,'skills');
    assert.equal(pickResume(job,order.filter(row=>row.id!=='skills'),'label').id,'experience');
  }
  // A forward deployed role with ML words in its description still goes to the FDE resume, not the AI Engineer one.
  const forward={title:'Forward Deployed Engineer, AI',jd:'Work with customers to deploy LLM solutions in Python on AWS. Lead onboarding, integrations and stakeholder rollouts with TypeScript and React.'};
  for(const order of [[ai,fde,backend],[backend,fde,ai]]) assert.equal(pickResume(forward,order,ai.id).id,fde.id);
});
test('skill-only resume matches ignore shared skills and settle ties by default then id',()=>{
  const job={title:'Software Engineer',jd:'Write Go, gRPC and Kafka microservices on AWS.'};
  const generic=[{...fde,id:'z',label:'SWE'},{...backend,id:'a',label:'Resume 3'}];
  assert.equal(pickResume(job,generic,'z').id,'a');
  const tied=[{...ai,id:'z'},{...ai,id:'a'}];
  for(const order of [tied,[...tied].reverse()]) {
    assert.equal(pickResume(job,order,'z').id,'z');
    assert.equal(pickResume(job,order).id,'a');
  }
});

test('v8 Saved applications and their history become Preparing and remain retained',async()=>{
  const {application:app}=await saveApplication({company:'Acme',title:'Backend Engineer',url:'https://jobs.acme.example/123'});
  const {application:interview}=await saveApplication({company:'Acme',title:'Data Engineer',url:'https://jobs.acme.example/124'},{stage:'Interview'});
  const schema=Object.fromEntries(db.tables.map(({name,schema})=>[name,[schema.primKey.src,...schema.indexes.map(index=>index.src)].join(',')]));
  const rows=await Promise.all([db.jobs.toArray(),db.applications.toArray(),db.events.toArray()]);
  db.close();
  await Dexie.delete(db.name);
  const legacy=new Dexie(db.name);
  legacy.version(8).stores(schema);
  await legacy.jobs.bulkAdd(rows[0]);
  await legacy.applications.bulkAdd(rows[1].map(row=>row.id===app.id?{...row,status:'Saved'}:row));
  await legacy.events.bulkAdd(rows[2].map(row=>row.applicationId===app.id?{...row,stage:'Saved'}:row));
  legacy.close();
  for(let reopen=0;reopen<2;reopen++) {
    await db.open();
    await retainRecords(await settings(),null);
    assert.deepEqual(await db.applications.get(app.id),app);
    assert.deepEqual(await db.applications.get(interview.id),interview);
    assert.ok(await db.jobs.get(app.jobId));
    assert.deepEqual(await db.events.where('applicationId').equals(app.id).toArray(),rows[2].filter(row=>row.applicationId===app.id));
    db.close();
  }
});

test('v9 match scores are reweighted from their subscores without losing the rest of the match',async()=>{
  const {application:app}=await saveApplication({company:'Acme',title:'Backend Engineer',url:'https://jobs.acme.example/125'});
  const match={skills:100,experience:50,seniority:50,domain:0,score:65,strengths:['Go'],gaps:[],resumeId:'r1'};
  await db.jobs.update(app.jobId,{match,title:'Backend Engineer (edited)'});
  await db.runtime.put({id:'score:x',kind:'score',match:{...match},expiresAt:Date.now()+60_000});
  const schema=Object.fromEntries(db.tables.map(({name,schema})=>[name,[schema.primKey.src,...schema.indexes.map(index=>index.src)].join(',')]));
  const rows=await Promise.all([db.jobs.toArray(),db.applications.toArray(),db.runtime.toArray()]);
  db.close();
  await Dexie.delete(db.name);
  const legacy=new Dexie(db.name);
  legacy.version(9).stores(schema);
  await legacy.jobs.bulkAdd(rows[0]);await legacy.applications.bulkAdd(rows[1]);await legacy.runtime.bulkAdd(rows[2]);
  legacy.close();
  await db.open();
  const job=await db.jobs.get(app.jobId);
  assert.deepEqual(job,{...rows[0].find(row=>row.id===app.jobId),match:{...match,score:73}});
  assert.equal((await db.runtime.get('score:x')).match.score,73);
  assert.deepEqual(await db.applications.get(app.id),app);
});

test('legacy Saved statuses import from CSV and ZIP backups',async()=>{
  const {application}=await saveApplication({company:'Acme',title:'Data Engineer',url:'https://jobs.acme.example/123'});
  const csv=csvPreview(applicationCSV([{...application,status:'Saved'}]));
  assert.equal(csv.entries[0].stage,'Preparing');
  const files=unzipSync(new Uint8Array(await (await makeBackup()).arrayBuffer()));
  const records=JSON.parse(strFromU8(files['records.json']));
  records.applications[0].status='Saved';
  records.events[0].stage='Saved';
  files['records.json']=strToU8(JSON.stringify(records));
  const manifest=JSON.parse(strFromU8(files['manifest.json']));
  manifest.checksums['records.json']=await hash(files['records.json']);
  files['manifest.json']=strToU8(JSON.stringify(manifest));
  const backup=await previewBackup(new Blob([zipSync(files)]));
  await restoreBackup(backup,'replace');
  assert.equal((await db.applications.get(application.id)).status,'Preparing');
  assert.equal((await db.events.toArray())[0].stage,'Preparing');
});

test('ZIP backups preserve optional posting dates and restore jobs from older backups',async()=>{
  const url='https://jobs.acme.example/456';
  const {application}=await saveApplication({company:'Acme',title:'Backend Engineer',url});
  const {application:legacy}=await saveApplication({company:'Acme',title:'Data Engineer',url:'https://jobs.acme.example/789'});
  const dates={
    postingLabelDay:'2026-12-03T06:00:00Z',postedAfter:'2026-12-02T06:00:00Z',
    dateEvidence:{date:'2026-12-02',kind:'Workday.startDate',url,precision:'day',earliest:'2026-12-01T10:00:00Z'}
  };
  await db.jobs.update(application.jobId,dates);
  const backup=await previewBackup(await makeBackup());
  await restoreBackup(backup,'replace');
  const restored=await db.jobs.get(application.jobId);
  for(const [field,value] of Object.entries(dates)) assert.deepEqual(restored[field],value);
  const old=await db.jobs.get(legacy.jobId);
  for(const field of Object.keys(dates)) assert.equal(old[field],undefined);
});

const email=(id,extra={})=>({id:'manual:'+id,messageId:id,threadId:id,at:new Date(Date.now()+1000).toISOString(),kind:'email',
  category:'update',subject:'Status update',excerpt:'We will be in touch soon.',sender:'shared-mail.example',review:true,...extra});
const response=text=>Response.json({stop_reason:'end_turn',usage:{input_tokens:200,output_tokens:50},content:[{type:'text',text}]});

test('one Claude batch links high confidence, saves low confidence, and ignores unknown IDs',async()=>{
  const {application:app}=await saveApplication({company:'Acme',title:'Backend Engineer'});
  const {application:other}=await saveApplication({company:'Northwind',title:'Data Engineer'});
  await db.events.bulkAdd([email('high'),email('low'),email('bad-id'),email('none'),email('already',{applicationId:app.id}),
    email('tried',{mailMatchTried:true}),email('newsletter',{category:'unknown'}),email('promo',{mailMatchExcluded:true})]);
  let calls=0;
  const ai=newClaude({config:await settings(),key:'fixture-key',fetcher:async(_url,request)=>{
    calls++;
    const body=JSON.parse(request.body);
    const payload=JSON.parse(body.messages[0].content);
    assert.deepEqual(payload.emails.map(row=>row.emailId).sort(),['manual:bad-id','manual:high','manual:low','manual:none']);
    assert.ok(payload.emails.every(row=>row.from.length+row.subject.length+row.snippet.length<=600&&row.candidateIds.includes(app.id)));
    return response(JSON.stringify({matches:[
      {emailId:'manual:high',applicationId:app.id,confidence:'High'},
      {emailId:'manual:low',applicationId:other.id,confidence:'Low'},
      {emailId:'manual:bad-id',applicationId:'deleted-app',confidence:'High'},
      {emailId:'manual:none',applicationId:null,confidence:'High'},
      {emailId:'manual:newsletter',applicationId:app.id,confidence:'High'}
    ]}));
  }});
  assert.equal(await relinkMail(null,{ai}),1);
  assert.deepEqual(await Promise.all(['high','low','bad-id','none','newsletter'].map(async id=>{
    const {applicationId,suggest,mailMatchTried}=await db.events.get('manual:'+id);
    return [applicationId,suggest,mailMatchTried];
  })),[[app.id,undefined,true],[undefined,[other.id],true],[undefined,undefined,true],[undefined,undefined,true],[undefined,undefined,undefined]]);
  assert.equal(await relinkMail(null,{ai}),0);
  assert.equal(calls,1);
});

test('mail matching skips without a key, on budget exhaustion or abort, and retries invalid JSON up to the attempt cap',async()=>{
  await saveApplication({company:'Acme',title:'Backend Engineer'});
  await db.events.add(email('one'));
  assert.equal(await relinkMail(),0);
  assert.equal((await db.events.get('manual:one')).mailMatchTried,undefined);
  let calls=0;
  const fetcher=async()=>{calls++;return response('bad JSON');};
  const ai=newClaude({config:await settings(),key:'fixture-key',fetcher});
  await updateSettings({dailyBudget:0});
  assert.equal(await relinkMail(null,{ai}),0);
  assert.equal((await db.events.get('manual:one')).mailMatchTried,undefined);
  assert.equal(calls,0);
  await updateSettings({dailyBudget:1});
  await assert.rejects(relinkMail(null,{ai,signal:AbortSignal.abort()}),{name:'AbortError'});
  assert.equal(calls,0);
  for(let attempt=1;attempt<=3;attempt++) {
    assert.equal(await relinkMail(null,{ai}),0);
    const event=await db.events.get('manual:one');
    assert.equal(event.mailMatchTried,undefined);
    assert.equal(event.mailMatchKey,undefined);
    assert.equal(event.mailMatchAttempts,attempt);
  }
  assert.equal(await relinkMail(null,{ai}),0);
  assert.equal(calls,3);
});

test('mail matching retries the same candidates after a timeout and retains a successful key',async()=>{
  await saveApplication({company:'Acme',title:'Backend Engineer'});
  await db.events.add(email('timeout'));
  let calls=0;
  const ai={matchEmails:async(_batch,claim)=>{
    if(!await claim()) return [];
    if(++calls===1) throw new DOMException('Timed out','TimeoutError');
    return [];
  }};
  await relinkMail(null,{ai});
  const failed=await db.events.get('manual:timeout');
  assert.equal(failed.mailMatchAttempts,1);
  assert.equal(failed.mailMatchKey,undefined);
  assert.equal(failed.mailMatchTried,undefined);
  await relinkMail(null,{ai});
  const event=await db.events.get('manual:timeout');
  assert.match(event.mailMatchKey,/^[a-f0-9]{64}$/);
  assert.equal(event.mailMatchTried,true);
  assert.equal(event.mailMatchAttempts,2);
  await relinkMail(null,{ai});
  assert.equal(calls,2);
});

test('email search matches sender, subject and linked or suggested application company',()=>{
  const event=email('search',{subject:'Your Interview Invitation',sender:'recruiting.mail.example'});
  const app={company:'Northwind Labs',title:'Forward Deployed Engineer',requisition:'REQ-123'};
  for(const query of ['RECRUITING.MAIL','interview invitation','Northwind','deployed engineer','req-123',' '])
    assert.equal(matchesMailSearch(event,query,app),true,query);
  assert.equal(matchesMailSearch(event,'NORTHWIND',null,[app]),true);
  assert.equal(matchesMailSearch(event,'Other employer',app),false);
});
