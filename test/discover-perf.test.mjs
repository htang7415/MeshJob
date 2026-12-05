import assert from 'node:assert/strict';
import test from 'node:test';
import { BENCH_TIME, discoverFixture, seededRandom } from '../scripts/discover-bench.mjs';
import { computeDiscover } from '../src/discover-results.js';
import { amazonPosting, canonicalUrl, comeetPosting, freshness, normalized, PREFERENCES, queryPreferences, preferenceDecision, usStatus, validDate } from '../src/domain.js';
import { recentJobDay, recentJobTime } from '../src/discover-visibility.js';
import { unverifiedListJob } from '../src/catalog.js';
import { jobrightMatchKey, jobrightPosting } from '../src/jobright.js';
import { listLeadEmployer, officialPosting } from '../src/official-postings.js';
import { PRIORITY_EMPLOYERS } from '../src/priority-employers.js';
import { routedEmployer } from '../src/list-lead.js';
import { DISCOVERY_EMPLOYERS } from '../src/default-job-boards.js';
import { applicationJobKey, postingIdentity } from '../src/sources.js';

// Reference Discover result computation and visibility before caching.
function matchesJobQuery(job,query) {
  const terms=normalized(query);
  if(!terms) return true;
  const searchable=new Set(normalized([job.title,job.company,job.location,job.locationDetails,
    ...(job.countries??job.aiCountries??[]),usStatus(job)==='us'?'United States':''].join(' ')).split(' '));
  const words=terms.split(' ');
  return words.every((term,index)=>searchable.has(term) ||
    index===words.length-1&&term.length>=3&&[...searchable].some(word=>word.startsWith(term)));
}

const amazonApplicationKey = app => amazonPosting(app.url)?.key ||
  (['amazon','amazon jobs'].includes(normalized(app.company)) && /^\d{5,12}$/.test(app.requisition) ? 'amazon-jobs:'+app.requisition : '');

const platformPosting = url => amazonPosting(url) ?? comeetPosting(url) ?? officialPosting(url);
const platformApplicationKey = app => comeetPosting(app.url)?.key ?? (amazonApplicationKey(app)||officialPosting(app.url)?.key);

function trackingPosting(url) {
  const {hostname,pathname,searchParams,protocol}=url;
  if(protocol==='https:' && ['boards.greenhouse.io','job-boards.greenhouse.io'].includes(hostname) &&
     /^\/embed\/job_app\/?$/.test(pathname)) {
    const [id,extraId]=searchParams.getAll('token');
    const [board,extraBoard]=searchParams.getAll('for');
    if(!/^\d+$/.test(id??'')||extraId!==undefined||extraBoard!==undefined) return;
    if(board===undefined) return 'greenhouse-post:'+id;
    if(/^[\w.-]{1,100}$/.test(board)) return 'greenhouse:'+board.toLowerCase()+'::'+id;
    return;
  }
  const posting=applicationJobKey(url.href);
  if(posting) return posting;
  if(protocol==='https:' && /\.icims\.com$/.test(hostname)) {
    const id=/^\/(?:[^/]+\/)?jobs\/(\d+)\/(?:[^/]+\/)?(?:job|login|apply)\/?$/i.exec(pathname)?.[1];
    if(id) return 'icims:'+hostname+':'+id;
  }
}

