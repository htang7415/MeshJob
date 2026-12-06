import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { careerIndex, careerIndexFetch, readCareerIndex } from '../src/career-indexes.js';
import { db } from '../src/db.js';
import { DISCOVERY_EMPLOYERS, PUBLIC_CAREER_INDEXES } from '../src/default-job-boards.js';
import { officialEmployerMatches, officialPosting } from '../src/official-postings.js';
import { runSource, scopedFetch, tick } from '../src/service.js';
import { collect, detectSource, jsonPostings, respectCareerRobots } from '../src/sources.js';

const fixtures=[
  ['Netflix','https://explore.jobs.netflix.net','/careers/sitemap.xml?domain=netflix.com&microsite=netflix.com',
    '/careers/job/123-role-los-gatos-united-states?domain=netflix.com&microsite=netflix.com','123','Netflix Inc.',
    '/careers?domain=netflix.com'],
  ['Eaton','https://eaton.eightfold.ai','/careers/sitemap.xml?domain=eaton.com',
    '/careers/job/456-role-usa-ohio?domain=eaton.com','456','Eaton Corporation','/careers?domain=eaton.com'],
  ['Deere & Company','https://careers.deere.com','/careers/sitemap.xml?domain=johndeere.com',
    '/careers/job/789-role-remote-usa?domain=johndeere.com','789','John Deere','/careers?domain=johndeere.com'],
  ['Ericsson','https://jobs.ericsson.com','/careers/sitemap.xml?domain=ericsson.com',
    '/careers/job/345-role-austin-united-states?domain=ericsson.com','345','Ericsson','/careers?domain=ericsson.com'],
  ['Charles Schwab','https://www.schwabjobs.com','/sitemap-jobs.xml',
    '/job/austin/engineer/33727/12345','12345','Schwab','/category/engineering-jobs/33727/1'],
  ['UnitedHealth Group','https://careers.unitedhealthgroup.com','/sitemap.xml',
    '/job/minnetonka/engineer/34088/67890','67890','Optum','/job/minnetonka/engineer/1/67890'],
  ["Moody's",'https://careers.moodys.com','/en/sitemap.xml',
    '/en/job/new-york/analyst/2760/45678','45678',"Moody's Corporation",'/en/job/new-york/analyst/2760'],
  ['Chewy','https://careers.chewy.com','/sitemap.xml',
    '/us/en/job/R1234/Engineer','R1234','Chewy Inc.','/us/en/category/engineering'],
  ['Honda','https://careers.honda.com','/sitemap.xml',
    '/us/en/job/4567/Engineer','4567','American Honda Motor Co., Inc.','/us/en/job/R4567/Engineer'],
  ['Eli Lilly','https://careers.lilly.com','/us/en/sitemap_index.xml',
    '/us/en/job/R-900001/Senior-Advisor-Clinical-Pharmacology-remote','R-900001','Lilly','/us/en/category/research'],
  ['Truist','https://careers.truist.com','/us/en/sitemap_index.xml',
    '/us/en/job/TBJTBFUSR0900003EXTERNALENUS/Lead-Software-Engineer','TBJTBFUSR0900003EXTERNALENUS','Truist Bank','/us/en/search-results'],
  ['Charter Communications','https://jobs.spectrum.com','/sitemap.xml',
    '/job/orange-city/retail-sales-specialist-bilingual-spanish/4673/900000000147','900000000147','Spectrum','/category/retail-jobs/4673/1'],
  ['Lam Research','https://careers.lamresearch.com','/careers/sitemap.xml?domain=lamresearch.com',
    '/careers/job/9000000000153-laboratory-service-engineer-3-rf-systems-us-ca-fremont-1003-?domain=lamresearch.com',
    '9000000000153','Lam Research Corporation','/careers?domain=lamresearch.com']
];
const indexFor=name=>PUBLIC_CAREER_INDEXES.find(source=>source.name===name);
const escapeLoc=url=>url.replaceAll('&','&amp;');
const urlset=(...rows)=>'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+rows.map(([url,modified])=>
  '<url><loc>'+escapeLoc(url)+'</loc>'+(modified?'<lastmod>'+modified+'</lastmod>':'')+'</url>').join('')+'</urlset>';
