import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { officialPosting } from '../src/official-postings.js';
import { db, settings } from '../src/db.js';
import { candidateDetails, saveSnapshot } from '../src/discovery.js';
import { answerSubmissionPrompt, appendEvent, saveApplication, trackedJobs } from '../src/tracker.js';
import { discoverVisibility, resolvedLeadKeys, sidebarNewJobs } from '../src/discover-visibility.js';
import { JOBRIGHT_LIST, jobrightMatchKey, sameJobrightJob } from '../src/jobright.js';
import { preferenceDecision } from '../src/domain.js';
import { detectSource } from '../src/sources.js';
import { workdayCityPostings } from './fixtures/workday-source.mjs';
import { addMail, relinkMail } from '../src/mail.js';

const greenhouse = 'https://job-boards.greenhouse.io/alder/jobs/432155';
const lever = 'https://jobs.lever.co/cedar/12345678-aaaa-4bbb-8ccc-111111111111';
const ashby = 'https://jobs.ashbyhq.com/juniper/12345678-aaaa-4bbb-8ccc-111111111111';
const workday = 'https://briar.wd5.myworkdayjobs.com/Careers/job/Chicago/Engineer_R42';
const icims = 'https://careers-vale.icims.com/jobs/2458/clinical-analyst/job';
const smart = 'https://jobs.smartrecruiters.com/Quill/744000061234567-product-manager';
const smartApply = 'https://jobs.smartrecruiters.com/oneclick-ui/company/Quill/publication/12345678-aaaa-4bbb-8ccc-111111111111';
const oracle = 'https://example.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/8123';
const company = 'Briar Systems';
const title = 'Platform Engineer';
const named = { company, title };
const workdayLocale = locale => workday.replace('/Careers/', `/${locale}/Careers/`);

const at=Date.parse('2026-12-03T18:00:00Z');
const hoursAgo=hours=>new Date(at-hours*3_600_000).toISOString();
const wayfairLead={id:'jobright-lead',company:'Wayfair',title:'Software Engineer',active:true,official:false,location:'Boston, MA',
  url:'https://jobright.ai/jobs/info/0123456789abcdef01234567',sourceIds:[detectSource(JOBRIGHT_LIST).id],firstSeenAt:hoursAgo(1)};
const officialJob={...named,id:'official-job',active:true,official:true,url:greenhouse,location:'Chicago, IL',
  firstSeenAt:hoursAgo(1/6),postedAt:hoursAgo(4)};
const visibility=(job,freshnessHours=24,context={})=>discoverVisibility(job,{freshnessHours,maxYears:3},{at,screening:new Set(['official-job']),...context});

test('tracked jobs | an applied Meta list lead stays out of Discover',()=>{
  const url='https://www.metacareers.com/jobs/90000000123';
  const job={...wayfairLead,id:'meta-lead',company:'Meta',url,listedAt:hoursAgo(3)};
  const app={id:'meta-app',jobId:'older-record',company:'Meta Platforms Inc.',title:job.title,
    url:'https://www.metacareers.com/profile/job_details/90000000123',status:'Applied'};
  assert.equal(visibility(job),'visible');
  const tracked=trackedJobs([job],[app]);
  assert.equal(tracked.get(job.id),app);
  assert.equal(visibility(job,24,{tracked}),'hidden');
});

test('Discover | dated Jobright leads must fit the selected posting window', () => {
  assert.equal(visibility({...wayfairLead,listedAt:hoursAgo(43)}),'hidden');
  assert.equal(visibility({...wayfairLead,listedAt:hoursAgo(3)}),'visible');
  assert.equal(visibility({...wayfairLead,listedAt:hoursAgo(43)},72),'visible');
  for(const freshnessHours of [24,72,168,720]) {
    assert.equal(visibility({...wayfairLead,listedAt:hoursAgo(freshnessHours)},freshnessHours),'visible');
    assert.equal(visibility({...wayfairLead,listedAt:hoursAgo(freshnessHours+1),lastAbsentAt:hoursAgo(2)},freshnessHours),'hidden');
  }
});

