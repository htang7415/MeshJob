import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardRoot, collect, detectSource, jibePostingOf, jobDetails, postingIdentity, postingOpen, SourceError } from '../src/sources.js';
import { JIBE_BOARD_ORIGINS } from '../src/default-job-boards.js';
import { checkMinutes, usStatus } from '../src/domain.js';
import { officialPosting } from '../src/official-postings.js';

const DAY = 86_400_000;
const origin = 'https://jobs.booking.com';
const source = detectSource(origin + '/booking/jobs');
const day = offset => new Date(Date.now() - offset * DAY).toISOString().slice(0,10);
const posting = (id, offset = 1, extra = {}) => ({slug:String(id),title:'Software Engineer ' + id,posted_date:day(offset) + 'T09:30:00+0000',
  city:'Amsterdam',country_code:'NL',employment_type:'FULL_TIME',req_id:'R' + id,description:'<p>Build booking systems.</p>',...extra});

function jibeSite(jobs, {onPage, siteOrigin=origin, robots='User-agent: *\nAllow: /\nCrawl-delay: 5'} = {}) {
  const pages = [], queries = [], waits = [], calls = [];
  let now = 0;
  const jibeTiming = {now:()=>now,wait:async ms=>{waits.push(ms);now+=ms;}};
  const fetcher = async value => {
    const url = new URL(value);
    assert.equal(url.origin,siteOrigin);
    calls.push(url.pathname);
    if (url.pathname === '/robots.txt') return new Response(robots);
    assert.equal(url.pathname,'/api/jobs');
    const query = url.searchParams;
    if (query.has('keywords')) {
      assert.equal(query.get('limit'),'10');
      const id = query.get('keywords');
      queries.push(id);
      const matches = jobs.filter(job=>String(job.slug??job.req_id).includes(id));
      return Response.json({jobs:[posting(id+'0'),...matches].map(data=>({data})),totalCount:matches.length+1});
    }
    assert.equal(query.get('limit'),'100');
    assert.equal(query.get('sortBy'),'posted_date');
    assert.equal(query.get('descending'),'true');
    const page = Number(query.get('page'));
    pages.push({page,at:now});
    const offset = (page-1)*100;
    const data = {jobs:jobs.slice(offset,offset+100).map(data=>({data})),totalCount:jobs.length};
    onPage?.(page,data);
    return Response.json(data);
  };
  return {fetcher,jibeTiming,pages,queries,waits,calls};
}

test('only the bundled Jibe origins have Jibe board and posting identities', () => {
  assert.deepEqual(JIBE_BOARD_ORIGINS, ['https://careers.sig.com/*','https://careers.costco.com/*','https://jobs.booking.com/*',
    'https://careers.rivian.com/*','https://careers.se.com/*','https://careers.amd.com/*','https://careers.docusign.com/*']);
  for (const pattern of JIBE_BOARD_ORIGINS) {
    const root = pattern.slice(0,-2), {hostname} = new URL(root);
    for (const path of ['','/jobs','/careers-home/jobs/']) {
      const board = detectSource(root+path);
      assert.equal(board.provider,'jibe');
      assert.equal(board.id,'jibe:'+hostname);
      assert.equal(board.endpoint,root+'/api/jobs');
      assert.equal(detectSource(boardRoot(board)).id,board.id);
      assert.equal(postingIdentity(root+path),null);
    }
    for (const path of ['/jobs/90101','/careers-home/jobs/90101/title','/segment/jobs/90101/title/?lang=en-us'])
      assert.equal(postingIdentity(root+path).key,'jibe:'+hostname+':90101');
  }
  assert.equal(boardRoot(source),origin+'/booking/jobs');
  assert.equal(postingIdentity(origin+'/booking/jobs/90101?lang=en-us').key,'jibe:jobs.booking.com:90101');
  assert.equal(detectSource('https://careers.example.com/jobs/90101').provider,'careers');
  assert.equal(postingIdentity('https://sub.jobs.booking.com/jobs/90101'),null);
  assert.equal(detectSource(origin+'/privacy').provider,'careers');
  assert.equal(checkMinutes({...source,priority:true}),30);
});

