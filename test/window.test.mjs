import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, updateSettings } from '../src/db.js';
import { needsAttention, nowISO, openByMembers } from '../src/domain.js';
import { DORMANT_RETRY_MS, saveSnapshot, sourceFailure, windowStart } from '../src/discovery.js';
import { collect, detectSource, postingIdentity, postingOpen, workdayAge } from '../src/sources.js';

beforeEach(async()=>{await db.open();await Promise.all(db.tables.map(table=>table.clear()));});
const DAY = 86_400_000;

// A Workday board as the CXS listing serves it: newest first, 20 a page, total on the first page only.
function workdayBoard(labels) {
  const jobs = labels.map((label, i) => ({title:'Role '+i, externalPath:'/job/X/Role_R'+i, postedOn:label}));
  const offsets = [];
  const fetcher = async (url, options) => {
    const {offset, limit} = options.body;
    offsets.push(offset);
    return Response.json({total:offset ? 0 : jobs.length, jobPostings:jobs.slice(offset, offset + limit)});
  };
  return {jobs, offsets, fetcher};
}
const repeat = (label, count) => Array(count).fill(label);
const big = {...detectSource('https://big.wd5.myworkdayjobs.com/en-US/Careers'), name:'Big', permitted:true};
const since = new Date(Date.now() - 48 * 3_600_000).toISOString();

test('Workday labels bound the posting time on both sides; the window is the posting window plus a day', () => {
  const at = Date.parse('2026-11-28T12:00:00Z');
  assert.deepEqual(workdayAge('Posted Today', at), {ageFloor:null, postedAfter:new Date(2026,10,28).toISOString()});
  assert.deepEqual(workdayAge('Posted 3 Days Ago', at), {ageFloor:new Date(at - 3 * DAY).toISOString(), postedAfter:new Date(at - 4 * DAY).toISOString()});
  assert.equal(workdayAge('Posted 30+ Days Ago', at).postedAfter, null);
  const now = Date.now();
  assert.equal(windowStart({preferences:{freshnessHours:24}}, now), new Date(now - 48 * 3_600_000).toISOString());
  assert.equal(windowStart({preferences:{freshnessHours:168}}, now), new Date(now - 192 * 3_600_000).toISOString());
});

test('a large Workday board is read back to the window, past pinned older jobs, and stops at the first older page', async () => {
  const board = workdayBoard([...repeat('Posted 30+ Days Ago', 3), ...repeat('Posted Today', 30), ...repeat('Posted Yesterday', 40),
    ...repeat('Posted 2 Days Ago', 27), ...repeat('Posted 5 Days Ago', 1400)]);
  const read = await collect(big, {fetcher:board.fetcher, since});
  assert.equal(read.partial, undefined);
  assert.ok(read.since, 'complete for postings since the oldest one on the last page');
  assert.ok(board.jobs.slice(0, 100).every(job => read.items.some(item => item.title === job.title)), 'every job inside the window is read');
  assert.ok(board.offsets.length <= 7, 'about 100 postings take 6 or 7 pages, not 75: ' + board.offsets.length);
  assert.deepEqual(board.offsets.slice(0, 3), [0, 19, 38], 'pages overlap by one posting');
  assert.equal(read.snapshot.since, read.since);
  // A small board, or no window, is read in full as before.
  const small = workdayBoard(repeat('Posted 5 Days Ago', 45));
  const full = await collect(big, {fetcher:small.fetcher, since});
  assert.equal(full.items.length, 45); assert.equal(full.since, undefined);
});

