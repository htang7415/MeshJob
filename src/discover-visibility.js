import { routedEmployer, unverifiedListJob } from './list-lead.js';
import { freshness, matchesJobQuery, normalized, postingCalendarDay, preferenceDecision, usStatus, validDate, workdayRelativePostingDate } from './domain.js';
import { jobrightMatchKey, jobrightPosting } from './jobright.js';
import { listLeadEmployer } from './official-postings.js';

export const DISCOVER_SCREENING_MS=2*3_600_000;

// 'checking' counts otherwise matching official jobs awaiting country evidence.
export function discoverVisibility(job, preferences, {
  at, screening, tracked, rowFacts, matchesQuery, eligible, targeted='', query='', name='', listCompany, companyQuery, companySources, resolvedLeads
}) {
  const isTargeted=job.id===targeted;
  if(tracked?.has(job.id)||!isTargeted&&(!job.active||job.hidden)) return 'hidden';
  const facts=rowFacts?.(job);
  const country=facts?(facts.country??=usStatus(job)):usStatus(job);
  if(country==='non-us' || isTargeted&&country!=='us') return 'hidden';
  const age=isTargeted?null:freshness(job,preferences.freshnessHours,at,at);
  if(age==='older') return 'hidden';
  const {employer,listLead,excluded}=facts?(facts.posting??=discoverPostingFacts(job)):discoverPostingFacts(job);
  if(excluded) return 'hidden';
  if(isTargeted) return 'visible';
  // A Jobright lead whose official posting is stored is shown only as that official job.
  if(listLead&&resolvedLeads&&jobrightPosting(job.url)&&resolvedLeads.has(jobrightMatchKey(job))) return 'hidden';
  if(job.pendingRead&&!listLead) return 'hidden';

  const datedLead=listLead&&validDate(job.listedAt);
  if(datedLead&&Date.parse(job.listedAt)<at-preferences.freshnessHours*3_600_000) return 'hidden';
  if(age==='unknown'&&!(listLead&&!datedLead||query&&job.official)) return 'hidden';

  const matches=listCompany?employer===listCompany:companyQuery?
    (facts?.company??normalized(job.company))===name||job.sourceIds?.some(id=>companySources?.has(id)):
    matchesQuery?matchesQuery(job,facts,country):matchesJobQuery(job,query);
  if(!matches||!(eligible?eligible(job,country):preferenceDecision(job,preferences,country).eligible)) return 'hidden';

  if(country==='us') return 'visible';
  const needsDetails=job.provider==='workday' ? !job.workdayCountryChecked : !job.jd&&!job.screeningVersion;
  if(screening?.has(job.id)&&job.official&&needsDetails&&!job.detailError&&!job.detailFailedAt) {
    const firstSeen=Date.parse(job.firstSeenAt);
    if(firstSeen<=at&&firstSeen>at-DISCOVER_SCREENING_MS) return 'checking';
  }
  return 'hidden';
}

function discoverPostingFacts(job) {
  const employer=listLeadEmployer(job.company);
  const unverified=unverifiedListJob(job);
  const listLead=employer&&unverified;
  return {employer,listLead,excluded:!listLead&&(jobrightPosting(job.url)||unverified||!job.official&&routedEmployer(job.company))};
}

export function sidebarNewJobs(jobs, preferences, tracked, at=Date.now()) {
  return jobs.filter(job=>job.official&&discoverVisibility(job,preferences,{at,tracked})==='visible'&&
    ['verified','detected'].includes(freshness(job,preferences.freshnessHours,at,at)))
    .sort((a,b)=>recentJobTime(b,at)-recentJobTime(a,at)).slice(0,5);
}

export function recentJobTime(job, at=Date.now()) {
  const relative=workdayRelativePostingDate(job,at);
  if(relative) return Date.parse(relative);
  const day=postingCalendarDay(job);
  const calendarTime=day?Date.parse(day+'T00:00:00'):NaN;
  return Number.isFinite(calendarTime)?calendarTime:Date.parse(job.postedAt||job.postedAfter||job.listedAt||job.firstSeenAt)||0;
}

export function recentJobDay(job, at=Date.now()) {
  const start=date=>new Date(date.getFullYear(),date.getMonth(),date.getDate()).getTime();
  const days=Math.round((start(new Date(at))-start(new Date(recentJobTime(job,at))))/86_400_000);
  return days<=0?'Today':days===1?'Yesterday':days<7?'Earlier this week':'Earlier';
}

// Company|title|location keys of stored jobs confirmed on an official page, for hiding the Jobright lead they resolve.
export function resolvedLeadKeys(jobs) {
  const keys=new Set();
  for(const job of jobs) {
    if(!job.active||jobrightPosting(job.url)||!(job.official||job.verifiedBy)) continue;
    const key=jobrightMatchKey(job);
    if(key) keys.add(key);
  }
  return keys;
}
