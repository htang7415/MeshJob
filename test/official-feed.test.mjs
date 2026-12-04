import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { db } from '../src/db.js';
import { DISCOVERY_EMPLOYERS, OFFICIAL_FEED_ORIGINS } from '../src/default-job-boards.js';
import { officialEmployerMatches, officialPosting } from '../src/official-postings.js';
import { tick } from '../src/service.js';
import { collect, detectSource } from '../src/sources.js';

const origin='https://careers-inc.nttdata.com';
const endpoint=origin+'/sitemap.xml';
const path='/job/Dallas-AI-Architect-TX-75201/9000000137';
const job=origin+path;
const source=DISCOVERY_EMPLOYERS.find(row=>row.name==='NTT DATA');
const robots='User-agent: *\nDisallow: /applybutton/\nDisallow: /talentcommunity/';
const excerpt=`<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>
<title></title><description></description><language>en_US</language><ttl>720</ttl>
<item><title>AI Architect (Dallas, TX, US)</title>
<description><![CDATA[&lt;p style=&quot;margin-bottom:11.0px&quot;&gt;&lt;strong&gt;Req ID:&lt;/strong&gt; &lt;span contenteditable=&quot;false&quot;&gt;900125&lt;/span&gt;&lt;/p&gt;
&lt;p&gt;NTT DATA strives to hire exceptional, innovative and passionate individuals who want to grow with us.&lt;/p&gt;]]></description>
<link>${job}/</link><guid isPermaLink="false">9000000137</guid><g:id>9000000137</g:id>
<g:expiration_date>2026-12-31</g:expiration_date><g:employer>NTT DATA, Inc.</g:employer>
<g:location>Dallas, TX, US</g:location></item></channel></rss>`;

test('the NTT DATA bundle recognizes the feed and only individual job links',()=>{
  assert.equal(source.id,detectSource(endpoint).id);
  assert.equal(source.provider,'rss');
  assert.equal(source.endpoint,endpoint);
  assert.equal(DISCOVERY_EMPLOYERS[DISCOVERY_EMPLOYERS.findIndex(row=>row.name==='DocuSign')+1],source);
  assert.deepEqual(OFFICIAL_FEED_ORIGINS,[origin+'/*']);
  const posting=officialPosting(job+'/?utm_source=feed');
  assert.deepEqual(posting,{company:'NTT DATA',id:'9000000137',url:job,key:'official-career:ntt data:9000000137'});
  assert.ok(officialEmployerMatches(posting,'NTT DATA, Inc.'));
  for(const url of [origin+'/search/?q=architect',origin+'/go/Technology/123/',origin+'/job/Dallas-AI-Architect-TX-75201/',
    'https://other.example'+path]) assert.equal(officialPosting(url),null);
});

test('the NTT DATA RSS snapshot is complete, official, country-aware and undated',async()=>{
  const visits=[];
  const read=await collect(source,{fetcher:async url=>{
    visits.push(url);
    if(url===origin+'/robots.txt') return new Response(robots);
    assert.equal(url,endpoint);
    // Exercise the feed's byte budget without including the large capture in the test suite.
    const data=excerpt.replace('</channel>','</channel>'+ ' '.repeat(24_000_000-excerpt.length));
    return new Response(data);
  }});
  assert.deepEqual(visits,[origin+'/robots.txt',endpoint]);
  assert.equal(read.snapshot.complete,true);
  assert.equal(read.snapshot.total,1);
  const [item]=read.items;
  assert.equal(item.official,true);
  assert.equal(item.company,'NTT DATA');
  assert.equal(item.title,'AI Architect (Dallas, TX, US)');
  assert.equal(item.externalId,'9000000137');
  assert.equal(item.url,job);
  assert.equal(item.location,'Dallas, TX, US');
  assert.deepEqual(item.countries,['United States']);
  assert.match(item.jd,/^Req ID: 900125\nNTT DATA strives/);
  assert.equal(item.postedAt,null);
  assert.equal(item.dateEvidence,undefined);
  assert.equal(read.snapshot.postings[0].postedAt,undefined);

  const fallback=excerpt.replace('<g:id>9000000137</g:id>','').replace('Dallas, TX, US</g:location>','Toronto, ON, CA</g:location>');
  const {items:[row]}=await collect(source,{fetcher:async url=>new Response(url===endpoint?fallback:robots)});
  assert.equal(row.externalId,'9000000137');
  assert.deepEqual(row.countries,['Canada']);
});

test('only the allow-listed RSS endpoint can publish official rows',async()=>{
  for(const url of ['https://example.com/sitemap.xml',origin+'/other-feed.xml']) {
    const other={...detectSource(url),name:'NTT DATA',official:true};
    const {items:[item]}=await collect(other,{fetcher:async requested=>{
      assert.equal(requested,url);
      return new Response(excerpt);
    }});
    assert.equal(item.official,false);
  }
  await assert.rejects(collect(source,{fetcher:async url=>{
    assert.equal(url,origin+'/robots.txt');
    return new Response('User-agent: *\nDisallow: /sitemap.xml');
  }}),error=>error.robots===true);
});

test('the bundled seed upgrade connects NTT DATA and reads its feed without opening the posting page',async t=>{
  const previous=globalThis.chrome;
  globalThis.chrome={permissions:{contains:async({origins})=>origins.every(value=>value===origin+'/*')},
    storage:{local:{get:async()=>({})}},action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async()=>{}},
    runtime:{getURL:path=>'chrome-extension://test/'+path}};
  t.after(()=>{globalThis.chrome=previous;});
  const visits=[];
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.endsWith('/directory.json')) return Response.json({format:'meshjob.directory',version:1,built:'test',boards:[]});
    visits.push(url);
    if(url===origin+'/robots.txt') return new Response(robots);
    assert.equal(url,endpoint);
    return new Response(excerpt);
  });
  await db.runtime.put({id:'default-discovery-boards',kind:'directory',version:6});
  await tick();
  const saved=await db.sources.get(source.id);
  assert.equal(saved.addedBy,'Bundled discovery');
  assert.ok(saved.lastCompleteAt);
  assert.equal((await db.runtime.get('default-discovery-boards')).version,12);
  const item=await db.jobs.where('urls').equals(job).first();
  assert.equal(item.official,true);
  assert.equal(item.postedAt,null);
  assert.ok(item.firstSeenAt);
  assert.deepEqual(visits,[origin+'/robots.txt',endpoint]);
});
