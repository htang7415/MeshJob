import { parseDocument, DomUtils } from 'htmlparser2';
import { amazonPosting, canonicalUrl, comeetPosting, countryName, publicUrl, hasJobPath, exactDate, earliest, freshness, JOB_DESCRIPTION_LIMIT, levelOf, trim, workdayRelativeDay, workdayRelativePostingDate } from './domain.js';
import { acceptsPostingUrl, toSnapshot } from './snapshot.js';
import { listLeadEmployer, manualListHost, officialEmployerMatches, officialPosting } from './official-postings.js';
import { isJobrightList, jobrightRows } from './jobright.js';
import { ATLASSIAN_BOARD, atlassianPostingId, detectSource, JIBE_POSTING, ORACLE_ID, pathToken, postingIdentity, workdayId } from './source-identity.js';
export { applicationJobKey, detectSource, postingIdentity, smartApplicationKey } from './source-identity.js';

const { findAll, findOne, textContent } = DomUtils;
const JIBE_JOB_PATHS = new Map([['jobs.booking.com','/booking/jobs'],['careers.amd.com','/careers-home/jobs']]);
export const OFFICIAL_EMPLOYER_FEEDS = new Map([
  ['https://careers-inc.nttdata.com/sitemap.xml',{company:'NTT DATA',maxBytes:24 * 1024 * 1024}]
]);
export const officialEmployerFeed = source => source.provider==='rss' &&
  source.origin===publicUrl(source.endpoint)?.origin && OFFICIAL_EMPLOYER_FEEDS.get(source.endpoint);
export const PROVIDERS = ['greenhouse','ashby','lever','workday','smartrecruiters','workable','oracle','jibe','atlassian','rss','careers','github','hn'];
const JOB_AGGREGATORS=new Set(['weworkremotely.com','remotive.com','jobicy.com','himalayas.app','indeed.com','glassdoor.com','ziprecruiter.com']);
const employment = { FullTime:'Full-time', PartTime:'Part-time', Intern:'Internship', Contract:'Contract', Temporary:'Temporary', FULL_TIME:'Full-time', PART_TIME:'Part-time', CONTRACTOR:'Contract', INTERN:'Internship' };
const period = value => String(value??'').toLowerCase().replace(/^per[- ]/,'').replace(/^(?:annual|annually|yearly)$/,'year').replace(/^(hour|week|month)ly$/,'$1');
const titleCase = value => value ? value[0].toUpperCase() + value.slice(1).toLowerCase() : '';
const children = node => node?.children ?? [];
const element = (node, name) => children(node).find(child => child.name === name);
const text = (node, name) => {
  const target=name?element(node,name):node;
  return target?trim(textContent(target)):'';
};
const tags = (root, name) => findAll(node => node.name === name, children(root));
const absolute = (value, base) => {
  try { return value ? publicUrl(new URL(value,base).href)?.href ?? '' : ''; } catch { return ''; }
};
export function plain(html) {
  const doc = parseDocument(String(html ?? ''));
  const blocks = new Set(['p','li','br','div','h1','h2','h3','tr']);
  function read(nodes) {
    return nodes.map(node => {
      if (node.type === 'text') return node.data;
      if (['script','style','noscript','template'].includes(node.name)) return '';
      const content = read(children(node));
      return blocks.has(node.name) ? '\n' + content + '\n' : content;
    }).join(' ');
  }
  return read(doc.children).split('\n').map(trim).filter(Boolean).join('\n').slice(0, JOB_DESCRIPTION_LIMIT);
}

export class SourceError extends Error {
  constructor(message, status = 0, retryAfter = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
const redirectResponse = response => response.type==='opaqueredirect' || (response.status>=300 && response.status<400);
// timeout covers the whole response, body included; single-document board listings pass a longer one (BOARD_LISTING_MS).
export async function fetchPublic(value, { signal, method = 'GET', body, etag, modified, timeout = 14000, redirect = 'error', ...other } = {}) {
  const url = publicUrl(value);
  if (!url) throw new SourceError('The URL is outside supported public HTTPS origins.');
  if (manualListHost(url.hostname)) throw new SourceError('This employer is available through public job lists or manual entry.');
  const headers = { Accept:'application/json, application/rss+xml, application/atom+xml, text/html, text/plain' };
  if (body) headers['Content-Type'] = 'application/json';
  if (etag) headers['If-None-Match'] = etag;
  if (modified) headers['If-Modified-Since'] = modified;
  const controller = AbortSignal.timeout(timeout);
  const response = await fetch(url.href,{ method, headers, body:body ? JSON.stringify(body) : undefined,
    redirect, credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    signal:signal ? AbortSignal.any([controller,signal]) : controller, ...other });
  if (response.status===206||response.headers.has('content-range')) throw new SourceError('Source returned a partial HTTP response.',response.status);
  if (!response.ok && response.status !== 304 && !(redirect==='manual' && redirectResponse(response)))
    throw new SourceError('Source returned HTTP ' + response.status,response.status,response.headers.get('retry-after'));
  return response;
}
export const BOARD_LISTING_MS = 45_000;
export async function limited(response, limit = 30_000_000) {
  if (Number(response.headers.get('content-length')) > limit) throw new SourceError('Source exceeded the response limit.');
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let result = '';
  while (true) {
    const item = await reader.read();
    if (item.done) return result + decoder.decode();
    size += item.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new SourceError('Source exceeded the response limit.');
    }
    result += decoder.decode(item.value, { stream:true });
  }
}
const json = async response => JSON.parse(await limited(response));

function locationOf(posting) {
  const inputs = [posting.jobLocation,posting.applicantLocationRequirements].flat(Infinity).filter(Boolean);
  return [...new Set(inputs.map(item => {
    const a = item.address ?? item;
    return [a.addressLocality,a.addressRegion,a.addressCountry?.name ?? a.addressCountry,a.name].filter(v => typeof v === 'string' && v).join(', ');
  }).filter(Boolean))].join(' · ');
}
function payOf(pay) {
  const value = pay?.value ?? {};
  const min = Number(value.minValue ?? value.value);
  const max = Number(value.maxValue ?? value.value);
  if (!pay?.currency || (!Number.isFinite(min) && !Number.isFinite(max))) return undefined;
  return { currency:pay.currency, min:Number.isFinite(min)?min:null, max:Number.isFinite(max)?max:null, period:period(value.unitText) };
}
const postingHtml = description => typeof description==='string' && /^\s*&lt;[a-z][\w-]*(?:\s|&gt;)/i.test(description) ?
  textContent(parseDocument(description)) : description;
const publisherSuffixes = new Map([
  ['UnitedHealth Group',' at unitedhealth group'],
  ['Charter Communications',' at spectrum']
]);
export function jsonPostings(html, base) {
  const doc = parseDocument(html);
  const found = [];
  function walk(value) {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== 'object') return;
    if ([value['@type']].flat().includes('JobPosting')) found.push(value);
    if (value['@graph']) walk(value['@graph']);
    if (value.itemListElement) value.itemListElement.forEach(item => walk(item.item ?? item));
  }
  tags(doc,'script').filter(node => node.attribs.type?.split(';')[0].trim() === 'application/ld+json').forEach(node => {
    try { walk(JSON.parse(children(node).map(child => child.data ?? '').join(''))); } catch { /* Ignore unrelated invalid markup. */ }
  });
  // Some employers' JobPosting names a department. Use the publisher on the branded, canonical detail page.
  const page=officialPosting(base);
  const suffix=publisherSuffixes.get(page?.company);
  const brandedPublisher=suffix &&
    tags(doc,'meta').some(node=>node.attribs.property==='og:title' && trim(node.attribs.content).toLowerCase().endsWith(suffix)) &&
    tags(doc,'link').some(node=>node.attribs.rel==='canonical' && officialPosting(absolute(node.attribs.href,base))?.key===page.key);
  return found.map(item => {
    const url = absolute(item.url ?? item.mainEntityOfPage?.['@id'] ?? (found.length === 1 ? base : ''),base);
    const employer=trim(item.hiringOrganization?.name);
    const company=brandedPublisher && !officialEmployerMatches(page,employer) && officialPosting(url)?.key===page.key ?
      page.company : employer;
    const countries=[...new Set([item.jobLocation].flat().map(place=>place?.address?.addressCountry)
      .map(value=>value?.name??value).filter(value=>typeof value==='string'&&value.trim())
      .map(value=>countryName(value)??value))];
    return {
      externalId:trim(item.identifier?.value ?? item.identifier), url, title:trim(item.title),
      company, location:locationOf(item),countries,locationCertain:!!item.jobLocation && item.jobLocationType!=='TELECOMMUTE',
      workMode:item.jobLocationType === 'TELECOMMUTE' ? 'Remote' : '',
      employmentType:employment[item.employmentType] ?? trim(item.employmentType), salary:payOf(item.baseSalary),
      postedAt:item.datePosted, dateKind:'JobPosting.datePosted', validThrough:item.validThrough,
      jd:plain(postingHtml(item.description)), official:!!url && new URL(url).origin === new URL(base).origin &&
        !JOB_AGGREGATORS.has(new URL(url).hostname.replace(/^www\./,''))
    };
  }).filter(item => item.title && item.url && !(item.validThrough && Date.parse(item.validThrough) < Date.now()));
}