function trackedJobs(jobs, apps) {
  const tracked=new Map(), byIdentity=new Map(), byRequisition=new Map(), byTitle=new Map();
  if(!apps.length) return tracked;
  const titleKey=row=>{
    const company=normalized(row.company), title=normalized(row.title);
    return company&&title ? company+'|'+title : '';
  };
  // SmartRecruiters listing IDs and publication UUIDs are separate identifiers.
  const family=key=>/^smartrecruiters:[^:]+:publication:/.test(key) ? 'smartrecruiters-publication' : key.split(':',1)[0];
  const describe=row=>{
    const keys=(row.keys??[]).map(key=>'posting:'+key);
    const postings=new Set();
    for(const value of new Set([row.url,row.applyUrl,...(row.urls??[])])) {
      const url=canonicalUrl(value);
      if(!url) continue;
      const parsed=new URL(url);
      const posting=trackingPosting(parsed);
      if(posting) postings.add(posting);
      const {pathname,search}=parsed;
      if(posting||search||!/^\/(?:careers?|jobs?|apply)?$/i.test(pathname)) keys.push('url:'+url);
    }
    const platformKey=platformApplicationKey(row);
    if(platformKey) postings.add(platformKey);
    const byFamily=new Map();
    for(const posting of postings) {
      add(byFamily,family(posting),posting);
      keys.push('posting:'+posting);
      // A boardless Greenhouse embed carries the posting ID, but omits the board.
      if(posting.startsWith('greenhouse:')) keys.push('posting:greenhouse-post:'+posting.split(':').at(-1));
    }
    const company=normalized(row.company);
    const req=normalized(row.requisition||platformPosting(row.url)?.id||platformPosting(row.applyUrl)?.id||postingIdentity(row.url)?.externalId);
    return {row,keys:new Set(keys),byFamily,req,reqKey:company&&req ? company+'|'+req : ''};
  };
  const add=(index,key,value)=>{
    if(!key) return;
    if(!index.has(key)) index.set(key,[]);
    index.get(key).push(value);
  };
  const compatible=(job,app)=>[...job.byFamily].every(([type,keys])=>{
    const other=app.byFamily.get(type);
    return !other || keys.some(key=>other.includes(key));
  });
  for(const app of apps) {
    if(app.jobId) tracked.set(app.jobId,app);
    const entry=describe(app);
    for(const key of entry.keys) add(byIdentity,key,entry);
    add(byRequisition,entry.reqKey,entry);
    add(byTitle,titleKey(app),entry);
  }
  const linked=new Set(), titleMatches=new Map(), jobsPerApp=new Map();
  for(const job of jobs) {
    const direct=tracked.get(job.id);
    if(direct) {
      linked.add(direct);
      continue;
    }
    const entry=describe(job);
    const matching=app=>compatible(entry,app);
    let app;
    for(const key of entry.keys) {
      app=byIdentity.get(key)?.findLast(matching);
      if(app) break;
    }
    app ??= byRequisition.get(entry.reqKey)?.findLast(matching);
    if(app) {
      tracked.set(job.id,app.row);
      linked.add(app.row);
      continue;
    }
    const sameTitle=byTitle.get(titleKey(job))?.filter(other=>
      matching(other)&&(!entry.req||!other.req||entry.req===other.req));
    if(!sameTitle?.length) continue;
    titleMatches.set(job.id,sameTitle);
    for(const other of sameTitle) jobsPerApp.set(other,(jobsPerApp.get(other)??0)+1);
  }
  // A title match must resolve to a single application and a single compatible opening.
  for(const [id,matches] of titleMatches) {
    const candidates=matches.filter(app=>!linked.has(app.row));
    if(candidates.length===1 && jobsPerApp.get(candidates[0])===1) tracked.set(id,candidates[0].row);
  }
  return tracked;
}

const DISCOVER_SCREENING_MS=2*3_600_000;

