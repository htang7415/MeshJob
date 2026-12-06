import { LIST_LEAD_EMPLOYERS, listLeadEmployer, manualOfficialPosting, officialEmployerMatches, officialPosting, officialPostingOrigins } from './official-postings.js';
import { CAREER_INDEXES, careerIndex, careerIndexFetch, readCareerIndex } from './career-indexes.js';
import { DISCOVERY_EMPLOYERS, PUBLIC_CAREER_INDEXES } from './default-job-boards.js';
import { claim, db, guarded, isKeptJob, keptJob, keptJobIds, release, settings, updateSettings } from './db.js';
import { ADDITIONAL_COMPANY_BOARDS, CATALOG, CATALOG_VERSION, isLeadList, unverifiedListJob } from './catalog.js';
import { normalizeLevels, widerLevel } from './preferences.js';
import { BOARD_PROVIDERS, discoveryRank, candidateDetails, listedSince, monitorSource, needsWorkdayCountry, refreshBoards, retainRecords, saveSnapshot, sourceFailure } from './discovery.js';
import { canonicalUrl, checkMinutes, countryName, DISCOVERY_HOURS, earliest, experienceRequirement, freshness, hasJobPath, hash, JOB_DESCRIPTION_LIMIT, lastChecked, levelOf, localSlot, normalized, nowISO, openByMembers, preferenceDecision, publicUrl, SCREENING_VERSION, sponsorshipEvidence, trim, uid, usefulAliases, usStatus } from './domain.js';
import { analysisEligible, canAnalyze, evaluateCandidate, getClaudePermission, newClaude, scoringKey } from './intelligence.js';
import { closeSettledActions, MAIL_CHECK_MINUTES, relinkMail, syncMail } from './mail.js';
import { boardCandidates, collect, conditionalReadUntil, detectSource, fetchPublic, jibePostingOf, officialEmployerFeed, postingIdentity, postingOpen, respectCareerRobots, respectWorkdayRobots, oraclePostingOf, smartPostingOf, SourceError, workdayPosting } from './sources.js';
import { findJob } from './tracker.js';
import { directoryFrom, mergeDirectory, pruneDirectory, seedDirectory, sweepEvery } from './directory.js';
import { leadHealthId, LEGACY_XAI_BOARD, matchesTargetEmployer, PRIORITY_BOARDS, PRIORITY_LEAD_SCAN, priorityEmployer, rotateTargetEmployers, SUPPLEMENTAL_EMPLOYERS, supplementalEmployer, TARGET_EMPLOYERS } from './priority-employers.js';
import { routedEmployer } from './list-lead.js';
import { matchesJobQuery, queryPreferences, transientError, validDate } from './domain.js';
import { jobrightMatchKey, jobrightPosting, sameJobrightJob } from './jobright.js';
import { repairApplications153 } from './application-repair.js';

const ALARM = 'meshjob-schedule';
const activeRuns = new Map();
const cancelled = new Set();
const icon = 'icons/icon128.png';
export const pattern = url => new URL(url).origin+'/*';

export async function checkMode(generation,signal) {
  signal?.throwIfAborted();
  if (generation == null) return;
  const config = await settings();
  if (config.mode !== 'Active' || config.generation !== generation) throw new Error('Automatic work stopped.');
}
function cancellationSignal(id,generation,scope) {
  const controller = new AbortController();
  const key = id || uid();
  activeRuns.set(key,{controller,generation,scope});
  if (cancelled.delete(key)) controller.abort();
  return {key,signal:controller.signal,done:()=>activeRuns.delete(key)};
}
export function cancelOperation(key) {
  const run = activeRuns.get(key);
  if (run) run.controller.abort();
  else {
    if (cancelled.size >= 30) cancelled.delete(cancelled.values().next().value);
    cancelled.add(key);
  }
}
function clearRuns(automaticOnly, scope) {
  for (const run of activeRuns.values()) if ((!automaticOnly || run.generation != null) && (!scope || run.scope === scope)) run.controller.abort();
}

// A board's API and its public pages can live on sibling hosts of the same provider (Ashby's hosted board is
// the fallback when its posting API is off).
const SIBLING_ORIGINS={'https://api.ashbyhq.com':['https://jobs.ashbyhq.com']};
const pauseId=host=>'pause:'+host;
const hostOf=url=>new URL(url).hostname;
async function hostRetryAt(url) {
  return (await db.runtime.get(pauseId(hostOf(url))))?.expiresAt??0;
}
function coolingDown(until) {
  return Object.assign(new SourceError('Rate limited. Next check after '+new Date(until).toLocaleString()+'.',429),{retryAt:until});
}
export function scopedFetch(generation,signal,allowedOrigin) {
  const allowed=allowedOrigin?[allowedOrigin,...(SIBLING_ORIGINS[allowedOrigin]??[])]:null;
  return async (url,options={})=>{
    await checkMode(generation,signal);
    const target = publicUrl(url);
    if (!target || (allowed && !allowed.includes(target.origin)) || !await chrome.permissions.contains({origins:[pattern(target)]})) {
      throw new Error('Access was not granted for this source origin.');
    }
    await checkMode(generation,signal);
    const retryAt=await hostRetryAt(target);
    if(retryAt>Date.now()) throw coolingDown(retryAt);
    try {
      return await fetchPublic(target.href,{...options,signal:options.signal??signal});
    } catch(error) {
      if(error.status===429) {
        const host=target.hostname,id=pauseId(host),now=Date.now();
        const requested=/^\d+$/.test(error.retryAfter??'')?now+Number(error.retryAfter)*1000:Date.parse(error.retryAfter??'');
        const expiresAt=Number.isFinite(requested)&&requested>now&&requested<=8.64e15?requested:now+3_600_000;
        await guarded(null,[db.runtime],async()=>{
          if(((await db.runtime.get(id))?.expiresAt??0)<expiresAt)
            await db.runtime.put({id,kind:'host-pause',host,expiresAt});
        });
        error.retryAt=await hostRetryAt(target);
      }
      throw error;
    }
  };
}

export async function claudeFor(config,generation,signal) {
  const {claudeKey} = await chrome.storage.local.get('claudeKey');
  if (!claudeKey || !await getClaudePermission()) return null;
  return newClaude({config,key:claudeKey,generation,signal,fetcher:async (url,options)=>{
    await checkMode(generation,signal);
    return fetch(url,options);
  }});
}
export async function setMode(mode,{cleanupOnly=false}={}) {
  if (!['Active','Paused','Finished'].includes(mode)) throw new Error('Choose a valid search mode.');
  const before = await settings();
  if (cleanupOnly ? mode!=='Paused'||before.mode!=='Paused' : before.mode===mode) return before;
  if (mode !== 'Active') clearRuns(true);
  const next = cleanupOnly?before:await updateSettings(current=>({...current,mode,generation:current.generation+1,modeChangedAt:nowISO()}));
  if (mode !== 'Active') {
    clearRuns(true);
    await chrome.alarms.clear(ALARM);
    await Promise.all(Object.keys(await chrome.notifications.getAll()).filter(id=>id.startsWith('meshjob:')).map(id=>chrome.notifications.clear(id)));
    await chrome.action.setBadgeText({text:''});
    if(mode==='Finished') await db.runtime.where('kind').anyOf('retry','candidate').delete();
  } else {
    await arm();
    void tick().catch(reportSchedulerError);
  }
  return next;
}
export function stopSource(id) { clearRuns(false,'source:'+id); }
export function stopMail() { clearRuns(false,'gmail'); }

function notifiedId(event) { return 'meshjob:mail:'+event.id; }
// Notifications are for what the user must not miss (spec 7): a new action, one reminder before it is due, news about an
// application past its assessment or interview, and email checks that keep failing. Everything else stays quiet in Tracker.
const MAIL_ALERT_AFTER = 2*3_600_000;
export async function notifyUrgent(generation) {
  const config = await settings();
  if (config.mode !== 'Active' || (generation != null && generation !== config.generation)) return;
  const expected = config.generation;
  await closeSettledActions(expected).catch(()=>{});
  const [events,mailHealth,alerted]=await Promise.all([
    db.events.toArray(),db.runtime.get('health:gmail'),db.runtime.get('mail-alert')
  ]);
  const reversed=new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  const open = events.filter(event=>event.urgent && !event.resolvedAt && !reversed.has(event.id));
  const news = events.filter(event=>event.notice && !event.notifiedAt);
  const pending = open.filter(event=>!event.acknowledgedAt).sort((a,b)=>b.at.localeCompare(a.at));
  const now = Date.now();
  // A stated deadline is worth a reminder even after the user acknowledged the action; otherwise only if still unseen.
  const due = open.filter(event=>event.notifiedAt && !event.remindedAt && event.remindAt && Date.parse(event.remindAt)<=now && (event.deadline || !event.acknowledgedAt));
  const failing = config.gmail && mailHealth?.error && mailHealth.failingSince && now-Date.parse(mailHealth.failingSince)>=MAIL_ALERT_AFTER;
  const queue = [
    ...pending.filter(event=>!event.notifiedAt).slice(0,10).map(event=>({event,title:'MeshJob · Action required',message:event.action || event.subject || 'Recruiting message needs review.',stamp:'notifiedAt'})),
    ...due.slice(0,10).map(event=>({event,title:'MeshJob · Reminder',message:(event.action || event.subject || 'Recruiting action')+(event.deadline?' · Due '+event.deadline.text:''),stamp:'remindedAt',fresh:true})),
    ...news.filter(event=>!reversed.has(event.id)).slice(0,10).map(event=>({event,title:'MeshJob · Application update',message:event.subject || 'An application changed.',stamp:'notifiedAt'}))
  ];
  await checkMode(expected);
  await chrome.action.setBadgeBackgroundColor({color:'#a52b38'});
  await chrome.action.setBadgeText({text:pending.length ? String(Math.min(99,pending.length)) : failing ? '!' : ''});
  if ((await settings()).mode!=='Active') {await chrome.action.setBadgeText({text:''});return;}
  if (failing && alerted?.since!==mailHealth.failingSince) {
    await chrome.notifications.create('meshjob:mail-health',{type:'basic',iconUrl:icon,title:'MeshJob · Email checks are failing',
      message:String(mailHealth.error).slice(0,200),priority:2});
    await guarded(expected,[db.runtime],()=>db.runtime.put({id:'mail-alert',kind:'health',since:mailHealth.failingSince,at:nowISO()}));
  }
  for (const {event,title,message,stamp,fresh} of queue) {
    await checkMode(expected);
    const lease = await claim('notification:'+event.id,'notification',45_000,expected);
    if (!lease) continue;
    try {
      await checkMode(expected);
      const latest = await db.events.get(event.id);
      if (!latest || latest[stamp] || latest.resolvedAt || stamp==='notifiedAt' && latest.urgent && latest.acknowledgedAt) continue;
      // Re-using an id still in Notification Center updates it silently; a reminder clears it first to show again.
      if (fresh) await chrome.notifications.clear(notifiedId(event));
      await chrome.notifications.create(notifiedId(event),{type:'basic',iconUrl:icon,title,message,priority:latest.urgent?2:0});
      const saved = await guarded(expected,[db.events],async()=>db.events.update(event.id,{[stamp]:nowISO()}));
      if (!saved) await chrome.notifications.clear(notifiedId(event));
    } finally { await release('notification:'+event.id,lease); }
  }
}
export async function testNotification() {
  // Re-using an id that is still in Notification Center updates it silently, so clear it to show a fresh banner.
  await chrome.notifications.clear('meshjob:test');
  return chrome.notifications.create('meshjob:test',{type:'basic',iconUrl:icon,title:'MeshJob test notification',message:'Urgent recruiting messages appear in your Action Required queue.'});
}

async function directAlert(job,source,config,generation,signal) {
  if (!config.directAlerts || !config.preferences.titles.length || !job.official || job.identityReview || job.notifiedAt || job.repost || usStatus(job)!=='us' ||
    !['verified','detected'].includes(freshness(job,Math.min(24,config.preferences.freshnessHours))) ||
    !preferenceDecision(job,config.preferences).eligible || config.modeChangedAt && (job.postedAt||job.firstSeenAt) < config.modeChangedAt ||
    await db.applications.where('jobId').equals(job.id).first()) return;
  await checkMode(generation,signal);
  const id = 'meshjob:job:'+job.id;
  await chrome.notifications.create(id,{type:'basic',iconUrl:icon,title:job.title,message:job.company+(job.location?' · '+job.location:''),priority:0});
  const written = await guarded(generation,[db.jobs],()=>db.jobs.update(job.id,{notifiedAt:nowISO(),notificationSource:source.id}));
  if (!written) await chrome.notifications.clear(id);
}

