import 'fake-indexeddb/auto';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { repairApplications153 } from '../src/application-repair.js';
import { linkSuggestedApplicationJob, suggestedApplicationJob } from '../src/application-details.js';
import { CATALOG } from '../src/catalog.js';
import { db } from '../src/db.js';
import { addMail, relinkMail } from '../src/mail.js';
import { appendEvent, changeStage, saveApplication, trackedJobs, undoEvent } from '../src/tracker.js';

beforeEach(async()=>{await db.open();await Promise.all(db.tables.map(table=>table.clear()));});

const created='2026-11-19T12:00:00.000Z';
const received='2026-11-24T15:30:00.000Z';
const role='Firmware Software Development Engineer - SI Hardware';
const trackingUrl='[https://link.tesla.com/ls/click?upn=tracking]';
const subject="Thank you – we've received your Tesla application";
const resume={id:'resume',name:'Resume.pdf'};
const captured=async(id,url,{title='',company='Tesla',requisition=''}={})=>{
  await db.jobs.add({id:'backing-'+id,company,title,url,urls:[url],keys:[],requisition,manual:true});
  await db.applications.add({id,jobId:'backing-'+id,company,title,url,requisition,source:'Company site',createdAt:created,updatedAt:created,
    status:'Preparing',submission:'unverified',materials:{resume}});
  await appendEvent({id:'needs:'+id,applicationId:id,kind:'needs-check',at:created,url});
  return db.applications.get(id);
};
const legacyMail=(id,extra={})=>({id:'gmail:'+id,messageId:id,threadId:id,kind:'email',category:'unknown',
  sender:'tesla.com',source:'ai',review:true,subject,at:received,excerpt:'Tesla '+trackingUrl,mailMatchTried:true,...extra});

test('repair revisits an unlinked Tesla receipt and binds the same posting in Discover',async()=>{
  await db.settings.add({id:'repair:applications:1.5.1'});
  await captured('tesla','https://tesla.com/careers/search/apply/900118');
  const url='https://www.tesla.com/careers/search/job/firmware-software-development-engineer-si-hardware-900118';
  const job={id:'list-lead',company:'Tesla',title:role,url,urls:[url],keys:[],active:true,official:false,attribution:'Simplify'};
  await db.jobs.add(job);
  await db.events.add(legacyMail('tesla'));
  assert.deepEqual((await Promise.all([repairApplications153(),repairApplications153()])).sort(),[0,1]);
  const app=await db.applications.get('tesla'), email=await db.events.get('gmail:tesla');
  assert.deepEqual([app.status,app.submission,app.appliedAt,app.title,app.jobId],['Applied','confirmed',received,role,job.id]);
  assert.deepEqual([app.source,app.materials.resume],['Company site',resume]);
  assert.deepEqual([email.applicationId,email.kind,email.category,email.review],[app.id,'email-confirmation','confirmation',false]);
  assert.equal(trackedJobs([job],[app]).get(job.id),app);
});

test('1.5.3 repairs an already linked Tesla receipt and a SimplifyJobs lead after 1.5.2',async()=>{
  await db.settings.bulkAdd(['1.5.1','1.5.2'].map(version=>({id:'repair:applications:'+version})));
  const saved=await captured('tesla','https://tesla.com/en_US/careers/search/job/apply/900118?source=external');
  const url='https://www.tesla.com/careers/search/job/firmware-software-development-engineer-si-hardware-900118';
  const source=CATALOG.find(row=>row.name.startsWith('SimplifyJobs New Grad'));
  const job={id:'simplify',company:'Tesla',title:role,location:'Austin, TX',url,applyUrl:url,active:true,official:false,sourceIds:[source.id]};
  await db.jobs.add(job);
  await db.applications.update(saved.id,{status:'Applied',appliedAt:received});
  await db.events.add(legacyMail('tesla',{applicationId:saved.id,kind:'email-confirmation',category:'confirmation',stage:'Applied',review:false}));
  assert.equal(await repairApplications153(),1);
  const app=await db.applications.get(saved.id);
  assert.deepEqual([app.status,app.submission,app.appliedAt,app.title,app.jobId],['Applied','confirmed',received,role,job.id]);
  assert.equal(trackedJobs([job],[app]).get(job.id),app);
  assert.equal(await repairApplications153(),0);
});