test('Discover | a Jobright lead resolved to its official posting shows only the official job; applied stays out', () => {
  const lead={...wayfairLead,location:'Boston, MA, United States',listedAt:hoursAgo(3)};
  const read={id:'wayfair-official',company:'Wayfair LLC',title:'Software Engineer',location:'Boston, MA',active:true,official:false,
    url:'https://www.wayfair.com/careers/job/software-engineer/123',verifiedBy:'Claude read www.wayfair.com',listedAt:hoursAgo(3),firstSeenAt:hoursAgo(1)};
  const resolvedLeads=resolvedLeadKeys([lead,read]);
  assert.equal(visibility(lead,24,{resolvedLeads}),'hidden','"Wayfair LLC" on the employer page is the listed "Wayfair"');
  assert.equal(visibility(lead,24,{resolvedLeads:resolvedLeadKeys([lead,{...read,company:'Wayfarer'}])}),'visible','another employer resolves nothing');
  const sameName={...read,company:'Wayfair'};
  const keys=resolvedLeadKeys([lead,sameName]);
  assert.equal(visibility(lead,24,{resolvedLeads:keys}),'hidden');
  assert.equal(visibility(sameName,24,{resolvedLeads:keys}),'visible');
  assert.equal(visibility(lead,24,{resolvedLeads:resolvedLeadKeys([lead,{...sameName,active:false}])}),'visible','a closed posting resolves nothing');
  assert.equal(visibility(lead,24,{resolvedLeads:resolvedLeadKeys([lead,{...sameName,title:'Senior Software Engineer'}])}),'visible');
  // A lookup saved by an earlier version keyed the legal name; it still matches the page that names it.
  assert.ok(sameJobrightJob('wayfair llc|software engineer|boston ma',jobrightMatchKey(read)));
  assert.ok(!sameJobrightJob('wayfair llc|staff engineer|boston ma',jobrightMatchKey(read)));
  // Applied (official or the old Jobright row): neither returns to Discover.
  const apps=[{id:'app',jobId:sameName.id,url:sameName.url,company:'Wayfair',title:'Software Engineer',status:'Applied'}];
  const tracked=trackedJobs([lead,sameName],apps);
  assert.equal(visibility(sameName,24,{tracked,resolvedLeads:keys}),'hidden');
  assert.equal(visibility(lead,24,{tracked,resolvedLeads:keys}),'hidden');
  const legacy=trackedJobs([lead],[{id:'old',jobId:lead.id,url:lead.url,status:'Applied'}]);
  assert.equal(visibility(lead,24,{tracked:legacy}),'hidden');
});

test('Discover | list leads with no valid listing date still follow the undated rules', () => {
  assert.equal(visibility(wayfairLead),'visible');
  assert.equal(visibility({...wayfairLead,listedAt:'unknown'}),'visible');
  assert.equal(visibility({...wayfairLead,firstSeenAt:hoursAgo(25)}),'hidden');
});

test('Discover | confirmed US jobs appear immediately while their description read is queued', () => {
  assert.equal(visibility(officialJob),'visible');
  assert.equal(visibility(officialJob,24,{screening:new Set()}),'visible');
  assert.equal(visibility({...officialJob,firstSeenAt:hoursAgo(2)}),'visible');
  assert.equal(visibility({...officialJob,firstSeenAt:hoursAgo(3)}),'visible');
  assert.equal(visibility({...officialJob,detailFailedAt:hoursAgo(0)}),'visible');
  assert.equal(visibility({...officialJob,detailError:'Read failed'}),'visible');
  assert.equal(visibility({...officialJob,jd:'Build and maintain software.'}),'visible');
  assert.equal(visibility({...officialJob,screeningVersion:1}),'visible');
  assert.equal(visibility({...officialJob,postedAt:hoursAgo(25)}),'hidden');
  assert.equal(visibility(officialJob,24,{tracked:new Map([[officialJob.id,{}]])}),'hidden');
});

test('Discover | links and matching searches include confirmed US jobs with a queued description', () => {
  assert.equal(visibility(officialJob,24,{targeted:officialJob.id}),'visible');
  assert.equal(visibility(officialJob,24,{query:company,name:'briar systems',companyQuery:true}),'visible');
  assert.equal(visibility(officialJob,24,{query:'platform'}),'visible');
  assert.equal(visibility(officialJob,24,{query:'Alder Labs',name:'alder labs',companyQuery:true}),'hidden');
});

test('Discover | a queued Workday country check stops counting a job if its country remains unknown', () => {
  const job={...officialJob,provider:'workday',url:workday,location:'Sundsvall'};
  assert.equal(visibility(job),'checking');
  assert.equal(visibility({...job,workdayCountryChecked:true}),'hidden');
  assert.equal(visibility(job,24,{at:Date.parse(job.firstSeenAt)+2*3_600_000}),'hidden');
});

test('Discover | description screening can remove a job that was visible before the read', async()=>{
  const job={...officialJob,id:'job-with-experience-requirement',externalId:'432155'};
  const context={screening:new Set([job.id])};
  assert.equal(visibility(job,24,context),'visible');
  await db.jobs.put(job);
  const config=await settings();
  await candidateDetails({job,item:job},detectSource(job.url),{
    config:{...config,preferences:{...config.preferences,maxYears:3}},
    fetcher:async()=>Response.json({id:432155,content:'<p>Requires at least 5 years of experience.</p>'})
  });
  const screened=await db.jobs.get(job.id);
  assert.equal(screened.minYears,5);
  assert.equal(visibility(screened,24,context),'hidden');
});

