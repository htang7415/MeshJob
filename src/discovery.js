import { widerLevel } from './preferences.js';
import { db, guarded, isKeptJob, keptJob, keptJobIds, settings } from './db.js';
import { backoffMs, checkMinutes, DISCOVERY_HOURS, earliest, experienceRequirement, openByMembers, transientError, exactDate, sameRecord, freshness, hash, levelOf, normalized, nowISO, SCREENING_VERSION, sponsorshipEvidence, titleMatch, uid, usPlace, usStatus, validDate } from './domain.js';
import { collect, conditionalReadUntil, fetchPublic, jobDetails, verifyOfficialPosting } from './sources.js';
import { findJob, platformJobIndex, platformPosting } from './tracker.js';
import { canAnalyze } from './intelligence.js';
import { hasListLead, isLeadList, unverifiedListJob } from './catalog.js';

const intervalMs = source => checkMinutes(source) * 60_000;
export const BOARD_PROVIDERS = new Set(['greenhouse','ashby','lever','smartrecruiters','workable','workday','oracle','jibe','atlassian']);
export const FULL_SNAPSHOT_MS = 3_600_000;
// Workday reads only the newest pages between complete reads, which come at most hourly (spec 3.1).
export const quickCheck = (source, now = Date.now()) => source.provider === 'workday' && !!source.lastCompleteAt && now - Date.parse(source.lastCompleteAt) < FULL_SNAPSHOT_MS;

// Large paged boards are read back to the posting window plus a day (spec 3.1); a changed window applies on the next read.
export const windowStart = (config, now = Date.now()) => new Date(now - (Math.max(24, config.preferences?.freshnessHours || 24) + 24) * 3_600_000).toISOString();
const DAY = 86_400_000;
// After a read back to `since`, a job counts as listed there only when it is known to have been posted after it.
// The extra day is for snapshot coverage, independent of the Discover age window.
export const listedSince = (job, since) => Date.parse(job.postedAfter ?? '') >= Date.parse(since) + DAY;
const later = (...values) => values.filter(value => value && !Number.isNaN(Date.parse(value))).sort().at(-1) ?? null;
const foreignWorkday = key => 'foreign-workday:'+key;

