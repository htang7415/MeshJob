import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db } from '../src/db.js';
import { DEFAULTS, hash } from '../src/domain.js';
import { ANSWER_QUESTION_LIMIT, createFillPlan, fieldQuestion, learnedAnswerTarget, screeningPreset, screeningQuestion, sponsorshipStatus } from '../src/form-rules.js';
import { materialFor, saveAnswer, saveSponsorshipAnswers, versionLabel } from '../src/materials.js';
import { applicationCSV, csvPreview, importApplicationCSV, makeBackup, previewBackup, restoreBackup } from '../src/portability.js';
import { saveApplication, setTailoredResume } from '../src/tracker.js';
import { detectSource } from '../src/sources.js';
import { screeningEmployer, screeningLabels, verifiedScreeningLabels } from './fixtures/workday-screening.mjs';

const at='2026-11-26T12:00:00.000Z', earlier='2026-11-25T12:00:00.000Z';
const url='https://boards.greenhouse.io/example/jobs/123';
const extra={future:{enabled:true,detail:[false,null,{flag:undefined},undefined]}};
const clear=()=>db.transaction('rw',db.tables,()=>Promise.all(db.tables.map(table=>table.clear())));
beforeEach(clear);

test('saving equivalent answers updates the existing row and removes same-scope duplicates',async()=>{
  const canonical='Are you legally authorized to work in the United States?';
  const alias='Are you currently authorized to work in the U.S.?';
  const legacy={id:'legacy-auth',question:canonical,questionKey:'are you legally authorized to work in the united states',
    value:'No',scope:'global',context:'',type:'radio',verified:true,revision:3,...extra};
  await db.answers.bulkPut([legacy,{...legacy,id:'legacy-alias',question:alias,questionKey:'are you currently authorized to work in the u s',type:'combobox'},
    {...legacy,id:'other-role',scope:'role',context:'role-A'}]);
  const saved=await saveAnswer({question:alias,value:'Yes',scope:'global'});
  assert.equal(saved.id,legacy.id);
  assert.equal(saved.revision,4);
  assert.equal(saved.type,'radio');
  assert.deepEqual(saved.future,extra.future);
  assert.equal(await db.answers.get('legacy-alias'),undefined);
  assert.equal((await db.answers.get('other-role')).value,'No');
  const other=await saveAnswer({question:alias,value:'Yes',scope:'role',context:'role-a'});
  assert.notEqual(other.id,'other-role');
  await assert.rejects(saveAnswer({id:'other-role',question:alias,value:'Yes',scope:'global'}),/already exists/);

  const restriction=await saveAnswer({question:'Are you bound by a non-compete agreement?',value:'No',scope:'company',context:'Example Systems'});
  const edited=await saveAnswer({question:'Are you currently bound by a non-competition agreement?',value:'Yes',scope:'company',context:'example systems'});
  assert.equal(edited.id,restriction.id);
  assert.equal(edited.revision,2);
  const broad=await saveAnswer({question:'Do you have any non-compete, non-solicitation or other obligations that would limit your ability to perform this role?',
    value:'No',scope:'company',context:'Example Systems'});
  assert.notEqual(broad.id,restriction.id);
  const custom=await saveAnswer({question:'Preferred shift?',value:'Day'});
  assert.equal((await saveAnswer({question:'Preferred shift (optional)',value:'Evening'})).id,custom.id);
  const timing=await saveAnswer({question:'Do you currently require visa sponsorship?',value:'No'});
  assert.equal((await saveAnswer({question:'Do you currently require employer sponsorship in the United States?',value:'Yes'})).id,timing.id);
  assert.notEqual((await saveAnswer({question:'Will you require sponsorship in the future?',value:'Yes'})).id,timing.id);
});