test('Sidebar New jobs shares Discover’s US location gate',()=>{
  const unknown={...officialJob,id:'sundsvall',provider:'workday',location:'Sundsvall',postedAt:hoursAgo(1)};
  assert.equal(visibility(unknown),'hidden');
  assert.deepEqual(sidebarNewJobs([unknown,officialJob],{freshnessHours:24},new Map(),at),[officialJob]);
});

test('Workday detail employment type is stored and used in the same screening pass',async()=>{
  const source=detectSource(workday);
  const config=await settings();
  const preferences={...config.preferences,employmentType:['Full-time']};
  const job={...officialJob,id:'workday-part-time',provider:'workday',url:workday};
  await db.jobs.put(job);
  assert.equal(preferenceDecision(job,preferences).eligible,true);
  const result=await candidateDetails({job,item:job},source,{config:{...config,preferences},fetcher:async()=>
    Response.json({jobPostingInfo:{timeType:'Part time',jobDescription:'<p>Maintain software.</p>'}})});
  assert.equal(result.employmentType,'Part-time');
  assert.equal(result.jd,null);
  assert.equal((await db.jobs.get(job.id)).employmentType,'Part-time');
  assert.deepEqual(preferenceDecision(result,preferences).reasons,['Employment type does not match']);
});

test('Discover | Workday city-only jobs need US evidence, and foreign results preserve user history',async()=>{
  const source=detectSource(workday);
  const config=await settings();
  await db.sources.put(source);
  for(const [index,[location,detail,country]] of workdayCityPostings.entries()) {
    const key=source.id+':R'+index;
    const job={...officialJob,id:'city-'+index,url:workday.replace('R42','R'+index),provider:'workday',location,
      key,keys:[key],sourceIds:[source.id],members:{[source.id]:{active:true,official:true,key}}};
    const checked={screening:new Set([job.id])};
    const us=country==='United States';
    const expectedBefore=location==='Redmond'?'visible':'hidden';
    assert.equal(visibility(job),expectedBefore,location);
    assert.equal(visibility(job,24,checked),expectedBefore==='visible'?'visible':'checking',location);
    assert.equal(visibility(job,24,{targeted:job.id}),expectedBefore,location);
    assert.equal(visibility({...job,detailError:'Read failed'},24,checked),expectedBefore,location);
    assert.equal(visibility({...job,firstSeenAt:hoursAgo(3)},24,checked),expectedBefore,location);
    if(expectedBefore==='hidden') assert.equal(visibility({...job,workdayCountryChecked:true},24,checked),'hidden',location);
    await db.jobs.put(job);
    const read=async job=>candidateDetails({job,item:job},source,{config,fetcher:async()=>
      Response.json({jobPostingInfo:{location,...detail}})});
    const result=await read(job);
    assert.equal(visibility(result??job),us?'visible':'hidden',location);
    assert.equal(!!await db.jobs.get(job.id),us,location);
    if(!us) {
      assert.deepEqual(await saveSnapshot(source,{items:[job],partial:true},0),[]);
      assert.equal(await db.jobs.where('keys').equals(key).first(),undefined);
      for(const flags of [{hidden:true},{manual:true},{}]) {
        const kept={...job,...flags,notes:'Edited by user'};
        await db.jobs.put(kept);
        if(!Object.keys(flags).length) await db.applications.put({id:'tracked-'+job.id,jobId:job.id,status:'Applied'});
        const updated=await read(kept);
        assert.equal(updated.notes,'Edited by user');
        assert.equal(visibility(updated,24,{targeted:job.id}),'hidden');
        assert.deepEqual(await db.jobs.get(job.id),updated);
      }
    }
  }
  assert.equal(visibility({...officialJob,location:'Remote'},24,{screening:new Set()}),'hidden');
  assert.equal(visibility({...wayfairLead,location:'Remote'}),'hidden');
  assert.equal(visibility({...officialJob,provider:'workday',location:'Redmond, WA'},24,{screening:new Set()}),'visible');
});

