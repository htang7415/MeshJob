import { canonicalUrl, publicUrl } from './domain.js';
import { isJobrightList, jobrightPosting } from './jobright.js';

// A board snapshot is what one read of a job board shows, as plain facts: the board, when it was read, whether the read
// was complete, and each posting's listed fields. Nothing in it depends on a user (no level, filter result, score or
// description), so the same snapshot can later come from a shared feed instead of this browser's own read (spec 3.3).
export const SNAPSHOT_FORMAT = 'meshjob.board-snapshot', SNAPSHOT_VERSION = 1;
const FACTS = ['url','title','company','location','locationDetails','locationCertain','countries','workMode','employmentType','salary','requisition',
  'postedAt','postedAfter','dateKind','evidenceUrl','updatedAt','postingLabel','postingLabelDay','ageFloor','listedAt','validThrough','attribution','sponsorship','official','levelHint'];

export const boardOf = source => Object.fromEntries(['id','provider','tenant','site','origin','endpoint','url','name']
  .filter(key => typeof source?.[key] === 'string' && source[key]).map(key => [key, source[key]]));
const present = value => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);
export const acceptsPostingUrl = (source, url, official) => !!publicUrl(url) ||
  (official===false&&isJobrightList(source)&&!!jobrightPosting(url));
// One posting's facts; its id is the provider's own id, else the canonical URL. Rows without a title or a public
// URL are left out and counted, so a listing where every row is malformed can be reported as an error.
export function postingOf(item, source) {
  const url = canonicalUrl(item?.url ?? '');
  if (!item?.title || !acceptsPostingUrl(source,url,item.official)) return null;
  const facts = {id:String(item.externalId || url).slice(0,300), url};
  for (const key of FACTS) {
    const value = key === 'levelHint' ? item.seniority : item[key];
    if (key !== 'url' && present(value)) facts[key] = value;
  }
  return facts;
}
// Build a snapshot from raw adapter rows. A read back to the posting window is complete only for postings listed since
// `since`: a posting missing there has closed, and nothing is known about older ones.
// Descriptions that some listings carry inline (Ashby, Lever, Hacker News) stay beside it, keyed by posting id, because a shared feed would not carry them.
export function toSnapshot(source, rows, {complete = true, total, since, observedAt = new Date().toISOString()} = {}) {
  const postings = [], descriptions = new Map();
  let invalid = 0;
  for (const row of rows) {
    const item = postingOf(row,source);
    if (!item) { invalid++; continue; }
    postings.push(item);
    if (row.jd && !descriptions.has(item.id)) descriptions.set(item.id, row.jd);
  }
  return {snapshot:{format:SNAPSHOT_FORMAT, version:SNAPSHOT_VERSION, board:boardOf(source), observedAt, complete, ...(complete && since ? {since} : {}),
    total:Number.isInteger(total) && total >= 0 ? total : postings.length, postings}, descriptions, invalid};
}