test('a job closed while paging is caught by the page overlap; a list out of step or out of order is kept without closures', async () => {
  const labels = [...repeat('Posted Today', 70), ...repeat('Posted 5 Days Ago', 700)];
  const board = workdayBoard(labels);
  // After the second page, the 5th job closes, so every later job moves up one place.
  const shifting = async (url, options) => {
    if (board.offsets.length === 2) board.jobs.splice(4, 1);
    return board.fetcher(url, options);
  };
  const read = await collect(big, {fetcher:shifting, since});
  assert.equal(read.partial, undefined);
  assert.ok(board.jobs.slice(0, 69).every(job => read.items.some(item => item.title === job.title)), 'no open job is missed');
  assert.deepEqual(board.offsets.slice(0, 4), [0, 19, 38, 33], 'the page after the shift is read again five places earlier');
  // Out of order: a page of today's jobs after a page of older ones.
  const unsorted = workdayBoard([...repeat('Posted Today', 20), ...repeat('Posted 3 Days Ago', 19), ...repeat('Posted Today', 40), ...repeat('Posted 5 Days Ago', 700)]);
  const bad = await collect(big, {fetcher:unsorted.fetcher, since:new Date(Date.now() - 4 * DAY).toISOString()});
  assert.equal(bad.partial, true); assert.equal(bad.unsorted, true);
  // A board that moves too much between two pages.
  let calls = 0;
  const jumpy = workdayBoard([...repeat('Posted Today', 200), ...repeat('Posted 5 Days Ago', 700)]);
  const moving = async (url, options) => { if (++calls === 2) jumpy.jobs.splice(0, 30); return jumpy.fetcher(url, options); };
  assert.equal((await collect(big, {fetcher:moving, since})).partial, true);
});

test('a Workday site that stops at 2,000 postings is never read as complete, and the page budget bounds a window read', async () => {
  const capped = workdayBoard(repeat('Posted Today', 2000));
  const full = await collect(big, {fetcher:capped.fetcher});
  assert.equal(full.partial, true, 'no window: a capped board gives no closures');
  capped.offsets.length = 0;
  const windowRead = await collect(big, {fetcher:capped.fetcher, since});
  assert.equal(capped.offsets.length, 100); assert.equal(windowRead.partial, undefined);
  assert.ok(windowRead.since, 'complete only back to the last page read');
});

test('a month of Workday coverage reads past featured jobs and later groups of new jobs', async () => {
  const board = workdayBoard([
    ...repeat('Posted 30+ Days Ago', 28), ...repeat('Posted Today', 36), ...repeat('Posted 30+ Days Ago', 100),
    ...repeat('Posted Yesterday', 35), ...repeat('Posted 30+ Days Ago', 515)
  ]);
  const read = await collect(big, {fetcher:board.fetcher, since:new Date(Date.now() - 31 * DAY).toISOString()});
  assert.equal(read.partial, undefined);
  assert.equal(read.since, undefined);
  assert.equal(read.items.length, board.jobs.length);
  assert.deepEqual(board.offsets.slice(0, 3), [0, 20, 40]);
  assert.ok(read.items.some(item=>item.title==='Role 164' && item.postedAfter));
});

test('SmartRecruiters: large boards are read back to the window, a directory look reads one page, and over 5,000 is no error', async () => {
  const src = {...detectSource('https://jobs.smartrecruiters.com/BoschGroup'), name:'Bosch'};
  const now = Date.now();
  const jobs = Array.from({length:5178}, (_, i) => ({id:String(744000000000000 + i), name:'Engineer '+i, company:{name:'Bosch Group'},
    releasedDate:new Date(now - (i < 250 ? i * 600_000 : 5 * DAY + i * 1000)).toISOString(), location:{city:'Berlin', country:'de'}}));
  const offsets = [];
  const fetcher = async url => {
    const query = new URL(url).searchParams, offset = Number(query.get('offset')), limit = Number(query.get('limit'));
    offsets.push(offset);
    return Response.json({offset, limit, totalFound:jobs.length, content:jobs.slice(offset, offset + limit)});
  };
  const read = await collect(src, {fetcher, since});
  assert.equal(read.partial, undefined); assert.ok(read.since);
  assert.equal(offsets.length, 4, 'three pages of new jobs and one of older ones: ' + offsets.join());
  assert.ok(jobs.slice(0, 250).every(job => read.items.some(item => item.externalId === job.id)));
  offsets.length = 0;
  const look = await collect(src, {fetcher, quick:true});
  assert.equal(offsets.length, 1); assert.equal(look.partial, true); assert.equal(look.items.length, 100);
  offsets.length = 0;
  const full = await collect(src, {fetcher});
  assert.equal(full.partial, true); assert.equal(offsets.length, 50);
});