const cases = [
  ['same saved job ID, applied from Discover', {id:'saved'}, {jobId:'saved',status:'Applied'}, true],
  ['Greenhouse old boards host', {url:greenhouse}, {url:greenhouse.replace('job-boards.', 'boards.')}, true],
  ['Greenhouse embed with board', {url:greenhouse}, {url:'https://boards.greenhouse.io/embed/job_app?for=alder&token=432155'}, true],
  ['Greenhouse embed without board', {url:greenhouse}, {url:'https://boards.greenhouse.io/embed/job_app?token=432155'}, true],
  ['Greenhouse embed without board, different posting', {url:greenhouse}, {url:'https://boards.greenhouse.io/embed/job_app?token=432156'}, false],
  ['Greenhouse embed with duplicate token', {url:greenhouse}, {url:'https://boards.greenhouse.io/embed/job_app?for=alder&token=432155&token=432156'}, false],
  ['Lever apply suffix and query', {url:lever}, {url:lever+'/apply?lever-source=Referral',status:'Interview'}, true],
  ['Lever distinct same-title posting', {...named,url:lever}, {...named,url:lever.replace('111111111111','222222222222')}, false],
  ['Lever case variant in UUID', {url:lever}, {url:lever.replace('aaaa-4bbb-8ccc','AAAA-4BBB-8CCC')+'/apply'}, true],
  ['Ashby application URL', {url:ashby}, {url:ashby+'/application?utm_source=email',status:'Rejected'}, true],
  ['Ashby distinct same-title posting', {...named,url:ashby}, {...named,url:ashby.replace('111111111111','222222222222')}, false],
  ['Workday locale, slug and apply suffix', {url:workday}, {url:workdayLocale('en-US').replace('Engineer_', 'Platform-Engineer_')+'/apply'}, true],
  ['Workday lower-case locale', {url:workday}, {url:workdayLocale('en-us')+'/apply'}, true],
  ['Workday language-only locale', {url:workday}, {url:workdayLocale('fr')+'/apply'}, true],
  ['Workday different requisition stays visible', {...named,url:workday}, {...named,url:workday.replace('R42','R43'),status:'Rejected'}, false],
  ['Workday explicit requisition cannot hide a different URL identity',
    {...named,url:workday,requisition:'R42'}, {...named,url:workday.replace('R42','R43'),requisition:'R42'}, false],
  ['iCIMS trailing slash and tracking query', {url:icims}, {url:icims+'/?utm_source=email'}, true],
  ['iCIMS apply route on same portal', {url:icims}, {url:icims.replace(/\/job$/, '/login')+'?mode=apply'}, true],
  ['iCIMS same title with different requisitions', {...named,url:icims}, {...named,url:icims.replace('2458','2459')}, false],
  ['iCIMS same posting number on different portals', {...named,url:icims}, {...named,url:icims.replace('careers-vale.','careers-fjord.')}, false],
  ['SmartRecruiters posting slug changed', {url:smart}, {url:smart.replace('product-manager','product-manager-ii')}, true],
  ['SmartRecruiters one-click URL advertised by Discover', {url:smart,applyUrl:smartApply}, {url:smartApply+'?utm_source=email'}, true],
  ['SmartRecruiters same title, different posting', {...named,url:smart}, {...named,url:smart.replace('061234567','061234568')}, false],
  ['Oracle locale and preview', {url:oracle}, {url:oracle.replace('/en/','/fr-CA/').replace('/job/','/preview/')}, true],
  ['Oracle same title, different requisition', {...named,url:oracle}, {...named,url:oracle.replace('8123','8124')}, false],
  ['Email-created application with requisition', {company,title,requisition:'REQ-42'}, {company,title:'Platform Engineer II',source:'Email',requisition:'req 42',status:'Interview'}, true],
  ['Email-created application, display job uses a known apply URL', {company,title,url:'https://briar.example/openings/platform',applyUrl:lever}, {company,title:'Software Engineer',url:lever+'/apply',source:'Email'}, true],
  ['Manually entered title without requisition, single job match', {...named,url:workday}, {...named,url:'',source:'Other'}, true],
  ['Manual record with a different requisition', {...named,url:workday}, {...named,source:'Other',requisition:'R43'}, false],
  ['Career-home URL is not an identity', {url:'https://briar.example/careers/'}, {url:'https://briar.example/careers'}, false],
  ['Same ATS requisition number at different employers', {...named,url:workday}, {...named,company:'Alder Labs',url:workday.replace('briar.','alder.')}, false],
];

for (const [name, discovered, application, expected] of cases) {
  test(`tracked jobs | ${name}`, () => {
    const job = {id:'discovered', ...discovered};
    const app = {id:'application',jobId:'old-record',status:'Applied',source:'Company site',...application};
    assert.equal(trackedJobs([job], [app]).get(job.id), expected ? app : undefined);
  });
}

test('tracked jobs | one email with no requisition cannot hide multiple same-title openings', () => {
  const jobs = [{...named,id:'one',url:workday}, {...named,id:'two',url:workday.replace('R42','R43')}];
  const app = {...named,id:'email',source:'Email',status:'Rejected'};
  const tracked = trackedJobs(jobs, [app]);
  assert.deepEqual(jobs.map(job => tracked.get(job.id)?.id), [undefined, undefined]);
});