// Confirmed US jobs now appear without waiting for a queued description.
// 'checking' counts otherwise matching official jobs awaiting country evidence.
function referenceVisibility(job, preferences, {
  at, screening, tracked, targeted='', query='', name='', listCompany, companyQuery, companySources, resolvedLeads
}) {
  const isTargeted=job.id===targeted;
  if(tracked?.has(job.id)||!isTargeted&&(!job.active||job.hidden)) return 'hidden';
  const country=usStatus(job);
  if(country==='non-us' || isTargeted&&country!=='us') return 'hidden';
  const age=isTargeted?null:freshness(job,preferences.freshnessHours,at,at);
  if(age==='older') return 'hidden';
  const employer=listLeadEmployer(job.company);
  const unverified=unverifiedListJob(job);
  const listLead=employer&&unverified;
  if(!listLead&&(jobrightPosting(job.url)||unverified||!job.official&&routedEmployer(job.company))) return 'hidden';
  if(isTargeted) return 'visible';
  if(listLead&&jobrightPosting(job.url)&&resolvedLeads.has(jobrightMatchKey(job))) return 'hidden';
  if(job.pendingRead&&!listLead) return 'hidden';

  const datedLead=listLead&&validDate(job.listedAt);
  if(datedLead&&Date.parse(job.listedAt)<at-preferences.freshnessHours*3_600_000) return 'hidden';
  if(age==='unknown'&&!(listLead&&!datedLead||query&&job.official)) return 'hidden';

  const matches=listCompany?employer===listCompany:companyQuery?
    normalized(job.company)===name||job.sourceIds?.some(id=>companySources?.has(id)):matchesJobQuery(job,query);
  if(!matches||!preferenceDecision(job,preferences).eligible) return 'hidden';

  if(country==='us') return 'visible';
  const needsDetails=job.provider==='workday' ? !job.workdayCountryChecked : !job.jd&&!job.screeningVersion;
  if(screening?.has(job.id)&&job.official&&needsDetails&&!job.detailError&&!job.detailFailedAt) {
    const firstSeen=Date.parse(job.firstSeenAt);
    if(firstSeen<=at&&firstSeen>at-DISCOVER_SCREENING_MS) return 'checking';
  }
  return 'hidden';
}

const knownCompanies=new Set([...PRIORITY_EMPLOYERS,...DISCOVERY_EMPLOYERS.map(source=>source.name)].map(normalized));
const sponsorWanted=config=>config.preferences.sponsorship==='Required';

function filteredJobs(data,tracked,{query:input,sort,targeted,now,h1bHint}) {
  const {config,jobs}=data;
  const name=normalized(input), query=name?input:'';
  const companySources=new Set(name?data.sources.filter(source=>normalized(source.name)===name).map(source=>source.id):[]);
  const companyQuery=!!name&&(knownCompanies.has(name)||companySources.size>0||jobs.some(job=>normalized(job.company)===name));
  const preferences=query?queryPreferences(config.preferences):config.preferences;
  const context={at:now(),screening:data.screening,tracked,targeted,query,name,listCompany:listLeadEmployer(query),companyQuery,companySources,
    resolvedLeads:new Set(jobs.filter(job=>job.active&&!jobrightPosting(job.url)&&(job.official||job.verifiedBy)).map(jobrightMatchKey).filter(Boolean))};
  const visible=[];
  let checking=0, nextScreeningExpiry=Infinity;
  for(const job of jobs) {
    const visibility=referenceVisibility(job,preferences,context);
    if(visibility==='visible') visible.push(job);
    if(visibility==='checking') {
      checking++;
      nextScreeningExpiry=Math.min(nextScreeningExpiry,Date.parse(job.firstSeenAt)+DISCOVER_SCREENING_MS);
    }
  }
  visible.sort((a,b)=>{
    if(a.id===targeted) return -1;if(b.id===targeted) return 1;
    if(sort==='match') {
      // At an equal score, an employer that has sponsored H-1B before comes first when sponsorship is required.
      const difference=(b.match?.score??-1)-(a.match?.score??-1)||(sponsorWanted(config)?!!h1bHint(b)-!!h1bHint(a):0);
      if(difference) return difference;
    }
    return recentJobTime(b,context.at)-recentJobTime(a,context.at) || a.title.localeCompare(b.title);
  });
  return {jobs:visible,checking,nextScreeningExpiry,at:context.at};
}
// Official postings already share their identity across adapters. Keep distinct ATS IDs independently actionable.
// Other legacy feeds still group matching titles and locations.
function mergeLocations(jobs) {
  const rows=new Map(), byPlace=new Map();
  for(const job of jobs) {
    const place=job.official ? job.key||job.url||job.id : [normalized(job.company),normalized(job.title),normalized(job.location)].join('|');
    const key=job.official ? place : job.jdHash?[normalized(job.company),normalized(job.title),job.jdHash].join('|'):place;
    const row=rows.get(key)??byPlace.get(place);
    if(!row) { const created={job,others:[]}; rows.set(key,created); byPlace.set(place,created); continue; }
    if(job.official&&!row.job.official) { row.others.push(row.job); row.job=job; } else row.others.push(job);
    rows.set(key,row); byPlace.set(place,row);
  }
  return [...new Set(rows.values())];
}
// Recent: sections by day, a company's roles together. Best match: one ranked list.
function arrange(rows,at,sort) {
  if(sort==='match') return [{label:null,rows}];
  const sections=[];
  for(const row of rows) {
    const {job}=row;
    const label=recentJobDay(job,at);
    let section=sections.find(item=>item.label===label);
    if(!section) sections.push(section={label,rows:[]});
    section.rows.push(row);
  }
  for(const section of sections) {
    const order=[...new Set(section.rows.map(row=>normalized(row.job.company)))];
    section.rows.sort((a,b)=>order.indexOf(normalized(a.job.company))-order.indexOf(normalized(b.job.company)));
  }
  return sections;
}
function referenceDiscover(data,{query='',sort='match',limit=70,targeted='',now=Date.now,h1bHint=()=>null}={}) {
  const tracked=trackedJobs(data.jobs,data.apps);
  const {jobs,checking,nextScreeningExpiry,at}=filteredJobs(data,tracked,{query,sort,targeted,now,h1bHint});
  const active=data.sources.filter(source=>source.enabled).length;
  const merged=mergeLocations(jobs);
  const subset=merged.slice(0,limit);
  const hasListings=active>0||data.jobs.length>0;
  const count=merged.length;
  const includesUndated=!!normalized(query)&&jobs.some(job=>freshness(job,data.config.preferences.freshnessHours,now())==='unknown');
  return {checking,nextScreeningExpiry,at,hasListings,count,includesUndated,hasMore:count>subset.length,
    sections:count?arrange(subset,at,sort):[]};
}