const row = (source, id, extra = {}) => {
  const key = source.id + ':' + id;
  return {key, keys:[key], externalId:id, url:source.url + '/job/X/Role_' + id, company:'Big', title:'Software Engineer', official:true, ...extra};
};

test('after a read back to the window, jobs missing inside it close and older ones stay open', async () => {
  await db.sources.add({...big, enabled:true});
  const now = Date.now(), iso = ms => new Date(ms).toISOString();
  const fresh = row(big, 'R1', {postedAfter:iso(now - 6 * 3_600_000)});
  const old = row(big, 'R2', {postedAfter:iso(now - 10 * DAY), ageFloor:iso(now - 9 * DAY)});
  const unknown = row(big, 'R3', {ageFloor:iso(now - 20 * DAY)});
  const kept = row(big, 'R4', {postedAfter:iso(now - 2 * 3_600_000)});
  await saveSnapshot(big, {items:[fresh, old, unknown, kept]}, 0, iso(now - 60_000));
  await saveSnapshot(big, {items:[kept], since:iso(now - 3 * DAY)}, 0);
  const jobs = Object.fromEntries((await db.jobs.toArray()).map(job => [job.externalId, job]));
  assert.equal(jobs.R1.active, false, 'inside the window and gone: closed');
  assert.equal(jobs.R2.active, true, 'posted before the window: not judged');
  assert.equal(jobs.R3.active, true, 'no lower bound on its posting time: not judged');
  assert.equal(jobs.R4.active, true);
  const stored = await db.sources.get(big.id);
  assert.ok(stored.windowSince); assert.equal(stored.count, 1);
  // A job first seen below the part the last read covered is not taken for a new one.
  await saveSnapshot(big, {items:[kept, row(big, 'R5', {postedAfter:iso(now - 5 * DAY)}), row(big, 'R6', {postedAfter:iso(now - 3_600_000)})], since:iso(now - 6 * DAY)}, 0);
  assert.equal((await db.jobs.filter(job => job.externalId === 'R5').first()).lastAbsentAt, null);
  assert.ok((await db.jobs.filter(job => job.externalId === 'R6').first()).lastAbsentAt);
  // An unsorted listing marks the board, which is then read in full for a week.
  await saveSnapshot(big, {items:[], partial:true, unsorted:true}, 0);
  assert.ok((await db.sources.get(big.id)).unsortedAt);
});

test('Workday refreshes the label and both age bounds as one list observation',async()=>{
  await db.sources.add(big);
  const start=Date.parse('2026-12-03T18:00:00Z');
  const day=label=>workdayAge('Posted Today',start+label*DAY).postedAfter;
  let previous;
  for(const [postingLabel,offset] of [['Posted Yesterday',0],['Posted Today',1],['Posted Yesterday',2],['Posted 30+ Days Ago',3]]) {
    const at=start+offset*DAY;
    const bounds=workdayAge(postingLabel,at);
    const postingLabelDay=offset===3?null:day(offset);
    const item=row(big,'R42',{postingLabel,postingLabelDay,...bounds});
    await saveSnapshot(big,{items:[item],partial:offset%2===1},0,new Date(at).toISOString());
    const job=await db.jobs.where('keys').equals(item.key).first();
    if(previous) assert.equal(job.id,previous.id);
    assert.deepEqual({postingLabel:job.postingLabel,postingLabelDay:job.postingLabelDay,
      postedAfter:job.postedAfter,ageFloor:job.ageFloor},{postingLabel,postingLabelDay,...bounds});
    previous=job;
  }
});