test('saving employer answers preserves third-party questions with old generic keys',async()=>{
  const context='Intel';
  for(const [generic,hiring,thirdParty] of [
    ['Have you previously worked for this employer?','Are you a former employee of Intel, Inc.?',
      'Are you a current or former employee of Ernst & Young?'],
    ['Do you have relatives working at this company?','Are you related to a current Intel employee?',
      'Are you related to a current Workday employee?']
  ]) {
    const original=await saveAnswer({question:generic,value:'Yes',scope:'company',context});
    const legacy={...original,id:original.id+'-third-party',question:thirdParty,value:'No'};
    await db.answers.put(legacy);
    const updated=await saveAnswer({question:hiring,value:'No',scope:'company',context});
    assert.equal(updated.id,original.id);
    assert.deepEqual(await db.answers.get(legacy.id),legacy);
    const thirdPartyAnswer=await saveAnswer({question:thirdParty,value:'Yes',scope:'company',context});
    assert.equal(thirdPartyAnswer.id,legacy.id);
    assert.equal((await db.answers.get(original.id)).value,'No');
  }
});

test('learning a Workday relatives answer updates the company screening answer for the next application',async()=>{
  const url='https://meshjob-fixture.wd5.myworkdayjobs.com/Careers/job/Remote/Program_Coordinator_R655/apply';
  const {application:app}=await saveApplication({url,company:screeningEmployer,title:'Program Coordinator'});
  const field={id:'relatives',label:screeningLabels.relatives,type:'combobox',workday:true,options:['Yes','No']};
  const preset=screeningPreset(field,app,[]);
  const original=await saveAnswer({question:screeningQuestion(field.label).question,scope:preset.scope,context:app.company,value:'No'},app);
  assert.equal(createFillPlan([field],{job:app,answers:[original]})[0]?.value,'No');
  const row={question:screeningLabels.relatives,value:'Yes',scope:'company'};
  const target=learnedAnswerTarget(row,app,[original]);
  const updated=await saveAnswer({...target,value:row.value},app);
  assert.equal(updated.id,original.id);
  assert.equal(updated.revision,2);
  assert.deepEqual(await db.answers.toArray(),[updated]);
  assert.equal(preset.question,original.question);
  const {application:next}=await saveApplication({url:url.replace('_R655','_R656'),company:screeningEmployer,title:'Program Coordinator'});
  assert.notEqual(next.id,app.id);
  assert.equal(createFillPlan([field],{job:next,answers:[updated]})[0]?.value,'Yes');
  const shortened={...field,label:field.label.replace(' of Massachusetts','')};
  assert.equal(createFillPlan([shortened],{job:next,answers:[updated]})[0]?.value,'Yes');
  const otherState={...field,label:field.label.replace('Massachusetts','California')};
  assert.deepEqual(createFillPlan([otherState],{job:next,answers:[updated]}),[]);
});

test('Workday relationship answers recognize employer aliases and keep named third parties separate',async()=>{
  const app={company:'Intel US',url:'https://intel.wd1.myworkdayjobs.com/Careers/job/Engineer_R1/apply'};
  const field=company=>({id:'relationships',label:verifiedScreeningLabels(company).relationships,type:'combobox',options:['Yes','No']});
  const plan=async company=>createFillPlan([field(company)],{job:app,answers:await db.answers.toArray()})[0]?.value;
  const hiring=field('Intel LLC or any of its affiliates'), thirdParty=field('Ernst & Young');
  const companyScope={scope:'company',context:app.company};
  const original=await saveAnswer({question:screeningPreset(hiring,app,[]).question,...companyScope,value:'No'},app);
  const revised=await saveAnswer({question:hiring.label,...companyScope,value:'Yes'},app);
  assert.equal(revised.id,original.id);
  assert.equal(await plan('Intel, Inc.'),'Yes');
  assert.equal(await plan('Ernst & Young'),undefined);
  const target=learnedAnswerTarget({question:thirdParty.label},app,[revised]);
  assert.equal(target.question,thirdParty.label);
  const saved=await saveAnswer({...target,value:'No'},app);
  assert.notEqual(saved.id,revised.id);
  assert.equal(await plan('Ernst & Young'),'No');
  assert.equal(await plan('Intel, Inc.'),'Yes');
});