function compare(data,options) {
  // Compare full row objects, duplicate groups, section labels and order, including rows below the default limit.
  const actual=computeDiscover(data,options);
  assert.deepEqual(actual,referenceDiscover(data,options));
  return actual;
}

test('Discover matches the original result computation across randomized snapshots',()=>{
  const random=seededRandom(303);
  const pick=values=>values[Math.floor(random()*values.length)];
  for(let seed=1;seed<=50;seed++) {
    const at=BENCH_TIME+Math.floor(random()*48-24)*3_600_000;
    const data=discoverFixture({count:140,applications:8,seed,at});
    const preferences={...data.config.preferences,freshnessHours:pick([24,72,168,720]),
      titles:pick([[],['Platform Engineer'],['Machine Learning Engineer','Data Scientist']]),
      aliases:pick([[],['Systems Engineer']]),locations:pick([[],['Seattle','New York']]),
      employmentType:pick([[],['Full-time']]),minimumPay:pick([null,100000]),
      strictUnknown:pick([true,false]),maxYears:pick([null,3])};
    data.config={...data.config,preferences};
    const row=pick(data.jobs);
    const options={now:()=>at,limit:Infinity,sort:pick(['match','recent']),h1bHint:job=>job.company.endsWith('2')};
    for(const query of ['', 's', 'so', 'sof', 'soft', 'softw', 'US remote','Seattle, WA','FedEx',row.company,
      pick(data.sources).name,'···']) compare(data,{...options,query,limit:pick([0,5,Infinity])});
    compare(data,{...options,targeted:row.id});
    const changed={...data,jobs:data.jobs.map(job=>job===row?{...job,title:'Software Engineer',hidden:!job.hidden,
      location:'Toronto, Canada',countries:['Canada'],key:'replacement',url:'https://example.org/careers/jobs/new',urls:[],keys:[]}:job)};
    compare(changed,{...options,targeted:row.id,query:'softw'});
    compare({...changed,config:{...changed.config,preferences:{...preferences,titles:[],strictUnknown:false,
      sponsorship:'Unspecified',workMode:[]}}},options);
    compare({...changed,apps:pick([[],changed.apps.slice(0,4),[...changed.apps,{id:'linked',jobId:row.id}]])},
      {...options,now:()=>at+24*3_600_000});
  }
});

