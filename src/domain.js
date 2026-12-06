import { levelRange, normalizeLevels, US_REGION_OPTIONS } from './preferences.js';

export const STAGES = ['Preparing', 'Applied', 'OA', 'Interview', 'Offer', 'Rejected', 'Withdrawn', 'Accepted'];
export const DISCOVERY_HOURS = 30 * 24;
// Daily Claude search times, local wall clock (spec 3.3); the user can set 1 to 6 of them.
export const SLOTS = ['10:00','14:00','18:00'];
export const searchTimes = values => [...new Set((Array.isArray(values) ? values : String(values ?? '').split(/[\s,;]+/))
  .map(value => /^(\d{1,2}):([0-5]\d)$/.exec(String(value).trim())).filter(match => match && Number(match[1]) < 24)
  .map(match => match[1].padStart(2,'0') + ':' + match[2]))].sort().slice(0,6);
export const PREFERENCES = {
  titles: [], aliases: [], seniority: [], employmentType: [], locations: [], workMode: [], freshnessHours: DISCOVERY_HOURS,
  sponsorship: 'Unspecified', minimumPay: null, period: 'year', industries: [], companies: [],
  skills: [], excludeCompanies: [], excludeTitles: [], maxYears: null, strictUnknown: false
};
export const DEFAULTS = {
  mode: 'Active', generation: 0, onboarded: false, preferences: PREFERENCES, profile: {}, slots: SLOTS,
  searchesPerRound: 6, budget: 10, dailyBudget: 2, autoMatch: true, dailySearch: true,
  model: 'claude-haiku-5-5', draftModel: 'claude-haiku-5-5', directAlerts: true,
  gmail: false, mailProvider: 'gmail', markRead: false, gmailDays: 14, jdDays: 30
};
const TRACKING = /^(utm_\w+|gh_src|lever-source|source|fbclid|gclid|ref_src)$/i;
const PRIVATE_QUERY = /^(?:access_token|id_token|refresh_token|sessionid|session_id|candidateId|applicationToken|authToken|token)$/i;
const MEANINGFUL_QUERY = ['gh_jid', 'jobId', 'job_id', 'requisitionId'];
const DENIED = /(^|\.)(linkedin\.com|jobright\.ai|simplify\.jobs|ycombinator\.com|workatastartup\.com|localhost|local|internal|test)$/i;

export const AMAZON_HOSTS = ['amazon.jobs','www.amazon.jobs'];
export const ATS_ORIGINS = ['https://*.greenhouse.io/*','https://*.ashbyhq.com/*','https://*.lever.co/*','https://*.myworkdayjobs.com/*',
  'https://*.myworkdaysite.com/*','https://*.smartrecruiters.com/*','https://*.workable.com/*',
  ...AMAZON_HOSTS.map(host=>'https://'+host+'/*'),'https://www.comeet.com/*'];
// Granted at install (manifest host_permissions): job application sites plus the public job lists MeshJob reads.
export const LIST_ORIGINS = ['https://raw.githubusercontent.com/*','https://hn.algolia.com/*'];
export const nowISO = () => new Date().toISOString();
export const trim = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export const normalized = value => trim(value).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();
export const structuredValue = value => {
  if (typeof value !== 'string' || !/^\s*[\[{]/.test(value)) return false;
  try {
    const parsed=JSON.parse(value);
    return parsed!==null && typeof parsed==='object';
  } catch {
    return /^\s*(?:\[\s*)?\{\s*"[^"]+"\s*:/.test(value);
  }
};
export const list = value => Array.isArray(value) ? value.map(trim).filter(Boolean) : String(value ?? '').split(/[,\n]/).map(trim).filter(Boolean);
export function distinctValues(value) {
  if (structuredValue(value)) return [];
  const unique=new Map();
  for(const entry of list(value)) {
    if(!structuredValue(entry)&&!/^"[\w$-]+"\s*:/.test(entry)&&!unique.has(entry.toLowerCase())) unique.set(entry.toLowerCase(),entry);
  }
  return [...unique.values()];
}
export const validDate = value => !!value && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) && Number.isFinite(Date.parse(value));
export const exactDate = (value, at = Date.now()) => validDate(value) && /T\d{2}:\d{2}.*(?:Z|[+-]\d\d:\d\d)$/i.test(value) && Date.parse(value) <= at;
export const uid = () => crypto.randomUUID();
export const JOB_DESCRIPTION_LIMIT = 48_000;
export const workdayTenant = host => /^([\w-]+)\.wd\d+\.myworkdayjobs\.com$/.exec(host)?.[1];
const workdayEmployers = new Map([
  ['jda.wd5','Blue Yonder'],['cvshealth.wd1','CVS Health'],['abbott.wd5','Abbott'],['target.wd5','Target'],
  ['cigna.wd5','Cigna'],['humana.wd5','Humana'],['toyota.wd503','Toyota'],['msd.wd5','Merck'],['spgi.wd5','S&P Global'],
  ['ebay.wd5','eBay'],['pfizer.wd1','Pfizer'],['etsy.wd5','Etsy'],['gehc.wd5','GE HealthCare'],
  ['cmegroup.wd1','CME Group'],['expedia.wd108','Expedia'],['factset.wd108','FactSet'],
  ['paloaltonetworks.wd5','Palo Alto Networks'],['crowdstrike.wd5','CrowdStrike'],
  ['cat.wd5','Caterpillar'],['rockwellautomation.wd1','Rockwell Automation'],
  ['homedepot.wd5','Home Depot'],['ouryahoo.wd5','Yahoo'],['analogdevices.wd1','Analog Devices'],
  ['globalfoundries.wd1','GlobalFoundries'],['fiserv.wd5','Fiserv'],['vanguard.wd5','Vanguard'],
  ['usbank.wd1','U.S. Bank'],['tmobile.wd1','T-Mobile'],['att.wd1','AT&T'],['nike.wd1','Nike'],
  ['medtronic.wd1','Medtronic'],['amgen.wd1','Amgen'],['gilead.wd1','Gilead Sciences'],
  ['bristolmyerssquibb.wd5','Bristol Myers Squibb']
]);
const workdaySuffix = '.myworkdayjobs.com';
export const workdayEmployer = host => host?.endsWith(workdaySuffix) ? workdayEmployers.get(host.slice(0,-workdaySuffix.length))??'' : '';
export const WORKDAY_ENTITY_CODE = /^\d{3,6} (?:- *)?(?=\p{L}.)/u;
const WORKDAY_ENTITY_SUFFIX = /(?: *, *| +)(?:USA|US|U\.S\.|United States|Inc\.?|LLC|L\.L\.C\.|Corp\.?|Corporation|Ltd\.?|Limited)$/i;
// Workday may list a legal entity where mail names the employer (spec 7).
export function cleanWorkdayCompany(name) {
  const original=trim(name);
  const company=original.replace(WORKDAY_ENTITY_CODE,'').replace(WORKDAY_ENTITY_SUFFIX,'').replace(WORKDAY_ENTITY_SUFFIX,'');
  return company.length>=2 ? company : original;
}
// Site chrome read as a job: a logo label, a skip link or menu items run together ("Tesla homepageCareersSkip to
// main content"). None of these is ever a job title or employer.
export function pageChromeText(value) {
  const text=trim(value);
  return !text || /skip to (?:the )?(?:main )?content|\bhomepage|\blogo$|^(?:home|menu|careers?|jobs?|search(?: (?:for )?jobs)?|job search|apply(?: now)?|join (?:us|our team)|work with us)$/i.test(text);
}
const careerBrand = text =>
  /^(?:work(?:ing)? with us|join (?:us|our team))\s*[|:–—-]\s*(.+)$/i.exec(text)?.[1] ??
  /^(?:(?:build (?:your )?)?careers?|jobs?|work(?:ing)?|life) (?:at|with) (.+)$/i.exec(text)?.[1] ??
  /^join (.+)$/i.exec(text)?.[1] ??
  /^(.+?)\s*[-–—|:]?\s+(?:careers?|jobs?)(?: site| portal| page)?$/i.exec(text)?.[1];

// A career site name may wrap the employer's name in a slogan.
export function siteCompany(siteName) {
  const text=trim(siteName);
  const name=trim(careerBrand(text) ?? text);
  return pageChromeText(text) || pageChromeText(name) || /^(?:us|our|your|the team)\b|\b(?:build your|join our)\b/i.test(name) ? '' : name;
}
export function usableWorkdayCompany(name,tenant) {
  const label=normalized(name);
  return !!label&&label!==normalized(tenant)&&!/^(?:(?:external|internal|global|candidate) )?(?:careers?|jobs?)(?: home| site| portal| page)?$|^(?:workday|logo|search for jobs)$/.test(label);
}
// ATS pages name the employer in the tab title around the job title: "Job Application for <title> at <company>"
// (Greenhouse), "<company> - <title>" (Lever), "<title> - <company> - Application" (Workable).
export function companyFromPageTitle(pageTitle,jobTitle) {
  const page=trim(pageTitle), job=trim(jobTitle);
  if(!page||!job) return '';
  const at=/^job application for (.+) at (.+)$/i.exec(page);
  if(at&&normalized(at[1])===normalized(job)) return trim(at[2]);
  const parts=page.split(/\s+[-–|]\s+/).map(trim).filter(part=>part&&!/^(?:application|apply|careers?|jobs?)$/i.test(part));
  const index=parts.findIndex(part=>normalized(part)===normalized(job));
  if(index<0||parts.length!==2) return '';
  return parts[1-index];
}
// "Affirm Logo", "Veeva Systems logo" → the employer; the ATS's own logo is not.
export const companyFromLogo=alts=>alts.map(alt=>/^(.+?)\s+logo$/i.exec(trim(alt))?.[1]).find(name=>name&&!/^(?:lever|greenhouse|workable|ashby|workday)$/i.test(name))??'';
// Logo labels carry site chrome around the name ("Logo search for jobs", "HPE Logo search for jobs" → "HPE").
const WORKDAY_CHROME=/\b(?:company )?logo\b|\bsearch (?:for )?(?:jobs|careers|openings)\b|\bhome ?page\b/gi;
export const workdayChromeFree=value=>trim(String(value??'').replace(WORKDAY_CHROME,' ').replace(/^[\s,:|–-]+|[\s,:|–-]+$/g,''));
export const workdayChromeCompany=value=>!!trim(value)&&workdayChromeFree(value)!==trim(value).replace(/^[\s,:|–-]+|[\s,:|–-]+$/g,'');
export function workdayPageCompany({organization,siteName,catalogName,headerTitle,logoLabels=[],board,tenant,employerQuestion}) {
  const brand=board?.match(/^([\w-]+)[_-](?:careers|jobs)$/i)?.[1]?.replace(/[_-]+/g,' ').replace(/\b[a-z]/g,char=>char.toUpperCase());
  const heading=trim(headerTitle);
  const headerBrand=/^(?:careers|jobs) (?:at|with) /i.test(heading)?heading:'';
  for(const raw of [organization,siteName,catalogName,...logoLabels,headerBrand,brand]) {
    const label=workdayChromeFree(raw);
    if(!label) continue;
    const named=careerBrand(label) && siteCompany(label);
    const name=cleanWorkdayCompany(named??label.replace(/\s*[-–:]?\s+(?:search for jobs|careers|logo)$/i,''));
    if(/^(?:external|internal|global|candidate|default|corporate|us|uk|company)$/i.test(name)) continue;
    if(usableWorkdayCompany(name) || named&&normalized(name)===normalized(tenant)) return name;
  }
  // When the branded header is image-only, the previous-employment field can confirm a short tenant name.
  const employer=String(employerQuestion??'').match(/\b(?:for|by|at|with)\s+([\p{Lu}][\p{L}\p{N}-]*)\b/gu)??[];
  return employer.map(phrase=>phrase.split(/\s+/).at(-1)).find(name=>normalized(name)===normalized(tenant))??'';
}
export async function hash(value) {
  const data = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), n => n.toString(16).padStart(2, '0')).join('');
}

