import { officialPosting } from './official-postings.js';
import { db, guarded } from './db.js';
import { widerLevel } from './preferences.js';
import { amazonPosting, canonicalUrl, cleanWorkdayCompany, comeetPosting, countryName, httpUrl, JOB_DESCRIPTION_LIMIT, levelOf, normalized, nowISO, STAGES, trim, uid, usPlace, validDate, WORKDAY_ENTITY_CODE, workdayChromeCompany, workdayChromeFree } from './domain.js';

const ATS_HOST=/(?:^|\.)(?:greenhouse\.io|ashbyhq\.com|lever\.co|myworkdayjobs\.com|myworkdaysite\.com|smartrecruiters\.com|workable\.com|icims\.com|jobvite\.com|recruitee\.com|bamboohr\.com)$/;
const SITES=[['linkedin.com','LinkedIn'],['indeed.com','Indeed'],['joinhandshake.com','Handshake'],['simplify.jobs','Simplify'],['glassdoor.com','Glassdoor'],
  ['google.com','Google'],['wellfound.com','Wellfound'],['angel.co','Wellfound'],['github.com','GitHub'],['ycombinator.com','Y Combinator'],['workatastartup.com','Y Combinator'],
  ['builtin.com','Built In'],['welcometothejungle.com','Welcome to the Jungle'],['otta.com','Welcome to the Jungle'],['levels.fyi','Levels.fyi'],['jobright.ai','Jobright'],
  ['dice.com','Dice'],['ziprecruiter.com','ZipRecruiter'],['monster.com','Monster'],['mail.google.com','Email'],['outlook.live.com','Email'],['hiring.cafe','HiringCafe']];