async function queueCandidates(rows,source,config,generation) {
  const kept=await keptJobIds();
  const targets=rows.filter(({job,newJob,reopened,item})=>{
    const rank=discoveryRank(job,config);
    const stale=!!job.jd&&job.screeningVersion!==SCREENING_VERSION;
    return job.official&&!job.identityReview &&
      rank<=1&&(newJob||reopened||!job.jd||stale||needsWorkdayCountry(job)||item.updatedAt!==job.jdUpdatedAt) &&
      analysisEligible(stale?{...job,minYears:null}:job,{...config.preferences,strictUnknown:false},keptJob(job)||kept.has(job.id));
  }).sort((a,b)=>discoveryRank(a.job,config)-discoveryRank(b.job,config));
  if (!targets.length) return;
  await guarded(generation,[db.runtime,db.sources],async()=>{
    const current=await db.sources.get(source.id);
    if(!current?.enabled) return;
    for(const {job,item,newJob} of targets.slice(0,250)) {
      const id='candidate:'+job.id;
      const prior=await db.runtime.get(id);
      const allowedToStore=!!item.jd && analysisEligible({...job,sponsorship:undefined},{...config.preferences,strictUnknown:false},keptJob(job)||kept.has(job.id));
      await db.runtime.put({id,kind:'candidate',sourceId:source.id,jobId:job.id,
        item:{...item,jd:allowedToStore?item.jd:undefined},newJob:prior?.newJob||newJob,
        generation,createdAt:prior?.createdAt??Date.now(),expiresAt:Date.now()+86400000,attempts:prior?.attempts??0,nextAt:prior?.nextAt??0});
    }
  });
}

// Claude search reveals employers hiring for the user's roles now. Their boards are added automatically once one
// check proves the board lists jobs; boards the user removed never come back (spec 3.2). Boards that lists show go
// to the employer directory instead (sweepDirectory).
export const removedBoard=async id=>!!(await db.runtime.get('removed:'+id)||await db.runtime.get('dismissed:'+id));
// At most 12 new boards are checked per run, so a long list is spread over later runs instead of bursting.
const PROBES_PER_RUN=12;
export async function autoAddBoards(boards,generation,signal,addedBy='Automatic',snapshots=new Map()) {
  let added=0, probes=0;
  const limited=new Set();
  for(const board of boards) {
    if(probes>=PROBES_PER_RUN) break;
    if(limited.has(board.provider)||await db.sources.get(board.id)||await removedBoard(board.id)||await db.runtime.get('probe:'+board.id)) continue;
    const candidate={...board,permitted:board.provider==='workday'};
    probes++;
    try {
      const fetcher=scopedFetch(generation,signal,candidate.origin);
      await respectWorkdayRobots(candidate,fetcher,signal);
      const listing=snapshots.get(candidate.id)??await collect(candidate,{fetcher,signal,quick:true});
      if(!listing.items?.length) throw new Error('The board lists no jobs.');
    } catch(error) {
      if(signal?.aborted) throw error;
      // Rate limits and outages are retried in an hour and pause that provider for this run;
      // an empty or unreadable board is tried again in a week.
      const transient=error.status===429||error.status>=500||['TypeError','TimeoutError'].includes(error.name);
      if(transient) limited.add(board.provider);
      await guarded(generation,[db.runtime],()=>db.runtime.put({id:'probe:'+board.id,kind:'probe',error:String(error.message).slice(0,140),
        expiresAt:Date.now()+(transient?3_600_000:7*86_400_000)}));
      continue;
    }
    added+=await addSources([{...candidate,auto:true,addedBy:board.addedBy??addedBy}],generation)??0;
  }
  return added;
}
// Early-career lists that match the preferred levels are added without user action, but only once a read shows at
// least one job that passes the filters: most lists cover software roles, and a nurse or an accountant gains nothing
// from them. A list that finds nothing is read again after a week or when the titles change; one added for the
// user's levels leaves once those levels or titles no longer find anything in it. A removed list stays removed.
const FEED_RECHECK_MS=7*86_400_000;
export async function ensureFeeds(config,generation,signal) {
  const levels=normalizeLevels(config.preferences.seniority);
  if(!config.preferences.titles.length) return 0;
  // The lease is not released: the lists are looked at most every 10 minutes.
  if(!await claim('run:feeds','lease',10*60_000,generation)) return 0;
  const loose={...config.preferences,strictUnknown:false}, fits=item=>preferenceDecision(item,loose).eligible;
  const later=(id,ms,error)=>guarded(generation,[db.runtime],()=>db.runtime.put({id:'probe:'+id,kind:'probe',error,expiresAt:Date.now()+ms}));
  let added=0;
  for(const entry of CATALOG.filter(row=>row.levels)) {
    const wanted=!levels.length||entry.levels.some(level=>levels.includes(level));
    const current=await db.sources.get(entry.id);
    if(current) {
      if(current.addedBy==='Your levels'&&current.lastCompleteAt&&(!wanted||
        !await db.jobs.where('sourceIds').equals(entry.id).filter(job=>job.active&&fits(job)).first())) {
        await removeSource(entry.id,{remember:false,generation});
        await later(entry.id,FEED_RECHECK_MS,'No job in this list passes the filters.');
      }
      continue;
    }
    if(!wanted||await removedBoard(entry.id)||await db.runtime.get('probe:'+entry.id)) continue;
    try {
      const listing=await collect(entry,{fetcher:scopedFetch(generation,signal,entry.origin),signal});
      if(!listing.items?.some(fits)) {await later(entry.id,FEED_RECHECK_MS,'No job in this list passes the filters.');continue;}
    } catch(error) {
      if(signal?.aborted) throw error;
      await later(entry.id,3_600_000,String(error.message).slice(0,140));continue;
    }
    added+=await addSources([{...entry,auto:true,addedBy:'Your levels'}],generation)??0;
  }
  return added;
}
// Remove a source and close the jobs only it listed. remember keeps a board the user removed from coming back.
export async function removeSource(id,{remember=true,generation=null}={}) {
  return guarded(generation,[db.sources,db.jobs,db.runtime],async()=>{
    await db.sources.delete(id);
    if(remember) await db.runtime.put({id:'removed:'+id,kind:'removed',at:nowISO(),expiresAt:8.64e15});
    const jobs=await db.jobs.where('sourceIds').equals(id).toArray();
    for(const job of jobs) {
      const members={...job.members};
      if(members[id]) members[id]={...members[id],active:false};
      const active=openByMembers(members);
      await db.jobs.update(job.id,{members,sourceIds:job.sourceIds.filter(other=>other!==id),active,
        official:Object.values(members).some(item=>item.active&&item.official),...(active?{}:{closedAt:job.closedAt??nowISO()})});
    }
    return true;
  });
}
// Claude names the other titles employers use for each target title, once, when the title is added. MeshJob keeps
// them in the preferences (not shown in the form) and drops them with their title. Only useful ones are kept: not
// broad titles that also name other jobs, and not titles the built-in matching already covers (usefulAliases); aliases
// saved by earlier versions are cleaned the same way.
export async function ensureTitleAliases(config,generation) {
  const titles=config.preferences.titles, current=new Set(titles.map(normalized));
  const records=await db.runtime.where('kind').equals('aliases').toArray();
  const stale=records.filter(row=>!current.has(row.title));
  if(stale.length) {
    const kept=new Set(records.filter(row=>current.has(row.title)).flatMap(row=>row.aliases.map(normalized)));
    const drop=new Set(stale.flatMap(row=>row.aliases.map(normalized)).filter(alias=>!kept.has(alias)));
    await guarded(generation,[db.runtime],async()=>{
      await updateSettings(latest=>({...latest,preferences:{...latest.preferences,aliases:latest.preferences.aliases.filter(alias=>!drop.has(normalized(alias)))}}));
      await db.runtime.bulkDelete(stale.map(row=>row.id));
    });
  }
  const kept=usefulAliases(config.preferences.aliases,config.preferences);
  if(kept.length!==config.preferences.aliases.length)
    await guarded(generation,[db.runtime],()=>updateSettings(latest=>({...latest,preferences:{...latest.preferences,aliases:usefulAliases(latest.preferences.aliases,latest.preferences)}})));
  const pending=titles.filter(title=>!records.some(row=>row.title===normalized(title))).slice(0,8);
  if(!pending.length||!await claim('run:aliases','lease',10*60_000,generation)) return 0;
  const claude=await claudeFor(config,generation);
  if(!claude) return 0;
  const answers=await claude.suggestTitles(pending);
  const taken=new Set(titles.map(normalized));
  const found=pending.map(title=>{
    const answer=answers.find(row=>normalized(row.title)===normalized(title));
    // Short single words ("PM", "AE") would match unrelated titles, so they are left out.
    const aliases=[...new Map((answer?.alternatives??[]).map(value=>String(value).trim())
      .filter(value=>{const key=normalized(value);return key.length>=4&&key.length<=60&&(key.includes(' ')||key.length>=5)&&!taken.has(key);})
      .map(value=>[normalized(value),value])).values()];
    return {id:'aliases:'+normalized(title),kind:'aliases',title:normalized(title),aliases:usefulAliases(aliases,config.preferences).slice(0,8),at:nowISO(),expiresAt:8.64e15};
  });
  await guarded(generation,[db.runtime],async()=>{
    await db.runtime.bulkPut(found);
    await updateSettings(latest=>{
      const known=new Set(latest.preferences.aliases.map(normalized));
      const added=found.flatMap(row=>row.aliases).filter(alias=>!known.has(normalized(alias))&&known.add(normalized(alias)));
      return {...latest,preferences:{...latest.preferences,aliases:[...latest.preferences.aliases,...added].slice(0,100)}};
    });
  });
  await refreshBoards();
  return found.reduce((sum,row)=>sum+row.aliases.length,0);
}
// Resolve company names to public ATS boards by trying their usual board names.
export async function resolveBoards(names,op) {
  const run=cancellationSignal(op,null);
  try {
    const queue=[...new Set(names.map(name=>String(name).trim()).filter(Boolean))].slice(0,40);
    const results=[];
    await Promise.all(Array.from({length:4},async()=>{
      while(queue.length) {
        const name=queue.shift();
        let found=null;
        for(const url of boardCandidates(name)) {
          run.signal.throwIfAborted();
          const source=detectSource(url);
          if(await db.sources.get(source.id)) {found={...source,existing:true};break;}
          try {
            const listing=await collect(source,{fetcher:scopedFetch(null,run.signal,source.origin),signal:run.signal});
            if(listing.items?.length) {found={...source,name,count:listing.items.length};break;}
          } catch(error) { if(run.signal.aborted) throw error; }
        }
        results.push({name,source:found});
      }
    }));
    return results.sort((a,b)=>names.indexOf(a.name)-names.indexOf(b.name));
  } finally { run.done(); }
}
// Every 10 minutes, queue matching jobs that still need a description, Workday country check or current score.
// A missed or interrupted run, a filter change and a profile edit all heal here without user action.
const BACKFILL_MS=10*60_000, RETRY_MS=6*3_600_000;
export async function backfillCandidates(config,generation) {
  if(!config.preferences.titles.length) return 0;
  if(!await claim('run:backfill','lease',BACKFILL_MS,generation)) return 0;
  const scoring=config.autoMatch&&await claudeFor(config,generation)?await scoringKey(config):null;
  const now=Date.now(), recent=at=>at&&now-Date.parse(at)<RETRY_MS;
  const loose={...config.preferences,strictUnknown:false};
  const kept=await keptJobIds();
  const jobs=(await db.jobs.filter(job=>job.active&&job.official&&!job.identityReview&&!job.hidden&&discoveryRank(job,config,now)<=1&&
    (!job.jd||needsWorkdayCountry(job)?!recent(job.detailFailedAt):scoring&&!job.matchKey?.startsWith(scoring+':')&&!recent(job.analysisFailedAt))&&
    analysisEligible(job,loose,keptJob(job)||kept.has(job.id))).toArray()).slice(0,60);
  let queued=0;
  await guarded(generation,[db.runtime],async()=>{
    for(const job of jobs) {
      const sourceId=Object.entries(job.members??{}).find(([,member])=>member.active&&member.official)?.[0];
      if(!sourceId||await db.runtime.get('candidate:'+job.id)) continue;
      const {jd:_jd,match:_match,...item}=job;
      await db.runtime.put({id:'candidate:'+job.id,kind:'candidate',sourceId,jobId:job.id,item,newJob:false,generation,
        createdAt:now,expiresAt:now+86400000,attempts:0,nextAt:0});
      queued++;
    }
  });
  return queued;
}
// Jobs on sites without a MeshJob adapter (Oracle, iCIMS, BambooHR, company careers pages, found by lists or by
// Claude search) are read by Claude through web fetch, so no extra site permission is needed. Only fresh jobs that
// pass the filters are read, a few per run, and a read job is then scored like any other (spec 3.4).
// Reading needs only a Claude connection; "Match new jobs" decides whether a read job is then scored.
const READS_PER_RUN=6, READ_RETRY_MS=24*3_600_000;
const needsPostingTitleCheck=job=>job.verifiedBy?.startsWith('Claude read ')&&!job.postingTitleChecked;
export async function readPendingPostings(config,generation) {
  // The scan covers every stored job, so it runs at most every 2 minutes, not on every 30-second tick.
  if(!await claim('run:read-scan','lease',120_000,generation)) return 0;
  const now=Date.now(), loose={...config.preferences,strictUnknown:false};
  const scoring=config.autoMatch?await scoringKey(config):null;
  const kept=await keptJobIds();
  const jobs=(await db.jobs.filter(job=>job.active&&!job.official&&(!unverifiedListJob(job)||!!listLeadEmployer(job.company))&&!officialPosting(job.url)&&!routedEmployer(job.company)&&!job.hidden&&!job.identityReview&&publicUrl(job.url)&&
    !(job.readFailedAt&&now-Date.parse(job.readFailedAt)<READ_RETRY_MS)&&
    (job.searchQuery ? freshness(job,loose.freshnessHours,now)!=='older'&&analysisEligible(job,queryPreferences(loose),keptJob(job)||kept.has(job.id))
      : loose.titles.length&&analysisEligible(job,loose,keptJob(job)||kept.has(job.id)))&&
    (job.jd ? discoveryRank(job,config,now)<=1&&(needsPostingTitleCheck(job)||!!scoring&&!!job.verifiedBy&&!job.matchKey?.startsWith(scoring+':'))
      : job.pendingRead||!postingIdentity(job.url)&&discoveryRank(job,config,now)<=1)).toArray()).slice(0,READS_PER_RUN);
  if(!jobs.length) return 0;
  const lease=await claim('run:read','lease',5*60_000,generation);
  if(!lease) return 0;
  let read=0;
  try {
    const provider=await claudeFor(config,generation);
    if(!provider) return 0;
    for(const job of jobs) {
      await checkMode(generation);
      let current=job;
      try {
        if(!job.jd||needsPostingTitleCheck(job)) {
          const posting=await provider.readPosting(job);
          const mismatchedJobright=job.jobrightMatch&&!sameJobrightJob(job.jobrightMatch,jobrightMatchKey(posting));
          if(!posting.found||!posting.open||!posting.description||mismatchedJobright) {
            // Discard a search placeholder only while it has no user history.
            await guarded(generation,[db.jobs,db.applications],async()=>{
              const latest=await db.jobs.get(job.id);
              if(latest?.pendingRead&&!await isKeptJob(latest)) return db.jobs.delete(job.id);
              return db.jobs.update(job.id,{readFailedAt:nowISO(),
                ...(job.jd&&posting.found&&!posting.open?{active:false,closedAt:nowISO()}:{}),
                readError:posting.found?'The posting is closed.':'The page is not a job posting.'});
            });
            continue;
          }
          // Hash outside the transaction: a non-database await would end it early.
          const jd=posting.description.slice(0,JOB_DESCRIPTION_LIMIT), jdHash=await hash(normalized(jd));
          const posted=posting.postedDate&&Date.parse(posting.postedDate)<=Date.now()?posting.postedDate+'T00:00:00Z':null;
          current=await guarded(generation,[db.jobs,db.applications],async()=>{
            const latest=await db.jobs.get(job.id);
            if(!latest?.active||latest.official||latest.url!==job.url||latest.jdHash!==job.jdHash) return null;
            const title=trim(posting.title)||latest.title;
            const renamed=normalized(title)!==normalized(latest.title);
            const changedDescription=!latest.jd||jdHash!==latest.jdHash;
            const experience=experienceRequirement(jd);
            const country=countryName(posting.country);
            const updates={jd,jdHash,jdAt:nowISO(),title,postingTitleChecked:true,
              ...(changedDescription?{minYears:experience?.years??null,experienceEvidence:experience?.text??null,screeningVersion:SCREENING_VERSION,
                sponsorship:sponsorshipEvidence(jd,latest.url,latest.userVisaEvidence)}:{}),
              ...(renamed||latest.jd&&changedDescription?{match:null,matchKey:null,analysisError:null,analysisFailedAt:null,seniorityBasis:null}:{}),
              company:latest.pendingRead&&posting.company||latest.company||posting.company,
              location:latest.pendingRead&&posting.location||latest.location||posting.location,
              countries:latest.countries?.length?latest.countries:country?[country]:undefined,
              workMode:latest.workMode||posting.workMode||undefined,employmentType:latest.employmentType||posting.employmentType||undefined,
              seniority:renamed?levelOf(title,jd):widerLevel(latest.seniority,levelOf(title,jd)),ageFloor:earliest(latest.ageFloor,posted),
              // Use the date stated on the posting rather than the time the lead was found.
              ...(latest.pendingRead&&posted?{listedAt:posted}:{}),
              pendingRead:false,verifiedAt:nowISO(),verifiedBy:'Claude read '+new URL(latest.url).hostname,readError:null,readFailedAt:null};
            const updated={...latest,...updates};
            if(usStatus(updated)==='non-us'&&!await isKeptJob(latest)) {await db.jobs.delete(job.id);return null;}
            await db.jobs.update(job.id,updates);
            return updated;
          });
          if(!current) continue;
          read++;
        }
        const latest=await settings();
        if(latest.autoMatch) await evaluateCandidate(current,latest,provider,generation);
      } catch(error) {
        if(/budget/i.test(error.message)) break;
        await guarded(generation,[db.jobs],()=>db.jobs.update(job.id,{readFailedAt:nowISO(),readError:String(error.message).slice(0,140)}));
      }
    }
  } finally { await release('run:read',lease); }
  return read;
}
export async function completeScreening(job,config,provider,generation) {
  if(!job.jd||!job.jdHash||!await canAnalyze(job,{...config.preferences,strictUnknown:false})) return job;
  const excerpts=job.jd.split(/\n+/).map(line=>line.trim()).filter(line=>line&&line.length<=700);
  const visa=config.preferences.sponsorship==='Required'&&job.sponsorship?.status==='Unknown'&&
    !job.sponsorship.items?.some(item=>item.status!=='Unknown');
  const years=config.preferences.maxYears!=null&&job.minYears==null&&
    !/\b(?:in lieu of|may be substituted|or equivalent (?:work |professional )?experience|alternative qualifications)\b|\b(?:or|alternatively)\b[^.;]{0,100}\b(?:degree|bachelor|master|ph\.?d)\b/i.test(job.jd);
  const relevant=excerpts.filter(line=>visa&&/\b(?:sponsor\w*|work visa|citizenship)\b/i.test(line)||
    years&&/\b(?:years?|yrs?)\b/i.test(line)&&/\bexperien\w*\b/i.test(line)&&
    !/\b(?:preferred|desired|nice to have|a plus|bonus|ideally)\b/i.test(line)).slice(0,12);
  if(!relevant.length) return job;
  const id='screening:'+SCREENING_VERSION+':'+job.jdHash+':'+Number(visa)+Number(years);
  try {
    let reading=(await db.runtime.get(id))?.reading;
    if(!reading) {
      const lease=await claim('lease:'+id,'lease',30000,generation);
      if(!lease) return job;
      try {
        reading=(await db.runtime.get(id))?.reading??await provider.readScreening({excerpts:relevant,visa:!!visa,experience:!!years});
        await guarded(generation,[db.runtime],()=>db.runtime.put({id,kind:'screening',reading,expiresAt:Date.now()+30*86400000}));
      } finally {await release('lease:'+id,lease);}
    }
    const valid=row=>row?.quote&&relevant.includes(row.quote)&&!/\?\s*$/.test(row.quote)&&
      !/\b(?:preferred|a plus|unless|except|may|depending|case.by.case|some roles|or|alternatively)\b/i.test(row.quote);
    const changes={};
    if(visa&&valid(reading.visa)) {
      const {quote,status}=reading.visa;
      const negative=/\b(?:no|not|without|unavailable|ineligible|cannot|unable)\b/i.test(quote);
      if(/\bsponsor\w*\b/i.test(quote)&&/\b(?:visa|immigration|work authorization)\b/i.test(quote)&&negative===(status==='Not Supported')) {
        changes.sponsorship={status,items:[{status,text:quote,scope:'visa sponsorship',url:job.url},...job.sponsorship.items??[]]};
      }
    }
    if(years&&valid(reading.experience)) {
      const {quote,years}=reading.experience;
      const token=['zero','one','two','three','four','five','six','seven','eight','nine','ten'][years];
      const duration=new RegExp('\\b(?:'+years+(token?'|'+token:'')+')\\b[)\\s+]*(?:plus\\s+)?(?:years?|yrs?)\\b','i');
      if(duration.test(quote)&&/\b(?:minimum|at least|require\w*|must)\b/i.test(quote))
        Object.assign(changes,{minYears:years,experienceEvidence:quote});
    }
    if(!Object.keys(changes).length) return job;
    return await guarded(generation,[db.jobs],async()=>{
      const latest=await db.jobs.get(job.id);
      if(latest?.jdHash!==job.jdHash||!latest.active) return job;
      if(changes.sponsorship&&latest.sponsorship?.status!=='Unknown') delete changes.sponsorship;
      if(changes.minYears!=null&&latest.minYears!=null) {delete changes.minYears;delete changes.experienceEvidence;}
      await db.jobs.update(job.id,changes);
      return {...latest,...changes};
    })??job;
  } catch {return job;}
}