test('tracked jobs | Tesla detail and apply routes share a posting ID across locales and link fields', () => {
  const role={company:'Tesla',title:'Firmware Software Development Engineer - SI Hardware'};
  const canonical='https://www.tesla.com/careers/search/job/900118';
  const detail='https://www.tesla.com/careers/search/job/firmware-engineer-900118';
  for(const path of ['job/firmware-engineer-900118','job/900118','job/apply/900118','apply/900118','job/firmware-engineer-900118/apply']) {
    for(const locale of ['', '/en_US', '/fr-CA', '/fr']) {
      const url=`https://tesla.com${locale}/careers/search/${path}/?source=list&utm_campaign=test#details`;
      assert.deepEqual(officialPosting(url),officialPosting(canonical));
      const app={...role,id:'application',title:'',url};
      assert.equal(trackedJobs([{...role,id:'list',url:detail}], [app]).get('list'),app);
      assert.equal(trackedJobs([{...role,id:'list',applyUrl:detail}], [app]).get('list'),app);
      assert.equal(trackedJobs([{...role,id:'other',url:detail.replace('900118','900119')}], [{...app,...role}]).has('other'),false);
    }
  }
  const app={id:'email',company:'Tesla',requisition:'900118'};
  assert.equal(trackedJobs([{...role,id:'list',applyUrl:detail}], [app]).get('list'),app);
  for(const url of ['https://tesla.com/en_US/careers/search/job/apply','https://tesla.com/careers/search?job=900118',
    'https://other.example/en_US/careers/search/job/apply/900118']) assert.equal(officialPosting(url),null);
});

test('tracked jobs | other official career routes retain IDs when locale or apply path changes', () => {
  const cases=[
    ['https://higher.gs.com/roles/123456','https://higher.gs.com/en_US/roles/apply/123456'],
    ['https://enterpriseplatform.dell.com/hcmUI/CandidateExperience/en/sites/careers/job/R12345',
      'https://iawmqy.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/fr-CA/sites/CX_1001/job/apply/R12345'],
    ['https://careers.arm.com/en/job/austin/engineer/33099/123456','https://careers.arm.com/fr-FR/job/austin/engineer/33099/123456/apply'],
    ['https://careers.chewy.com/us/en/job/R12345/engineer','https://careers.chewy.com/ca/fr/job/R12345/engineer/apply'],
    ['https://www.google.com/about/careers/applications/jobs/results/12345678','https://www.google.com/en_US/about/careers/applications-a/jobs/results/12345678/apply'],
    ['https://jobs.apple.com/en-us/details/12345678-1234/engineer','https://jobs.apple.com/fr-ca/details/apply/12345678-1234'],
    ['https://joinbytedance.com/search/1234567890123456789','https://jobs.bytedance.com/fr-FR/position/1234567890123456789/detail/apply'],
    ['https://careers.microsoft.com/careers/job/123456','https://apply.careers.microsoft.com/en_US/job/apply?pid=123456']
  ];
  for(const [job,apply] of cases) {
    const posting=officialPosting(job);
    assert.ok(posting,job);
    assert.equal(officialPosting(apply)?.key,posting.key,apply);
  }
});

test('Discover uses full Workday requisitions from stored 0.0.1 rows with legacy aliases',async()=>{
  const url='https://example.wd1.myworkdayjobs.com/External/job/Texas/Platform-Engineer_REQ-2024-01';
  const keys=['workday-req:example:req-2024'];
  const {application}=await saveApplication({...named,url},{stage:'Applied'});
  const old={...application,keys};
  await db.applications.put(old);
  const job={...officialJob,id:'year-copy',url:url.replace('/External/','/Careers/'),keys};
  const other={...job,id:'year-other',url:job.url.replace('2024-01','2024-02')};
  await db.jobs.bulkPut([job,other]);
  const stored=await db.jobs.bulkGet([job.id,other.id]);
  const tracked=trackedJobs(stored,[await db.applications.get(old.id)]);
  assert.equal(visibility(stored[0],24,{tracked,targeted:job.id}),'hidden');
  assert.equal(visibility(stored[1],24,{tracked,targeted:other.id}),'visible');
  assert.deepEqual(await db.applications.get(old.id),old);
  assert.deepEqual(await db.jobs.bulkGet([job.id,other.id]),[job,other]);
});

test('Workday confirmation still resolves the original job after its form redirects away',async()=>{
  const job={...officialJob,...named,id:'workday-redirect',provider:'workday',url:workday,urls:[workday],keys:[]};
  await db.jobs.put(job);
  const {application}=await saveApplication(null,{jobId:job.id});
  await appendEvent({id:'workday-redirect-intent',applicationId:application.id,kind:'needs-check',url:workday+'/apply'});
  const redirect=new URL('/Careers/candidateHome',workday).href;
  assert.equal(officialPosting(redirect),null);
  assert.equal((await db.applications.get(application.id)).submission,'needs_check');
  const confirmed=await answerSubmissionPrompt(application.id,true);
  assert.equal(confirmed.submission,'submitted');
  assert.equal(confirmed.status,'Applied');
  assert.ok(confirmed.appliedAt);
  assert.equal(visibility(job,24,{tracked:trackedJobs([job],[confirmed])}),'hidden');
  assert.equal((await answerSubmissionPrompt(application.id,false)).submission,'submitted');
  await db.delete();
});

