import { db, guarded } from './db.js';
import { DISCOVERY_HOURS, nowISO } from './domain.js';
import { BOARD_PROVIDERS } from './discovery.js';
import { boardRoot, detectSource, postingIdentity } from './sources.js';

// The employer directory: boards on supported platforms that lists, the bundled directory and searches have shown.
// A directory board is only looked at, slowly (every 6 hours where an unchanged board answers 304, daily elsewhere,
// Workday's newest pages only); its jobs are not stored. Once it lists a recent job it becomes
// a source and is checked at the normal cadence (spec 3.2).
const HOUR = 3_600_000, DAY = 24 * HOUR;
const CHEAP = new Set(['greenhouse','ashby','lever']);
export const sweepEvery = provider => CHEAP.has(provider) ? 6 * HOUR : DAY;
export const DIRECTORY_LIMIT = 10_000, DIRECTORY_KEEP_MS = 180 * DAY;
const recentLead=(entry,now)=>Date.parse(entry.listedAt)>=now-DISCOVERY_HOURS*HOUR;
const firstLook=(entry,now,random)=>now+Math.floor(random()*(recentLead(entry,now)?30*60_000:6*HOUR));

export function entryOf(url, {name = '', titles = [], listedAt = null, from = 'List'} = {}) {
  let source;
  try { source = postingIdentity(url)?.source ?? detectSource(url); } catch { return null; }
  if (!source || !BOARD_PROVIDERS.has(source.provider)) return null;
  return {id:source.id, url:boardRoot(source), provider:source.provider, name:String(name || '').slice(0,150),
    titles:[...new Set(titles.filter(Boolean).map(title => String(title).slice(0,120)))].slice(0,5), listedAt:listedAt || null, from};
}
// Boards identified by a recent listing are checked sooner.
export function directoryFrom(rows, now=Date.now()) {
  const entries = new Map(), due = new Set();
  for (const {job} of rows) {
    const entry = entryOf(job.url, {name:job.company, titles:[job.title], listedAt:job.listedAt || job.postedAt});
    if (!entry) continue;
    const known = entries.get(entry.id);
    if (known) {
      known.titles = [...new Set([...known.titles, ...entry.titles])].slice(0,5);
      if ((entry.listedAt ?? '') > (known.listedAt ?? '')) known.listedAt = entry.listedAt;
    } else entries.set(entry.id, entry);
    if (recentLead(entry,now)) due.add(entry.id);
  }
  return {entries:[...entries.values()], due};
}
export async function mergeDirectory(entries, generation, {due = new Set(), now = Date.now(), random = Math.random} = {}) {
  if (!entries.length) return 0;
  return guarded(generation, [db.directory], async () => {
    const existing = new Map((await db.directory.bulkGet(entries.map(entry => entry.id))).filter(Boolean).map(row => [row.id, row]));
    const rows = [];
    let added = 0;
    for (const entry of entries) {
      const known = existing.get(entry.id);
      const soon = due.has(entry.id) ? now + Math.floor(random() * 5 * 60_000) : null;
      if (!known) {
        added++;
        rows.push({...entry, state:'waiting', addedAt:nowISO(), lastSeenAt:nowISO(), failures:0,
          nextAt:soon ?? firstLook(entry, now, random)});
        continue;
      }
      const titles = [...new Set([...entry.titles, ...(known.titles ?? [])])].slice(0,5);
      const listedAt = (entry.listedAt ?? '') > (known.listedAt ?? '') ? entry.listedAt : known.listedAt;
      rows.push({...known, name:known.name || entry.name, titles, listedAt, lastSeenAt:nowISO(),
        nextAt:known.state === 'waiting' && soon != null && soon < known.nextAt ? soon : known.nextAt});
    }
    await db.directory.bulkPut(rows);
    return added;
  }) ?? 0;
}
// The bundled directory is merged once per build of it.
export async function seedDirectory(generation, load, options) {
  const data = await load();
  if (data?.format !== 'meshjob.directory' || !Array.isArray(data.boards)) throw new Error('The bundled directory is invalid.');
  if ((await db.runtime.get('directory:seeded'))?.built === data.built) return 0;
  const entries = data.boards.map(row => entryOf(row.u, {name:row.n, titles:row.t ?? [], listedAt:row.d ? row.d + 'T00:00:00.000Z' : null, from:'Bundled'})).filter(Boolean);
  const added = await mergeDirectory(entries, generation, options);
  await guarded(generation, [db.runtime], () => db.runtime.put({id:'directory:seeded', kind:'directory', built:data.built, at:nowISO(), expiresAt:8.64e15}));
  return added;
}
// Boards not shown by any list for 180 days and never matched leave; so do boards gone three times in a row.
export async function pruneDirectory(generation, now = Date.now()) {
  return guarded(generation, [db.directory], async () => {
    const cutoff = new Date(now - DIRECTORY_KEEP_MS).toISOString();
    await db.directory.filter(row => row.state !== 'tracked' && !row.matchedAt && (row.lastSeenAt ?? '') < cutoff || row.state === 'gone' && row.failures >= 3).delete();
    const extra = await db.directory.count() - DIRECTORY_LIMIT;
    if (extra > 0) {
      const oldest = (await db.directory.filter(row => row.state !== 'tracked').toArray()).sort((a,b) => (a.lastSeenAt ?? '').localeCompare(b.lastSeenAt ?? '')).slice(0, extra);
      await db.directory.bulkDelete(oldest.map(row => row.id));
    }
  });
}
