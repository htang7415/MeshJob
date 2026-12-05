import { freshness, jobSearchWords, matchesJobWords, normalized, preferenceDecision, queryPreferences } from './domain.js';
import { DISCOVER_SCREENING_MS, discoverVisibility, recentJobDay, recentJobTime, resolvedLeadKeys } from './discover-visibility.js';
import { listLeadEmployer } from './official-postings.js';
import { PRIORITY_EMPLOYERS } from './priority-employers.js';
import { DISCOVERY_EMPLOYERS } from './default-job-boards.js';
import { trackedJobs } from './tracker.js';

const knownCompanies=new Set([...PRIORITY_EMPLOYERS,...DISCOVERY_EMPLOYERS.map(source=>source.name)].map(normalized));

// tableCache replaces changed job rows and reuses the remaining objects across dashboard visits.
const trackingDescriptions=new WeakMap();
const jobFacts=new WeakMap();
const preferenceCaches=new WeakMap();
const resolvedCaches=new WeakMap();

export function trackedDiscoverJobs({jobs,apps}) {
  return trackedJobs(jobs,apps,trackingDescriptions);
}
function factsFor(job) {
  let facts=jobFacts.get(job);
  if(!facts) {
    facts={company:normalized(job.company)};
    jobFacts.set(job,facts);
  }
  return facts;
}

function filteredJobs(data,tracked,{query:input,sort,targeted,now,h1bHint}) {
  const {config,jobs}=data;
  const name=normalized(input), query=name?input:'';
  const companySources=new Set(name?data.sources.filter(source=>normalized(source.name)===name).map(source=>source.id):[]);
  const companyQuery=!!name&&(knownCompanies.has(name)||companySources.size>0||jobs.some(job=>factsFor(job).company===name));
  // Search bypasses title preferences, so it uses a separate decision cache for the same settings snapshot.
  const saved=config.preferences;
  let caches=preferenceCaches.get(saved);
  if(!caches) {
    caches={regular:new WeakMap(),search:new WeakMap()};
    preferenceCaches.set(saved,caches);
  }
  const preferences=query?queryPreferences(saved):saved;
  const decisions=query?caches.search:caches.regular;
  const words=name?name.split(' '):null;
  let resolvedLeads=resolvedCaches.get(jobs);
  if(!resolvedLeads) {
    resolvedLeads=resolvedLeadKeys(jobs);
    resolvedCaches.set(jobs,resolvedLeads);
  }
  const context={at:now(),screening:data.screening,tracked,targeted,query,name,listCompany:listLeadEmployer(query),companyQuery,companySources,
    rowFacts:factsFor,resolvedLeads,
    matchesQuery:words?(job,facts,country)=>matchesJobWords(facts.words??=jobSearchWords(job,country),words):()=>true,
    eligible:(job,country)=>{
      let eligible=decisions.get(job);
      if(eligible===undefined) {
        eligible=preferenceDecision(job,preferences,country).eligible;
        decisions.set(job,eligible);
      }
      return eligible;
    }};
  const visible=[];
  let checking=0, nextScreeningExpiry=Infinity;
  for(const job of jobs) {
    const visibility=discoverVisibility(job,preferences,context);
    if(visibility==='visible') visible.push(job);
    if(visibility==='checking') {
      checking++;
      nextScreeningExpiry=Math.min(nextScreeningExpiry,Date.parse(job.firstSeenAt)+DISCOVER_SCREENING_MS);
    }
  }
  const recentTimes=new Map(), sponsors=new Map();
  const recent=job=>{
    if(!recentTimes.has(job)) recentTimes.set(job,recentJobTime(job,context.at));
    return recentTimes.get(job);
  };
  const sponsored=job=>{
    if(!sponsors.has(job)) sponsors.set(job,!!h1bHint(job));
    return sponsors.get(job);
  };
  const prioritizeSponsors=config.preferences.sponsorship==='Required';
  visible.sort((a,b)=>{
    if(a.id===targeted) return -1;if(b.id===targeted) return 1;
    if(sort==='match') {
      // At an equal score, an employer that has sponsored H-1B before comes first when sponsorship is required.
      const difference=(b.match?.score??-1)-(a.match?.score??-1)||(prioritizeSponsors?sponsored(b)-sponsored(a):0);
      if(difference) return difference;
    }
    return recent(b)-recent(a) || a.title.localeCompare(b.title);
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
export function computeDiscover(data,{query='',sort='match',limit=70,targeted='',now=Date.now,h1bHint=()=>null}={}) {
  const tracked=trackedDiscoverJobs(data);
  const {jobs,checking,nextScreeningExpiry,at}=filteredJobs(data,tracked,{query,sort,targeted,now,h1bHint});
  const active=data.sources.some(source=>source.enabled);
  const merged=mergeLocations(jobs);
  const subset=merged.slice(0,limit);
  const hasListings=active||data.jobs.length>0;
  const count=merged.length;
  const includesUndated=!!normalized(query)&&jobs.some(job=>freshness(job,data.config.preferences.freshnessHours,now())==='unknown');
  return {checking,nextScreeningExpiry,at,hasListings,count,includesUndated,hasMore:count>subset.length,
    sections:count?arrange(subset,at,sort):[]};
}
