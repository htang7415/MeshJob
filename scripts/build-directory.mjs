// Builds data/directory.json, the employer directory bundled with MeshJob: every board on a supported platform
// (Greenhouse, Ashby, Lever, Workday, SmartRecruiters, Workable) that the public early-career lists have ever linked,
// plus the catalog. A new install scans these boards slowly and starts checking a board often once it posts a job
// that passes the user's filters (spec 3.2). Run before a release: node scripts/build-directory.mjs
import { writeFile } from 'node:fs/promises';
import { CATALOG } from '../src/catalog.js';
import { boardRoot, detectSource, postingIdentity } from '../src/sources.js';

const PROVIDERS = new Set(['greenhouse','ashby','lever','workday','smartrecruiters','workable']);
const JSON_LISTS = ['https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json'];
const MARKDOWN_LISTS = ['https://raw.githubusercontent.com/speedyapply/2027-SWE-College-Jobs/main/NEW_GRAD_USA.md',
  'https://raw.githubusercontent.com/speedyapply/2027-AI-College-Jobs/main/NEW_GRAD_USA.md'];
const boards = new Map();
function add(url, name, title, date) {
  let source;
  try { source = postingIdentity(url)?.source ?? detectSource(url); } catch { return; }
  if (!source || !PROVIDERS.has(source.provider)) return;
  const root = boardRoot(source);
  if (detectSource(root).id !== source.id) throw new Error('Board root does not round-trip: ' + root);
  const entry = boards.get(source.id) ?? {u:root, n:'', names:new Map(), titles:new Map(), d:''};
  if (name) entry.names.set(name, (entry.names.get(name) ?? 0) + 1);
  if (title && (!entry.titles.has(title) || entry.titles.get(title) < date)) entry.titles.set(title, date || '');
  if (date && date > entry.d) entry.d = date;
  boards.set(source.id, entry);
}
const day = seconds => Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString().slice(0,10) : '';
for (const url of JSON_LISTS) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ' answered HTTP ' + response.status);
  for (const row of await response.json()) if (typeof row?.url === 'string') add(row.url, row.company_name, row.title, day(row.date_posted));
}
for (const url of MARKDOWN_LISTS) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ' answered HTTP ' + response.status);
  for (const match of (await response.text()).matchAll(/https:\/\/[^\s<>"')\]|]+/g)) add(match[0], '', '', '');
}
for (const entry of CATALOG) add(entry.url, entry.name, '', '');
const entries = [...boards.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([, entry]) => ({
  u:entry.u, n:[...entry.names].sort((a,b) => b[1]-a[1])[0]?.[0] ?? '',
  t:[...entry.titles].sort((a,b) => b[1].localeCompare(a[1])).slice(0,5).map(([title]) => title.slice(0,120)),
  ...(entry.d ? {d:entry.d} : {})
}));
const version = new Date().toISOString().slice(0,10);
await writeFile(new URL('../data/directory.json', import.meta.url), JSON.stringify({format:'meshjob.directory',version:1,built:version,boards:entries}) + '\n');
const count = {};
for (const entry of entries) { const provider = detectSource(entry.u).provider; count[provider] = (count[provider] ?? 0) + 1; }
console.log(entries.length + ' boards', JSON.stringify(count));
