// H-1B history (spec 3.6): how many H-1B petitions for new hires (new employment and change of employer) USCIS
// approved for an employer in the last two fiscal years, from its public H-1B Employer Data Hub. It is a hint that
// an employer has sponsored before, never a filter: startups often sponsor before they have any record, and a
// posting's own statement always comes first. scripts/build-h1b.mjs builds data/h1b.json; it ships with the extension.
export const H1B_FORMAT = 'meshjob.h1b';
const SUFFIX = /\s+(?:incorporated|inc|llc|l l c|llp|lp|l p|ltd|limited|corp|corporation|co|company|and|plc|pllc|pc|pbc|na|n a|opco|gmbh|ag|sa|bv)$/;
// Employer names are matched whole after dropping legal endings, so "Stripe, Inc." and "STRIPE LLC" are one employer,
// "Anthropic" matches "ANTHROPIC PBC" and "OpenAI" "OPENAI OPCO LLC".
export function employerKey(name) {
  let key = String(name ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ')
    .replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the\s+/, '');
  key = ' ' + key;
  for (let before = ''; before !== key;) { before = key; key = key.replace(SUFFIX, ''); }
  key = key.trim();
  return key.length >= 2 ? key : '';
}
// The record for a job's employer, or null. A brand that is the start of exactly one legal name ("Marvell" for
// "Marvell Semiconductor", "Booz Allen" for "Booz Allen Hamilton") matches it, and the record names that legal name;
// a brand starting several ("Apex", "Meta") matches none rather than guess.
const prefixes = new WeakMap();
export function h1bRecord(table, company) {
  const key = employerKey(company);
  if (!key || !table?.employers) return null;
  const count = table.employers[key];
  if (count) return {count, years:table.years};
  const legal = uniquePrefix(table, key);
  return legal ? {count:table.employers[legal], years:table.years, legal} : null;
}
function uniquePrefix(table, key) {
  let cache = prefixes.get(table);
  if (!cache) prefixes.set(table, cache = {keys:Object.keys(table.employers).sort(), found:new Map()});
  if (cache.found.has(key)) return cache.found.get(key);
  // Keys starting with "key " sit together in sorted order, from the first one not below it.
  const start = key + ' ', {keys} = cache;
  let low = 0, high = keys.length;
  while (low < high) { const mid = (low + high) >> 1; if (keys[mid] < start) low = mid + 1; else high = mid; }
  const legal = keys[low]?.startsWith(start) && !keys[low + 1]?.startsWith(start) ? keys[low] : null;
  cache.found.set(key, legal);
  return legal;
}
const titled = key => key.replace(/\b[a-z]/g, letter => letter.toUpperCase());
// "309 new hires, FY2025–26 (USCIS)", shown beside the label "H-1B history"; a brand matched by its legal name says which.
export const h1bText = record => record.count.toLocaleString() + ' new hires' + (record.legal ? ' as ' + titled(record.legal) : '') +
  ', FY' + record.years[0] + '–' + String(record.years.at(-1)).slice(2) + ' (USCIS)';
