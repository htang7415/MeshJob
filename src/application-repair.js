import { db, guarded } from './db.js';
import { careerSlogan, junkTitle, recoverApplicationDetails } from './application-details.js';
import { normalized, pageChromeText, siteCompany, trim } from './domain.js';
import { classifyMail, refreshLegacyMailMatches, relinkPendingMail, storedMail } from './mail.js';
import { deriveApplication, isEmailConfirmation, platformPosting } from './tracker.js';

const repairId='repair:applications:1.5.1';

function titleFromMail(events,company) {
  const titles=new Map();
  for(const {subject} of events) {
    const text=trim(subject).replace(/^(?:(?:re|fw|fwd):\s*)+/i,'');
    const role=/^(?:(?:your )?application (?:for|to)|thanks for applying (?:to|for)|thank you for applying (?:to|for))\s+(.+)$/i.exec(text)?.[1] ??
      /^application (?:received|confirmation)\s*[:–—-]\s*(.+)$/i.exec(text)?.[1];
    if(!role) continue;
    const employer=/^(.+)\s+(?:at|with)\s+(.+)$/i.exec(role);
    const namedRole=employer&&company&&normalized(employer[2])===normalized(company)?employer[1]:role;
    const title=trim(namedRole.replace(/\s+(?:has been |was )?received$/i,'')
      .replace(/^(?:the)\s+/i,'').replace(/\s+(?:role|position)$/i,''));
    if(title.length>240||pageChromeText(title)||careerSlogan.test(title)||normalized(title)===normalized(company)||
      /^(?:an? (?:open )?(?:role|position)|this (?:role|position)|employment|application|status update|thank you)\b/i.test(title)) continue;
    titles.set(normalized(title),title);
  }
  return titles.size===1 ? titles.values().next().value : '';
}

function repairRejection(app,history,undone) {
  if(app.status!=='Rejected'||deriveApplication(app,history).status!=='Rejected') return [];
  const corrections=history.filter(event=>!undone.has(event.id)&&event.kind==='email'&&event.stage==='Rejected'&&event.category==='rejection'&&
    (!event.source||['rules','ai'].includes(event.source))&&classifyMail(storedMail(event)).category==='confirmation');
  if(!corrections.length) return [];
  const ids=new Set(corrections.map(event=>event.id));
  const fixed=corrections.map(event=>({...event,kind:'email-confirmation',stage:'Applied',category:'confirmation',
    urgent:false,deadline:null,review:false,notice:false,remindAt:undefined}));
  const application=deriveApplication(app,[...history.filter(event=>!ids.has(event.id)),...fixed]);
  // A real rejection or a manual Rejected correction still wins when the history is replayed.
  return application.status==='Rejected' ? [] : [application,fixed];
}

export async function repairApplications151() {
  if(await db.settings.get(repairId)) return 0;
  return guarded(null,[db.applications,db.events,db.jobs],async()=>{
    if(await db.settings.get(repairId)) return 0;
    let repaired=0;
    for(const app of await db.applications.toArray()) {
      const company=siteCompany(app.company);
      const badCompany=!!app.company&&(pageChromeText(app.company)||careerSlogan.test(app.company)||!!company&&company!==trim(app.company));
      const badTitle=!!app.title&&(pageChromeText(app.title)||careerSlogan.test(app.title)||
        !!company&&normalized(siteCompany(app.title))===normalized(company)&&normalized(app.title)!==normalized(company));
      if(app.status!=='Rejected'&&!badCompany&&!badTitle) continue;
      const history=await db.events.where('applicationId').equals(app.id).toArray();
      const undone=new Set(history.filter(event=>event.kind==='undo').map(event=>event.reverses));
      const active=history.filter(event=>!undone.has(event.id));
      const [application,emails]=repairRejection(app,history,undone);
      const details={};
      if(badCompany||badTitle) {
        const job=await db.jobs.get(app.jobId);
        // Legacy details edits changed the application alone. For standalone jobs, require page history
        // because a manually entered application also has a backing job with the same original values.
        if(job&&(job.official||active.some(event=>event.kind==='ats-receipt'||event.kind==='needs-check'&&event.url))&&
          !history.some(event=>event.kind==='csv-confirmed'||event.id.startsWith('csv-stage:'))) {
          if(badCompany&&app.company===job.company) details.company=company;
          if(badTitle&&app.title===job.title) details.title=titleFromMail(
            active.filter(event=>event.kind==='email'||event.kind==='email-confirmation'),siteCompany(job.company)||app.company);
        }
      }
      if(!application&&!Object.keys(details).length) continue;
      if(emails) await db.events.bulkPut(emails);
      await db.applications.put({...(application??app),...details});
      repaired++;
    }
    await db.settings.put({id:repairId});
    return repaired;
  });
}

export async function repairApplications153() {
  const id='repair:applications:1.5.3';
  if(await db.settings.get(id)) return 0;
  await repairApplications151();
  return guarded(null,[db.applications,db.events,db.jobs,db.runtime,db.sources],async()=>{
    if(await db.settings.get(id)) return 0;
    let repaired=await relinkPendingMail();
    for(const app of await db.applications.filter(app=>app.submission==='needs_check'||junkTitle(app.title,app.company)||platformPosting(app.url)).toArray()) {
      const history=await db.events.where('applicationId').equals(app.id).toArray();
      const undone=new Set(history.filter(event=>event.kind==='undo').map(event=>event.reverses));
      const active=history.filter(event=>!undone.has(event.id));
      const mails=active.filter(event=>['email','email-confirmation'].includes(event.kind)).map(storedMail);
      const details=await recoverApplicationDetails(app,history,mails);
      if(app.submission==='needs_check'&&active.some(isEmailConfirmation)) {
        const {appliedAt,submission,status,updatedAt}=deriveApplication(app,history);
        if(appliedAt) Object.assign(details,{appliedAt:app.appliedAt??appliedAt,submission},
          app.status==='Preparing'&&status!=='Preparing'?{status,updatedAt}:{});
      }
      if(!Object.keys(details).length) continue;
      await db.applications.update(app.id,details);
      repaired++;
    }
    await refreshLegacyMailMatches();
    await db.settings.put({id});
    return repaired;
  });
}