export const SOURCE_CHOICES=['LinkedIn','Indeed','Handshake','Simplify','Referral','Company site','Email','Other'];
export const isAtsHost=host=>ATS_HOST.test(String(host??''));
// Where the user found the job: a known site name, another external host, or nothing.
export function sourceFromReferrer(referrer,page) {
  const from=httpUrl(referrer), at=httpUrl(page);
  if(!from) return '';
  const host=from.hostname.replace(/^www\./,'');
  const site=SITES.find(([domain])=>host===domain||host.endsWith('.'+domain));
  if(site) return site[1];
  if(isAtsHost(host)||at&&(host===at.hostname.replace(/^www\./,'')||host.split('.').slice(-2).join('.')===at.hostname.split('.').slice(-2).join('.'))) return '';
  return host;
}
// Source is the channel the job was found through, not the platform it is applied on, and everything here is found in
// MeshJob, so it is not named: a job from the employer's own board is "Company site", one from a list or feed is the
// list's publisher ("Simplify", "SpeedyApply", "Hacker News").
const FEED_PROVIDERS=new Set(['github','hn','rss']);
const PUBLISHERS={simplifyjobs:'Simplify',speedyapply:'SpeedyApply'};
function channelName(source) {
  if(source.provider==='hn') return 'Hacker News';
  const owner=/github(?:usercontent)?\.com\/([^/]+)/i.exec([source.url,source.endpoint].join(' '))?.[1];
  return PUBLISHERS[owner?.toLowerCase()] ?? owner ?? source.name;
}
const discoveredSource=source=>FEED_PROVIDERS.has(source?.provider)?channelName(source):'Company site';
// Earlier releases (1.x) wrote "MeshJob · <board or list>". Use the list's publisher or "Company site" for a board.
export async function channelSources() {
  const feeds=new Map((await db.sources.toArray()).filter(source=>FEED_PROVIDERS.has(source.provider)).map(source=>[source.name,channelName(source)]));
  const stale=(await db.applications.toArray()).filter(app=>/^MeshJob(?: · |$)/.test(app.source??'')||feeds.has(app.source));
  for(const app of stale) {
    const name=app.source.replace(/^MeshJob(?: · )?/,'');
    await db.applications.update(app.id,{source:feeds.get(name)??'Company site'});
  }
  return stale.length;
}
// Restore the full level range when a title names several levels ("Senior/Staff").
export async function levelRanges() {
  const wider=(await db.jobs.toArray()).map(job=>[job,widerLevel(job.seniority,levelOf(job.title??''))]).filter(([job,level])=>level.includes('–')&&level!==job.seniority);
  for(const [job,seniority] of wider) await db.jobs.update(job.id,{seniority});
  return wider.length;
}
// Some earlier releases (1.x) saved a Workday logo label ("Logo search for jobs") as the employer. Take the name from the linked job, or
// from another job on the same Workday tenant, else drop the chrome words. Names the user typed are left alone.
export async function repairWorkdayChromeCompanies() {
  const repair='repair:workday-chrome-company';
  if(await db.settings.get(repair)) return 0;
  return guarded(null,[db.applications,db.jobs],async()=>{
    if(await db.settings.get(repair)) return 0;
    const workdayHost=url=>{const host=httpUrl(url)?.hostname??'';return /(?:^|\.)(?:myworkdayjobs|myworkdaysite)\.com$/.test(host)?host:'';};
    const stale=await db.applications.filter(app=>!!workdayHost(app.url)&&workdayChromeCompany(app.company)).toArray();
    let repaired=0;
    for(const app of stale) {
      const linked=app.jobId&&await db.jobs.get(app.jobId);
      const host=workdayHost(app.url);
      const sibling=!linked?.company&&await db.jobs.filter(job=>workdayHost(job.url)===host&&!!trim(job.company)&&!workdayChromeCompany(job.company)).first();
      const company=trim(linked?.company&&!workdayChromeCompany(linked.company)?linked.company:sibling?.company)||workdayChromeFree(app.company);
      if(!company||company===app.company) continue;
      await db.applications.update(app.id,{company});
      if(linked&&workdayChromeCompany(linked.company)) await db.jobs.update(linked.id,{company});
      repaired++;
    }
    await db.settings.put({id:repair});
    return repaired;
  });
}
// Replace a captured board token only when the linked job supplies the employer.
function boardSlug(url) {
  const address=httpUrl(url);
  if(!address) return '';
  const parts=address.pathname.split('/').filter(Boolean);
  if(greenhouseBoardHost(address.hostname)&&parts[0]==='embed') return parts[0];
  const source=postingIdentity(url)?.source;
  return source&&['greenhouse','lever','ashby','workable'].includes(source.provider)&&parts.includes(source.tenant)?source.tenant:'';
}
export async function repairBoardSlugCompanies() {
  // v2: 1.5.8 profiles already set the first key under older rules; rerun once with the conservative rule.
  const repair='repair:board-slug-company-v2';
  if(await db.settings.get(repair)) return 0;
  return guarded(null,[db.applications,db.jobs],async()=>{
    if(await db.settings.get(repair)) return 0;
    let repaired=0;
    for(const app of await db.applications.toArray()) {
      const slug=boardSlug(app.url);
      if(!slug||app.company!==slug||!app.jobId) continue;
      const linked=await db.jobs.get(app.jobId);
      const company=trim(linked?.company);
      if(!company||company==='embed'||company===slug||company===boardSlug(linked.url)) continue;
      await db.applications.update(app.id,{company});
      repaired++;
    }
    await db.settings.put({id:repair});
    return repaired;
  });
}
// Repair captured entity names once so receipts can match the employer by name (spec 7).
export async function repairWorkdayCompanies() {
  const repair='repair:workday-company';
  if(await db.settings.get(repair)) return 0;
  return guarded(null,[db.applications,db.jobs],async()=>{
    if(await db.settings.get(repair)) return 0;
    const stale=await db.applications.filter(app=>WORKDAY_ENTITY_CODE.test(trim(app.company))&&
      /(?:^|\.)(?:myworkdayjobs|myworkdaysite|myworkday)\.com$/.test(httpUrl(app.url)?.hostname??'')).toArray();
    let repaired=0;
    for(const app of stale) {
      const company=cleanWorkdayCompany(app.company);
      if(company===app.company) continue;
      await db.applications.update(app.id,{company});
      const job=app.jobId&&await db.jobs.get(app.jobId);
      if(job?.company===app.company) await db.jobs.update(job.id,{company});
      repaired++;
    }
    await db.settings.put({id:repair});
    return repaired;
  });
}
const cleanSource=value=>{const text=trim(value);return !text||isAtsHost(text)||/\.(?:greenhouse\.io|ashbyhq\.com|lever\.co)$/.test(text)?'':text.slice(0,120);};
import { applicationJobKey, greenhouseBoardHost, postingIdentity } from './source-identity.js';