export async function candidateBatch(config,generation,onlySource) {
  const id='run:candidates';
  const lease=await claim(id,'lease',90_000,generation);
  if(!lease) return;
  const run=cancellationSignal(null,generation,'candidates');
  try {
    const now=Date.now(), recentSince=now-2*3_600_000;
    const tasks=(await db.runtime.where('kind').equals('candidate').filter(row=>
      row.expiresAt>=now && row.nextAt<=now && (!onlySource||row.sourceId===onlySource)).toArray())
      .sort((a,b)=>{
        const aRecent=a.createdAt>=recentSince, bRecent=b.createdAt>=recentSince;
        if(aRecent!==bRecent) return aRecent?-1:1;
        return aRecent?b.createdAt-a.createdAt:a.createdAt-b.createdAt;
      }).slice(0,12);
    const provider=config.autoMatch?await claudeFor(config,generation,run.signal):null;
    await Promise.all(Array.from({length:3},async()=>{
      while(tasks.length) {
        const pending=tasks.shift();
        await checkMode(generation,run.signal);
        const [source,job]=await Promise.all([db.sources.get(pending.sourceId),db.jobs.get(pending.jobId)]);
        const remove=()=>guarded(generation,[db.runtime],async()=>{
          const current=await db.runtime.get(pending.id);
          if(current?.createdAt===pending.createdAt) await db.runtime.delete(pending.id);
        });
        // A job confirmed only by its own posting page (career index, list or search lead) has no board to read;
        // its description is already stored, so it goes straight to scoring.
        const postingOnly=pending.sourceId===POSTING_CHECK;
        if(!(postingOnly?job?.jd:source?.enabled)||!job?.active||!job.official||job.identityReview||job.updatedAt!==pending.item.updatedAt&&pending.item.updatedAt||
          usStatus(job)==='non-us'&&!await isKeptJob(job)) {
          await remove();continue;
        }
        let candidate=job;
        try {
          if(!postingOnly) candidate=await candidateDetails({job,item:pending.item},source,{config,generation,signal:run.signal,
            fetcher:scopedFetch(generation,run.signal,source.origin)});
          if(!candidate) {await remove();continue;}
          if(provider?.readScreening) candidate=await completeScreening(candidate,config,provider,generation);
          if(generation!=null&&pending.newJob&&!postingOnly) await directAlert(candidate,source,config,generation,run.signal);
        } catch(error) {
          if(run.signal.aborted) throw error;
          await guarded(generation,[db.jobs,db.runtime],async()=>{
            await db.jobs.update(job.id,{detailError:String(error.message).slice(0,140),detailFailedAt:nowISO()});
            const next=pending.attempts+1;
            if(next>=3) await db.runtime.delete(pending.id);
            else await db.runtime.update(pending.id,{attempts:next,nextAt:Date.now()+next*300000});
          });
          continue;
        }
        if(provider&&candidate.jd&&discoveryRank(candidate,config)<2) {
          try {await evaluateCandidate(candidate,config,provider,generation);}
          catch(error) {
            if(run.signal.aborted) throw error;
            await guarded(generation,[db.jobs],()=>db.jobs.update(job.id,{analysisError:String(error.message).slice(0,160),analysisFailedAt:nowISO()}));
          }
        }
        await remove();
      }
    }));
  } finally {run.done();await release(id,lease);}
}