function byteDancePosting(html, base) {
  const identity=officialPosting(base);
  if(identity?.company!=='ByteDance' || identity.url!==base) return [];
  const doc=parseDocument(html);
  const title=trim(tags(doc,'meta').find(node=>node.attribs.property==='og:title')?.attribs.content);
  if(!title || !tags(doc,'h2').some(node=>text(node)===title)) return [];
  const apply='https://jobs.bytedance.com/en/resume/'+identity.id+'/apply';
  if(!tags(doc,'a').some(node=>absolute(node.attribs.href,base)===apply && text(node)==='Apply to this job')) return [];
  const paragraphs=tags(doc,'p');
  const field=label=>{
    const paragraph=paragraphs.find(node=>text(node)===label);
    if(!paragraph) return '';
    return text(children(paragraph.parent).find(node=>node.type==='tag'&&node!==paragraph));
  };
  const section=label=>{
    const heading=paragraphs.find(node=>text(node)===label);
    if(!heading) return '';
    const sibling=children(heading.parent).slice(children(heading.parent).indexOf(heading)+1).find(node=>node.type==='tag');
    return text(sibling);
  };
  const location=field('Location:'), responsibilities=section('Responsibilities');
  if(!location||!responsibilities) return [];
  return [{externalId:identity.id,url:base,title,company:identity.company,location,locationCertain:true,
    employmentType:field('Employment Type:'),jd:[responsibilities,section('Qualifications')].filter(Boolean).join('\n\n').slice(0,JOB_DESCRIPTION_LIMIT),
    official:true}];
}

// Amazon's public detail page gives an official ID and apply link even when it has no JSON-LD.
export function amazonCareerPosting(html,url) {
  const posting=amazonPosting(url);
  if(!posting||posting.application) return [];
  const doc=parseDocument(html);
  const canonical=tags(doc,'meta').find(node=>node.attribs.property==='og:url')?.attribs.content;
  if(amazonPosting(absolute(canonical,url))?.id!==posting.id) return [];
  const apply=tags(doc,'a').some(node=>{
    const target=amazonPosting(absolute(node.attribs.href,url));
    return target?.application&&target.id===posting.id;
  });
  const body=findOne(node=>node.attribs?.id==='job-detail-body',children(doc));
  const description=findOne(node=>node.attribs?.class?.split(/\s+/).includes('content'),children(body));
  const places=findOne(node=>node.attribs?.class?.split(/\s+/).includes('location-icon'),children(body));
  const title=text(tags(doc,'h1')[0]), jd=description&&plain(DomUtils.getOuterHTML(description));
  if(!apply||!title||!jd) return [];
  return [{url,title,jd,company:'Amazon',externalId:posting.id,official:true,
    location:tags(places,'li').map(node=>text(node)).filter(Boolean).join(' · ')}];
}
// Google Careers exposes the selected job in HTML beside the search results.
export function googleCareerPosting(html,url) {
  const identity=officialPosting(url);
  if(identity?.company!=='Google') return [];
  const doc=parseDocument(html);
  const canonical=tags(doc,'link').find(node=>node.attribs.rel==='canonical')?.attribs.href;
  if(officialPosting(absolute(canonical,url))?.key!==identity.key) return [];
  for(const section of findAll(node=>node.attribs?.['data-id']===identity.id,children(doc))) {
    const title=text(tags(section,'h2')[0]);
    const headings=tags(section,'h3');
    const about=headings.find(node=>/^about the job$/i.test(text(node)));
    const apply=tags(section,'a').map(node=>{
      if(!/^apply(?: now)?$/i.test(text(node)||node.attribs['aria-label']||'')) return null;
      const target=publicUrl(absolute(node.attribs.href,url));
      return target?.origin===new URL(url).origin && target.pathname.endsWith('/jobs/results/apply') &&
        target.searchParams.has('jobId') ? target : null;
    }).find(Boolean);
    if(!title||!about||!apply) continue;
    const parts=headings.filter(node=>/^(?:minimum qualifications:?|preferred qualifications:?|about the job|responsibilities)$/i.test(text(node)));
    const jd=[...new Set(parts.map(node=>node.parent))].map(node=>plain(DomUtils.getOuterHTML(node))).join('\n');
    if(!jd) continue;
    const location=tags(section,'span').find(node=>node.attribs.class?.split(/\s+/).includes('r0wTof'));
    return [{url,title,jd,company:'Google',externalId:identity.id,official:true,
      location:text(location),countries:apply.searchParams.get('loc')==='US'?['United States']:undefined}];
  }
  return [];
}
const countryNames=new Intl.DisplayNames(['en'],{type:'region'});
const countriesName=value=>typeof value!=='string'?'':/^[A-Z]{2}$/.test(value)?countryNames.of(value):
  ({USA:'United States',UK:'United Kingdom'})[value]??value;
// Today and Yesterday describe local calendar days, including days with a DST transition.
function localMidnight(at,offset=0) {
  const date=new Date(at);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate()+offset);
  return date;
}
export function workdayAge(label, at = Date.now()) {
  const day=workdayRelativeDay(label);
  if(day==='today') return {ageFloor:null,postedAfter:localMidnight(at).toISOString()};
  if(day==='yesterday') return {ageFloor:localMidnight(at).toISOString(),postedAfter:localMidnight(at,-1).toISOString()};
  const count=/(\d+)(\+)?\s*days?\s*ago/i.exec(label??'');
  if(!count) return {ageFloor:null,postedAfter:null};
  const days=Number(count[1]);
  return {ageFloor:new Date(at-days*86_400_000).toISOString(),
    postedAfter:count[2]?null:new Date(at-(days+1)*86_400_000).toISOString()};
}
const workdayEmploymentType=value=>{
  if(typeof value!=='string') return undefined;
  const type=trim(value);
  if(/^full[ _-]?time$/i.test(type)) return 'Full-time';
  if(/^part[ _-]?time$/i.test(type)) return 'Part-time';
  return employment[type]??(type||undefined);
};
export const workdayAgeFloor = (label, at = Date.now()) => workdayAge(label,at).ageFloor;
export function workdayAgeLabel(job,at=Date.now()) {
  if(!job.official||job.provider!=='workday') return null;
  const day=workdayRelativeDay(job.postingLabel);
  if(!day) return !job.postedAt?job.postingLabel||null:null;
  const after=Date.parse(workdayRelativePostingDate(job,at));
  if(!Number.isFinite(after)) return null;
  const posted=localMidnight(after);
  const inWindow=hours=>['detected','verified'].includes(freshness(job,hours,at,at));
  if(+posted===+localMidnight(at) && inWindow(24)) return 'Today';
  if(+posted===+localMidnight(at,-1) && inWindow(72)) return 'Yesterday';
  return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'}).format(posted);
}
function record(source, item) {
  const url = canonicalUrl(item.url);
  if (!acceptsPostingUrl(source,url,item.official) || !item.title)
    throw new SourceError('Listing contained an invalid job identity.');
  const identity = postingIdentity(url);
  const externalId = item.externalId || identity?.externalId || url;
  const key = source.id + ':' + externalId;
  const keys = [...new Set([key,identity?.key,amazonPosting(url)?.key,comeetPosting(url)?.key,officialPosting(url)?.key].filter(Boolean))];
  const postedAt = exactDate(item.postedAt) ? new Date(item.postedAt).toISOString() : null;
  const company=(source.provider==='github'&&listLeadEmployer(item.company))||item.company||source.name||source.tenant;
  return { ...item, seniority:item.seniority||levelOf(item.title), ageFloor:earliest(item.ageFloor, postedAt), externalId, key, keys, url, company,
    official:item.official ?? !['rss','github'].includes(source.provider), provider:identity?.source.provider ?? source.provider,
    postedAt,
    dateEvidence:item.postedAt ? { date:item.postedAt, kind:item.dateKind, url:item.evidenceUrl ?? source.endpoint } : undefined };
}

export async function respectWorkdayRobots(source,fetcher,signal) {
  // Oracle Recruiting hosts are checked the same way (most answer 404: no rules).
  if(source.provider==='oracle') return respectCareerRobots(source,fetcher,signal);
  if(source.provider!=='workday'||!source.permitted) return;
  return respectCareerRobots(source,fetcher,signal,['/'+source.site]);
}