const sitemapindex=(...urls)=>'<sitemapindex>'+urls.map(url=>'<sitemap><loc>'+escapeLoc(url)+'</loc></sitemap>').join('')+'</sitemapindex>';

for(const [name,origin,sitemapPath,path,id,alias,nonJob] of fixtures) {
  test(name+' is bundled and recognizes its official job URLs',async()=>{
    const source=indexFor(name);
    const postingUrl=origin+path;
    const tracked=postingUrl+(path.includes('?')?'&':'?')+'utm_source=fixture&source=ad';
    const expected={company:name,id,key:'official-career:'+name.toLowerCase()+':'+id.toLowerCase(),url:postingUrl};
    assert.deepEqual(officialPosting(tracked),expected);
    assert.equal(officialPosting('https://other.example'+path),null);
    assert.equal(officialPosting(origin+nonJob),null);
    assert.ok(officialEmployerMatches(expected,alias));
    assert.equal(detectSource(postingUrl).provider,'careers');
    const detected=detectSource(origin+sitemapPath);
    assert.equal(detected.provider,'careers');
    assert.equal(careerIndex(detected),source);
    assert.ok(DISCOVERY_EMPLOYERS.some(row=>row.id===source.id&&row.name===name));
    assert.equal(source.interval,60);
    assert.equal(source.sitemapPath,sitemapPath);
    if(source.usHint) assert.ok(source.usHint.test(postingUrl));

    const leads=await readCareerIndex(source,async url=>{
      if(url===origin+'/robots.txt') return new Response('User-agent: *\nAllow: /');
      assert.equal(url,origin+sitemapPath);
      return new Response(urlset([origin+nonJob],[tracked,'2026-11-26']));
    });
    assert.deepEqual(leads,[{...expected,publishedDay:undefined}]);
  });
}

test('alternate posting forms and employer aliases resolve to the same companies',()=>{
  assert.equal(officialPosting('https://careers.moodys.com/job/new-york/analyst/2760/45678').company,"Moody's");
  assert.equal(officialPosting('https://careers.chewy.com/us/en/job/1234/Engineer').id,'1234');
  assert.equal(officialPosting('https://eaton.eightfold.ai/careers/job/456-role').url,
    'https://eaton.eightfold.ai/careers/job/456-role?domain=eaton.com');
  assert.ok(officialEmployerMatches({company:'UnitedHealth Group'},'UnitedHealthcare'));
});

test('a sitemap index checks robots and reads up to three same-origin job sitemaps',async()=>{
  const source={...indexFor('Netflix'),nonUsHint:/-canada(?:\?|$)/i};
  const {origin,sitemapPath}=source;
  const indexUrl=origin+sitemapPath;
  const child=path=>origin+'/careers/'+path;
  const excluded=child('sitemap-jobs-blocked.xml');
  const first=child('sitemap-jobs-1.xml?domain=netflix.com&part=1');
  const second=child('jobs-sitemap-2.xml');
  const third=child('sitemap-job-postings-3.xml');
  const fourth=child('sitemap-jobs-4.xml');
  const job=(id,slug)=>child('job/'+id+'-'+slug+'?domain=netflix.com');
  const [olderUs,foreign,newerUs,unknown]=[job(1,'engineer-usa-nevada'),job(2,'engineer-canada'),
    job(3,'engineer-remote-usa'),job(4,'engineer')];
  const responses=new Map([
    [origin+'/robots.txt','User-agent: *\nDisallow: /\nAllow: /careers\nDisallow: */sitemap-jobs-blocked.xml'],
    [indexUrl,sitemapindex('https://external.example/jobs.xml',child('sitemap-categories.xml'),excluded,first,first,second,third,fourth)],
    [first,urlset([olderUs,'2026-11-22'],[foreign,'2026-11-30'])],
    [second,urlset([unknown,'2026-11-29'])],
    [third,urlset([newerUs,'2026-11-25'])]
  ]);
  const visits=[];
  const leads=await readCareerIndex(source,async url=>{
    visits.push(url);
    assert.ok(responses.has(url),'Unexpected fetch '+url);
    return new Response(responses.get(url));
  });
  assert.deepEqual(visits,[origin+'/robots.txt',indexUrl,first,second,third]);
  assert.deepEqual(leads.map(lead=>lead.url),[newerUs,olderUs,unknown,foreign]);
});