export function httpUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url;
  } catch { return null; }
}
export function publicUrl(value) {
  const url = httpUrl(value);
  if (!url || url.protocol !== 'https:' || url.port || !url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname) || url.hostname.endsWith('.') || DENIED.test(url.hostname)) return null;
  return url;
}

export function workableApplication(value) {
  const url=publicUrl(value);
  return url?.hostname==='apply.workable.com'&&/^\/[^/]+\/j\/[^/]+\/apply\/?$/i.test(url.pathname);
}

export function amazonPosting(value) {
  const url=publicUrl(value);
  if(!url || !AMAZON_HOSTS.includes(url.hostname)) return null;
  const application=/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?applicant\/jobs\/(\d{5,12})\/apply\/?$/i.exec(url.pathname);
  const listing=/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?jobs\/(\d{5,12})(?:\/[^/]+)?\/?$/i.exec(url.pathname);
  const id=(application??listing)?.[1];
  return id ? {id,key:'amazon-jobs:'+id,application:!!application} : null;
}

// Amazon's applicant portal lands on this page after a submit: /en-US/applicant/jobs/<id>/summary?result=success.
export const AMAZON_PORTAL_HOST='account.amazon.jobs';
export function amazonSubmitted(value) {
  const url=publicUrl(value);
  if(url?.hostname!==AMAZON_PORTAL_HOST || url.searchParams.get('result')!=='success') return null;
  const id=/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?applicant\/jobs\/(\d{5,12})\/summary\/?$/i.exec(url.pathname)?.[1];
  return id ? {id,key:'amazon-jobs:'+id} : null;
}

export function comeetPosting(value) {
  const url=publicUrl(value);
  if(!url) return null;
  const application=url.hostname==='www.comeet.co';
  const pattern=application ? /^\/jobs\/([a-z0-9]+\.[a-z0-9]+)\/([a-z0-9]+\.[a-z0-9]+)\/apply\/?$/i :
    /^\/jobs\/[\w-]+\/([a-z0-9]+\.[a-z0-9]+)\/[^/]+\/([a-z0-9]+\.[a-z0-9]+)\/?$/i;
  if(!application && url.hostname!=='www.comeet.com') return null;
  const match=pattern.exec(url.pathname);
  if(!match) return null;
  const [,board,id]=match;
  return {board:board.toLowerCase(),id,key:'comeet:'+board.toLowerCase()+':'+id.toLowerCase(),origin:url.origin,application};
}

export function canonicalUrl(value) {
  const url = httpUrl(value);
  if (!url) return '';
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (PRIVATE_QUERY.test(key) && !(key==='token' && /(?:^|\.)greenhouse\.io$/.test(url.hostname) && /^\d+$/.test(url.searchParams.get(key)))) url.searchParams.delete(key);
    else if (TRACKING.test(key) && !(key.toLowerCase() === 'source' && !/(greenhouse\.io|ashbyhq\.com|lever\.co|myworkdayjobs\.com)$/.test(url.hostname))) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.href;
}
export function hasJobPath(value) {
  const url = httpUrl(value);
  return !!url && (url.pathname.split('/').filter(Boolean).length >= 2 || MEANINGFUL_QUERY.some(key => url.searchParams.has(key)));
}
export const workdayRelativeDay=label=>/^posted (today|yesterday)$/i.exec(String(label??'').trim())?.[1].toLowerCase();

export function workdayRelativePostingDate(job, at) {
  if (job.official && job.provider==='workday' && validDate(job.postingLabelDay) &&
    workdayRelativeDay(job.postingLabel) && validDate(job.postedAfter) &&
    (!exactDate(job.postedAt,at) || job.dateEvidence?.kind==='Workday.startDate')) return job.postedAfter;
  return null;
}

export function postingCalendarDay(job) {
  const evidence=job.dateEvidence;
  if(evidence?.precision==='day'||['Workday.startDate','Amazon Careers posting date'].includes(evidence?.kind))
    return (evidence.date||job.postedAt)?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]??null;
  const date=job.postedAt||evidence?.date;
  return /^\d{4}-\d{2}-\d{2}$/.test(date??'')?date:null;
}