export async function respectCareerRobots(source,fetcher,signal,additionalPaths=[]) {
  let response;
  try {response=await fetcher(source.origin+'/robots.txt',{signal,redirect:'manual'});}
  catch(error) {
    if(error.status===404) return;
    error.robotsCheck=true;throw error;
  }
  if(response.status===404 || redirectResponse(response)) return;
  const groups=[];
  let group={agent:[],rules:[]};
  const flush=()=>{if(group.agent.length) groups.push(group);group={agent:[],rules:[]};};
  for(const line of (await limited(response,120_000)).split('\n')) {
    const [_,directive,value]=/^\s*([a-z-]+)\s*:\s*([^#]*?)\s*(?:#.*)?$/i.exec(line)??[];
    if(directive?.toLowerCase()==='user-agent'&&value) {
      if(group.rules.length||group.crawlDelay!==undefined) flush();
      group.agent.push(value.toLowerCase());
    } else if (/^(?:allow|disallow)$/i.test(directive??'')&&/^\*?\//.test(value??'')) {
      group.rules.push({allow:directive.toLowerCase()==='allow',path:value});
    } else if (directive?.toLowerCase()==='crawl-delay'&&/^\d+(?:\.\d+)?$/.test(value)) {
      group.crawlDelay=Math.max(group.crawlDelay??0,Number(value)*1000);
    }
  }
  flush();
  const specific=groups.filter(entry=>entry.agent.includes('meshjob'));
  const selected=specific.length?specific:groups.filter(entry=>entry.agent.includes('*'));
  const rules=selected.flatMap(entry=>entry.rules);
  const check=target=>{
    const rule=rules.filter(entry=>{
      const trailing=entry.path.endsWith('$');
      const fragment=trailing?entry.path.slice(0,-1):entry.path;
      const pattern=fragment.split('*').map(value=>value.replace(/[\^$.*+?()[\]{}|]/g,'\\$&')).join('.*');
      return new RegExp('^'+pattern+(trailing?'$':'')).test(target);
    }).sort((a,b)=>b.path.length-a.path.length||Number(b.allow)-Number(a.allow))[0];
    if(rule&&!rule.allow) {
      const error=new SourceError('This career site disallows automated checks for the required path.');
      error.robots=true;throw error;
    }
  };
  const {pathname,search}=new URL(source.endpoint);
  [pathname+search,...additionalPaths].forEach(check);
  return {check,crawlDelay:Math.max(0,...selected.map(entry=>entry.crawlDelay??0))};
}

// Paged boards that list the newest postings first (Workday, SmartRecruiters) and hold more than a few hundred jobs are
// read back only as far as the user's posting window (spec 3.1). Paging ends at the first page, after the first, whose
// postings are all older than the window, or at the page budget. Every posting newer than the oldest one on the last page
// was then read, so the read is complete for postings since that moment (`since`): closures are judged only there.
// Offset-based adapters overlap pages by one posting. If they do not meet, the page is read again five places earlier.
// A list still out of step, or one that is not newest first, is kept without closures (partial). A board found
// unsorted is read in full for a week. Numbered-page adapters check counts and duplicate IDs as they fetch each page.
export const WINDOW_ABOVE = {workday:600, smartrecruiters:500, oracle:500, jibe:500};
export const WINDOW_PAGES = {workday:100, smartrecruiters:30, oracle:100, jibe:60};
const DAY = 86_400_000;
const floorOf = row => Date.parse(row.ageFloor ?? '') || Date.now();
const afterOf = row => Date.parse(row.postedAfter ?? '') || -Infinity;
export async function readBack(page, first, {size, pages, since, overlap=true}) {
  const seen = new Map(), cutoff = Date.parse(since);
  const add = rows => { for (const row of rows) if (!seen.has(row.externalId)) seen.set(row.externalId,row); };
  const result = (rows, extra = {}) => ({items:[...seen.values()], since:new Date(Math.min(...rows.map(floorOf))).toISOString(), ...extra});
  add(first);
  let rows = first, offset = 0;
  for (let index = 1; ; index++) {
    if ((rows.listed ?? rows.length) < size) return {items:[...seen.values()]};
    if (index >= pages) return result(rows);
    const last = rows.at(-1).externalId;
    let step = overlap ? size - 1 : size, next = await page(offset + step);
    if (overlap && next.length && !next.some(row => row.externalId === last)) {
      next = await page(offset + size - 6); step = size - 6;
      if (next.length && !next.some(row => row.externalId === last)) return {items:[...seen.values()], partial:true};
    }
    offset += step;
    if ((!overlap || index >= 2) && Math.max(...next.map(afterOf)) > Math.min(...rows.map(floorOf)) + (overlap ? DAY : 0))
      return {items:[...seen.values()], partial:true, unsorted:true};
    add(next);
    if (!(next.listed ?? next.length)) return {items:[...seen.values()]};
    if (next.every(row => floorOf(row) < cutoff)) return result(next);
    rows = next;
  }
}
const windowed = (source, total, since, now = Date.now()) => !!since && total > WINDOW_ABOVE[source.provider] &&
  !(Date.parse(source.unsortedAt ?? '') > now - 7 * DAY);

const smartPosting = (source, job) => {
  const place=job.location??{};
  return {externalId:String(job.id),title:job.name,company:job.company?.name,requisition:job.refNumber,
    location:[place.city,place.region,countriesName(String(place.country??'').toUpperCase())].filter(Boolean).join(', '),
    countries:place.country?[countriesName(String(place.country).toUpperCase())]:undefined,locationCertain:!!place.city&&!place.remote,
    workMode:place.remote?'Remote':place.hybrid?'Hybrid':'',employmentType:job.typeOfEmployment?.label,
    url:'https://jobs.smartrecruiters.com/'+source.tenant+'/'+job.id,postedAt:job.releasedDate,dateKind:'SmartRecruiters.releasedDate',
    ...(exactDate(job.releasedDate) ? {ageFloor:job.releasedDate,postedAfter:job.releasedDate} : {})};
};
async function smartrecruiters(source, fetcher, options, {quick=false, since=null}={}) {
  const page=async offset=>{
    const data=await json(await fetcher(source.endpoint+'?limit=100&offset='+offset,options));
    if (!Array.isArray(data.content) || !Number.isInteger(data.totalFound)) throw new SourceError('Invalid SmartRecruiters listing.');
    return {total:data.totalFound,rows:data.content.map(job=>smartPosting(source,job))};
  };
  const first=await page(0), total=first.total;
  // A directory look needs only the newest page.
  if (quick) return {items:first.rows,partial:first.rows.length<total,total};
  if (windowed(source,total,since)) return {...await readBack(async offset=>(await page(offset)).rows,first.rows,{size:100,pages:WINDOW_PAGES.smartrecruiters,since}),total};
  const items=[...first.rows];
  for (let offset=100; items.length<total && offset<5000; offset+=100) {
    const next=await page(offset);
    if (!next.rows.length) break;
    items.push(...next.rows);
  }
  if (total>5000) return {items,partial:true,total};
  if (items.length!==total) throw new SourceError('SmartRecruiters pagination was incomplete.');
  return {items,total};
}
// Workable's public widget API lists every published job in one cached GET; its paged search API (v3) blocks an
// address for hours after a few dozen boards, so it is not used for listings.
// Oracle Recruiting Cloud lists a site's postings newest first, 100 per page, with the posting day (PostedDate). The day
// bounds the age within a day either side of time zones; the posting detail gives the exact time (ExternalPostedStartDate).
export const ORACLE_PAGE = 100, ORACLE_CAP = 5000;
const oracleRow = (source, job) => {
  const others = Array.isArray(job.secondaryLocations) ? job.secondaryLocations : [];
  const places = [job.PrimaryLocation,...others.map(place => place?.Name)].filter(value => typeof value === 'string' && value);
  const codes = [job.PrimaryLocationCountry,...others.map(place => place?.CountryCode)].filter(code => typeof code === 'string' && /^[A-Z]{2}$/.test(code));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(job.PostedDate ?? '') && Date.parse(job.PostedDate) <= Date.now() ? job.PostedDate : null;
  return {externalId:String(job.Id),title:job.Title,location:job.PrimaryLocation,locationDetails:places.length > 1 ? places.join(' · ') : undefined,
    countries:codes.length ? [...new Set(codes.map(countriesName))] : undefined,
    locationCertain:/,/.test(job.PrimaryLocation ?? '') && job.WorkplaceTypeCode !== 'ORA_REMOTE',workMode:job.WorkplaceType || '',
    url:source.origin + '/hcmUI/CandidateExperience/en/sites/' + source.site + '/job/' + job.Id,
    ...(day ? {postingLabel:'Posted ' + day,ageFloor:day + 'T00:00:00Z',postedAfter:new Date(Date.parse(day) - DAY).toISOString()} : {})};
};
const oracleFacts = info => {
  const posted = exactDate(info.ExternalPostedStartDate) ? new Date(info.ExternalPostedStartDate).toISOString() : null;
  const text = [info.ExternalDescriptionStr,info.ExternalResponsibilitiesStr,info.ExternalQualificationsStr,info.CorporateDescriptionStr]
    .filter(value => typeof value === 'string' && value).join('\n');
  return {...(text ? {jd:plain(text)} : {}),...(info.RequisitionId ? {requisition:String(info.RequisitionId)} : {}),
    ...(posted ? {postedAt:posted,dateKind:'Oracle.ExternalPostedStartDate'} : {}),...(info.JobSchedule ? {employmentType:info.JobSchedule} : {})};
};
// One posting from its detail endpoint, or null when the site no longer lists it (the endpoint answers with no items).
async function oracleDetail(source, id, fetcher, signal) {
  const data = await json(await fetcher(source.origin + '/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true' +
    '&finder=ById;Id=%22' + id + '%22,siteNumber=' + source.site,{signal}));
  if (!Array.isArray(data.items)) throw new SourceError('Oracle Recruiting returned an unrecognized posting.');
  const info = data.items[0];
  if (info && String(info.Id) !== id) throw new SourceError('Job detail identity did not match.');
  return info ?? null;
}
async function oracle(source, fetcher, options, {quick=false, since=null}={}) {
  let skipped = 0;
  const page = async offset => {
    const data = await json(await fetcher(source.endpoint + '?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=' +
      source.site + ',limit=' + ORACLE_PAGE + ',offset=' + offset + ',sortBy=POSTING_DATES_DESC',options));
    const search = data.items?.[0];
    if (!search || !Number.isInteger(search.TotalJobsCount) || search.TotalJobsCount < 0 || !Array.isArray(search.requisitionList))
      throw new SourceError('Oracle Recruiting returned an unrecognized listing.');
    // A posting without a numeric id or a title is skipped and makes the read partial, as on Workday.
    const valid = search.requisitionList.filter(job => ORACLE_ID.test(String(job?.Id ?? '')) && typeof job.Title === 'string' && job.Title);
    if (search.requisitionList.length && !valid.length) throw new SourceError('Oracle Recruiting returned unrecognized postings.');
    skipped += search.requisitionList.length - valid.length;
    return {total:search.TotalJobsCount,rows:Object.assign(valid.map(job => oracleRow(source,job)),{listed:search.requisitionList.length})};
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    skipped = 0;
    const first = await page(0), total = first.total;
    if (quick) return {items:first.rows,partial:true,total};
    if (windowed(source,total,since)) {
      const back = await readBack(async offset => (await page(offset)).rows,first.rows,{size:ORACLE_PAGE,pages:WINDOW_PAGES.oracle,since});
      return {...back,...(skipped ? {partial:true} : {}),total};
    }
    const rows = [...first.rows];
    for (let offset = ORACLE_PAGE; offset < Math.min(total,ORACLE_CAP) && first.rows.listed === ORACLE_PAGE; offset += ORACLE_PAGE) {
      const next = await page(offset);
      rows.push(...next.rows);
      if (next.rows.listed < ORACLE_PAGE) break;
    }
    const items = [...new Map(rows.map(row => [row.externalId,row])).values()];
    if (total > ORACLE_CAP) return {items,partial:true,total};
    // A posting added or closed while paging shifts the pages; the board is read once more.
    if (items.length === rows.length && items.length + skipped === total) return {items,...(skipped ? {partial:true} : {}),total};
  }
  throw new SourceError('Oracle Recruiting pagination was incomplete or repeated job IDs.');
}
// A search lead on an Oracle site is read through its one posting.
export async function oraclePostingOf(identity, fetcher, signal) {
  const {source, externalId} = identity;
  const info = await oracleDetail(source,externalId,fetcher,signal);
  if (!info) throw new SourceError('The posting is no longer listed.',404);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(info.ExternalPostedStartDate ?? '')?.[0];
  return record(source,{...oracleRow(source,{...info,PostedDate:day}),...oracleFacts(info)});
}

const JIBE_PAGE = 100, JIBE_CAP = 25_000;
const jibeQueues = new WeakMap();
const jibeClock = {
  now:()=>performance.now(),
  wait:(ms,signal)=>new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const timer=setTimeout(()=>{
      signal?.removeEventListener('abort',abort);
      resolve();
    },ms);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal?.addEventListener('abort',abort,{once:true});
  })
};
async function jibeApi(source, fetcher, signal, timing = jibeClock) {
  const robots = await respectCareerRobots(source,fetcher,signal);
  const delay = Math.max(5000,robots?.crawlDelay ?? 0);
  if (delay > 2_147_483_647) throw new SourceError('Jibe crawl-delay is too long to schedule.');
  if (!jibeQueues.has(timing)) jibeQueues.set(timing,new Map());
  const hosts = jibeQueues.get(timing);
  if (!hosts.has(source.origin)) hosts.set(source.origin,{tail:Promise.resolve(),last:-Infinity});
  const queue = hosts.get(source.origin);
  return query => {
    const url = new URL(source.endpoint);
    url.search = query;
    robots?.check(url.pathname + url.search);
    // Serialize listings and keyword lookups to the same host, including across independent reads.
    const request = queue.tail.then(async () => {
      signal?.throwIfAborted();
      const remaining = delay - (timing.now() - queue.last);
      if (remaining > 0) await timing.wait(Math.ceil(remaining),signal);
      signal?.throwIfAborted();
      try { return await json(await fetcher(url.href,{signal})); }
      finally { queue.last = timing.now(); }
    });
    queue.tail = request.catch(()=>{});
    return request;
  };
}
const jibeSlug = /^[\w-]{1,100}$/;
// AMD uses the numeric requisition in its posting URLs when the listing omits a slug.
const jibeJobId = (source, job) => job?.slug ??
  (source.tenant==='careers.amd.com' && /^\d+$/.test(job?.req_id ?? '') ? String(job.req_id) : undefined);