// Remember when this board last posted a job that passes the filters; it sets the check cadence (checkMinutes).
// Only a stated posting date or a job that appeared between two complete checks counts: the first check of a new
// board sees every old job for the first time, which says nothing about how often it posts.
async function markMatched(rows,source,config,generation) {
  if(!config.preferences.titles.length) return;
  const loose={...config.preferences,strictUnknown:false};
  const latest=rows.map(({job})=>job).filter(job=>job.official&&preferenceDecision(job,loose).eligible)
    .map(job=>job.postedAt||(job.lastAbsentAt?job.firstSeenAt:null)).filter(Boolean).sort().at(-1);
  if(!latest||latest<=(source.matchedAt??'')) return;
  await guarded(generation,[db.sources],async()=>{
    const current=await db.sources.get(source.id);
    if(current&&latest>(current.matchedAt??'')) await db.sources.update(source.id,{matchedAt:latest});
  });
}
export async function runSource(id,{generation,op,full=false}={}) {
  const lock = await claim('run:source:'+id,'lease',5*60_000,generation);
  if (!lock) return {busy:true};
  const run = cancellationSignal(op,generation,'source:'+id);
  try {
    const source = await db.sources.get(id);
    if (!source?.enabled) throw new Error('Enable this source first.');
    const fetcher = scopedFetch(generation,run.signal,source.origin);
    await checkMode(generation,run.signal);
    const retryAt=await hostRetryAt(source.endpoint);
    if(retryAt>Date.now()) {
      await guarded(generation,[db.sources],async()=>{
        const current=await db.sources.get(id);
        if(current?.enabled&&current.endpoint===source.endpoint&&(current.rateLimitedUntil!==retryAt||!(current.nextAt>=retryAt)))
          await db.sources.update(id,{nextAt:Math.max(current.nextAt||0,retryAt),rateLimitedUntil:retryAt});
      });
      throw coolingDown(retryAt);
    }
    const startedAt=nowISO();
    const attempted = await guarded(generation,[db.sources],()=>db.sources.update(id,{inProgressAt:startedAt,nextAt:Date.now()+checkMinutes(source)*60_000}));
    if (!attempted) return;
    try {
      const index=careerIndex(source);
      if(index) return await monitorCareerIndex(source,index,fetcher,generation,run.signal,startedAt);
      await respectWorkdayRobots(source,fetcher,run.signal);
      const result=await monitorSource(source,{generation,signal:run.signal,fetcher,full,
        onCandidates:async rows=>{
          const latest=await settings();
          await queueCandidates(rows,source,latest,generation);
          await markMatched(rows,source,latest,generation);
          if(['github','hn'].includes(source.provider)) {
            const {entries,due}=directoryFrom(isLeadList(source.id)?
              rows.filter(({item})=>!listLeadEmployer(item.company)):rows);
            await mergeDirectory(entries.map(entry=>({...entry,from:source.name})),generation,{due});
          }
        }});
      if(source.provider==='greenhouse' && source.site==='spacexsi' && generation!=null) await retireLegacyXaiBoard(source.id,generation);
      if(generation==null) await candidateBatch(await settings(),generation,source.id);
      return result;
    } catch(error) {
      if(careerIndex(source) || error.robots || error.robotsCheck) await sourceFailure(source,error,generation,startedAt);
      throw error;
    } finally {
      await guarded(generation,[db.sources],()=>db.sources.update(id,{inProgressAt:null}));
    }
  } finally { run.done(); await release('run:source:'+id,lock); }
}

export async function previewSource(raw, op) {
  const config = detectSource(raw.url,raw.provider);
  config.permitted = !!raw.permitted;
  const run = cancellationSignal(op,null);
  try {
    const fetcher=scopedFetch(null,run.signal,config.origin);
    const index=careerIndex(config);
    if(index) {
      const fetchIndex=careerIndexFetch(index,fetcher);
      const leads=await readCareerIndex(index,fetchIndex,run.signal);
      const examples=[];
      for(const lead of leads.slice(0,3)) {
        try {
          const {company,title,location}=await readOfficialCareerPosting(lead.url,null,run.signal,{fetcher:fetchIndex});
          examples.push({company,title,location});
        } catch(error) {
          if(!error.unconfirmedPosting&&!([404,410].includes(error.status)&&!error.robotsCheck)) throw error;
        }
      }
      if(!examples.length) throw new SourceError('No sampled link could be verified as an open U.S. posting.');
      return {source:index,count:leads.length,examples};
    }
    await respectWorkdayRobots(config,fetcher,run.signal);
    const jibe=config.provider==='jibe';
    const response = await collect(config,{fetcher,signal:run.signal,quick:jibe});
    return {source:config,count:jibe?response.snapshot.total:response.items.length,examples:response.items.slice(0,3).map(({company,title,location})=>({company,title,location}))};
  } finally { run.done(); }
}

const SOURCE_BATCH_SIZE=160;
export async function addSources(entries,generation=null) {
  const batch = [];
  for (const raw of entries.slice(0,SOURCE_BATCH_SIZE)) {
    const source = detectSource(raw.url,raw.provider);
    const hasPermission = await chrome.permissions.contains({origins:[pattern(source.endpoint)]});
    if (source.provider === 'workday' && !raw.permitted) throw new Error('Workday requires permission confirmation for the specific site.');
    source.name = String(raw.name || source.name).trim().slice(0,150);
    source.priority = !!priorityEmployer(source);
    source.interval = Math.max(10,Math.min(1440,Math.round(Number(raw.interval)||10)));
    source.enabled = hasPermission && raw.enabled !== false;
    source.permitted = !!raw.permitted;
    source.addedAt = nowISO();
    // Where a source came from, so coverage can be traced to the list, thread or search that found it.
    source.addedBy = String(raw.addedBy || (raw.catalog ? 'Catalog' : raw.auto ? 'Automatic' : 'You')).slice(0,80);
    // Added automatically because it lists a matching job: check it now and keep the fast cadence.
    // A board added from a list carries the date of its newest matching listing; one found by search is current.
    if (raw.auto) Object.assign(source,{auto:true,matchedAt:raw.matchedAt===undefined?nowISO():raw.matchedAt,nextAt:Date.now()});
    else source.nextAt = Date.now()+Math.floor(Math.random()*(source.priority ? 2 : 7)*60_000);
    batch.push(source);
  }
  return guarded(generation,[db.sources,db.runtime],async()=>{
    let added=0;
    for (const item of batch) {
      if (await db.sources.get(item.id)) continue;
      if (item.auto && await removedBoard(item.id)) continue;
      await db.runtime.delete('removed:'+item.id);
      await db.sources.add(item);added++;
    }
    return added;
  });
}

// Postings on other careers sites wait, hidden, until Claude has read them (readPendingPostings).
async function queueOffBoardLeads(leads,generation,query) {
  let added=0;
  for(const lead of leads.filter(lead=>usStatus(lead)!=='non-us').slice(0,10)) {
    const url=canonicalUrl(lead.url), key='lead:'+url;
    added+=await guarded(generation,[db.jobs],async()=>{
      if(await findJob([key],[url])) return 0;
      await db.jobs.add({id:uid(),key,keys:[key],url,urls:[url],title:lead.title,company:lead.company,location:lead.location,
        firstSeenAt:nowISO(),sourceIds:[],members:{},active:true,official:false,lead:true,pendingRead:true,
        attribution:lead.jobrightMatch?'Jobright':'Claude search',
        // The Jobright listing date dates the lead until its posting states one.
        ...(lead.jobrightMatch?{jobrightMatch:lead.jobrightMatch,...(validDate(lead.jobrightListedAt)?{listedAt:lead.jobrightListedAt}:{})}:{}),
        ...(query?{searchQuery:query}:{})});
      return 1;
    })??0;
  }
  return added;
}
// Jobright leads Claude looks up per search round, matched by company, title and location.
const JOBRIGHT_HINTS=6;
async function recentJobrightLeads(matches) {
  const now=Date.now(), day=86_400_000;
  const recent=await db.jobs.filter(job=>job.active&&!job.hidden&&jobrightPosting(job.url)&&
    now-Date.parse(job.listedAt)<3*day&&!(now-job.jobrightTriedAt<day)&&matches(job)).toArray();
  const scan=await db.runtime.get(PRIORITY_LEAD_SCAN);
  if(scan?.expiresAt>now) recent.push(...scan.hints.filter(job=>now-Date.parse(job.listedAt)<3*day&&matches(job)));
  if(!recent.length) return new Map();
  const companies=[...new Set(recent.map(job=>routedEmployer(job.company)).filter(Boolean))];
  const allowed=new Set((await Promise.all(companies.map(async company=>
    !manualOfficialPosting({company})&&(await permittedPostingOrigins(company)).length?company:null))).filter(Boolean));
  const covered=new Set((await db.jobs.filter(job=>job.official||job.verifiedBy||
    Object.values(job.members??{}).some(member=>member.official)).toArray()).map(jobrightMatchKey));
  const next=new Map();
  for(const job of recent.sort((a,b)=>b.listedAt.localeCompare(a.listedAt))) {
    const company=routedEmployer(job.company);
    if(company&&!allowed.has(company)) continue;
    const key=jobrightMatchKey(job);
    if(key&&!covered.has(key)&&!next.has(key)) next.set(key,job);
    if(next.size===JOBRIGHT_HINTS) break;
  }
  return next;
}
// An employer hiring on its own site often also has a supported board: try its usual board names.
async function boardsForCompanies(leads,generation,signal) {
  const names=[...new Set(leads.map(lead=>lead.company).filter(Boolean))].slice(0,5);
  if(!names.length) return 0;
  if(signal?.aborted) return 0;
  const found=(await resolveBoards(names)).map(row=>row.source).filter(source=>source&&!source.existing);
  let added=0;
  for(const source of found) if(!await removedBoard(source.id)) added+=await addSources([{...source,auto:true,addedBy:'Claude search'}],generation)??0;
  return added;
}
async function permittedPostingOrigins(company) {
  const origins=officialPostingOrigins(company);
  const allowed=await Promise.all(origins.map(origin=>chrome.permissions.contains({origins:[pattern(origin)]})));
  return origins.filter((_,i)=>allowed[i]);
}
export async function searchNow({generation,op,focus:asked,query:input}={}) {
  const lock = await claim('run:search','lease',150_000,generation);
  if (!lock) return {busy:true};
  const task = cancellationSignal(op,generation,'search');
  try {
    const config = await settings();
    const query=typeof input==='string'&&normalized(input)?trim(input).slice(0,160):'';
    if (!query&&!config.preferences.titles.length) throw new Error('Enter a role or company in Discover, or set target roles in Preferences.');
    const claude = await claudeFor(config,generation,task.signal);
    const localQuery=query||(!claude&&config.preferences.titles[0]);
    const local = localQuery ? await searchOfficialBoards(localQuery,config,generation,task.signal) : {verified:0,boards:0};
    if (!claude) {
      if (localQuery) return {...local,pending:0};
      throw new Error('Enter a role or company to check official boards, or connect Claude for web search.');
    }
    const filters=query?queryPreferences(config.preferences):config.preferences;
    const preferences = Object.fromEntries(['titles','aliases','locations','seniority','employmentType','workMode'].map(key=>[key,filters[key].slice(0,12)]));
    // Default rounds rotate both the focus title and the target employers.
    const turn=((await db.runtime.get('search:focus'))?.turn??-1)+1;
    const focus=query||(preferences.titles.includes(asked)?asked:preferences.titles[turn%preferences.titles.length]);
    const sources=await db.sources.filter(row=>row.enabled&&BOARD_PROVIDERS.has(row.provider)).toArray();
    let targetEmployers=[];
    if(!query) {
      const stable=sources.filter(row=>row.provider!=='careers'&&!row.error&&!row.dormant&&row.consecutiveChecks>=2);
      const covered=new Set(TARGET_EMPLOYERS.filter(name=>stable.some(row=>matchesTargetEmployer(row,name))));
      targetEmployers=rotateTargetEmployers(covered,turn,config.slots.length||3,config.preferences.companies);
    }
    const knownEmployers=sources.filter(row=>!targetEmployers.some(name=>matchesTargetEmployer(row,name))).map(row=>row.name).slice(0,60);
    if(!query) await guarded(generation,[db.runtime],()=>db.runtime.put({id:'search:focus',kind:'search',turn,expiresAt:8.64e15}));
    const matches=(job,strictUnknown=false)=>matchesJobQuery(job,query)&&preferenceDecision(job,{...filters,strictUnknown}).eligible;
    const jobright=await recentJobrightLeads(matches);
    const jobrightHints=[...jobright.values()].map(({company,title,location})=>({company,title,location}));
    const leads = await claude.searchJobs({...preferences,focus,knownEmployers,...(query?{query}:{}),
      ...(targetEmployers.length?{targetEmployers}:{}),
      ...(jobrightHints.length?{jobrightHints}:{}),freshnessHours:config.preferences.freshnessHours});
    if(jobright.size) await guarded(generation,[db.jobs],async()=>{
      for(const job of jobright.values()) {
        if(job.id) await db.jobs.update(job.id,{jobrightTriedAt:Date.now()});
      }
    });
    const offBoard=[];
    let directChecks=0;
    // Leads are verified through the employer's own ATS API; unverifiable leads are dropped and their boards are added automatically (spec 3.3).
    let count=0;
    const snapshots=new Map(), leadBoards=new Map(), jobrightBoards=new Map(), checkedPostings=new Set();
    for (const lead of leads) {
      await checkMode(generation,task.signal);
      const key=jobrightMatchKey(lead);
      const fromJobright=jobright.has(key);
      const identity = postingIdentity(lead.url);
      const fallback=routedEmployer(lead.company);
      const official=officialPosting(lead.url);
      if(fallback&&official?.company!==fallback) continue;
      // A posting outside the supported boards is read later by Claude before it is shown.
      if (!identity) {
        if (official) {
          if (manualOfficialPosting(official) || checkedPostings.has(official.key) || !matches(lead) || directChecks>=3 ||
            !await chrome.permissions.contains({origins:[pattern(official.url)]})) continue;
          checkedPostings.add(official.key);
          directChecks++;
          try {
            const item=await readOfficialCareerPosting(official.url,generation,task.signal);
            if(!matches(item,filters.strictUnknown)||fallback&&normalized(item.title)!==normalized(lead.title)||fromJobright&&key!==jobrightMatchKey(item)||
              freshness({...item,active:true},filters.freshnessHours)==='older') continue;
            const result=await storeOfficialCareerPosting(item,{generation,lead,query,supplemental:!!fallback,
              attribution:fromJobright?'Jobright':'Official career page'});
            if(result?.verified) count++;
          } catch(error) { if(task.signal.aborted||/Automatic work stopped/.test(error.message)) throw error; }
        } else if (matches(lead)) offBoard.push(fromJobright?{...lead,jobrightMatch:key,jobrightListedAt:jobright.get(key).listedAt}:lead);
        continue;
      }
      const {source}=identity;
      if (!fromJobright&&BOARD_PROVIDERS.has(source.provider) && !leadBoards.has(source.id) &&
        matches(lead))
        leadBoards.set(source.id,{...source,name:lead.company||source.name});
      if (!await chrome.permissions.contains({origins:[pattern(source.endpoint)]})) continue;
      let item;
      try {
        // Workday and SmartRecruiters boards can hold thousands of jobs: read the one posting instead of the whole board.
        if (source.provider==='workday') {
          const fetcher=scopedFetch(generation,task.signal,source.origin);
          await respectWorkdayRobots({...source,permitted:true},fetcher,task.signal);
          item=await workdayPosting(identity,lead,fetcher,task.signal);
        }
        else if (source.provider==='smartrecruiters') item = await smartPostingOf(identity,scopedFetch(generation,task.signal,source.origin),task.signal);
        else if (source.provider==='oracle') {
          const fetcher=scopedFetch(generation,task.signal,source.origin);
          await respectWorkdayRobots(source,fetcher,task.signal);
          item=await oraclePostingOf(identity,fetcher,task.signal);
        }
        else if (source.provider==='jibe') item = await jibePostingOf(identity,scopedFetch(generation,task.signal,source.origin),task.signal);
        else {
          if (!snapshots.has(source.id)) snapshots.set(source.id,await collect({...source,name:lead.company||source.name},{fetcher:scopedFetch(generation,task.signal,source.origin)}));
          item = snapshots.get(source.id).items?.find(row=>row.keys.includes(identity.key));
        }
      } catch (error) { if (task.signal.aborted) throw error; if (!['workday','smartrecruiters','oracle','jibe'].includes(source.provider)) snapshots.set(source.id,{items:[]}); }
      if (!item) continue;
      if(fromJobright) {
        if(key!==jobrightMatchKey(item)||!matches(item)) continue;
        if(BOARD_PROVIDERS.has(source.provider)) jobrightBoards.set(source.id,{...source,name:item.company||lead.company,addedBy:'Jobright'});
      }
      const {jd, ...listing} = item;
      const added = await guarded(generation,[db.jobs],async()=>{
        if (await findJob(listing.keys,[listing.url])) return false;
        const job = {...listing,id:uid(),urls:[listing.url],firstSeenAt:nowISO(),sourceIds:[],members:{},active:true,official:true,lead:true,verifiedAt:nowISO(),
          attribution:fromJobright?'Jobright':'Claude search'};
        const age=freshness(job,filters.freshnessHours);
        if (!matches(job,filters.strictUnknown)||age==='older') return false;
        await db.jobs.add(job);
        return true;
      });
      if (added) count++;
    }
    const candidates=[...jobrightBoards.values(),...[...leadBoards.values()].filter(board=>!jobrightBoards.has(board.id))];
    const boards=await autoAddBoards(candidates,generation,task.signal,'Claude search',snapshots);
    return {verified:count+local.verified,pending:await queueOffBoardLeads(offBoard,generation,query),
      boards:boards+local.boards+await boardsForCompanies(offBoard.filter(lead=>!lead.jobrightMatch),generation,task.signal)};
  } finally { task.done(); await release('run:search',lock); }
}

