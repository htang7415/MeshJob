import { db } from './db.js';
import { canonicalUrl, hasJobPath, httpUrl, normalized, pageChromeText, siteCompany, trim } from './domain.js';
import { listLeadEmployer, officialPosting } from './official-postings.js';
import { platformPosting, trackedJobs } from './tracker.js';

export const careerSlogan=/^(?:build (?:your|a) career|join (?:our|the) team|(?:careers?|jobs?|work(?:ing)?|life) (?:at|with)\b)/i;
export const withoutMailLinks=text=>String(text??'').replace(/\[https?:\/\/[^\]\s]*\]?|https?:\/\/[^\s<>\]]+/gi,'');
const requisitionLabel=/\b(?:job|requisition|req)(?:\s+(?:id|number|no\.?))?\s*[:#]?\s*([a-z]*-?\d[\w-]{2,})/i;

export function junkTitle(value,company) {
  const title=trim(value), brand=normalized(siteCompany(title));
  return pageChromeText(title)||careerSlogan.test(title)||/^untitled(?: job)?$/i.test(title)||
    !!brand&&brand===normalized(company);
}

function mailDetails(mail,company) {
  const subject=withoutMailLinks(mail.subject).replace(/^(?:(?:re|fw|fwd):\s*)+/i,'');
  const body=withoutMailLinks(mail.text || mail.snippet);
  const titles=new Map(), requisitions=new Set();
  for(const line of [subject,...body.split(/\r?\n/)]) {
    const text=trim(line);
    const req=requisitionLabel.exec(text)?.[1];
    if(req) requisitions.add(req.toLowerCase());
    const role=/^(?:job |role |position )?title\s*:\s*(.+)$/i.exec(text)?.[1] ??
      /^(?:(?:job )?position|role)\s*:\s*(.+)$/i.exec(text)?.[1] ??
      /\b(?:application for|(?:thanks|thank you) for applying (?:to|for))\s+(.+?)(?=\.\s|$)/i.exec(text)?.[1] ??
      /^(?:your )?application (?:received|confirmation)\s*[:–—-]\s*(.+)$/i.exec(text)?.[1] ??
      /^(.+?)\s*\((?:job|requisition|req)\s+(?:id|number|no\.?)\b/i.exec(text)?.[1];
    if(!role) continue;
    const name=trim(role.replace(/\s*\((?:job|requisition|req)\b[^)]*\).*$/i,'')
      .replace(/\s+(?:has been |was |is )?received\b.*$/i,'')
      .replace(/\s+(?:is (?:under review|being reviewed)|has been submitted)\b.*$/i,'')
      .replace(/^the\s+/i,'').replace(/[.!]+$/,''));
    const employer=/^(.+)\s+(?:at|with)\s+(.+)$/i.exec(name);
    const title=(employer&&normalized(employer[2])===normalized(company)?employer[1]:name)
      .replace(/\s+(?:role|position|opening)$/i,'');
    if(title.length>240||junkTitle(title,company)||
      /^(?:an? (?:open )?(?:role|position)|this (?:role|position)|employment|application|status update|thank you)\b/i.test(title)) continue;
    titles.set(normalized(title),title);
  }
  return {titles:[...titles.values()],requisitions:[...requisitions]};
}

function titleFromUrl(value) {
  const posting=officialPosting(value);
  // This route puts the role slug immediately before a numeric posting ID.
  const slug=posting?.company==='Tesla' && /\/([a-z\d]+(?:-[a-z\d]+)+)-\d+(?:\/apply)?\/?$/i.exec(httpUrl(value).pathname)?.[1];
  return slug ? slug.replaceAll('-',' ').replace(/\b[a-z]/gi,char=>char.toUpperCase()) : '';
}

export async function recoverApplicationDetails(app,history,mails) {
  const job=app.jobId&&await db.jobs.get(app.jobId);
  const undone=new Set(history.filter(event=>event.kind==='undo').map(event=>event.reverses));
  if(!job||history.some(event=>event.kind==='csv-confirmed'||event.id.startsWith('csv-stage:'))||
    !(job.official||history.some(event=>!undone.has(event.id)&&
      (event.kind==='ats-receipt'||event.kind==='needs-check'&&event.url)))) return {};
  // Details edits update the application alone. The stored-title repair may already have cleared a captured junk title.
  const recoverTitle=junkTitle(app.title,app.company)&&(!trim(app.title)||trim(app.title)===trim(job.title));
  if(!recoverTitle&&!job.manual) return {};
  const appUrl=canonicalUrl(app.url), jobUrl=canonicalUrl(job.url);
  const posting=platformPosting(appUrl);
  const sameUrl=appUrl===jobUrl||!!posting&&posting.key===platformPosting(jobUrl)?.key;
  const details=mails.map(mail=>mailDetails(mail,app.company));
  const titles=new Map(details.flatMap(entry=>entry.titles.map(title=>[normalized(title),title])));
  const mailTitle=titles.size===1 ? titles.values().next().value : '';
  const requisitions=new Set(details.flatMap(entry=>entry.requisitions));
  const req=app.requisition||(requisitions.size===1 ? requisitions.values().next().value : '');
  const generic=appUrl&&/\/(?:apply|login|careers?|jobs?|search)\/?$/i.test(httpUrl(appUrl).pathname)&&!httpUrl(appUrl).search;
  const identity={...app,title:'',jobId:undefined,requisition:req,url:generic&&!posting?'':appUrl};
  const candidates=(sameUrl&&(posting||hasJobPath(identity.url)||req)) ? await db.jobs.filter(row=>row.id!==job.id&&
    !row.manual&&!row.identityReview&&!junkTitle(row.title,app.company)).toArray() : [];
  const matched=trackedJobs(candidates,[identity]);
  const [stored,...others]=candidates.filter(row=>matched.has(row.id));
  const linked=stored&&!others.length&&!await db.applications.where('jobId').equals(stored.id).first() ? stored : null;
  const jobTitle=sameUrl&&!junkTitle(job.title,app.company)?job.title:'';
  const title=recoverTitle&&(mailTitle||linked?.title||jobTitle||(sameUrl&&titleFromUrl(appUrl)));
  return {...(title?{title}:{}),...(linked?{jobId:linked.id}:{})};
}

export async function suggestedApplicationJob(app) {
  if(!app||trim(app.title)||!trim(app.company)) return null;
  const employer=company=>listLeadEmployer(company)??normalized(company);
  const created=Date.parse(app.createdAt);
  const jobs=await db.jobs.filter(job=>{
    const listed=Date.parse(job.listedAt||job.firstSeenAt);
    return job.active&&!job.manual&&!job.hidden&&!job.identityReview&&!junkTitle(job.title,app.company)&&
      employer(job.company)===employer(app.company)&&listed<=created&&listed>=created-3*86_400_000;
  }).toArray();
  const tracked=trackedJobs(jobs,await db.applications.toArray());
  if(jobs.some(job=>tracked.get(job.id)?.id===app.id)) return null;
  const [job,...others]=jobs.filter(row=>!tracked.has(row.id));
  return job&&!others.length ? job : null;
}

export async function linkSuggestedApplicationJob(appId,jobId) {
  return db.transaction('rw',db.applications,db.jobs,async()=>{
    const job=await suggestedApplicationJob(await db.applications.get(appId));
    if(!job||job.id!==jobId) return false;
    await db.applications.update(appId,{jobId,title:job.title});
    return true;
  });
}