// New needs strong evidence; old needs any credible earlier timestamp (spec 3.3).
export function freshness(job, hours = 24, at = Date.now(), postedAtAsOf) {
  const floor = at - hours * 3_600_000;
  if (job.repost || validDate(job.validThrough) && Date.parse(job.validThrough) < at) return 'older';
  const relativeDate=workdayRelativePostingDate(job,postedAtAsOf);
  if (job.active && relativeDate) return Date.parse(relativeDate) >= floor ? 'detected' : 'older';
  if (job.active && job.official && exactDate(job.postedAt, postedAtAsOf)) return Date.parse(job.postedAt) >= floor ? 'verified' : 'older';
  if (validDate(job.ageFloor) && Date.parse(job.ageFloor) < floor) return 'older';
  if (job.active && job.official && (job.dateEvidence?.precision==='day'||job.dateEvidence?.kind==='Amazon Careers posting date') &&
    Date.parse(job.dateEvidence.earliest)>=floor) return 'detected';
  if (job.active && job.official && validDate(job.postedAfter) && Date.parse(job.postedAfter)>=floor) return 'detected';
  if (validDate(job.firstSeenAt) && Date.parse(job.firstSeenAt) < floor) return 'older';
  // Absent from the previous complete check, or listed inside the window by an aggregated list.
  if (job.active && !job.reopenedAt && (job.lastAbsentAt || validDate(job.listedAt) && Date.parse(job.listedAt) >= floor)) return 'detected';
  return 'unknown';
}
export const earliest = (...values) => values.filter(validDate).sort((a,b)=>Date.parse(a)-Date.parse(b))[0] ?? null;

const has = (pattern, text) => pattern.test(text);
const LADDER = n => n <= 3 ? 'Entry' : n === 4 ? 'Mid' : n === 5 ? 'Senior' : 'Staff+';
const LEVEL_WORDS = {intern:'Intern',entry:'Entry',junior:'Entry',mid:'Mid',senior:'Senior',staff:'Staff+',principal:'Staff+'};
const WORD = '(?:'+Object.keys(LEVEL_WORDS).join('|')+')(?:[- ]level)?';
// The description names the levels a role is open to: "open to senior or staff level candidates".
const OPEN_LEVELS = new RegExp('\\b(?:open to|hiring (?:at|for)|consider(?:ing)?|level(?:ed)? (?:at|as)|filled at|hire at)\\s+(?:the |either |both |an? )?('
  + WORD + '(?:\\s*(?:,|/|&|\\bor\\b|\\band\\b)\\s*(?:or |and )?' + WORD + ')+)\\s+(?:levels?|roles?|positions?|candidates?|engineers?)\\b', 'i');
// A title can name several levels ("Senior/Staff", "Software Engineer II/III", "L4–L6", "Senior+"); the description can
// add them when it says the role is open to several. One level found keeps the single reading below.
export function levelOf(title, jd = '') {
  const raw = String(title ?? '').toLowerCase();
  const found = new Set(raw.split(/\/|,|\||\bor\b/).map(part => titleLevel(part)).filter(Boolean));
  const ladder = /\b([le])([3-8])\s*(?:-|–|—|to|\/)\s*\1?([3-8])\b/.exec(raw);
  if (ladder) for (let n = Math.min(+ladder[2], +ladder[3]); n <= Math.max(+ladder[2], +ladder[3]); n++) found.add(LADDER(n));
  if (/\bsenior\s*\+/.test(raw)) ['Senior','Staff+'].forEach(level => found.add(level));
  if (/\bmid\s*[-–]\s*senior\b/.test(raw)) ['Mid','Senior'].forEach(level => found.add(level));
  const open = OPEN_LEVELS.exec(String(jd ?? '').slice(0,20000));
  if (open && found.size <= 1) for (const [word] of open[1].toLowerCase().matchAll(new RegExp(Object.keys(LEVEL_WORDS).join('|'), 'g'))) found.add(LEVEL_WORDS[word]);
  if (found.size > 1) return levelRange([...found]);
  return titleLevel(title) || yearsLevel(minYears(jd));
}
function titleLevel(title) {
  const role = ' '+normalized(title)+' ';
  if (has(/ (?:intern|internship|apprentice|co op|coop) /, role)) return 'Intern';
  // An explicit early-career marker wins over words like "Staff" in "Member of Technical Staff, New Grad".
  if (has(/ (?:new grad|new graduate|graduate(?! recruit| admissions)|university grad|recent graduate|early career|early in career|entry level|campus hire|college hire|university hire) /, role)) return 'Entry';
  if (has(/ (?:engineering|software|development|data science|machine learning|research) manager | director | head of | vp | vice president | chief /, role)) return 'Manager';
  // Years stated in the title ("Software Engineer (0-2 years)") decide the level before any bare number does.
  const years = / (\d{1,2})(?: (?:to )?\d{1,2})? (?:years?|yrs?) /.exec(role);
  if (years && Number(years[1]) <= 20) return yearsLevel(Number(years[1]));
  // "Member of Technical Staff" is a title, not a level; a plain "Fellow" is usually an early-career program.
  if (has(/(?<!technical) (?:senior staff|staff|principal|distinguished|senior fellow) (?!nurse |accountant |pharmacist |physician |assistant )/, role)) return 'Staff+';
  if (has(/ (?:senior|sr|lead|iii|iv|3|4) /, role)) return 'Senior';
  if (has(/ (?:entry|junior|jr|trainee) /, role) || has(/ associate (?:software|engineer|developer|data|product|ml|analyst|consultant|scientist|designer|accountant|researcher) /, role)
    || has(/ (?:engineer|developer|scientist|analyst|level) (?:i|1) /, role)) return 'Entry';
  if (has(/ (?:ii|2|mid level|intermediate) /, role)) return 'Mid';
  return '';
}
// The level a stated minimum of years implies (0–1 Entry, 2–4 Mid, 5–7 Senior, 8+ Staff+).
export function yearsLevel(years) {
  if (years == null || !Number.isFinite(years)) return '';
  return years <= 1 ? 'Entry' : years <= 4 ? 'Mid' : years <= 7 ? 'Senior' : 'Staff+';
}
export const SCREENING_VERSION = 3;
export function experienceRequirement(text) {
  const clauses=String(text??'').slice(0,20000).split(/\n|;|(?<=[.!?])\s+/);
  const pattern=/\b(\d{1,2})\)?\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)\b(?:\s+[\w/-]+){0,6}?\s+(?:experience|industry)\b/gi;
  const found=[];
  let preferred=false;
  for(const raw of clauses) {
    const clause=trim(raw);
    if(!clause) continue;
    if(/^(?:(?:basic |minimum |required |preferred |desired |additional )?(?:qualifications|requirements)|what you (?:bring|need)|nice to have|bonus points)\s*:?$/i.test(clause))
      preferred=/\b(?:preferred|desired|additional|nice|bonus)\b/i.test(clause);
    const optional=/\b(?:preferred|desired|nice to have|a plus|bonus|ideally)\b/i.test(clause);
    const mandatory=/\b(?:required|minimum|at least|must)\b/i.test(clause);
    if(optional||preferred&&!mandatory) continue;
    for(const match of clause.matchAll(pattern)) {
      const years=Number(match[1]);
      if(years<=30) found.push({years,text:clause,mandatory});
    }
  }
  if(!found.length) return null;
  const explicit=found.filter(row=>row.mandatory);
  const choices=explicit.length?explicit:found;
  // Different degree or equivalent-experience paths must be read together.
  if(/\b(?:in lieu of|may be substituted|or equivalent (?:work |professional )?experience)\b|\b(?:or|alternatively)\b[^.;]{0,100}\b(?:degree|bachelor|master|ph\.?d)\b/i.test(clauses.join('\n')) ||
     new Set(choices.map(row=>row.years)).size>1) return null;
  return choices[0];
}
export const minYears=text=>experienceRequirement(text)?.years??null;