test('AMD reads Jibe requisitions and shares the official list-posting identity',async()=>{
  const siteOrigin='https://careers.amd.com', boardUrl=siteOrigin+'/careers-home/jobs';
  const board=detectSource(boardUrl);
  assert.equal(board.provider,'jibe');
  assert.equal(board.name,'AMD');
  assert.equal(board.endpoint,siteOrigin+'/api/jobs');
  assert.equal(boardRoot(board),boardUrl);
  assert.ok(JIBE_BOARD_ORIGINS.includes(siteOrigin+'/*'));
  const site=jibeSite([{req_id:90109,title:'Software Engineer',country:'United States',city:'Austin',
    posted_date:day(1)+'T09:30:00+0000',description:'<p>Build software.</p>'}],{siteOrigin});
  const read=await collect(board,{...site,full:true});
  assert.equal(read.snapshot.complete,true);
  assert.equal(read.snapshot.total,1);
  const [item]=read.items;
  const listUrl=siteOrigin+'/jobs/90109', official=officialPosting(listUrl), identity=postingIdentity(listUrl);
  assert.equal(item.company,'AMD');
  assert.equal(item.location,'Austin, United States');
  assert.equal(usStatus(item),'us');
  assert.equal(item.postedAt,day(1)+'T09:30:00.000Z');
  assert.equal(item.requisition,'90109');
  assert.equal(item.externalId,official.id);
  assert.equal(item.key,identity.key);
  assert.deepEqual(item.keys,[identity.key,official.key]);
  assert.equal(item.url,official.url);
  assert.equal((await jibePostingOf(identity,site.fetcher,undefined,site)).key,item.key);
  assert.deepEqual(site.waits,[5000]);
});

test('Jibe reads complete pages with descriptions, locations and both posting date formats', async () => {
  const jobs = Array.from({length:150},(_,i)=>posting(1000-i));
  const calendarDay = new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeZone:'UTC'}).format(new Date(day(2)));
  jobs[1] = posting(999,2,{posted_date:calendarDay,full_location:'Remote - Ireland',country_code:null,country:'IE',city:null,
    additional_locations:[{city:'Austin',state:'TX',country_code:'US'},{location_name:'Paris office',country:'France'}],
    meta_data:{canonical_url:origin+'/booking/jobs/999?lang=en-us&view=all'},employment_type:'PART_TIME'});
  const site = jibeSite(jobs);
  const read = await collect(source,{...site,full:true});
  assert.equal(read.snapshot.total,150);
  assert.equal(read.snapshot.complete,true);
  assert.equal(read.items.length,150);
  assert.deepEqual(site.pages,[{page:1,at:0},{page:2,at:5000}]);
  const [first,remote] = read.items;
  assert.equal(first.key,'jibe:jobs.booking.com:1000');
  assert.equal(first.url,origin+'/jobs/1000');
  assert.equal(first.location,'Amsterdam, Netherlands');
  assert.equal(first.postedAt,day(1)+'T09:30:00.000Z');
  assert.equal(first.dateEvidence.kind,'Jibe.posted_date');
  assert.equal(first.workMode,undefined);
  assert.equal(first.employmentType,'Full-time');
  assert.equal(first.requisition,'R1000');
  assert.equal(first.jd,'Build booking systems.');
  assert.equal(remote.url,origin+'/booking/jobs/999?view=all');
  assert.equal(remote.location,'Remote - Ireland');
  assert.equal(remote.locationDetails,'Remote - Ireland · Austin, TX, United States · Paris office, France');
  assert.deepEqual(remote.countries,['Ireland','United States','France']);
  assert.equal(usStatus(remote),'us');
  assert.equal(remote.workMode,'Remote');
  assert.equal(remote.locationCertain,false);
  assert.equal(remote.employmentType,'Part-time');
  assert.equal(remote.postedAt,null);
  assert.equal(remote.ageFloor,day(2)+'T00:00:00Z');
});

test('quick Jibe reads request only the first page and retain the board total', async () => {
  const site = jibeSite(Array.from({length:220},(_,i)=>posting(1000-i)));
  const read = await collect(source,{...site,quick:true});
  assert.equal(read.partial,true);
  assert.equal(read.items.length,100);
  assert.equal(read.snapshot.total,220);
  assert.deepEqual(site.pages,[{page:1,at:0}]);
});

test('a large Jibe board is read back to the posting window or the page budget', async () => {
  const jobs = Array.from({length:1200},(_,i)=>posting(5000-i,Math.floor(i/20)+1));
  const site = jibeSite(jobs);
  const since = day(30)+'T00:00:00Z';
  const read = await collect(source,{...site,full:true,since});
  assert.equal(read.snapshot.complete,true);
  assert.equal(read.items.length,700);
  assert.ok(Date.parse(read.since)<Date.parse(since));
  assert.deepEqual(site.pages.map(({page})=>page),[1,2,3,4,5,6,7]);
  const withinWindow = jibeSite(Array.from({length:6001},(_,i)=>posting(i+1)));
  const back = await collect(source,{...withinWindow,full:true,since});
  assert.equal(back.snapshot.complete,true);
  assert.equal(back.items.length,6000);
  assert.equal(withinWindow.pages.length,60);
  assert.equal(back.since,day(1)+'T09:30:00.000Z');
});