for (const [name,paths] of [
  ['Eli Lilly',['R-900001/Senior-Advisor-Clinical-Pharmacology-remote',
    'R-900002/Director-Translational-Pharmacokinetics-DMPK-remote']],
  ['Truist',['TBJTBFUSR0900003EXTERNALENUS/Lead-Software-Engineer',
    'TBJTBFUSR0900002EXTERNALENUS/Relationship-Banker-Senior-Relationship-Banker-Example-Parkway',
    'TBJTBFUSR0900001EXTERNALENUS/Relationship-Banker-or-Senior-Relationship-Banker-Saturday-Required-Example-Crossroads']]
]) {
  test(name+' reads every numbered job sitemap in its index',async()=>{
    const source=indexFor(name);
    const lang=source.origin+'/us/en/';
    const children=paths.map((_,i)=>lang+'sitemap'+(i+1)+'.xml');
    const jobs=paths.map(path=>lang+'job/'+path);
    const blocked=lang+'sitemap99.xml';
    const responses=new Map([
      [source.origin+'/robots.txt','User-agent: *\nDisallow: */apply\nDisallow: /us/en/sitemap99.xml'],
      [source.endpoint,sitemapindex('https://external.example/us/en/sitemap1.xml',blocked,...children)],
      ...children.map((url,i)=>[url,urlset([jobs[i]])])
    ]);
    const visits=[];
    const leads=await readCareerIndex(source,async url=>{
      visits.push(url);
      assert.ok(responses.has(url),'Unexpected fetch '+url);
      return new Response(responses.get(url));
    });
    assert.deepEqual(visits,[source.origin+'/robots.txt',source.endpoint,...children]);
    assert.deepEqual(leads.map(lead=>lead.url),jobs);
    assert.equal(!!source.usHint,name==='Truist');
  });
}

test('Lam Research ranks US slugs ahead of more recently modified foreign listings',async()=>{
  const source=indexFor('Lam Research');
  const foreign=source.origin+'/careers/job/9000000000155-customer-service-representative-order-processing-order-fulfilment-my-batu-kawan-2700-2703-?domain=lamresearch.com';
  const fremont=source.origin+fixtures.find(([name])=>name==='Lam Research')[3];
  const tualatin=source.origin+'/careers/job/9000000000154-information-security-risk-analyst-us-or-tualatin-1034-?domain=lamresearch.com';
  const leads=await readCareerIndex(source,async url=>{
    if(url===source.origin+'/robots.txt') return new Response('User-agent: *\nDisallow: /\nAllow: /careers');
    assert.equal(url,source.endpoint);
    return new Response(urlset([foreign,'2026-12-01'],[fremont,'2026-11-28'],[tualatin,'2026-11-30']));
  });
  assert.deepEqual(leads.map(lead=>lead.url),[tualatin,fremont,foreign]);
});

test('sitemap limits apply to both the root and every child',async()=>{
  const source=indexFor('UnitedHealth Group');
  const indexUrl=source.origin+source.sitemapPath;
  const child=source.origin+'/sitemap-jobs.xml';
  const job=source.origin+'/job/minnetonka/engineer/34088/12345';
  const large=urlset([job])+' '.repeat(5_800_000);
  const fetcher=async url=>{
    if(url===source.origin+'/robots.txt') return new Response('User-agent: *\nAllow: /');
    if(url===indexUrl) return new Response(sitemapindex(child));
    assert.equal(url,child);
    return new Response(large);
  };
  assert.equal(source.maxBytes,8_000_000);
  assert.equal((await readCareerIndex(source,fetcher))[0].url,job);
  await assert.rejects(readCareerIndex({...source,maxBytes:undefined},fetcher),/exceeded the response limit/);
  await assert.rejects(readCareerIndex({...source,maxBytes:16},async url=>{
    assert.notEqual(url,child);
    return fetcher(url);
  }),/exceeded the response limit/);
});