test('a repeated Workday page keeps earlier jobs open until a verified full read', async () => {
  const board = workdayBoard(repeat('Posted Today', 220));
  const window = new Date(Date.now() - 31 * DAY).toISOString();
  const first = await collect(big, {fetcher:board.fetcher, since:window});
  await db.sources.add(big);
  await saveSnapshot(big, first, 0);
  const before = await db.sources.get(big.id);
  const job = () => db.jobs.where('keys').equals(first.items.at(-1).key).first();
  const previousId = (await job()).id;
  const repeated = (url, options) => board.fetcher(url, options.body.offset === 200
    ? {...options,body:{...options.body,offset:180}}
    : options);
  const partial = await collect(big, {fetcher:repeated, since:window});
  assert.equal(partial.partial, true);
  await saveSnapshot(big, {...partial,etag:'W/"partial"'}, 0);
  const afterPartial = await db.sources.get(big.id);
  assert.equal(afterPartial.lastCompleteAt, before.lastCompleteAt);
  assert.equal(afterPartial.lastFullAt, before.lastFullAt);
  assert.equal(afterPartial.etag, before.etag);
  assert.equal((await job()).active, true);
  assert.equal((await job()).id, previousId);
  board.jobs.pop();
  const recovered = await collect(big, {fetcher:board.fetcher, since:window});
  await saveSnapshot(big, recovered, 0);
  assert.equal(recovered.partial, undefined);
  assert.equal((await job()).active, false);
});

test('the official board decides: a job it closed stays closed while a list still carries it, and reopens when the board lists it again', async () => {
  assert.equal(openByMembers({list:{active:true}, board:{active:false, official:true}}), false);
  assert.equal(openByMembers({list:{active:true}}), true);
  const board = {...detectSource('https://job-boards.greenhouse.io/acme'), name:'Acme', enabled:true};
  const list = {...detectSource('https://github.com/example/jobs'), name:'List', enabled:true};
  await db.sources.bulkAdd([board, list]);
  const url = 'https://job-boards.greenhouse.io/acme/jobs/77';
  const listed = {key:'gh:acme:77', keys:[board.id + ':77'], externalId:'77', url, company:'Acme', title:'Data Analyst', official:false};
  const official = {key:board.id + ':77', keys:[board.id + ':77'], externalId:'77', url, company:'Acme', title:'Data Analyst', official:true};
  const other = {...official, key:board.id + ':78', keys:[board.id + ':78'], externalId:'78', url:url.replace('77', '78')};
  await saveSnapshot(list, {items:[listed]}, 0, new Date(Date.now() - 60_000).toISOString());
  await saveSnapshot(board, {items:[official, other]}, 0, new Date(Date.now() - 50_000).toISOString());
  await saveSnapshot(board, {items:[other]}, 0, new Date(Date.now() - 40_000).toISOString());
  const job = () => db.jobs.filter(row => row.urls.includes(url)).first();
  assert.equal((await job()).active, false);
  await saveSnapshot(list, {items:[listed]}, 0);
  assert.equal((await job()).active, false, 'the list cannot reopen it');
  await saveSnapshot(board, {items:[official, other]}, 0);
  assert.equal((await job()).active, true);
});