// The bundled directory ships in the extension; it is merged once per build of it.
// A manual query reads a small number of relevant public boards without depending on an AI key.
async function searchOfficialBoards(query,config,generation,signal) {
  await ensureDirectory(generation).catch(()=>{});
  const filters=queryPreferences(config.preferences);
  const matches=job=>job.official && matchesJobQuery(job,query) && preferenceDecision(job,filters).eligible &&
    freshness({...job,active:true},filters.freshnessHours)!=='older';
  const [entries,tracked]=await Promise.all([db.directory.toArray(),db.sources.toArray()]);
  const seeds=ADDITIONAL_COMPANY_BOARDS;
  const ranked=new Map();
  for(const entry of [...seeds,...entries,...tracked.filter(row=>BOARD_PROVIDERS.has(row.provider)||officialEmployerFeed(row))]) {
    if(ranked.has(entry.id)) continue;
    const company=matchesJobQuery({company:entry.name},query);
    const role=entry.titles?.some(title=>matchesJobQuery({title},query));
    if(company||role) ranked.set(entry.id,{entry,rank:company?0:1});
  }
  let verified=0, boards=0, attempts=0;
  for(const {entry} of [...ranked.values()].sort((a,b)=>a.rank-b.rank)) {
    if(attempts>=4) break;
    const saved=await db.sources.get(entry.id);
    if(saved?.enabled===false||await removedBoard(entry.id)) continue;
    const source=saved??{...detectSource(entry.url),name:entry.name,permitted:entry.provider==='workday'};
    if(!await claim('run:query-board:'+source.id,'lease',10*60_000,generation)) continue;
    const lock=await claim('run:source:'+source.id,'lease',120_000,generation);
    if(!lock) continue;
    attempts++;
    try {
      const fetcher=scopedFetch(generation,signal,source.origin);
      await respectWorkdayRobots(source,fetcher,signal);
      const started=nowISO();
      const paged=['workday','smartrecruiters','oracle','jibe'].includes(source.provider);
      const read=await collect(source,{fetcher,signal,full:!paged,quick:paged});
      if(!read.items?.some(matches)) continue;
      if(!saved) boards+=await addSources([{...source,auto:true,addedBy:'Discover search'}],generation)??0;
      const rows=await saveSnapshot(source,read,generation,started,matches);
      if(rows?.length) {
        verified+=rows.filter(({job})=>job.active&&!job.hidden&&matches(job)).length;
        await queueCandidates(rows,source,config,generation);
      }
    } catch(error) {
      if(signal?.aborted||/Automatic work stopped/.test(error.message)) throw error;
    } finally { await release('run:source:'+source.id,lock); }
  }
  return {verified,boards};
}
const bundledDirectory=async()=>{
  const directory=await (await fetch(chrome.runtime.getURL('directory.json'))).json();
  const known=new Set(directory.boards?.map(row=>row.u.toLowerCase()));
  const additional=Array.isArray(directory.boards) ? ADDITIONAL_COMPANY_BOARDS.filter(row=>!known.has(row.url.toLowerCase())) : [];
  return additional.length ? {...directory,built:directory.built+'+company-boards-'+CATALOG_VERSION,
    boards:[...directory.boards,...additional.map(({url,name,titles})=>({u:url,n:name,t:titles}))]} : directory;
};
export async function ensureDirectory(generation,load=bundledDirectory) {
  if(!await claim('run:directory-seed','lease',3_600_000,generation)) return 0;
  return seedDirectory(generation,load);
}
// Look at a few due directory boards per tick, one at a time in a lane of their own beside the source checks (Workday
// looks still count toward Workday's limit of two at once). A board listing a recent job becomes a source.
const SWEEP_PER_TICK=8, DIRECTORY_DAILY_LIMIT=40, RECENT_MS=DISCOVERY_HOURS*3_600_000;
const recentEnough=(item,now)=>{const date=item.postedAt||item.ageFloor||item.listedAt;return !date||Date.parse(date)>=now-RECENT_MS;};
export async function sweepDirectory(config,generation) {
  const lease=await claim('run:sweep','lease',5*60_000,generation);
  if(!lease) return 0;
  const restKey=entry=>entry.provider==='workday'?new URL(entry.url).hostname:entry.provider;
  const resting=new Set((await db.runtime.where('kind').equals('pause').filter(row=>row.expiresAt>Date.now()).toArray()).map(row=>row.key??row.provider));
  const coolingHosts=new Set((await db.runtime.where('kind').equals('host-pause').filter(row=>row.expiresAt>Date.now()).toArray()).map(row=>row.host));
  const cooling=entry=>{
    if(!coolingHosts.size) return false;
    try {return coolingHosts.has(hostOf(detectSource(entry.url).endpoint));} catch {return false;}
  };
  const paused=new Set();
  let looked=0, added=0;
  const settle=(id,update)=>guarded(generation,[db.directory],()=>db.directory.update(id,update));
  try {
    const now=Date.now();
    const cutoff=now-86_400_000;
    let recentAdded=await db.sources.filter(row=>{
      if(!row.enabled||row.addedBy!=='Directory') return false;
      const addedAt=Date.parse(row.addedAt);
      return addedAt>cutoff&&addedAt<=now;
    }).count();
    // The next due board is chosen one at a time, leaving out resting platforms and Workday while its two slots are
    // busy, so a run of due Workday boards cannot hold up the others.
    const handled=new Set();
    while(looked<SWEEP_PER_TICK&&recentAdded<DIRECTORY_DAILY_LIMIT) {
      const skip=new Set([...paused,...(checking.workday>=WORKDAY_PARALLEL?['workday']:[])]);
      const entry=await db.directory.where('nextAt').belowOrEqual(now)
        .filter(row=>!skip.has(row.provider)&&!resting.has(restKey(row))&&!handled.has(row.id)&&!cooling(row)).first();
      if(!entry) break;
      handled.add(entry.id);
      const workday=entry.provider==='workday';
      let source;
      try { source={...detectSource(entry.url),name:entry.name||undefined,permitted:workday,etag:entry.etag,modified:entry.modified,lastFullAt:entry.lastFullAt}; }
      catch { await guarded(generation,[db.directory],()=>db.directory.delete(entry.id));continue; }
      if(await db.sources.get(source.id)) {await settle(entry.id,{state:'tracked',nextAt:now+30*86_400_000});continue;}
      if(await removedBoard(source.id)) {await settle(entry.id,{state:'removed',nextAt:now+30*86_400_000});continue;}
      looked++;if(workday) checking.workday++;
      try {
        const fetcher=scopedFetch(generation,null,source.origin);
        await respectWorkdayRobots(source,fetcher);
        const started=nowISO();
        const read=await collect(source,{fetcher,quick:true});
        const next=now+Math.round(sweepEvery(entry.provider)*(.9+Math.random()*.2));
        const sweptAt=nowISO();
        if(read.unchanged) {
          await settle(entry.id,{sweptAt,nextAt:Math.min(next,conditionalReadUntil(source)),failures:0,error:null});
          continue;
        }
        const fits=read.items.filter(item=>recentEnough(item,now));
        const titles=[...new Set(read.items.map(item=>item.title))].slice(0,5);
        if(fits.length) {
          const matchedAt=fits.map(item=>item.postedAt||item.ageFloor||item.listedAt).filter(Boolean).sort().at(-1)??nowISO();
          const addedNow=await addSources([{...source,etag:undefined,modified:undefined,name:entry.name||read.items[0]?.company||source.name,auto:true,addedBy:'Directory',matchedAt}],generation)??0;
          added+=addedNow;
          if(addedNow) {
            if((await db.sources.get(source.id))?.enabled) recentAdded++;
            const rows=await saveSnapshot(source,read,generation,started);
            if(rows?.length) await queueCandidates(rows,source,config,generation);
          }
          await settle(entry.id,{state:'tracked',matchedAt,titles,sweptAt:nowISO(),nextAt:now+30*86_400_000,failures:0,error:null,etag:null,modified:null});
        } else {
          const validators=read.partial?{}:{lastFullAt:sweptAt,etag:read.etag,modified:read.modified};
          const nextAt=validators.etag||validators.modified?Math.min(next,conditionalReadUntil(validators)):next;
          await settle(entry.id,{titles:titles.length?titles:entry.titles,sweptAt,nextAt,...validators,failures:0,error:null});
        }
      } catch(error) {
        if(/Automatic work stopped/.test(error.message)) throw error;
        // A rate limit or outage pauses that platform for this run and comes back within the hour; a board that is gone
        // or disallows checks is looked at again in 30 days, anything else tomorrow.
        const transient=error.status===429||error.status>=500||['TypeError','TimeoutError'].includes(error.name);
        const gone=[404,410].includes(error.status)||workday&&error.status===422||!!error.robots;
        const retryAt=error.status===429?(error.retryAt??await hostRetryAt(source.endpoint)):0;
        if(transient) {
          paused.add(entry.provider);
        }
        await settle(entry.id,{failures:(entry.failures??0)+1,error:String(error.message).slice(0,140),...(gone?{state:'gone'}:{}),
          nextAt:transient?Math.max(Date.now()+1000,retryAt||now+3_600_000):now+(gone?30*86_400_000:86_400_000)});
      } finally {if(workday) checking.workday--;}
    }
    return added;
  } finally {await release('run:sweep',lease);}
}