const ALIASES = [
  // Software specialties keep to themselves. The general role includes common specialties one way.
  ['software engineer','swe','software developer','software development engineer','software engineering','programmer','application developer','sde',
    'java developer','python developer','junior developer','product engineer','member of technical staff','mts','associate engineer','software * engineer','software * developer',
    '>backend engineer','>back end engineer','>backend developer','>frontend engineer','>front end engineer','>frontend developer','>full stack engineer','>fullstack engineer',
    '>full stack developer','>mobile engineer','>ios engineer','>android engineer','>ios developer','>android developer','>web developer','>founding engineer'],
  ['backend engineer','back end engineer','backend developer','back end developer','backend software engineer','back end software engineer','backend','back end','api engineer'],
  ['frontend engineer','front end engineer','frontend developer','front end developer','frontend','front end','ui engineer','web engineer','web developer'],
  ['full stack engineer','fullstack engineer','full stack developer','fullstack developer','full stack','fullstack'],
  ['mobile engineer','mobile developer','mobile software engineer','mobile web','mobile platform','mobile development','ios engineer','ios developer','android engineer','android developer','ios','android'],
  ['qa engineer','quality assurance engineer','qa automation engineer','sdet','software development engineer in test','software engineer in test','test automation engineer',
    'automation test engineer','software test engineer','software qa engineer','qa analyst','qa tester','software tester'],
  ['developer advocate','developer relations','devrel','developer evangelist','developer experience engineer','developer advocacy'],
  ['founding engineer','founding software engineer','founding * engineer'],
  ['compiler engineer','compiler','compilers'],
  ['graphics engineer','graphics software engineer','rendering engineer','graphics programmer'],
  ['distributed systems engineer','distributed systems'],
  ['gameplay engineer','gameplay programmer','game engineer','game programmer','game developer','engine programmer','gameplay'],
  ['research engineer','research software engineer','ml research engineer'],
  ['fde','forward deployed engineer','forward deployed * engineer','forward deployed engineering','forward deployed'],
  ['prompt engineer','prompt engineering'],
  // AI, data and research. One-way members let Data Scientist include Applied Scientist without widening the reverse search.
  ['ai infra','ai infrastructure','inference','ml systems','ml platform','machine learning infrastructure','model serving','model deployment','model runtime'],
  ['ai engineer','mle','machine learning engineer','machine learning engineering','applied ai','ml engineer','>research engineer','ai ml engineer','llm engineer','ml infrastructure','machine learning infrastructure','ml platform engineer'],
  ['data analyst','business intelligence analyst','analytics analyst','insights analyst','bi analyst','business intelligence developer'],
  ['data scientist','data science','decision scientist','product data scientist','>applied scientist','>machine learning scientist'],
  ['research scientist','research science','ai research scientist','>applied scientist','>machine learning scientist','>ai scientist'],
  ['applied scientist','applied science','machine learning scientist','ml scientist','applied ml scientist','ai scientist'],
  ['statistician','statistics','statistical analyst','>biostatistician'],
  ['biostatistician','biostatistics','clinical statistician','statistical programmer'],
  ['product analyst','product analytics','growth analyst','>product data scientist'],
  ['analytics manager','analytics lead','head of analytics','>data science manager','>manager data science','>head of data science'],
  ['data engineer','data engineering','analytics engineer','data platform engineer','data platform engineering','data infrastructure engineer','etl developer','big data engineer'],
  // Trading firms shorten Quantitative to Quant.
  ['quantitative researcher','quantitative research','alpha researcher','quantitative research analyst'],
  ['quantitative trader','quantitative trading','trader','algorithmic trader','systematic trader','trading analyst','trading associate','trading intern'],
  ['quantitative developer','quantitative engineer','quantitative software engineer','trading systems engineer','trading software engineer','algorithmic trading developer','strategy developer'],
  ['quantitative analyst','quantitative risk analyst','quantitative strategist'],
  // Production Engineer can mean SRE or manufacturing, so leave it to user aliases.
  ['devops engineer','devops','site reliability engineer','sre','platform engineer','infrastructure engineer','cloud engineer'],
  ['security engineer','security software engineer','security * engineer','product security','application security','appsec','infrastructure security','cloud security',
    'detection engineer','detection and response engineer'],
  ['security analyst','soc analyst','security operations','security operations analyst','threat analyst','threat intelligence','threat hunter','incident response',
    'detection and response','cyber analyst','cybersecurity analyst'],
  ['penetration tester','penetration testing','pentester','offensive security','red team','red teamer','ethical hacker'],
  ['grc analyst','grc','governance risk and compliance','security compliance','it compliance','security risk analyst'],
  ['security architect','cloud security architect'],
  ['it support specialist','it support','it support engineer','help desk','helpdesk','service desk','desktop support','it specialist','it technician','end user support','end user computing'],
  ['systems administrator','system administrator','sysadmin','linux administrator','windows administrator','it administrator'],
  ['network engineer','network administrator','network architect','network operations engineer','network * engineer'],
  ['it manager','it director','it lead','head of it','it operations manager','it operations','director of it'],
  ['database administrator','dba','database reliability engineer','database engineer'],
  ['it engineer','it systems engineer','corporate it engineer','enterprise systems engineer','corporate engineering','it * engineer'],
  ['business systems analyst','systems analyst','business systems','erp analyst'],
  ['salesforce administrator','salesforce admin','salesforce developer','salesforce engineer','crm administrator','crm developer','crm analyst'],
  ['erp consultant','sap consultant','sap * consultant','netsuite consultant','erp developer','workday consultant'],
  ['support engineer','technical support engineer','application support engineer','support * engineer','production support engineer'],
  // Product, UX, documentation and solutions engineering.
  ['technical program manager','tpm','technical program management'],
  ['product manager','product management','product lead','>product owner','associate product manager','apm','technical product manager','group product manager'],
  ['product owner','technical product owner'],
  ['product designer','ux designer','ui designer','experience designer','interaction designer'],
  ['ux researcher','user researcher','design researcher','ux research','user research','design research'],
  ['product design manager','product design director','product design lead','director product design','manager product design','ux design manager','ux design director'],
  ['ux writer','ux writing','content designer','ux content designer','ux content design','product writer'],
  ['technical writer','technical writing','documentation writer','documentation engineer','docs writer'],
  ['sales engineer','solutions engineer','solutions * engineer','solutions architect','solutions consultant','customer engineer','pre sales engineer','presales engineer'],
  // Hardware titles often name the subsystem.
  ['mechanical engineer','mechanical engineering','mechanical * engineer','mechatronics engineer'],
  ['electrical engineer','electrical engineering','electrical * engineer','electronics engineer','power electronics engineer','circuit design engineer','analog design engineer'],
  ['hardware engineer','hardware engineering','hardware * engineer','asic engineer','asic * engineer','fpga engineer','fpga * engineer','soc * engineer','silicon * engineer',
    'physical design engineer','pcb design engineer','board design engineer','asic engineering','asics engineering','rtl engineer','rtl * engineer','chip design engineer','chip verification engineer','silicon engineer','soc engineer'],
  ['embedded engineer','embedded software engineer','embedded systems engineer','embedded * engineer','firmware engineer','firmware * engineer'],
  ['aerospace engineer','aerospace engineering','propulsion engineer','propulsion * engineer','gnc engineer','guidance navigation and control','avionics engineer','avionics * engineer',
    'structures engineer','structures engineering','structural analysis engineer','flight sciences engineer','spacecraft engineer'],
  ['robotics engineer','robotics engineering','robotics * engineer','robotics software engineer','robotics systems engineer'],
  ['manufacturing engineer','manufacturing engineering','manufacturing * engineer','industrial engineer','industrial engineering'],
  ['process engineer','process engineering','process * engineer'],
  ['test engineer','test * engineer','validation engineer','validation * engineer','verification engineer','verification * engineer','qualification engineer'],
  ['quality engineer','quality engineering','supplier quality engineer','supplier quality','manufacturing quality engineer']
];
// "software * engineer" matches one to three words in place of "*" ("Software Privacy Engineer").
// Patterns are compiled once: Discover matches every listed job on each render.
const wildcards = new Map();
const wildcard = word => {
  if (!wildcards.has(word)) wildcards.set(word, new RegExp(' ' + word.split(' * ').map(part => part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('(?: \\S+){1,3} ') + ' '));
  return wildcards.get(word);
};
const phrase = (text, word) => word.includes('*') ? wildcard(word).test(' ' + text + ' ') : (' ' + text + ' ').includes(' ' + word + ' ');
// A CNC or PLC programmer is a different trade. Check each part so a team name stays separate.
const OTHER_TRADE = /(?:^| )(?:cnc|plc|robot|robotics|statistical|sas|cmm|edm|mastercam|nc|machine tool|production) programmer\b/g;
const roleIn = (text, word, parts) => word === 'programmer'
  ? parts.some(part => phrase(part.replace(OTHER_TRADE, ''), word)) : phrase(text, word);
const titleParts = title => String(title).split(/\s*(?:[,/|()]|\s&\s|\s[-–—]\s)\s*/).map(part => canonical(normalized(part))).filter(Boolean);
const conflicts = (wanted, known) => wanted.length && known && !wanted.some(value => {
  const lhs = normalized(value);
  const rhs = normalized(known);
  return phrase(rhs, lhs) || phrase(lhs, rhs);
});
// A role's field form also names it. Only multi-word titles get it, so "Manager" never becomes "Management".
const FIELD_FORMS = {manager:['management'],scientist:['science'],designer:['design'],analyst:['analytics','analysis'],
  engineer:['engineering'],developer:['development'],researcher:['research'],trader:['trading'],writer:['writing']};
const INVERTED = new Set(['manager','director','lead','head','specialist']);
const fieldForms = value => {
  const words = value.split(' '), forms = words.length > 1 ? FIELD_FORMS[words.at(-1)] : null;
  return (forms ?? []).map(form => [...words.slice(0, -1), form].join(' '));
};
const canonical = text => text.replace(/(^| )quant(?= |$)/g, '$1quantitative');
// The expanded titles depend only on the preferences, so they are worked out once per set of preferences.
const expansions = new Map();
function expansion(preferences) {
  const key = JSON.stringify([preferences.titles ?? [], preferences.aliases ?? []]);
  if (expansions.has(key)) return expansions.get(key);
  const wanted = (preferences.titles ?? []).map(value => canonical(normalized(value))).filter(Boolean);
  // Only the titles the user typed get field forms and inverted forms; the built-in groups already list theirs.
  const typed = [...wanted, ...(preferences.aliases ?? []).map(value => canonical(normalized(value))).filter(Boolean)];
  const expanded = new Set(typed);
  // The most specific group wins, so Security Software Engineer joins Security Engineer.
  for (const title of preferences.titles ?? []) {
    const value = canonical(normalized(title)), parts = titleParts(title);
    const fit = ALIASES.map(group => Math.max(0, ...group.filter(alias => !alias.startsWith('>') && roleIn(value, alias, parts))
      .map(alias => alias.split(' ').filter(word => word !== '*').length)));
    const best = Math.max(0, ...fit);
    if (best) ALIASES.forEach((group, index) => { if (fit[index] === best) group.forEach(alias => expanded.add(canonical(alias.replace(/^>/, '')))); });
  }
  const inverted = typed.map(value => {
    const words = value.split(' '), noun = words.at(-1);
    // The role part is the noun alone or with a rank ("Senior Manager"), never another role ("Program Manager").
    return words.length > 1 && INVERTED.has(noun) ? {value, field:words.slice(0, -1).join(' '),
      rank:new RegExp('^(?:(?:senior|sr|associate|assistant|principal|staff|group|global|regional) )*' + noun + '$')} : null;
  }).filter(Boolean);
  const result = {wanted, expanded:[...expanded], forms:typed.flatMap(fieldForms), inverted};
  if (expansions.size > 50) expansions.clear();
  expansions.set(key, result);
  return result;
}
// Broad suggestions would widen technical searches to other roles when saved as automatic aliases.
const BROAD_TITLES = new Set(['programmer','developer','engineer','analyst','consultant','specialist','associate','technician','scientist','researcher',
  'manager','coordinator','field engineer','solutions engineer','solution engineer','sales engineer','application engineer','applications engineer',
  'deployment engineer','customer deployment engineer','systems engineer','system engineer','support engineer','implementation engineer',
  'integration engineer','technical consultant','technical specialist','process engineer','project engineer','test engineer']);
// The alternative titles worth keeping for a set of target titles: not broad, and not already matched without them.
export function usefulAliases(aliases, preferences) {
  const plain = {...preferences, aliases:[]};
  const seen = new Set();
  return (aliases ?? []).filter(alias => {
    const key = normalized(alias);
    if (!key || seen.has(key) || BROAD_TITLES.has(key) || titleMatch(alias, plain)) return false;
    seen.add(key);
    return true;
  });
}
export function titleMatch(title, preferences) {
  const {wanted, expanded, forms, inverted} = expansion(preferences);
  if (!wanted.length || !title) return '';
  const role = canonical(normalized(title));
  // "&" separates parts only with spaces around it, so "R&D" stays whole.
  const parts = titleParts(title);
  // "Senior Software Engineer, Platform - IAM" names its specialty after the role: it also reads as "platform engineer".
  // Only a software role part qualifies, so "Electrical Engineer, Test Infrastructure" is not an infrastructure engineer.
  const SOFTWARE_ROLE = /^(?:(?:senior|sr|staff|principal|lead|junior|jr|associate|distinguished|i|ii|iii|iv|\d) )*(?:software (?:development )?)?(engineer|developer)(?: (?:i|ii|iii|iv|\d))*$/;
  const roleNoun = parts.map(part => SOFTWARE_ROLE.exec(part)?.[1]).find(Boolean);
  const specialty = roleNoun ? parts.filter(part => !SOFTWARE_ROLE.test(part)).map(part => part + ' ' + roleNoun) : [];
  // The specialty must open its part: "Software Engineer, Financial Platform" is a product team, not a platform engineer.
  const direct = expanded.find(value => value && (roleIn(role, value, parts) || value.includes(' ') && !value.includes('*') && specialty.some(text => text.startsWith(value + ' ') || text === value)));
  if (direct) return direct;
  // Field forms match inside one part of the title, so "Product, Design & Engineering" or "Data & Analytics"
  // do not read as "product design" or "data analytics".
  const form = forms.find(value => parts.some(part => phrase(part, value)));
  if (form) return form;
  // Inverted titles separate role and field ("Manager, Product Design"). The field opens its part or closes
  // a short one. At the end of a longer part it is likely a team name.
  return inverted.find(({field, rank}) => parts.some(part => rank.test(part)) && parts.some(part => !rank.test(part) &&
    ((part + ' ').startsWith(field + ' ') || (' ' + part).endsWith(' ' + field) && part.split(' ').length <= 3)))?.value ?? null;
}

// Roles limited to U.S. citizens, U.S. persons (export control) or clearance holders exclude visa holders too, though they
// never say "sponsor". Preferences, EEO statements ("regardless of citizenship status") and conditional lines do not count.
const US = String.raw`(?:u\.?\s?s\.?|united states|american)`;
const US_PERSON = String.raw`(?:${US}\s+(?:citizen(?:s|ship)?|persons?|nationals?)|citizens?(?:ship)?\s+of\s+(?:the\s+)?${US})`;
const RESIDENT = String.raw`(?:(?:lawful\s+|legal\s+|${US}\s+)?permanent residen(?:t(?:s| status)?|cy)|green[ -]card holders?)`;
const CLEARANCE = String.raw`(?:(?:(?:active|current|valid|federal|government|dod|public trust|secret|top secret|ts\s*[/ -]\s*sci|security)\s+)*clearances?)`;
const ELIGIBILITY = String.raw`(?:${US_PERSON}|${RESIDENT}|${CLEARANCE})`;
const RESTRICTED = [
  new RegExp(String.raw`\b${ELIGIBILITY}\b.{0,70}\b(?:required|mandatory|only|is a must|a condition of employment)\b`, 'i'),
  new RegExp(String.raw`\b(?:requires?|must (?:be|have|hold|possess|qualify as|meet)|limited to|restricted to|only|open to)\b.{0,55}\b${ELIGIBILITY}\b`, 'i'),
  new RegExp(String.raw`\b(?:must be able to|ability to|eligible to|required to|must)\s+(?:obtain|maintain|qualify for|be eligible for|secure|pass)\b.{0,55}\b${CLEARANCE}\b`, 'i'),
  new RegExp(String.raw`\b(?:itar|export[ -]control(?:led)?|ear)\b.{0,100}\b${US_PERSON}\b|\b${US_PERSON}\b.{0,100}\b(?:itar|export[ -]control(?:led)?)\b`, 'i'),
  /\b(?:this (?:position|role|job) (?:is subject to|falls under)|candidates? must (?:meet|satisfy|comply with))\s+(?:u\.?s\.?\s+)?(?:itar|international traffic in arms regulations)\b/i
];
const NOT_RESTRICTED = /\b(?:(?:experience (?:with|in)|knowledge of|familiarity with) (?:processing |handling )?(?:[\w/-]+ ){0,3}clearance|preferred|a plus|nice to have|bonus|regardless of|without regard|discriminat\w*|equal opportunity|encouraged to apply|no (?:\w+ ){0,3}clearance|clearance (?:is )?not required|may require|may be required|if required)\b/i;
const ALTERNATIVE = /^(?:(?:and\/)?or\b|alternatively\b|(?:U\.?S\.?\s+)?permanent residents?\b|green card\b)/i;
const withoutBullet = text=>text.replace(/^\s*(?:[•*–—-]|\d+[.)])\s*/,'');
export const citizenshipOnly = line => !NOT_RESTRICTED.test(line)&&!/\?\s*$/.test(line)&&
  !/\b(?:citizens?|citizenship)\s+(?:and\/)?or\s+(?:(?:lawful|legal)\s+)?(?:permanent residen|green[ -]card)/i.test(line)&&
  RESTRICTED.some(rule=>rule.test(line));