test('save removes duplicate stored field keys without merging unrelated custom keys',async()=>{
  const custom={question:'Preferred shift?',value:'Day',scope:'global',type:'any',verified:true};
  await db.answers.bulkPut([
    {...custom,id:'original',questionKey:'preferred shift'},
    {...custom,id:'duplicate',questionKey:'Preferred shift (optional)'},
    {...custom,id:'different-key',questionKey:'preferred weekday shift'}
  ]);
  const saved=await saveAnswer({id:'original',question:custom.question,value:'Evening'});
  assert.equal(saved.value,'Evening');
  assert.deepEqual(await db.answers.toCollection().primaryKeys(),['different-key','original']);
});

test('confirming sponsorship removes conflicting rows for the same timing',async()=>{
  const country='United States';
  const rows=[
    ['now','Do you currently require employer sponsorship in the United States?','No'],
    ['now-alias','Do you currently need visa sponsorship?','Yes'],
    ['future','Will you require employer sponsorship in the United States in the future?','No'],
    ['combined','Will you now or in the future require employer sponsorship in the United States?','No']
  ].map(([id,question,value])=>({id,question,questionKey:fieldQuestion(question),value,scope:'global',type:'any',verified:true}));
  const company={...rows[1],id:'company',scope:'company',context:'Example Systems'};
  await db.answers.bulkPut([...rows,company]);
  assert.deepEqual(sponsorshipStatus(country,rows),{conflict:true});
  await saveSponsorshipAnswers(country,{now:'Yes',future:''});
  const saved=await db.answers.toArray();
  assert.deepEqual(saved.map(row=>row.id),['company','now']);
  assert.deepEqual(sponsorshipStatus(country,saved),{now:'Yes',future:'',combined:'Yes'});
});

test('saving a negated sponsorship question updates the same timing with reversed polarity',async()=>{
  const question='Will you require sponsorship in the future?';
  const original=await saveAnswer({question,value:'Yes'});
  const revised=await saveAnswer({question:'Will you NOT need visa sponsorship in the future?',value:'Yes'});
  assert.equal(revised.id,original.id);
  assert.equal(revised.question,question);
  assert.equal(revised.value,'No');
  assert.equal((await db.answers.count()),1);
  assert.deepEqual(sponsorshipStatus('United States',[revised]),{now:'',future:'No',combined:''});
});

async function contents() {
  const data=Object.fromEntries(await Promise.all(db.tables.map(async table=>[table.name,await table.toArray()])));
  data.materials=await Promise.all(data.materials.map(async ({blob,...row})=>
    ({...row,blob:{type:blob.type,bytes:new Uint8Array(await blob.arrayBuffer())}})));
  return data;
}