// Jobs Discover shows that no tracked official board decides (they came from a list or a search), and tracked
// jobs that no read of their board covers, are checked at their own posting endpoint: shown jobs every 2 hours, tracked
// ones daily, a few per run. A posting the board no longer has closes the job; the closing check counts as
// the official board (POSTING_CHECK), so a list that still carries the job cannot reopen it (spec 3.2).
export const POSTING_CHECK='posting-check';
const SHOWN_CHECK_MS=2*3_600_000, KEPT_CHECK_MS=86_400_000, CHECKS_PER_RUN=8;
async function readOfficialCareerPosting(url,generation,signal,{fetcher,usOnly=true}={}) {
  const observedAt=nowISO();
  const identity=officialPosting(url);
  if(!identity) throw new Error('Enter a supported employer’s individual job URL.');
  if(manualOfficialPosting(identity)) throw new Error('Automatic verification is unavailable for this employer.');
  const source=detectSource(identity.url);
  fetcher??=scopedFetch(generation,signal,source.origin);
  const jibe=source.provider==='jibe';
  if(!jibe&&identity.company!=='Goldman Sachs') await respectCareerRobots(source,fetcher,signal);
  const items=jibe?[await jibePostingOf(postingIdentity(identity.url),fetcher,signal)]:
    (await collect({...source,name:''},{fetcher,signal})).items;
  const item=items?.find(row=>{
    const canonical=officialPosting(row.url);
    return row.official && row.jd && canonical?.key===identity.key &&
      new URL(row.url).origin===source.origin && officialEmployerMatches(identity,row.company);
  });
  if(!item || usOnly&&usStatus(item)!=='us')
    throw Object.assign(new SourceError('The official page did not confirm an open '+(usOnly?'U.S. ':'')+'posting.'),{unconfirmedPosting:true});
  // A calendar date has no publication hour. Bound it across time zones without synthesizing a timestamp.
  const date=/^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/.exec(item.dateEvidence?.date??'')?.[1];
  const day=Date.parse(date);
  const calendar=Number.isFinite(day)&&new Date(day).toISOString().startsWith(date)&&day<=Date.now()+14*3_600_000;
  return {...item,company:identity.company,url:officialPosting(item.url).url,identity,observedAt,
    ...(calendar?{dateEvidence:{...item.dateEvidence,date,precision:'day',earliest:new Date(day-14*3_600_000).toISOString()},
      ageFloor:earliest(item.ageFloor,new Date(day+36*3_600_000).toISOString())}:{})};
}

async function storeOfficialCareerPosting(item,{generation,lead,query,attribution,index,dateEvidence,ageFloor,detectedAfter,supplemental,manual=false}={}) {
  const {identity,observedAt,...facts}=item;
  const at=nowISO();
  const providedDescription=facts.jd.slice(0,JOB_DESCRIPTION_LIMIT);
  const providedHash=await hash(normalized(providedDescription));
  return guarded(generation,[db.jobs,db.applications,...(index?[db.sources]:[])],async()=>{
    if(index && !(await db.sources.get(index.id))?.enabled) return null;
    const keys=[...new Set([identity.key,...facts.keys])];
    const urls=[...new Set([facts.url,identity.url,lead?.url].filter(Boolean))];
    const current=await findJob(keys,urls);
    if(lead?.id && current?.id!==lead.id) return null;
    if(!manual&&usStatus(facts)==='non-us'&&!await isKeptJob(current)) return null;
    if(current?.checkedAt>observedAt)
      return {id:current.id,added:false,verified:false};
    const previous=current?.members?.[POSTING_CHECK];
    const members={...current?.members,[POSTING_CHECK]:{active:true,official:true,key:identity.key,firstSeenAt:previous?.firstSeenAt??at}};
    const hadOfficial=!!current?.official||Object.values(current?.members??{}).some(member=>member.official);
    const jd=providedDescription||current?.jd||'';
    const jdHash=providedDescription?providedHash:current?.jdHash??providedHash;
    const min=experienceRequirement(jd);
    const consistent=current?.jdHash===jdHash;
    const job={
      ...current,...facts,...(manual?{manual:true}:{}),id:current?.id??uid(),key:identity.key,keys:[...new Set([...(current?.keys??[]),...keys])],
      urls:[...new Set([...(current?.urls??[]),...urls])],requisition:identity.id,
      firstSeenAt:current?.firstSeenAt??at,active:true,official:true,lead:true,closedAt:null,identityReview:false,pendingRead:false,
      members,sourceIds:Object.keys(members),verifiedBy:'Official career page',verifiedAt:at,checkedAt:at,
      jd,jdHash,jdAt:at,seniority:levelOf(facts.title,jd)||null,salary:facts.salary??null,location:facts.location||null,
      locationDetails:facts.locationDetails||null,workMode:facts.workMode||null,employmentType:facts.employmentType||null,
      match:consistent?current.match:null,matchKey:consistent?current.matchKey:null,
      minYears:min?.years??null,experienceEvidence:min?.text??null,screeningVersion:SCREENING_VERSION,
      sponsorship:sponsorshipEvidence(jd,facts.url,current?.userVisaEvidence),
      listedAt:null,lastAbsentAt:hadOfficial?current.lastAbsentAt:!current?detectedAfter??null:null,validThrough:facts.validThrough??null,
      postedAt:hadOfficial&&current.postedAt||facts.postedAt,
      dateEvidence:hadOfficial&&current.dateEvidence||facts.dateEvidence||dateEvidence||null,
      ageFloor:earliest(hadOfficial&&current.ageFloor,hadOfficial&&current.postedAt,facts.ageFloor,facts.postedAt,ageFloor),
      ...(index&&(!hadOfficial||current.careerIndexId)?{careerIndexId:index.id}:{}),
      ...(supplemental&&!hadOfficial?{supplemental:true}:{}),
      ...(query?{searchQuery:query}:{}),attribution:current?.attribution??attribution??'Official career page'
    };
    await db.jobs.put(job);
    return {id:job.id,added:!current,verified:!current?.official};
  });
}

export async function importOfficialCareerPosting(url) {
  return storeOfficialCareerPosting(await readOfficialCareerPosting(url,null,null,{usOnly:false}),{manual:true});
}

const CAREER_INDEX_MEMORY=7*86_400_000;
async function monitorCareerIndex(source,index,fetcher,generation,signal,startedAt) {
  fetcher=careerIndexFetch(index,fetcher);
  const leads=await readCareerIndex(index,fetcher,signal);
  const previous=source.indexSeen??{}, now=Date.parse(startedAt);
  const since=Date.parse(source.lastCompleteAt??'');
  const continuous=!source.error&&generation!=null&&now-since<=checkMinutes(source)*90_000;
  // A sitemap update can be an edit. Only use Google's date-sorted first page for new observations.
  const frontier=continuous&&index.name==='Google'?leads.findIndex(lead=>lead.key===source.indexHead):-1;
  const pending=new Set(continuous?source.indexNew??[]:[]);
  leads.slice(0,Math.max(0,frontier)).filter(lead=>!previous[lead.id]).forEach(lead=>pending.add(lead.id));
  const seen=Object.fromEntries(Object.entries(previous).filter(([,at])=>at>now-CAREER_INDEX_MEMORY));
  let confirmed=source.indexConfirmed??false, verified=0, readable=0;
  const queue=leads.filter(lead=>!seen[lead.id]);
  for(const lead of queue.slice(0,6)) {
    let item;
    try {
      item=await readOfficialCareerPosting(lead.url,generation,signal,{fetcher,usOnly:false});
    } catch(error) {
      if(signal?.aborted || error.robots || error.robotsCheck || [401,403,429].includes(error.status) ||
        error.message==='Automatic work stopped.') throw error;
      // One slow posting page ends this scan after others answered; it stays queued for the next scan.
      if(error.name==='TimeoutError' && readable) break;
      if(transientError(error)) throw error;
    }
    if(item) {
      readable++;
      const day=index.name==='Amazon'&&/^[A-Za-z]+\s+\d{1,2}, \d{4}$/.test(lead.publishedDay??'')?
        Date.parse(lead.publishedDay+' UTC'):NaN;
      const published=Number.isFinite(day)&&day<=now+14*3_600_000;
      const dateEvidence=published?{date:new Date(day).toISOString().slice(0,10),kind:'Amazon Careers posting date',url:index.endpoint,
        earliest:new Date(day-14*3_600_000).toISOString()}:null;
      const stored=await storeOfficialCareerPosting(item,{generation,index,attribution:'Official career index',dateEvidence,
        ageFloor:published?new Date(day+36*3_600_000).toISOString():null,
        detectedAfter:pending.has(lead.id)?startedAt:null});
      if(stored) {
        confirmed=true;
        verified+=Number(stored.verified);
      }
    }
    seen[lead.id]=now;
    pending.delete(lead.id);
  }
  if(queue.length && !readable && queue.length<=6 && !confirmed)
    throw new SourceError('The official index returned links whose postings could not be verified.');
  await guarded(generation,[db.sources],async()=>{
    const current=await db.sources.get(source.id);
    if(!current?.enabled || current.endpoint!==source.endpoint) return;
    await db.sources.update(source.id,{
      indexSeen:Object.fromEntries(Object.entries(seen).sort((a,b)=>b[1]-a[1]).slice(0,800)),
      indexHead:leads[0].key,indexNew:leads.filter(lead=>pending.has(lead.id)).map(lead=>lead.id),indexConfirmed:confirmed,
      lastCompleteAt:startedAt,lastAttemptAt:startedAt,error:null,errorStatus:null,rateLimitedUntil:null,failures:0,failingSince:null,dormant:false,transient:false,
      consecutiveChecks:confirmed?Math.min(2,(source.error?0:source.consecutiveChecks??0)+Number(generation!=null)):0,
      nextAt:Date.now()+checkMinutes(source)*60_000
    });
  });
  return verified;
}

async function connectPermittedCareerIndexes(generation) {
  // Google permission can be granted for individual lead verification. Connect its index only through Sources.
  const automatic=CAREER_INDEXES.filter(source=>source.name==='Amazon');
  const existing=await db.sources.bulkGet(automatic.map(source=>source.id));
  const missing=automatic.filter((source,index)=>!existing[index]);
  const eligible=await Promise.all(missing.map(async source=>
    await chrome.permissions.contains({origins:[pattern(source.endpoint)]})?{...source,auto:true,addedBy:'Priority employers'}:null));
  const entries=eligible.filter(Boolean);
  if(entries.length) await addSources(entries,generation);
}

