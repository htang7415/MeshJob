import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, experienceRequirement, freshness, localSlot, canonicalUrl, checkMinutes, cleanWorkdayCompany, pageChromeText, siteCompany, preferenceDecision, sponsorshipEvidence, matchScore } from '../src/domain.js';
import { collect, detectSource, postingIdentity, smartApplicationKey } from '../src/sources.js';
import { JOBRIGHT_LIST, jobrightMatchKey, jobrightRows } from '../src/jobright.js';
import { publicUrl } from '../src/domain.js';
import { applicationOnlyAnswer, calendarDate, CITIZENSHIPS, createFillPlan, criticalField, fieldKey, fieldQuestion, learnedAnswerTarget, pickAttestationOption, pickBinaryOption, pickDegree, pickOption, pickStartDate, pickVeteranOption, radioOptionLabel, reusableAnswer, screeningQuestion, sponsorshipQuestion, sponsorshipStatus } from '../src/form-rules.js';
import { portableConfig } from '../src/portability.js';
import { fakeAnswers, fakeProfile, greenhouseCompany, greenhouseQuestions, workableAuthorizationField } from './fixtures/ats-autofill.mjs';
import { employerHistoryFields, nationwideRoles, nationwideScreening, nationwideSms, screeningEmployer, screeningLabels, verifiedScreeningLabels, veteranLabel, veteranOptions } from './fixtures/workday-screening.mjs';
import { applicantTermsLabel, standardApplicationQuestions, unrelatedConsentLabels } from './fixtures/workday-application-questions.mjs';

test('quiet bundled automatic boards have a two-hour floor unless hourly checks are cheap',()=>{
  const now=Date.parse('2026-12-05T12:00:00Z');
  const board={provider:'workday',interval:10,auto:true,matchedAt:'2026-11-12T00:00:00Z'};
  for(const addedBy of ['Bundled discovery','Priority employers']) {
    const source={...board,addedBy};
    assert.equal(checkMinutes(source,now),120);
    assert.equal(checkMinutes({...source,provider:'ashby'},now),60);
    assert.equal(checkMinutes({...source,interval:180},now),180);
    assert.equal(checkMinutes({...source,matchedAt:'2026-12-04T00:00:00Z'},now),30);
    assert.equal(checkMinutes({...source,priority:true},now),30);
    assert.equal(checkMinutes({...source,auto:false},now),360);
  }
  assert.equal(checkMinutes({...board,addedBy:'Directory'},now),360);
});

test('Workday employer names omit numeric codes and up to two entity suffixes',()=>{
  for(const [name,company] of [
    ['2100 NVIDIA USA','NVIDIA'],['0010 - Acme Corp','Acme'],['0010 - NVIDIA, U.S.','NVIDIA'],['NVIDIA Corporation','NVIDIA'],
    ['84 Lumber','84 Lumber'],['99 Ranch Market','99 Ranch Market'],['100 Acme','Acme'],['123456 Acme','Acme'],
    ['1234567 Acme','1234567 Acme'],['2100 A','2100 A'],['2100 - 3M','2100 - 3M'],
    ['Salesforce, Inc.','Salesforce'],['Acme L.L.C., United States','Acme'],['Acme, Limited US Corp.','Acme, Limited'],
    ['US Bank','US Bank'],['Inc Magazine','Inc Magazine'],['3M','3M'],['2100','2100'],['2100 A LLC','2100 A LLC'],['Inc.','Inc.']
  ]) assert.equal(cleanWorkdayCompany(name),company,name);
});