test('Jibe retries a shifted read twice and rejects repeated IDs or changing or incomplete counts', async () => {
  const jobs = Array.from({length:700},(_,i)=>posting(5000-i,Math.floor(i/20)+1));
  const shifting = jibeSite(jobs,{onPage:(page,data)=>{
    if (page===2) data.jobs[0]={data:jobs[99]};
  }});
  await assert.rejects(collect(source,{...shifting,full:true,since:day(30)}),/Jibe pagination was incomplete or repeated job IDs\./);
  assert.deepEqual(shifting.pages.map(({page})=>page),[1,2,1,2,1,2]);

  for (const change of [data=>data.totalCount++,data=>data.jobs.pop()]) {
    const changing = jibeSite(jobs.slice(0,150),{onPage:(page,data)=>{if (page===2) change(data);}});
    await assert.rejects(collect(source,{...changing,full:true}),/pagination was incomplete/);
    assert.deepEqual(changing.pages.map(({page})=>page),[1,2,1,2,1,2]);
  }
  let shifts = 0;
  const recovered = jibeSite(jobs.slice(0,150),{onPage:(page,data)=>{if (page===2 && shifts++<2) data.jobs.pop();}});
  assert.equal((await collect(source,{...recovered,full:true})).items.length,150);
});

test('malformed Jibe rows make a read partial, and wholly malformed pages and listings fail', async () => {
  const mixed = jibeSite([posting(1),posting(2,1,{slug:null}),posting(3,1,{title:' '})]);
  const read = await collect(source,{...mixed,full:true});
  assert.equal(read.partial,true);
  assert.deepEqual(read.items.map(item=>item.externalId),['1']);
  const invalid = jibeSite([posting(4,1,{title:''})]);
  await assert.rejects(collect(source,{...invalid,full:true}),/unrecognized postings/);
  const missing = jibeSite([posting(5)],{onPage:(_,data)=>delete data.totalCount});
  await assert.rejects(collect(source,{...missing,full:true}),/unrecognized listing/);
});

test('Jibe details and availability match the exact keyword result and report gone postings', async () => {
  const {fetcher,jibeTiming,queries,waits} = jibeSite([posting(90101)]);
  const url = origin+'/booking/jobs/90101';
  const identity = postingIdentity(url);
  const gone = postingIdentity(origin+'/booking/jobs/404');
  const detail = await jobDetails({url,externalId:'90101'},source,fetcher,undefined,{jibeTiming});
  assert.equal(detail.jd,'Build booking systems.');
  assert.equal(detail.requisition,'R90101');
  assert.equal(detail.postedAt,day(1)+'T09:30:00.000Z');
  assert.equal(await postingOpen(identity,url,fetcher,{jibeTiming}),true);
  assert.equal(await postingOpen(gone,origin+'/booking/jobs/404',fetcher,{jibeTiming}),false);
  assert.equal((await jibePostingOf(identity,fetcher,undefined,{jibeTiming})).key,identity.key);
  await assert.rejects(jibePostingOf(gone,fetcher,undefined,{jibeTiming}),error=>error instanceof SourceError && error.status===404);
  assert.deepEqual(queries,['90101','90101','404','90101','404']);
  assert.deepEqual(waits,[5000,5000,5000,5000]);
});

test('Jibe honors longer robots crawl delays across concurrent reads and disallowed paths', async () => {
  const robots = 'User-agent: *\nAllow: /\nCrawl-delay: 7\nUser-agent: OtherBot\nCrawl-delay: 10';
  const site = jibeSite([posting(1)],{robots});
  await Promise.all([collect(source,site),collect(source,site)]);
  assert.deepEqual(site.pages,[{page:1,at:0},{page:1,at:7000}]);

  for (const path of ['/api/jobs','/api/jobs?page=1']) {
    const blocked = jibeSite([posting(1)],{robots:'User-agent: *\nDisallow: '+path});
    await assert.rejects(collect(source,blocked),error=>error.robots===true);
    assert.deepEqual(blocked.calls,['/robots.txt']);
  }
});