test('a sitemap with no recognized postings keeps the existing error',async()=>{
  const source=indexFor('Chewy');
  await assert.rejects(readCareerIndex(source,async url=>url.endsWith('/robots.txt')?
    new Response('User-agent: *\nAllow: /'):new Response(urlset([source.origin+'/us/en/category/engineering']))),
  /No supported job links/);
});

test('the seed upgrade verifies sitemap leads from same-origin posting JSON-LD',async t=>{
  const source=indexFor('Netflix');
  const indexUrl=source.origin+source.sitemapPath;
  const job=(id)=>source.origin+'/careers/job/'+id+'-engineer-united-states?domain=netflix.com';
  const [usJob,foreignJob]=[job(1),job(2)];
  const posted=new Date(Date.now()-86_400_000).toISOString().slice(0,10);
  const modified=new Date().toISOString().slice(0,10);
  const visits=[];
  t.mock.method(globalThis,'fetch',async url=>{
    visits.push(url);
    if(url===source.origin+'/robots.txt') return new Response('User-agent: *\nDisallow: /\nAllow: /careers');
    if(url===indexUrl) return new Response(urlset([usJob,modified],[foreignJob,modified]));
    if(url===usJob||url===foreignJob) return new Response('<script type="application/ld+json">'+JSON.stringify({
      '@type':'JobPosting',url:url.split('?')[0],title:'Engineer',description:'Build software.',
      hiringOrganization:{name:'Netflix Inc.'},
      jobLocation:{address:url===usJob?{addressLocality:'Los Gatos',addressRegion:'CA',addressCountry:'US'}:
        {addressLocality:'Toronto',addressRegion:'ON',addressCountry:'CA'}},
      datePosted:posted
    })+'</script>');
    if(url==='chrome-extension://test/directory.json') return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    throw new Error('Unexpected fetch '+url);
  });
  const oldChrome=globalThis.chrome;
  globalThis.chrome={
    permissions:{contains:async({origins})=>origins.every(origin=>origin===source.origin+'/*')},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}
  };
  t.after(()=>{globalThis.chrome=oldChrome;});
  await db.runtime.put({id:'default-discovery-boards',kind:'directory',version:5});
  await tick();
  const saved=await db.sources.get(source.id);
  assert.equal(saved?.addedBy,'Bundled discovery');
  assert.equal(saved.error,null);
  const jobs=await db.jobs.toArray();
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].url,usJob);
  assert.equal(jobs[0].careerIndexId,source.id);
  assert.equal(jobs[0].official,true);
  assert.equal(jobs[0].dateEvidence.date,posted);
  assert.equal(jobs[0].dateEvidence.kind,'JobPosting.datePosted');
  assert.equal(jobs[0].dateEvidence.precision,'day');
  assert.deepEqual(visits.filter(url=>url.startsWith(source.origin)),[source.origin+'/robots.txt',indexUrl,usJob,foreignJob]);
});

const allowAll='User-agent: *\nAllow: /';
const detail=({title,company,description='Build software.',addressCountry='US',url})=>
  '<script type="application/ld+json">'+JSON.stringify({
    '@type':'JobPosting',title,url,description,hiringOrganization:{name:company},
    jobLocation:{address:{addressCountry}}
  })+'</script>';

function mockCareerFetch(t,source,fetcher) {
  t.mock.method(globalThis,'fetch',fetcher);
  const previous=globalThis.chrome;
  globalThis.chrome={permissions:{contains:async ({origins})=>origins.every(origin=>origin===source.origin+'/*')}};
  t.after(()=>{globalThis.chrome=previous;});
}

