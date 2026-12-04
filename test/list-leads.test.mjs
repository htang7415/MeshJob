import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG, isLeadList, unverifiedListJob } from '../src/catalog.js';
import { db, settings, updateSettings } from '../src/db.js';
import { officialEmployerMatches, officialPosting } from '../src/official-postings.js';
import { PRIORITY_LEAD_SCAN, SUPPLEMENTAL_EMPLOYERS, supplementalEmployer } from '../src/priority-employers.js';
import { collect, detectSource, postingIdentity } from '../src/sources.js';
import { tick, verifyPostings } from '../src/service.js';

test('list aliases resolve to one employer by whole normalized name', () => {
  const names = {
    'Goldman Sachs':['The Goldman Sachs Group'],
    'D. E. Shaw':['D.E. Shaw','DE Shaw','The D. E. Shaw Group'],
    'Two Sigma':['Two Sigma Investments'],
    Siemens:['Siemens AG'],
    'Interactive Brokers':['IBKR'],
    'Wells Fargo':['Wells Fargo & Company'],
    Citadel:['Citadel LLC'],
    'Citadel Securities':[],
    SAP:['SAP SE','SAP America'],
    Nutanix:[],
    'Best Buy':[],
    'American Express':['Amex'],
    UBS:['UBS Group'],
    Akamai:['Akamai Technologies'],
    Confluent:[],
    'American Airlines':['American Airlines Group','American Airlines Inc.'],
    Wipro:['Wipro Limited','Wipro Technologies'],
    ElastixAI:['Elastix AI','ElastixAI Inc.','Elastix AI, Inc.'],
    Featherless:['Featherless AI','Featherless Inc.'],
    Portkey:['Portkey AI'],
    Qdrant:['Qdrant Solutions','Qdrant Inc.','Qdrant GmbH'],
    'Augment Code':['Augment Computing','AugmentCode'],
    Positron:['Positron AI','Positron Inc.'],
    'Rocket Companies':['Rocket Companies, Inc.','Rocket Mortgage','Rocket Mortgage, LLC','Rocket Central'],
    TSMC:['Taiwan Semiconductor Manufacturing Company','Taiwan Semiconductor Manufacturing Company Limited',
      'Taiwan Semiconductor Manufacturing Company Ltd.','Taiwan Semiconductor Manufacturing Co.',
      'Taiwan Semiconductor Manufacturing Co., Ltd.','Taiwan Semiconductor Manufacturing Co. Limited',
      'TSMC Arizona','TSMC North America'],
    Verizon:['Verizon Communications','Verizon Communications, Inc.','Verizon Wireless'],
    Cognizant:['Cognizant Technology Solutions','Cognizant Technology Solutions Corporation',
      'Cognizant Technology Solutions Corp.'],
    UST:['UST Global','UST Global Inc.'],
    Stellantis:['Stellantis NV','Stellantis N.V.','FCA US','FCA US LLC'],
    Wayfair:['Wayfair LLC','Wayfair Inc.'],
    FedEx:['FedEx Corporation','FedEx Corp.','FedEx Ground','FedEx Express','FedEx Freight','FedEx Services',
      'Federal Express','Federal Express Corporation'],
    Capgemini:['Capgemini America','Capgemini America, Inc.','Capgemini Engineering','Capgemini SE'],
    Infosys:['Infosys Limited','Infosys Ltd.','Infosys Technologies','Infosys BPM'],
    TCS:['Tata Consultancy Services','Tata Consultancy Services Limited','Tata Consultancy Services Ltd.'],
    HCLTech:['HCL Tech','HCL Technologies','HCL Technologies Limited','HCL Technologies Ltd.',
      'HCL Technologies Corp.','HCL America','HCL America, Inc.'],
    CGI:['CGI Inc.','CGI Group','CGI Group Inc.','CGI Technologies and Solutions',
      'CGI Technologies and Solutions Inc.','CGI Federal'],
    Virtusa:['Virtusa Corporation','Virtusa Corp.'],
    GlobalLogic:['Global Logic','GlobalLogic Inc.','Global Logic, Inc.']
  };
  for (const [company, aliases] of Object.entries(names)) {
    for (const alias of [company, ...aliases]) {
      assert.equal(supplementalEmployer(alias),company,alias);
      assert.deepEqual(SUPPLEMENTAL_EMPLOYERS.filter(name=>officialEmployerMatches({company:name},alias)),[company],alias);
    }
  }
  for (const company of ['Siemens Healthineers','Siemens Energy','Citadel Securities Analytics','SAP Concur',
    'Rocket','Rocket Lab','Rocket Software','RocketLawyer','Augment','Augment Health','Positron Networks','Positronic',
    'Trust','UST Steel','USTA','Tata Steel','Tata Motors','TCS Group','CGI Studio','CGI Animation','Infosystems',
    'Infosys Consulting Partner XYZ','HCL Healthcare','Verizon Business Center Store']) {
    assert.equal(supplementalEmployer(company),undefined,company);
  }
  assert.equal(officialEmployerMatches({company:'IBM'},'Confluent'),false);
});

const goldman = 'https://higher.gs.com';
const role = goldman+'/roles/123456';
const listing = goldman+'/jobs/search';

