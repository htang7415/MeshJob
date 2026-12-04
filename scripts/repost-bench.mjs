import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { db, updateSettings } from '../src/db.js';
import { saveSnapshot } from '../src/discovery.js';

const DAY = 86_400_000;
const at = Date.now();
const daysAgo = days => new Date(at - days * DAY).toISOString();

function board(number, listings, previousCount, retainedCount = 0, matchingCount = listings) {
  const tenant = 'bench-' + number;
  const endpoint = 'https://boards-api.greenhouse.io/v1/boards/' + tenant + '/jobs';
  const source = {id:'board:'+number, provider:'greenhouse', endpoint, enabled:true, lastCompleteAt:daysAgo(1/144)};
  const item = (n, matching = true) => {
    const key = 'greenhouse:' + tenant + ':' + n;
    return {key, keys:[key], url:'https://job-boards.greenhouse.io/'+tenant+'/jobs/'+n,
      title:(matching?'Software Engineer ':'Sales Associate ')+n, location:'Chicago, IL',
      countries:['United States'], official:true, postedAfter:daysAgo(2), requisition:'REQ-'+n};
  };
  const previous = Array.from({length:previousCount}, (_, i) => {
    const row = item(i+1);
    const active = i < retainedCount || i%2 === 0;
    return {...row, id:row.key, urls:[row.url], sourceIds:[source.id], firstSeenAt:daysAgo(3),
      members:{[source.id]:{key:row.key, active, official:true, firstSeenAt:daysAgo(3)}},
      official:active, active, repost:false, closedAt:active?null:daysAgo(1)};
  });
  const items = Array.from({length:listings}, (_, i) => {
    const retained = i < retainedCount;
    const row = item(retained?i+1:previousCount+i+1, i < matchingCount);
    // One new ID relists the final absent posting. The other new matching IDs miss.
    return i === retainedCount && i < matchingCount
      ? {...row, title:previous.at(-1).title, requisition:previous.at(-1).requisition}
      : row;
  });
  return {source, previous, snapshot:{items, since:daysAgo(31)}, matchingCount};
}

const full = [board(0, 2000, 200, 180, 220), board(1, 200, 20, 18, 24)];
for (let i=0; i<657; i++) {
  // Distribute the remaining 7,230 stored members across the small sources.
  const count = i<3 ? 12 : 11;
  full.push(board(i+2, count+2, count, count-2, count));
}

async function sample(boards) {
  await db.transaction('rw', db.sources, db.jobs, async () => {
    await db.sources.clear();
    await db.jobs.clear();
    await db.sources.bulkAdd(boards.map(({source}) => source));
    await db.jobs.bulkAdd(boards.flatMap(({previous}) => previous));
  });
  const start = performance.now();
  let longest = 0;
  const results = [];
  for (const {source,snapshot} of boards) {
    const readStart = performance.now();
    results.push(await saveSnapshot(source,snapshot,0));
    longest = Math.max(longest, performance.now()-readStart);
  }
  const elapsed = performance.now()-start;
  for (const [i,changed] of results.entries()) {
    assert.equal(changed.length, boards[i].matchingCount);
    assert.equal(changed.filter(({job,newJob}) => newJob && job.repost).length, 1);
  }
  return {elapsed,longest};
}

function stats(samples) {
  const values = [...samples].sort((a,b) => a-b);
  return 'median '+values[Math.floor(values.length/2)].toFixed(1)+' ms, range '+
    values[0].toFixed(1)+'–'+values.at(-1).toFixed(1)+' ms';
}

// saveSnapshot is the local part of a board read. Include real Dexie queries and writes
// against in-memory IndexedDB. Exclude fixture loading, provider I/O and candidate work.
try {
  await updateSettings({preferences:{titles:['Software Engineer']}});
  console.log('Local saveSnapshot wall time (one warmup and five measured runs per case)');
  for (const [label,boards] of [
    ['200 listings / 20 previous',[board(0,200,20,18,24)]],
    ['2,000 listings / 200 previous',[board(0,2000,200,180,220)]],
    ['2,000 listings / 2,000 previous (all new and eligible)',[board(0,2000,2000)]],
    ['Full refresh (659 sources, 7,450 stored jobs, 10,744 listings)',full]
  ]) {
    await sample(boards);
    const samples = [];
    for (let i=0; i<5; i++) samples.push(await sample(boards));
    console.log(label + ': ' + stats(samples.map(run => run.elapsed)));
    if (boards.length>1) console.log('  Slowest source per refresh: ' + stats(samples.map(run => run.longest)));
  }
} finally {
  db.close();
}