test('tracked jobs | one Workday requisition posted on several sites of a tenant is tracked on every site', () => {
  // Live HPE shape (2026-12-04): the same requisition on three sites, with numbered copies of its ID.
  const title='Software Engineer (HPC High Speed Fabric Options Qualification)';
  const path='/job/Spring-Texas-United-States-of-America/Software-Engineer--HPC-High-Speed-Fabric-Options-Qualification-_';
  const posting=(id,site,ref)=>({id,title,company:'Hewlett Packard Enterprise',url:'https://hpe.wd5.myworkdayjobs.com/'+site+path+ref,
    keys:['workday:hpe:'+site+':'+ref]});
  const jobs=[posting('wfm','wfmathpe','1218496-3'),posting('ac','acjobsite','1218496-2'),posting('main','jobsathpe','1218496'),
    posting('other','jobsathpe','1218497')];
  const app={id:'app',jobId:'wfm',title,company:'Logo search for',requisition:'1218496',status:'Applied',
    url:'https://hpe.wd5.myworkdayjobs.com/en-US/wfmathpe'+path.replace('Spring-Texas','Spring%2C-Texas%2C')+'1218496-3/apply/applyManually'};
  assert.deepEqual([...trackedJobs(jobs,[app]).keys()].sort(),['ac','main','wfm']);
  // A short tenant code is not a numbered copy: JR-0001 and JR-0002 stay distinct.
  const short=(id,ref)=>({id,title,company:'Example',url:'https://example.wd1.myworkdayjobs.com/External'+path+ref,keys:['workday:example:external:'+ref]});
  assert.deepEqual([...trackedJobs([short('one','JR-0001'),short('two','JR-0002')],[{id:'b',jobId:'one',title,company:'Example',
    url:'https://example.wd1.myworkdayjobs.com/External'+path+'JR-0001',status:'Applied'}]).keys()],['one']);
});

test('Workday numbered requisitions with different titles stay visible on the same or different site',()=>{
  const url=(site,slug,id)=>'https://example.wd1.myworkdayjobs.com/'+site+'/job/Texas/'+slug+'_'+id;
  const app={id:'app',jobId:'original',company:'Example',title:'Platform Engineer',
    url:url('External','Platform-Engineer','REQ-2024-01'),status:'Applied'};
  const jobs=[
    {...app,id:'other-site',title:'Data Engineer',url:url('Careers','Data-Engineer','REQ-2024-02')},
    {...app,id:'same-site',title:'Security Engineer',url:url('External','Security-Engineer','REQ-2024-02')}
  ];
  const tracked=trackedJobs(jobs,[app]);
  assert.deepEqual([...tracked.keys()],['original']);
  for(const job of jobs) {
    assert.equal(discoverVisibility({...job,location:'Austin, TX'},{},{at,tracked,targeted:job.id}),'visible');
  }
  const numbered={...app,url:url('External','Platform-Engineer','1218496')};
  const distinct={...jobs[1],url:url('External','Security-Engineer','1218496-2')};
  assert.equal(trackedJobs([distinct],[numbered]).has(distinct.id),false);
});

test('P5 | Workday numbered copies require matching titles and year-based IDs stay distinct',()=>{
  const posting=(site,id,ref,role=title)=>({...named,id,title:role,
    url:`https://example.wd1.myworkdayjobs.com/${site}/job/Texas/Engineer_${ref}`});
  for(const [base,copy] of [['R123456','R123456-2'],['R-1234','R-1234-1'],['1218496','1218496-2']]) {
    const app=posting('External','app',base);
    const job=posting('Careers','copy',copy,'  PLATFORM  ENGINEER ');
    assert.equal(trackedJobs([job],[app]).get(job.id),app,copy);
    assert.equal(trackedJobs([{...job,title:'Security Engineer'}],[app]).has(job.id),false,copy);
    assert.equal(trackedJobs([{...job,title:''}],[app]).has(job.id),false,copy);
  }
  for(const [first,second] of [
    ['REQ2024-01','REQ2024-02'],['2024-01','2024-02'],['REQ-2024-01','REQ-2024-02'],
    ['REQ-2024','REQ-2024-01'],['R2024','R2024-15'],['JR-1001','JR-1002']
  ]) {
    const app=posting('External','app',first);
    for(const site of ['External','Careers']) {
      const job=posting(site,'other',second);
      assert.equal(trackedJobs([job],[app]).has(job.id),false,second);
      const legacyKey='workday-req:example:'+first.toLowerCase().replace(/-\d{1,2}$/,'');
      assert.equal(trackedJobs([{...job,keys:[legacyKey]}],[{...app,keys:[legacyKey]}]).has(job.id),false,second);
    }
  }
});