const submissionProof = new Set(['ats-receipt','user-confirmed','csv-confirmed']);
export const isEmailConfirmation = event => event.kind==='email-confirmation' ||
  event.kind==='email' && !!event.applicationId && event.category==='confirmation';
const terminal = new Set(['Rejected','Withdrawn','Accepted']);
const progressing = ['Applied','OA','Interview','Offer'];
const initial = new Set(['Preparing']);

const amazonRequisitionKey = app => ['amazon','amazon jobs'].includes(normalized(app.company)) && /^\d{5,12}$/.test(app.requisition)
  ? 'amazon-jobs:'+app.requisition : '';
export const amazonApplicationKey = app => amazonPosting(app.url)?.key || amazonRequisitionKey(app);

export const platformPosting = url => amazonPosting(url) ?? comeetPosting(url) ?? officialPosting(url);
function applicationPlatform(app) {
  const amazon=app.url?amazonPosting(app.url):null;
  const comeet=app.url&&!amazon?comeetPosting(app.url):null;
  const official=app.url&&!amazon&&!comeet?officialPosting(app.url):null;
  // A manually recorded Amazon requisition precedes an identity inferred only after canonicalizing the URL.
  return {posting:amazon??comeet??official,key:comeet?.key??(amazon?.key||amazonRequisitionKey(app)||official?.key)};
}

export async function findPlatformApplication(url) {
  const key=platformPosting(url)?.key;
  return key ? db.applications.filter(app=>applicationPlatform(app).key===key).first() : null;
}