export async function saveSnapshot(source, snapshot, generation, startedAt = nowISO(), keepForQuery) {
  const checkAt = nowISO();
  return guarded(generation,[db.sources,db.jobs,db.applications,db.runtime],async () => {
    const current = await db.sources.get(source.id);
    if (!current?.enabled || current.endpoint !== source.endpoint || (current.lastAttemptAt && current.lastAttemptAt > startedAt)) return null;
    const consecutiveChecks = Math.min(2,(current.error?0:current.consecutiveChecks??0)+Number(generation!=null));
    const recovered = {failures:0,failingSince:null,dormant:false,error:null,errorStatus:null,rateLimitedUntil:null,transient:false,consecutiveChecks,nextAt:Date.now()+intervalMs(current)};
    const success = {...recovered,lastCompleteAt:checkAt,lastAttemptAt:startedAt,fetched:!snapshot.unchanged};
    // A partial first read (a Workday listing that shifted while paging) is kept as a baseline without closures;
    // the next check reads the board in full again, because only a complete read sets lastCompleteAt.
    if (snapshot.unchanged) {
      if (!current.lastCompleteAt) throw new Error('Received an unchanged response before an initial snapshot.');
      const deadline = conditionalReadUntil(current);
      await db.sources.update(source.id,{...success,nextAt:Math.min(success.nextAt,deadline||Date.now())});
      return [];
    }
    const {preferences} = await settings();
    const previous = await db.jobs.where('sourceIds').equals(source.id).toArray();
    const seen = new Set(), outside = new Set();
    const listedKeys=new Set(snapshot.items.map(item=>item.key));
    const changed = [];
    const repostWindow = Date.now()-30*86_400_000;
    const listingKey = (title,location) => title+'\u0000'+location;
    const previousListing = other => {
      const member=other.members?.[source.id];
      return member?.official && !listedKeys.has(member.key) &&
        (member.active ? !snapshot.partial && (!snapshot.since||listedSince(other,snapshot.since)) : Date.parse(other.closedAt??'')>repostWindow);
    };
    let previousListings;
    const isRepost = item => {
      // Eligibility uses the previous rows and snapshot coverage fixed for this read.
      if (!previousListings) {
        previousListings = new Map();
        for (const other of previous) {
          if (!previousListing(other)) continue;
          const key = listingKey(normalized(other.title),normalized(other.location));
          if (!previousListings.has(key)) previousListings.set(key,[]);
          previousListings.get(key).push(other);
        }
      }
      const title = normalized(item.title);
      const key = listingKey(title,normalized(item.location));
      const bucket = previousListings.get(key);
      if (!bucket) return false;
      // Normalization preserves embedded NULs, so check the split when the key has more than one.
      const ambiguous = key.indexOf('\u0000') !== key.lastIndexOf('\u0000');
      return bucket.some(other=>(!ambiguous || normalized(other.title)===title) &&
        (!other.requisition || !item.requisition || normalized(other.requisition)===normalized(item.requisition)));
    };
    // After a filter change the board is read again in full; jobs it now keeps were listed before, so they are not new.
    // On Workday, quick reads of the newest pages fill the hour between complete reads.
    const uninterrupted = current.lastCompleteAt && !current.failures && !current.fullNext &&
      Date.parse(startedAt)-Date.parse(current.lastCompleteAt) <= (snapshot.partial || current.provider === 'workday' ? FULL_SNAPSHOT_MS : 0)+intervalMs(current)*1.55;
    let index;
    const platformIndex=()=>index??=platformJobIndex();
    // Only U.S. roles with a wanted title, posted within the last month, are stored: big boards list thousands of others,
    // and storing them all made every page that reads jobs slow. They are skipped before any lookup. A title change marks
    // boards for one full read (refreshBoards), which brings in the roles that now match.
    const previousKeys = new Set(previous.flatMap(job => job.keys ?? []));
    const monthAgo = Date.now() - MONTH_MS;
    for (const {jd, ...item} of snapshot.items) {
      const keptByQuery = !!keepForQuery?.(item);
      if (!keptByQuery && !item.keys.some(key => previousKeys.has(key)) && (usStatus(item)==='non-us' ||
        titleMatch(item.title, preferences) === null || Date.parse(postingDate(item)) < monthAgo)) continue;
      const existing = await findJob(item.keys,[item.url],{platformIndex});
      // Treat a known foreign row as absent: it cannot refresh or reopen this source's membership.
      if (usStatus(item)==='non-us' && !await isKeptJob(existing)) {
        if (existing) {
          outside.add(existing.id);
          const task = await db.runtime.get('candidate:'+existing.id);
          if (task?.sourceId===source.id) await db.runtime.delete(task.id);
        }
        continue;
      }
      if (!existing && isLeadList(source.id) && Date.parse(item.listedAt) < Date.now()-7*DAY) continue;
      if (!existing && current.auto && BOARD_PROVIDERS.has(current.provider) && freshness({...item,active:true},DISCOVERY_HOURS+24)==='older') continue;
      if (!existing && source.provider==='workday' && usStatus(item)==='unknown') {
        const excluded = await db.runtime.get(foreignWorkday(item.key));
        if (excluded?.expiresAt>Date.now() && excluded.location===item.location && excluded.title===item.title) continue;
      }
      const oldMember = existing?.members?.[source.id];
      const firstOnBoard = !oldMember;
      const sameRole = !existing?.title || !item.title || normalized(existing.title) === normalized(item.title);
      const reopened = !!oldMember && !oldMember.active;
      // After a read back to the window, only a job posted inside the covered part was surely absent from it before.
      const coveredBefore = !current.windowSince || listedSince(item, current.windowSince);
      const lastAbsentAt = existing ? existing.lastAbsentAt : isLeadList(source.id) ? null : firstOnBoard && uninterrupted && coveredBefore ? current.lastCompleteAt : null;
      // No per-check timestamp on the job: the source's lastCompleteAt already proves it was listed, so an unchanged job is not rewritten.
      const members = {...existing?.members,[source.id]:{active:true,key:item.key,official:item.official,firstSeenAt:oldMember?.firstSeenAt??checkAt}};
      const active = openByMembers(members);
      const priorOfficial = existing && (existing.official || Object.values(existing.members??{}).some(member=>member.official));
      const replaceListFacts = item.official && existing && hasListLead(existing) && !priorOfficial;
      const prefer = item.official || !priorOfficial;
      const prior = replaceListFacts ? {...existing,listedAt:null,ageFloor:null,postedAfter:null,postedAt:null,dateEvidence:null,
        sponsorship:null,seniority:null,levelHint:null,location:null,locationDetails:null,countries:[],jd:null,jdHash:null,match:null,matchKey:null,
        minYears:null,experienceEvidence:null,screeningVersion:null,workMode:null,employmentType:null,salary:null,verifiedBy:null,pendingRead:false}
        : existing;
      const useListAge = !isLeadList(source.id);
      const workdayListAge = item.postingLabel || item.postedAfter || item.ageFloor ? item : prior;
      const workdayAge = source.provider==='workday' ? {
        postingLabel:workdayListAge?.postingLabel??null,postingLabelDay:workdayListAge?.postingLabelDay??null,
        postedAfter:workdayListAge?.postedAfter??null,ageFloor:workdayListAge?.ageFloor??null
      } : null;
      const fields = Object.fromEntries(Object.entries(item).filter(([,value]) => value != null && value !== ''));
      const job = {
        ...prior,...(prefer ? fields : {}),id:existing?.id ?? uid(),
        firstSeenAt:existing?.firstSeenAt ?? checkAt,lastAbsentAt:replaceListFacts?null:lastAbsentAt,active,members,
        sourceIds:Object.keys(members),keys:[...new Set([...(existing?.keys ?? []),...item.keys])],
        urls:[...new Set([...(existing?.urls ?? []),item.url])],
        official:Object.values(members).some(member => member.active && member.official),
        postedAt:prior?.postedAt ?? (useListAge?item.postedAt:null) ?? null,
        postedAfter:later(prior?.postedAfter, useListAge?item.postedAfter:null),
        ageFloor:earliest(prior?.ageFloor, useListAge?item.ageFloor:null, prior?.postedAt),
        ...workdayAge,
        repost:existing && !replaceListFacts ? existing.repost : !!current.lastCompleteAt && isRepost(item),
        dateEvidence:prior?.dateEvidence ?? (useListAge?item.dateEvidence:null),
        ...(keptByQuery ? {queryKeptAt:checkAt} : {}),
        ...(reopened ? {reopenedAt:checkAt,closedAt:null} : {}),
        ...(existing && !sameRole && (reopened || !existing.active) ? {identityReview:true,match:null} : {})
      };
      if (!job.url) Object.assign(job, fields);
      if (!job.official && existing?.official) job.postedAt = existing.postedAt;
      if (job.identityReview) job.postedAt = null;
      seen.add(job.id);
      if (!existing || !sameRecord(existing, job)) await db.jobs.put(job);
      if(!existing&&index) {
        const key=platformPosting(job.url)?.key;
        const entries=await index;
        if(key&&!entries.has(key)) entries.set(key,job.id);
      }
      changed.push({job,item:{...item,jd},reopened,newJob:!existing});
    }
    for (const job of previous) {
      if (seen.has(job.id) || !job.members?.[source.id]?.active) continue;
      // A read back to the window says nothing about jobs posted before it.
      if (!outside.has(job.id) && (snapshot.partial || snapshot.since && !listedSince(job,snapshot.since))) continue;
      const members = {...job.members,[source.id]:{...job.members[source.id],active:false}};
      const active = openByMembers(members);
      await db.jobs.update(job.id,{members,active,official:Object.values(members).some(member => member.active && member.official),closedAt:active ? null : checkAt});
    }
    if (snapshot.partial) {
      await db.sources.update(source.id,{...recovered,consecutiveChecks:current.lastCompleteAt?consecutiveChecks:0,lastAttemptAt:startedAt,lastQuickAt:checkAt,
        ...(snapshot.unsorted ? {unsortedAt:checkAt} : {})});
      return changed;
    }
    const lastFullAt = checkAt;
    const nextAt = snapshot.etag || snapshot.modified ? Math.min(success.nextAt,conditionalReadUntil({lastFullAt})) : success.nextAt;
    await db.sources.update(source.id,{...success,lastFullAt,nextAt,fullNext:false,etag:snapshot.etag,modified:snapshot.modified,
      count:snapshot.snapshot?.total ?? snapshot.items.length,windowSince:snapshot.since ?? null});
    return changed;
  });
}