test('Discover hides copies linked to a 1.5.8 Workday requisition key',()=>{
  const app={id:'legacy',jobId:'first',company:'Example',title:'Platform Engineer',status:'Applied',
    keys:['workday-req:example:req2024']};
  const copy={id:'copy',title:'  PLATFORM  ENGINEER ',company:'Example',location:'Austin, TX',
    url:'https://example.wd1.myworkdayjobs.com/Careers/job/Texas/Platform-Engineer_REQ2024-2',
    keys:['workday-req:example:req2024']};
  const other={...copy,id:'other',title:'Security Engineer',
    url:copy.url.replace('Platform-Engineer_REQ2024-2','Security-Engineer_REQ2024-3')};
  const tracked=trackedJobs([copy,other],[app]);
  assert.equal(tracked.get(copy.id),app);
  assert.equal(discoverVisibility(copy,{},{at,tracked,targeted:copy.id}),'hidden');
  assert.equal(discoverVisibility(other,{},{at,tracked,targeted:other.id}),'visible');
});

// Real-world bug (2026-12-05): an employer's own application system (amazon.jobs submits on account.amazon.jobs) sent a
// receipt naming the job ID. A submitted application at the same employer made it look like a duplicate, so it was set
// aside and the listed job stayed in Discover.
const neuronUrl='https://www.amazon.jobs/en/jobs/90000140/software-development-engineer-neuron-graph-compiler';
const neuronJob={id:'neuron-job',company:'Amazon',title:'Software Development Engineer, Neuron Graph Compiler',url:neuronUrl,
  urls:[neuronUrl],keys:['amazon-jobs:90000140'],active:true,official:true,location:'USA, CA, Cupertino',firstSeenAt:'2026-12-04T10:00:00.000Z'};
const amazonReceipt=`From: Amazon Jobs <no-reply@amazon.jobs>
Date: Sat, 05 Dec 2026 22:20:28 +0000
Subject: Thank you for Applying to Amazon!

Hi Taylor,

Thanks for applying to Amazon! We've received your application for the Software Development Engineer, Neuron Graph Compiler (ID: 90000140) position.
What happens next?
If we decide to move forward with your application, the Amazon recruiting team will reach out.`;
async function amazonSetup() {
  await db.open();
  await Promise.all(db.tables.map(table=>table.clear()));
  const otherUrl='https://amazon.jobs/en/jobs/90000141/software-dev-engineer';
  await db.jobs.bulkAdd([neuronJob,{...neuronJob,id:'other-amazon-job',title:'Software Dev Engineer',url:otherUrl,urls:[otherUrl],
    keys:['amazon-jobs:90000141']}]);
  const {application}=await saveApplication(null,{jobId:'other-amazon-job',stage:'Applied'});
  await db.applications.update(application.id,{createdAt:'2026-12-01T01:37:03.787Z',appliedAt:'2026-12-01T02:00:00.000Z'});
  return application;
}
const appliedFor=async jobId=>db.applications.where('jobId').equals(jobId).first();

test('Discover/Tracker | Apple receipts track unverified list leads by posting ID or full title',async t=>{
  await db.open();
  await Promise.all(db.tables.map(table=>table.clear()));
  const fetch=t.mock.method(globalThis,'fetch',async()=>{throw new Error('Unexpected network access');});
  const base={...wayfairLead,company:'Apple',location:'Cupertino, CA',listedAt:hoursAgo(3)};
  const byId={...base,id:'apple-id',url:'https://jobs.apple.com/en-us/details/990000002'};
  const twin={...base,id:'apple-twin',url:'https://jobs.apple.com/en-us/details/990000003'};
  const byTitle={...base,id:'apple-title',title:'Engineering Lab Technician',url:'https://jobs.apple.com/en-us/details/990000004'};
  const jobs=[byId,twin,byTitle];
  await db.jobs.bulkAdd(jobs);
  for(const [job,role] of [[byId,'Job ID: 990000002'],[byTitle,byTitle.title]]) {
    assert.equal(visibility(job),'visible');
    const {event}=await addMail(`From: Apple Careers <no-reply@apple.com>
Date: Wed, 02 Dec 2026 22:20:28 +0000
Subject: Thank you for applying to Apple

We have received your application for ${role}.`);
    const app=await appliedFor(job.id);
    assert.equal(app?.status,'Applied');
    assert.equal(event.applicationId,app.id);
    const tracked=trackedJobs(jobs,await db.applications.toArray());
    assert.equal(visibility(job,24,{tracked}),'hidden');
    assert.equal(visibility(twin,24,{tracked}),'visible');
  }
  assert.equal(fetch.mock.callCount(),0);
});