function trackingPosting(url) {
  const {hostname,pathname,searchParams,protocol}=url;
  if(protocol==='https:' && greenhouseBoardHost(hostname) &&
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

function addTrackingIndex(index,key,value) {
  if(!key) return;
  if(!index.has(key)) index.set(key,[]);
  index.get(key).push(value);
}
// SmartRecruiters listing IDs and publication UUIDs are separate identifiers.
const family=key=>/^smartrecruiters:[^:]+:publication:/.test(key) ? 'smartrecruiters-publication' : key.split(':',1)[0];
// One Workday requisition can be posted on several sites of a tenant, each with a numbered copy of its ID
// (HPE: jobsathpe …_1218496, acjobsite …_1218496-2, wfmathpe …_1218496-3). Applying to one applies to all.
function workdayRequisition(posting) {
  const [provider,tenant,,id]=posting.split(':');
  if(provider!=='workday'||!tenant||!id) return '';
  const base=/^(.*\d{3,})-\d{1,2}$/.exec(id)?.[1];
  return 'workday-req:'+tenant+':'+(base&&!/(?:^|\D)(?:19|20)\d{2}$/.test(base)?base:id).toLowerCase();
}
function workdayTitleHash(title) {
  // FNV-1a keeps the synchronous Tracker index keyed by the normalized title.
  let hash=0x811c9dc5;
  for(let i=0;i<title.length;i++) hash=Math.imul(hash^title.charCodeAt(i),0x01000193);
  return (hash>>>0).toString(16);
}
function trackingDescription(row) {
  const keys=[], title=normalized(row.title);
  const postings=new Set(), requisitions=new Set(), legacyRequisitions=new Set();
  for(const key of row.keys??[]) {
    if(key.startsWith('workday:')) postings.add(key);
    else if(/^workday-req:[^:]+:[^:]+$/.test(key)) legacyRequisitions.add(key);
    else if(!key.startsWith('workday-req:')) keys.push('posting:'+key);
  }
  for(const value of new Set([row.url,row.applyUrl,...(row.urls??[])])) {
    if(!value) continue;
    const url=canonicalUrl(value);
    if(!url) continue;
    const parsed=new URL(url);
    const posting=trackingPosting(parsed);
    if(posting) postings.add(posting);
    const {pathname,search}=parsed;
    if(posting||search||!/^\/(?:careers?|jobs?|apply)?$/i.test(pathname)) keys.push('url:'+url);
  }
  const {posting:platform,key:platformKey}=applicationPlatform(row);
  if(platformKey) postings.add(platformKey);
  const byFamily=new Map();
  for(const posting of postings) {
    const requisition=workdayRequisition(posting);
    addTrackingIndex(byFamily,family(posting),posting);
    keys.push('posting:'+posting);
    if(requisition) requisitions.add(requisition);
    // A boardless Greenhouse embed carries the posting ID, but omits the board.
    if(posting.startsWith('greenhouse:')) keys.push('posting:greenhouse-post:'+posting.split(':').at(-1));
  }
  const legacyKeys=[];
  if(title&&(requisitions.size||legacyRequisitions.size)) {
    const titleHash=workdayTitleHash(title);
    // Recompute from full IDs when available. Older aliases may have lost a year-based suffix.
    for(const base of requisitions.size?requisitions:legacyRequisitions) {
      const key=base+':'+titleHash;
      addTrackingIndex(byFamily,'workday',key);
      keys.push('posting:'+key);
    }
    // A saved alias can still link a job to an application that has no full ID.
    for(const base of legacyRequisitions) {
      const key=base+':'+titleHash;
      legacyKeys.push(key);
      keys.push('posting:'+key);
    }
  }
  const company=normalized(row.company);
  const req=normalized(row.requisition||platform?.id||(row.applyUrl&&platformPosting(row.applyUrl)?.id)||(row.url?postingIdentity(row.url)?.externalId:undefined));
  return {row,title,titleKey:company&&title?company+'|'+title:'',keys:new Set(keys),byFamily,legacyKeys,
    legacyWorkdayOnly:!requisitions.size&&legacyKeys.length>0,req,reqKey:company&&req?company+'|'+req:''};
}

// Only callers holding immutable table snapshots should share descriptions across reads.
export function trackedJobs(jobs, apps, descriptions) {
  const tracked=new Map(), byIdentity=new Map(), byRequisition=new Map(), byTitle=new Map();
  if(!apps.length) return tracked;
  const compatible=(job,app)=>[...job.byFamily].every(([type,keys])=>{
    const other=app.byFamily.get(type);
    return !other || keys.some(key=>other.includes(key)&&(!key.startsWith('workday-req:')||job.title===app.title))||
      type==='workday'&&app.legacyWorkdayOnly&&job.title===app.title&&job.legacyKeys.some(key=>other.includes(key));
  });
  for(const app of apps) {
    if(app.jobId) tracked.set(app.jobId,app);
    const entry=trackingDescription(app);
    for(const key of entry.keys) addTrackingIndex(byIdentity,key,entry);
    addTrackingIndex(byRequisition,entry.reqKey,entry);
    addTrackingIndex(byTitle,entry.titleKey,entry);
  }
  const linked=new Set(), titleMatches=new Map(), jobsPerApp=new Map();
  for(const job of jobs) {
    const direct=tracked.get(job.id);
    if(direct) {
      linked.add(direct);
      continue;
    }
    let entry=descriptions?.get(job);
    if(!entry) {
      entry=trackingDescription(job);
      descriptions?.set(job,entry);
    }
    const matching=app=>compatible(entry,app);
    let app;
    for(const key of entry.keys) {
      app=byIdentity.get(key)?.findLast(other=>matching(other)&&(!key.startsWith('posting:workday-req:')||entry.title===other.title));
      if(app) break;
    }
    app ??= byRequisition.get(entry.reqKey)?.findLast(matching);
    if(app) {
      tracked.set(job.id,app.row);
      linked.add(app.row);
      continue;
    }
    const sameTitle=byTitle.get(entry.titleKey)?.filter(other=>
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

export async function platformJobIndex() {
  const index=new Map();
  // The table cursor visits jobs in primary-key order, just like the fallback scan.
  await db.jobs.each(job=>{
    const key=platformPosting(job.url)?.key;
    if(key&&!index.has(key)) index.set(key,job.id);
  });
  return index;
}

export async function findJob(keys = [], urls = [], {platformIndex} = {}) {
  const direct = keys.length ? await db.jobs.where('keys').anyOf(keys).distinct().toArray() : [];
  if (direct.length === 1) return direct[0];
  if (direct.length > 1) throw new Error('Conflicting posting identities. Review the records before linking.');
  if (!urls.length) return null;
  const exact = await db.jobs.where('urls').anyOf(urls).distinct().toArray();
  const identities = new Set(keys.map(key => key.slice(0,key.lastIndexOf(':'))));
  const compatible = exact.filter(job => !job.keys.some(key => identities.has(key.slice(0,key.lastIndexOf(':')))));
  if (compatible.length > 1) throw new Error('Multiple records use this URL. Select an existing application explicitly.');
  if(compatible.length) return compatible[0];
  const platformKey=keys.find(key=>key.startsWith('amazon-jobs:')||key.startsWith('comeet:')||key.startsWith('official-career:'));
  if(!platformKey) return null;
  if(platformIndex) {
    const id=(await platformIndex()).get(platformKey);
    return id===undefined ? null : (await db.jobs.get(id)) ?? null;
  }
  return (await db.jobs.filter(job=>platformPosting(job.url)?.key===platformKey).first()) ?? null;
}

export function describeImport(raw) {
  const url = raw.url ? canonicalUrl(raw.url) : '';
  if (raw.url && !url) throw new Error('Enter a valid web URL.');
  const identity = postingIdentity(url);
  const amazon = amazonPosting(url);
  const comeet = comeetPosting(url);
  const key=applicationJobKey(url);
  const actionableUrl = url && (identity || new URL(url).pathname !== '/' || new URL(url).search);
  const job = {
    url, urls:actionableUrl ? [url] : [], keys:key?[key]:[],
    company:trim(raw.company).slice(0,180), title:trim(raw.title).slice(0,240),
    requisition:amazon?.id ?? comeet?.id ?? trim(raw.requisition ?? raw.job_id).slice(0,120), location:trim(raw.location).slice(0,240),
    countries:[...new Set([raw.countries??[]].flat().map(countryName).filter(Boolean))].slice(0,10),
    roleCategory:trim(raw.roleCategory), seniority:trim(raw.seniority), workMode:trim(raw.workMode),
    employmentType:trim(raw.employmentType), priority:trim(raw.priority), attribution:cleanSource(raw.attribution ?? raw.source),
    provider:identity?.source.provider ?? (amazon?'amazon':comeet?'comeet':key?'smartrecruiters':'manual'),
    externalId:identity?.externalId ?? amazon?.id ?? comeet?.id ?? trim(raw.externalId)
  };
  if (!job.title || !job.company) throw new Error('Company and job title are required.');
  return job;
}

const reversedEventIds=records=>new Set(records.filter(event=>event.kind==='undo').map(event=>event.reverses));
const compareEvents=(a,b)=>Date.parse(a.at)-Date.parse(b.at)||(a.order??0)-(b.order??0)||a.id.localeCompare(b.id);

export function applicationHistory(records) {
  const reversed=reversedEventIds(records);
  return records.filter(event=>event.kind!=='undo').sort((a,b)=>compareEvents(b,a))
    .map(event=>({event,undone:reversed.has(event.id)}));
}

export function deriveApplication(application, records) {
  return foldApplication(application, records);
}

export function acceptedMilestones(application, records) {
  const milestones = new Set();
  foldApplication(application, records, milestones);
  return milestones;
}

function foldApplication(application, records, milestones) {
  const reversed = reversedEventIds(records);
  const events = records.filter(event => !reversed.has(event.id) && event.kind !== 'undo').sort(compareEvents);
  let status = 'Preparing', appliedAt = null, submission = 'unverified', review = false;
  let updatedAt = application.createdAt;
  // Legacy rows with materials history already hold a replayed value in materials.
  let materials = application.originalMaterials ?? (records.some(event=>event.kind==='materials') ? {} : application.materials ?? {});
  let correction;
  for (const e of events) {
    const receipt = isEmailConfirmation(e);
    const stage = e.stage ?? (receipt?'Applied':undefined);
    if (e.kind === 'materials') materials = e.materials;
    if (e.kind === 'submission-reset') { appliedAt = null; submission = 'unverified'; }
    if (e.kind === 'submission-date') {
      appliedAt = e.submissionDate ?? null;
      submission = appliedAt ? (submission==='confirmed'?'confirmed':'submitted') : 'unverified';
    }
    if (receipt || submissionProof.has(e.kind) || e.kind==='email'&&e.inferredSubmission) {
      appliedAt ??= e.at;
      submission = receipt || e.kind==='ats-receipt' || submission==='confirmed' ? 'confirmed' : 'submitted';
    }
    if (e.kind === 'needs-check' && !appliedAt) submission = 'needs_check';
    if (!stage || !STAGES.includes(stage)) continue;
    if (e.kind === 'correction' || (e.kind === 'user-confirmed' && e.forceStage)) {
      status = stage; correction = e.at; updatedAt = e.at; review = false;
      milestones?.add(stage);
      continue;
    }
    if (correction && Date.parse(e.at) <= Date.parse(correction)) continue;
    if (stage === 'Applied' && !initial.has(status)) continue;
    if (initial.has(stage) && !initial.has(status)) continue;
    if (terminal.has(status) && status !== stage) { if (terminal.has(stage) || progressing.includes(stage)) review = true; continue; }
    // Late mail may describe a step the application already passed (spec 7).
    const fromMail = e.messageId || e.sibling === true || e.kind === 'email' || e.kind === 'email-confirmation';
    if (fromMail && progressing.includes(stage) && progressing.indexOf(stage) < progressing.indexOf(status)) continue;
    if (stage === 'Applied' && !appliedAt) continue;
    if (stage === 'Applied' && status === 'Applied') continue;
    status = stage;
    milestones?.add(stage);
    updatedAt = e.at;
  }
  return {...application,status,updatedAt,appliedAt,submission,review,materials};
}

export async function appendEvent(event, generation = null) {
  return guarded(generation,[db.events,db.applications],async () => recordEvent(event));
}
export async function preserveOriginalMaterials(application) {
  if(application.originalMaterials!==undefined) return application;
  const prior=await db.events.where('applicationId').equals(application.id).and(event=>event.kind==='materials').first();
  return prior ? application : {...application,originalMaterials:application.materials??{}};
}
export async function recordEvent(event) {
  if (await db.events.get(event.id) || (event.messageId && await db.events.where('messageId').equals(event.messageId).first())) return { duplicate:true };
  const entry = {...event,at:validDate(event.at)?new Date(event.at).toISOString():nowISO(),order:Date.now()};
  let app = entry.applicationId && await db.applications.get(entry.applicationId);
  if (entry.applicationId && !app) throw new Error('Application record no longer exists.');
  if (app && entry.kind==='materials') app=await preserveOriginalMaterials(app);
  await db.events.add(entry);
  if (!app) return { event:entry };
  const result = deriveApplication(app,await db.events.where('applicationId').equals(app.id).toArray());
  await db.applications.put(result);
  return { event:entry, application:result };
}

export async function setTailoredResume(id,tailored) {
  return db.transaction('rw',db.events,db.applications,async()=>{
    const app=await db.applications.get(id);
    if(!app||Boolean(app.materials?.resume?.tailored)===tailored) return app;
    const result=await recordEvent({id:uid(),applicationId:id,kind:'materials',
      materials:{...app.materials,resume:tailored?{tailored:true}:null}});
    return result.application;
  });
}

export async function answerSubmissionPrompt(id,yes) {
  return db.transaction('rw',db.applications,db.events,async()=>{
    const app=await db.applications.get(id);
    if(app?.submission!=='needs_check') return app;
    const event=yes?{kind:'user-confirmed',stage:'Applied'}:{kind:'submission-reset'};
    return (await recordEvent({id:uid(),applicationId:id,...event})).application;
  });
}

// The countries of an application's job: as its page or board stated them, else read from its location.
const placeCountries=(place,job)=>place?.countries?.length?place.countries:job?.countries?.length&&(!place?.location||place.location===job.location)?job.countries:usPlace(place?.location)==='us'?['United States']:[];
export async function saveApplication(raw, { stage = 'Preparing', jobId = '', existingId = '', pageDescription = '', tracking, submittedAt } = {}) {
  return db.transaction('rw',db.jobs,db.applications,db.events,db.sources,async () => {
    if(submittedAt!=null&&!validDate(submittedAt)) throw new Error('Enter a valid submission date.');
    const input = jobId ? null : describeImport(raw);
    const userDescription = typeof raw?.jobDescription==='string' ? raw.jobDescription.trim().slice(0,JOB_DESCRIPTION_LIMIT) : undefined;
    const capturedDescription = typeof pageDescription==='string' ? pageDescription.trim().slice(0,JOB_DESCRIPTION_LIMIT) : '';
    const existing = existingId ? await db.applications.get(existingId) : null;
    if (existingId && !existing) throw new Error('Selected application no longer exists.');
    const known=jobId ? await db.jobs.get(jobId) : existing ? await db.jobs.get(existing.jobId) : null;
    const matched=existing ?? await findPlatformApplication(input?.url || known?.url);
    let job = known ?? (matched?await db.jobs.get(matched.jobId):null) ?? (input?await findJob(input.keys,input.urls):null);
    if (!job && !input) throw new Error('Job no longer exists.');
    if (!job) {
      job = {...input,id:uid(),active:false,official:false,firstSeenAt:nowISO(),sourceIds:[],members:{},manual:true};
      await db.jobs.add(job);
    }
    const same = matched ?? await db.applications.where('jobId').equals(job.id).first();
    if (same) {
      const jobDescription = userDescription ?? same.jobDescription ?? (capturedDescription || undefined);
      if (existing) {
        const edited = {...same,notes:String(raw?.notes ?? same.notes).slice(0,24000),
          company:input?.company ?? same.company,title:input?.title ?? same.title,location:input?.location ?? same.location,
          countries:input && input.location!==same.location ? placeCountries(input,job) : same.countries ?? placeCountries(same,job),
          url:input?.url ?? same.url,requisition:input?.requisition ?? same.requisition,
          ...(jobDescription!==undefined?{jobDescription}:{}),
          ...(raw?.source!==undefined||raw?.attribution!==undefined?{source:input.attribution||same.source}:{}),
          ...(raw?.seniority!==undefined?{seniority:input.seniority}:{}),
          ...(raw?.workMode!==undefined?{workMode:input.workMode}:{}),
          ...(raw?.priority!==undefined?{priority:input.priority}:{})};
        await db.applications.put(edited);
        if(tracking) await saveTracking(edited,tracking);
      } else if (capturedDescription && same.jobDescription===undefined) {
        await db.applications.update(same.id,{jobDescription:capturedDescription});
      }
      if (submittedAt!==undefined && !same.appliedAt) await confirmApplication(same.id,submittedAt);
      return {application:await db.applications.get(same.id),duplicate:true};
    }
    const at = nowISO();
    const similar = normalized(job.company) && (await db.applications.toArray()).some(app => normalized(app.company) === normalized(job.company) && normalized(app.title) === normalized(job.title));
    const discovered = job.sourceIds?.length ? (await db.table('sources').bulkGet(job.sourceIds)).find(Boolean) : null;
    const application = {
      id:uid(),jobId:job.id,company:input?.company ?? job.company,title:input?.title ?? job.title,
      url:input?.url || job.url,requisition:platformPosting(job.url)?.id || input?.requisition || job.requisition || job.externalId,
      location:input?.location || job.location,countries:placeCountries(input?.location?input:job,job),
      source:input?.attribution || (discovered ? discoveredSource(discovered) : cleanSource(job.attribution) || 'Company site'),
      roleCategory:input?.roleCategory || job.roleCategory,seniority:input?.seniority || job.seniority || levelOf(input?.title ?? job.title),
      workMode:input?.workMode || job.workMode,priority:input?.priority || job.priority,employmentType:input?.employmentType || job.employmentType,
      sponsorshipStatus:job.sponsorship?.status,postedAt:job.postedAt,firstSeenAt:job.firstSeenAt,
      jobDescription:userDescription ?? (capturedDescription || job.jd || undefined),
      createdAt:at,updatedAt:at,notes:String(raw?.notes ?? '').slice(0,24000),status:'Preparing',submission:'unverified'
    };
    await db.applications.add(application);
    const result = await recordEvent({id:'create:'+application.id,kind:'stage',stage,at,applicationId:application.id});
    // A new application with a submission date was submitted; the form's default Preparing stage does not apply.
    const initial=tracking?.submissionDate&&tracking.stage==='Preparing'?{...tracking,stage:'Applied'}:tracking;
    const tracked=initial?await saveTracking(result.application,initial):result.application;
    return {application:submittedAt===undefined?tracked:await confirmApplication(application.id,submittedAt),similar:!!similar};
  });
}

async function saveTracking(application,{stage,submissionDate}) {
  if(!STAGES.includes(stage)) throw new Error('Choose a valid application stage.');
  if(submissionDate===null&&stage==='Applied') throw new Error('Choose a different stage to clear the submission date.');
  if(submissionDate!=null&&!validDate(submissionDate)) throw new Error('Enter a valid submission date.');
  const date=submissionDate===undefined&&stage==='Applied'&&!application.appliedAt?nowISO():submissionDate;
  if(date!==undefined&&date!==application.appliedAt)
    application=(await recordEvent({id:uid(),applicationId:application.id,kind:'submission-date',submissionDate:date})).application;
  if(stage!==application.status)
    application=(await recordEvent({id:uid(),applicationId:application.id,kind:'correction',stage})).application;
  return application;
}

async function confirmApplication(applicationId, submittedAt) {
  const {application}=await recordEvent({id:uid(),applicationId,kind:'user-confirmed',stage:'Applied'});
  if(!submittedAt) return application;
  return (await recordEvent({id:uid(),applicationId,kind:'submission-date',submissionDate:submittedAt})).application;
}

export async function deleteApplication(id) {
  return db.transaction('rw',db.applications,db.events,db.runtime,async()=>{
    if(!await db.applications.get(id)) return false;
    const events=()=>db.events.where('applicationId').equals(id);
    await events().and(event=>!!event.messageId).modify(event=>{
      delete event.applicationId;
      delete event.stage;
      event.kind='email';
      event.pendingRead=false;
      event.review=!!event.urgent;
    });
    await events().delete();
    await db.runtime.where('kind').equals('form').and(row=>row.appId===id).delete();
    await db.applications.delete(id);
    return true;
  });
}

export async function changeStage(id, stage, at, note) {
  if (!STAGES.includes(stage)) throw new Error('Choose a valid application stage.');
  const entry={id:uid(),applicationId:id,stage,at,note:trim(note)};
  const result=await appendEvent(stage==='Applied'?{...entry,kind:'user-confirmed',forceStage:true}:{...entry,kind:'correction'});
  return {...result,status:result.application.status};
}

export function stageChangeMessage(requested,current) {
  return requested===current?'Stage updated.':'Saved to history. Current stage stays '+current+'.';
}
export async function undoEvent(id) {
  return db.transaction('rw',db.events,db.applications,async () => {
    const entry = await db.events.get(id);
    if (!entry || entry.kind === 'undo') throw new Error('This event cannot be undone.');
    return recordEvent({ id:'undo:'+id,applicationId:entry.applicationId,kind:'undo',reverses:id });
  });
}
export async function actionState(id, operation) {
  return db.transaction('rw',db.events,async () => {
    const event = await db.events.get(id);
    if (!event?.urgent) throw new Error('Action item no longer exists.');
    const at = nowISO();
    const change = operation === 'resolve' ? {resolvedAt:at,acknowledgedAt:event.acknowledgedAt || at,resolvedBy:'user'} :
      operation === 'reopen' ? {resolvedAt:null,acknowledgedAt:null,resolvedBy:null,remindedAt:null} : {acknowledgedAt:at};
    await db.events.update(id,change);
  });
}

export function expiryEvidence(evidence, expected, current) {
  if (!evidence || !expected || !httpUrl(current)) return null;
  const originalIdentity = applicationJobKey(expected.url);
  const receiptIdentity = applicationJobKey(current);
  if (originalIdentity && receiptIdentity && originalIdentity !== receiptIdentity) return null;
  if (httpUrl(expected.url)?.origin !== httpUrl(current).origin) return null;
  if (evidence.provider !== expected.provider || !evidence.signature) return null;
  return {url:canonicalUrl(current),signature:String(evidence.signature).slice(0,160)};
}