// A day of permanent failures moves an automatic board to weekly retries. For user-added boards, only gone or disallowed counts.
export const DORMANT_AFTER_MS = 86_400_000, DORMANT_RETRY_MS = 7 * 86_400_000;
export async function sourceFailure(source, error, generation, start) {
  await guarded(generation,[db.sources],async () => {
    const current = await db.sources.get(source.id);
    if (!current?.enabled || current.endpoint !== source.endpoint) return;
    const failures = (current.failures ?? 0)+1;
    const failingSince = current.failingSince ?? start;
    // Workday answers 422 for a career site that no longer exists.
    const gone = [404,410].includes(error.status) || current.provider === 'workday' && error.status === 422 || !!error.robots;
    const transient = transientError(error), now = Date.now();
    const dormant = (gone || !!current.auto && !transient) && Date.parse(start) - Date.parse(failingSince) >= DORMANT_AFTER_MS;
    const rateLimitedUntil = error.status === 429 ? (Number.isFinite(error.retryAt) && error.retryAt > now ? error.retryAt : now+3_600_000) : null;
    await db.sources.update(source.id,{lastAttemptAt:start,failures,failingSince,error:String(error.message ?? error).slice(0,360),errorStatus:error.status||null,transient,rateLimitedUntil,
      dormant,nextAt:dormant ? now+DORMANT_RETRY_MS : (rateLimitedUntil??error.retryAt??now+backoffMs(failures,intervalMs(current),error.retryAfter))});
  });
}