async function seedDefaultBoards(generation) {
  const id='default-discovery-boards', version=12;
  const previousVersion=(await db.runtime.get(id))?.version??0;
  if(previousVersion>=version) return;
  const employers=new Set(DISCOVERY_EMPLOYERS.map(row=>normalized(row.name)));
  const known=[...DISCOVERY_EMPLOYERS,...PRIORITY_BOARDS,...CATALOG.filter(row=>!row.optional&&!employers.has(normalized(row.name)))];
  const boards=[...new Map(known.filter(row=>BOARD_PROVIDERS.has(row.provider)||officialEmployerFeed(row)).reverse().map(row=>[row.id,row])).values()].reverse();
  const seeds=[...boards,...PUBLIC_CAREER_INDEXES];
  const permissions=await Promise.all(seeds.map(source=>chrome.permissions.contains({origins:[pattern(source.endpoint)]})));
  const granted=seeds.filter((_,i)=>permissions[i]).map(source=>({...source,auto:true,matchedAt:null,
    permitted:source.provider==='workday',addedBy:'Bundled discovery'}));
  for(const group of [granted.filter(row=>employers.has(normalized(row.name))),granted.filter(row=>!employers.has(normalized(row.name)))])
    for(let i=0;i<group.length;i+=SOURCE_BATCH_SIZE) await addSources(group.slice(i,i+SOURCE_BATCH_SIZE),generation);
  await guarded(generation,[db.sources,db.runtime],async()=>{
    // Repopulate older auto-added boards that used to store a title-filtered subset.
    if(previousVersion<3) {
      await db.sources.filter(source=>source.auto&&source.enabled&&BOARD_PROVIDERS.has(source.provider)&&!!source.lastCompleteAt)
        .modify(source=>{source.fullNext=true;});
    }
    if(previousVersion<8) {
      // Keep previously bundled boards that are still in the catalog even if permission was revoked.
      const seedIds=new Set(seeds.map(source=>source.id));
      await db.sources.filter(source=>source.addedBy==='Bundled discovery'&&!seedIds.has(source.id))
        .modify({enabled:false,retiredAt:nowISO()});
    }
    await db.runtime.put({id,kind:'directory',version});
  });
}

const LEAD_INTERVAL=3_600_000;

async function readPriorityLeads(generation,signal,now,lookbackHours) {
  const cutoff=now-lookbackHours*3_600_000;
  const groups=new Map(SUPPLEMENTAL_EMPLOYERS.map(company=>[company,new Map()]));
  const listLeads=new Map(LIST_LEAD_EMPLOYERS.map(company=>[company,new Set()]));
  const hints=new Map();
  const recent=[];
  const lists=CATALOG.filter(source=>isLeadList(source.id));
  const reads=await Promise.allSettled(lists.map(async source=>{
    const current=await db.sources.get(source.id);
    if(await removedBoard(source.id)||current?.enabled===false) return;
    const startedAt=nowISO();
    const read=await collect(source,{fetcher:scopedFetch(generation,signal,source.origin),signal});
    let hasListLeads=false;
    for(const row of read.items) {
      if(usStatus(row)==='non-us') continue;
      const listCompany=listLeadEmployer(row.company);
      const posting=officialPosting(row.url);
      if(listCompany&&(!row.listedAt||Date.parse(row.listedAt)>=cutoff)) {
        listLeads.get(listCompany).add(posting?.key??postingIdentity(row.url)?.key??row.url);
        hasListLeads=true;
      }
      if(!row.listedAt||Date.parse(row.listedAt)<cutoff) continue;
      if(!listCompany&&postingIdentity(row.url)) recent.push({job:row});
      const company=listCompany??supplementalEmployer(row.company);
      if(!company) continue;
      if(posting?.company===company) {
        const group=groups.get(company);
        const prior=group.get(posting.key);
        if(!prior||prior.listedAt<row.listedAt) group.set(posting.key,{posting,listedAt:row.listedAt,attribution:row.attribution??source.name,title:row.title,location:row.location});
      } else if(jobrightPosting(row.url)&&!manualOfficialPosting({company})&&(!listCompany||!routedEmployer(company))) {
        const key=jobrightMatchKey(row), prior=hints.get(key);
        if(key&&(!prior||prior.listedAt<row.listedAt)) {
          const {title,location,listedAt,seniority}=row;
          hints.set(key,{company,title,location,listedAt,seniority});
        }
      }
    }
    // Use the normal source membership and closure rules when a public list supplies these employers.
    if(!current&&hasListLeads&&await addSources([{...source,auto:true,addedBy:'Employer job leads'}],generation))
      await saveSnapshot(source,read,generation,startedAt);
  }));
  const failures=reads.filter(read=>read.status==='rejected');
  if(failures.length===reads.length) throw failures[0].reason;
  const {entries,due}=directoryFrom(recent.sort((a,b)=>b.job.listedAt.localeCompare(a.job.listedAt)).slice(0,160),now);
  await mergeDirectory(entries,generation,{due,now});
  return {
    groups,listLeads,readErrors:failures.length,
    hints:[...hints.values()].sort((a,b)=>b.listedAt.localeCompare(a.listedAt))
  };
}

async function verifyPriorityLeads(leads,origins,readErrors,generation,signal,now) {
  const fetchers=new Map(origins.map(origin=>[origin,careerIndexFetch({origin},scopedFetch(generation,signal,origin))]));
  let checked=0, verified=0, known=0, lastError;
  for(const lead of leads.sort((a,b)=>b.listedAt.localeCompare(a.listedAt))) {
    const {posting}=lead;
    const fetcher=fetchers.get(new URL(posting.url).origin);
    if(!fetcher) continue;
    const existing=await findJob([posting.key],[posting.url]);
    if(existing?.members?.[POSTING_CHECK]?.official||existing?.official) {
      if(existing.active) known++;
      continue;
    }
    const id='priority-lead:'+posting.key;
    if((await db.runtime.get(id))?.expiresAt>now) continue;
    if(checked>=6) break;
    checked++;
    let retry=false;
    try {
      const item=await readOfficialCareerPosting(posting.url,generation,signal,{fetcher});
      // The official page owns the title, date and screening facts. The list supplies the posting link.
      verified+=Number(!!(await storeOfficialCareerPosting(item,{generation,attribution:lead.attribution,supplemental:true}))?.verified);
    } catch(error) {
      if(signal?.aborted||error.robots||error.robotsCheck||[401,403,429].includes(error.status)) throw error;
      if(!error.unconfirmedPosting&&![404,410].includes(error.status)) {lastError=error;retry=true;}
    }
    await guarded(generation,[db.runtime],()=>db.runtime.put({id,kind:'priority-lead',expiresAt:now+(retry?LEAD_INTERVAL:86_400_000)}));
  }
  if(lastError&&!verified&&!known) throw lastError;
  return {candidates:leads.length,verified,confirmed:verified+known,readErrors};
}

async function monitorPriorityLeads(generation,now) {
  const lookbackHours=DISCOVERY_HOURS;
  const prior=await db.runtime.get(PRIORITY_LEAD_SCAN);
  const expanded=lookbackHours>(prior?.lookbackHours??168);
  const sources=await db.sources.filter(source=>source.enabled&&!source.error&&!source.dormant&&source.consecutiveChecks>=2).toArray();
  const direct=new Set(sources.map(priorityEmployer));
  const records=await db.runtime.bulkGet(SUPPLEMENTAL_EMPLOYERS.map(leadHealthId));
  const due=[];
  for(const [i,company] of SUPPLEMENTAL_EMPLOYERS.entries()) {
    const id=leadHealthId(company), health=records[i];
    const origins=!direct.has(company)&&!manualOfficialPosting({company})?await permittedPostingOrigins(company):[];
    if(!origins.length) {
      if(health) await guarded(generation,[db.runtime],()=>db.runtime.delete(id));
    } else if(expanded||!health?.nextAt||health.nextAt<=now) due.push({id,company,origins});
  }
  if(!due.length&&!expanded&&prior?.expiresAt>now) return;
  const lock='run:priority-leads';
  const lease=await claim(lock,'lease',5*60_000,generation);
  if(!lease) return;
  const run=cancellationSignal(null,generation,lock);
  try {
    const signal=AbortSignal.any([run.signal,AbortSignal.timeout(120_000)]);
    let scan;
    try {
      scan=await readPriorityLeads(generation,signal,now,lookbackHours);
    } catch(error) {
      await guarded(generation,[db.runtime],()=>db.runtime.put({id:PRIORITY_LEAD_SCAN,kind:'lead-scan',hints:[],counts:prior?.counts??{},lookbackHours,
        expiresAt:now+LEAD_INTERVAL,error:String(error.message??error).slice(0,220)}));
      await Promise.all(due.map(({id})=>serviceAttempt(id,()=>{throw error;},generation,LEAD_INTERVAL)));
      return;
    }
    const counts=Object.fromEntries([...scan.groups].map(([company,group])=>[company,group.size]));
    for(const [company,leads] of scan.listLeads) counts[company]=leads.size;
    await guarded(generation,[db.runtime],()=>db.runtime.put({id:PRIORITY_LEAD_SCAN,kind:'lead-scan',hints:scan.hints.slice(0,30),counts,lookbackHours,
      expiresAt:now+LEAD_INTERVAL}));
    await Promise.all(due.map(({id,company,origins})=>serviceAttempt(id,
      ()=>verifyPriorityLeads([...scan.groups.get(company).values()],origins,scan.readErrors,generation,signal,now),
      generation,LEAD_INTERVAL)));
  } finally {run.done();await release(lock,lease);}
}

// Off-ATS list links are checked only on origins already granted by the user, using the site's own JobPosting.
async function verifyListCareerPages(config,generation,now,covered) {
  const jobs=(await db.jobs.filter(job=>{
    if(!job.active||job.hidden) return false;
    const identity=officialPosting(job.url), listCompany=listLeadEmployer(job.company);
    if(listCompany&&identity?.company!==listCompany) return false;
    return (unverifiedListJob(job)||job.verifiedBy==='Official career page'||job.pendingRead&&identity)&&
      publicUrl(job.url)&&hasJobPath(job.url)&&!postingIdentity(job.url)&&!covered(job)&&!manualOfficialPosting(identity)&&
      !(Date.parse(job.checkedAt)>=now-KEPT_CHECK_MS)&&
      preferenceDecision(job,{...config.preferences,strictUnknown:false}).eligible;
  }).toArray())
    .sort((a,b)=>(b.listedAt||b.firstSeenAt||'').localeCompare(a.listedAt||a.firstSeenAt||'')).slice(0,16);
  let checked=0, closed=0;
  for(const job of jobs) {
    if(checked>=3) break;
    const identity=officialPosting(job.url);
    const priority=supplementalEmployer(job.company);
    if(priority&&identity?.company!==priority) continue;
    let source;
    try { source=detectSource(job.url); } catch { continue; }
    if(source.provider!=='careers'||!await chrome.permissions.contains({origins:[pattern(source.endpoint)]})) continue;
    checked++;
    let item, gone=false;
    try {
      if(identity) {
        item=await readOfficialCareerPosting(job.url,generation,null,{usOnly:false});
        if(officialEmployerMatches(identity,job.company)&&(job.official||normalized(item.title)===normalized(job.title))) {
          await storeOfficialCareerPosting(item,{generation,lead:job});
          continue;
        }
        item=null;
      } else {
        const fetcher=scopedFetch(generation,null,source.origin);
        await respectCareerRobots(source,fetcher);
        const read=await collect({...source,name:''},{fetcher});
        item=read.items?.find(row=>row.official&&row.jd&&row.url===job.url&&normalized(row.company)===normalized(job.company)&&
          (!!job.official||normalized(row.title)===normalized(job.title)));
      }
    } catch(error) {
      if(/Automatic work stopped/.test(error.message)) throw error;
      gone=!error.robotsCheck&&[404,410].includes(error.status);
    }
    const jd=item?.jd?.slice(0,JOB_DESCRIPTION_LIMIT);
    const jdHash=jd?await hash(normalized(jd)):null;
    await guarded(generation,[db.jobs,db.applications],async()=>{
      const latest=await db.jobs.get(job.id);
      if(!latest?.active||latest.url!==job.url||latest.official!==job.official||latest.checkedAt!==job.checkedAt) return;
      const at=nowISO(), prior=latest.members?.[POSTING_CHECK];
      if(item&&usStatus(item)==='non-us'&&!await isKeptJob(latest)) return;
      if(!item&&(!gone||!prior)) return db.jobs.update(job.id,{checkedAt:at});
      const members={...latest.members,[POSTING_CHECK]:{active:!!item,official:true,key:item?.key??prior.key,firstSeenAt:prior?.firstSeenAt??at}};
      const sourceIds=Object.keys(members);
      if(!item) {
        closed++;
        return db.jobs.update(job.id,{members,sourceIds,checkedAt:at,active:false,official:false,closedAt:at});
      }
      const min=experienceRequirement(jd);
      return db.jobs.update(job.id,{members,sourceIds,official:true,lead:true,verifiedBy:'Official career page',verifiedAt:at,checkedAt:at,
        title:item.title,company:item.company,location:item.location||null,locationDetails:item.locationDetails||null,locationCertain:item.locationCertain,
        countries:item.countries??[],seniority:levelOf(item.title,jd)||null,employmentType:item.employmentType||null,workMode:item.workMode||null,
        jd,jdHash,jdAt:at,match:jdHash===latest.jdHash?latest.match:null,matchKey:jdHash===latest.jdHash?latest.matchKey:null,
        salary:item.salary??null,sponsorship:sponsorshipEvidence(jd,job.url,latest.userVisaEvidence),screeningVersion:SCREENING_VERSION,
        minYears:min?.years??null,experienceEvidence:min?.text??null,
        listedAt:null,validThrough:item.validThrough??null,postedAt:prior&&latest.postedAt||item.postedAt,ageFloor:earliest(prior&&latest.ageFloor,item.postedAt),
        dateEvidence:prior&&latest.dateEvidence||item.dateEvidence,lastAbsentAt:null,pendingRead:false});
    });
  }
  return closed;
}
export async function verifyPostings(config,generation) {
  if(!await claim('run:verify','lease',10*60_000,generation)) return 0;
  const now=Date.now(), loose={...config.preferences,strictUnknown:false};
  const kept=new Set((await db.applications.toArray()).map(app=>app.jobId));
  const sources=new Map((await db.sources.toArray()).map(row=>[row.id,row]));
  // A tracked board decides a job it lists: always after a full read, and inside the window after a read back to it.
  const covered=job=>Object.entries(job.members??{}).some(([id,member])=>{
    const source=sources.get(id);
    return member.official&&member.active&&source?.enabled&&(!source.windowSince||listedSince(job,source.windowSince));
  });
  const due=(await db.jobs.filter(job=>{
    if(!job.active||job.hidden||unverifiedListJob(job)||covered(job)) return false;
    const keep=kept.has(job.id);
    if(now-Date.parse(job.checkedAt??'')<(keep?KEPT_CHECK_MS:SHOWN_CHECK_MS)) return false;
    if(!keep&&(freshness(job,config.preferences.freshnessHours,now)==='older'||!preferenceDecision(job,loose).eligible)) return false;
    return !!postingIdentity(job.url);
  }).toArray()).slice(0,CHECKS_PER_RUN);
  const boards=new Map();
  let closed=0;
  for(const job of due) {
    const identity=postingIdentity(job.url);
    let open=null;
    try {
      const fetcher=scopedFetch(generation,null,identity.source.origin);
      await respectWorkdayRobots({...identity.source,permitted:true},fetcher);
      open=await postingOpen(identity,job.url,fetcher,{boards});
    } catch(error) { if(/Automatic work stopped/.test(error.message)) throw error; }
    await guarded(generation,[db.jobs],async()=>{
      const latest=await db.jobs.get(job.id), at=nowISO();
      if(!latest?.active) return;
      if(open!==false) return db.jobs.update(job.id,{checkedAt:at});
      const members=Object.fromEntries(Object.entries(latest.members??{}).map(([id,member])=>[id,member.official?{...member,active:false}:member]));
      members[POSTING_CHECK]={active:false,official:true,key:identity.key,firstSeenAt:at};
      await db.jobs.update(job.id,{members,sourceIds:Object.keys(members),active:false,official:false,closedAt:at,checkedAt:at});
      closed++;
    });
  }
  return closed+await verifyListCareerPages(config,generation,now,covered);
}