test('Discover rechecks prefix searches, replaced tracking descriptors and time boundaries',()=>{
  const hour=3_600_000, at=BENCH_TIME, time=offset=>new Date(at+offset).toISOString();
  const posting=(id,extra={})=>({id,active:true,official:true,provider:'greenhouse',company:'Example',
    url:'https://job-boards.greenhouse.io/example/jobs/'+id,title:'Software Engineer',location:'Seattle, WA',
    firstSeenAt:time(-hour),postedAt:time(-hour),jd:'Job description',...extra});
  const software=posting('12345');
  const queued=posting('12346',{jd:''});
  const unknown=posting('12347',{provider:'workday',title:'Software Tester',location:'Remote',jd:''});
  const undated=posting('12348',{postedAt:undefined});
  const leadSource=discoverFixture({count:1,applications:0}).sources.at(-1);
  const lead=posting('12349',{official:false,company:'FedEx',lead:true,postedAt:undefined,listedAt:time(-24*hour),
    sourceIds:[leadSource.id]});
  const data={jobs:[software,queued,unknown,undated,lead],apps:[],sources:[leadSource],screening:new Set([queued.id,unknown.id]),
    config:{mode:'Active',preferences:{...PREFERENCES,freshnessHours:24}}};
  const ids=result=>result.sections.flatMap(section=>section.rows.map(row=>row.job.id));
  const options={now:()=>at,sort:'recent',limit:Infinity};
  assert.deepEqual(ids(compare(data,{...options,query:'so'})),[]);
  const prefix=compare(data,{...options,query:'sof'});
  assert.ok(ids(prefix).includes(software.id));
  assert.ok(prefix.includesUndated);
  assert.ok(ids(prefix).includes(queued.id));
  assert.ok(!ids(prefix).includes(unknown.id));
  assert.equal(prefix.checking,1);
  // Isolate each candidate to check which jobs contributed to the checking summary.
  for(const job of data.jobs) {
    const single={...data,screening:new Set([job.id])};
    const result=compare(single,{...options,query:'softw'});
    assert.equal(result.checking,Number(job===unknown));
    const expired=compare(single,{...options,query:'softw',now:()=>at+hour});
    assert.equal(expired.checking,0);
    if(job===queued) assert.ok(ids(expired).includes(job.id));
    if(job===unknown) assert.ok(!ids(expired).includes(job.id));
  }
  assert.ok(ids(compare(data,options)).includes(lead.id));
  assert.ok(!ids(compare(data,{...options,now:()=>at+1})).includes(lead.id));
  const tracked={...data,apps:[{id:'manual',url:software.url,company:'Different spelling',title:software.title}]};
  assert.ok(!ids(compare(tracked,options)).includes(software.id));
  const replacement={...software,url:'https://job-boards.greenhouse.io/example/jobs/54321'};
  assert.ok(ids(compare({...tracked,jobs:[replacement,...data.jobs.slice(1)]},options)).includes(software.id));
  const newPreferences={...data.config.preferences,excludeTitles:['Software Engineer']};
  assert.ok(!ids(compare({...data,config:{...data.config,preferences:newPreferences}},options)).includes(software.id));
  assert.ok(ids(compare(data,options)).includes(software.id));
});

test('Discover retains both the Amazon URL identity and an explicit requisition on a legacy application',()=>{
  const at=BENCH_TIME, postedAt=new Date(at).toISOString();
  const jobs=['123456','234567'].map(id=>({id,active:true,official:true,company:'Amazon',title:'Software Engineer',
    url:'https://www.amazon.jobs/en/jobs/'+id,location:'Seattle, WA',jd:'Job description',firstSeenAt:postedAt,postedAt}));
  const data={jobs,apps:[{id:'legacy',company:'Amazon',title:'Software Engineer',url:jobs[0].url+'///',requisition:jobs[1].id}],
    sources:[],screening:new Set(),config:{preferences:PREFERENCES}};
  assert.equal(compare(data,{now:()=>at}).count,0);
});