const ELIGIBILITY_HEADING = /^(?:(?:here s|here are) )?(?:(?:minimum |mandatory )?eligibility(?: requirements?| criteria)?|(?:citizenship|security clearance|clearance|export control|itar) requirements?|(?:basic|minimum|required|mandatory) qualifications|requirements)$/;
const ELIGIBILITY_ENTRY = new RegExp(String.raw`^(?:an?\s+)?${ELIGIBILITY}\.?$`, 'i');
const OPTIONAL_HEADING = /^(?:preferred|desired|nice to have|bonus|optional)\s*(?:qualifications|skills|requirements|experience)?$/;
const REQUIREMENT_WRAP = /(?:\b(?:must|requires?|required|obtain|maintain|or|a|an|security|u\.?s\.?)\s*$|\b(?:must be|be able to|ability to|subject to)\s*$)/i;
const INDEPENDENT_AUTHORIZATION = /\b(?:must (?:have|hold|possess)|requires?)\s+(?:valid\s+)?work authori[sz]ation\s+(?:that|which)\s+does not\s+(?:now or (?:in the )?future\s+)?require\s+(?:(?:employer|visa|employment)\s+)*sponsorship\b/i;

export function sponsorshipEvidence(text, url, userEvidence = []) {
  const evidence = [];
  const lines=String(text??'').split(/(?<=[.!?])(?<!\b[A-Za-z]\.[A-Za-z]\.)\s+|\n/).map(trim).filter(Boolean);
  let section='', sectionLabel='', requiredEligibility=false;
  for (const [index,line] of lines.entries()) {
    const conditional = /\b(?:only if|unless|except|certain roles|some positions|in certain|depending on|case.by.case|where eligible|ineligible if|preferred|nice to have|a plus)\b/i.test(line);
    if (!line || line.length > 700) continue;
    const noSponsorship=/\b(?:no|unable to (?:provide |offer )?|cannot (?:provide |offer )?|(?:will|does|do) not (?:provide |offer )?)\s*(?:(?:employment|immigration|visa|work)\s+)?sponsor(?:ship)?\b|\bsponsorship (?:is |will )?not (?:be )?(?:available|provided|offered)\b/i;
    const withoutSponsorship=/\b(?:work authori[sz]ation|authori[sz]ed to work|authori[sz]ation to work|right to work)\b[^.?!]{0,100}\bwithout (?:(?:current|future|now or (?:in the )?future|current or future|employer|employment|immigration|visa|work|the need for)\s+)*sponsorship\b/i;
    const clean=withoutBullet(line).replace(/^#+\s*/,'');
    const colon=clean.indexOf(':');
    const heading=normalized(colon<0?clean:clean.slice(0,colon));
    const inline=colon<0?'':trim(clean.slice(colon+1));
    if(ELIGIBILITY_HEADING.test(heading)) {section='required';sectionLabel=colon<0?line:clean.slice(0,colon);}
    else if(OPTIONAL_HEADING.test(heading)) section='optional';
    else if(/^(?:responsibilities|about (?:us|the role)|benefits|equal opportunity(?: employer)?)$/.test(heading)) section='';
    const next=lines[index+1]??'';
    let requirement=inline||clean;
    if((REQUIREMENT_WRAP.test(requirement)||/^(?:is|are)\s+(?:required|mandatory)\b/i.test(next))&&
      next===withoutBullet(next)&&next&&!/^[^:]{1,45}:/.test(next)) {
      requirement+=' '+next;
      if(REQUIREMENT_WRAP.test(requirement)&&lines[index+2]===withoutBullet(lines[index+2]??''))
        requirement+=' '+lines[index+2];
    }
    const eligibilityEntry=section==='required'&&ELIGIBILITY_ENTRY.test(requirement)&&!ALTERNATIVE.test(withoutBullet(next));
    const eligibility=section!=='optional'&&!conditional&&(citizenshipOnly(requirement)||eligibilityEntry);
    requiredEligibility ||= eligibility;
    if (!conditional && !/\?\s*$/.test(line) && (noSponsorship.test(line)||withoutSponsorship.test(line)||INDEPENDENT_AUTHORIZATION.test(line))) evidence.push({ status:'Not Supported', scope:'visa sponsorship', text:line, url });
    else if (eligibility) evidence.push({ status:'Not Supported', scope:'visa sponsorship', text:eligibilityEntry?sectionLabel+': '+requirement:requirement===clean?line:requirement, url });
    else if (!conditional && /\b(?:we (?:will|do|can|offer|provide) (?:offer |provide )?(?:(?:employment|immigration|visa|work)\s+)?sponsor(?:ship)?\b|(?:visa )?sponsorship is (?:available|provided|offered) for this (?:role|position))\b/i.test(line) && !/\b(?:may|case.by.case|not|depending|if eligible)\b/i.test(line)) evidence.push({ status:'Confirmed', scope:'visa sponsorship', text:line, url });
    if (/\b(?:stem opt|opt|h-?1b|work authorization|work authorisation)\b/i.test(line)) evidence.push({status:'Unknown',scope:/stem opt/i.test(line)?'STEM OPT':/\bopt\b/i.test(line)?'OPT':/h-?1b/i.test(line)?'H-1B':'current authorization',text:line,url});
  }
  const roles = evidence.filter(item => item.status !== 'Unknown');
  const policy = userEvidence.filter(item => item.scope === 'visa sponsorship' && item.kind === 'policy');
  const applicable = roles.length ? roles : policy;
  const negative = applicable.some(item => item.status === 'Not Supported');
  const positive = applicable.some(item => ['Confirmed','Likely'].includes(item.status));
  const history = userEvidence.some(item => item.kind === 'history' && item.status === 'Likely');
  const status = requiredEligibility ? 'Not Supported' : negative && positive ? 'Unknown' : negative ? 'Not Supported' : positive ? (roles.length ? 'Confirmed' : 'Likely') : history ? 'Likely' : 'Unknown';
  return { status, items:[...evidence,...userEvidence].slice(0, 24) };
}

function workplaceBand(value) {
  return normalized(value)==='onsite'?'On-site':value;
}

// Compare place and country names without accents.
const plainKey=value=>normalized(value).normalize('NFD').replace(/\p{M}+/gu,'');
const UNITED_STATES='United States';
const english=new Intl.DisplayNames(['en'],{type:'region'});
const isoNames=new Map('AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BQ BA BW BV BR IO BN BG BF BI KH CM CA CV KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE ET FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM VA HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MK MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS SS ES LK SD SR SZ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA AE GB US UM UY UZ VU VE VN VG VI WF EH YE ZM ZW'.split(' ').map(code=>[code,english.of(code)]));
// Keep Kosovo available in forms alongside the ISO-assigned codes.
export const COUNTRY_OPTIONS=[...isoNames.values(),english.of('XK')].sort((a,b)=>a.localeCompare(b));
const countryAliases=new Map(COUNTRY_OPTIONS.map(name=>[plainKey(name),name]));
for (const [alias,name] of [
  ['us','United States'],['u s','United States'],['usa','United States'],['u s a','United States'],['united states of america','United States'],
  ['uk','United Kingdom'],['u k','United Kingdom'],['great britain','United Kingdom'],['england','United Kingdom'],['scotland','United Kingdom'],
  ['hong kong','Hong Kong SAR China'],['macau','Macao SAR China'],['uae','United Arab Emirates'],['czech republic','Czechia'],['turkey','Türkiye'],
  ['macao','Macao SAR China'],['kosovo','Kosovo'],['korea','South Korea'],['republic of korea','South Korea'],['holland','Netherlands']
]) countryAliases.set(alias,name);
export function countryName(value) {
  const text=trim(typeof value==='string'?value:value?.name);
  return isoNames.get(text.toUpperCase()) ?? (text.toUpperCase()==='XK'?english.of('XK'):countryAliases.get(plainKey(text))) ?? null;
}

// US and UK need context in prose, where "us" is usually the pronoun.
const shortCountries=new Map([['us',UNITED_STATES],['u s',UNITED_STATES],['uk','United Kingdom'],['u k','United Kingdom']]);
const COUNTRY_STATE_WORDS=/\bnew (?:jersey|mexico)\b/g;
const namedCountries=[...countryAliases].filter(([alias])=>!shortCountries.has(alias)).sort((a,b)=>b[0].length-a[0].length);
export function countriesIn(text) {
  let rest=' '+plainKey(text).replace(COUNTRY_STATE_WORDS,' ')+' ';
  const found=new Set();
  for(const [alias,name] of namedCountries) if(rest.includes(' '+alias+' ')) {found.add(name);rest=rest.split(' '+alias+' ').join(' ');}
  for(const [,code] of rest.matchAll(/ (?:the|in|within) (us|uk|u s|u k)(?= )/g)) found.add(shortCountries.get(code));
  return [...found];
}

const US_CODES=new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
const PROVINCE_CODES=new Set('AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' '));
const US_STATES=new Set(US_REGION_OPTIONS.map(plainKey));
const US_CITIES=new Set('san francisco,new york,new york city,nyc,sf,bay area,sf bay area,silicon valley,seattle,austin,boston,los angeles,chicago,mountain view,palo alto,menlo park,sunnyvale,san jose,santa clara,redwood city,san mateo,south san francisco,foster city,redmond,bellevue,kirkland,denver,boulder,atlanta,pittsburgh,san diego,miami,dallas,houston,philadelphia,portland,salt lake city,raleigh,durham,nashville,detroit,minneapolis,phoenix,irvine,brooklyn,jersey city,arlington,reston,mclean,herndon,washington dc,ann arbor,columbus,st louis,baltimore,cupertino,oakland,berkeley,tysons,washington d c'.split(','));
const FOREIGN_PLACES=new Set('london,manchester,edinburgh,cambridge uk,bristol,belfast,glasgow,toronto,vancouver,montreal,ottawa,waterloo,calgary,dublin,berlin,munich,hamburg,frankfurt,paris,amsterdam,tokyo,osaka,bangalore,bengaluru,hyderabad,pune,mumbai,new delhi,delhi,gurgaon,gurugram,chennai,noida,sydney,melbourne,brisbane,perth,tel aviv,haifa,zurich,geneva,lausanne,basel,warsaw,krakow,wroclaw,gdansk,stockholm,gothenburg,madrid,barcelona,seoul,beijing,shanghai,shenzhen,sao paulo,rio de janeiro,mexico city,guadalajara,singapore,taipei,lisbon,porto,copenhagen,aarhus,budapest,zagreb,bucharest,cluj napoca,sofia,belgrade,kyiv,kiev,prague,brno,vienna,skopje,brussels,antwerp,milan,rome,turin,oslo,helsinki,tallinn,riga,vilnius,athens,dubai,abu dhabi,doha,riyadh,jeddah,cairo,lagos,nairobi,cape town,johannesburg,buenos aires,bogota,medellin,santiago de chile,lima,hong kong,kuala lumpur,manila,jakarta,bangkok,hanoi,ho chi minh city,auckland,wellington nz,luxembourg city,karachi,lahore,dhaka,istanbul,ankara,rotterdam,utrecht,eindhoven,hague,tbilisi,batumi,leeds,cologne,stuttgart,dusseldorf,lyon,cork,Alberta,British Columbia,Manitoba,New Brunswick,Newfoundland and Labrador,Northwest Territories,Nova Scotia,Nunavut,Ontario,Prince Edward Island,Quebec,Saskatchewan,Yukon,EMEA,APAC,LATAM,Europe,Asia,EU,Asia Pacific,Latin America,Middle East,Africa,Nordics'.split(',').map(plainKey));
const statusOfCountry=country=>country===UNITED_STATES?'us':country?'non-us':'unknown';
const anyPlace=statuses=>statuses.includes('us')?'us':statuses.includes('non-us')?'non-us':'unknown';
const codeStatus=code=>code==='US'||US_CODES.has(code)?'us':PROVINCE_CODES.has(code)||isoNames.has(code)?'non-us':'unknown';
function placePart(raw,codes=true) {
  // Strip workplace labels so boards can say "Remote in the United States".
  const part=trim(raw).replace(/^(?:remote|hybrid|on[- ]site|onsite)\s*(?:[-–]\s*|\s+)(?:(?:in|from|within|based in)\s+)?/i,'').replace(/^the /i,'');
  const label=plainKey(part);
  const key=US_CITIES.has(label)?label:label.replace(/ (?:remote|hybrid|office|hq|metro area|area)$/,'');
  if(key==='georgia') return 'unknown';
  const code=codes?codeStatus(part):'unknown';
  if(code!=='unknown') return code;
  if(US_STATES.has(key)||US_CITIES.has(key)||key==='puerto rico'||/ new (?:mexico|jersey)$/.test(key)) return 'us';
  if(FOREIGN_PLACES.has(key)) return 'non-us';
  const country=countryAliases.get(key);
  if(country) return statusOfCountry(country);
  // Prefixes are board country labels ("US-NYC", "USA-CA San Jose").
  const lead=codes&&/^([A-Za-z][A-Za-z .]{1,40}?)-\s*\S/.exec(part)?.[1];
  if(lead) {
    const prefix=countryAliases.get(plainKey(lead))??isoNames.get(lead);
    if(prefix) return statusOfCountry(prefix);
  }
  const suffix=/^(.+) ([A-Z]{2})$/.exec(part);
  if(suffix&&(codes||placePart(suffix[1],false)!=='unknown')&&codeStatus(suffix[2])!=='unknown') return codeStatus(suffix[2]);
  const cityGeorgia=codes&&/^(.+) georgia$/.exec(key)?.[1];
  if(cityGeorgia&&cityBeforeGeorgia(cityGeorgia)) return 'us';
  // Some boards omit the comma before the country ("Toronto Canada").
  const trailing=namedCountries.find(([alias])=>alias!=='georgia'&&key.endsWith(' '+alias));
  return statusOfCountry(trailing?.[1]);
}
const PLACE_LIST=/\s*(?:[;·|\n/]|\s+or\s+)\s*/i;
const PLACE_PARTS=/[,():]|\s[-–—]\s/;
function cityBeforeGeorgia(part) {
  const key=plainKey(part);
  return /\p{L}/u.test(key)&&!/^(?:remote|hybrid|onsite|on site|anywhere|in office|flexible|distributed|georgia)\b/.test(key)&&
    placePart(part)!=='non-us';
}
export function usPlace(text) {
  return anyPlace(String(text??'').split(PLACE_LIST).map(place=>{
    const parts=place.split(PLACE_PARTS);
    return anyPlace(parts.map((part,i)=>i>0&&plainKey(part)==='georgia'&&cityBeforeGeorgia(parts[i-1])?'us':placePart(part)));
  }));
}

function titlePlace(title) {
  const text=String(title??'');
  // Every suffix piece must read as a place. A bare code needs a named neighbor ("London & NL", "AI & ML").
  const tail=/(?:\s[-–—|]\s|,\s*|\()([^-–—|,(]+?)\)?\s*$/.exec(text)?.[1]??'';
  const pieces=tail.split(/\s*(?:&|\/|\+|\band\b)\s*/i).map(trim).filter(Boolean);
  const plain=pieces.map(piece=>placePart(piece,false));
  const statuses=pieces.map((piece,i)=>plain[i]==='unknown'?placePart(piece):plain[i]);
  if(plain.some(status=>status!=='unknown')&&statuses.every(status=>status!=='unknown')) return anyPlace(statuses);
  // A city with a state code can be the whole suffix after a role and delimiter.
  if(/^(?:[A-Z]{2}|Georgia)$/.test(tail)) {
    const city=/(?:\s[-–—|]\s|,\s*|\()([^,()]+),\s*(?:[A-Z]{2}|Georgia)\)?\s*$/.exec(text)?.[1];
    if(city&&placePart(city,false)!=='unknown') return usPlace(city+', '+tail);
  }
  const key=plainKey(text).replace(COUNTRY_STATE_WORDS,' ').trim();
  const trailing=namedCountries.find(([alias])=>alias!=='georgia'&&key.endsWith(' '+alias));
  const short=/(?:^| )(?:the|in|within) (us|uk|u s|u k)$/.exec(key)?.[1];
  return statusOfCountry(trailing?.[1]??shortCountries.get(short));
}
const structuredStatus=countries=>countries?.length?(countries.includes(UNITED_STATES)?'us':'non-us'):'unknown';
export function usStatus(job) {
  const stated=structuredStatus(job?.countries);
  if(stated!=='unknown') return stated;
  const location=usPlace(job?.locationDetails||job?.location);
  if(location!=='unknown') return location;
  const title=titlePlace(job?.title);
  return title==='unknown'?structuredStatus(job?.aiCountries):title;
}

export function preferenceDecision(job, raw = PREFERENCES, country = usStatus(job)) {
  const p = { ...PREFERENCES, ...raw };
  const title = normalized(job.title);
  const company = normalized(job.company);
  const reasons = [];
  const unknown = [];
  if (p.excludeTitles.some(value => normalized(value) && phrase(title, normalized(value)))) reasons.push('Excluded title');
  if (p.excludeCompanies.some(value => company && normalized(value) === company)) reasons.push('Excluded company');
  const matched = titleMatch(job.title, p);
  if (matched === null) reasons.push('Title does not match');
  // A posting open to several levels matches when any of them is wanted.
  const levels = normalizeLevels(p.seniority), jobLevels = normalizeLevels(job.seniority);
  if (levels.length && jobLevels.length && !jobLevels.some(level => levels.includes(level))) reasons.push('Level does not match');
  if (levels.length && !jobLevels.length) unknown.push('Level');
  for (const [field, label] of [['employmentType','Employment type'],['workMode','Workplace type']]) {
    const comparable=field==='workMode'?workplaceBand:value=>value;
    if (conflicts(p[field].map(comparable), comparable(job[field]))) reasons.push(label + ' does not match');
    if (p[field].length && !job[field]) unknown.push(label);
  }
  if (typeof p.maxYears === 'number' && Number.isFinite(p.maxYears) && Number.isFinite(job.minYears) && job.minYears > Number(p.maxYears)) reasons.push('Requires more experience');
  if (country==='non-us') reasons.push('Outside the United States');
  if (country==='unknown') unknown.push('Country');
  if (p.locations.length && !job.location) unknown.push('Location');
  if (job.locationCertain && !/remote/i.test(job.workMode ?? '') && conflicts(p.locations, job.locationDetails||job.location)) reasons.push('Location does not match');
  if (p.minimumPay) {
    const comparable = job.salary?.currency === 'USD' && job.salary?.period === p.period && job.salary?.max > 0;
    if (comparable && job.salary.max < p.minimumPay) reasons.push('Compensation below minimum');
    if (!comparable) unknown.push('Compensation');
  }
  if (p.sponsorship === 'Required') {
    if (job.sponsorship?.status === 'Not Supported') reasons.push('Role excludes sponsorship');
    if (!job.sponsorship || job.sponsorship.status === 'Unknown') unknown.push('Sponsorship');
  }
  return { eligible: !reasons.length && !(p.strictUnknown && unknown.length), reasons, unknown, matched: matched || '' };
}

export const queryPreferences = preferences => ({...preferences,titles:[],aliases:[]});

export function matchesJobQuery(job, query) {
  const terms=normalized(query);
  if(!terms) return true;
  return matchesJobWords(jobSearchWords(job),terms.split(' '));
}

export function jobSearchWords(job,country=usStatus(job)) {
  return new Set(normalized([job.title,job.company,job.location,job.locationDetails,...(job.countries??job.aiCountries??[]),
    country==='us'?UNITED_STATES:''].join(' ')).split(' '));
}

export function matchesJobWords(searchable,words) {
  return words.every((term,index)=>{
    if(searchable.has(term)) return true;
    if(index!==words.length-1||term.length<3) return false;
    for(const word of searchable) if(word.startsWith(term)) return true;
    return false;
  });
}

// Boards with a recent match keep their interval, with a 30-minute minimum for automatic boards outside the priority list.
// Quiet boards slow down to every hour where an unchanged board answers 304 (Greenhouse, Ashby, Lever), every two
// hours for other bundled automatic boards, or every six hours elsewhere. Feeds keep their interval.
// User-added boards start at their interval (spec 3.2).
export const AUTO_MINUTES = 30, QUIET_MINUTES = 360, QUIET_CHEAP_MINUTES = 60, QUIET_BUNDLED_MINUTES = 120;
const FEED_CHECKS = new Set(['github','hn','rss','careers']);
const CHEAP_CHECKS = new Set(['greenhouse','ashby','lever']);
export function checkMinutes(source, now = Date.now()) {
  const base = Math.max(10, source.interval || 10);
  if (source.priority) return Math.max(base, ['workday','smartrecruiters','workable','oracle','jibe','atlassian','careers'].includes(source.provider) ? 30 : 10);
  if (FEED_CHECKS.has(source.provider)) return base;
  const since = Date.parse(source.matchedAt || (source.auto ? '' : source.addedAt) || '');
  if (since > now - 14 * 86_400_000) return source.auto ? Math.max(base, AUTO_MINUTES) : base;
  const bundled = source.auto && ['Bundled discovery','Priority employers'].includes(source.addedBy);
  const quiet = CHEAP_CHECKS.has(source.provider) ? QUIET_CHEAP_MINUTES : bundled ? QUIET_BUNDLED_MINUTES : QUIET_MINUTES;
  return Math.max(base, quiet);
}
// The last successful check: a complete read, or Workday's newest-pages check between complete reads.
// A job is open while its employer's own board lists it: lists and feeds decide only for jobs no official board has, so a
// job the board closed leaves Discover even while a list still carries it (spec 3.2).
export function openByMembers(members = {}) {
  const all = Object.values(members), official = all.filter(member => member.official);
  return (official.length ? official : all).some(member => member.active);
}
export const transientError = error => error?.status ? error.status >= 500 || [408,429].includes(error.status) : ['TypeError','TimeoutError','AbortError'].includes(error?.name);
export const lastChecked = source => [source.lastCompleteAt, source.lastQuickAt].filter(validDate).sort().at(-1) ?? null;
export function needsAttention(source, now = Date.now(), {activeSince,paused} = {}) {
  if (source.dormant || paused && !source.error && source.errorStatus !== 429) return false;
  const checked = lastChecked(source), interval = checkMinutes(source, now) * 60_000;
  // Allow one interval after a host pause for the scheduler to reach the board.
  if (source.errorStatus === 429 || source.rateLimitedUntil && now < source.rateLimitedUntil + interval)
    return now - Date.parse(checked ?? source.failingSince ?? '') > 86_400_000;
  if (source.error) return !source.transient || !(now - Date.parse(source.failingSince ?? '') <= 2 * interval);
  if (!checked) return false;
  return now - Math.max(Date.parse(checked),Date.parse(activeSince ?? '') || 0) > Math.max(2 * interval, 86_400_000);
}
// Order-insensitive deep equality for stored records.
export function sameRecord(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a).filter(key => a[key] !== undefined), other = Object.keys(b).filter(key => b[key] !== undefined);
  return keys.length === other.length && keys.every(key => sameRecord(a[key], b[key]));
}
export function matchScore({ skills, experience, seniority, domain }) {
  return Math.round(skills * .5 + experience * .3 + seniority * .15 + domain * .05);
}
export function localSlot(date, slots, graceMinutes = 2) {
  const hour = String(date.getHours()).padStart(2,'0');
  const minute = date.getHours() * 60 + date.getMinutes();
  const day = date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0');
  const slot = [...slots].sort().reverse().find(time => {
    const [h,m] = time.split(':').map(Number);
    return minute >= h * 60 + m && minute < h * 60 + m + graceMinutes;
  });
  return { day, slot, hour, key:slot && 'slot:' + day + ':' + slot };
}
export function backoffMs(failures, interval, retryAfter, random = Math.random) {
  const numeric = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) * 1000 : Date.parse(retryAfter ?? '') - Date.now();
  const delay = Math.min(6 * 3_600_000, interval * 2 ** Math.min(failures, 8));
  return Math.max(0, numeric || 0, Math.round(delay * (.85 + random() * .3)));
}