async function seed() {
  const sources=Array.from({length:150},(_,i)=>({...detectSource('https://boards.greenhouse.io/example'+i),
    ...extra,permitted:true,priority:true,addedAt:earlier,addedBy:'You',auto:true,matchedAt:at,nextAt:Date.parse(at),
    inProgressAt:null,lastCompleteAt:at,lastQuickAt:at,lastAttemptAt:at,unsortedAt:at,failures:1,failingSince:at,
    error:'Timeout',errorStatus:null,rateLimitedUntil:null,transient:true,dormant:false,consecutiveChecks:0,fullNext:true,
    etag:'W/"fixture"',modified:undefined,fetched:false,count:2,windowSince:earlier,supersededBy:'greenhouse:new:',
    indexSeen:{'role:123':Date.parse(at)},indexHead:'role:123',indexNew:['role:123'],indexConfirmed:1
  }));
  const resumeId='resume', label='x'.repeat(250)+'.pdf';
  const pdfs=await Promise.all([1,2].map(async revision=>{
    const blob=new Blob(['%PDF-1.4\n% résumé v'+revision+'\n%%EOF'],{type:'application/pdf'});
    return {id:revision===1?resumeId+'@1':resumeId,name:label,type:'resume',label,tags:['API'],text:'Café\nAPI',revision,
      hash:await hash(new Uint8Array(await blob.arrayBuffer())),blob,updatedAt:at,...extra,
      ...(revision===1?{archived:true,parentId:resumeId}:{})};
  }));
  const materials={resume:{id:resumeId,name:label,label,revision:1,hash:pdfs[0].hash,...extra},
    cover:{name:'External.pdf',external:true},...extra};
  const jobs=[{
    id:'job',...extra,url,urls:[url,...Array.from({length:149},(_,i)=>url+'?variant='+i)],
    key:'greenhouse:example0:123',keys:Array.from({length:150},(_,i)=>'greenhouse:example'+i+':123'),
    sourceIds:[...sources.slice(0,149).map(row=>row.id),'posting-check'],
    members:{[sources[0].id]:{active:true,official:true,key:'greenhouse:example0:123',firstSeenAt:at,lastSeenAt:at,...extra}},
    company:'Example',title:'Backend Engineer',provider:'greenhouse',externalId:'123',requisition:'REQ-123',
    roleCategory:'Engineering',seniority:'Senior',seniorityBasis:null,workMode:null,employmentType:'Full-time',
    postedAt:earlier,firstSeenAt:at,updatedAt:'Upstream revision string',lastAbsentAt:null,closedAt:null,reopenedAt:at,
    notifiedAt:at,notificationSource:sources[0].id,jdAt:at,jdUpdatedAt:undefined,ageFloor:earlier,listedAt:at,
    postingLabel:'Posted Yesterday',postingLabelDay:at,postedAfter:earlier,dateKind:'JobPosting.datePosted',
    dateEvidence:{date:earlier,kind:'JobPosting.datePosted',url,precision:'day',earliest:earlier,...extra},
    validThrough:null,evidenceUrl:url,repost:true,active:true,official:true,manual:true,lead:true,hidden:true,identityReview:false,
    location:'Seattle',locationDetails:'Seattle, WA; '.repeat(300),locationCertain:true,countries:['United States'],aiCountries:['United States'],
    jd:'Build APIs.',jdHash:'hash',matchKey:'score-key',minYears:5,experienceEvidence:'5 years of experience',screeningVersion:1,
    sponsorship:null,userVisaEvidence:[{status:'Likely',scope:'visa sponsorship',text:'Prior hires',kind:'history',date:earlier,url,...extra}],
    match:{score:80,skills:80,experience:80,seniority:80,domain:80,strengths:['APIs'],gaps:[],confidence:'High',
      levels:['Senior'],minYears:5,countries:['United States'],resumeId,resumeRevision:2,coverId:null,at,
      visaAssessment:{status:'Likely',refs:[0],...extra},...extra},
    salary:{min:100_000,max:null,currency:'USD',period:'year',...extra},attribution:'Company site',priority:'High',
    verifiedBy:'Official career page',verifiedAt:at,checkedAt:at,careerIndexId:sources[0].id,supplemental:true,
    evidence:'Careers page',searchQuery:'backend',queryKeptAt:at,jobrightMatch:'fixture',jobrightTriedAt:Date.parse(at),
    pendingRead:false,postingTitleChecked:true,workdayCountryChecked:true,readError:null,readFailedAt:null,
    analysisError:null,analysisFailedAt:null,detailError:null,detailFailedAt:null
  }];
  // Imported job IDs can represent distinct rows even when their postings overlap.
  jobs.push({...jobs[0],id:'other-job',sponsorship:{status:'Likely',items:jobs[0].userVisaEvidence,...extra}});
  const app={id:'app',jobId:'job',company:'Example',title:'Backend Engineer',url,requisition:'REQ-123',location:'Seattle',
    countries:['United States'],source:'Company site',notes:'Keep "this"\n=notes',createdAt:earlier,updatedAt:at,
    status:'Preparing',submission:'unverified',materials,roleCategory:'Engineering',seniority:'Senior',workMode:'Remote',
    employmentType:'Full-time',sponsorshipStatus:'Likely',priority:'High',postedAt:earlier,firstSeenAt:at,appliedAt:null,
    review:false,jobDescription:'Saved description',...extra};
  const events=[
    {id:'undo:correction',applicationId:app.id,at,kind:'undo',reverses:'correction',order:40,...extra},
    {id:'correction',applicationId:app.id,at,kind:'correction',stage:'Applied',order:30,note:'Undo this',...extra},
    {id:'materials',applicationId:app.id,at,kind:'materials',materials,order:10,...extra},
    {id:'email',applicationId:undefined,kind:'email',at,order:20,messageId:'mail1',threadId:'thread1',category:'assessment',
      subject:'Assessment',excerpt:'Please send an update.',url,sender:'example.com',conversation:'thread',source:'rules',
      suggest:[app.id],urgent:true,review:true,notice:true,sibling:true,deadline:{text:'Friday',timezone:null,...extra},
      action:'Reply',of:'mail0',signature:'sig',remindAt:at,remindedAt:null,acknowledgedAt:at,resolvedAt:null,resolvedBy:null,
      notifiedAt:at,markedReadAt:null,pendingRead:true,mailMatchTried:true,mailMatchExcluded:false,mailMatchKey:'a'.repeat(64),
      mailMatchAttempts:2,inferredSubmission:false,submissionDate:null,dateInferred:false,forceStage:false,duration:123,...extra}
  ];
  const profile={...Object.fromEntries(['givenName','familyName','fullName','preferredName','email','phone','phoneType',
    'phoneCountry','address1','address2','city','region','postal','country','linkedin','website','github','currentEmployer',
    'currentTitle','summary'].map(key=>[key,'Example'])),autoConfirmAttestations:false,skills:['API'],...extra,
    education:[{school:'School',degree:'BS',field:'CS',gpa:'4.0',start:'2020-09',end:undefined,current:true,...extra}],
    experience:[{employer:'Example',title:'Engineer',start:'2024-01',end:'2025-01',location:'US',description:'APIs',current:false,...extra}]};
  const keptSettings={...DEFAULTS,mode:'Paused',generation:1,profile,preferences:{...DEFAULTS.preferences,titles:['Engineer'],...extra},
    onboarded:true,slotsSet:true,slots:['09:00'],searchesPerRound:8,roundsPerDay:1,budget:5,dailyBudget:1,runBudget:1,
    autoMatch:false,directAlerts:false,dailySearch:false,advance:true,model:'test-model',draftModel:'draft-model',
    gmail:true,mailProvider:'outlook',markRead:false,gmailSince:earlier,gmailDays:7,gmailFilter:'label:test',mailAI:false,
    jdDays:60,tombstoneDays:365,defaultResume:resumeId,defaultCover:'',...extra,id:'settings'};
  await db.settings.bulkAdd([{...keptSettings,mode:'Active',generation:17,modeChangedAt:at,claudeKey:'omitted-credential',
    mailToken:{access_token:'omitted-credential'},profile:{...profile,education:[{...profile.education[0],refresh_token:'omitted-credential'}]},
    future:{...extra.future,applicationToken:'omitted-credential'},registrationPassword:'omitted-credential'}, {id:'repair:applications:1.5.3'}]);
  await db.sources.bulkAdd(sources);
  await db.jobs.bulkAdd(jobs);
  await db.applications.add(app);
  await db.events.bulkAdd(events);
  await db.materials.bulkAdd(pdfs);
  const answer=await saveAnswer({question:'ﬃ'.repeat(ANSWER_QUESTION_LIMIT),scope:'global',value:'REST'});
  assert.ok(answer.questionKey.length>ANSWER_QUESTION_LIMIT);
  await db.answers.update(answer.id,extra);
  await db.runtime.add({id:'mail-cursor',kind:'gmail',token:'omitted-credential'});
  await db.usage.add({id:'usage',kind:'match',cost:0.1});
  await db.directory.add({id:'directory',nextAt:0});
  return keptSettings;
}