test('canonical URLs preserve requisitions and unknown meaningful parameters',()=>{
  assert.equal(canonicalUrl('https://example.com/jobs/?source=job-1&gh_jid=5&utm_medium=social#map'),'https://example.com/jobs?gh_jid=5&source=job-1');
  assert.notEqual(canonicalUrl('https://example.com/jobs?jobId=1'),canonicalUrl('https://example.com/jobs?jobId=2'));
  assert.equal(postingIdentity('https://jobs.lever.co/team/a1b2c3d4-0000-4000-8000-0000000000c2').key,
    postingIdentity('https://jobs.lever.co/team/a1b2c3d4-0000-4000-8000-0000000000c2/apply').key);
  assert.equal(postingIdentity('https://job-boards.greenhouse.io/example/jobs/123').externalId,'123');
  assert.notEqual(detectSource('https://jobs.eu.lever.co/team').id,detectSource('https://jobs.lever.co/team').id);
  assert.throws(()=>detectSource('https://linkedin.com/jobs'));
  assert.throws(()=>detectSource('https://localhost/jobs'));
});
test('DigitalOcean branded apply links share the official Greenhouse job key',async()=>{
  const board=detectSource('https://job-boards.greenhouse.io/digitalocean98');
  const url='https://www.digitalocean.com/careers/position/apply/?gh_jid=735';
  const ats='https://job-boards.greenhouse.io/digitalocean98/jobs/735';
  const published='2026-11-12T14:00:00Z';
  assert.equal(postingIdentity(url).key,postingIdentity(ats).key);
  assert.equal(postingIdentity(url+'&gh_jid=736'),null);
  assert.equal(postingIdentity('https://example.com/careers/position/apply?gh_jid=735'),null);
  const {items}=await collect(board,{fetcher:async()=>Response.json({jobs:[
    {id:735,title:'Data Engineer',absolute_url:url,first_published:published,updated_at:'2026-11-30T14:00:00Z',location:{name:'Seattle'}}
  ],meta:{total:1}})});
  assert.deepEqual(items[0].keys,[postingIdentity(ats).key]);
  assert.equal(items[0].url,canonicalUrl(url));
  assert.equal(items[0].postedAt,new Date(published).toISOString());
});
test('the Qualcomm sitemap prioritizes U.S. leads and keeps modification dates out of posting evidence',async()=>{
  const {CAREER_INDEXES,readCareerIndex}=await import('../src/career-indexes.js');
  const source=CAREER_INDEXES.find(row=>row.name==='Qualcomm');
  const url=(id,slug)=>source.origin+'/careers/job/'+id+'-'+slug;
  const rows=[
    url('900000000143','engineer-india'),
    url('900000000141','engineer-california-united-states-of-america'),
    url('900000000141','engineer-california-united-states-of-america')+'?domain=qualcomm.com',
    'https://example.com/careers/job/900000000142-engineer-united-states'
  ];
  const leads=await readCareerIndex(source,async endpoint=>{
    if(endpoint.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow: /\nAllow: /careers');
    assert.equal(endpoint,'https://careers.qualcomm.com/careers/sitemap.xml?domain=qualcomm.com');
    return new Response('<urlset>'+rows.map(row=>'<url><loc>'+row+'</loc><lastmod>2026-11-30</lastmod></url>').join('')+'</urlset>');
  });
  assert.deepEqual(leads.map(lead=>lead.url),['900000000141','900000000143'].map(id=>source.origin+'/careers/job/'+id));
  assert.ok(leads.every(lead=>!lead.publishedDay));
});
test('Jobright GitHub listings keep listing dates and require a matching official posting',async()=>{
  const url='https://jobright.ai/jobs/info/0123456789abcdef01234567';
  const data=[
    '| Company | Job Title | Location | Work Model | Date Posted |',
    '| --- | --- | --- | --- | --- |',
    '| **[Anysphere](https://cursor.com)** | **[Software Engineer]('+url+'?utm_source=list)** | New York, NY, United States | Hybrid | Dec 31 |',
    '| ↳ | [Platform Engineer](https://jobright.ai/jobs/info/abcdef0123456789abcdef01) | New York, NY | Remote | Jan 1 |',
    '| Other | [Not a listing](https://jobright.ai/settings) | New York | Hybrid | Jan 1 |'
  ].join('\n');
  const now=new Date('2027-01-02T12:00:00Z');
  const rows=jobrightRows(data,now);
  assert.deepEqual(rows.map(item=>[item.company,item.listedAt]),[
    ['Anysphere','2026-12-31T00:00:00.000Z'],['Anysphere','2027-01-01T00:00:00.000Z']]);
  const source=detectSource(JOBRIGHT_LIST);
  const result=await collect(source,{fetcher:async endpoint=>{
    assert.equal(endpoint,source.endpoint);
    return new Response(data);
  }});
  const lead={...result.items[0],id:'lead',active:true};
  assert.equal(lead.url,url);
  assert.equal(lead.official,false);
  assert.equal(lead.postedAt,null);
  assert.equal(publicUrl(url),null);
  assert.equal(result.snapshot.postings.length,2);
  const official={id:'employer',title:lead.title,company:'Cursor',location:'New York, NY',
    url:'https://cursor.com/careers/software-engineer',members:{board:{official:true}},official:true,active:true};
  assert.equal(jobrightMatchKey(lead),jobrightMatchKey(official));
  assert.notEqual(jobrightMatchKey(lead),jobrightMatchKey({...official,location:'Boston, MA'}));
});
test('one sponsorship profile answers combined and timed questions without inferring a time',()=>{
  const job={countries:['United States']};
  const answer=(timing,value)=>({questionKey:sponsorshipQuestion('United States',timing),value,type:'any',scope:'global',verified:true});
  const fields=['now','future','combined'].map(id=>({id,label:sponsorshipQuestion('United States',id),type:'combobox',critical:true}));
  const plan=answers=>Object.fromEntries(createFillPlan(fields,{job,answers}).map(row=>[row.id,row.value]));
  assert.deepEqual(plan([answer(undefined,'Yes')]),{combined:'Yes'});
  assert.deepEqual(plan([answer(undefined,'No')]),{now:'No',future:'No',combined:'No'});
  assert.deepEqual(plan([answer('now','No'),answer('future','Yes')]),{now:'No',future:'Yes',combined:'Yes'});
  assert.deepEqual(plan([answer('now','No')]),{now:'No'});
  const conflict=[answer(undefined,'No'),answer('future','Yes')];
  assert.deepEqual(sponsorshipStatus('United States',conflict),{conflict:true});
  assert.deepEqual(plan(conflict),{});
});
test('application wording reuses verified facts without guessing consent or disclosure answers',()=>{
  const disability='Do you have a disability or chronic condition that substantially limits one or more of your major life activities?';
  const fields=[['name','Legal Name','text'],['age','At the time of application, are you 18+ years of age?'],
    ['gender','How would you describe your gender identity?'],['race','How do you describe your racial/ethnic background? (Mark all that apply)'],
    ['disability',disability],['language','Which programming language do you prefer to use in a technical interview?'],
    ['start','When will you be available to start full-time employment?'],['consent','Please review and acknowledge the Candidate Arbitration Agreement']]
    .map(([id,label,type='combobox'])=>({id,label,type}));
  const saved=(question,value)=>({questionKey:fieldQuestion(question),value,type:'any',scope:'global',verified:true});
  const answers=[saved('Are you 18 years old?','No'),saved('What is your gender?','Man'),saved('Race/Ethnicity','East Asian; White'),
    saved('What is your preferred programming language for technical interviews?','C++'),saved('When are you available to start full-time work?','Fall 2027'),
    saved('Please review and acknowledge the Candidate Arbitration Agreement','I agree')];
  const plan=extra=>Object.fromEntries(createFillPlan(fields,{profile:{givenName:'Taylor',familyName:'Example'},answers:[...answers,...extra]}).map(row=>[row.id,row.value]));
  assert.deepEqual(plan([saved('Do you have a disability?','Yes')]),{name:'Taylor Example',age:'No',gender:'Man',race:'East Asian; White',language:'C++',start:'Fall 2027'});
  assert.equal(plan([saved(disability,'Yes')]).disability,'Yes');
  assert.equal(plan([saved('Do you have a disability?','Prefer not to answer')]).disability,'Prefer not to answer');
  assert.equal(plan([]).disability,undefined);
  assert.equal(fieldKey({label:'Name on credit card'}),null);
});
test('cross-platform option rules prefer a standard degree and preserve the real source',()=>{
  assert.equal(pickDegree(['Masters',"Master's Degree",'Master of Arts'],'Master of Science'),1);
  assert.equal(pickDegree(['Masters',"Master's Degree",'Master of Science'],'M.Sc.'),2);
  assert.equal(pickDegree(['Master of Arts','MBA'],'Master of Science'),-1);
  assert.equal(pickDegree(["Master's Degree","Master's Degree"],'Master of Science'),-1);
  const question={id:'source',label:'How did you first hear about this role?',type:'select',options:['LinkedIn','Other']};
  const plan=source=>createFillPlan([question],{job:{source}})[0]?.value;
  assert.equal(plan('SpeedyApply'),'Other');
  assert.equal(plan('LinkedIn'),'LinkedIn');
  assert.equal(plan(''),undefined);
});
test('an exact availability date maps to supported app choices without guessing earlier availability',()=>{
  const options=['Available to Start Immediately','Summer 2027','Fall 2027','Winter 2027','September 2027','September 13, 2027'];
  const today=new Date(2027,7,1);
  assert.equal(calendarDate('2027-02-29'),'');
  assert.equal(calendarDate('2028-02-29'),'2028-02-29');
  assert.equal(pickStartDate(options,'2027-09-13',true,today),5);
  assert.equal(pickStartDate(options,'2027-09-14',true,today),4);
  assert.equal(pickStartDate(options.slice(0,4),'2027-09-14',true,today),2);
  assert.equal(pickStartDate(options.slice(0,4),'2027-09-14',false,today),-1);
  assert.equal(pickStartDate(options,'2027-06-13',true,today),0);
  assert.equal(pickStartDate(options,'2028-09-14',true,today),-1);
});
test('learning keeps application-only answers scoped to the exact application and reuses profile facts',()=>{
  const app={id:'application-1',company:'Example Inc',title:'Engineer',countries:['United States']};
  const motivation={question:'Why Example?',type:'textarea',value:'Interested in the work.'};
  const date={question:'Earliest start date',type:'select',value:'Fall 2027'};
  const binding=learnedAnswerTarget(motivation,app,[]);
  assert.deepEqual(binding,{question:motivation.question,scope:'role',context:app.id});
  assert.equal(learnedAnswerTarget(date,app,[]).scope,'role');
  assert.equal(learnedAnswerTarget({...date,value:'2027-09-14'},app,[]).scope,'role');
  assert.equal(learnedAnswerTarget({question:'Preferred interview programming language',value:'Python 3',type:'select'},app,[]).scope,'role');
  assert.equal(learnedAnswerTarget({question:'How did you hear about this role?',value:'LinkedIn',type:'select'},app,[]).scope,'role');
  assert.equal(learnedAnswerTarget({question:'First and Last Name',type:'text'},app,[]),null);
  assert.equal(applicationOnlyAnswer('Fantom Corporation'),true);
  const row={...binding,questionKey:fieldQuestion(motivation.question),value:motivation.value,type:'any',verified:true};
  const field={label:motivation.question,type:motivation.type};
  assert.equal(reusableAnswer(field,[row],app)?.value,motivation.value);
  assert.equal(reusableAnswer(field,[row],{...app,id:'other-app'}),null);
  assert.equal(reusableAnswer(field,[{...row,scope:'global',context:''}],app),null);
  const facts={profile:{givenName:'Taylor',familyName:'Example',website:'https://example.invalid/current'},answers:[{
    ...row,question:'First and Last Name',questionKey:'first and last name',scope:'global',value:'Outdated Name'
  }]};
  const fields=[{id:'name',label:'First and Last Name',type:'text'},
    {id:'website',label:'A link we should look at (github/portfolio/papers/linkedin/twitter/other)',type:'url'}];
  assert.deepEqual(createFillPlan(fields,facts).map(entry=>entry.value),['Taylor Example','https://example.invalid/current']);
});
test('freshness requires original posting evidence and keeps observation bounds separate',()=>{
  const at=Date.parse('2026-10-18T15:00:00Z');
  const item={active:true,official:true,firstSeenAt:'2026-10-18T13:55:00Z',lastAbsentAt:'2026-10-18T13:45:00Z',updatedAt:'2026-10-18T13:48:00Z'};
  assert.equal(freshness(item,24,at),'detected');
  assert.equal(freshness({...item,lastAbsentAt:null},24,at),'unknown');
  assert.equal(freshness({...item,reopenedAt:'2026-10-18T13:55:00Z'},24,at),'unknown');
  assert.equal(freshness({...item,postedAt:'2026-10-18'},24,at),'detected');
  assert.equal(freshness({...item,postedAt:'2026-10-18T12:34:56Z'},24,at),'verified');
  assert.equal(freshness({...item,postedAt:'2026-10-16T12:34:56Z'},24,at),'older');
  assert.equal(freshness({...item,official:false,postedAt:'2026-10-18T12:34:56Z'},24,at),'detected');
});
test('wall clock slots have stable date keys and narrow non-replay windows',()=>{
  const at=(day,h,m)=>new Date(2026,10,day,h,m,0);
  assert.deepEqual(DEFAULTS.slots,['10:00','14:00','18:00']);
  assert.equal(localSlot(at(1,14,0),DEFAULTS.slots).key,'slot:2026-11-01:14:00');
  assert.equal(localSlot(at(1,14,1),DEFAULTS.slots).key,'slot:2026-11-01:14:00');
  assert.equal(localSlot(at(1,14,12),DEFAULTS.slots).key,undefined);
  assert.equal(localSlot(at(1,9,0),DEFAULTS.slots).key,undefined);
  assert.equal(localSlot(at(1,18,30),['08:30','18:30']).key,'slot:2026-11-01:18:30');
});
test('visa evidence keeps unknowns and ignores unsupported history exclusions',()=>{
  const policy={sponsorship:'Required'};
  for(const text of ['Our startup has no immigration filings.','Will you now or in the future require sponsorship?','STEM OPT applicants are welcome.','We may consider visa sponsorship.']) {
    const sponsorship=sponsorshipEvidence(text,'https://careers.example.com/roles/123');
    assert.equal(sponsorship.status,'Unknown',text);
    assert.equal(preferenceDecision({title:'Engineer',sponsorship},policy).eligible,true,text);
  }
  assert.equal(sponsorshipEvidence('Visa sponsorship is available for this role.').status,'Confirmed');
  assert.equal(sponsorshipEvidence('Visa sponsorship is available for this role. We cannot offer visa sponsorship.').status,'Unknown');
  assert.equal(sponsorshipEvidence('We cannot offer visa sponsorship.',undefined,[{kind:'history',status:'Likely'}]).status,'Not Supported');
  assert.equal(sponsorshipEvidence('No stated policy',undefined,[{kind:'history',status:'Likely'}]).status,'Likely');
  assert.equal(sponsorshipEvidence('No stated policy',undefined,[{kind:'history',status:'Not Supported'}]).status,'Unknown');
  assert.equal(matchScore({skills:100,experience:50,seniority:50,domain:0}),73);
  assert.equal(matchScore({skills:0,experience:100,seniority:100,domain:100}),50);
});
test('citizenship, U.S. person and clearance requirements exclude roles for sponsorship seekers',()=>{
  const policy={sponsorship:'Required'};
  for(const text of [
    'Requirements\nU.S. Person status is required as this position needs to access export controlled data.\nBachelor\'s degree in CS.',
    'Must be a U.S. citizen.','US Citizenship required.','This position requires U.S. citizenship due to government contract requirements.',
    'Applicants must be U.S. persons as defined by ITAR.','Active Secret clearance required.','Must be able to obtain and maintain a security clearance.'
  ]) {
    const sponsorship=sponsorshipEvidence(text,'https://careers.example.com/roles/123');
    assert.equal(sponsorship.status,'Not Supported',text);
    assert.deepEqual(preferenceDecision({title:'Engineer',sponsorship},policy).reasons,['Role excludes sponsorship'],text);
  }
  for(const text of ['Security clearance is a plus.','Active security clearance preferred.','We hire without regard to race, citizenship status, or national origin.',
    'Must be authorized to work in the United States.','US citizens and permanent residents are encouraged to apply.','This role may require access to export controlled data.'])
    assert.equal(sponsorshipEvidence(text).status,'Unknown',text);
});
test('mandatory role eligibility overrides generic offers of sponsorship',()=>{
  for(const requirement of ['This role requires U.S. citizenship.','An active security clearance is required.']) {
    const sponsorship=sponsorshipEvidence(requirement+' We offer visa sponsorship.');
    assert.equal(sponsorship.status,'Not Supported');
    assert.equal(preferenceDecision({title:'Engineer',sponsorship},{sponsorship:'Required'}).eligible,false);
  }
  assert.equal(sponsorshipEvidence('We cannot offer visa sponsorship. We offer visa sponsorship.').status,'Unknown');
  assert.equal(sponsorshipEvidence('Security clearance is preferred. We offer visa sponsorship.').status,'Confirmed');
});

test('posting eligibility recognizes wrapped requirements, bullet lists, export controls and clearance',()=>{
  const restricted=[
    'Applicants must be United States citizens.',
    'This position is limited to U.S. citizens.',
    'Citizenship of the United States is a condition of employment.',
    'Only U.S. nationals are eligible for this opening.',
    'Applicant must qualify as a U.S. person.',
    'U.S. person status is mandatory for this role.',
    'U.S. citizenship\nis required for this role.',
    'Green-card holders only.',
    'This opening requires lawful permanent residency.',
    'An active security clearance is required.',
    'A current TS/SCI clearance is mandatory.',
    'Must be able to obtain a clearance.',
    'Applicants must obtain and maintain a federal clearance.',
    'Candidates must meet ITAR eligibility requirements.',
    'This role is subject to ITAR.',
    'Citizenship requirements:\n• U.S. person',
    'Basic qualifications\n- Bachelor’s degree\n- U.S. citizen',
    'Clearance requirements:\n1. Active Secret clearance',
    'An applicant must be a\nU.S. citizen.',
    'Applicants must be able to\nobtain a\nsecurity clearance.',
    'This role requires a U.S.\nperson under export control rules.'
  ];
  for(const jd of restricted) {
    const sponsorship=sponsorshipEvidence(jd);
    assert.equal(sponsorship.status,'Not Supported',jd);
    assert.equal(preferenceDecision({title:'Engineer',sponsorship},{sponsorship:'Required'}).eligible,false,jd);
  }
  for(const jd of [
    'U.S. citizenship preferred.',
    'A security clearance is a plus.',
    'Nice to have:\n- Active Secret clearance',
    'Preferred qualifications:\n- Degree in CS\n- Ability to obtain a clearance',
    'All qualified applicants are considered without regard to citizenship status.',
    'We are an equal opportunity employer regardless of national origin.',
    'U.S. citizens are encouraged to apply.',
    'Must be authorized to work in the United States.',
    'We build software that supports ITAR compliance.',
    'A security clearance is not required.',
    'Some positions may require an active clearance.',
    'Are you able to obtain a security clearance?',
    'Experience with security clearance processing is required.',
    'This team works on ITAR-controlled products.',
    'Experience with ITAR processes is preferred.',
    'Eligibility requirements:\n- U.S. citizen\n- or lawful permanent resident'
  ]) assert.equal(sponsorshipEvidence(jd).status,'Unknown',jd);
});

test('real ATS wording screens mandatory sponsorship and experience, with evidence',()=>{
  const constraints=[
    'Due to U.S. Government contract requirements, only U.S. citizens are eligible for this role.',
    'We do not offer Visa Sponsorship for this role.',
    'Authorization to work in the United States without current or future sponsorship.'
  ];
  for(const text of constraints) {
    const sponsorship=sponsorshipEvidence(text);
    assert.equal(preferenceDecision({title:'Engineer',sponsorship},{sponsorship:'Required'}).eligible,false);
    assert.equal(sponsorship.items[0].text,text);
  }
  for(const text of ['We do not offer visa sponsorship except for certain roles.','Do you have authorization to work without visa sponsorship?',
    'Preferred: authorization to work without visa sponsorship.'])
    assert.equal(sponsorshipEvidence(text).status,'Unknown',text);
  const required='Minimum (5) years industry experience';
  assert.deepEqual(experienceRequirement(required+'\nPreferred Qualifications\n2 years of Python experience'),{years:5,text:required,mandatory:true});
  assert.equal(experienceRequirement('Preferred Qualifications\n5 years of Python experience'),null);
  assert.equal(experienceRequirement("Bachelor's degree and 3 years of industry experience. 7 years of experience may be substituted in lieu of a degree."),null);
  assert.equal(experienceRequirement('Five plus years of experience is preferred.'),null);
});
test('citizenship shorthand must be an eligibility requirement, not an optional or alternative qualification',()=>{
  for(const jd of ["Here’s Eligibility Requirements:\n\nUS Citizen", 'Required Qualifications: U.S. Citizenship',
    'Applicants in the US must have work authorization that does not now or in the future require sponsorship of a visa.']){
    const sponsorship=sponsorshipEvidence(jd);
    assert.deepEqual(preferenceDecision({title:'Engineer',sponsorship},{sponsorship:'Required'}).reasons,['Role excludes sponsorship']);
  }
  for(const jd of ['US Citizen','Preferred qualifications:\nUS Citizen',
    'Eligibility Requirements:\nUS Citizen\nor US permanent resident','Eligibility Requirements: US Citizen or permanent resident',
    'Do you have work authorization that does not require sponsorship?'])
    assert.equal(sponsorshipEvidence(jd).status,'Unknown',jd);
});
test('SmartRecruiters publication identity stays separate from board posting IDs',()=>{
  const path='https://jobs.smartrecruiters.com/oneclick-ui/company/Example/publication/a1b2c3d4-0000-4000-8000-000000000101';
  assert.equal(smartApplicationKey(path+'?dcr_ci=Example'),smartApplicationKey(path+'?step=2'));
  assert.notEqual(smartApplicationKey(path),smartApplicationKey(path.replace('/Example/','/Other/')));
  assert.equal(smartApplicationKey(path.replace('jobs.smartrecruiters.com','example.com')),null);
  assert.equal(postingIdentity(path),null);
});
test('application questions reuse typed facts and preserve distinctions between related answers',()=>{
  const field=(id,label,type='text',extra={})=>({id,label,type,...extra});
  const radio={options:['Yes','No']};
  const fields=[
    field('start','What is your earliest available start date?','date'),
    field('roleStart','When can you start a new role?','date'),
    field('degree','What is your highest level of education completed?','select'),
    field('school','What college/university did you attend?'),
    field('year','Start date year','number',{group:{kind:'education',index:1}}),
    field('month','End date month','combobox',{group:{kind:'education',index:1}}),
    field('office','Are you excited to work in-office five days a week?','radio',radio),
    field('checks','If offered this position, are you willing to submit to a background and drug screen?','select',radio),
    field('clearance','What is your current security clearance level?','select'),
    field('contacts','What is the best phone number and email to reach you?','textarea'),
    field('address','What is your current address?','textarea'),
    field('relatives','Do you have relatives working at this company?','select',radio),
    field('essential','Can you perform the essential functions outlined in the job description, with or without reasonable accommodation?','select',radio),
    field('arbitration','I acknowledge the arbitration agreement','checkbox'),
    field('terms','Accept the terms of service and privacy policy','checkbox')
  ];
  const saved=(question,value)=>({question,questionKey:fieldQuestion(question),value,type:'any',scope:'global',verified:true});
  const context={
    job:{id:'application',company:'Example',title:'Engineer'},
    profile:{phone:'555-0100',email:'fixture@example.invalid',address1:'123 Test St',city:'Austin',region:'TX',postal:'78701',country:'United States',
      education:[{school:'Ongoing University',degree:'Doctorate',current:true},{school:'Example University',degree:'Masters',start:'2020-09',end:'2022-05'}]},
    answers:[saved('When are you available to start full-time work?','2027-01-10'),saved('How many days a week can you work in the office?','3 days'),
      saved('Are you willing to undergo a background check?','Yes'),saved('Do you hold any current security clearance?','Yes')]
  };
  const plan=(extra=[])=>createFillPlan(fields,{...context,answers:[...context.answers,...extra]});
  assert.deepEqual(Object.fromEntries(plan().map(row=>[row.id,row.value])),{
    start:'2027-01-10',roleStart:'2027-01-10',degree:'Masters',school:'Ongoing University',year:'2020',month:'05',office:'No',
    contacts:'555-0100, fixture@example.invalid',address:'123 Test St, Austin TX 78701, United States'
  });
  assert.equal(plan().find(row=>row.id==='month').month,'May');
  assert.deepEqual(plan([saved('Are you willing to take a drug test?','No'),saved('What is your current security clearance level?','Secret')])
    .slice(7,9).map(row=>[row.id,row.value]),[['checks','No'],['clearance','Secret']]);
});
test('JazzHR fills postal code, saved EEO answers, signature name and date without assuming qualifications',()=>{
  const fields=[
    {id:'postal',label:'Postal',type:'text'},
    {id:'req',label:'Do you meet all of the requirements in the position description?',type:'select',options:['-- No answer --','Yes','No'],required:true},
    {id:'gender',label:'Gender',type:'select',options:['Decline to answer','Female','Male'],filled:true,preset:'Decline to answer',critical:true},
    {id:'race',label:'Race/Ethnicity',type:'select',options:['Decline to answer','Hispanic or Latino','Asian'],filled:true,preset:'Decline to answer',critical:true},
    {id:'chosen',label:'Gender',type:'select',options:['Decline to answer','Female','Male'],filled:true,critical:true},
    {id:'name',label:'Name',type:'text'},
    {id:'date',label:'Date',type:'text'}
  ];
  const answers=[['What is your gender?','Male'],['How would you identify your race?','Asian']]
    .map(([questionKey,value])=>({questionKey,value,verified:true,type:'any',scope:'global'}));
  const plan=createFillPlan(fields,{answers,profile:{postal:'53705',givenName:'Taylor',familyName:'Kim',fullName:'Taylor Kim'}});
  const by=Object.fromEntries(plan.map(row=>[row.id,[row.value,row.authority]]));
  assert.deepEqual(by.postal,['53705','profile']);
  assert.equal(by.req,undefined);
  assert.deepEqual(by.gender,['Male','verified']);
  assert.deepEqual(by.race,['Asian','verified']);
  assert.equal(by.chosen,undefined);
  assert.equal(by.name?.[0],'Taylor Kim');
  assert.match(by.date[0],/^\d{2}\/\d{2}\/\d{4}$/);
  assert.deepEqual(createFillPlan([{id:'q',label:'Do you meet the minimum qualifications for this role?',type:'radio',options:['Yes','No']}],{}),[]);
});
test('only exact verified answers can fill critical fields and no answer can automate consent',()=>{
  const fields=[
    {id:'a',label:'Will you require sponsorship?',type:'radio',critical:true},
    {id:'b',label:'Are you authorized to work?',type:'radio',critical:true},
    {id:'c',label:'I agree to the privacy notice',type:'checkbox'},
    {id:'d',label:'First name',type:'text',filled:true},
    {id:'e',label:'Personal email',type:'email'},
    {id:'f',label:'Start year',type:'text',group:{kind:'experience',index:1}},
    {id:'g',label:'GitHub profile URL',type:'url'}
  ];
  const answers=[
    {questionKey:'will you require sponsorship',verified:true,value:'Yes',type:'radio',scope:'company',context:'Example Industries'},
    {questionKey:'are you authorized to work',verified:true,value:'Yes',type:'radio',scope:'company',context:'Different Industries'},
    {questionKey:'i agree to the privacy notice',verified:true,value:'Yes',type:'any',scope:'global'}
  ];
  const plan=createFillPlan(fields,{job:{company:'Example Industries'},answers,profile:{
    autoConfirmAttestations:true,givenName:'Taylor',email:'fixture@example.invalid',experience:[{}, {start:'2024-03-01'}],github:'https://github.com/example'
  },maps:[{id:'b',key:'email'}],drafts:[{id:'c',answer:'yes'}]});
  // A privacy notice acknowledgement is checked (1.4.17); no saved answer decides it.
  assert.deepEqual(plan.map(row=>[row.id,row.value]),[['a','Yes'],['c','true'],['e','fixture@example.invalid'],['f','2024'],['g','https://github.com/example']]);
  assert.equal(fieldKey({type:'file',label:'cover letter',name:'attachment'}),'cover');
});
test('Workday experience dates fill From and To month and year boxes, and resume sections are resumes',()=>{
  const row=label=>({id:label,label,type:'text',group:{kind:'experience',index:0}});
  const plan=createFillPlan(['From Month','From Year','To Month','To Year'].map(row),{profile:{experience:[{start:'2021-09',end:'2023-05'}]}});
  assert.deepEqual(plan.map(entry=>[entry.id,entry.value]),[['From Month','09'],['From Year','2021'],['To Month','05'],['To Year','2023']]);
  const current=createFillPlan(['From Year','To Year'].map(row),{profile:{experience:[{start:'2021-09',end:'2023-05',current:true}]}});
  assert.deepEqual(current.map(entry=>entry.id),['From Year']);
  const sparse={...row('From Month'),group:{kind:'experience',index:3,position:0}};
  assert.equal(createFillPlan([sparse],{profile:{experience:[{start:'2020-03'}]}})[0]?.value,'03');
  assert.equal(fieldKey({type:'file',label:'Resume/CV',name:'file-upload-input-ref'}),'resume');
});
test('employment history fills radio, select, combobox and prompt from the named employer and current status',()=>{
  const plan=(fixture,profile,options={})=>{
    const {company,...field}=fixture;
    return createFillPlan([{...field,options:field.type==='prompt'?[]:['Yes, I have','No, I have not'],...options.field}],
      {profile,job:{company,...options.job},applications:[{company,appliedAt:'2025-01-01'}],
        answers:[{questionKey:fieldQuestion(field.label),value:'Yes',scope:'company',context:company,verified:true}]});
  };
  for(const fixture of employerHistoryFields) {
    const {id,company}=fixture;
    assert.deepEqual(plan(fixture,{experience:[{employer:'Unrelated Employer'}]}),[{id,value:'No',authority:'profile',binary:true}]);
    assert.deepEqual(plan(fixture,{experience:[{employer:company.toUpperCase()+' Research, LLC',current:true}]}),
      [{id,value:'Yes',authority:'profile',binary:true}]);
    for(const unknown of ['', 'Unknown employer','intel.wd1.myworkdayjobs.com']) {
      assert.deepEqual(plan(fixture,{}, {job:{company:unknown}}),[]);
    }
    assert.deepEqual(plan(fixture,{}, {field:{filled:true}}),[]);
    assert.deepEqual(plan(fixture,{}, {field:{options:['No preference','Yes']}}),[]);
  }
  const [,intel,,current]=employerHistoryFields;
  assert.equal(plan(intel,{experience:[{employer:'Intelligence Labs'}]})[0].value,'No');
  assert.equal(plan(current,{experience:[{employer:'Example Industries',end:'2024-06'}]})[0].value,'No');
  assert.equal(plan(current,{currentEmployer:'Example Industries, Inc.'})[0].value,'Yes');
  assert.deepEqual(plan(intel,{}, {job:{company:'Another Employer'}}),[]);
});

test('Greenhouse application questions use profile facts and leave unknown or job-specific choices open',()=>{
  const fields=greenhouseQuestions.map((row,index)=>({...row,id:String(index),required:true}));
  const job={provider:'greenhouse',company:greenhouseCompany,countries:['United States']};
  const input={job,profile:fakeProfile,answers:fakeAnswers,preferences:{workMode:['Onsite']}};
  const plan=(changes={},rows=fields)=>createFillPlan(rows,{...input,...changes});
  const values=entries=>Object.fromEntries(entries.map(({id,value})=>[fields[Number(id)].key,value]));
  assert.deepEqual(values(plan()),Object.fromEntries(fields.filter(field=>field.expected).map(field=>[field.key,field.expected])));
  assert.equal(plan().find(entry=>entry.value==='N/A').requiresYes,fields.find(field=>field.key==='citizenship').id);
  assert.deepEqual(values(plan({answers:[]})),{
    currentLocation:'Chicago, IL',address1:fields[1].expected,formerEmployee:'No',employmentHistory:'No'
  });
  assert.deepEqual(values(plan({profile:{address1:'100 Fixture Avenue',city:'Chicago'}})),{
    sponsorship:'No',formerEmployee:'No',employmentHistory:'No',citizenship:'Yes',citizenshipFollowup:'N/A'
  });
  assert.equal(values(plan({profile:{experience:[{employer:greenhouseCompany}]}})).formerEmployee,'Yes');
  assert.equal(values(plan({profile:{currentEmployer:greenhouseCompany}})).employmentHistory,'Yes');
  const saved=(questionKey,value)=>({questionKey,value,verified:true,scope:'global',type:'any'});
  const sponsorship=fields.find(row=>row.key==='sponsorship');
  const longExample={...sponsorship,label:sponsorship.label.replace('other visa type','another employer-sponsored employment visa type')+' * *'};
  assert.equal(values(plan({answers:[saved(sponsorshipQuestion('United States'),'Yes')]},[longExample])).sponsorship,'Yes');
  const status=fields.find(row=>row.key==='citizenship'), followup=fields.find(row=>row.key==='citizenshipFollowup');
  const basis=value=>saved('United States: Authorization basis',value);
  assert.deepEqual(values(plan({answers:[basis('Permanent resident (green card)')]},[status,followup])),
    {citizenship:'Yes',citizenshipFollowup:'N/A'});
  assert.deepEqual(values(plan({answers:[saved(CITIZENSHIPS,'United States')]},[status,followup])),
    {citizenship:'Yes',citizenshipFollowup:'N/A'});
  assert.deepEqual(plan({answers:[saved(CITIZENSHIPS,'Canada'),basis('Work visa')]},[status,followup]),[]);
  assert.deepEqual(plan({},[{...status,filled:true,edited:true},followup]),[]);
  assert.deepEqual(plan({},[followup]),[]);
});

test('Workable authorization radios match answers after the repeated question prefix',()=>{
  const {label,options,...row}=workableAuthorizationField;
  const labels=options.map(option=>radioOptionLabel(option,label));
  assert.deepEqual(labels,['YES','NO']);
  const field={...row,id:'authorization',label,options:labels};
  for(const [index,value] of ['Yes','No'].entries()) {
    const answer={questionKey:'Are you legally authorized to work in the United States?',value,scope:'global',verified:true,type:'any'};
    const [entry]=createFillPlan([field],{answers:[answer]});
    assert.equal(entry.value,value);
    assert.equal(pickBinaryOption(labels,entry.value),index);
  }
  assert.equal(radioOptionLabel('Are you eligible? YES',label),'Are you eligible? YES');
});
test('profile link labels accept parenthetical URL and format hints',()=>{
  const profile={
    linkedin:'https://www.linkedin.com/in/example',
    github:'https://github.com/example',
    website:'https://example.com'
  };
  const labels=[
    ['LinkedIn profile URL','linkedin','text'],
    ['Public LinkedIn profile URL (https://www.linkedin.com/in/...)','linkedin','text'],
    ['GitHub (e.g. https://github.com/you)','github','url'],
    ['Personal website (URL)','website','text'],
    ['Portfolio URL (optional)','website','text'],
    ['Please enter your portfolio (URL) link (optional) *','website','textarea']
  ];
  for(const [label,key,type] of labels) {
    const field={id:key,label,type};
    assert.equal(fieldKey(field),key,label);
    assert.deepEqual(createFillPlan([field],{profile,job:{provider:'workable'}}),
      [{id:key,value:profile[key],authority:'profile'}],label);
  }
  for(const label of ['LinkedIn profile URL (of a reference)','Portfolio URL (for a team project)','Other field (https://github.com/you)']) {
    assert.equal(fieldKey({label,type:'text'}),null,label);
  }
});

test('standard application questions use narrow attestation rules and independent profile facts',()=>{
  const fields=standardApplicationQuestions.map(([id,label,options])=>({id,label:label.replaceAll('Salesforce','Example Co'),options,type:'select'}));
  fields.push({id:'terms',label:applicantTermsLabel,type:'checkbox'});
  fields.push(...unrelatedConsentLabels.map((label,id)=>({id,label,type:id===2?'text':'checkbox',consent:true})));
  const saved=(questionKey,value)=>({questionKey,value,type:'any',verified:true,scope:'global'});
  const plan=(profile={},answers=[])=>createFillPlan(fields,{profile,answers});
  const values=entries=>Object.fromEntries(entries.map(({id,value})=>[id,value]));
  const enabledPlan=plan({autoConfirmAttestations:true});
  for(const [id,,options,index] of standardApplicationQuestions) {
    const entry=enabledPlan.find(row=>row.id===id);
    if(index===null) {assert.equal(entry,undefined,id);continue;}
    assert.equal(entry.attestation?pickAttestationOption(options,entry.attestation):pickBinaryOption(options,entry.value),index,id);
  }
  assert.equal(values(enabledPlan).terms,'true');
  const {profile}=portableConfig({profile:{autoConfirmAttestations:false}});
  assert.deepEqual(values(plan(profile)),{});
  assert.deepEqual(values(plan()),{});
  const attestations=fields.filter(row=>!['government','debarment','export'].includes(row.id));
  assert.deepEqual(createFillPlan(attestations,{profile:{}}),[]);
  assert.equal(enabledPlan.length,5);
  assert.equal(values(plan({experience:[{employer:'City of Austin',current:true}]})).government,'Yes');
  assert.equal(values(plan({experience:[{employer:'U.S. Navy',end:'2010-01-01'}]})).government,undefined);
  assert.equal(values(plan({},[saved('Are you a veteran?','Veteran, not a protected veteran')])).government,undefined);
  assert.equal(values(plan({},[saved('Are you a veteran?','I am not a protected veteran')])).government,undefined);
  for(const country of ['Iran','Cuba','North Korea','Syria']) {
    assert.equal(values(plan({},[saved(CITIZENSHIPS,'United States, '+country)])).export,'Yes');
    assert.equal(values(plan({country})).export,undefined);
  }
  assert.equal(values(plan({country:'Canada'},[saved(CITIZENSHIPS,'United States')])).export,'No');
  const facts=fields.filter(row=>['government','debarment','export'].includes(row.id));
  const answers=facts.map(row=>saved(row.label,row.id==='government'?'No':'Yes'));
  assert.deepEqual(values(plan({currentEmployer:'City of Austin'},answers)),{government:'No',debarment:'Yes',export:'Yes'});
  assert.equal(pickAttestationOption(['Yes, send me marketing and SMS for future positions','No'],'future'),-1);
  // Salesforce Workday wording, live 2026-12-04.
  assert.equal(pickAttestationOption(['Select One','Yes, I would like to receive communications about the company and future openings','No, please do not contact me about the company and future openings'],'future'),1);
});

test('Workday fixture labels retain their screening kinds',()=>{
  const fixtures=[
    [Object.fromEntries(employerHistoryFields.map(({id,label})=>[id,label])),
      {rockwell:null,intel:null,contract:null,current:null,crowdstrike:null}],
    [screeningLabels,{immigration:'immigration',diploma:'diploma',prior:'prior',contractor:'contractor',
      relatives:'relatives',obligations:'obligations',salary:null}],
    [nationwideScreening,{prior:'priorRoles',essential:'essential',office:null,authorized:null,now:'sponsorshipNow',
      future:'sponsorshipFuture',relatives:'relatives',outside:'outside',noncompete:'noncompete',
      nonsolicit:'nonsolicit',board:'board',sms:null}],
    [verifiedScreeningLabels('Example Systems'),{employer:'employmentHistory',relationships:'relationships',authorized:null,
      future:'futureAuthorization',us:null,uk:null,au:null,multi:null,government:'governmentEmployment',military:'activeMilitary',
      debarment:'debarment',obligations:'roleObligations',clearance:'clearance',relocate:null}],
    [{veteran:veteranLabel},{veteran:null}]
  ];
  for(const [labels,expected] of fixtures) {
    assert.deepEqual(Object.fromEntries(Object.entries(labels).map(([id,label])=>[id,screeningQuestion(label)?.kind??null])),expected);
  }
});

test('employer answers match contextual wording and the hiring company only',()=>{
  const job={company:'Intel, Inc.',provider:'workday'};
  const cases=[
    ['Have you previously worked for this employer?','Have you previously worked for our organization?',
      'Are you a current or former employee of Intel LLC?','Are you a current or former employee of Ernst & Young?',
      'are you a current or former employee of ernst young'],
    ['Do you have relatives working at this company?','Are you related to a current employee of this organization?',
      'Are you related to a current Intel employee?','Are you related to a current Workday employee?',
      'are you related to a current workday employee']
  ];
  for(const [generic,contextual,named,thirdParty,literal] of cases) {
    const key=fieldQuestion(generic);
    const saved={question:generic,questionKey:key,value:'Yes',scope:'company',context:job.company,type:'any',verified:true};
    const field=label=>({id:'question',label,type:'combobox',options:['Yes','No']});
    const plan=(label,answers=[saved])=>createFillPlan([field(label)],{job,answers})[0];
    assert.equal(fieldQuestion(contextual),key);
    assert.equal(fieldQuestion(named,job),key);
    assert.notEqual(fieldQuestion(named),key);
    assert.equal(fieldQuestion(thirdParty,job),literal);
    assert.equal(plan(contextual)?.authority,'verified');
    assert.equal(plan(named)?.authority,'verified');
    assert.equal(reusableAnswer(field(thirdParty),[saved],job),null);
    assert.equal(plan(thirdParty),undefined);
    const legacy={...saved,question:thirdParty,value:'No'};
    assert.equal(plan(thirdParty,[saved,legacy])?.value,'No');
    assert.equal(reusableAnswer(field(named),[legacy],job),null);
    assert.notEqual(plan(named,[legacy])?.authority,'verified');
    assert.equal(learnedAnswerTarget({question:thirdParty,type:'combobox'},job,[])?.question,thirdParty);
  }
});

test('Workday screening uses exact scope and positive records for employer-specific questions',()=>{
  const fields=Object.entries(screeningLabels).map(([id,label])=>({id,label,type:id==='salary'?'text':'combobox'}));
  const job={id:'current',company:screeningEmployer,countries:['United States']};
  const answer=(questionKey,value,scope='global',context='')=>({questionKey,value,scope,context,type:'any',verified:true});
  const plan=values=>Object.fromEntries(createFillPlan(fields,{job,...values}).map(row=>[row.id,row.value]));
  assert.deepEqual(plan({answers:[answer('Will you now or in the future require employer sponsorship in the United States?','No')],
    profile:{education:[{degree:'Bachelor of Science'}]},applications:[{id:job.id,company:job.company,appliedAt:'2025-01-01'},
      {id:'draft',company:job.company}]}),{});
  const applications=[{id:'previous',company:'Blue Cross Blue Shield of Massachusetts',appliedAt:'2025-01-01'}];
  const profile={education:[{degree:'High School Diploma'}]};
  const answers=[answer(screeningLabels.immigration,'Yes','company',job.company),answer(screeningLabels.contractor,'No'),
    answer(screeningLabels.obligations,'No'),answer('What are your salary expectations?','90000')];
  assert.deepEqual(plan({profile,applications,answers}),{immigration:'Yes',diploma:'Yes',prior:'Yes',contractor:'No',obligations:'No',salary:'90000'});
  const relative=answer(screeningLabels.relatives,'Yes, I do','company',job.company);
  assert.equal(plan({answers:[relative,answer(screeningLabels.relatives,'No')]}).relatives,'Yes');
  assert.equal(plan({answers:[relative,{...relative,value:'No'}]}).relatives,undefined);
  assert.equal(plan({answers:[answer(screeningLabels.immigration,'Yes','company','Other employer')]}).immigration,undefined);
  assert.equal(plan({answers:[answer('Are you bound by a non-compete agreement?','No')]}).obligations,undefined);
  assert.equal(plan({applications,answers:[answer(screeningLabels.prior,'No','company',job.company)]}).prior,undefined);
  assert.equal(pickBinaryOption(['No response','Yes'],'No'),-1);
  assert.equal(pickBinaryOption(['Yes','No, I do not'],'No'),1);
  assert.deepEqual(createFillPlan([{id:'extra',type:'combobox',label:'Do you have relatives working at a competitor?'}],{job}),[]);
});
test('screening reuses only confirmed citizenship, authorization and scoped employment facts across employers',()=>{
  const job={id:'role-1',company:'Example Systems',countries:['United States']};
  const labels=verifiedScreeningLabels(job.company);
  const fields=Object.entries(labels).map(([id,label])=>({id,label,type:'combobox',options:['Yes','No']}));
  const answer=(question,value,scope='global',context='')=>({question,questionKey:fieldQuestion(question),value,scope,context,type:'any',verified:true});
  const run=(answers,role=job,controls=fields)=>Object.fromEntries(createFillPlan(controls,{answers,job:role}).map(({id,value})=>[id,value]));
  const original=[answer('Are you a citizen of the United States?','No'),
    answer('Are you legally authorized to work in the United States?','Yes'),answer(sponsorshipQuestion('United States','future'),'No'),
    answer('Do you hold an active TS/SCI security clearance with a polygraph?','No')];
  assert.deepEqual(run(original),{employer:'No',authorized:'Yes',us:'No'});
  assert.equal(learnedAnswerTarget({question:labels.future},job,original).scope,'role');
  const all=[...original,answer(CITIZENSHIPS,'Canada, Australia'),...[
    ['employer','No','company',job.company],['relationships','No','company',job.company],['future','No','role',job.id],
    ['government','Yes'],['military','No'],['debarment','No'],['obligations','Yes','role',job.id],
    ['clearance','Yes'],['relocate','Yes']
  ].map(([id,value,scope,context])=>answer(labels[id],value,scope,context))];
  assert.deepEqual(run(all),{employer:'No',relationships:'No',authorized:'Yes',future:'No',us:'No',uk:'No',au:'Yes',multi:'Yes',
    government:'Yes',military:'No',debarment:'No',obligations:'Yes',clearance:'Yes',relocate:'Yes'});
  assert.deepEqual(run(all,{...job,id:'role-2',company:'Other Employer'},
    Object.entries(verifiedScreeningLabels('Other Employer')).map(([id,label])=>({id,label,type:'radio'}))),
    {employer:'No',authorized:'Yes',us:'No',uk:'No',au:'Yes',multi:'Yes',government:'Yes',military:'No',debarment:'No',clearance:'Yes',relocate:'Yes'});
  assert.equal(run(all,job,[{id:'qualified',label:'Do you have an active Secret security clearance?',type:'select'}]).qualified,undefined);
  assert.equal(run([answer('Are you a British citizen?','Yes')]).uk,'Yes');
  assert.equal(run([answer('Are you a citizen of the United Kingdom?','Yes')]).uk,'Yes');
});
test('Workday questionnaire keeps role and sponsorship scopes and applies only the verified SMS preference',async()=>{
  const {consentField,pickMessagingOption,screeningPreset,sponsorshipQuestion}=await import('../src/form-rules.js');
  const job={company:'Nationwide',title:'Engineer',provider:'workday',requisition:'R123',countries:['United States']};
  const fields=Object.entries(nationwideScreening).map(([id,label])=>({id,label,required:true,type:id==='prior'?'checkboxes':'combobox',
    consent:consentField(label),options:id==='prior'?nationwideRoles:[]}));
  const answer=(questionKey,value,scope='global',context='')=>({questionKey,value,scope,context,type:'any',verified:true});
  const baseline=[answer('Are you legally authorized to work in the United States?','Yes'),answer(sponsorshipQuestion('United States'),'Yes'),
    answer('How many days a week can you work in the office?','5 days')];
  const plan=(answers,overrides={})=>Object.fromEntries(createFillPlan(fields,{job,answers,...overrides}).map(row=>[row.id,row.value]));
  assert.deepEqual(plan(baseline),{office:'Yes',authorized:'Yes'});
  const chosen={prior:nationwideRoles[3],essential:'Yes',now:'No',future:'Yes',relatives:'Yes',outside:'No',noncompete:'Yes',nonsolicit:'No',board:'No',sms:'No'};
  const chosenAnswers=fields.filter(field=>Object.hasOwn(chosen,field.id)).map(field=>{
    const rule=screeningPreset(field,job,baseline);
    assert.ok(rule,field.id);
    return answer(rule.question,chosen[field.id],rule.scope,rule.scope==='company'?job.company:'');
  });
  assert.deepEqual(plan([...baseline,...chosenAnswers]),{office:'Yes',authorized:'Yes',...chosen});
  assert.equal(plan([...baseline,...chosenAnswers],{job:{...job,requisition:'R456'}}).essential,undefined);
  const other=plan([...baseline,...chosenAnswers],{job:{...job,company:'Another company'}});
  for(const id of ['prior','essential','now','future']) assert.equal(other[id],undefined);
  assert.equal(other.relatives,undefined);
  const prior=chosenAnswers[0];
  assert.equal(plan([{...prior,value:'Associate; Intern'}]).prior,'Associate; Intern');
  assert.equal(plan([{...prior,value:'Associate; '+nationwideRoles[3]}]).prior,undefined);
  assert.equal(plan([prior],{profile:{experience:[{employer:'Nationwide'}]}}).prior,undefined);
  assert.equal(pickMessagingOption(['Select One',...nationwideSms],'No'),2);
  assert.equal(pickMessagingOption(['I agree to privacy terms and text messages',nationwideSms[1]],'Yes'),-1);
  assert.equal(plan([answer(sponsorshipQuestion('United States'),'No')]).now,undefined);
  const plain=[{id:'plain',label:'Do you require sponsorship for work authorization now?',type:'combobox',critical:true}];
  assert.deepEqual(createFillPlan(plain,{job,answers:baseline}),[]);
  assert.equal(createFillPlan(plain,{job,answers:[answer(sponsorshipQuestion('United States'),'No')]})[0].value,'No');
});
test('Workday voluntary disclosures in sentences use the saved equal employment answers, and a privacy policy box is checked',()=>{
  const answers=[['What is your gender?','Male'],['Are you a veteran?','No'],['Are you Hispanic or Latino?','No'],['How would you identify your race?','East Asian']]
    .map(([questionKey,value])=>({verified:true,scope:'global',type:'any',questionKey,value}));
  const fields=['Please select your veteran status.','Please select your gender.','Please indicate if you are of Hispanic or Latino descent.',
    'Please select the ethnicity which most accurately describes how you identify yourself.'].map((label,i)=>({id:String(i),label,type:'combobox',critical:true}));
  assert.deepEqual(createFillPlan(fields,{answers}).map(row=>row.value),['No','Male','No','East Asian']);
  assert.equal(pickOption(['I am not a protected veteran','I identify as one or more of the classifications of protected veteran',"I don't wish to answer"],'No'),0);
  assert.equal(pickOption(['Female','Male','I do not wish to self-identify'],'Prefer not to answer'),2);
  assert.equal(pickOption(['Asian (Not Hispanic or Latino) (United States of America)','White (Not Hispanic or Latino) (United States of America)'],'East Asian'),0);
  const agree=label=>createFillPlan([{id:'t',label,type:'checkbox',consent:true}],{profile:{autoConfirmAttestations:true}}).map(row=>[row.value,row.authority]);
  assert.deepEqual(agree('By creating an application, you are agreeing to our Brambles Applicant Privacy Policy.'),[['true','agreement']]);
  assert.deepEqual(agree('I certify that the information above is true and complete'),[]);
  assert.deepEqual(agree('I agree to receive text messages about my application'),[]);
});
test('Workday veteran disclosure distinguishes the four real choices and preserves saved answer scope',()=>{
  const field={id:'veteran',type:'combobox',label:veteranLabel,options:veteranOptions};
  const plan=(value,change={},question='Are you a veteran?')=>createFillPlan([{...field,...change}],{
    answers:[{question,questionKey:question,scope:'global',type:'any',verified:true,value}]
  });
  const picked=(value,change,question)=>{
    const [entry]=plan(value,change,question);
    return entry?pickVeteranOption(change?.options??veteranOptions,entry.veteran):-1;
  };
  assert.equal(criticalField(veteranLabel),true);
  assert.equal(fieldQuestion(veteranLabel),fieldQuestion('Are you a veteran?'));
  assert.deepEqual(['Protected veteran','Veteran, not a protected veteran','Not a veteran','Prefer not to answer','No'].map(value=>picked(value)),[0,1,2,3,2]);
  assert.equal(picked('Yes'),-1);
  assert.equal(picked('Yes',{label:'Are you a veteran?',options:['Yes','No']}),0);
  assert.equal(picked('Yes',{label:'Are you a veteran?',options:['Yes, I am','No, I am not']}),0);
  assert.equal(picked('Yes',{label:'Are you a protected veteran?',options:['Yes','No']}),-1);
  assert.equal(picked('No',{options:['I am not a protected veteran','I am a protected veteran']}),0);
  assert.equal(picked('No',{},'Are you a protected veteran?'),-1);
  assert.equal(picked('No',{label:'Are you a protected veteran?',options:['Yes','No']},'Are you a protected veteran?'),1);
  assert.equal(picked('No',{filled:true}),-1);
  // NVIDIA Workday (formField-veteranStatus) wording, live 2026-12-04.
  const listedVeterans='Do you identify as one of the following protected veterans (Disabled Veteran, Recently Separated Veteran, Active Duty Wartime or Campaign Badge Veteran, Armed Forces Service Medal Veteran)?';
  assert.equal(fieldQuestion(listedVeterans),fieldQuestion('Are you a veteran?'));
  assert.equal(picked('No',{label:listedVeterans,options:['I identify as one or more of the classifications of protected veterans','I am not a protected veteran','I do not wish to self-identify']}),1);
  assert.equal(picked('No',{filled:true,preset:veteranOptions[3]}),2);
  assert.deepEqual(createFillPlan([field],{}),[]);
});
test('Workday screening questions, the disability form and its date fill from saved answers and today',()=>{
  for(const [label,question] of [['Are you at least 18 years of age?','Are you at least 18 years of age?'],['Do you have any relatives employed by this employer?','Do you have relatives working at this company?'],
    ['Are you willing to submit to a background check?','Are you willing to undergo a background check?'],['Will you consent to a drug screening?','Are you willing to take a drug test?'],
    ['Are you currently bound by a non-compete agreement?','Are you bound by a non-compete agreement?']]) assert.equal(fieldQuestion(label),fieldQuestion(question),label);
  assert.notEqual(fieldQuestion('Please describe your family business experience'),fieldQuestion('Do you have relatives working at this company?'));
  const answers=[{verified:true,scope:'global',type:'any',questionKey:'Do you have a disability?',value:'No'}];
  const options=['Yes, I have a disability (or previously had a disability)','No, I do not have a disability and have not had one in the past','I do not want to answer'];
  const plan=createFillPlan([{id:'x',label:'Please check one of the boxes below:',type:'checkboxes',options},{id:'m',label:'Date Month',type:'text'},{id:'y',label:'Date Year',type:'text'}],{answers});
  const now=new Date();
  assert.deepEqual(plan.map(row=>row.value),['No',String(now.getMonth()+1).padStart(2,'0'),String(now.getFullYear())]);
  assert.equal(pickOption(options,'No'),1);
  // The same boxes read one by one: only the one the answer names is checked.
  const single=createFillPlan(options.map((label,i)=>({id:'b'+i,label,type:'checkbox',critical:i<2})),{answers});
  assert.deepEqual(single.map(row=>[row.id,row.value,row.authority]),[['b1','true','verified']]);
  assert.deepEqual(createFillPlan(options.map((label,i)=>({id:'b'+i,label,type:'checkbox'})),{answers:[]}),[]);
  const race=['Hispanic or Latino (United States of America)','White (Not Hispanic or Latino) (United States of America)','Asian (Not Hispanic or Latino) (United States of America)'];
  assert.deepEqual(['Hispanic or Latino','White','East Asian'].map(value=>pickOption(race,value)),[0,1,2]);
});
test('"work in that country" uses the US work authorization answer when the question names no country',()=>{
  const field={id:'a',label:'Do you have work authorization to work in that country?',type:'radio',critical:true,options:['Yes','No']};
  const answers=[{questionKey:'Are you legally authorized to work in the United States?',verified:true,value:'Yes',type:'radio',scope:'global'}];
  const plan=location=>createFillPlan([field],{job:{company:'Lumora',location},answers}).map(row=>row.value);
  assert.deepEqual(plan('San Francisco'),['Yes']);
  assert.deepEqual(plan('Remote - US'),['Yes']);
  assert.deepEqual(plan('London, UK'),['Yes']);
  assert.deepEqual(plan('San Francisco / London'),['Yes']);
  assert.deepEqual(plan(''),['Yes']);
});
test('work eligibility questions are read as one intent about one country, whatever the wording',async()=>{
  const {workQuestion,jobQuestion}=await import('../src/form-rules.js');
  const us={location:'San Francisco, CA'};
  const cases=[
    ['Are you authorized to work in the country where the job is located?','authorization','United States'],
    ['Will you now or will you in the future require employment visa sponsorship to work in the country in which the job you\'re applying for is located?','sponsorship','United States'],
    ['Are you legally authorized to work in the United States for our Company?','authorization','United States'],
    ['Sponsorship: Do you require sponsorship, or will you require sponsorship in the future for employment authorization in the United States? ✱','sponsorship','United States'],
    ['Will you now or in the future require Notion to sponsor an immigration case in order to employ you?','sponsorship','United States'],
    ['Are you currently located in the US?','located','United States'],
    ['Are you a Singapore citizen?','citizen','Singapore'],
    // Work authorization named as what the sponsorship is for is a sponsorship question.
    ['Do you need, or will you need in the future, sponsorship from Odyssey for work authorization?','sponsorship','United States'],
    ['Will you require work authorization sponsorship?','sponsorship','United States']
  ];
  for(const [label,intent,country] of cases) assert.deepEqual([workQuestion(label,us)?.intent,workQuestion(label,us)?.country],[intent,country],label);
  for(const label of ['Are you legally authorized to work in the US without sponsorship?','Are you currently based in or willing to relocate to LA or NY?',
    'Are you able to work from our US office three days per week?','Are you authorized to work in the US and will you require sponsorship?','Will you require us to sponsor you?'.replace('us to','me to')+' Please explain.'])
    assert.equal(workQuestion(label,us),null,label);
  assert.equal(workQuestion('Do you require visa sponsorship?',{location:'San Francisco / London'}).country,'United States');
  assert.equal(workQuestion('Do you require visa sponsorship in Singapore?',{location:'Singapore, Singapore'}),null);
  assert.equal(workQuestion('Do you require visa sponsorship?',{},[{verified:true,scope:'global',questionKey:'Countries where you want to work',value:'Canada'}]).country,'United States');
  assert.equal(jobQuestion('Are you authorized to work in the country for which you applied?',{countries:['United Kingdom'],location:'Remote'}),'are you legally authorized to work in the united states');
});
test('unnamed sponsorship uses the US answer, foreign work answers stay unused, and location follows the profile',()=>{
  const fields=[
    {id:'a',label:'Are you legally authorized to work in the country for which you are applying?',type:'radio',critical:true,options:['Yes','No']},
    {id:'b',label:'Are you currently located in the US?',type:'combobox'},
    {id:'c',label:'How did you hear about us?',type:'checkboxes',options:['LinkedIn','Other']}
  ];
  const saved=(questionKey,value)=>({questionKey,verified:true,value,type:'radio',scope:'global'});
  const answers=[saved('Are you legally authorized to work in Singapore?','No'),saved('Are you legally authorized to work in the United States?','Yes')];
  const plan=job=>createFillPlan(fields,{job,answers,profile:{country:'Canada'}}).map(row=>[row.id,row.value]);
  const sponsor={id:'s',label:'Do you need, or will you need in the future, sponsorship from Odyssey for work authorization?',type:'radio',critical:true,options:['Yes','No']};
  const usSponsor=[{questionKey:'Will you now or in the future require employer sponsorship in the United States?',verified:true,value:'Yes',type:'radio',scope:'global'}];
  assert.deepEqual(createFillPlan([sponsor],{job:{location:'Palo Alto, California, United States'},answers:usSponsor}).map(row=>[row.id,row.value,row.authority]),[['s','Yes','verified']]);
  assert.deepEqual(plan({location:'Singapore, Singapore'}),[['a','Yes'],['b','No']]);
  assert.deepEqual(plan({location:'Austin, TX'}),[['a','Yes'],['b','No']]);
  const canada={...sponsor,id:'canada',label:'Do you require employer sponsorship to work in Canada?'};
  assert.deepEqual(createFillPlan([sponsor,canada],{answers:[...usSponsor,saved(canada.label,'No')]}).map(row=>[row.id,row.value]),[['s','Yes']]);
});
test('located-in questions about a city or region are never answered from the country',()=>{
  const job={location:'San Francisco, California, United States',countries:['United States']};
  const profile={city:'Madison',region:'Wisconsin',country:'United States'};
  const plan=label=>createFillPlan([{id:'a',label,type:'radio',options:['Yes','No']}],{job,profile}).map(row=>row.value);
  for(const label of ['Are you located in London?','Do you currently live in the San Francisco Bay Area?','Are you currently located in New York City?','Are you based in California?'])
    assert.deepEqual(plan(label),[],label);
  assert.deepEqual(plan('Are you currently located in the US?'),['Yes']);
  assert.deepEqual(plan('Are you located in the country where this job is based?'),['Yes']);
});
test('Ashby screening questions: near the office or relocating, target salary, and how you heard about the job',()=>{
  const fields=[
    {id:'near',label:'Are you currently located near or willing to relocate near the stated office location?',type:'radio',options:['Yes','No'],required:true},
    {id:'pay',label:'Please indicate your target salary range for this position.',type:'text'},
    {id:'heard',label:'How did you hear about this position?',type:'radio',options:['Current Employee Referral','Job Board','Alumni Network','Professional Association','Company Website','Other']},
    {id:'referrer',label:'If you were referred by a current employee, please provide their name as they may be eligible for our Employee Referral Bonus.',type:'text'}
  ];
  const job={company:'Example',location:'San Francisco, California, United States',countries:['United States'],source:'LinkedIn'};
  const profile={city:'Madison',region:'Wisconsin',country:'United States'};
  const saved=(question,value)=>({questionKey:fieldQuestion(question),value,verified:true,type:'any',scope:'global'});
  const plan=(options)=>createFillPlan(fields,{job,profile,...options}).map(row=>[row.id,row.value]);
  // Nothing saved: Source answers the channel question, by kind when the form has no option for the site itself.
  assert.deepEqual(plan({}),[['heard','Job Board']]);
  assert.deepEqual(plan({answers:[saved('Are you open to relocation?','Yes'),saved('What are your salary expectations?','$150k–$180k')]}),
    [['near','Yes'],['pay','$150k–$180k'],['heard','Job Board']]);
  // Not open to relocation: Yes only when the user lives in the job's city.
  assert.deepEqual(plan({answers:[saved('Are you open to relocation?','No')]}),[['heard','Job Board']]);
  assert.deepEqual(createFillPlan([fields[0]],{job:{...job,location:'Madison, WI'},profile}).map(row=>row.value),['Yes']);
  const heard=source=>createFillPlan([fields[2]],{job:{...job,source}}).map(row=>row.value);
  assert.deepEqual([heard('Company site'),heard('Referral'),heard('Email'),heard('news.example.com'),heard('')],[['Company Website'],['Current Employee Referral'],[],[],['Company Website']],'no Source: the employer\'s own site');
  assert.deepEqual(createFillPlan([{...fields[2],options:['LinkedIn','Indeed','Other']}],{job}).map(row=>row.value),['LinkedIn']);
  // A saved answer wins over Source.
  assert.deepEqual(createFillPlan([fields[2]],{job,answers:[saved('How did you hear about us?','Alumni Network')]}).map(row=>row.value),['Alumni Network']);
  // One saved answer serves every wording of the question; questions about a stated range or salary history do not use it.
  for(const label of ['Desired salary','Salary requirements','Expected compensation','What is your target salary range?'])
    assert.equal(fieldQuestion(label),fieldQuestion('What are your salary expectations?'),label);
  for(const label of ['What is your current salary?','Is the salary range of $120k-$150k acceptable to you?','Does the posted pay range meet your expectations?'])
    assert.notEqual(fieldQuestion(label),fieldQuestion('What are your salary expectations?'),label);
  for(const label of ['How did you hear about this role?','Where did you first learn about this opportunity?','How did you find this job?'])
    assert.equal(fieldQuestion(label),fieldQuestion('How did you hear about us?'),label);
  assert.notEqual(fieldQuestion('How did you hear about us? If referred, please list the name of the employee who referred you'),fieldQuestion('How did you hear about us?'));
});
test('an office choice follows preferred cities and then defaults to US offices',async()=>{
  const {officeChoice}=await import('../src/form-rules.js');
  const office={id:'o',label:'Which office location are you applying for?',type:'radio',options:['Palo Alto, CA','London, United Kingdom','Zurich, Switzerland']};
  assert.deepEqual(officeChoice(office),{value:'Palo Alto, CA',countries:['United States']});
  assert.deepEqual(officeChoice({...office,options:['Palo Alto, CA','New York, NY','London, United Kingdom']}),{matches:['Palo Alto, CA','New York, NY']});
  assert.equal(officeChoice({...office,options:['Palo Alto, CA','New York, NY']},{preferences:{locations:['New York, NY']}}).value,'New York, NY');
  assert.deepEqual(officeChoice({...office,options:['London, United Kingdom','Zurich, Switzerland']}),{matches:[]});
  assert.equal(officeChoice({...office,label:'Where are you currently located?'}),null);
  assert.equal(officeChoice(office,{preferences:{locations:['London']}}).value,'London, United Kingdom');
  const fields=[office,{id:'s',label:'Will you now or in the future require sponsorship for employment visa status in this country?',type:'radio',critical:true,options:['Yes','No']}];
  const answers=[{questionKey:'Will you now or in the future require employer sponsorship in the United States?',verified:true,value:'Yes',type:'radio',scope:'global'}];
  const plan=createFillPlan(fields,{job:{location:'Palo Alto · London · Zurich'},answers});
  assert.deepEqual(plan.map(row=>[row.id,row.value]),[['o','Palo Alto, CA'],['s','Yes']]);
});
test('office days, relocation and text message opt-ins come from Settings; other consents never fill',async()=>{
  const {workplaceQuestion}=await import('../src/form-rules.js');
  assert.deepEqual(workplaceQuestion('This position has an expectation of a minimum 3 days per week in the office. Are you able to accommodate the in-office requirements associated with this role and location?'),{intent:'office',days:3});
  assert.deepEqual(workplaceQuestion('Are you open to working in-person in one of our offices 25% of the time?'),{intent:'office',days:2});
  assert.deepEqual(workplaceQuestion('Is this role fully on-site? Are you able to work fully on-site?'),{intent:'office',days:5});
  assert.deepEqual(workplaceQuestion('Are you currently based in or willing to relocate to LA or NY?'),{intent:'nearby'});
  const fields=[
    {id:'d',label:'Are you able to work from our US office three days per week?',type:'radio',options:['Yes','No']},
    {id:'r',label:'Are you open to relocation for this role?',type:'combobox'},
    {id:'t',label:'Check Yes or No to receive text message updates. View our privacy policy.',type:'radio',consent:true,options:['Yes - I consent to receiving text messages','No - I do not consent to receiving text messages']},
    {id:'p',label:'I agree to the privacy policy and to receive text messages',type:'checkbox',consent:true},
    {id:'l',label:'Your current location',type:'combobox'}
  ];
  const answers=[['How many days a week can you work in the office?','2 days'],['Are you open to relocation?','No'],['Text message updates about your applications','Yes']]
    .map(([questionKey,value])=>({questionKey,value,verified:true,type:'any',scope:'global'}));
  const plan=createFillPlan(fields,{answers,profile:{city:'Madison',region:'Wisconsin',country:'United States'}});
  assert.deepEqual(plan.map(row=>[row.id,row.value,row.authority]),[['d','No','profile'],['r','No','verified'],['t','Yes','messaging'],['l','Madison, Wisconsin, United States','profile']]);
  assert.deepEqual(plan.at(-1).place,{city:'Madison',region:'Wisconsin',regionCode:'WI',country:'United States'});
  // Remote only establishes zero days; hybrid and an empty preference leave the day count unknown.
  assert.deepEqual(createFillPlan([fields[0]],{preferences:{workMode:['Remote']}}).map(row=>row.value),['No']);
  assert.deepEqual(createFillPlan([fields[0]],{preferences:{workMode:['Hybrid']}}),[]);
  assert.deepEqual(createFillPlan([fields[0]],{}),[]);
  assert.deepEqual(workplaceQuestion('This role is not remote. Are you comfortable with this role being onsite at the location listed?'),{intent:'office',days:5});
  assert.equal(workplaceQuestion('Are you open to a hybrid schedule?'),null);
  assert.deepEqual(createFillPlan([{id:'o',label:'This role is not remote. Are you comfortable with this role being onsite at the location listed?',type:'select',options:['-- No answer --','Yes','No']}],
    {preferences:{workMode:['Hybrid','Remote']}}),[]);
});
test('Workday requires permission, completes all pages, and rejects a broken snapshot',async()=>{
  const src=detectSource('https://example.wd5.myworkdayjobs.com/en-US/Careers');
  const page=(offset,count,duplicate=false)=>Array.from({length:count},(_,i)=>({
    title:'Example '+(offset+i),externalPath:'/job/Remote/Example_'+(duplicate?0:offset+i),locationsText:'Remote',postedOn:'Posted Today'
  }));
  const bodies=[];
  const fetcher=async (url,options)=>{
    bodies.push(options.body.offset);
    return Response.json({total:21,jobPostings:options.body.offset===0?page(0,20):page(20,1)});
  };
  await assert.rejects(()=>collect(src,{fetcher}),/permits/);
  const full=await collect({...src,permitted:true},{fetcher});
  assert.deepEqual(bodies,[0,20]);
  assert.equal(full.items.length,21);
  assert.ok(full.items.every(row=>row.postedAt===null));
  await assert.rejects(()=>collect({...src,permitted:true},{fetcher:async()=>Response.json({total:21,jobPostings:page(0,20,true)})}),/incomplete|duplicate|repeated/);
});
test('Workday totals come from the first page; a shifted listing is retried, then kept without closures',async()=>{
  const src={...detectSource('https://example.wd5.myworkdayjobs.com/en-US/Careers'),permitted:true};
  const page=(from,count)=>Array.from({length:count},(_,i)=>({title:'Role '+(from+i),externalPath:'/job/Remote/Role_R'+(from+i),postedOn:'Posted Today'}));
  // Live Workday behavior: later pages report total 0.
  const live=async(url,options)=>Response.json(options.body.offset===0?{total:45,jobPostings:page(0,20)}:{total:0,jobPostings:page(options.body.offset,options.body.offset===40?5:20)});
  const full=await collect(src,{fetcher:live});
  assert.equal(full.items.length,45);assert.equal(full.partial,undefined);
  const quick=await collect(src,{fetcher:live,quick:true});
  assert.equal(quick.items.length,40);assert.equal(quick.partial,true);
  // A job posted mid-check pushes one row onto the next page: retried once, then kept as a partial snapshot.
  let calls=0;
  const shifting=async(url,options)=>{calls++;const o=options.body.offset;
    return Response.json(o===0?{total:45,jobPostings:page(0,20)}:{total:0,jobPostings:page(o-1,o===40?5:20)});};
  const shifted=await collect(src,{fetcher:shifting});
  assert.equal(calls,6);assert.equal(shifted.partial,true);assert.equal(shifted.items.length,44);
  // One malformed posting is skipped: the board stays readable, later pages are still read, and no closures follow.
  const broken=async(url,options)=>{const o=options.body.offset,rows=page(o,o===40?5:20);
    if(o===20)rows[3]={title:'Broken'};
    return Response.json({total:o===0?45:0,jobPostings:rows});};
  const kept=await collect(src,{fetcher:broken});
  assert.equal(kept.items.length,44);assert.equal(kept.partial,true);
  const windowed=await collect({...src},{fetcher:async(url,options)=>{const o=options.body.offset,rows=page(o,20);
    if(o===19)rows[5]={title:'Broken',externalPath:null};
    return Response.json({total:o===0?700:0,jobPostings:o>=60?[]:rows});},since:new Date(Date.now()-3*86_400_000).toISOString()});
  assert.equal(windowed.partial,true);assert.ok(windowed.items.length>=55);
  await assert.rejects(()=>collect(src,{fetcher:async()=>Response.json({total:2,jobPostings:[{title:'A'},{title:'B'}]})}),/unrecognized posting path/);
});
test('Workday details give the exact posting date and country; a posting can be read alone',async()=>{
  const {jobDetails,workdayPosting,postingIdentity}=await import('../src/sources.js');
  const src={...detectSource('https://visa.wd5.myworkdayjobs.com/en-US/Visa'),permitted:true};
  const url='https://visa.wd5.myworkdayjobs.com/en-US/Visa/job/Austin-TX/Software-Engineer_REF1';
  const seen=[];
  const fetcher=async(target)=>{seen.push(target);
    if(target.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /\n');
    return Response.json({jobPostingInfo:{title:'Software Engineer',jobDescription:'<p>Build APIs. 0-2 years of experience.</p>',location:'Austin, TX',
      startDate:'2026-11-20',jobReqId:'REF1',timeType:'Full time',jobRequisitionLocation:{country:{alpha2Code:'US'}}}});};
  const detail=await jobDetails({url,externalId:'REF1',title:'Software Engineer'},src,fetcher);
  assert.equal(seen[0],'https://visa.wd5.myworkdayjobs.com/wday/cxs/visa/Visa/job/Austin-TX/Software-Engineer_REF1');
  assert.equal(detail.postedAt,'2026-11-20T00:00:00Z');assert.deepEqual(detail.countries,['United States']);
  const lead=await workdayPosting(postingIdentity(url),{url,title:'Software Engineer',company:'Visa'},fetcher);
  assert.equal(lead.postedAt,'2026-11-20T00:00:00.000Z');assert.match(lead.jd,/Build APIs/);assert.equal(lead.official,true);
});
test('public dates are interpreted with provider-specific semantics',async()=>{
  const ashby=detectSource('https://jobs.ashbyhq.com/example');
  const uuid='a1b2c3d4-0000-4000-8000-0000000000c2';
  const json=Response.json({jobs:[
    {isListed:true,jobUrl:'https://jobs.ashbyhq.com/example/'+uuid,publishedAt:'2026-10-18T00:00:00Z',title:'Developer'},
    {isListed:false,jobUrl:'https://jobs.ashbyhq.com/example/'+uuid,title:'Unlisted'}
  ]});
  const {items}=await collect(ashby,{fetcher:async()=>json});
  assert.equal(items.length,1);assert.equal(items[0].postedAt,'2026-10-18T00:00:00.000Z');assert.equal(items[0].dateEvidence.kind,'Ashby.publishedAt');assert.equal(items[0].ageFloor,'2026-10-18T00:00:00.000Z');
  const careers=detectSource('https://careers.example.com/jobs');
  const row={title:'Developer',datePosted:'2026-10-18T00:00:00Z',url:'https://careers.example.com/jobs/1','@type':'JobPosting',description:'<p>Example</p>'};
  const page=new Response('<script type="application/ld+json">'+JSON.stringify(row)+'</script>');
  const data=await collect(careers,{fetcher:async()=>page});
  assert.equal(data.items[0].dateEvidence.kind,'JobPosting.datePosted');
  assert.ok(data.items[0].postedAt);
});

test('receipt classifier rejects generic, conditional, failed and untrusted confirmation text',async()=>{
  const { receiptSignature, RECEIPT_SELECTORS }=await import('../src/form-rules.js');
  const passed=['Application submitted','Application has been received','We received your application','Thank you for submitting your application',
    'Your application was submitted','Your application is complete','Thank you for applying','We submitted your application'];
  const rejected=['Thanks for visiting','Your application has not been submitted','Application submitted? An error submitting interrupted the process',
    'If you submit, your application is complete','Application submitted earlier. This application was saved as a draft application.',
    'Application was not received','Your application has been started','Please submit your application','Please review the application',
    'Close this window','Your application failed','Thank you for your interest','Your confirmation code is 1234','Unable to submit your application',
    'Scheduling confirmation','Expected application received status will appear after the form is sent'];
  const expectations=[];
  for(const [provider,selectors] of Object.entries(RECEIPT_SELECTORS)){
    const accepted=provider==='comeet'?['Your application has been submitted. Good luck!']:passed;
    for(const text of accepted) expectations.push([{provider,marker:selectors[0],text,finalVisible:false},true]);
    if(provider==='comeet') for(const text of passed) expectations.push([{provider,marker:selectors[0],text,finalVisible:false},false]);
    for(const text of rejected) expectations.push([{provider,marker:selectors[0],text,finalVisible:false},false]);
    for(const text of accepted.slice(0,5)) expectations.push([{provider,marker:selectors[0],text,finalVisible:true},false]);
    for(const text of accepted.slice(0,3)) expectations.push([{provider,marker:'.generic-banner',text,finalVisible:false},false]);
  }
  for(const [sample,wanted] of expectations) assert.equal(!!receiptSignature(sample),wanted,JSON.stringify(sample));
  assert.equal(expectations.length,155);
});

test('RSS and Atom tolerate optional fields and keep feed dates as syndication evidence',async()=>{
  const rss=detectSource('https://example.com/feed');
  const response=new Response(`<?xml version="1.0"?><rss version="2.0"><channel>
    <item><title>Registered Nurse</title><link>https://example.com/jobs/12</link><pubDate>Tue, 18 Oct 2026 11:00:00 GMT</pubDate></item>
    <item><title>Data Analyst</title><link>https://example.com/jobs/13</link><company>Example Org</company></item>
  </channel></rss>`);
  const {items}=await collect(rss,{fetcher:async()=>response});
  assert.equal(items.length,2);assert.equal(items[0].official,false);assert.equal(items[0].postedAt,null);
  assert.equal(items[0].company,'Unknown employer');assert.equal(items[1].company,'Example Org');
  const atom=new Response(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Designer</title>
    <link rel="self" href="https://example.com/api/12"/><link rel="alternate" href="https://example.com/jobs/25"/></entry></feed>`);
  assert.equal((await collect(rss,{fetcher:async()=>atom})).items[0].url,'https://example.com/jobs/25');
});

test('Workday respects an explicit robots directive before listing requests',async()=>{
  const {respectWorkdayRobots}=await import('../src/sources.js');
  const source={...detectSource('https://example.wd5.myworkdayjobs.com/Careers'),permitted:true};
  const fetcher=async url=>{
    assert.equal(url,source.origin+'/robots.txt');
    return new Response('User-agent: *\nDisallow: /wday/cxs/\nAllow: /Careers\n');
  };
  await assert.rejects(()=>respectWorkdayRobots(source,fetcher),/disallows/);
  await respectWorkdayRobots(source,async()=>new Response('User-agent: *\nDisallow: /private\n'));
});

test('a truncated RSS document cannot replace a complete snapshot',async()=>{
  const source=detectSource('https://example.com/feed');
  await assert.rejects(()=>collect(source,{fetcher:async()=>new Response('<rss><channel><item><title>Partial</title><link>https://example.com/jobs/1</link></item>')}),/incomplete/);
});

test('saved profile values stay plain and only explicit work details fill guarded controls',async()=>{
  const {distinctValues,structuredValue}=await import('../src/domain.js');
  const {ANSWER_PRESETS, createFillPlan, fieldQuestion, criticalField}=await import('../src/form-rules.js');
  assert.equal(structuredValue('[{"interestingType":"INDUSTRY","_delete":true}]'),true);
  assert.deepEqual(distinctValues('[{"interestingType":"INDUSTRY"},{"id":"2"}]'),[]);
  assert.deepEqual(distinctValues('Python,PyTorch,python,C++,C#'),['Python','PyTorch','C++','C#']);
  assert.equal(new Set(ANSWER_PRESETS.map(preset=>fieldQuestion(preset.question))).size,ANSWER_PRESETS.length);
  assert.ok(criticalField('Do you identify as LGBTQ+?'));
  assert.equal(fieldQuestion('Are you a U.S. citizen?'),fieldQuestion('Are you a citizen of the United States?'));
  assert.notEqual(fieldQuestion('Are you authorized to work?'),fieldQuestion('Are you authorized to work in the United States?'));
  const group={kind:'experience',index:0};
  const fields=[
    {id:'work',type:'checkbox',group,label:'I currently work here'},
    {id:'end',type:'date',group,label:'End date'},
    {id:'skills',type:'skill-picker',label:'Skills',filled:true},
    {id:'notmine',type:'email',label:"Recruiter's email",name:'email',autocomplete:'email'},
    {id:'industry',type:'text',label:'Preferred industries',name:'company',autocomplete:'organization'},
    {id:'lgbtq',type:'text',label:'Do you identify as LGBTQ+?'},
    {id:'us',type:'radio',label:'Are you a U.S. citizen?'}
  ];
  const profile={experience:[{current:true,end:'2026-02-13'}],skills:['Python','C++'],email:'fixture@example.invalid',currentEmployer:'Example'};
  const answers=[{verified:true,type:'any',scope:'global',questionKey:fieldQuestion('Are you a citizen of the United States?'),value:'Yes'}];
  const plan=createFillPlan(fields,{profile,answers});
  assert.deepEqual(plan.map(item=>item.id),['work','skills','us']);
  assert.deepEqual(plan[1].skills,['Python','C++']);
});

test('US search scope applies alongside experience, region and USD pay filters',()=>{
  const preferences={seniority:['Mid-Senior level'],workMode:['On-site'],locations:['Illinois']};
  const match={title:'Software Engineer',seniority:'Senior',workMode:'Onsite',location:'Chicago',locationDetails:'Chicago, Illinois',
    countries:['United States'],locationCertain:true};
  assert.ok(preferenceDecision(match,preferences).eligible);
  assert.deepEqual(preferenceDecision({...match,countries:['Canada']},preferences).reasons,['Outside the United States']);
  const pay=(salary)=>preferenceDecision({...match,salary},{minimumPay:100_000,currency:'CAD'});
  assert.deepEqual(pay({currency:'USD',max:90_000,period:'year'}).reasons,['Compensation below minimum']);
  for(const currency of ['CAD',undefined]) assert.deepEqual(pay({currency,max:90_000,period:'year'}).unknown,['Compensation']);
  const uncertain=preferenceDecision({title:'Software Engineer'},preferences);
  assert.ok(uncertain.eligible);assert.ok(uncertain.unknown.includes('Country'));
  assert.equal(preferenceDecision({title:'Engineer'},{strictUnknown:true}).eligible,false);
});

test('target roles use aliases without admitting unrelated one-word overlaps',()=>{
  const preferences={titles:['Software Engineer','Machine Learning Engineer','AI Engineer']};
  assert.ok(preferenceDecision({title:'Senior Backend Engineer',location:'Mountain View, CA, USA'},preferences).eligible);
  for (const title of ['Diagnostics Engineer','AI Enablement Lead','Data Scientist']) {
    assert.ok(!preferenceDecision({title,location:'Mountain View, CA, USA'},preferences).eligible,title);
  }
  assert.ok(!preferenceDecision({title:'Backend Engineer',location:'Tokyo, Japan'},preferences).eligible);
  // "Remote" beside Tokyo does not hide that the role is in Japan.
  assert.ok(!preferenceDecision({title:'Backend Engineer',location:'Tokyo, Japan; Remote'},preferences).eligible);
  assert.ok(preferenceDecision({title:'Backend Engineer',location:'Remote'},preferences).unknown.includes('Country'));
  assert.ok(preferenceDecision({title:'AI Engineer',location:'Tokyo, Japan; Mountain View, CA, U.S.'},preferences).eligible);
});

test('current education fills enrollment and month controls without inventing a day',async()=>{
  const {createFillPlan}=await import('../src/form-rules.js');
  const group={kind:'education',index:0};
  const fields=[
    {id:'current',type:'checkbox',group,label:'I currently study here'},
    {id:'month',type:'month',group,label:'Start month'},
    {id:'day',type:'date',group,label:'Start date'},
    {id:'end',type:'month',group,label:'End date'}
  ];
  const plan=createFillPlan(fields,{profile:{education:[{current:true,start:'2024-09',end:'2026-08'}]}});
  assert.deepEqual(plan.map(({id,value})=>[id,value]),[['current','true'],['month','2024-09']]);
});

test('stats windows group applications by local submission date',async()=>{
  const {statsPeriod,analyze}=await import('../src/stats.js');
  const local=(m,d)=>new Date(2026,m,d,12).toISOString();
  const apps=[{id:'week',appliedAt:local(10,25),status:'Interview'},{id:'month',appliedAt:local(10,2),status:'Offer'},
    {id:'year',appliedAt:local(2,1),status:'Rejected'},{id:'draft',status:'Preparing'}];
  for(const [period,total] of Object.entries({week:1,month:2,year:3,all:3})) {
    const summary=analyze({applications:apps,events:[],range:statsPeriod(period,new Date(2026,10,25,13))});
    assert.equal(summary.overall.applications,total,period);
    assert.equal(summary.drafts,1);
  }
});

test('age evidence hides backlog, reposts and undated jobs while new evidence stays visible',async()=>{
  const {earliest,levelOf,minYears,usPlace}=await import('../src/domain.js');
  const {workdayAgeFloor}=await import('../src/sources.js');
  const at=Date.parse('2026-11-20T12:00:00Z');
  const base={active:true,official:true,firstSeenAt:'2026-11-20T11:00:00Z'};
  assert.equal(freshness({...base,postedAt:'2025-03-01T00:00:00Z'},24,at),'older');
  assert.equal(freshness({...base,ageFloor:'2026-10-01T00:00:00Z'},24,at),'older');
  assert.equal(freshness({...base,firstSeenAt:'2026-11-17T00:00:00Z'},24,at),'older');
  assert.equal(freshness({...base},24,at),'unknown');
  assert.equal(freshness({...base,lastAbsentAt:'2026-11-20T10:50:00Z',repost:true},24,at),'older');
  assert.equal(freshness({...base,lastAbsentAt:'2026-11-20T10:50:00Z'},24,at),'detected');
  assert.equal(workdayAgeFloor('Posted 30+ Days Ago',at),new Date(at-30*86400000).toISOString());
  assert.equal(workdayAgeFloor('Posted Today',at),null);
  assert.equal(earliest(null,'2026-01-02T00:00:00Z','2025-01-02T00:00:00Z'),'2025-01-02T00:00:00Z');
  assert.deepEqual(['Senior Software Engineer','Software Engineer II','Engineering Manager','Product Manager','New Grad Software Engineer','Staff Accountant','Software Engineering Intern']
    .map(title=>levelOf(title)),['Senior','Mid','Manager','','Entry','','Intern']);
  assert.equal(levelOf('Software Engineer','You have 5+ years of professional experience.'),'Senior');
  assert.equal(minYears('3-5 years of relevant industry experience; 7 years preferred experience'),3);
  assert.equal(usPlace('San Francisco, CA'),'us');
  assert.equal(usPlace('London'),'non-us');
  assert.equal(usPlace('Remote - US'),'us');
  assert.equal(usPlace('Remote'),'unknown');
  const p={titles:['Software Engineer'],seniority:['Entry level'],maxYears:2};
  assert.ok(!preferenceDecision({title:'Software Engineer',location:'London'},p).eligible);
  assert.ok(!preferenceDecision({title:'Senior Software Engineer',seniority:'Senior',location:'Austin, TX'},p).eligible);
  assert.ok(!preferenceDecision({title:'Software Engineer',minYears:5,location:'Austin, TX'},p).eligible);
  const shown=preferenceDecision({title:'Backend Engineer',location:'Austin, TX'},p);
  assert.ok(shown.eligible);assert.equal(shown.matched,'backend engineer');assert.deepEqual(shown.unknown,['Level']);
});
test('ATS listings carry original timestamps and Lever countries',async()=>{
  const gh=detectSource('https://job-boards.greenhouse.io/example');
  const g=await collect(gh,{fetcher:async()=>Response.json({jobs:[{id:5,internal_job_id:1,title:'Engineer',absolute_url:'https://job-boards.greenhouse.io/example/jobs/5',
    updated_at:'2026-11-19T10:00:00-05:00',first_published:'2024-01-02T10:00:00-05:00'}]})});
  assert.equal(g.items[0].postedAt,'2024-01-02T15:00:00.000Z');
  const lever=detectSource('https://jobs.lever.co/example');
  const id='a1b2c3d4-0000-4000-8000-0000000000c2';
  const l=await collect(lever,{fetcher:async()=>Response.json([{id,text:'Engineer',createdAt:Date.parse('2026-11-01T00:00:00Z'),country:'SG',hostedUrl:'https://jobs.lever.co/example/'+id}])});
  assert.equal(l.items[0].postedAt,'2026-11-01T00:00:00.000Z');assert.deepEqual(l.items[0].countries,['Singapore']);
});

test('options match through synonyms and prefixes and never guess between two',async()=>{
  const {pickOption,requiredLabel,cleanLabel,learnable}=await import('../src/form-rules.js');
  const {sourceFromReferrer}=await import('../src/tracker.js');
  const pick=(options,value)=>options[pickOption(options,value)];
  assert.equal(pick(['Canada','United States of America'],'United States'),'United States of America');
  assert.equal(pick(['Colorado','California'],'CA'),'California');
  assert.equal(pick(['Yes, I am authorized','No, I am not'],'Yes'),'Yes, I am authorized');
  assert.equal(pick(['Master of Science','Bachelor of Science'],"Bachelor's"),'Bachelor of Science');
  assert.equal(pick(['+44 United Kingdom','+1 United States'],'United States'),'+1 United States');
  assert.equal(pickOption(['Yes - full time','Yes - part time','No'],'Yes'),-1);
  assert.equal(pickOption(['Engineering','Engineering Management'],'Engineering Man'),-1);
  assert.ok(requiredLabel('Email ✱')&&requiredLabel('Phone (required)')&&!requiredLabel('Website'));
  assert.equal(cleanLabel('First Name *'),'First Name');
  assert.ok(learnable({label:'How did you hear about us?',value:'A friend',type:'text'}));
  assert.ok(!learnable({label:'Email',value:'a@example.invalid',type:'email'}));
  assert.ok(!learnable({label:'How did you hear about us?',value:'x',type:'text',byMeshJob:true}));
  assert.equal(sourceFromReferrer('https://www.linkedin.com/jobs/view/1','https://job-boards.greenhouse.io/x/jobs/1'),'LinkedIn');
  assert.equal(sourceFromReferrer('https://job-boards.greenhouse.io/x','https://job-boards.greenhouse.io/x/jobs/1'),'');
  assert.equal(sourceFromReferrer('https://careers.example.com/jobs','https://www.example.com/apply'),'');
  assert.equal(sourceFromReferrer('',''),'');
});

test('SmartRecruiters and Workable boards list complete snapshots with dates',async()=>{
  const sr=detectSource('https://jobs.smartrecruiters.com/Example');
  const listing=await collect(sr,{fetcher:async url=>{
    assert.match(url,/limit=100&offset=0$/);
    return Response.json({totalFound:1,content:[{id:'744000000000001',name:'Data Analyst',releasedDate:'2026-11-20T10:00:00.000Z',company:{name:'Example Co'},
      location:{city:'Austin',region:'TX',country:'us'},typeOfEmployment:{label:'Full-time'}}]});
  }});
  assert.equal(listing.items[0].postedAt,'2026-11-20T10:00:00.000Z');assert.deepEqual(listing.items[0].countries,['United States']);
  assert.equal(listing.items[0].url,'https://jobs.smartrecruiters.com/Example/744000000000001');
  const wk=detectSource('https://apply.workable.com/example/');
  const asked=[];
  const jobs=await collect(wk,{fetcher:async (url,options)=>{
    asked.push([url,options.method??'GET']);
    return Response.json({name:'Example',jobs:[{shortcode:'AAAAAA11',title:'Engineer',published_on:'2026-01-01',employment_type:'Full-time',telecommuting:false,
        city:'Paris',state:'',country:'France',locations:[{country:'France',city:'Paris',region:'Île-de-France',hidden:false}]},
      {shortcode:'BBBBBB22',title:'Designer',published_on:'2026-01-02',telecommuting:true,country:'Germany',locations:[]},
      {shortcode:'AAAAAA11',title:'Engineer',published_on:'2026-01-01',locations:[{country:'Spain',city:'Madrid',hidden:false}]}]});
  }});
  // One GET to the public widget API, not the paged search API that blocks an address.
  assert.deepEqual(asked,[['https://apply.workable.com/api/v1/widget/accounts/example','GET']]);assert.equal(jobs.items.length,2);
  assert.equal(jobs.items[0].postedAt,null);assert.equal(jobs.items[0].ageFloor,'2026-01-02T00:00:00.000Z');
  assert.equal(jobs.items[0].location,'Paris, Île-de-France, France');assert.deepEqual(jobs.items[1].countries,['Germany']);
  assert.deepEqual(jobs.items[0].countries,['France','Spain'],'a job listed once per location is one row');
  assert.equal(jobs.items[1].workMode,'Remote');assert.equal(jobs.items[0].url,'https://apply.workable.com/example/j/AAAAAA11');
  const {jobDetails}=await import('../src/sources.js');
  const detail=await jobDetails(jobs.items[0],wk,async url=>{
    assert.equal(url,'https://apply.workable.com/api/v2/accounts/example/jobs/AAAAAA11');
    return Response.json({shortcode:'AAAAAA11',description:'<p>Build APIs.</p>',requirements:'<ul><li>3+ years of experience</li></ul>',benefits:''});
  });
  assert.equal(detail.jd,'Build APIs.\n3+ years of experience');
});

test('aggregated JSON lists cover many employers with listed dates and sponsorship',async()=>{
  const {boardCandidates}=await import('../src/sources.js');
  const src={...detectSource('https://github.com/SimplifyJobs/New-Grad-Positions/blob/dev/.github/scripts/listings.json'),name:'SimplifyJobs New Grad'};
  assert.equal(src.endpoint,'https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json');
  const now=Math.floor(Date.now()/1000);
  const body=JSON.stringify([
    {company_name:'Rillet',title:'Software Engineer, New Grad',url:'https://jobs.ashbyhq.com/rillet/a1b2c3d4-0000-4000-8000-0000000000c2',locations:"['San Francisco, CA', 'NYC']",date_posted:now-3600,active:true,is_visible:true,sponsorship:'Offers Sponsorship'},
    {company_name:'Old Co',title:'Software Engineer',url:'https://job-boards.greenhouse.io/oldco/jobs/77',locations:['Austin, TX'],date_posted:now-40*86400,active:true,sponsorship:'U.S. Citizenship is Required'},
    {company_name:'Closed Co',title:'Engineer',url:'https://jobs.lever.co/closed/a1b2c3d4-0000-4000-8000-0000000000c3',active:false}
  ]);
  const {items}=await collect(src,{fetcher:async()=>new Response(body)});
  assert.equal(items.length,2);
  assert.equal(items[0].location,'San Francisco, CA · NYC');assert.equal(items[0].sponsorship.status,'Likely');assert.equal(items[0].official,false);
  assert.equal(freshness({...items[0],active:true,firstSeenAt:new Date().toISOString()},24),'detected');
  assert.equal(freshness({...items[1],active:true,firstSeenAt:new Date().toISOString()},24),'older');
  assert.equal(items[1].sponsorship.status,'Not Supported');
  assert.ok(!preferenceDecision(items[1],{titles:['Software Engineer'],sponsorship:'Required'}).eligible);
  const urls=boardCandidates('Scale AI');
  assert.ok(urls.includes('https://jobs.ashbyhq.com/scaleai')&&urls.includes('https://job-boards.greenhouse.io/scale-ai')&&urls.includes('https://jobs.smartrecruiters.com/ScaleAI'));
  assert.deepEqual(boardCandidates('  '),[]);
});

test('Hacker News hiring threads list startups with links and listed dates',async()=>{
  const src=detectSource('https://news.ycombinator.com/whoishiring');
  assert.equal(src.provider,'hn');assert.equal(src.origin,'https://hn.algolia.com');
  const now=Math.floor(Date.now()/1000);
  const thread={id:42,children:[
    {id:1,created_at_i:now-600,text:'Acme AI | Founding ML Engineer | San Francisco, CA | ONSITE | Full-time, $180k<p>We build agents. Apply: <a href="https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;acme-ai">https://jobs.ashbyhq.com/acme-ai</a>'},
    {id:2,created_at_i:now-600,text:'No link here | Engineer | Remote'},
    {id:3,created_at_i:now-40*86400,text:'Old Co | Software Engineer | REMOTE (US)<p><a href="https:&#x2F;&#x2F;old.example&#x2F;careers">careers</a>'}
  ]};
  const {items}=await collect(src,{fetcher:async url=>url.includes('/items/42')?Response.json(thread):Response.json({hits:[{objectID:'7',title:'Ask HN: Who wants to be hired?'},{objectID:'42',title:'Ask HN: Who is hiring? (November 2026)'}]})});
  assert.equal(items.length,2);
  assert.deepEqual([items[0].company,items[0].title,items[0].location,items[0].workMode,items[0].url],['Acme AI','Founding ML Engineer','San Francisco, CA','On-site','https://jobs.ashbyhq.com/acme-ai']);
  assert.equal(freshness({...items[0],active:true,firstSeenAt:new Date().toISOString()},24),'detected');
  assert.equal(freshness({...items[1],active:true,firstSeenAt:new Date().toISOString()},24),'older');
});

test('standard EEO answers map to each form’s wording, including broader race groups',async()=>{
  const {pickOption,ANSWER_PRESETS,fieldQuestion,createFillPlan}=await import('../src/form-rules.js');
  const pick=(options,value)=>options[pickOption(options,value)];
  assert.ok(ANSWER_PRESETS.every(preset=>preset.countries||preset.choices?.length||preset.text||preset.date),'every preset declares an answer control');
  assert.equal(pick(['Asian','White','Black or African American'],'East Asian'),'Asian');
  assert.equal(pick(['East Asian','South Asian','Asian'],'East Asian'),'East Asian');
  assert.equal(pick(['Asian (Not Hispanic or Latino)','White (Not Hispanic or Latino)'],'Asian'),'Asian (Not Hispanic or Latino)');
  assert.equal(pick(['I am not a protected veteran','I identify as one or more of the classifications of protected veteran',"I don't wish to answer"],'No'),'I am not a protected veteran');
  assert.equal(pick(['Yes, I have a disability','No, I do not have a disability and have not had one in the past','I do not want to answer'],'Prefer not to answer'),'I do not want to answer');
  assert.equal(pick(['Man','Woman','Non-binary'],'Male'),'Man');
  assert.equal(pick(['Hispanic/Latino','Not Hispanic/Latino'],'Hispanic or Latino'),'Hispanic/Latino');
  assert.equal(fieldQuestion('Race/Ethnicity'),fieldQuestion('How would you identify your race?'));
  assert.equal(fieldQuestion('Veteran Status'),fieldQuestion('Are you a veteran?'));
  const answers=[{verified:true,scope:'global',type:'any',questionKey:fieldQuestion('How would you identify your race?'),value:'East Asian'}];
  assert.deepEqual(createFillPlan([{id:'r',label:'Race',type:'select',critical:true}],{answers}).map(row=>row.value),['East Asian']);
});
test('single-school forms get the first education entry and an unlisted school becomes Other plus its name',async()=>{
  const {createFillPlan}=await import('../src/form-rules.js');
  const profile={email:'a@example.invalid',education:[{school:'Zhejiang University',degree:"Bachelor's",field:'Computer Science',end:'2026-06'}]};
  const fields=[{id:'s',label:'School',type:'combobox'},{id:'d',label:'Degree',type:'select'},{id:'m',label:'Discipline',type:'select'},
    {id:'g',label:'Graduation year',type:'text'},{id:'o',label:'If other, please specify',type:'text'}];
  const first=createFillPlan(fields,{profile});
  assert.deepEqual(first.map(row=>[row.id,row.value,row.fallback]),[['s','Zhejiang University','Other'],['d',"Bachelor's",undefined],['m','Computer Science',undefined],['g','2026',undefined]]);
  assert.deepEqual(createFillPlan([fields[4]],{profile,otherSchool:true}).map(row=>row.value),['Zhejiang University']);
});

test('Workday education takes equivalent labels and preserves distinctions between degrees and majors',async()=>{
  const {pickWorkdayDegree,pickWorkdayStudy}=await import('../src/form-rules.js');
  const options=['Select One','Bachelor of Arts (B.A.)','Bachelor of Science (B.S.)','Master of Arts (M.A.)',
    'Master of Science (M.S.)','Master of Business Administration (MBA)','Other'];
  assert.equal(pickWorkdayDegree(options,'Master of Science'),4);
  assert.equal(pickWorkdayDegree(options,'M.Sc.'),4);
  assert.equal(pickWorkdayDegree(options,'Master of Engineering'),6);
  assert.equal(pickWorkdayDegree(options,'Bachelor of Engineering',false),-1);
  assert.equal(pickWorkdayDegree(['BEng','Bachelor of Engineering (B.E.)','Other'],'Bachelor of Engineering'),-1);
  assert.equal(pickWorkdayDegree(["Master's Degree",'Other'],'Master of Engineering'),0);
  assert.equal(pickWorkdayDegree(['Doctor of Philosophy (PhD)','Other'],'Doctorate'),0);
  assert.equal(pickWorkdayDegree(['Doctor of Philosophy (PhD)','Other'],'PhD'),0);
  assert.equal(pickWorkdayStudy(['Mechanical Engineering','Mechanics, Engineering'],'Engineering Mechanics'),1);
  assert.equal(pickWorkdayStudy(['Mechanical Engineering','Engineering Mechanics'],'Mechanics'),-1);
  assert.equal(pickWorkdayStudy(['Computer Science','Computer Science Technology'],'Computer Science'),0);
});

test('a saved state name fills a code-only state box with its code',async()=>{
  const {createFillPlan,regionCode}=await import('../src/form-rules.js');
  const profile={region:'Wisconsin'};
  const plan=fields=>createFillPlan(fields,{profile}).map(item=>item.value);
  assert.deepEqual(plan([{id:'a',label:'State',type:'text'}]),['Wisconsin']);
  assert.deepEqual(plan([{id:'b',label:'State',type:'text',maxLength:2}]),['WI']);
  assert.deepEqual(plan([{id:'c',label:'State (2-letter abbreviation)',type:'text'}]),['WI']);
  assert.deepEqual(plan([{id:'d',label:'State code',type:'text'}]),['WI']);
  assert.deepEqual(plan([{id:'e',label:'State',type:'select',options:['WI','MN']}]),['Wisconsin']);
  assert.deepEqual(createFillPlan([{id:'f',label:'State',type:'text',maxLength:2}],{profile:{region:'Bavaria'}}),[]);
  assert.equal(regionCode('new york'),'NY');assert.equal(regionCode('WI'),'WI');
  const {pickOption}=await import('../src/form-rules.js');
  assert.equal(pickOption(['MN','WI'],'Wisconsin'),1);assert.equal(pickOption(['Minnesota','Wisconsin'],'WI'),1);
});
test('early-career titles keep their level, technical staff is not Staff+, and software title variants match',async()=>{
  const {levelOf,titleMatch,yearsLevel}=await import('../src/domain.js');
  assert.equal(levelOf('Member of Technical Staff, New Grad'),'Entry');
  assert.equal(levelOf('Member of Technical Staff'),'');
  assert.equal(levelOf('AI Fellow - Member of Technical Staff'),'');
  assert.equal(levelOf('Entry Level & Senior Software Engineer'),'Entry');
  assert.equal(levelOf('Staff Software Engineer'),'Staff+');
  assert.equal(levelOf('Staff Nurse'),'');
  assert.equal(yearsLevel(2),'Mid');assert.equal(yearsLevel(0),'Entry');assert.equal(yearsLevel(null),'');
  // Junior and its variants are Entry; years in the title decide before a bare number does.
  for (const title of ['Junior Software Engineer','Jr. Software Engineer','Software Engineer, Junior','Trainee Developer','Software Engineer, Early in Career',
    'Campus Hire Software Engineer','Software Engineer Level 1','Associate Consultant','Software Engineer (0-2 years)','Machine Learning Engineer Graduate - Lead Ads'])
    assert.equal(levelOf(title),'Entry',title);
  assert.equal(levelOf('Senior Engineer (5+ years)'),'Senior');
  assert.equal(levelOf('Engineering Manager (8+ years)'),'Manager');
  assert.equal(levelOf('Senior Graduate Recruiter'),'Senior');
  assert.equal(levelOf('Associate, Investment Banking'),'');
  // A posting open to several levels keeps them as a range; a wanted level anywhere in it matches.
  for(const [title,range] of [['Senior/Staff Software Engineer','Senior–Staff+'],['Software Engineer, Senior or Staff','Senior–Staff+'],['Software Engineer II/III','Mid–Senior'],
    ['Software Engineer (L4-L6)','Mid–Staff+'],['Senior+ Software Engineer','Senior–Staff+'],['Mid-Senior Backend Engineer','Mid–Senior'],['Senior Staff Engineer','Staff+'],
    ['Senior Software Engineer, AI/ML','Senior'],['Staff / Principal Engineer','Staff+'],['L2/L3 Support Engineer','']]) assert.equal(levelOf(title),range,title);
  assert.equal(levelOf('Member of Technical Staff','We are open to senior or staff level candidates.'),'Senior–Staff+');
  assert.equal(levelOf('Senior Software Engineer','This role can be leveled at senior or staff level.'),'Senior–Staff+');
  assert.equal(levelOf('Member of Technical Staff','You will work with senior and staff engineers.'),'');
  const {appliedLevel,normalizeLevels,widerLevel}=await import('../src/preferences.js');
  assert.deepEqual(normalizeLevels('Mid–Staff+'),['Mid','Senior','Staff+']);
  assert.equal(appliedLevel('Senior–Staff+',['Mid','Senior']),'Senior');
  assert.equal(appliedLevel('Senior–Staff+',['Senior','Staff+']),'Senior–Staff+');
  assert.equal(appliedLevel('Senior',['Mid']),'Senior');
  assert.equal(widerLevel('Staff+','Senior–Staff+'),'Senior–Staff+');assert.equal(widerLevel('Entry','Senior–Staff+'),'Entry');assert.equal(widerLevel('','Mid'),'Mid');
  const wantSenior={...DEFAULTS.preferences,titles:['Software Engineer'],seniority:['Senior']};
  assert.ok(preferenceDecision({title:'Software Engineer',seniority:'Senior–Staff+'},wantSenior).eligible);
  assert.ok(!preferenceDecision({title:'Software Engineer',seniority:'Staff+'},wantSenior).eligible);
  const swe={titles:['Software Engineer']};
  for(const title of ['Full Stack Developer','Web Developer','Member of Technical Staff','Software Privacy Engineer','Software Applications Engineer','Product Engineer'])
    assert.notEqual(titleMatch(title,swe),null,title);
  for(const title of ['Account Executive','Software Sales Manager','Mechanical Engineer']) assert.equal(titleMatch(title,swe),null,title);
});
test('new-grad and internship lists give each row a level unless the title states one',async()=>{
  const {listingRows}=await import('../src/sources.js');
  const grad=detectSource('https://github.com/SimplifyJobs/New-Grad-Positions/blob/dev/.github/scripts/listings.json');
  const intern=detectSource('https://github.com/SimplifyJobs/Summer2027-Internships/blob/dev/.github/scripts/listings.json');
  const data=JSON.stringify([
    {title:'Software Engineer',company_name:'Acme',url:'https://job-boards.greenhouse.io/acme/jobs/1',active:true,locations:['NYC'],date_posted:1},
    {title:'Senior Software Engineer',company_name:'Acme',url:'https://job-boards.greenhouse.io/acme/jobs/2',active:true,locations:['NYC'],date_posted:1}]);
  assert.deepEqual(listingRows(data,grad).map(row=>row.seniority),['Entry','Senior']);
  assert.deepEqual(listingRows(data,intern).map(row=>row.seniority),['Intern','Senior']);
});
test('an Ashby board with its posting API turned off is read from the hosted page and posting JSON-LD',async()=>{
  const {jobDetails,SourceError}=await import('../src/sources.js');
  const src=detectSource('https://jobs.ashbyhq.com/evenup');
  const id='a1b2c3d4-0000-4000-8000-000000000102';
  const board='<script>window.__appData = {"jobBoard":{"jobPostings":[{"id":"'+id+'","title":"Backend Engineer, Cases \\"Product\\"","locationName":"San Francisco","workplaceType":"Hybrid","employmentType":"FullTime","secondaryLocations":[{"locationName":"New York"}]}]}};</script>';
  const posting='<script type="application/ld+json">{"@type":"JobPosting","title":"Backend Engineer","datePosted":"2026-10-27","description":"<p>Build case tooling.</p>","jobLocation":{"address":{"addressCountry":"US"}}}</script>';
  const fetcher=async url=>{
    if(url.startsWith('https://api.ashbyhq.com/')) throw new SourceError('Source returned HTTP 404',404);
    return new Response(url.endsWith('/'+id)?posting:board);
  };
  const result=await collect(src,{fetcher});
  assert.equal(result.items.length,1);
  const [item]=result.items;
  assert.equal(item.title,'Backend Engineer, Cases "Product"');assert.equal(item.location,'San Francisco · New York');
  assert.equal(item.key,'ashby:evenup::'+id);assert.equal(item.official,true);assert.equal(item.workMode,'Hybrid');
  const detail=await jobDetails(item,src,fetcher);
  assert.match(detail.jd,/Build case tooling/);assert.equal(detail.ageFloor,'2026-10-27T00:00:00Z');assert.deepEqual(detail.countries,['United States']);
  // Other errors are not hidden by the fallback.
  await assert.rejects(()=>collect(src,{fetcher:async()=>{throw new SourceError('Source returned HTTP 500',500);}}),/500/);
});
test('remote roles written as "Remote in <country>" resolve to that country',async()=>{
  const {usPlace}=await import('../src/domain.js');
  assert.equal(usPlace('Remote in Canada'),'non-us');
  assert.equal(usPlace('Remote in USA'),'us');
  assert.equal(usPlace('Remote'),'unknown');
  assert.equal(preferenceDecision({title:'Software Engineer',location:'Remote in Canada'},{titles:['Software Engineer']}).eligible,false);
});
test('AI, data and research roles stay apart where they differ, and inverted titles match their role',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Forward Deployed Engineer','Forward Deployed Software Engineer - NYC');yes('Forward Deployed Engineer','Software Engineer, Forward Deployed, AI Solutions');
  no('Forward Deployed Engineer','Sr. Solutions Engineer');
  yes('Machine Learning Engineer','ML Infrastructure Engineer New Grad');yes('AI Engineer','Machine Learning Compiler Engineer - Machine Learning Engineering');
  yes('Research Scientist','AI Applied Scientist');no('Research Scientist','Senior Data Scientist');
  yes('Data Scientist','Applied Scientist');no('Data Scientist','Research Scientist');no('Data Scientist','Quantitative Researcher');
  yes('Data Engineer','Analytics Engineer');yes('Data Engineer','Data Platform Engineering');
  yes('Analytics Manager','Senior Manager, Analytics (Payments)');yes('Data Science Manager','Manager, Data Science - Forecasting');
  no('Product Manager','Program Manager, Commercial Solutions (Product Integration)');no('Product Manager','Technical Program Manager, Applied API & Product');
});
test('quant roles: "Quant" reads as "Quantitative", trading titles join their role, and roles stay apart',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Quantitative Researcher','Quant Research - Quantitative Associate Programme');
  yes('Quantitative Researcher','Algorithm Developer (Quant Research & Trading) – 2027 Grads');
  yes('Quant Researcher','Quantitative Research New Grad - PhD Graduate');
  yes('Quantitative Trader','Junior Trader');yes('Quantitative Trader','Graduate Quantitative Systematic Trader');yes('Quantitative Trader','Trading Associate');
  yes('Quantitative Developer','Graduate Quant Developer');yes('Quantitative Developer','Options Trading Systems Engineer');
  yes('Quantitative Analyst','Quant Analyst, Risk');
  no('Quantitative Researcher','Junior Trader');no('Quantitative Trader','Graduate Quant Developer');no('Quantitative Developer','Quantitative Researcher');
});
test('data science roles: one-way members widen a search without pulling neighbours into narrower ones',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Data Scientist','Applied Scientist Intern');yes('Research Scientist','Senior Machine Learning Scientist');
  no('Applied Scientist','Senior Data Scientist');no('Applied Scientist','Research Scientist, Post-Training');
  yes('Applied Scientist','Applied ML Scientist');yes('Machine Learning Scientist','ML Scientist - Retrieval & RAG');
  yes('Data Analyst','Junior Business Intelligence Analyst');no('Data Analyst','Business Systems Analyst');
  yes('Analytics Manager','Analytics Lead, Growth Strategy & Analytics');yes('Analytics Manager','Data Science Manager, Risk');
  yes('Statistician','PhD Graduate - Statistics and Data Science');yes('Biostatistician','Statistical Programmer II');
  yes('Product Analyst','Product Data Scientist - Youth, Families and Learning');no('Product Analyst','Senior Data Scientist');
});
test('hardware engineering roles match their subsystem titles and stay apart',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Mechanical Engineer','Mechanical Design Engineer, Battery Pack');yes('Electrical Engineer','SRAM Circuit Design Engineer New Grad');
  yes('Hardware Engineer','ASIC Design Engineer');yes('Hardware Engineer','Staff Engineer - ASICS Engineering');
  yes('Embedded Engineer','Firmware Engineer, RTOS, Consumer Devices');yes('Aerospace Engineer','GNC Engineer, ADCS (Starlink)');
  yes('Aerospace Engineer','Electric Propulsion Engineer, Mechanical');yes('Robotics Engineer','Robotics Systems Engineer');
  yes('Manufacturing Engineer','Industrial Engineer, Warehouse & Manufacturing');yes('Process Engineer','Senior Process Development Engineer');
  yes('Process Engineer','PECVD Process Engineer, Solar Cells');no('Process Engineer','Production Operator');
  yes('Test Engineer','SoC Design Verification Engineer');yes('Hardware Engineer','Chip Verification Engineer');
  no('Electrical Engineer','Electrical Designer');no('Electrical Engineer','Electrician');
  yes('Quality Engineer','Supplier Quality Engineer');no('Quality Engineer','Quality Control Inspector');
  // Systems engineering in hardware companies is not software engineering.
  no('Software Engineer','Avionics Systems Engineer (Falcon & Dragon)');yes('Software Engineer','Embedded Software Engineer');
  no('Mechanical Engineer','Electrical Engineer');no('Hardware Engineer','Mechanical Design Engineer');
});
test('solutions engineering includes customer-facing engineers and architects',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Sales Engineer','Senior Technical Solutions Engineer');yes('Sales Engineer','Pre-Sales Solutions Architect, Money Management');
  yes('Solutions Architect','Customer Engineer, Cloud');yes('Customer Engineer','Solutions Engineer, Infrastructure');
  no('Solutions Architect','Project Architect');no('Sales Engineer','Pre-Sales Account Executive');
  no('Sales Engineer','Software Sales Manager');no('Software Engineer','Software Sales Manager');
  no('Software Engineer','Account Executive');
});
test('retired care, legal and education groups still accept the typed phrase',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Registered Nurse','Registered Nurse');yes('Registered Nurse','Senior Registered Nurse - Oncology');
  no('Registered Nurse','Staff RN');no('Registered Nurse','Oncology Nurse Care Manager, Adult');
  no('Physician Assistant','Bilingual PA-C');no('Nurse Practitioner','Bilingual NP, Primary Care');
  no('Attorney','Privacy Counsel, Americas');no('Teacher','Teaching Fellow, Math');
});
test('a Greenhouse posting linked over HTTP uses its Greenhouse page, and one malformed posting does not fail the board',async()=>{
  const src=detectSource('https://job-boards.greenhouse.io/onemedical');
  const listing=jobs=>async()=>Response.json({jobs,meta:{total:jobs.length}});
  const result=await collect(src,{fetcher:listing([
    {id:9000127,title:'Certified Medical Assistant',absolute_url:'http://www.onemedical.com/careers/all-departments/9000127?gh_jid=9000127',location:{name:'Darien'}},
    {id:9000128,title:'',absolute_url:'https://job-boards.greenhouse.io/onemedical/jobs/9000128',location:{name:'Seattle'}}])});
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].url,'https://job-boards.greenhouse.io/onemedical/jobs/9000127');assert.equal(result.items[0].key,'greenhouse:onemedical::9000127');
  await assert.rejects(()=>collect(src,{fetcher:listing([{id:1,title:'',absolute_url:'https://x.example/1'}])}),/invalid job identity/);
});
test('product design, UX research and technical writing keep their specialties',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('UX Researcher','Staff Design Researcher');yes('Product Designer','Interaction Designer, Payments');
  yes('Content Designer','Senior Manager, UX Writing');yes('Product Design Manager','Director, Product Design - AI & Context');
  yes('Technical Writer','Documentation Engineer');yes('Technical Writer','Technical Writing Intern');
  no('Product Design Manager','Silicon Design Lead');no('Technical Writer','Senior Content Marketing Manager');
  no('Product Designer','UX Researcher');no('UX Researcher','UX Designer');
  no('Social Media Manager','Link Social Lead');no('Procurement Specialist','Sourcing Specialist - CapEx');
});
test('marketing, people and retail titles no longer expand through built-in aliases',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Marketing Manager','Marketing Manager, Communications');no('Marketing Manager','Product Marketing Lead, Billing');
  no('Growth Marketing Manager','Head of Performance Marketing');no('Recruiter','Manager, Recruiting - Engineering');
  no('HR Generalist','People Operations Coordinator');no('Retail Sales Associate','Sales Associate - New York');
  no('Accountant','Bookkeeper');no('Account Executive','Sales Executive, Mid Market');
  no('Customer Success Manager','Client Success Manager');no('Customer Support','Member Services Advisor');
});
test('nonprofit and hospitality titles no longer expand through built-in aliases',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Server','Server - Soho House Austin');no('Server','Busser - Soho House Austin');
  no('Line Cook','Chef de Partie');no('Bartender','Barback - Ludlow House');no('Housekeeper','Room Attendant');
  no('Policy Analyst','Manager, Public Policy');no('Development Officer','Fundraising Manager');
  no('Case Manager','Benefits Navigator');no('Community Organizer','Community Outreach Coordinator');
});
test('hardware engineers stay separate from trades and operators',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Electrical Engineer','Analog Design Engineer');no('Electrical Engineer','Maintenance Electrical Technician');
  yes('Manufacturing Engineer','Industrial Engineer');no('Manufacturing Engineer','Manufacturing Operator');
  yes('Test Engineer','Hardware Validation Engineer');no('Test Engineer','Vehicle Test Driver');
  no('Construction Manager','Construction Director');no('Machinist','CNC Setup Operator');
  no('Truck Driver','Fleet Driver');no('Warehouse Associate','Material Handler');
});
test('software specialties keep to themselves; "Software Engineer, X" reads as an X engineer; security, IT and research roles',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  const yes=(role,title)=>assert.notEqual(titleMatch(title,{titles:[role]}),null,role+' ← '+title);
  const no=(role,title)=>assert.equal(titleMatch(title,{titles:[role]}),null,role+' ✗ '+title);
  yes('Software Engineer','Senior Frontend Engineer - Design Systems');yes('Software Engineer','Software Engineer, Android');
  no('Frontend Engineer','Senior Embedded Software Engineer');no('Backend Engineer','Software Engineer, iOS');no('Product Owner','Product Manager, AI Growth');
  yes('Backend Engineer','Senior Software Engineer, Backend (Capacity Modeling)');yes('Mobile Engineer','Staff Software Engineer, iOS Platform');
  yes('Platform Engineer','Sr. Software Engineer, Platform');yes('Infrastructure Engineer','Software Engineer, Infrastructure');
  no('Platform Engineer','Senior Software Engineer - Financial Platform');no('Infrastructure Engineer','Staff Electrical Engineer, Test Infrastructure');
  no('Site Reliability Engineer','Industrial & Production Engineer');
  yes('QA Engineer','Senior Software Development Engineer in Test');yes('Developer Advocate','Manager II, Developer Advocacy');
  yes('Compiler Engineer','ML Compiler Engineer');yes('Distributed Systems Engineer','Software Engineer, Distributed Systems');
  yes('Research Engineer','Research Engineer / Research Scientist, RL');no('Research Engineer','Senior Machine Learning Engineer');
  yes('Security Engineer','Security Software Engineer (Starlink)');yes('Security Analyst','SOC Analyst II');yes('Penetration Tester','Security Engineer (Red Team)');
  yes('GRC Analyst','GRC Program Manager');yes('IT Support Specialist','Help Desk Technician');no('IT Support Specialist','Customer Support Specialist');
  yes('Systems Administrator','Linux Systems Administrator');yes('Network Engineer','Network Operations Engineer');yes('Database Administrator','Senior DBA');
  yes('Technical Program Manager','Staff TPM, Infrastructure');yes('Business Systems Analyst','Senior Business Systems Analyst, Finance');
  yes('Salesforce Administrator','Salesforce Developer');yes('ERP Consultant','SAP FICO Consultant');
  yes('Support Engineer','Technical Support Engineer II');no('Support Engineer','Customer Support Specialist');
  yes('IT Manager','Director of IT');yes('Prompt Engineer','Prompt Engineering Intern');
  no('Salesforce Administrator','Salesforce Account Executive');no('ERP Consultant','SAP Sales Manager');
  no('Product Manager','Sr. Manager, Game Design - Unpublished R&D Product');yes('Product Manager','Manager, Mid-Market Product');
});
test('every read is a board snapshot of plain facts; rows derived from it, or from a shared copy, are the same',async()=>{
  const {rowsOf}=await import('../src/sources.js');
  const {SNAPSHOT_FORMAT}=await import('../src/snapshot.js');
  const src=detectSource('https://job-boards.greenhouse.io/acme');
  const jobs=[{id:11,title:'Software Engineer, New Grad',absolute_url:'https://job-boards.greenhouse.io/acme/jobs/11',location:{name:'New York, NY'},
      updated_at:'2026-11-27T10:00:00-05:00',first_published:'2026-11-26T09:00:00-05:00',content:'&lt;p&gt;Build APIs.&lt;/p&gt;',internal_job_id:1},
    {id:12,title:'Senior Accountant',absolute_url:'http://acme.example.com/careers/12',location:{name:'Remote'},updated_at:'2026-11-20T10:00:00Z',first_published:'2026-11-01T10:00:00Z',internal_job_id:2}];
  const read=await collect(src,{fetcher:async()=>Response.json({name:'Acme',jobs,meta:{total:2}})});
  const snapshot=JSON.parse(JSON.stringify(read.snapshot));
  assert.equal(snapshot.format,SNAPSHOT_FORMAT);assert.equal(snapshot.complete,true);assert.equal(snapshot.total,2);
  assert.equal(snapshot.board.id,src.id);
  // Only facts: no level, identity keys, filter result, score or description travel in a snapshot.
  for (const posting of snapshot.postings) for (const key of ['seniority','keys','key','jd','match','official','provider','dateEvidence']) assert.equal(posting[key],undefined,key);
  assert.deepEqual(snapshot.postings.map(item=>item.id),['11','12']);
  // A copy received from elsewhere yields the same job rows (descriptions are read separately).
  const strip=rows=>rows.map(({jd:_jd,...row})=>row);
  assert.deepEqual(strip(rowsOf(src,snapshot).items),strip(read.items));
  assert.equal(read.items[0].seniority,'Entry');assert.match(read.items[0].jd,/Build APIs/);
});
test('the Side Panel and content script do not load the schema library',async()=>{
  const {build}=await import('esbuild');
  for (const entry of ['src/panel.js','src/content.js']) {
    const result=await build({entryPoints:[entry],bundle:true,write:false,format:'iife',platform:'browser',metafile:true,logLevel:'silent'});
    const inputs=Object.keys(result.metafile.inputs);
    assert.ok(!inputs.some(path=>path.includes('node_modules/zod/')),entry+' bundles zod');
  }
});
test('a source checked only by quick reads between complete reads does not need attention',async()=>{
  const {needsAttention,lastChecked}=await import('../src/domain.js');
  const now=Date.now(), ago=min=>new Date(now-min*60_000).toISOString();
  const workday={provider:'workday',interval:10,auto:true,matchedAt:ago(2*1440)};
  const lastCompleteAt=ago(26*60);
  assert.equal(needsAttention({...workday,lastCompleteAt,lastQuickAt:ago(1)},now),false);
  assert.equal(lastChecked({lastCompleteAt,lastQuickAt:ago(1)}),ago(1));
  assert.equal(needsAttention({...workday,lastCompleteAt,lastQuickAt:ago(25*60)},now),true);
  assert.equal(needsAttention({...workday,lastCompleteAt:ago(1),error:'HTTP 500'},now),true);
  assert.equal(needsAttention({...workday,lastCompleteAt:ago(5000),dormant:true},now),false);
  assert.equal(needsAttention({provider:'greenhouse',interval:10},now),false,'not checked yet');
});
test('rate-limited sources need attention after a day without a success',async()=>{
  const {needsAttention}=await import('../src/domain.js');
  const now=Date.now(), ago=min=>new Date(now-min*60_000).toISOString();
  const board={provider:'greenhouse',interval:10,addedAt:ago(60),lastCompleteAt:ago(30),rateLimitedUntil:now+60_000,
    error:'HTTP 503',errorStatus:503,transient:true,failingSince:ago(30)};
  assert.equal(needsAttention(board,now),false);
  assert.equal(needsAttention(board,now+10*60_000),false,'one interval of grace after the pause');
  assert.equal(needsAttention(board,now+12*60_000),true);
  const limited={...board,lastCompleteAt:null,error:'HTTP 429',errorStatus:429,transient:true,failingSince:ago(120),rateLimitedUntil:null};
  assert.equal(needsAttention(limited,now),false);
  assert.equal(needsAttention({...limited,lastCompleteAt:ago(25*60)},now),true);
  assert.equal(needsAttention({...limited,failingSince:ago(25*60)},now),true);
});
test('overdue checks need attention only after more than a day and two intervals',async()=>{
  const {needsAttention}=await import('../src/domain.js');
  const now=Date.now(), ago=hours=>new Date(now-hours*3_600_000).toISOString();
  const board={provider:'greenhouse',interval:10,addedAt:ago(48)};
  assert.equal(needsAttention({...board,lastCompleteAt:ago(3)},now),false);
  assert.equal(needsAttention({...board,lastCompleteAt:ago(24)},now),false);
  assert.equal(needsAttention({...board,lastCompleteAt:ago(25)},now),true);
  assert.equal(needsAttention({...board,interval:840,lastCompleteAt:ago(25)},now),false);
  assert.equal(needsAttention({...board,interval:840,lastCompleteAt:ago(29)},now),true);
});
test('overdue checks count from when search resumed and only while it is active',async()=>{
  const {needsAttention}=await import('../src/domain.js');
  const now=Date.now(), ago=min=>new Date(now-min*60_000).toISOString();
  const board={provider:'greenhouse',interval:10,addedAt:ago(3*1440),lastCompleteAt:ago(2*1440)};
  assert.equal(needsAttention(board,now,{activeSince:ago(23*60)}),false);
  assert.equal(needsAttention(board,now,{activeSince:ago(25*60)}),true);
  assert.equal(needsAttention({...board,lastCompleteAt:ago(23*60)},now,{activeSince:ago(25*60)}),false);
  assert.equal(needsAttention(board,now,{paused:true}),false);
  assert.equal(needsAttention({...board,lastCompleteAt:ago(25*60),rateLimitedUntil:now+60_000},now,{paused:true}),false);
  assert.equal(needsAttention({...board,error:'HTTP 403',errorStatus:403},now,{paused:true}),true);
});
test('a CNC or PLC programmer is not a software programmer',async()=>{
  const {titleMatch}=await import('../src/domain.js');
  for (const title of ['CNC Programmer','PLC Programmer','Robot Programmer','Statistical Programmer','CNC Programmer - 2nd Shift']) assert.equal(titleMatch(title,{titles:['Software Engineer']}),null,title);
  for (const title of ['Java Programmer','Programmer Analyst','Software Programmer']) assert.ok(titleMatch(title,{titles:['Software Engineer']}),title);
  assert.ok(titleMatch('CNC Programmer',{titles:['CNC Programmer']}));
  assert.equal(titleMatch('Software Developer',{titles:['CNC Programmer']}),null);
});
test('H-1B history matches employers by legal name without their legal endings, and the bundled table is current and small',async()=>{
  const {employerKey,h1bRecord,h1bText}=await import('../src/h1b.js');
  assert.equal(employerKey('Stripe, Inc.'),'stripe');assert.equal(employerKey('STRIPE LLC'),'stripe');
  assert.equal(employerKey('ANTHROPIC PBC'),'anthropic');assert.equal(employerKey('OPENAI OPCO LLC'),'openai');
  assert.equal(employerKey('BANK OF AMERICA N.A.'),'bank of america');assert.equal(employerKey('JPMorgan Chase & Co.'),'jpmorgan chase');
  assert.equal(employerKey('The Walt Disney Company'),'walt disney');assert.equal(employerKey('Visa'),'visa');assert.equal(employerKey('Inc.'),'');
  const table={years:[2025,2026],employers:{stripe:309,anthropic:240}};
  assert.deepEqual(h1bRecord(table,'Stripe'),{count:309,years:[2025,2026]});
  assert.equal(h1bRecord(table,'Lumora'),null,'no record is not a no');
  assert.equal(h1bRecord(null,'Stripe'),null);
  assert.equal(h1bText(h1bRecord(table,'Anthropic')),'240 new hires, FY2025–26 (USCIS)');
  const {readFile,stat}=await import('node:fs/promises');
  const bundled=JSON.parse(await readFile(new URL('../data/h1b.json',import.meta.url),'utf8'));
  assert.equal(bundled.format,'meshjob.h1b');assert.equal(bundled.years.length,2);
  const counts=Object.values(bundled.employers);
  assert.ok(counts.length>10_000&&counts.every(count=>Number.isInteger(count)&&count>=2));
  assert.ok(Object.keys(bundled.employers).every(key=>key===employerKey(key)),'keys are stored in matching form');
  assert.ok((await stat(new URL('../data/h1b.json',import.meta.url))).size<900_000,'the table stays under 900 KB');
  assert.ok(h1bRecord(bundled,'Google')?.count>1000);
  // A brand that starts exactly one legal name matches it; one that starts several matches none.
  const brands={years:[2025,2026],employers:{'marvell semiconductor':285,'apex ai':2,'apex analytix':5,apple:4148,'apple payments services':57}};
  assert.deepEqual(h1bRecord(brands,'Marvell'),{count:285,years:[2025,2026],legal:'marvell semiconductor'});
  assert.equal(h1bText(h1bRecord(brands,'Marvell')),'285 new hires as Marvell Semiconductor, FY2025–26 (USCIS)');
  assert.equal(h1bRecord(brands,'Apex'),null);
  assert.deepEqual(h1bRecord(brands,'Apple'),{count:4148,years:[2025,2026]},'an exact name wins');
  assert.equal(h1bRecord(brands,'Marv'),null,'whole words only');
  assert.equal(h1bRecord(bundled,'Booz Allen')?.legal,'booz allen hamilton');
  assert.equal(h1bRecord(bundled,'Meta'),null);
});

test('Workday My Information: previous employer from experience, phone type, phone code wording and grouped Source', async () => {
  const {createFillPlan,fieldKey,formerEmployee}=await import('../src/form-rules.js');
  const question='Have you previously worked for this Brambles, CHEP or any of our affiliated organizations? If Yes, please answer the questions below. If No, please continue to the next page.';
  const job={company:'Brambles USA Inc',source:'SpeedyApply'};
  const profile={experience:[{employer:'Example Labs Inc'}],region:'California'};
  assert.equal(formerEmployee(question,job,profile),'No');
  assert.equal(formerEmployee(question,job,{experience:[{employer:'CHEP USA'}]}),'Yes');
  assert.equal(formerEmployee(question,job,{experience:[{employer:'Brambles Limited'}]}),'Yes');
  assert.equal(formerEmployee(question,job,{experience:[]}),'No');
  assert.equal(formerEmployee('Have you previously worked for a government agency?',job,profile),null);
  assert.equal(formerEmployee('Are you a current or former employee of Brambles?',job,profile),'No');
  assert.equal(fieldKey({label:'Country Phone Code',type:'prompt'}),'phoneCountry');
  assert.equal(fieldKey({label:'Phone Device Type',type:'combobox'}),'phoneType');
  const fields=[
    {id:'worked',label:question,type:'radio',options:['Yes','No'],required:true},
    {id:'state',label:'State',type:'combobox',options:[],required:true},
    {id:'device',label:'Phone Device Type',type:'combobox',options:[],required:true},
    {id:'heard',label:'How Did You Hear About Us?',type:'prompt',options:[],required:true}
  ];
  const plan=Object.fromEntries(createFillPlan(fields,{profile,job}).map(row=>[row.id,row]));
  assert.equal(plan.worked.value,'No');
  assert.equal(plan.state.value,'California');
  assert.equal(plan.device.value,'Mobile','no preset: Mobile');
  assert.equal(createFillPlan([fields[2]],{profile:{phoneType:'Home'},job})[0].value,'Home');
  assert.deepEqual(plan.heard.choices.slice(0,2),['SpeedyApply','Job board']);
  assert.ok(plan.heard.choices.includes('Job sites'));
  const site=createFillPlan([fields[3]],{profile,job:{...job,source:'Company site'}})[0];
  assert.ok(site.choices.includes('Careers website'));
  const {pickOption}=await import('../src/form-rules.js');
  const top=['Brambles/CHEP Careers Website','College/University Relations','Employee Referral','Internal','Job Sites','Recruitment Agency - Business'];
  assert.equal(top[site.choices.map(choice=>pickOption(top,choice)).find(index=>index>=0)],'Brambles/CHEP Careers Website');
  assert.equal(top[plan.heard.choices.map(choice=>pickOption(top,choice)).find(index=>index>=0)],'Job Sites');
  const boards=['Job Board','LinkedIn','RecruitMilitary','Search Engine'];
  assert.equal(boards[plan.heard.choices.map(choice=>pickOption(boards,choice)).find(index=>index>=0)],'Job Board');
  assert.equal(pickOption(['Select One','Mobile','Telephone'],'Home'),2);
  // Any list publisher or named site is a job board; Google is a search engine; email and bare hosts are left.
  const choicesFor=source=>createFillPlan([fields[3]],{profile,job:{...job,source}})[0]?.choices;
  assert.deepEqual(choicesFor('vanshb03').slice(0,2),['vanshb03','Job board']);
  assert.deepEqual(choicesFor('Hacker News').slice(0,2),['Hacker News','Job board']);
  assert.deepEqual(choicesFor('Google').slice(0,3),['Google','Search engine','Internet search']);
  assert.ok(choicesFor('Google').includes('Job board'));
  assert.equal(choicesFor('Email'),undefined);
  assert.equal(choicesFor('builtin.com'),undefined);
  // No choice named alike: words mark the kind ("Brambles/CHEP Careers Portal"); a saved answer from another site comes
  // first and the Source's choices follow it.
  const prompt=(source,answers=[])=>createFillPlan([fields[3]],{profile,job:{...job,source},answers})[0];
  const words=entry=>entry.keywords.map(word=>new RegExp(word));
  assert.ok(words(prompt('Company site')).some(word=>word.test('brambles chep careers portal')));
  assert.ok(words(prompt('SpeedyApply')).some(word=>word.test('job sites')));
  assert.ok(!words(prompt('SpeedyApply')).some(word=>word.test('brambles chep careers website')));
  assert.ok(words(prompt('')).some(word=>word.test('brambles chep careers website')),'no Source: the careers site');
  const saved=prompt('SpeedyApply',[{verified:true,scope:'global',type:'any',questionKey:'How did you hear about us?',value:'LinkedIn'}]);
  assert.equal(saved.authority,'verified');
  assert.deepEqual(saved.choices.slice(0,3),['LinkedIn','SpeedyApply','Job board']);
  assert.ok(words(saved).some(word=>word.test('linkedin')));
});
test('US status reads structured countries, locations, title suffixes and Claude in that order',async()=>{
  const {usPlace,usStatus}=await import('../src/domain.js');
  const places={
    us:['Remote - US','Remote (USA)','Remote in the United States','Denver CO','London, UK; New York, NY','San Jose, CA',
      'Atlanta, GA','Atlanta Georgia','Atlanta, Georgia','Remote in the US','Washington, DC','Washington D.C.','US-NYC',
      'US-Remote; CA-Toronto','Remote-Friendly (Travel-Required) | San Francisco, CA','Remote - Georgia; Remote - Texas',
      'USA-CA San Jose Innovation Drive','Winston-Salem, NC','Bay Area','U.S.','United States of America','San Juan, PR'],
    'non-us':['EMEA','Toronto, ON','Bangalore','Zürich, CH','The Netherlands','Toronto Canada','Mumbai India','Budapest, Skopje',
      'Sydney Or Melbourne','Poland OR Romania','Dublin/London','Hong Kong','Dubai','São Paulo','Germany-Remote Location',
      'Denmark, Remote; The Netherlands, Remote','Asia Pacific'],
    unknown:['','Georgia','Remote in Georgia','Remote friendly, Georgia','Remote','Hybrid','Anywhere','DTNL, DTUK','Paris-La Défense']
  };
  for(const [status,locations] of Object.entries(places))
    for(const location of locations) assert.equal(usPlace(location),status,location);
  for(const title of ['DTNL / DTUK - AI Engineer Traineeship - UK & NL','Enterprise Account Executive, Philippines','Account Executive - London','Engineer, Germany','Engineer (EMEA)'])
    assert.equal(usStatus({title,location:'Remote'}),'non-us',title);
  for(const title of ['Software Engineer - New York','Engineer in the US','Engineer - Denver CO','Engineer - Seattle, WA','Engineer - Atlanta, Georgia'])
    assert.equal(usStatus({title}),'us',title);
  for(const title of ['AI & ML','Engineer - Georgia','AI & ML Engineer','Software Engineer, Backend','Engineer (Remote)','Machine Learning Engineer, AI/ML','Engineer - IT & HR'])
    assert.equal(usStatus({title}),'unknown',title);
  assert.equal(usStatus({countries:['Canada'],location:'Austin, TX'}),'non-us');
  assert.equal(usStatus({countries:['Canada','United States'],location:'Toronto'}),'us');
  assert.equal(usStatus({title:'Engineer - London',location:'Austin, TX'}),'us');
  assert.equal(usStatus({title:'Engineer - London',aiCountries:['United States']}),'non-us');
  assert.equal(usStatus({title:'Engineer',location:'Hybrid',aiCountries:['Mexico']}),'non-us');
  assert.equal(usStatus({title:'Engineer',location:'Hybrid',aiCountries:['United States']}),'us');
});
test('country choices preserve international form names without inferring countries from cities or states',async()=>{
  const {countriesIn,countryName,COUNTRY_OPTIONS}=await import('../src/domain.js');
  const {US_REGION_OPTIONS}=await import('../src/preferences.js');
  assert.equal(countryName('HK'),'Hong Kong SAR China');
  assert.equal(countryName('Turkey'),'Türkiye');
  assert.equal(countryName('Georgia'),'Georgia');
  assert.ok(COUNTRY_OPTIONS.includes('Hong Kong SAR China')&&COUNTRY_OPTIONS.includes('Türkiye'));
  assert.equal(US_REGION_OPTIONS.length,51);
  assert.ok(US_REGION_OPTIONS.includes('District of Columbia'));
  assert.ok(!US_REGION_OPTIONS.includes('Ontario'));
  assert.deepEqual(countriesIn('Tell us about your work in New Mexico, New Jersey, or London.'),[]);
  assert.deepEqual(countriesIn('Are you authorized within the U.S. or in the UK?'),['United States','United Kingdom']);
  assert.deepEqual(countriesIn('Have you worked in Canada?'),['Canada']);
});
test('Greenhouse privacy lists take their one agreeing choice, and the right to work without sponsorship comes from saved answers',async()=>{
  const {createFillPlan,agreeOption,authorizationQuestion,sponsorshipQuestion,unsponsoredRight}=await import('../src/form-rules.js');
  const saved=(questionKey,value)=>({questionKey,value,verified:true,type:'any',scope:'global'});
  const job={title:'AI Engineer Traineeship - UK & NL',location:'DTNL, DTUK'};
  const privacy={id:'privacy',label:'DEPT® Privacy Statement',type:'combobox',required:true,options:[]};
  assert.deepEqual(createFillPlan([privacy],{job}),[{id:'privacy',value:'I agree',agree:true,authority:'agreement'}]);
  assert.deepEqual(createFillPlan([{...privacy,options:['I hereby agree and accept']}],{job}).map(row=>row.value),['I hereby agree and accept']);
  assert.deepEqual(createFillPlan([{...privacy,type:'select',options:['I agree','I accept']}],{job}),[],'two agreeing choices are left');
  assert.equal(agreeOption(['Yes, I agree','No, I do not agree']),0);
  assert.equal(agreeOption(['I hereby agree and accept']),0);
  // Marketing or signature lists are not privacy statements.
  assert.deepEqual(createFillPlan([{id:'news',label:'Marketing newsletter and privacy policy',type:'combobox',options:[]}],{job}),[]);
  const question='Do you have the legal right to work without a visa sponsorship in the chosen location?';
  const field={id:'right',label:question,type:'combobox',required:true,critical:true,options:[]};
  const answers=country=>[saved(authorizationQuestion(country),'No'),saved(sponsorshipQuestion(country),'Yes')];
  assert.equal(unsponsoredRight(question,job,[]),null,'nothing saved');
  assert.equal(unsponsoredRight(question,job,answers('United Kingdom')),null,'a retired foreign answer is ignored');
  const both=[...answers('United Kingdom'),...answers('Netherlands')];
  assert.deepEqual(createFillPlan([field],{job,answers:both}),[]);
  const free=[saved(authorizationQuestion('United States'),'Yes'),saved(sponsorshipQuestion('United States'),'No')];
  assert.equal(unsponsoredRight('Are you authorized to work in the United States without sponsorship?',{},free),'Yes');
  assert.equal(unsponsoredRight('Do you have the right to work without sponsorship?',{location:'Austin, TX'},free),'Yes');
  const mixed=[...free,...answers('Canada')];
  assert.equal(unsponsoredRight(question,{location:'Austin, TX; Toronto, ON'},mixed),'Yes');
  assert.equal(unsponsoredRight('Do you have the right to work in Canada without sponsorship?',{},mixed),null);
});
test('single-document board listings get a longer read timeout than paged requests',async()=>{
  const {collect,detectSource,BOARD_LISTING_MS}=await import('../src/sources.js');
  const seen=[];
  const fetcher=async(url,options)=>{seen.push(options.timeout);return Response.json({jobs:[],meta:{total:0}});};
  await collect(detectSource('https://www.spacex.com/careers/jobs?programs=SpaceXSI'),{fetcher}).catch(()=>{});
  await collect(detectSource('https://job-boards.greenhouse.io/stripe'),{fetcher});
  assert.deepEqual(seen,[BOARD_LISTING_MS,BOARD_LISTING_MS]);
  assert.ok(BOARD_LISTING_MS>14000);
  const workday=[];
  await collect({...detectSource('https://example.wd5.myworkdayjobs.com/Careers'),permitted:true},
    {fetcher:async(url,options)=>{workday.push(options.timeout);return Response.json({total:0,jobPostings:[]});}});
  assert.ok(workday.every(value=>value===undefined));
});

test('profile planner covers all matching controls in the eight saved ATS form sets',async t=>{
  const {atsFixture,atsVariants,fakeAnswers,fakeJob,fakeProfile,fakeResume,fixtureUrls}=await import('./fixtures/ats-autofill.mjs');
  for(const ats of Object.keys(fixtureUrls)) await t.test(ats,()=>{
    for(const variant of atsVariants(ats)) {
      const {fields,company}=atsFixture(ats,variant);
      const plan=createFillPlan(fields,{profile:fakeProfile,answers:fakeAnswers,job:{...fakeJob,company,provider:ats},materials:{resume:fakeResume}});
      const planned=new Map(plan.map(entry=>[entry.id,entry]));
      for(const field of fields) {
        const entry=planned.get(field.id);
        const actual=entry?.file?.name??(entry?.value==='true'?'Yes':entry?.value)??'';
        assert.equal(actual,field.expected,field.label);
        if(field.fallback) assert.equal(entry.fallback,field.fallback);
      }
    }
  });
});

test('live choice variants preserve exact answers and require an unambiguous equivalent',async()=>{
  const {pickLocationOption,pickOption,pickRaceOption}=await import('../src/form-rules.js');
  assert.equal(pickOption(['Woman','Man','Nonbinary'],'Non-binary'),2);
  assert.equal(pickOption(['Male','Female','Decline to identify'],'Non-binary'),-1);
  assert.equal(pickOption(['Woman','Man','Decline to self-identify'],'Female'),0);
  assert.equal(pickOption(['Man','Woman','I don’t wish to answer'],'Prefer not to disclose'),2);
  assert.equal(pickRaceOption(['White (Not Hispanic or Latino)',
    'Asian (Not Hispanic or Latino) A person having origins in any of the original peoples of the Far East'],'Asian'),1);
  assert.equal(pickRaceOption(['South Asian','East Asian'],'Asian'),-1);
  assert.equal(pickRaceOption(['Asian / Asian American','White'],'Asian'),0);
  assert.equal(pickRaceOption(['White','I prefer not to self-identify'],'Prefer not to answer'),1);
  const place={city:'Chicago',region:'Illinois',regionCode:'IL',country:'United States'};
  assert.equal(pickLocationOption(['Chicago, Alabama, United States','Chicago, IL, USA'],place,{typeahead:true}),1);
  assert.equal(pickLocationOption(['Chicago, Alabama, United States','United States'],place,{typeahead:true}),-1);
  assert.equal(pickLocationOption(['Chicago, IL','Chicago, Illinois, United States'],place,{typeahead:true}),-1);
  assert.equal(pickLocationOption(['Canada','United States'],place),1);
});

test('saved start date and pronouns match live wording while data processing consent stays manual',async()=>{
  const {fakeAnswers,fakeProfile}=await import('./fixtures/ats-autofill.mjs');
  const fields=[
    {id:'date',label:'When are you available to begin full-time employment?',type:'text'},
    {id:'pronouns',label:'What are your preferred gender pronouns? (She/Her/Hers; He/Him/His; They/Them/Theirs, etc.)',type:'text'},
    {id:'consent',label:'Do you consent to Example processing your personal information under the Applicant Privacy Policy?',type:'combobox'},
    {id:'checkbox',label:'Do you consent to Example collecting your personal data under our privacy notice?',type:'checkbox'},
    {id:'notice',label:'I acknowledge the applicant privacy notice',type:'checkbox'}
  ];
  assert.deepEqual(createFillPlan(fields,{answers:fakeAnswers,profile:fakeProfile}).map(({id,value})=>[id,value]),
    [['date','2032-09-15'],['pronouns','They/them'],['notice','true']]);
});

test('profile prompts retain scope and avoid silently answering compound or qualified questions',()=>{
  assert.equal(fieldKey({label:'Please share a link to your professional portfolio',type:'url'}),null);
  assert.equal(fieldKey({label:'Please provide your professional summary',type:'textarea'}),'summary');
  assert.equal(fieldKey({label:'Professional summary of your background check results',type:'textarea'}),null);
  const answers=[
    {questionKey:'Are you legally authorized to work in the United States?',type:'any',scope:'global',verified:true,value:'Yes'},
    {questionKey:'What are your salary expectations?',type:'any',scope:'global',verified:true,value:'100000'}
  ];
  const labels=['Are you authorized to work in the US? Will you need sponsorship?',
    'What was your prior annual base salary in USD?','Would you accept an annual salary of USD 50000?'];
  assert.deepEqual(createFillPlan(labels.map((label,id)=>({label,id,type:'select'})),{answers}),[]);
});

test('site chrome and career slogans are never read as a job title or employer',()=>{
  for (const text of ['Tesla homepageCareersSkip to main content','Skip to main content','Careers','Menu']) assert.equal(pageChromeText(text),true,text);
  for (const text of ['Software Engineer, Autopilot','Careers Program Manager']) assert.equal(pageChromeText(text),false,text);
  assert.equal(siteCompany('Build your Career at Tesla'),'Tesla');
  assert.equal(siteCompany('Careers at Stripe'),'Stripe');
  assert.equal(siteCompany('Acme Careers'),'Acme');
  assert.equal(siteCompany('Anthropic'),'Anthropic');
  assert.equal(siteCompany('Join our team and build your future'),'');
});

test('source options naming the saved platform outrank a generic channel',async()=>{
  const {createFillPlan,pickSourceOption}=await import('../src/form-rules.js');
  const {ashbySourceOptions,fakeAnswers}=await import('./fixtures/ats-autofill.mjs');
  const field={id:'source',label:'How did you hear about ElevenLabs?',type:'radio',options:ashbySourceOptions};
  assert.deepEqual(createFillPlan([field],{answers:fakeAnswers,profile:{}}),
    [{id:'source',value:ashbySourceOptions[3],authority:'verified'}]);
  assert.equal(pickSourceOption([...ashbySourceOptions,'LinkedIn'],['LinkedIn']),ashbySourceOptions.length);
  assert.equal(pickSourceOption(['Other (LinkedIn)','Social media (Instagram)'],['LinkedIn']),-1);
});

test('Workday region and degree controls from the replay accept their native option labels',async()=>{
  const {createFillPlan,pickRegionOption,pickWorkdayDegree}=await import('../src/form-rules.js');
  const controls=[
    {id:'address--countryRegion',name:'countryRegion',label:'State / Province / Territory',type:'combobox',workday:true},
    {id:'education-5--degree',name:'degree',label:'Degree',type:'combobox',workday:true,group:{kind:'education',index:0}}
  ];
  assert.deepEqual(createFillPlan(controls,{profile:{region:'Illinois',education:[{degree:'Bachelors'}]}})
    .map(({id,value})=>[id,value]),[['address--countryRegion','Illinois'],['education-5--degree','Bachelors']]);
  assert.equal(pickRegionOption(['Iowa','IL (Illinois)'],'Illinois'),1);
  assert.equal(pickWorkdayDegree(['Associate Degree',"Bachelor's Degree",'Master of Science'],'Bachelors'),1);
});

test('Workday skill searches accept known aliases and preserve ambiguity',async()=>{
  const {pickWorkdaySkill,sameWorkdaySkill}=await import('../src/form-rules.js');
  assert.equal(pickWorkdaySkill(['Python IDLE','Python (Programming Language)'],'Python'),1);
  assert.equal(pickWorkdaySkill(['Structured Query Language','SQL Server'],'SQL'),0);
  assert.equal(pickWorkdaySkill(['Python','Python'],'Python'),-1);
  assert.equal(sameWorkdaySkill('LLM','LLM Evaluation'),false);
  for(const [wanted,label] of [
    ['JavaScript','JS'],['TS','TypeScript'],['Kubernetes','K8s'],['Machine Learning','ML'],
    ['AI','Artificial Intelligence'],['NLP','Natural Language Processing'],['CV','Computer Vision'],
    ['Amazon Web Services','AWS'],['Google Cloud Platform','GCP'],['SQL','Structured Query Language (SQL)'],
    ['C#','C sharp'],['C++','cpp'],['Node','Node.js'],['React','React.js'],['PostgreSQL','Postgres'],
    ['Distributed System','Distributed Systems'],['REST API','REST APIs'],['Key-Value Cache','key value caches']
  ]) assert.equal(pickWorkdaySkill(['Unrelated',label],wanted),1,wanted);
  assert.equal(pickWorkdaySkill(['C','C#','Java'],'C++'),-1);
  assert.equal(pickWorkdaySkill(['Machine Learning','ML'],'ML'),1);
  const {workdaySkillQueries}=await import('../src/form-rules.js');
  assert.equal(workdaySkillQueries('Machine Learning')[0],'ML');
  assert.equal(workdaySkillQueries('Kubernetes')[0],'K8s');
  assert.equal(workdaySkillQueries('Python (Programming Language)')[0],'Python');
  assert.deepEqual(workdaySkillQueries('LLM'),['LLM','Large Language Model']);
  assert.deepEqual(workdaySkillQueries('Distributed Systems'),['Distributed Systems']);
});

test('ATS tab titles and logos name the employer around the job title',async()=>{
  const {companyFromPageTitle,companyFromLogo}=await import('../src/domain.js');
  assert.equal(companyFromPageTitle('Job Application for Backend Engineer at Alder Robotics','Backend Engineer'),'Alder Robotics');
  assert.equal(companyFromPageTitle('Briar Systems - Software Engineer in Test','Software Engineer in Test'),'Briar Systems');
  assert.equal(companyFromPageTitle('Software Engineer - Cedar AI - Application','Software Engineer'),'Cedar AI');
  // Without the exact job title, or with extra parts, nothing is guessed.
  assert.equal(companyFromPageTitle('Careers - Acme','Engineer'),'');
  assert.equal(companyFromPageTitle('Engineer - Backend - Acme','Engineer'),'');
  assert.equal(companyFromLogo(['Fantom Corporation logo','Lever logo']),'Fantom Corporation');
  assert.equal(companyFromLogo(['Lever logo','Banner']),'');
});