test('jobs no tracked board decides are checked at their posting: shown ones every 2 hours, tracked ones daily', async () => {
  const {verifyPostings} = await import('../src/service.js');
  const config = await updateSettings(current => ({...current, onboarded:true, preferences:{...current.preferences, titles:['Data Analyst'], seniority:[], freshnessHours:24}}));
  const now = nowISO(), old = new Date(Date.now() - 20 * DAY).toISOString();
  const list = {active:true, official:false, key:'list:1'};
  const base = {active:true, official:false, sourceIds:['github:list'], firstSeenAt:now, company:'Acme', title:'Data Analyst', location:'Remote'};
  await db.jobs.bulkAdd([
    {...base, id:'gone', url:'https://job-boards.greenhouse.io/acme/jobs/1', urls:[], keys:['a'], members:{'github:list':list}, listedAt:now},
    {...base, id:'open', url:'https://jobs.lever.co/acme/11111111-2222-3333-4444-555555555555', urls:[], keys:['b'], members:{'github:list':list}, listedAt:now},
    {...base, id:'recent', url:'https://job-boards.greenhouse.io/acme/jobs/3', urls:[], keys:['c'], members:{'github:list':list}, checkedAt:now},
    {...base, id:'older', url:'https://job-boards.greenhouse.io/acme/jobs/4', urls:[], keys:['d'], members:{'github:list':list}, firstSeenAt:old, ageFloor:old},
    {...base, id:'tracked', url:'https://job-boards.greenhouse.io/acme/jobs/5', urls:[], keys:['e'], members:{'github:list':list}, firstSeenAt:old, ageFloor:old}]);
  await db.applications.add({id:'app', jobId:'tracked', status:'Preparing', company:'Acme', title:'Data Analyst'});
  const requested = [], originalFetch = globalThis.fetch;
  globalThis.chrome = {permissions:{contains:async () => true}};
  globalThis.fetch = async url => {
    requested.push(String(url));
    return /jobs\/(1|5)$/.test(String(url)) ? new Response('', {status:404}) : Response.json({id:1});
  };
  try { assert.equal(await verifyPostings(config, null), 2); }
  finally { globalThis.fetch = originalFetch; delete globalThis.chrome; }
  assert.deepEqual(requested.sort(), ['https://api.lever.co/v0/postings/acme/11111111-2222-3333-4444-555555555555',
    'https://boards-api.greenhouse.io/v1/boards/acme/jobs/1', 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/5']);
  const gone = await db.jobs.get('gone');
  assert.equal(gone.active, false); assert.ok(gone.closedAt);
  assert.equal(openByMembers(gone.members), false, 'the closing check outranks the list');
  assert.ok((await db.jobs.get('open')).checkedAt);
  assert.equal((await db.jobs.get('tracked')).active, false);
  assert.equal((await db.jobs.get('older')).checkedAt, undefined, 'jobs Discover no longer shows are not checked');
});

test('a posting check reads one endpoint per platform; Ashby reads its board once per run', async () => {
  const seen = [];
  const fetcher = async url => { seen.push(url); return url.includes('ashbyhq') ? Response.json({jobs:[{id:'a1b2c3d4-0000-4000-8000-000000000001', isListed:true}]}) : Response.json({jobPostingInfo:{posted:true}}); };
  const boards = new Map();
  const ashby = 'https://jobs.ashbyhq.com/acme/a1b2c3d4-0000-4000-8000-000000000001';
  assert.equal(await postingOpen(postingIdentity(ashby), ashby, fetcher, {boards}), true);
  const other = 'https://jobs.ashbyhq.com/acme/a1b2c3d4-0000-4000-8000-000000000002';
  assert.equal(await postingOpen(postingIdentity(other), other, fetcher, {boards}), false);
  const workday = 'https://visa.wd5.myworkdayjobs.com/en-US/Visa/job/Austin-TX/Software-Engineer_REF1';
  assert.equal(await postingOpen(postingIdentity(workday), workday, fetcher), true);
  assert.deepEqual(seen, ['https://api.ashbyhq.com/posting-api/job-board/acme', 'https://visa.wd5.myworkdayjobs.com/wday/cxs/visa/Visa/job/Austin-TX/Software-Engineer_REF1']);
  assert.equal(await postingOpen(postingIdentity(workday), workday, async () => Response.json({jobPostingInfo:{posted:false}})), false);
  const gone = Object.assign(new Error('HTTP 422'), {status:422});
  assert.equal(await postingOpen(postingIdentity(workday), workday, async () => { throw gone; }), false);
  await assert.rejects(() => postingOpen(postingIdentity(workday), workday, async () => { throw Object.assign(new Error('HTTP 503'), {status:503}); }));
});

test('a passing outage needs attention only after two check intervals; a gone board at once, and Workday 422 counts as gone', async () => {
  const board = {...detectSource('https://job-boards.greenhouse.io/acme'), name:'Acme', enabled:true, interval:10};
  await db.sources.add(board);
  const started = new Date(Date.now() - 5 * 60_000).toISOString();
  await sourceFailure(board, Object.assign(new Error('HTTP 503'), {status:503}), 0, started);
  const failing = await db.sources.get(board.id);
  assert.equal(failing.transient, true);
  assert.equal(needsAttention(failing), false);
  assert.equal(needsAttention(failing, Date.now() + 60 * 60_000), false, 'a quiet board is checked hourly');
  assert.equal(needsAttention(failing, Date.now() + 3 * 3_600_000), true);
  await db.sources.update(board.id, {failures:0, failingSince:null});
  await sourceFailure(board, Object.assign(new Error('HTTP 404'), {status:404}), 0, nowISO());
  assert.equal(needsAttention(await db.sources.get(board.id)), true);
  const site = {...big, enabled:true};
  await db.sources.add(site);
  const longAgo = new Date(Date.now() - 2 * DAY).toISOString();
  await db.sources.update(site.id, {failingSince:longAgo});
  await sourceFailure(site, Object.assign(new Error('HTTP 422'), {status:422}), 0, nowISO());
  assert.equal((await db.sources.get(site.id)).dormant, true);
});

test('a lasting 403 moves only an automatic board to weekly retries until it recovers', async () => {
  const now = Date.now(), failingSince = new Date(now - 2 * DAY).toISOString();
  const auto = {...detectSource('https://job-boards.greenhouse.io/auto'), auto:true, addedBy:'Directory', failingSince};
  const manual = {...detectSource('https://job-boards.greenhouse.io/manual'), addedBy:'You', failingSince};
  await db.sources.bulkAdd([auto,manual]);
  const forbidden = Object.assign(new Error('HTTP 403'), {status:403});
  for (const board of [auto,manual]) await sourceFailure(board, forbidden, 0, nowISO());
  const dormant = await db.sources.get(auto.id);
  assert.equal(dormant.dormant, true);
  assert.ok(dormant.nextAt >= now + DORMANT_RETRY_MS);
  assert.equal(needsAttention(dormant), false);
  assert.equal((await db.sources.get(manual.id)).dormant, false);
  assert.equal(needsAttention(await db.sources.get(manual.id)), true);
  await saveSnapshot(auto, {items:[]}, 0);
  assert.equal((await db.sources.get(auto.id)).dormant, false);
});

test('a 429 records a future retry time and another result clears it', async () => {
  const board = detectSource('https://job-boards.greenhouse.io/limited');
  const now = Date.now(), retryAt = now + 2 * 3_600_000;
  await db.sources.add(board);
  const limit = retryAt => Object.assign(new Error('HTTP 429'), {status:429,retryAt});
  await sourceFailure(board, limit(retryAt), 0, nowISO());
  assert.equal((await db.sources.get(board.id)).rateLimitedUntil, retryAt);
  await sourceFailure(board, limit(Infinity), 0, nowISO());
  const fallback = (await db.sources.get(board.id)).rateLimitedUntil;
  assert.ok(fallback >= now + 3_600_000 && fallback <= Date.now() + 3_600_000);
  await saveSnapshot(board, {items:[]}, 0);
  assert.equal((await db.sources.get(board.id)).rateLimitedUntil, null);
  await sourceFailure(board, limit(retryAt), 0, nowISO());
  await sourceFailure(board, Object.assign(new Error('HTTP 403'), {status:403}), 0, nowISO());
  assert.equal((await db.sources.get(board.id)).rateLimitedUntil, null);
});

test('a board on a cooling host records the pause without recording a failure', async () => {
  const {runSource} = await import('../src/service.js');
  const board = detectSource('https://job-boards.greenhouse.io/cooling');
  const host = new URL(board.endpoint).hostname, expiresAt = Date.now() + 3_600_000;
  await db.runtime.add({id:'pause:'+host,kind:'host-pause',host,expiresAt});
  await db.sources.add(board);
  await assert.rejects(() => runSource(board.id,{generation:0}), {status:429,retryAt:expiresAt});
  const stored = await db.sources.get(board.id);
  assert.equal(stored.nextAt, expiresAt);
  assert.equal(stored.rateLimitedUntil, expiresAt);
  assert.equal(stored.errorStatus, undefined);
});