test('robots redirects are unavailable and a network error still blocks the check',async t=>{
  const source=detectSource('https://apply.careers.microsoft.com/careers/job/990000002-software-engineer');
  let mode='redirect', hits=0;
  const opaqueRedirect=()=>Object.defineProperties(Response.error(),{
    type:{value:'opaqueredirect'},clone:{value:opaqueRedirect}
  });
  mockCareerFetch(t,source,async (url,options)=>{
    assert.equal(url,source.origin+'/robots.txt');
    assert.equal(options.redirect,'manual');
    hits++;
    if(mode==='network') throw new TypeError('Failed to fetch');
    if(mode==='opaque') return opaqueRedirect();
    return new Response('User-agent: *\nDisallow: /',{status:301,headers:{location:'https://www.microsoft.com/not-found'}});
  });
  for(mode of ['redirect','opaque']) {
    const fetcher=careerIndexFetch(source,scopedFetch(null,null,source.origin));
    assert.equal(await respectCareerRobots(source,fetcher),undefined);
    assert.equal(await respectCareerRobots(source,fetcher),undefined);
  }
  assert.equal(hits,2);
  mode='network';
  await assert.rejects(respectCareerRobots(source,scopedFetch(null,null,source.origin)),
    error=>error instanceof TypeError&&error.robotsCheck===true);
});

for(const [name,badPath,goodPath,company] of [
  ['Deere & Company','/careers/job/801-engineer-usa?domain=johndeere.com',
    '/careers/job/802-engineer-usa?domain=johndeere.com','John Deere'],
  ['Eli Lilly','/us/en/job/R-801/'+('engineer-'.repeat(55))+'usa','/us/en/job/R-802/Software-Engineer','Eli Lilly']
]) {
  test(name+' marks an unreadable posting seen and verifies the next posting',async t=>{
    const source=indexFor(name);
    const [bad,good]=[badPath,goodPath].map(path=>source.origin+path);
    const html=url=>detail({url,title:'Engineer',company});
    if(name==='Deere & Company') {
      const posting=officialPosting(bad).url;
      await assert.rejects(collect(detectSource(posting),{fetcher:async()=>new Response(html(posting).repeat(2))}),
        /duplicate provider IDs/);
    } else assert.throws(()=>detectSource(bad),/Enter a supported public HTTPS URL/);
    const visits=[];
    mockCareerFetch(t,source,async url=>{
      if(url===source.origin+'/robots.txt') return new Response(allowAll);
      if(url===source.endpoint) return new Response(urlset([bad,'2026-12-05'],[good,'2026-12-04']));
      visits.push(url);
      assert.ok(url===bad||url===good);
      return new Response(url===bad?html(url).repeat(2):html(url));
    });
    await db.sources.put(source);
    assert.equal(await runSource(source.id,{generation:0}),1);
    const current=await db.sources.get(source.id);
    assert.equal(current.error,null);
    assert.ok(current.indexSeen[officialPosting(bad).id]);
    assert.ok(current.indexSeen[officialPosting(good).id]);
    assert.deepEqual(visits,name==='Deere & Company'?[bad,good]:[good]);
    visits.length=0;
    assert.equal(await runSource(source.id,{generation:0}),0);
    assert.deepEqual(visits,[]);
  });
}

test('a posting 429 ends its career index scan and leaves the lead queued',async t=>{
  const source=indexFor('Deere & Company');
  const [limited,next]=[901,902].map(id=>source.origin+'/careers/job/'+id+'-engineer-usa?domain=johndeere.com');
  const visits=[];
  mockCareerFetch(t,source,async url=>{
    if(url===source.origin+'/robots.txt') return new Response(allowAll);
    if(url===source.endpoint) return new Response(urlset([limited],[next]));
    visits.push(url);
    assert.equal(url,limited);
    return new Response('',{status:429});
  });
  await db.sources.put(source);
  try {
    await assert.rejects(runSource(source.id,{generation:0}),{status:429});
    const current=await db.sources.get(source.id);
    assert.equal(current.errorStatus,429);
    assert.equal(current.indexSeen?.[officialPosting(limited).id],undefined);
    assert.deepEqual(visits,[limited]);
  } finally {
    await db.runtime.delete('pause:'+new URL(source.origin).hostname);
  }
});

