import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CATALOG } from '../src/catalog.js';
import { computeDiscover } from '../src/discover-results.js';
import { PREFERENCES } from '../src/domain.js';
import { h1bRecord } from '../src/h1b.js';

export const BENCH_TIME=Date.parse('2026-12-04T18:00:00Z');

export function seededRandom(seed) {
  return () => {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  };
}

export function discoverFixture({count=8000,applications=80,seed=42,at=BENCH_TIME}={}) {
  const random=seededRandom(seed);
  const pick=values=>values[Math.floor(random()*values.length)];
  const hoursAgo=hours=>new Date(at-hours*3_600_000).toISOString();
  const boards=[
    ['greenhouse',(tenant,id)=>'https://job-boards.greenhouse.io/'+tenant+'/jobs/'+id],
    ['ashby',(tenant,id)=>'https://jobs.ashbyhq.com/'+tenant+'/00000000-0000-4000-8000-'+String(id).padStart(12,'0')],
    ['lever',(tenant,id)=>'https://jobs.lever.co/'+tenant+'/00000000-0000-4000-8000-'+String(id).padStart(12,'0')],
    ['workday',(tenant,id)=>'https://'+tenant+'.wd1.myworkdayjobs.com/en-US/Careers/job/USA/Engineer_R'+id],
    ['smartrecruiters',(tenant,id)=>'https://jobs.smartrecruiters.com/'+tenant+'/'+id+'-software-engineer'],
    ['workable',(tenant,id)=>'https://apply.workable.com/'+tenant+'/j/'+id.toString(16).toUpperCase().padStart(10,'0')+'/']
  ];
  const companies=['Stripe','Anthropic','Microsoft','Wayfair','FedEx','OpenAI'];
  const leadSource=CATALOG.find(source=>source.levels?.includes('Entry'));
  const sources=Array.from({length:659},(_,i)=>{
    const [provider,posting]=boards[i%boards.length];
    const name=companies[i]??'Employer '+i;
    return {id:'board:'+i,name,enabled:i%19!==0,provider,posting,tenant:name.toLowerCase().replaceAll(' ','')};
  });
  const screening=new Set();
  const description='Build reliable software with a small engineering team. Work across design, code review, and production operations. ';
  const jobs=Array.from({length:count},(_,i)=>{
    const source=pick(sources), id='job:'+i, externalId=400000+i;
    const location=pick(['Seattle, WA','New York, NY; Boston, MA','Remote — United States','Austin, TX / Toronto, Canada','Remote','London, UK','']);
    const lead=random()<0.04;
    const company=lead?pick(['Wayfair','FedEx','Unlisted Employer']):source.name;
    const title=pick(['Software Engineer, Platform','Machine Learning Engineer','Systems Engineer II','Staff Software Engineer','Data Scientist',
      'Product Designer','Senior Site Reliability Engineer','Software Developer','Security Engineer','Payroll Analyst']);
    const firstSeenAt=hoursAgo(random()<0.15?random()*2:random()*240);
    const url=lead&&i%2===0?'https://jobright.ai/jobs/info/'+externalId.toString(16).padStart(24,'0'):source.posting(source.tenant,externalId);
    const jd=random()<0.86?(description.repeat(10)+id).slice(-1024):'';
    const official=!lead, key=source.provider+':'+source.tenant+':'+externalId;
    const job={id,key,keys:[key],url,urls:[url],sourceIds:lead?[leadSource.id]:[source.id],company,title,
      provider:source.provider,official,lead,jd,jdHash:lead?'lead:'+title:null,location,locationCertain:!!location&&i%3!==0,
      active:random()>0.025,hidden:random()<0.025,firstSeenAt,
      workMode:location.startsWith('Remote')?'Remote':pick(['Hybrid','On-site','']),
      employmentType:pick(['Full-time','Full-time','Contract','']),seniority:pick(['Entry','Mid','Senior','Senior–Staff+','']),
      minYears:pick([null,1,3,5,8]),sponsorship:pick([null,{status:'Unknown'},{status:'Likely'},{status:'Not Supported'}]),
      ...(i%3===0&&location.includes(',')?{countries:[location==='London, UK'?'United Kingdom':'United States']}:{}),
      ...(i%4!==0&&official?{postedAt:firstSeenAt}:{}),
      ...(lead&&i%3!==0?{listedAt:firstSeenAt}:{}),
      ...(i%5===0?{match:{score:pick([64,75,85,95])}}:{})};
    if(official&&source.provider==='workday'&&i%5===0) {
      const day=new Date(at).toISOString().slice(0,10);
      Object.assign(job,{postingLabelDay:day,postingLabel:'Posted today',postedAfter:day+'T12:00:00Z',
        postedAt:day,dateEvidence:{kind:'Workday.startDate',date:day,precision:'day',earliest:day+'T12:00:00Z'}});
    }
    if(official&&(!jd||location==='Remote')&&random()<0.75) screening.add(id);
    return job;
  });
  const apps=Array.from({length:applications},(_,i)=>{
    const job=jobs[Math.floor(i*jobs.length/applications)];
    return {id:'app:'+i,jobId:i%3===0?undefined:job.id,company:job.company,title:job.title,
      ...(i%3===0?{url:job.url}:{}),status:'Applied'};
  });
  const preferences={...PREFERENCES,titles:['Software Engineer','Data Scientist','Machine Learning Engineer'],
    aliases:['Platform Engineer'],seniority:['Entry','Mid','Senior'],workMode:['Remote','Hybrid'],
    excludeTitles:['Intern'],excludeCompanies:['Employer 12'],freshnessHours:168,sponsorship:'Required'};
  return {config:{mode:'Active',preferences},jobs,apps,sources:[...sources.map(({posting,...source})=>source),leadSource],screening};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const table=JSON.parse(readFileSync(new URL('../data/h1b.json',import.meta.url),'utf8'));
  const h1bHint=job=>!job.sponsorship?.status||job.sponsorship.status==='Unknown'?h1bRecord(table,job.company):null;
  const runs=Number(process.argv[2]??7);
  const samples=new Map();
  for(let run=0;run<runs;run++) {
    const data=discoverFixture();
    const measure=(label,current=data,query='')=>{
      const start=performance.now();
      const result=computeDiscover(current,{now:()=>BENCH_TIME,query,h1bHint});
      const elapsed=performance.now()-start;
      if(!samples.has(label)) samples.set(label,[]);
      samples.get(label).push(elapsed);
      return result.count;
    };
    if(!measure('First render')) throw new Error('Benchmark should show matching jobs');
    // Table cache snapshots and settings reads return new containers on a tab switch.
    measure('Unchanged render',{...data,jobs:[...data.jobs],apps:structuredClone(data.apps),
      config:structuredClone(data.config),sources:structuredClone(data.sources)});
    measure('One preference change',{...data,config:{...data.config,preferences:{...data.config.preferences,freshnessHours:72}}});
    for(const query of ['s','so','sof','soft','softw']) measure('Query '+query,data,query);
  }
  console.log('8,000 jobs and 80 applications. Wall time in ms over '+runs+' fresh datasets.');
  for(const [label,values] of samples) {
    const ordered=[...values].sort((a,b)=>a-b);
    console.log(label.padEnd(22)+' median '+ordered[Math.floor(values.length/2)].toFixed(1)+
      ' | first sample '+values[0].toFixed(1)+' | range '+ordered[0].toFixed(1)+'–'+ordered.at(-1).toFixed(1));
  }
}