test('Goldman Sachs recognizes specific role links only and checks robots before opening a role', async () => {
  const identity = officialPosting(role);
  assert.equal(identity.company,'Goldman Sachs');
  assert.equal(identity.id,'123456');
  assert.equal(officialPosting(role+'/software-engineer?source=list').key,identity.key);
  assert.equal(officialPosting(role+'-software-engineer').key,identity.key);
  for (const url of [listing,goldman+'/roles/',goldman+'/roles/search']) {
    assert.equal(officialPosting(url),null);
    assert.throws(()=>detectSource(url),/individual Goldman Sachs role/);
  }
  const calls=[];
  await assert.rejects(collect(detectSource(role),{fetcher:async url=>{
    calls.push(url);
    assert.equal(url,goldman+'/robots.txt');
    return new Response('User-agent: *\nDisallow: /');
  }}), error=>error.robots===true);
  assert.deepEqual(calls,[goldman+'/robots.txt']);
});

test('public lists count and retain unverified leads while an allowed Goldman role can be verified', async () => {
  const lists=CATALOG.filter(source=>isLeadList(source.id));
  const external='https://apply.example.org/opportunities/123';
  const confluent='https://www.ibm.com/careers/jobdetail/654321';
  assert.equal(postingIdentity(external),null);
  const jobright='https://jobright.ai/jobs/info/65c1adb4339265c1adb43392';
  const originalFetch=globalThis.fetch, originalChrome=globalThis.chrome;
  const requests=[];
  const date=new Date(Date.now()-60_000).toISOString();
  const dateLabel=new Date().toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  globalThis.chrome={
    permissions:{contains:async ({origins})=>origins.every(url=>
      ['raw.githubusercontent.com','higher.gs.com','apply.example.org','www.ibm.com'].includes(new URL(url).hostname))},
    storage:{local:{get:async()=>({})}},action:{setBadgeText:async()=>{},setBadgeBackgroundColor:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  globalThis.fetch=async url=>{
    requests.push(url);
    if(url==='chrome-extension://test/directory.json') return Response.json([]);
    const source=lists.find(source=>source.endpoint===url);
    if(source?.name.startsWith('SimplifyJobs New Grad')) return Response.json([
      ['The Goldman Sachs Group',role],['Goldman Sachs',listing],['Confluent',confluent]
    ].map(([company_name,url])=>({
      company_name,url,title:'Software Engineer',locations:['Seattle, WA'],date_posted:Date.parse(date)/1000
    })));
    if(source?.name.startsWith('SimplifyJobs')) return Response.json([]);
    if(source?.name.startsWith('SpeedyApply')) return new Response(
      '| Company | Position | Location | Posting | Age |\n'+
      '| [Siemens AG](https://www.siemens.com) | Software Engineer | Seattle, WA | [Apply]('+external+') | 1d |');
    if(source?.name.startsWith('Jobright')) return new Response(
      '| Company | Job Title | Location | Work Model | Date Posted |\n'+
      '| IBKR | [Software Engineer]('+jobright+') | Seattle, WA | Hybrid | '+dateLabel+' |');
    if(url===goldman+'/robots.txt') return new Response('User-agent: *\nDisallow: /\nAllow: /roles/');
    if(url===role) return new Response('<script type="application/ld+json">'+JSON.stringify({
      '@type':'JobPosting',url,title:'Software Engineer',hiringOrganization:{name:'The Goldman Sachs Group'},
      jobLocation:{address:{addressCountry:'US',addressRegion:'WA'}},description:'Build software.',datePosted:date
    })+'</script>');
    throw new Error('Unexpected fetch '+url);
  };
  try {
    await updateSettings({onboarded:true,mode:'Active',dailySearch:false});
    await tick();
    await db.runtime.delete('run:verify');
    await verifyPostings(await settings(),0);
    const jobs=await db.jobs.toArray();
    for(const [url,company,source] of [
      [external,'Siemens',/^SpeedyApply/],
      [jobright,'Interactive Brokers',/^Jobright$/],
      [listing,'Goldman Sachs',/^SimplifyJobs/],
      [confluent,'Confluent',/^SimplifyJobs/]
    ]) {
      const job=jobs.find(job=>job.url===url);
      assert.equal(job?.company,company);
      assert.equal(job.active,true);
      assert.equal(unverifiedListJob(job),true);
      assert.equal(job.verifiedAt,undefined);
      assert.match(job.attribution,source);
    }
    const verified=jobs.find(job=>job.url===role);
    assert.equal(verified?.official,true);
    assert.equal(verified.company,'Goldman Sachs');
    assert.equal(verified.jd,'Build software.');
    assert.match(verified.attribution,/^SimplifyJobs/);
    const {counts}=await db.runtime.get(PRIORITY_LEAD_SCAN);
    assert.equal(counts['Goldman Sachs'],2);
    assert.equal(counts.Siemens,1);
    assert.equal(counts['Interactive Brokers'],1);
    assert.equal(counts.Confluent,1);
    assert.ok(requests.indexOf(goldman+'/robots.txt')<requests.indexOf(role));
    assert.deepEqual(requests.filter(url=>url.startsWith('https:')&&url!==role&&url!==goldman+'/robots.txt'&&
      !lists.some(source=>source.endpoint===url)),[]);
  } finally {
    globalThis.fetch=originalFetch;
    globalThis.chrome=originalChrome;
  }
});