test('a sitemap scan keeps a readable posting and retries the next posting after a timeout',async t=>{
  const source=indexFor('Deere & Company');
  const [first,slow,third]=[701,702,703].map(id=>source.origin+'/careers/job/'+id+'-engineer-usa?domain=johndeere.com');
  const visits=[];
  let slowAttempts=0;
  mockCareerFetch(t,source,async url=>{
    if(url===source.origin+'/robots.txt') return new Response(allowAll);
    if(url===source.endpoint) return new Response(urlset([first],[slow],[third]));
    visits.push(url);
    assert.ok([first,slow,third].includes(url));
    if(url===slow&&++slowAttempts===1) throw new DOMException('signal timed out','TimeoutError');
    return new Response(detail({url,title:'Engineer',company:'John Deere'}));
  });
  await db.sources.put(source);
  assert.equal(await runSource(source.id,{generation:0}),1);
  assert.equal((await db.sources.get(source.id)).error,null);
  const stored=await db.jobs.where('urls').equals(first).first();
  assert.equal(stored?.careerIndexId,source.id);
  assert.deepEqual(visits,[first,slow]);

  visits.length=0;
  assert.equal(await runSource(source.id,{generation:0}),2);
  assert.deepEqual(visits,[slow,third]);
});

test('a sitemap scan records a timeout on the first posting as a source error',async t=>{
  const source=indexFor('Netflix');
  const first=source.origin+'/careers/job/301-engineer-united-states?domain=netflix.com';
  mockCareerFetch(t,source,async url=>{
    if(url===source.origin+'/robots.txt') return new Response(allowAll);
    if(url===source.endpoint) return new Response(urlset([first]));
    assert.equal(url,first);
    throw new DOMException('signal timed out','TimeoutError');
  });
  await db.sources.put(source);
  await assert.rejects(runSource(source.id,{generation:0}),{name:'TimeoutError',message:'signal timed out'});
  assert.equal((await db.sources.get(source.id)).error,'signal timed out');
});

for(const [name,path,posting,description] of [
  ['Eaton','/careers/job/900000000144-senior-design-engineer-moon-township-pennsylvania-usa-15108?domain=eaton.com',
    {title:'Senior Design Engineer',company:'Eaton Corporation',
      description:'Eaton’s ES AMER PCS division is currently seeking a Senior Design Engineer.'},
    'Eaton’s ES AMER PCS division is currently seeking a Senior Design Engineer.'],
  ['Chewy','/us/en/job/R90003/Search-Marketing-Manager',
    {title:'Search Marketing Manager',company:'Chewy',addressCountry:'United States of America',
      description:'&lt;p&gt;Job Description:&lt;/p&gt;&lt;p&gt;&lt;b&gt;Our Opportunity: &lt;/b&gt;&lt;/p&gt;'},
    'Job Description:\nOur Opportunity:'],
  ['Ericsson','/careers/job/900000000000156-data-center-technician-iii-tulsa-oklahoma-united-states?domain=ericsson.com',
    {title:'Data Center Technician III',company:'Ericsson',
      description:'## Grow with us \n\nThis role is based in Tulsa, Oklahoma'},
    '## Grow with us\nThis role is based in Tulsa, Oklahoma']
]) {
  test(name+' verifies the captured posting shape after an unconfirmed detail page',async t=>{
    const source=indexFor(name);
    const job=source.origin+path;
    const unavailable=job.replace(/\d{5,}|R\d+/,id=>id.replace(/\d/g,'9'));
    const visits=[];
    mockCareerFetch(t,source,async url=>{
      if(url===source.origin+'/robots.txt') return new Response(name==='Eaton'?
        'User-agent: *\nDisallow: /\nAllow: /careers':allowAll);
      if(url===source.endpoint) return new Response(urlset([unavailable],[job]));
      visits.push(url);
      if(url===unavailable) return new Response('<title>This job is no longer available</title>');
      assert.equal(url,job);
      return new Response(detail({...posting,url:name==='Chewy'?undefined:job}));
    });
    await db.sources.put(name==='Ericsson'?{...source,indexConfirmed:true,consecutiveChecks:1}:source);
    assert.equal(await runSource(source.id,{generation:0}),1);
    assert.deepEqual(visits,[unavailable,job]);
    const saved=await db.sources.get(source.id);
    assert.equal(saved.error,null);
    assert.equal(saved.consecutiveChecks,name==='Ericsson'?2:1);
    const stored=await db.jobs.where('urls').equals(job).first();
    assert.equal(stored.jd,description);
    assert.deepEqual(stored.countries,['United States']);
  });
}