test('Discover/Tracker | an employer receipt naming a listed job ID tracks it as applied beside a submitted application',async()=>{
  await amazonSetup();
  const {event,application}=await addMail(amazonReceipt);
  assert.equal(application?.jobId,neuronJob.id);
  assert.equal(event.applicationId,application.id);
  const app=await appliedFor(neuronJob.id);
  assert.deepEqual([app.status,app.submission,app.company,app.title],['Applied','confirmed','Amazon',neuronJob.title]);
  assert.equal(trackedJobs(await db.jobs.toArray(),await db.applications.toArray()).get(neuronJob.id)?.id,app.id);
});

test('Discover/Tracker | a receipt set aside by an earlier release is checked once against listed jobs',async()=>{
  await amazonSetup();
  await db.jobs.delete(neuronJob.id);
  const {event}=await addMail(amazonReceipt);
  assert.equal(event.applicationId,undefined);
  // Gmail mail beside a submitted application was stored settled: out of review, unlinked.
  await db.events.update(event.id,{review:false,listedJobChecked:undefined});
  await db.jobs.add(neuronJob);
  assert.equal(await relinkMail(),1);
  const app=await appliedFor(neuronJob.id);
  assert.equal(app?.status,'Applied');
  assert.equal((await db.events.get(event.id))?.applicationId,app.id);
});

test('Discover/Tracker | a receipt without an ID needs one listed job with its exact title and company',async()=>{
  await amazonSetup();
  const noId=amazonReceipt.replace(' (ID: 90000140)','');
  const twin={...neuronJob,id:'neuron-twin',url:neuronUrl.replace('90000140','90000142'),urls:[],keys:['amazon-jobs:90000142'],location:'USA, WA, Seattle'};
  await db.jobs.add(twin);
  await addMail(noId);
  assert.equal(await appliedFor(neuronJob.id),undefined);
  assert.equal(await appliedFor(twin.id),undefined);
  await db.jobs.delete(twin.id);
  await addMail(noId.replace('Hi Taylor','Hello Taylor'));
  assert.equal((await appliedFor(neuronJob.id))?.status,'Applied');
});

test('Discover/Tracker | a receipt for another employer or a different title tracks nothing',async()=>{
  await amazonSetup();
  await addMail(amazonReceipt.replaceAll('Amazon','Lumora').replace('amazon.jobs','lumora.example').replace(' (ID: 90000140)',''));
  await addMail(amazonReceipt.replace('Software Development Engineer, Neuron Graph Compiler (ID: 90000140)','Data Engineer'));
  assert.equal(await appliedFor(neuronJob.id),undefined);
});

test('Discover/Tracker | an Amazon start-of-application notice tracks a listed job as Needs check, not Applied',async()=>{
  await amazonSetup();
  const {application}=await addMail(`From: Amazon Recruiting Team <recruiting@amazon.jobs>
Subject: Application confirmation for Software Development Engineer, Neuron Graph Compiler

Thank you for your interest in Software Development Engineer, Neuron Graph Compiler (ID: 90000140).
If you have completed the application:
Great! You can now check the application status here.
If you are still working on the application:
You can complete it here when you're ready.`);
  const app=await appliedFor(neuronJob.id);
  assert.equal(application?.id,app?.id);
  assert.deepEqual([app.status,app.submission,app.appliedAt??null],['Preparing','needs_check',null]);
});

// Real-world risk (0.0.3 review): Amazon, Google and Apple post many requisitions under one title, so a receipt that
// names another requisition must not mark the listed job Applied and hide it from Discover.
test('Discover/Tracker | a receipt naming a different requisition does not track a same-title listed job',async()=>{
  await amazonSetup();
  await addMail(amazonReceipt.replace('(ID: 90000140)','(ID: 90000199)'));
  await addMail(amazonReceipt.replace(' (ID: 90000140) position',' position (Job ID: 2999999)').replace('Hi Taylor','Hello Taylor'));
  assert.equal(await appliedFor(neuronJob.id),undefined);
  const googleUrl='https://www.google.com/about/careers/applications/jobs/results/123456789-software-engineer';
  await db.jobs.add({id:'google-swe',company:'Google',title:'Software Engineer',url:googleUrl,urls:[googleUrl],active:true,official:true,
    location:'Mountain View, CA, USA',firstSeenAt:'2026-12-04T10:00:00.000Z'});
  await addMail(`From: Google Careers <no-reply@google.com>
Date: Sat, 05 Dec 2026 22:20:28 +0000
Subject: Thanks for applying to Google

Thanks for applying to the Software Engineer role at Google, Req 999. We have received your application.`);
  assert.equal(await appliedFor('google-swe'),undefined);
});