const unpack=async blob=>unzipSync(new Uint8Array(await blob.arrayBuffer()));
const pack=files=>new Blob([zipSync(files)]);
async function setRecords(files,json) {
  files['records.json']=strToU8(json);
  const manifest=JSON.parse(strFromU8(files['manifest.json']));
  manifest.checksums['records.json']=await hash(files['records.json']);
  files['manifest.json']=strToU8(JSON.stringify(manifest));
}

test('ZIP round-trips all portable records including long job lists, pending mail, undo and PDF revisions',async()=>{
  const keptSettings=await seed();
  // The legacy application repair can leave the title explicitly undefined.
  await db.applications.add({...await db.applications.get('app'),id:'untitled',jobId:'other-job',title:undefined});
  const expected=await contents();
  const backup=await makeBackup();
  const files=await unpack(backup);
  const json=strFromU8(files['records.json']);
  assert.doesNotMatch(json,/omitted-credential|repair:applications/);
  await clear();
  const verified=await previewBackup(backup);
  assert.deepEqual(await restoreBackup(verified,'replace'),
    {jobs:2,applications:2,events:4,sources:150,materials:2,answers:1});
  expected.settings=[keptSettings];
  expected.sources=expected.sources.map(row=>({...row,enabled:false,permitted:false}));
  expected.jobs=expected.jobs.map(row=>({...row,active:false,official:false,sourceIds:row.sourceIds.slice(0,-1)}));
  expected.events=expected.events.map(row=>({...row,pendingRead:false}));
  expected.runtime=expected.usage=expected.directory=[];
  // JSON drops explicitly undefined fields; reading code treats them the same as missing ones.
  const plain=value=>JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(await contents()),plain(expected));
  assert.equal((await materialFor((await db.applications.get('app')).materials.resume)).id,'resume@1');
});

