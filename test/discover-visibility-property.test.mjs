import assert from 'node:assert/strict';
import test from 'node:test';
import { BENCH_TIME, discoverFixture, seededRandom } from '../scripts/discover-bench.mjs';
import { discoverVisibility, sidebarNewJobs } from '../src/discover-visibility.js';
import { usStatus } from '../src/domain.js';
import { trackedJobs } from '../src/tracker.js';

test('Side Panel results are a subset of US Discover results and exclude tracked jobs',()=>{
  const random=seededRandom(15705);
  for(let i=0;i<12;i++) {
    const seed=Math.floor(random()*1_000_000);
    const at=BENCH_TIME+i*3_600_000;
    const {config:{preferences},jobs,apps,screening}=discoverFixture({count:180,applications:16,seed,at});
    const tracked=trackedJobs(jobs,apps);
    const visible=new Set();
    for(const job of jobs) {
      const state=discoverVisibility(job,preferences,{at,screening,tracked});
      if(state!=='visible') continue;
      const example=JSON.stringify({seed,job,state});
      assert.equal(tracked.has(job.id),false,example);
      assert.equal(usStatus(job),'us',example);
      visible.add(job.id);
    }
    const panel=sidebarNewJobs(jobs,preferences,tracked,at);
    for(const job of panel) assert.ok(visible.has(job.id),JSON.stringify({seed,job}));
  }
});
