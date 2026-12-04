// Builds data/h1b.json from the USCIS H-1B Employer Data Hub: for each employer, the H-1B petitions for new hires
// (new employment plus change of employer) USCIS approved in the two latest complete fiscal years, at least two. The public hub view
// exports one fiscal year as CSV (about 100 MB, one row per employer, address and measure); downloads are kept in
// MESHJOB_H1B_CACHE and reused. Run before a release:
// MESHJOB_H1B_CACHE=<dataset dir> [MESHJOB_H1B_YEARS=2025,2026] node scripts/build-h1b.mjs
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { H1B_FORMAT, employerKey } from '../src/h1b.js';

const cache = process.env.MESHJOB_H1B_CACHE;
if (!cache) throw new Error('Set MESHJOB_H1B_CACHE to a folder for the USCIS downloads.');
// A fiscal year ends on 30 September; by default the two latest complete ones.
const now = new Date(), complete = now.getUTCFullYear() - (now.getUTCMonth() >= 9 ? 0 : 1);
const years = (process.env.MESHJOB_H1B_YEARS ?? [complete - 1, complete].join(',')).split(',').map(Number).sort();
const VIEW = 'https://bigdataanalyticspub-sb.uscis.dhs.gov/views/H1BEmployerDataHub-Final/H1BPublic.csv';
// The view's fiscal year field is named with three trailing spaces.
const yearUrl = year => VIEW + '?' + encodeURIComponent('Fiscal Year   ') + '=' + year;
const HIRES = new Set(['New Employment Approval', 'Change of Employer Approval']);

function fields(line) {
  const out = [];
  let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"' && line[i + 1] === '"') { value += '"'; i++; } else if (c === '"') quoted = false; else value += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { out.push(value); value = ''; }
    else value += c;
  }
  out.push(value);
  return out;
}

await mkdir(cache, {recursive:true});
const employers = new Map();
for (const year of years) {
  const file = join(cache, 'h1b-' + year + '.csv');
  if (!existsSync(file)) {
    const response = await fetch(yearUrl(year));
    if (!response.ok || !/csv/.test(response.headers.get('content-type') ?? '')) throw new Error('USCIS answered ' + response.status + ' for FY' + year);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(file + '.part'));
    await rename(file + '.part', file);
  }
  let header, rows = 0;
  for await (const line of createInterface({input:createReadStream(file, 'utf8'), crlfDelay:Infinity})) {
    const row = fields(line.replace(/^﻿/, ''));
    if (!header) { header = row.map(name => name.trim()); continue; }
    const at = name => row[header.indexOf(name)];
    if (Number(at('Fiscal Year')) !== year) throw new Error('FY' + year + ' export holds another year: ' + at('Fiscal Year'));
    rows++;
    if (!HIRES.has(at('Measure Names'))) continue;
    const count = Number(String(at('Measure Values')).replace(/,/g, ''));
    // "X LLC DBA Y" names two employers.
    for (const name of String(at('Employer (Petitioner) Name')).split(/\s+d\s*[/.]?\s*b\s*[/.]?\s*a\.?\s+/i)) {
      const key = employerKey(name);
      if (key && count > 0) employers.set(key, (employers.get(key) ?? 0) + count);
    }
  }
  if (rows < 100_000) throw new Error('FY' + year + ' export looks incomplete: ' + rows + ' rows.');
  console.log('FY' + year, rows, 'rows');
}
// One approval in two years is weak evidence and often a small firm that shares a name with another employer.
const MIN_HIRES = 2;
const sorted = Object.fromEntries([...employers].filter(([, count]) => count >= MIN_HIRES).sort((a, b) => a[0].localeCompare(b[0])));
const data = {format:H1B_FORMAT, version:1, built:new Date().toISOString().slice(0, 10), years,
  source:'USCIS H-1B Employer Data Hub', employers:sorted};
await writeFile(new URL('../data/h1b.json', import.meta.url), JSON.stringify(data));
console.log(Object.keys(sorted).length, 'employers with at least', MIN_HIRES, 'approvals');