export async function reviewStoredMail() {
  const config=await settings();
  if (config.mode!=='Active') return relinkMail();
  const run=cancellationSignal(null,config.generation,'gmail');
  try {
    const ai=await claudeFor(config,config.generation,run.signal).catch(()=>null);
    return await relinkMail(config.generation,{ai,signal:run.signal});
  } finally { run.done(); }
}
export async function runMail({generation,op}={}) {
  const run = cancellationSignal(op,generation,'gmail');
  const config = await settings();
  try {
    const ai = await claudeFor(config,generation,run.signal);
    return await syncMail({config,generation,signal:run.signal,notify:notifyUrgent,ai});
  } finally { run.done(); }
}

async function serviceAttempt(id,fn,generation,interval) {
  const at = nowISO();
  const previous=await db.runtime.get(id);
  await guarded(generation,[db.runtime],()=>db.runtime.put({id,kind:'health',attemptAt:at,successAt:previous?.successAt,nextAt:Date.now()+interval,running:true}));
  try {
    const result = await fn();
    await guarded(generation,[db.runtime],()=>db.runtime.put({id,kind:'health',attemptAt:at,successAt:nowISO(),nextAt:Date.now()+(result?.hasMore ? 60_000 : interval),result}));
    return {result};
  } catch(error) {
    // failingSince is when checks started failing, so a long outage can be told apart from one bad attempt.
    await guarded(generation,[db.runtime],()=>db.runtime.put({id,kind:'health',attemptAt:at,successAt:previous?.successAt,failingSince:previous?.error?previous.failingSince??at:at,
      error:String(error.message??error).slice(0,350),nextAt:Date.now()+interval}));
    if (generation == null) throw error;
  }
}
export async function recordManualMail(op) {
  return serviceAttempt('health:gmail',()=>runMail({op}),null,300_000);
}
async function reportSchedulerError(error) {
  const state = await settings();
  await guarded(state.generation,[db.runtime],()=>db.runtime.put({id:'health:scheduler',kind:'health',at:nowISO(),error:String(error.message ?? error).slice(0,250)}));
}
export async function arm() {
  const config = await settings();
  if (config.mode !== 'Active') return chrome.alarms.clear(ALARM);
  if (!await chrome.alarms.get(ALARM)) await chrome.alarms.create(ALARM,{periodInMinutes:.5});
  if ((await settings()).mode!=='Active') await chrome.alarms.clear(ALARM);
}

async function claimSlot(key,generation) {
  return guarded(generation,[db.runtime],async()=>{
    if (await db.runtime.get(key)) return false;
    await db.runtime.add({id:key,kind:'slot',at:nowISO(),expiresAt:Date.now()+2*86400000});
    return true;
  });
}

async function observeMissedSlots(config,generation,now) {
  if (!config.slots.length || !(await chrome.storage.local.get('claudeKey')).claudeKey) return;
  const current=new Date(now);
  const {day}=localSlot(current,[]);
  await guarded(generation,[db.runtime],async()=>{
    const previous=await db.runtime.get('clock:search');
    if(previous) {
      const missed=[];
      for(const slot of config.slots) {
        const [hours,minutes]=slot.split(':').map(Number);
        const time=new Date(current.getFullYear(),current.getMonth(),current.getDate(),hours,minutes).getTime();
        const key='slot:'+day+':'+slot;
        const floor=Math.max(previous.seenAt,Date.parse(config.modeChangedAt??'')||0);
        if(time<floor||time+120_000>now||await db.runtime.get(key)) continue;
        await db.runtime.add({id:key,kind:'slot',state:'missed',at:new Date(time).toISOString(),expiresAt:now+2*86400000});
        missed.push(slot);
      }
      if(missed.length) await db.runtime.put({id:'health:missed-search',kind:'health',at:nowISO(),slots:missed,day});
    }
    await db.runtime.put({id:'clock:search',kind:'clock',seenAt:now});
  });
}

// Existing installations may have stored the old, slower due time.
export async function applyPriorityCadence(generation, now=Date.now()) {
  await guarded(generation,[db.sources],()=>db.sources.filter(source=>source.priority==null&&!!priorityEmployer(source))
    .modify(source=>{
      source.priority=true;
      if(!source.enabled || source.error || source.dormant || source.inProgressAt) return;
      const checked=Date.parse(lastChecked(source));
      if(Number.isFinite(checked)) {
        const due=Math.max(now,checked+checkMinutes(source)*60_000);
        if(source.nextAt>due) source.nextAt=due;
      }
    }));
}

async function retireLegacyXaiBoard(replacementId,generation) {
  await guarded(generation,[db.sources,db.jobs],async()=>{
    const replacement=await db.sources.get(replacementId);
    if(!replacement?.enabled || replacement.error || (replacement.consecutiveChecks??0)<2 || !replacement.lastCompleteAt) return;
    const old=await db.sources.get(LEGACY_XAI_BOARD);
    if(!old?.enabled || ![404,410].includes(old.errorStatus)) return;
    await db.sources.update(old.id,{enabled:false,supersededBy:replacement.id});
    const closedAt=nowISO();
    for(const job of await db.jobs.where('sourceIds').equals(old.id).toArray()) {
      if(!job.members?.[old.id]?.active) continue;
      const members={...job.members,[old.id]:{...job.members[old.id],active:false}};
      const active=openByMembers(members);
      await db.jobs.update(job.id,{members,active,closedAt:active?null:closedAt,
        official:Object.values(members).some(member=>member.official&&member.active)});
    }
  });
}

// At most four automatic source checks run at once, two of them on Workday, whose sites rate-limit bursts.
const SOURCE_PARALLEL=4, WORKDAY_PARALLEL=2;
const checking={all:0,workday:0};
let priorityCadenceGeneration;
function measureTick(name,start) {
  performance.clearMeasures(name);
  performance.measure(name,{start});
}
export async function tick() {
  const tickStart=performance.now();
  const config = await settings();
  // The daily clean-up runs while search is paused too, so the database never grows past a month of jobs.
  const maintenance=await claimSlot('maintenance:'+localSlot(new Date(),config.slots).day,null);
  if (maintenance) await retainRecords(config,null);
  if (config.mode !== 'Active') {
    if (!maintenance) measureTick('meshjob-idle-tick',tickStart);
    return;
  }
  const generation = config.generation;
  const lock = await claim('run:scheduler','lease',45_000,generation);
  if (!lock) return;
  try {
    await seedDefaultBoards(generation);
    await connectPermittedCareerIndexes(generation);
    const now = Date.now();
    await observeMissedSlots(config,generation,now);
    if(priorityCadenceGeneration!==generation) {
      await applyPriorityCadence(generation,now);
      priorityCadenceGeneration=generation;
    }
    // Every due source is a candidate, oldest first; up to 12 start per tick. Picking from all of them (not the first 12)
    // keeps a run of due Workday boards, waiting for a busy Workday slot, from holding up the other platforms.
    const ready = (await db.sources.filter(source=>source.enabled && (!source.nextAt || source.nextAt<=now)).toArray())
      .sort((a,b)=>(a.nextAt??0)-(b.nextAt??0));
    let started = 0;
    let startedPriority = 0;
    const mailHealth = await db.runtime.get('health:gmail');
    const today = localSlot(new Date(),config.slots);
    const mail = config.gmail && (!mailHealth?.nextAt || mailHealth.nextAt<=now) ?
      serviceAttempt('health:gmail',()=>runMail({generation}),generation,MAIL_CHECK_MINUTES*60_000) : null;
    const search = config.dailySearch && config.preferences.titles.length && today.key && await claimSlot(today.key,generation) ?
      serviceAttempt('health:search',async()=>{
        if (!await claudeFor(config,generation)) return {skipped:'Claude is disabled'};
        return searchNow({generation});
      },generation,300_000) : null;
    // A tick can outlast its lease, so the next one may start meanwhile: the parallel limits count across ticks.
    const sourceRuns = Promise.all(Array.from({length:Math.max(0,SOURCE_PARALLEL-checking.all)},async()=>{
      while (ready.length && started<12) {
        const available=source=>source.provider!=='workday'||checking.workday<WORKDAY_PARALLEL;
        const priority=startedPriority>=2?-1:ready.findIndex(source=>available(source)&&source.priority&&!source.dormant);
        const index=priority<0?ready.findIndex(available):priority;
        if (index<0) break;
        started++;
        const [source] = ready.splice(index,1), workday = source.provider==='workday';
        if(priority>=0) startedPriority++;
        checking.all++; if (workday) checking.workday++;
        try { await runSource(source.id,{generation}); } catch { /* Source health is durable. */ }
        finally { checking.all--; if (workday) checking.workday--; }
      }
    }));
    await Promise.allSettled([mail,search,sourceRuns,monitorPriorityLeads(generation,now),ensureFeeds(config,generation),ensureTitleAliases(config,generation),
      ensureDirectory(generation).catch(()=>{}).then(()=>sweepDirectory(config,generation)),verifyPostings(config,generation),backfillCandidates(config,generation).catch(()=>{}).then(()=>candidateBatch(config,generation)).then(()=>readPendingPostings(config,generation)).catch(()=>{}),notifyUrgent(generation)]);
    if (await claimSlot('directory-prune:'+today.day,generation)) await pruneDirectory(generation);
    if (!maintenance && !started && !mail && !search) measureTick('meshjob-quiet-active-tick',tickStart);
  } finally { await release('run:scheduler',lock); }
}

export function registerSchedules() {
  const start = ()=>{ void repairApplications153().then(arm).then(tick).catch(reportSchedulerError); };
  chrome.alarms.onAlarm.addListener(alarm=>{if (alarm.name===ALARM) void tick().catch(reportSchedulerError);});
  chrome.runtime.onInstalled.addListener(start);
  chrome.runtime.onStartup.addListener(start);
  void arm().catch(reportSchedulerError);
}