for(const failure of ['checksum','JSON','schema','missing PDF']) {
  test('a backup with '+failure+' corruption leaves populated storage untouched',async()=>{
    await seed();
    const before=await contents();
    const files=await unpack(await makeBackup());
    const records=JSON.parse(strFromU8(files['records.json']));
    const expectedError={
      checksum:/checksum failed/,JSON:SyntaxError,schema:/expected boolean/, 'missing PDF':/PDF content or checksum is invalid/
    }[failure];
    if(failure==='checksum') files['records.json'][0]^=1;
    if(failure==='JSON') await setRecords(files,'{');
    if(failure==='schema') {
      records.jobs[0].active='yes';
      await setRecords(files,JSON.stringify(records));
    }
    if(failure==='missing PDF') {
      const path='pdf/'+records.materials[0].hash+'.pdf';
      delete files[path];
      const manifest=JSON.parse(strFromU8(files['manifest.json']));
      delete manifest.checksums[path];
      files['manifest.json']=strToU8(JSON.stringify(manifest));
    }
    await assert.rejects(async()=>restoreBackup(await previewBackup(pack(files)),'replace'),expectedError);
    assert.deepEqual(await contents(),before);
  });
}

for(const mode of ['merge','replace']) {
  test(mode+' rolls back prior writes and settings changes after a late restore exception',async()=>{
    await seed();
    const snapshot=await previewBackup(await makeBackup());
    await db.answers.clear(); // Ensure merge reaches the injected write.
    await db.jobs.delete('other-job'); // Leave a single local identity so merge can finish matching.
    await db.applications.update('app',{jobDescription:'Local edit'});
    await db.sources.delete(snapshot.records.sources[0].id); // An earlier write occurs in either mode.
    const before=await contents();
    const fail=()=>{throw new Error('Injected answer write failure');};
    db.answers.hook('creating',fail);
    try {
      await assert.rejects(restoreBackup(snapshot,mode),/Injected answer write failure/);
    } finally {
      db.answers.hook('creating').unsubscribe(fail);
    }
    assert.deepEqual(await contents(),before);
  });
}

