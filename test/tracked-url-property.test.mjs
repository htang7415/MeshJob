import assert from 'node:assert/strict';
import test from 'node:test';
import { BENCH_TIME, seededRandom } from '../scripts/discover-bench.mjs';
import { discoverVisibility } from '../src/discover-visibility.js';
import { PREFERENCES } from '../src/domain.js';
import { applicationJobKey } from '../src/source-identity.js';
import { trackedJobs } from '../src/tracker.js';

test('posting URL variants keep tracked jobs out of Discover and preserve distinct postings',()=>{
  const random=seededRandom(15702);
  const at=BENCH_TIME, postedAt=new Date(at-3_600_000).toISOString();
  const preferences={...PREFERENCES,titles:['Software Engineer']};
  for(let i=0;i<32;i++) {
    const id=100000+Math.floor(random()*800000);
    const gh=n=>'https://job-boards.greenhouse.io/alder/jobs/'+n;
    const wd=n=>'https://alder.wd5.myworkdayjobs.com/Careers/job/Chicago/Engineer_R'+n;
    const ashby=n=>'https://jobs.ashbyhq.com/alder/00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const digitalOcean=n=>'https://job-boards.greenhouse.io/digitalocean98/jobs/'+n;
    for(const [url,variant,other] of [
      [gh(id),gh(id).replace('boards.greenhouse','boards.eu.greenhouse'),gh(id+1)],
      [gh(id),gh(id).replace('job-boards.greenhouse','boards.eu.greenhouse'),gh(id).replace('/alder/','/birch/')],
      [wd(id),wd(id).replace('/Careers/job/','/en-US/Careers/details/'),wd(id+1)],
      // The same requisition on another site of the tenant is the same posting; another requisition there is not.
      [wd(id),wd(id).replace('/job/','/details/'),wd(id+1).replace('/Careers/','/Other/')],
      [ashby(id),ashby(id)+'/application',ashby(id+1)],
      [digitalOcean(id),'https://www.digitalocean.com/careers/position/apply/?gh_jid='+id,digitalOcean(id+1)],
      [gh(id),'https://boards.eu.greenhouse.io/embed/job_app?for=alder&token='+id,gh(id+1)]
    ]) {
      const alias=variant+(variant.includes('?')?'&':'?')+'utm_source=fixture#form';
      const example=JSON.stringify({url,alias,other});
      const application={id:'app',url,company:'Alder Labs LLC',title:'Software Engineer',status:'Applied'};
      const job={id:'alias',url:alias,active:true,official:true,company:'Alder Labs',title:'Software Engineer',
        countries:['United States'],postedAt,firstSeenAt:postedAt};
      if(!alias.includes('/embed/')) assert.equal(applicationJobKey(alias),applicationJobKey(url),example);
      assert.notEqual(applicationJobKey(other),applicationJobKey(url),example);
      const distinct={...job,id:'other',url:other};
      const tracked=trackedJobs([job,distinct],[application]);
      assert.equal(discoverVisibility(job,preferences,{at,tracked}),'hidden',example);
      assert.equal(discoverVisibility(distinct,preferences,{at,tracked}),'visible',example);
    }
  }
});
