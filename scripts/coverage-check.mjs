import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { canonicalUrl, lastChecked, needsAttention, normalized, titleMatch, usStatus } from '../src/domain.js';
import { collect, fetchPublic, postingIdentity } from '../src/sources.js';
import { checkStorage } from './test-storage.mjs';

const [input, flag, output, ...extra] = process.argv.slice(2);
if (!input || (flag !== undefined && (flag !== '--out' || !output)) || extra.length) {
  console.error('Usage: node scripts/coverage-check.mjs <export.json> [--out <file>]');
  process.exit(1);
}
const data = JSON.parse(await readFile(input, 'utf8'));
if (data.format !== 'meshjob-coverage-export/1' || !data.preferences || !Array.isArray(data.sources) || !Array.isArray(data.jobs))
  throw new Error('Expected a MeshJob coverage export with sources, jobs and preferences.');
if (output) checkStorage([output]);

const DAY = 86_400_000;
const now = Date.now();
const providers = new Set(['greenhouse', 'ashby', 'lever', 'smartrecruiters']);
const enabled = data.sources.filter(source => source.enabled && !source.dormant);
const boards = enabled.filter(source => providers.has(source.provider));
const attention = enabled.filter(source => !lastChecked(source) || Date.parse(lastChecked(source)) < now - DAY || needsAttention(source, now))
  .map(source => ({name:source.name, url:source.url, lastChecked:lastChecked(source), error:source.error ?? null}));

function postingKeys(value, company, boardId, externalId) {
  const url = canonicalUrl(value);
  if (!url) return [];
  const posting = postingIdentity(url);
  const trailing = /(?:^|[-/_])([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|\d+)(?:\/apply)?$/i.exec(new URL(url).pathname)?.[1];
  const id = String(posting?.externalId ?? externalId ?? trailing ?? '').toLowerCase();
  const board = posting?.source.id ?? boardId;
  const employer = normalized(company);
  return [url, ...(board && id ? [JSON.stringify([board, id])] : []),
    ...(employer && id ? [JSON.stringify([employer, id])] : [])];
}

const stored = new Map();
for (const job of data.jobs) {
  for (const value of [job.url, job.applyUrl, ...(job.urls ?? [])]) {
    for (const key of postingKeys(value, job.company)) {
      const current = stored.get(key);
      if (!current || job.firstSeenAt && (!current.firstSeenAt || job.firstSeenAt < current.firstSeenAt))
        stored.set(key, job);
    }
  }
}

let nextRequest = 0;
async function fetcher(url, options) {
  const delay = nextRequest - Date.now();
  if (delay > 0) await wait(delay);
  try {
    return await fetchPublic(url, options);
  } finally {
    nextRequest = Date.now() + 1500;
  }
}

const missing = [], late = [], failed = [];
let checked = 0, expected = 0;
for (const source of boards) {
  try {
    const {items, partial} = await collect(source, {fetcher, full:true});
    if (!items || partial) throw new Error('The board did not return a complete listing.');
    checked++;
    for (const job of items) {
      const posted = Date.parse(job.postedAt);
      if (!(posted >= now - 7 * DAY && posted <= now) || usStatus(job) !== 'us' ||
        !titleMatch(job.title, data.preferences)) continue;
      expected++;
      const keys = [...postingKeys(job.url, job.company, source.id, job.externalId),
        ...postingKeys(job.applyUrl, job.company, source.id, job.externalId)];
      const matches = keys.map(key => stored.get(key)).filter(Boolean);
      const firstSeenAt = matches.map(match => match.firstSeenAt).filter(Boolean).sort()[0];
      const row = {board:source.name, title:job.title, url:job.url, postedAt:job.postedAt, lastChecked:lastChecked(source)};
      if (!matches.length) missing.push(row);
      else if (Date.parse(firstSeenAt) - posted > DAY) late.push({...row, firstSeenAt});
    }
  } catch (error) {
    failed.push({board:source.name, url:source.url, status:error.status || null, error:error.message});
    if ([403, 429].includes(error.status)) break;
  }
}

const recall = expected ? (expected - missing.length) / expected : null;
const report = {exportedAt:data.exportedAt, recall, expected, found:expected - missing.length,
  boards:{eligible:boards.length, checked}, missing, late, attention, failed};
const json = JSON.stringify(report, null, 2) + '\n';
process.stdout.write(json);
if (output) await writeFile(output, json);
if (missing.length || attention.length || failed.length) process.exitCode = 1;