test("Moody's refreshes existing sources using the localized sitemap path",async t=>{
  const source=indexFor("Moody's");
  const legacy=source.origin+'/sitemap.xml';
  const job=source.origin+'/en/job/san-francisco/director-sales-manager/49841/900000000146';
  assert.equal(detectSource(legacy).id,source.id);
  assert.equal(detectSource(legacy).endpoint,source.endpoint);
  const visits=[];
  mockCareerFetch(t,source,async url=>{
    visits.push(url);
    if(url===source.origin+'/robots.txt') return new Response('User-agent: *\r\nDisallow:/search-jobs/\r\n');
    if(url===source.endpoint) return new Response('\uFEFF<?xml version="1.0" encoding="utf-8"?>'+urlset([job]));
    assert.equal(url,job);
    return new Response(detail({url,title:'Director - Sales Manager',company:"Moody's Corporation"}));
  });
  await db.sources.put({...source,endpoint:legacy,url:legacy,error:'Failed to fetch'});
  assert.equal(await runSource(source.id,{generation:0}),1);
  const saved=await db.sources.get(source.id);
  assert.equal(saved.error,null);
  assert.equal(saved.consecutiveChecks,1);
  assert.deepEqual(visits,[source.origin+'/robots.txt',source.origin+'/en/sitemap.xml',job]);
});

test('sitemap redirects must end on the career origin at a path allowed by robots',async()=>{
  const source=indexFor("Moody's");
  const job=source.origin+'/en/job/san-francisco/director-sales-manager/49841/900000000146';
  const fetcher=target=>async (url,options)=>{
    if(url===source.origin+'/robots.txt') return new Response(allowAll+'\nDisallow: /search-jobs/');
    assert.equal(url,source.endpoint);
    assert.equal(options.redirect,'follow');
    const response=new Response(urlset([job]));
    Object.defineProperty(response,'url',{value:target});
    return response;
  };
  assert.equal((await readCareerIndex(source,fetcher(source.origin+'/en/jobs-sitemap.xml')))[0].url,job);
  await assert.rejects(readCareerIndex(source,fetcher('https://elsewhere.example/en/jobs-sitemap.xml')),/outside the career site/);
  await assert.rejects(readCareerIndex(source,fetcher(source.origin+'/search-jobs/sitemap.xml')),error=>error.robots===true);
});

test('UnitedHealth Group prioritizes likely U.S. leads and verifies location from each posting',async t=>{
  const source=indexFor('UnitedHealth Group');
  const us=source.origin+'/job/seattle/mri-technologist-northgate/34088/900000000149';
  const india=source.origin+'/job/noida/lead-ai-ml-engineer/34088/900000000145';
  const visits=[];
  mockCareerFetch(t,source,async url=>{
    if(url===source.origin+'/robots.txt') return new Response(allowAll);
    if(url===source.endpoint) return new Response(urlset([india,'2026-12-01T17:03:45.4029757Z'],[us,'2026-12-01T17:03:45.4029757Z']));
    visits.push(url);
    assert.ok(url===us||url===india);
    return new Response(detail({url,title:url===us?'MRI Technologist - Northgate':'Lead AI/ML Engineer',company:'Optum',
      addressCountry:url===us?'United States of America':'IN'}));
  });
  await db.sources.put(source);
  assert.equal(await runSource(source.id,{generation:0}),1);
  assert.deepEqual(visits,[us,india]);
  const saved=await db.sources.get(source.id);
  assert.equal(saved.error,null);
  assert.equal(saved.consecutiveChecks,1);
  assert.deepEqual((await db.jobs.where('urls').equals(us).first()).countries,['United States']);
  assert.equal(await db.jobs.where('urls').equals(india).count(),0);
});