const jibeValid = (job,id) => typeof id === 'string' && jibeSlug.test(id) && typeof job.title === 'string' && trim(job.title);
const jibeCountry = place => countriesName(trim(place.country_code).toUpperCase() || trim(place.country));
const jibePlace = place => trim(place.full_location) || [
  [place.city,place.state].map(trim).filter(Boolean).join(', ') || trim(place.location_name),jibeCountry(place)
].filter(Boolean).join(', ');
const jibeRow = (source, job, id) => {
  const location = jibePlace(job);
  const places = [job,...(Array.isArray(job.additional_locations) ? job.additional_locations.filter(Boolean) : [])];
  const locations = [...new Set(places.map(jibePlace).filter(Boolean))];
  const countries = [...new Set(places.map(jibeCountry).filter(Boolean))];
  const mode = /\b(remote|hybrid|on[- ]site)\b/i.exec([...locations,...places.map(place=>place.location_name)].join(' · ')) ??
    /(?:\(| - )(remote|hybrid|on[- ]site)\b/i.exec(job.title);
  const workMode = mode ? ({remote:'Remote',hybrid:'Hybrid','on-site':'On-site','on site':'On-site'})[mode[1].toLowerCase()] : undefined;
  const url = publicUrl(absolute(job.meta_data?.canonical_url,source.origin));
  const canonical = url?.origin === source.origin && JIBE_POSTING.exec(url.pathname)?.[1] === id;
  if (canonical) url.searchParams.delete('lang');
  const fallback = source.origin + '/jobs/' + id;
  const postingUrl = officialPosting(fallback)?.url ?? (canonical ? url.href : fallback);
  const rawDate = trim(job.posted_date);
  const stamp = rawDate.replace(/([+-]\d{2})(\d{2})$/,'$1:$2');
  const postedAt = exactDate(stamp) ? new Date(stamp).toISOString() : null;
  const day = /^\d{4}-\d\d-\d\d$/.test(rawDate) ? Date.parse(rawDate) :
    /^[A-Za-z]+ \d{1,2}, \d{4}$/.test(rawDate) ? Date.parse(rawDate + ' UTC') : NaN;
  return {externalId:id,title:trim(job.title),location,locationDetails:locations.join(' · '),countries,
    ...(workMode ? {workMode} : {}),locationCertain:!!job.city && workMode !== 'Remote',
    employmentType:employment[job.employment_type] ?? job.employment_type,
    requisition:job.req_id == null ? undefined : String(job.req_id),jd:job.description ? plain(job.description) : undefined,
    updatedAt:job.update_date,url:postingUrl,
    ...(postedAt ? {postedAt,ageFloor:postedAt,postedAfter:postedAt,dateKind:'Jibe.posted_date'} :
      day <= Date.now() ? {ageFloor:new Date(day).toISOString().slice(0,10)+'T00:00:00Z',postedAfter:new Date(day-DAY).toISOString()} : {})};
};
async function jibe(source, fetcher, signal, {quick, since, jibeTiming}) {
  const api = await jibeApi(source,fetcher,signal,jibeTiming);
  // Numbered pages cannot overlap. Check counts and repeated IDs on every page used for closures.
  for (let attempt = 0; attempt < 3; attempt++) {
    const items = new Map();
    let total, skipped = 0, consistent = true;
    const page = async offset => {
      if (total !== undefined && offset >= total) return [];
      const data = await api('page=' + (offset / JIBE_PAGE + 1) + '&limit=' + JIBE_PAGE + '&sortBy=posted_date&descending=true');
      if (!Array.isArray(data?.jobs) || !Number.isInteger(data.totalCount) || data.totalCount < 0)
        throw new SourceError('Jibe returned an unrecognized listing.');
      total ??= data.totalCount;
      const listed = data.jobs.length;
      const valid = data.jobs.map(job => [job?.data,jibeJobId(source,job?.data)]).filter(([job,id])=>jibeValid(job,id));
      if (listed && !valid.length) throw new SourceError('Jibe returned unrecognized postings.');
      skipped += listed - valid.length;
      consistent &&= data.totalCount === total && listed === Math.min(JIBE_PAGE,total - offset);
      const rows = valid.map(([job,id]) => {
        const row = jibeRow(source,job,id);
        if (items.has(row.externalId)) consistent = false;
        else items.set(row.externalId,row);
        return row;
      });
      return consistent ? Object.assign(rows,{listed}) : [];
    };
    const first = await page(0);
    if (quick) return {items:[...items.values()],partial:true,total};
    if (!consistent) continue;
    if (windowed(source,total,since)) {
      const back = await readBack(page,first,{size:JIBE_PAGE,pages:WINDOW_PAGES.jibe,since,overlap:false});
      if (consistent) return {...back,...(skipped ? {partial:true} : {}),total};
    } else {
      for (let offset = JIBE_PAGE; consistent && offset < Math.min(total,JIBE_CAP); offset += JIBE_PAGE) await page(offset);
      if (consistent) return {items:[...items.values()],partial:!!skipped || total > JIBE_CAP,total};
    }
  }
  throw new SourceError('Jibe pagination was incomplete or repeated job IDs.');
}
async function jibeDetail(source, id, fetcher, signal, jibeTiming) {
  const api = await jibeApi(source,fetcher,signal,jibeTiming);
  const data = await api('keywords=' + encodeURIComponent(id) + '&limit=10');
  if (!Array.isArray(data?.jobs)) throw new SourceError('Jibe returned an unrecognized posting.');
  const job = data.jobs.find(job => jibeJobId(source,job?.data) === id)?.data;
  if (job && !jibeValid(job,id)) throw new SourceError('Jibe returned an unrecognized posting.');
  return job ? jibeRow(source,job,id) : null;
}
export async function jibePostingOf(identity, fetcher, signal, {jibeTiming} = {}) {
  const {source,externalId} = identity;
  const item = await jibeDetail(source,externalId,fetcher,signal,jibeTiming);
  if (!item) throw new SourceError('The posting is no longer listed.',404);
  return record(source,item);
}

function atlassianLocation(value) {
  const [label, region = '', address = ''] = trim(value).split(/\s+-\s+/);
  const flexible = /\s+or remote$/i;
  const labelCountry = countryName(label.replace(flexible,''));
  const regionCountry = countryName(region.replace(flexible,''));
  const country = regionCountry ?? labelCountry;
  const mixed = /\b(?:hybrid|or remote|on[- ]?site|in office)\b/i.test(label + ' ' + region);
  const remote = !mixed && (/^remote$/i.test(label) || (!!labelCountry && /^remote$/i.test(region)));
  const state = regionCountry === 'United States' && /, ([A-Za-z ]+) \d{5}(?:-\d{4})? United States$/i.exec(address)?.[1];
  const parts = remote ? ['Remote',country] : [
    labelCountry && !flexible.test(label) ? labelCountry : label,
    state,
    regionCountry && flexible.test(region) ? regionCountry + ' or Remote' : regionCountry ?? region
  ];
  const location = [...new Set(parts.filter(Boolean))].join(', ');
  return {location,country,remote};
}

function atlassianRow(job) {
  const places = (Array.isArray(job.locations) ? job.locations : [])
    .filter(value => typeof value === 'string' && trim(value)).map(atlassianLocation);
  // The last update puts an upper bound on the posting date at calendar-day precision.
  const day = /^(\d{4}-\d{2}-\d{2})(?:\s|$)/.exec(job.portalJobPost.updatedDate)?.[1];
  const floor = day + 'T00:00:00Z';
  const ageFloor = Number.isFinite(Date.parse(floor)) && new Date(floor).toISOString().startsWith(day) ? floor : undefined;
  const sections = [job.overview,job.responsibilities,job.qualifications].filter(value => typeof value === 'string');
  return {externalId:String(job.id),title:trim(job.title),url:job.portalJobPost.portalUrl,
    location:places[0]?.location,locationDetails:places.map(place => place.location).join(' · '),
    countries:[...new Set(places.map(place => place.country).filter(Boolean))],
    workMode:places.length && places.every(place => place.remote) ? 'Remote' : undefined,
    employmentType:typeof job.type === 'string' ? trim(job.type) : undefined,
    jd:plain(sections.join('\n')),ageFloor};
}
async function workable(source, fetcher, options) {
  const data=await json(await fetcher('https://apply.workable.com/api/v1/widget/accounts/'+source.tenant,options));
  if (!Array.isArray(data.jobs)) throw new SourceError('Invalid Workable listing.');
  // The widget lists a job once per location; one row per shortcode keeps every location.
  const byCode=new Map();
  for(const job of data.jobs.filter(job=>job.shortcode&&job.title)) {
    const known=byCode.get(job.shortcode);
    if(known) known.locations=[...(known.locations??[]),...(job.locations??[])];
    else byCode.set(job.shortcode,{...job,locations:[...(job.locations??[])]});
  }
  return {items:[...byCode.values()].map(job=>{
    // Workable publishes a date only; it bounds age but cannot prove a job is new within hours.
    const published=Date.parse(job.published_on);
    const places=(job.locations??[]).filter(place=>!place.hidden);
    const first=places[0]??{city:job.city,region:job.state,country:job.country};
    return {externalId:String(job.shortcode).toUpperCase(),title:job.title,company:data.name||undefined,
      location:[first.city,first.region,first.country].filter(Boolean).join(', '),
      countries:[...new Set((places.length?places:[first]).map(place=>place.country).filter(Boolean))],
      workMode:job.telecommuting?'Remote':'',employmentType:job.employment_type||'',
      url:'https://apply.workable.com/'+source.tenant+'/j/'+job.shortcode+'/',
      ageFloor:Number.isFinite(published)&&published+86_400_000<Date.now()?new Date(published+86_400_000).toISOString():null};
  })};
}
// Hacker News "Who is hiring?" (startups): the current monthly thread through the public Algolia API.
const decode = value => plain('<p>'+String(value??'')+'</p>');
export function hiringRows(thread) {
  return (thread.children ?? []).filter(comment=>comment?.text && Number.isInteger(comment.id)).flatMap(comment=>{
    const first = decode(String(comment.text).split(/<p>/i)[0]);
    const parts = first.split('|').map(trim).filter(Boolean);
    const links = [...String(comment.text).matchAll(/href="([^"]+)"/gi)].map(match=>absolute(decode(match[1]),'https://example.com/')).filter(Boolean);
    const url = links.find(link=>postingIdentity(link)) ?? links.find(link=>/greenhouse\.io|ashbyhq\.com|lever\.co|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|\/(?:careers?|jobs?)(?:[\/?#]|$)/i.test(link)) ?? links[0];
    if (parts.length < 2 || !url) return [];
    const where = parts.slice(2).filter(part=>/remote|onsite|on-site|hybrid|,|\b(?:US|USA|UK|EU|NYC|SF)\b/i.test(part)&&!/full.?time|part.?time|contract|intern|salary|equity|visa|[€$£]|\d+k\b/i.test(part)&&!/^(?:remote|onsite|on-site|hybrid)$/i.test(part)).join(' · ');
    const listed = Number(comment.created_at_i) > 0 ? new Date(comment.created_at_i*1000).toISOString() : null;
    return [{externalId:String(comment.id),url,company:parts[0].slice(0,160),title:parts[1].slice(0,240),location:where.slice(0,240),
      workMode:/\bremote\b/i.test(first)?'Remote':/\bhybrid\b/i.test(first)?'Hybrid':/\bon-?site\b/i.test(first)?'On-site':'',
      official:false,listedAt:listed,ageFloor:listed,jd:decode(comment.text).slice(0,JOB_DESCRIPTION_LIMIT)}];
  });
}
async function hackerNews(source, fetcher, options) {
  const search = await json(await fetcher(source.endpoint,options));
  const story = (search.hits ?? []).find(hit=>/who is hiring\?/i.test(hit.title ?? '') && /^\d+$/.test(String(hit.objectID)));
  if (!story) throw new SourceError('No current "Who is hiring?" thread was found.');
  const thread = await json(await fetcher('https://hn.algolia.com/api/v1/items/'+story.objectID,options));
  if (String(thread.id) !== String(story.objectID) || !Array.isArray(thread.children)) throw new SourceError('The hiring thread was incomplete.');
  return { items:hiringRows(thread).map(item=>({...item,attribution:'Hacker News'})) };
}
// Some Workday sites report the total only on the first page. Their relative labels also saturate at "30+ Days Ago",
// and featured or grouped jobs can interrupt the date order. For a month of coverage, read every page below the
// provider's 2,000-posting cap. Capped boards still use the bounded window read when possible. Jobs posted or closed while
// paging shift the pages, so a full read that does not add up is retried once; a nearly complete read is then kept as a
// partial snapshot (no closures), and anything worse is an error.
const WORKDAY_CAP = 2000;
async function workday(source, fetcher, options, {quick=false, since=null}={}) {
  if (!source.permitted) throw new SourceError('Confirm that this career site permits automated public access before connecting.');
  // One malformed posting is skipped and makes the read partial, so it neither fails the board nor closes jobs.
  let skipped = 0;
  const page = async offset => {
    const data = await json(await fetcher(source.endpoint,{...options,method:'POST',body:{appliedFacets:{},limit:20,offset,searchText:''}}));
    if (!Number.isInteger(data.total) || data.total < 0 || !Array.isArray(data.jobPostings)) throw new SourceError('Workday returned an unrecognized listing.');
    const at = Date.now();
    const valid = data.jobPostings.filter(line => typeof line?.externalPath==='string' && line.externalPath.startsWith('/job/'));
    if (data.jobPostings.length && !valid.length) throw new SourceError('Workday returned an unrecognized posting path.');
    skipped += data.jobPostings.length - valid.length;
    const rows = valid.map(line => {
      const externalId = workdayId(line.externalPath) ?? line.bulletFields?.[0] ?? line.externalPath;
      return {externalId,url:absolute('/' + source.site + line.externalPath,source.origin),title:line.title,location:line.locationsText,
        employmentType:workdayEmploymentType(line.timeType),postingLabel:line.postedOn,postingLabelDay:workdayRelativeDay(line.postedOn)?localMidnight(at).toISOString():null,...workdayAge(line.postedOn,at)};
    });
    // The page size as listed, so a skipped posting does not read as the last page.
    return {total:data.total, rows:Object.assign(rows,{listed:data.jobPostings.length})};
  };
  const dedupe = rows => [...new Map(rows.map(row => [row.externalId,row])).values()];
  for (let attempt = 0; attempt < 2; attempt++) {
    skipped = 0;
    const first = await page(0), total = first.total;
    // Quick checks read the newest two pages for new jobs only; closures need a complete read.
    if (quick) return {items:dedupe([...first.rows,...(first.rows.length === 20 ? (await page(20)).rows : [])]),partial:true,total};
    const monthWindow = Date.parse(since) <= Date.now() - 30 * DAY;
    if ((!monthWindow || total >= WORKDAY_CAP) && windowed(source,total,since)) {
      const back = await readBack(async offset => (await page(offset)).rows,first.rows,{size:20,pages:WINDOW_PAGES.workday,since});
      return {...back,...(skipped ? {partial:true} : {}),total};
    }
    const rows = [...first.rows];
    for (let offset = 20; rows.length < Math.min(total,WORKDAY_CAP); offset += 20) {
      const next = await page(offset);
      rows.push(...next.rows);
      if (next.rows.listed < 20) break;
    }
    const items = dedupe(rows);
    if (total >= WORKDAY_CAP) return {items,partial:true,total};
    if (!skipped && items.length === total && rows.length === total) return {items,total};
    if (skipped && items.length + skipped === total && rows.length + skipped === total) return {items,partial:true,total};
    if (attempt === 1 && total > 0 && items.length >= total * 0.9) return {items,partial:true,total};
  }
  throw new SourceError('Workday pagination was incomplete or repeated job IDs.');
}

function githubRows(data, source) {
  const level=listLevel(source);
  const speedy=/^speedyapply\//i.test(source.tenant);
  const results = [];
  const document = parseDocument(data);
  let lastCompany = '';
  function add(columns,urls,applyUrls) {
    if (columns.length < 2) return;
    const clean = column => plain(column.replace(/!?\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/\*\*/g,''));
    const employer = clean(columns[0]);
    if (employer && !/^[↳↪⤷\-–—]+$/u.test(employer)) lastCompany = employer;
    const direct = speedy && urls.find(value=>officialPosting(value));
    const url = direct || urls.find(value=>postingIdentity(value)) ||
      (speedy && listLeadEmployer(lastCompany) && applyUrls.find(value=>publicUrl(value)));
    const title = clean(columns[1]);
    const age=/^(\d{1,3})d$/i.exec(trim(columns.at(-1)));
    if (url && title) results.push({url,title,company:lastCompany,location:clean(columns[2] ?? ''),official:false,seniority:levelOf(title)||level,
      ...(speedy&&age?{listedAt:new Date(Date.now()-Number(age[1])*86_400_000).toISOString()}:{}),
      ...(speedy?{attribution:source.name}:{})});
  }
  for (const row of tags(document,'tr')) {
    const columns = tags(row,'td');
    const links = node=>tags(node,'a').map(link=>link.attribs.href);
    add(columns.map(node=>text(node)),links(row),links(columns[3]));
  }
  const links = value=>[...value.matchAll(/https:\/\/[^\s<>"')\]]+/g)].map(match=>match[0].replace(/\|$/, ''));
  lastCompany = '';
  for (const line of data.split('\n')) {
    if (!line.trimStart().startsWith('|')) continue;
    const columns=line.split('|').slice(1,-1);
    add(columns,links(line),links(columns[3]??''));
  }
  if (!results.length) throw new SourceError('No supported job rows in this Markdown list.');
  return results;
}
// New-grad and internship lists say the level of every row; the title still wins when it states one.
export const listLevel = source => /intern/i.test((source?.tenant ?? '') + '/' + (source?.site ?? '')) ? 'Intern'
  : /new.?grad|college|early.?career/i.test((source?.tenant ?? '') + '/' + (source?.site ?? '')) ? 'Entry' : '';
// Aggregated JSON lists (SimplifyJobs listings.json): thousands of employers in one request.
const SPONSORSHIP={'Offers Sponsorship':'Likely','Does Not Offer Sponsorship':'Not Supported','U.S. Citizenship is Required':'Not Supported'};
export function listingRows(data, source) {
  let rows;
  try { rows=JSON.parse(data); } catch { throw new SourceError('The JSON job list could not be read.'); }
  if (!Array.isArray(rows)) throw new SourceError('The JSON job list has an unsupported layout.');
  const level = listLevel(source);
  return rows.filter(row=>row&&row.active!==false&&row.is_visible!==false&&typeof row.url==='string'&&row.title&&row.company_name).flatMap(row=>{
    const url=absolute(row.url,'https://github.com/');
    if (!url) return [];
    const places=Array.isArray(row.locations)?row.locations:[...String(row.locations??'').matchAll(/'([^']+)'|"([^"]+)"/g)].map(match=>match[1]??match[2]);
    const listed=Number(row.date_posted)>0?new Date(Number(row.date_posted)*1000).toISOString():null;
    const status=SPONSORSHIP[row.sponsorship];
    return [{url,title:trim(row.title),company:trim(row.company_name),location:places.map(trim).filter(Boolean).join(' · '),official:false,seniority:levelOf(row.title)||level,
      attribution:source.name,listedAt:listed&&Date.parse(listed)<=Date.now()?listed:null,ageFloor:listed&&Date.parse(listed)<=Date.now()?listed:null,
      ...(status?{sponsorship:{status,items:[{status,scope:'visa sponsorship',text:source.name+' lists: '+row.sponsorship,url}]}}:{})}];
  });
}
function feedRows(data, source, employerFeed) {
  const doc = parseDocument(data,{xmlMode:true});
  const root = doc.children.find(node => ['rss','feed','rdf:RDF'].includes(node.name));
  if (!root) throw new SourceError('The URL did not return RSS or Atom.');
  if (!data.includes('</'+root.name+'>') || employerFeed && (!element(root,'channel') || !data.includes('</channel>')))
    throw new SourceError('The feed snapshot was incomplete.');
  return [...tags(root,'item'),...tags(root,'entry')].flatMap(node => {
    const link = children(node).find(item=>item.name==='link'&&(!item.attribs.rel||item.attribs.rel==='alternate'));
    const url = absolute(link?.attribs?.href ?? text(link),source.url);
    const heading = text(node,'title');
    const description = text(node,'description') || text(node,'summary');
    if (employerFeed) {
      const posting = officialPosting(url);
      if (posting?.company !== employerFeed.company || !heading) throw new SourceError('Feed contained an invalid job identity.');
      const location = text(node,'g:location');
      const country = countryName(/(?:^|,\s*)([a-z]{2})$/i.exec(location)?.[1]);
      return [{url,title:heading,company:employerFeed.company,externalId:text(node,'g:id') || posting.id,
        location,countries:country?[country]:[],attribution:employerFeed.company,jd:plain(postingHtml(description)),official:true}];
    }
    if (!url || !heading) return [];
    const combined = new URL(url).hostname==='weworkremotely.com' ? /^(.*?):\s*(.+)$/.exec(heading) : null;
    return [{url,title:combined?.[2]??heading,company:text(node,'company')||combined?.[1]||'Unknown employer',attribution:source.name,jd:plain(description),official:false,
      postingLabel:text(node,'pubDate') || text(node,'published')}];
  });
}

// Some employers turn off Ashby's public posting API (it answers 404) while their hosted board stays public.
// The hosted page embeds the listing (no dates or descriptions); descriptions come from each posting's JSON-LD.
function embeddedJson(html, marker) {
  const start = html.indexOf('{', html.indexOf(marker));
  if (html.indexOf(marker) < 0 || start < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let index = start; index < html.length; index++) {
    const char = html[index];
    if (quoted) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') quoted = false; continue; }
    if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) { try { return JSON.parse(html.slice(start, index + 1)); } catch { return null; } }
  }
  return null;
}
async function ashbyHosted(source, fetcher, signal) {
  const base = 'https://jobs.ashbyhq.com/' + source.tenant;
  const data = embeddedJson(await limited(await fetcher(base,{signal}),5_000_000),'window.__appData');
  const postings = data?.jobBoard?.jobPostings;
  if (!Array.isArray(postings)) throw new SourceError('The Ashby board could not be read.');
  return { hosted:true, items:postings.filter(job => /^[a-f\d-]{36}$/i.test(job.id ?? '') && job.title).map(job => ({
    externalId:job.id, title:job.title, url:base + '/' + job.id, location:[job.locationName,...(job.secondaryLocations ?? []).map(place => place?.locationName)].filter(Boolean).join(' · '),
    workMode:titleCase(job.workplaceType ?? ''), employmentType:employment[job.employmentType] ?? job.employmentType
  })) };
}

export const conditionalReadUntil = source => Date.parse(source.lastFullAt ?? '') + 6 * 3_600_000;

// since: the start of the posting window, for boards read back only that far (readBack).
export async function collect(source, { fetcher = fetchPublic, signal, full = false, quick = false, since = null, jibeTiming } = {}) {
  let goldmanRole;
  if(source.origin==='https://higher.gs.com') {
    goldmanRole=officialPosting(source.endpoint);
    if(!goldmanRole) throw new SourceError('Enter an individual Goldman Sachs role URL.');
    await respectCareerRobots(source,fetcher,signal);
  }
  const employerFeed = officialEmployerFeed(source);
  if (source.provider === 'atlassian' || employerFeed) await respectCareerRobots(source,fetcher,signal);
  // A 304 cannot extend the lifetime of a validator past the last complete response body.
  const conditional = !full && Date.now() < conditionalReadUntil(source);
  const options = {signal, ...(conditional ? {etag:source.etag,modified:source.modified} : {})};
  // A whole board in one response (SpaceX's Greenhouse board is about 3 MB) can take longer than one page.
  const listingOptions = employerFeed || ['greenhouse','ashby','lever','atlassian'].includes(source.provider) ?
    {...options,timeout:BOARD_LISTING_MS} : options;
  const paged = {workday:()=>workday(source,fetcher,options,{quick:quick && !full,since}),smartrecruiters:()=>smartrecruiters(source,fetcher,{signal},{quick:quick && !full,since}),
    oracle:()=>oracle(source,fetcher,{signal},{quick:quick && !full,since}),
    jibe:()=>jibe(source,fetcher,signal,{quick:quick && !full,since,jibeTiming}),
    hn:()=>hackerNews(source,fetcher,{signal}),workable:()=>workable(source,fetcher,{signal})}[source.provider];
  if (paged) return listing(source,await paged(),null);
  let response;
  try { response = await fetcher(source.endpoint, listingOptions); }
  catch (error) {
    if (source.provider !== 'ashby' || error.status !== 404) throw error;
    response = null;
  }
  if (response?.status === 304) {
    if (!options.etag && !options.modified) throw new SourceError('Source returned HTTP 304 to an unconditional read.',304);
    return { unchanged:true };
  }
  let items;
  if (!response) items = (await ashbyHosted(source,fetcher,signal)).items;
  else if (source.provider === 'atlassian') {
    const data = await json(response);
    if (!Array.isArray(data)) throw new SourceError('Atlassian returned an unrecognized listing.');
    const valid = data.filter(job => Number.isSafeInteger(job?.id) && job.id >= 0 &&
      typeof job.title === 'string' && trim(job.title) && atlassianPostingId(publicUrl(job.portalJobPost?.portalUrl)));
    if (data.length && !valid.length) throw new SourceError('Atlassian returned only unrecognized postings.');
    return listing(source,{items:valid.map(atlassianRow),partial:valid.length < data.length,total:data.length},response);
  } else if (source.provider === 'greenhouse') {
    const data = await json(response);
    if (!Array.isArray(data.jobs) || (data.meta?.total != null && data.meta.total !== data.jobs.length)) throw new SourceError('Greenhouse listing was incomplete.');
    const scoped = source.site === 'spacexsi';
    const jobs = data.jobs.filter(job => job.internal_job_id !== null && (!scoped || job.metadata?.some(field =>
      field.name === 'Program' && Array.isArray(field.value) && field.value.includes('SpaceXSI'))));
    if (scoped && !jobs.length) throw new SourceError('The official SpaceXSI program could not be verified in this snapshot.');
    items = jobs.map(job => ({
      externalId:String(job.id), requisition:job.requisition_id, title:job.title, company:scoped?'xAI':data.name, location:job.location?.name,
      // Some employers link postings over plain HTTP; the Greenhouse posting page is the HTTPS fallback.
      url:/^https:/i.test(job.absolute_url ?? '') ? job.absolute_url : 'https://job-boards.greenhouse.io/' + source.tenant + '/jobs/' + job.id,
      updatedAt:job.updated_at, postedAt:job.first_published, dateKind:'Greenhouse.first_published', jd:job.content ? plain(job.content) : undefined
    }));
  } else if (source.provider === 'ashby') {
    const data = await json(response);
    if (!Array.isArray(data.jobs)) throw new SourceError('Invalid Ashby listing.');
    items = data.jobs.filter(job => job.isListed !== false).map(job => {
      const comp = job.compensation?.summaryComponents?.find(item => item.compensationType === 'Salary');
      const addresses=[job.address,...(job.secondaryLocations??[]).map(location=>location.address)]
        .map(address=>address?.postalAddress).filter(Boolean);
      const locations=addresses.map(address=>[
        address.addressLocality,address.addressRegion,countriesName(address.addressCountry)
      ].filter(Boolean).join(', '));
      return {
        externalId:postingIdentity(job.jobUrl)?.externalId, title:job.title, location:job.location,
        locationDetails:[job.location,...locations].filter(Boolean).join(' · '),
        countries:addresses.map(address=>countriesName(address.addressCountry)).filter(Boolean),
        locationCertain:!!addresses[0]?.addressLocality&&!job.isRemote,
        workMode:titleCase(job.workplaceType ?? (job.isRemote ? 'Remote' : '')), employmentType:employment[job.employmentType] ?? job.employmentType,
        url:job.applyUrl || job.jobUrl, updatedAt:job.publishedAt, postedAt:job.publishedAt, dateKind:'Ashby.publishedAt', jd:job.descriptionPlain?.slice(0,48_000) ?? plain(job.descriptionHtml),
        salary:comp ? {min:comp.minValue,max:comp.maxValue,currency:comp.currency,period:period(comp.interval)} : undefined };
    });
  } else if (source.provider === 'lever') {
    const data = await json(response);
    if (!Array.isArray(data) || data.length >= 10000) throw new SourceError('Invalid or excessive Lever listing.');
    items = data.map(job => ({ externalId:job.id,title:job.text,
      postedAt:Number.isFinite(job.createdAt)?new Date(job.createdAt).toISOString():undefined,dateKind:'Lever.createdAt',
      countries:typeof job.country==='string'&&/^[A-Z]{2}$/.test(job.country)?[countriesName(job.country)]:undefined,location:job.categories?.allLocations?.join(' · ') || job.categories?.location,
      employmentType:job.categories?.commitment,workMode:titleCase(job.workplaceType),url:job.applyUrl || job.hostedUrl,
      jd:[job.descriptionPlain,job.additionalPlain,...(job.lists ?? []).map(section => plain(section.text + ' ' + section.content))].filter(Boolean).join('\n').slice(0,48_000),
      salary:job.salaryRange ? {min:job.salaryRange.min,max:job.salaryRange.max,currency:job.salaryRange.currency,period:period(job.salaryRange.interval)} : undefined }));
  } else {
    const data = await limited(response,employerFeed?.maxBytes);
    if(isJobrightList(source)) {
      items=jobrightRows(data);
      if(!items.length) throw new SourceError('No supported rows in the Jobright list.');
    } else {
      items = source.provider === 'github' ? (/\.json$/i.test(source.site) ? listingRows(data,source) : githubRows(data,source)) : source.provider === 'rss' ? feedRows(data,source,employerFeed) : jsonPostings(data,source.url);
      if(goldmanRole) items=items.filter(item=>officialPosting(item.url)?.key===goldmanRole.key&&officialEmployerMatches(goldmanRole,item.company))
        .map(item=>({...item,url:source.endpoint}));
      if(source.provider==='careers'&&!items.length) items=amazonCareerPosting(data,source.url);
      if(source.provider==='careers'&&!items.length) items=googleCareerPosting(data,source.url);
      if(source.provider==='careers'&&!items.length&&officialPosting(source.url)?.company==='ByteDance') {
        items=byteDancePosting(data,source.url);
        if(!items.length) throw Object.assign(new SourceError('The official ByteDance page did not confirm this position.'),{unconfirmedPosting:true});
      }
    }
    if (source.provider === 'careers' && !items.length) {
      if(officialPosting(source.url))
        throw Object.assign(new SourceError('The official page did not confirm an open posting.'),{unconfirmedPosting:true});
      const doc = parseDocument(data);
      const feed = tags(doc,'link').find(node => /^(application\/(rss|atom)\+xml)$/.test(node.attribs.type ?? ''));
      const linked = tags(doc,'a').concat(tags(doc,'iframe')).map(node => absolute(node.attribs.href ?? node.attribs.src,source.url))
        .filter(url => /(?:greenhouse\.io|ashbyhq\.com|lever\.co|myworkdayjobs\.com)$/.test(new URL(url || source.url).hostname))
        .map(url => { try { return detectSource(url); } catch { return null; } }).filter(Boolean);
      const boards = [...new Map(linked.map(board => [board.id,board])).values()];
      const alternatives = [...boards.map(board => board.url), absolute(feed?.attribs?.href,source.url)].filter(Boolean);
      if (alternatives.length) throw new SourceError('Detected board or feed. Test its URL separately: ' + alternatives.slice(0,4).join(' · '));
      throw new SourceError('No public JobPosting data found. Paste a supported board or RSS URL.');
    }
  }
  return listing(source,{items},response);
}
// Every read becomes a board snapshot first (plain facts, spec 3.3); the local job rows (identity keys, level,
// official flag, date evidence) are then derived from the snapshot alone, as they would be from a shared feed.
function listing(source,{items,partial=false,total,since,unsorted},response) {
  const {snapshot,descriptions,invalid} = toSnapshot(source,items,{complete:!partial,total,since});
  if (invalid && !snapshot.postings.length) throw new SourceError('Listing contained an invalid job identity.');
  return {...rowsOf(source,snapshot,descriptions),snapshot,...(partial?{partial:true}:{}),...(since&&!partial?{since}:{}),...(unsorted?{unsorted:true}:{}),
    etag:response?.headers.get('etag') ?? null,modified:response?.headers.get('last-modified') ?? null};
}
export function rowsOf(source,snapshot,descriptions=new Map()) {
  const byKey = new Map();
  for (const posting of snapshot.postings) {
    const {id,levelHint,...facts} = posting;
    const row = record(source,{...facts,externalId:id,seniority:levelOf(facts.title)||levelHint,jd:descriptions.get(id)});
    if (byKey.has(row.key) && !['github','rss','hn'].includes(source.provider)) throw new SourceError('Listing included duplicate provider IDs.');
    byKey.set(row.key,row);
  }
  return {items:[...byKey.values()]};
}


export async function verifyOfficialPosting(item,source,fetcher,signal) {
  if (!item.postedAt || source.provider!=='careers' || item.url===source.endpoint) return item;
  if (new URL(item.url).origin!==source.origin) return {...item,postedAt:null};
  try {
    const response=await fetcher(item.url,{signal});
    const candidates=jsonPostings(await limited(response,3_000_000),item.url);
    const listing=candidates.find(row=>canonicalUrl(row.url)===item.url&&row.official&&exactDate(row.postedAt));
    return listing?{...item,...listing,postedAt:new Date(listing.postedAt).toISOString(),dateEvidence:{date:listing.postedAt,kind:listing.dateKind,url:item.url}}:
      {...item,postedAt:null};
  } catch(error) {
    if (signal?.aborted) throw error;
    return {...item,postedAt:null,detailError:error.message};
  }
}
export async function jobDetails(item, source, fetcher, signal, {jibeTiming} = {}) {
  if (source.provider === 'atlassian') {
    const {items} = await collect(source,{fetcher,signal,full:true});
    const detail = items.find(row => row.externalId === item.externalId);
    if (!detail) throw new SourceError('Atlassian no longer lists this posting.',404);
    return {...item,...detail};
  }
  if (item.jd || officialEmployerFeed(source)) return item;
  if (source.provider === 'greenhouse' && /^\d+$/.test(item.externalId)) {
    const response = await fetcher(source.endpoint + '/' + item.externalId,{signal});
    const row = await json(response);
    if (String(row.id) !== item.externalId) throw new SourceError('Job detail identity did not match.');
    if (row.content) {
      const first = plain(row.content);
      return { ...item,jd:/<\/?[a-z][^>]*>/i.test(first) ? plain(first) : first,requisition:row.requisition_id ?? item.requisition };
    }
  }
  if (source.provider === 'smartrecruiters' && /^\d+$/.test(item.externalId)) {
    const row = await json(await fetcher(source.endpoint + '/' + item.externalId,{signal}));
    if (String(row.id) !== item.externalId) throw new SourceError('Job detail identity did not match.');
    const sections = Object.values(row.jobAd?.sections ?? {}).map(section => section?.text).filter(Boolean).join('\n');
    return sections ? { ...item,jd:plain(sections) } : item;
  }
  if (source.provider === 'workable' && /^[A-Z\d]{6,16}$/.test(item.externalId)) {
    const row = await json(await fetcher('https://apply.workable.com/api/v2/accounts/' + source.tenant + '/jobs/' + item.externalId,{signal}));
    if (String(row.shortcode).toUpperCase() !== item.externalId) throw new SourceError('Job detail identity did not match.');
    const text = [row.description,row.requirements,row.benefits].filter(value=>typeof value==='string'&&value).join('\n');
    return text ? { ...item,jd:plain(text) } : item;
  }
  if (source.provider === 'ashby' && new URL(item.url).hostname === 'jobs.ashbyhq.com') {
    const posting = jsonPostings(await limited(await fetcher(item.url,{signal}),3_000_000),item.url)[0];
    if (!posting?.jd) return item;
    // datePosted is a calendar date: it bounds the age but is not an exact publication time.
    return { ...item,jd:posting.jd,countries:item.countries ?? posting.countries,salary:item.salary ?? posting.salary,
      ageFloor:/^\d{4}-\d{2}-\d{2}$/.test(posting.postedAt ?? '') ? posting.postedAt + 'T00:00:00Z' : item.ageFloor };
  }
  if (source.provider === 'oracle' && ORACLE_ID.test(item.externalId)) {
    const info = await oracleDetail(source,item.externalId,fetcher,signal);
    if (!info) throw new SourceError('Missing Oracle Recruiting detail.');
    const facts = oracleFacts(info);
    return {...item,...facts,employmentType:item.employmentType || facts.employmentType};
  }
  if (source.provider === 'jibe' && jibeSlug.test(item.externalId ?? '')) {
    const info = await jibePostingOf({source,externalId:item.externalId},fetcher,signal,{jibeTiming});
    return {...item,...info};
  }
  if (source.provider === 'workday') {
    const path = new URL(item.url).pathname;
    const index = path.indexOf('/job/');
    if (index < 0) throw new SourceError('Unrecognized Workday posting URL.');
    const response = await fetcher(source.origin + '/wday/cxs/' + source.tenant + '/' + source.site + path.slice(index),{signal});
    const info = (await json(response)).jobPostingInfo;
    if (!info) throw new SourceError('Missing Workday detail.');
    // startDate is the day the posting went live; the listing only says "Posted 3 Days Ago".
    const posted = /^\d{4}-\d{2}-\d{2}$/.test(info.startDate ?? '') && Date.parse(info.startDate) <= Date.now() ? info.startDate + 'T00:00:00Z' : null;
    const locations = [info.jobRequisitionLocation, ...[info.additionalLocations??[]].flat()];
    const readCountry = country=>countryName(country?.alpha2Code)??countryName(country);
    const countries = [...new Set(locations.map(place=>readCountry(place?.country)).filter(Boolean))];
    const generalCountry = readCountry(info.country);
    if(!countries.length&&generalCountry) countries.push(generalCountry);
    const locationDetails = [info.location,...locations.map(place=>typeof place==='string'?place:place?.descriptor)]
      .map(trim).filter(Boolean).join(' · ');
    return { ...item,title:item.title || info.title,location:item.location || info.location,jd:plain(info.jobDescription),
      requisition:info.jobReqId ?? item.externalId,...(posted ? {postedAt:posted,dateKind:'Workday.startDate'} : {}),
      ...(countries.length ? {countries} : {}),...(locationDetails ? {locationDetails} : {}),employmentType:workdayEmploymentType(item.employmentType) || workdayEmploymentType(info.timeType) };
  }
  return item;
}

// A single Workday posting (for example one found by Claude search), read through its detail endpoint.
export async function workdayPosting(identity, lead, fetcher, signal) {
  const source = {...identity.source, permitted:true};
  await respectWorkdayRobots(source, fetcher, signal);
  const item = await jobDetails(record(source,{externalId:identity.externalId,url:lead.url,title:lead.title,company:lead.company}), source, fetcher, signal);
  return record(source,item);
}

// A SmartRecruiters board can list thousands of postings: a search lead is read through its one posting.
export async function smartPostingOf(identity, fetcher, signal) {
  const {source, externalId} = identity;
  const job = await json(await fetcher(source.endpoint + '/' + externalId,{signal}));
  if (String(job.id) !== externalId) throw new SourceError('Job detail identity did not match.');
  return record(source,smartPosting(source,job));
}
// Whether a posting is still on its own board, from its posting endpoint: true, false when the board answers that it is
// gone (404/410; 422 for a Workday site that no longer exists), or an error. Ashby and Atlassian use a cached board listing.
export async function postingOpen(identity, url, fetcher, {signal, boards = new Map(), jibeTiming} = {}) {
  const {source, externalId} = identity;
  if (source.provider === 'atlassian') {
    if (!boards.has(source.id)) {
      const {items} = await collect(source,{fetcher,signal,full:true});
      boards.set(source.id,new Set(items.map(item => item.externalId)));
    }
    return boards.get(source.id).has(externalId);
  }
  const path = new URL(url).pathname;
  try {
    if (source.provider === 'ashby') {
      if (!boards.has(source.id)) {
        const data = await json(await fetcher(source.endpoint.split('?')[0],{signal}));
        if (!Array.isArray(data.jobs)) throw new SourceError('Invalid Ashby listing.');
        boards.set(source.id,new Set(data.jobs.filter(job => job.isListed !== false).flatMap(job => [job.id,postingIdentity(job.jobUrl)?.externalId]).filter(Boolean)));
      }
      return boards.get(source.id).has(externalId);
    }
    if (source.provider === 'oracle') return !!await oracleDetail(source,externalId,fetcher,signal);
    if (source.provider === 'jibe') return !!await jibeDetail(source,externalId,fetcher,signal,jibeTiming);
    const endpoint = {
      greenhouse:()=>source.endpoint + '/' + externalId,
      lever:()=>source.endpoint.split('?')[0] + '/' + externalId,
      smartrecruiters:()=>source.endpoint + '/' + externalId,
      workable:()=>'https://apply.workable.com/api/v2/accounts/' + source.tenant + '/jobs/' + externalId,
      workday:()=>path.includes('/job/') ? source.origin + '/wday/cxs/' + source.tenant + '/' + source.site + path.slice(path.indexOf('/job/')) : null
    }[source.provider]?.();
    if (!endpoint) throw new SourceError('This posting has no posting endpoint.');
    const data = await json(await fetcher(endpoint,{signal}));
    if (source.provider === 'workday') return !!data.jobPostingInfo && data.jobPostingInfo.posted !== false;
    return true;
  } catch (error) {
    if (source.provider === 'jibe' && error.robotsCheck) throw error;
    if ([404,410].includes(error.status) || source.provider === 'workday' && error.status === 422) return false;
    throw error;
  }
}

// Find a company's public ATS board from its name (Settings → Sources → Add companies).
export function boardCandidates(name) {
  const words=String(name??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').replace(/[^\w\s-]/g,' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const slugs=[...new Set([words.join('').toLowerCase(),words.join('-').toLowerCase(),words.join('')])].filter(slug=>pathToken.test(slug));
  const hosts=['https://jobs.ashbyhq.com/','https://job-boards.greenhouse.io/','https://jobs.lever.co/','https://jobs.smartrecruiters.com/','https://apply.workable.com/'];
  return hosts.flatMap(host=>slugs.filter(slug=>host.includes('smartrecruiters')||slug===slug.toLowerCase()).map(slug=>host+slug));
}
export const BOARD_API_ORIGINS=['https://api.ashbyhq.com/*','https://boards-api.greenhouse.io/*','https://api.lever.co/*','https://api.smartrecruiters.com/*','https://apply.workable.com/*'];
// The public root of a board (its careers page), from which detectSource gives back the same board.
export function boardRoot(source) {
  if (source.provider === 'greenhouse' && source.site === 'spacexsi') return source.url;
  const {provider,tenant,site,origin} = source;
  const roots = {greenhouse:'https://job-boards.greenhouse.io/'+tenant, ashby:'https://jobs.ashbyhq.com/'+tenant,
    lever:'https://jobs.'+(site==='eu'?'eu.':'')+'lever.co/'+tenant, smartrecruiters:'https://jobs.smartrecruiters.com/'+tenant,
    workable:'https://apply.workable.com/'+tenant, workday:origin+'/'+site, oracle:origin+'/hcmUI/CandidateExperience/en/sites/'+site,
    jibe:origin+(JIBE_JOB_PATHS.get(tenant)??'/jobs'), atlassian:ATLASSIAN_BOARD};
  return roots[provider] ?? source.url;
}