export async function monitorSource(source,{generation, signal, fetcher = fetchPublic, full = false, onCandidates} = {}) {
  // A filter change asks an automatic board for one complete, unconditional read (fullNext).
  full = full || !!source.fullNext;
  const quick = !full && quickCheck(source);
  const startedAt = nowISO();
  const config = await settings();
  if (generation != null && (config.mode !== 'Active' || config.generation !== generation)) return;
  let changed;
  try {
    const window=source.auto?new Date(Date.now()-(DISCOVERY_HOURS+24)*3_600_000).toISOString():windowStart(config);
    const snapshot = await collect(source,{signal,fetcher,full,quick,since:window});
    if (source.provider==='careers' && snapshot.items) {
      const verify=snapshot.items.filter(item=>item.postedAt && item.url!==source.endpoint);
      for(const item of verify.slice(0,8)) Object.assign(item,await verifyOfficialPosting(item,source,fetcher,signal));
      for(const item of verify.slice(8)) item.postedAt=null;
    }
    changed = await saveSnapshot(source,snapshot,generation,startedAt);
  } catch (error) {
    await sourceFailure(source,error,generation,startedAt);
    throw error;
  }
  if (onCandidates && changed?.length) await onCandidates(changed,source);
  return changed?.length ?? 0;
}

export const needsWorkdayCountry = job => job.provider==='workday' && !job.workdayCountryChecked && usStatus(job)==='unknown';

export async function candidateDetails({job,item},source,{config,generation,signal,fetcher = fetchPublic}) {
  const prior=job.jd&&job.screeningVersion!==SCREENING_VERSION?{...job,minYears:null}:job;
  if (!job.official || job.identityReview || !await canAnalyze(prior,{...config.preferences,strictUnknown:false})) return job;
  const workday = source.provider==='workday';
  const readCountry = workday && needsWorkdayCountry(job);
  const cached = job.jd && (!item.updatedAt || job.jdUpdatedAt === item.updatedAt);
  const fetchDetails = readCountry || !item.jd && !cached;
  if (!fetchDetails && !item.jd && job.screeningVersion===SCREENING_VERSION) return job;
  const result = fetchDetails ? await jobDetails({...item,jd:undefined},source,fetcher,signal) : {...item,jd:item.jd||job.jd};
  const readWorkday = workday && fetchDetails;
  const place = {
    ...(result.countries?.length && !job.countries?.length ? {countries:result.countries} : {}),
    ...(readWorkday && usStatus(job)==='unknown' && usPlace(result.locationDetails)!=='unknown' ? {locationDetails:result.locationDetails} : {})
  };
  const employmentType=workday&&!job.employmentType?result.employmentType:null;
  if (!result.jd && !readWorkday) return job;
  const updates = {detailError:null,detailFailedAt:null,...place,...(employmentType ? {employmentType} : {}),...(readWorkday ? {workdayCountryChecked:true} : {})};
  if (result.jd) {
    const jdHash = await hash(normalized(result.jd));
    const experience = experienceRequirement(result.jd);
    const years = experience?.years??null;
    const sponsorship = sponsorshipEvidence(result.jd,job.url,job.userVisaEvidence);
    const candidate = {...job,...place,employmentType:employmentType||job.employmentType,sponsorship,minYears:years,seniority:widerLevel(job.seniority,levelOf(job.title,result.jd))};
    const allowed = await canAnalyze(candidate,config.preferences);
    Object.assign(updates,{
      sponsorship,requisition:result.requisition ?? job.requisition,jdHash,minYears:years,experienceEvidence:experience?.text??null,
      screeningVersion:SCREENING_VERSION,seniority:candidate.seniority,
      jd:allowed ? result.jd : null,jdAt:allowed ? nowISO() : null,jdUpdatedAt:result.updatedAt,
      ...(job.jdHash && job.jdHash !== jdHash ? {match:null,matchKey:null} : {})
    });
    if (exactDate(result.postedAt) && !exactDate(job.postedAt)) {
      updates.postedAt = new Date(result.postedAt).toISOString();
      updates.dateEvidence = {date:result.postedAt,kind:result.dateKind,url:job.url};
    }
    // Workday list bounds belong to the listing label and may have changed during the detail read.
    if (!workday && (updates.postedAt || result.ageFloor))
      updates.ageFloor = earliest(job.ageFloor,result.ageFloor,updates.postedAt);
  }
  const committed = await guarded(generation,[db.jobs,db.applications,db.runtime],async () => {
    const latest = await db.jobs.get(job.id);
    if (!latest?.active || latest.updatedAt !== job.updatedAt) return null;
    if (latest.countries?.length) delete updates.countries;
    if (latest.employmentType) delete updates.employmentType;
    const updated = {...latest,...updates};
    if (usStatus(updated)==='non-us' && !await isKeptJob(latest)) {
      // A city-only row can appear on every quick read. Reuse the detail verdict while the listed facts match.
      const key = latest.members?.[source.id]?.key;
      if (readWorkday && key && latest.location===job.location && latest.title===job.title)
        await db.runtime.put({id:foreignWorkday(key),kind:'foreign-workday',expiresAt:Date.now()+DAY,
          location:latest.location,title:latest.title});
      await db.jobs.delete(job.id);
      return false;
    }
    await db.jobs.update(job.id,updates);
    return updated;
  });
  return committed === false ? null : committed ?? job;
}