test('UnitedHealth Group verifies a branded posting whose JSON-LD names a department',async t=>{
  const source=indexFor('UnitedHealth Group');
  const job=source.origin+'/job/minnetonka/actuarial-consultant-remote/34088/900000000152';
  const other=source.origin+'/job/concord/professional-billing-charge-capture/34088/900000000151';
  const unbranded=source.origin+'/job/waxahachie/physical-therapist-assistant-pta-prn/34088/900000000150';
  const modified='2026-12-01T17:03:45.4029757Z';
  const posting={
    '@type':'JobPosting',url:job,title:'Actuarial Consultant - Remote',datePosted:'2026-12-01',
    description:'<p>Optum is a global organization that delivers care, aided by technology.</p>',
    hiringOrganization:{'@type':'Organization',name:'Actuarial & HCE'},
    jobLocation:[
      {'@type':'Place',address:{addressLocality:'Minnetonka',addressRegion:'Minnesota',addressCountry:'United States'}},
      {'@type':'Place',address:{addressCountry:'Remote'}}
    ]
  };
  const schema=item=>'<script type="application/ld+json">'+JSON.stringify(item)+'</script>';
  const page=schema(posting)+'<meta property="og:title" content="Actuarial Consultant - Remote at UnitedHealth Group">'+
    '<link rel="canonical" href="'+job+'">';
  const visits=[];
  mockCareerFetch(t,source,async url=>{
    if(url===source.origin+'/robots.txt') return new Response('User-agent: *\r\nDisallow:/search-jobs/\r\n');
    if(url===source.endpoint) return new Response(urlset([source.origin+'/category/healthcare-jobs/34088/1'],
      [job,modified],[other,modified],[unbranded,modified]));
    visits.push(url);
    if(url===unbranded) return new Response(schema({...posting,url}));
    assert.ok(url===job||url===other);
    return new Response(page);
  });
  await db.sources.put(source);
  assert.equal(await runSource(source.id,{generation:0}),1);
  assert.deepEqual(visits,[job,other,unbranded]);
  const saved=await db.sources.get(source.id);
  assert.equal(saved.error,null);
  assert.equal(saved.consecutiveChecks,1);
  const stored=await db.jobs.where('urls').equals(job).first();
  assert.equal(stored.company,'UnitedHealth Group');
  assert.equal(stored.official,true);
  assert.equal(stored.active,true);
  assert.equal(stored.careerIndexId,source.id);
  assert.ok(stored.countries.includes('United States'));
  assert.equal(stored.dateEvidence.date,posting.datePosted);
  assert.equal(await db.jobs.where('urls').anyOf(other,unbranded).count(),0);
});

test('Charter trusts the Spectrum publisher only on the matching canonical posting',()=>{
  const source=indexFor('Charter Communications');
  const job=source.origin+'/job/orange-city/retail-sales-specialist-bilingual-spanish/4673/900000000147';
  const other=source.origin+'/job/overland-park/retail-sales-specialist/4673/900000000148';
  const title='Retail Sales Specialist (Bilingual Spanish)';
  const posting={
    '@type':'JobPosting',url:job,title,datePosted:'2026-12-01',hiringOrganization:{name:'Sales and Marketing'},
    jobLocation:{address:{addressLocality:'Orange City',addressRegion:'Florida',addressCountry:'United States'}}
  };
  const page=({canonical,brand='sPeCtRuM',url=job})=>
    '<script type="application/ld+json">'+JSON.stringify({...posting,url})+'</script>'+
    '<meta property="og:title" content="'+title+' at '+brand+'">'+
    (canonical?'<link rel="canonical" href="'+canonical+'">':'');
  assert.equal(jsonPostings(page({canonical:job}),job)[0].company,'Charter Communications');
  for(const variant of [{},{canonical:other},{canonical:job,url:other},{canonical:job,brand:'Other'}]) {
    assert.equal(jsonPostings(page(variant),job)[0].company,'Sales and Marketing');
  }
  assert.ok(officialEmployerMatches({company:source.name},'Charter Communications'));
});