test('merge keeps local settings and records and remaps conflicting IDs and event links',async()=>{
  await seed();
  const snapshot=await previewBackup(await makeBackup());
  await clear();
  const job={...snapshot.records.jobs[0],url:'',urls:[],keys:[],title:'Local job'};
  const application={...snapshot.records.applications[0],title:'Local application'};
  const event={id:'correction',kind:'correction',at:earlier,applicationId:application.id,stage:'Preparing'};
  const settings={id:'settings',mode:'Active',generation:4,profile:{givenName:'Local'},localOnly:true};
  const source={...snapshot.records.sources[0],name:'Local source'};
  await db.settings.add(settings);
  await db.sources.add(source);
  await db.jobs.add(job);
  await db.applications.add(application);
  await db.events.add(event);
  const result=await restoreBackup(snapshot,'merge');
  assert.equal(result.jobs,1);
  assert.equal(result.applications,1);
  const imported=(await db.applications.toArray()).find(row=>row.id!==application.id);
  assert.notEqual(imported.jobId,job.id);
  assert.deepEqual(await db.jobs.get(job.id),job);
  assert.deepEqual(await db.applications.get(application.id),application);
  assert.deepEqual(await db.events.get(event.id),event);
  assert.deepEqual(await db.sources.get(source.id),source);
  assert.equal((await db.sources.get(snapshot.records.sources[1].id)).enabled,false);
  const [{reverses}]=await db.events.filter(row=>row.kind==='undo').toArray();
  assert.notEqual(reverses,event.id);
  assert.equal((await db.events.get(reverses)).applicationId,imported.id);
  assert.deepEqual((await db.events.get('email')).suggest,[imported.id]);
  const {mode,generation,modeChangedAt,...remaining}=await db.settings.get('settings');
  assert.equal(mode,'Paused');
  assert.equal(generation,5);
  assert.ok(modeChangedAt);
  assert.deepEqual(remaining,{id:settings.id,profile:settings.profile,localOnly:true});
});

test('a v1 archive with 1.5.6 record shapes restores without new fields',async()=>{
  const legacy={
    settings:{profile:{givenName:'Legacy'}},
    sources:[{url:'https://boards.greenhouse.io/example',provider:'greenhouse',name:'Example',interval:10,enabled:true}],
    jobs:[{id:'legacy',url,urls:[url],keys:['legacy'],company:'Example',title:'Engineer',sourceIds:['greenhouse:example:'],
      firstSeenAt:at,active:true,official:true,members:{}}],
    applications:[{id:'legacy-app',jobId:'legacy',company:'Example',title:'Engineer',createdAt:at,updatedAt:at,
      status:'Preparing',submission:'unverified'}],events:[],answers:[],materials:[]
  };
  const files={'manifest.json':strToU8(JSON.stringify({format:'MeshJob',version:1,exportedAt:at,checksums:{}}))};
  await setRecords(files,JSON.stringify(legacy));
  await restoreBackup(await previewBackup(pack(files)),'replace');
  assert.deepEqual(await db.jobs.get('legacy'),{...legacy.jobs[0],active:false,official:false});
  assert.deepEqual(await db.applications.get('legacy-app'),legacy.applications[0]);
  assert.equal((await db.sources.get('greenhouse:example:')).permitted,false);
  assert.equal((await db.settings.get('settings')).profile.givenName,'Legacy');
});