export function discoveryRank(job,config,date = Date.now()) {
  const age = freshness(job,config.preferences.freshnessHours,date);
  return age === 'verified' ? 0 : age === 'detected' ? 1 : age === 'unknown' ? 2 : 3;
}

// Jobs stay one month (spec 3.5). A job leaves once its posting date, or for an undated job the day MeshJob first saw it,
// is more than 30 days old, when it is outside the U.S., or when its title is no longer wanted. An undated job that a
// tracked board still lists in full stays until it closes: deleting it would bring it back as new on the next read.
// Tracked and hidden jobs always stay. Jobs are checked 2,000 at a time, so pages keep reading between batches.
export const MONTH_DAYS = 30, MONTH_MS = MONTH_DAYS * DAY;
export const postingDate = job => [job.postedAt, job.dateEvidence?.date, job.listedAt, job.ageFloor].find(validDate) ?? null;
// After the wanted titles change, every board is read once in full so roles that now match are stored.
export const refreshBoards = () => db.sources.toCollection().modify({fullNext:true});
export async function retainRecords(config,generation) {
  const sources = new Map((await db.sources.toArray()).map(row => [row.id,row]));
  const now = Date.now(), cutoff = now - MONTH_MS;
  const listedInFull = job => job.active && job.sourceIds?.some(id => sources.get(id)?.enabled && !sources.get(id).windowSince);
  const expired = job => {
    if (usStatus(job)==='non-us' || titleMatch(job.title, config.preferences) === null && !job.queryKeptAt) return true;
    if (unverifiedListJob(job) && !Object.values(job.members??{}).some(member=>member.official)) return Date.parse(job.listedAt || job.firstSeenAt) < now - 7 * DAY;
    const posted = postingDate(job);
    return posted ? Date.parse(posted) < cutoff : Date.parse(job.firstSeenAt) < cutoff && !listedInFull(job);
  };
  let after = null;
  for (;;) {
    const more = await guarded(generation,[db.jobs,db.applications],async () => {
      const batch = await (after == null ? db.jobs.orderBy(':id') : db.jobs.where(':id').above(after)).limit(2000).toArray();
      if (!batch.length) return false;
      after = batch.at(-1).id;
      const protectedIds = await keptJobIds(), gone = [], trimmed = [];
      for (const job of batch) {
        if (protectedIds.has(job.id) || keptJob(job)) continue;
        if (expired(job)) {gone.push(job.id);continue;}
        if (job.jd && Date.parse(job.jdAt) < now-config.jdDays*DAY) {delete job.jd;trimmed.push(job);}
      }
      await db.jobs.bulkDelete(gone);
      await db.jobs.bulkPut(trimmed);
      return batch.length === 2000;
    });
    if (!more) break;
  }
  const kept = new Date(now); kept.setMonth(kept.getMonth()-13);
  await guarded(generation,[db.runtime,db.usage],async () => {
    await db.runtime.where('kind').anyOf(['candidate','suggestion']).filter(task=>task.kind==='suggestion'||task.expiresAt<now).delete();
    await db.runtime.where('expiresAt').below(now-8*DAY).delete();
    await db.usage.where('month').below(kept.toISOString().slice(0,7)).delete();
  });
}