test('a legacy linked confirmation settles submission and undo restores the check',async()=>{
  const app=await captured('legacy','https://tesla.com/careers/search/job/apply/900118');
  const {application}=await appendEvent(legacyMail('legacy',{applicationId:app.id,category:'confirmation',review:false}));
  assert.deepEqual([application.status,application.submission,application.appliedAt],['Applied','confirmed',received]);
  await undoEvent('gmail:legacy');
  assert.equal((await db.applications.get(app.id)).submission,'needs_check');
  assert.equal(await repairApplications153(),0);
});

test('repair preserves a manual stage and cleared submission date after a receipt',async()=>{
  const app=await captured('manual','https://tesla.com/careers/search/job/900118');
  await appendEvent(legacyMail('manual',{applicationId:app.id,kind:'email-confirmation',category:'confirmation',stage:'Applied',review:false}));
  await saveApplication({...app,title:'My edited role'},{existingId:app.id,tracking:{stage:'Withdrawn',submissionDate:null}});
  await repairApplications153();
  const edited=await db.applications.get(app.id);
  assert.deepEqual([edited.title,edited.status,edited.submission,edited.appliedAt],['My edited role','Withdrawn','unverified',null]);
});

test('a live employer receipt recovers a role from the body before using the posting slug',async()=>{
  await captured('tesla','https://www.tesla.com/careers/search/job/firmware-engineer-900118',{title:'Tesla homepage'});
  const {application,event}=await addMail(`From: Careers <talent@tesla.com>
Subject: ${subject}
Date: ${received}

Tesla ${trackingUrl}
Position: ${role} (Job ID 900118)`);
  assert.deepEqual([application.title,application.status,application.appliedAt],[role,'Applied',received]);
  assert.equal(event.applicationId,application.id);
  assert.ok(!event.excerpt.includes('https://'));
});

test('the repair can recover a slug without mail, and preserves a manually edited junk-looking title',async()=>{
  const app=await captured('edited','https://www.tesla.com/careers/search/job/firmware-engineer-900117',{title:'Tesla homepage'});
  await saveApplication({...app,title:'My homepage migration role'},{existingId:app.id});
  await captured('slug','https://www.tesla.com/careers/search/job/systems-software-engineer-900118/apply');
  await repairApplications153();
  assert.equal((await db.applications.get(app.id)).title,'My homepage migration role');
  assert.equal((await db.applications.get('slug')).title,'Systems Software Engineer');
});

test('an employer-scoped requisition matches a stored job at another URL',async()=>{
  const app=await captured('one','https://northwind.example/careers/apply',{company:'Northwind',requisition:'REQ-4321'});
  const job={id:'listed',company:app.company,title:'Systems Engineer',requisition:'REQ-4321',
    url:'https://jobs.example.com/northwind/4321',active:true};
  await db.jobs.bulkAdd([job,{...job,id:'other-company',company:'Contoso'},{...job,id:'different-requisition',requisition:'REQ-4322',url:'https://jobs.example.com/northwind/4322'}]);
  assert.equal(await repairApplications153(),1);
  const repaired=await db.applications.get(app.id);
  assert.deepEqual([repaired.title,repaired.jobId],[job.title,job.id]);
});

test('a query-only official job ID can recover a title and link a lead',async()=>{
  const app=await captured('microsoft','https://apply.careers.microsoft.com/job?pid=123456',{company:'Microsoft'});
  const job={id:'listed',company:app.company,title:'Systems Engineer',active:true,
    url:'https://careers.microsoft.com/careers/job/123456'};
  await db.jobs.add(job);
  assert.equal(await repairApplications153(),1);
  const repaired=await db.applications.get(app.id);
  assert.deepEqual([repaired.title,repaired.jobId],[job.title,job.id]);
});