test('three colliding backup merges reuse PDF families, events and their Undo targets',async()=>{
  await seed();
  await db.jobs.update('other-job',{keys:[],urls:[],url:'',title:'Manual role'});
  const app=await db.applications.get('app');
  await db.applications.put({...app,status:'Applied',appliedAt:earlier,submission:'confirmed'});
  const atInterview='2026-11-25T13:00:00.000Z';
  await db.events.bulkPut([
    {id:'receipt',applicationId:app.id,kind:'ats-receipt',stage:'Applied',at:earlier},
    {id:'correction',applicationId:app.id,kind:'correction',stage:'Interview',at:atInterview},
    {id:'undo:correction',applicationId:app.id,kind:'undo',at,reverses:'correction'}
  ]);
  const snapshot=await previewBackup(await makeBackup());
  const pdfs=snapshot.records.materials;
  await clear();
  const local=await Promise.all(pdfs.map(async item=>{
    const blob=new Blob(['%PDF-1.4\nLocal '+item.revision+'\n%%EOF'],{type:'application/pdf'});
    return {...item,blob,hash:await hash(new Uint8Array(await blob.arrayBuffer())),label:'Local label',tags:['Local tag']};
  }));
  await db.materials.bulkAdd([...local,{...pdfs.find(row=>row.id==='resume'),id:'separate-family'}]);
  const unkeyed=snapshot.records.jobs.find(job=>job.id==='other-job');
  const localJob={...unkeyed,title:'Local manual role'};
  const localAnswer={...snapshot.records.answers[0],value:'Local saved answer'};
  await db.jobs.bulkAdd([snapshot.records.jobs[0],localJob]);
  await db.answers.add(localAnswer);
  await db.applications.add({...app,status:'Applied',appliedAt:earlier,submission:'confirmed'});
  const localEvents=[
    {id:'receipt',applicationId:app.id,kind:'ats-receipt',stage:'Applied',at:earlier},
    {id:'correction',applicationId:app.id,kind:'correction',stage:'OA',at:atInterview},
    {id:'undo:correction',applicationId:app.id,kind:'undo',at,reverses:'correction'}
  ];
  await db.events.bulkAdd(localEvents);

  let firstCounts;
  for(let i=0;i<3;i++) {
    const result=await restoreBackup(snapshot,'merge');
    assert.equal(result.materials,i===0?2:0);
    assert.equal(result.events,i===0?4:0);
    assert.equal(result.jobs,i===0?1:0);
    assert.equal(result.answers,i===0?1:0);
    const data=await contents();
    const counts=Object.fromEntries(Object.entries(data).map(([key,rows])=>[key,rows.length]));
    firstCounts??=counts;
    assert.deepEqual(counts,firstCounts);
    assert.equal((await db.applications.get(app.id)).status,'Applied');
    for(const row of localEvents) assert.deepEqual(await db.events.get(row.id),row);
    for(const row of data.events.filter(row=>row.reverses)) {
      const target=await db.events.get(row.reverses);
      assert.equal(target?.applicationId,row.applicationId);
      assert.equal(target.stage,row.id==='undo:correction'?'OA':'Interview');
      if(row.id!=='undo:correction') assert.match(row.reverses,/^imp-[a-f0-9]{64}$/);
    }
  }
  assert.deepEqual(await db.jobs.get(localJob.id),localJob);
  assert.deepEqual(await db.answers.get(localAnswer.id),localAnswer);
  for(const {blob,...row} of local) {
    const {blob:stored,...metadata}=await db.materials.get(row.id);
    assert.deepEqual(metadata,row);
    assert.equal(await stored.text(),await blob.text());
  }
  const importedParent='imp-'+await hash(JSON.stringify(['resume',2,pdfs.find(row=>row.id==='resume').hash]));
  const ref=(await db.applications.get(app.id)).materials.resume;
  assert.equal(ref.id,importedParent);
  assert.equal((await materialFor(ref)).parentId,importedParent);
  assert.equal(await db.materials.count(),5,'the separate family with the same PDF stays separate');
});

test('Tailored resume survives CSV, backup replace and backup merge without a PDF reference',async()=>{
  const {application}=await saveApplication({company:'Example',title:'Backend Engineer',url});
  const selected=await setTailoredResume(application.id,true);
  const marker={tailored:true};
  const snapshot=await previewBackup(await makeBackup());
  assert.deepEqual(snapshot.records.applications[0].materials.resume,marker);
  assert.deepEqual(snapshot.records.events.find(row=>row.kind==='materials').materials.resume,marker);
  assert.equal(snapshot.records.materials.length,0);
  assert.equal(versionLabel(selected.materials.resume),'Tailored resume');
  await restoreBackup(snapshot,'replace');
  assert.deepEqual((await db.applications.get(application.id)).materials.resume,marker);

  await clear();
  const csv=applicationCSV([selected]);
  assert.match(csv,/,"Tailored resume",/);
  assert.equal((await importApplicationCSV(csvPreview(csv))).added,1);
  assert.deepEqual((await db.applications.get(application.id)).materials.resume,marker);
  assert.equal((await restoreBackup(snapshot,'merge')).applications,0);
  assert.deepEqual((await db.applications.get(application.id)).materials.resume,marker);
  assert.deepEqual((await db.events.filter(row=>row.kind==='materials').first()).materials.resume,marker);
});