test('a single recent Discover role is suggested and links only on request',async()=>{
  const app=await captured('suggest','https://northwind.example/careers/apply',{company:'Northwind'});
  const job={id:'recent',company:'Northwind',title:'Systems Engineer',url:'https://northwind.example/jobs/4321',active:true,
    listedAt:'2026-11-17T12:00:00.000Z'};
  await db.jobs.bulkAdd([job,{...job,id:'future',listedAt:received},{...job,id:'old',listedAt:'2026-11-15T12:00:00.000Z'},
    {...job,id:'hidden',hidden:true},{...job,id:'other-company',company:'Contoso'}]);
  assert.equal(await repairApplications153(),0);
  assert.equal((await suggestedApplicationJob(app)).id,job.id);
  assert.equal((await db.applications.get(app.id)).title,'');
  await db.jobs.add({...job,id:'second',url:'https://northwind.example/jobs/4322',listedAt:undefined,firstSeenAt:job.listedAt});
  assert.equal(await suggestedApplicationJob(app),null);
  assert.equal(await linkSuggestedApplicationJob(app.id,job.id),false);
  await db.jobs.delete('second');
  assert.equal(await linkSuggestedApplicationJob(app.id,job.id),true);
  const linked=await db.applications.get(app.id);
  assert.deepEqual([linked.title,linked.jobId,linked.submission,linked.url],[job.title,job.id,'needs_check',app.url]);
  assert.equal(trackedJobs([job],[linked]).get(job.id),linked);
});

test('the employer-only fallback requires creation before the email and within 30 days',async()=>{
  const at=Date.parse(received);
  const app={id:'one',company:'Tesla',title:'',url:'https://www.tesla.com/careers/search/job/900118',
    status:'Preparing',submission:'needs_check'};
  for(const [id,time] of [['after',at+1000],['old',at-31*86400000]]) {
    await db.applications.add({...app,id,createdAt:new Date(time).toISOString()});
    await db.events.add(legacyMail(id));
  }
  assert.equal(await repairApplications153(),0);
  assert.ok((await db.events.toArray()).every(event=>event.review&&!event.applicationId));
});

test('two recent pending applications keep an employer receipt in review',async()=>{
  const one=await captured('one','https://www.tesla.com/careers/search/job/900117');
  const two=await captured('two','https://www.tesla.com/careers/search/job/900118');
  await db.events.add(legacyMail('ambiguous',{source:'rules',category:'confirmation'}));
  assert.equal(await repairApplications153(),0);
  const ai={matchEmails:async(_batch,claim)=>await claim()?[{emailId:'gmail:ambiguous',applicationId:one.id,confidence:'High'}]:[]};
  assert.equal(await relinkMail(null,{ai}),0);
  const email=await db.events.get('gmail:ambiguous');
  assert.equal(email.applicationId,undefined);
  assert.equal(email.review,true);
  assert.deepEqual(email.suggest,[one.id]);
  assert.deepEqual((await db.applications.bulkGet([one.id,two.id])).map(app=>app.status),['Preparing','Preparing']);
});

test('later-stage employer mail records submission without changing a manually corrected stage',async()=>{
  const one=await captured('one','https://northwind.example/jobs/41',{company:'Northwind'});
  const two=await captured('two','https://contoso.example/jobs/42',{company:'Contoso'});
  await changeStage(two.id,'Preparing','2026-11-22T12:00:00.000Z');
  for(const [id,company] of [[one.id,'northwind'],[two.id,'contoso']]) {
    await db.events.add(legacyMail(id,{source:'rules',sender:company+'.example',subject:'Interview invitation',
      excerpt:'We would like to invite you to interview.',category:'interview',urgent:true}));
  }
  await repairApplications153();
  const linked=await db.applications.get(one.id);
  assert.deepEqual([linked.status,linked.submission,linked.appliedAt],['Applied','submitted',received]);
  assert.equal((await db.events.get('gmail:one')).category,'interview');
  assert.equal((await db.events.get('gmail:two')).review,true);
  assert.equal((await db.applications.get(two.id)).submission,'needs_check');
});

test('an unsuccessful AI match retries after candidate changes, capped at three claims',async()=>{
  const {application}=await saveApplication({company:'Acme',title:'Backend Engineer'});
  await db.events.add(legacyMail('retry',{subject:'Application status',excerpt:'Still under review.',category:'update',
    sender:'another-company.example',source:'rules',mailMatchTried:undefined,at:new Date(Date.now()+1000).toISOString()}));
  let calls=0;
  const ai={matchEmails:async(_batch,claim)=>{if(await claim()) calls++;return [];}};
  for(const title of ['Backend Engineer','Platform Engineer','Systems Engineer','Staff Engineer']) {
    await saveApplication({...application,title},{existingId:application.id});
    await Promise.all([relinkMail(null,{ai}),relinkMail(null,{ai})]);
    await relinkMail(null,{ai});
  }
  assert.equal(calls,3);
  assert.equal((await db.events.get('gmail:retry')).mailMatchAttempts,3);
});
