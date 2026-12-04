import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATLASSIAN_BOARD_ORIGINS, DISCOVERY_EMPLOYERS } from '../src/default-job-boards.js';
import { BOARD_LISTING_MS, boardRoot, collect, detectSource, jobDetails, postingIdentity, postingOpen } from '../src/sources.js';

const origin = 'https://www.atlassian.com';
const board = origin + '/company/careers/all-jobs';
const endpoint = origin + '/endpoint/careers/listings';
const robotsUrl = origin + '/robots.txt';
const source = detectSource(board);
const portalUrl = id => 'https://careers-australia-atlassian.icims.com/jobs/' + id + '/account-executive%2c-mid-market/job';
const posting = (id, locations = []) => ({
  id,title:'Account Executive',type:'Full-Time',locations,
  overview:'<p>Work with Atlassian customers &amp; partners.</p>',
  responsibilities:'<ul><li>Support customers.</li></ul>',
  qualifications:'<p>Sales experience.</p>',
  applyUrl:origin + '/company/careers/detail/' + id,
  portalJobPost:{portalUrl:portalUrl(id),updatedDate:'2026-11-23 03:02 PM'}
});

function atlassianSite(data, robots = 'User-agent: *\nDisallow: /company/careers/detail/*') {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push(url);
    if (url === robotsUrl) return new Response(robots);
    assert.equal(url,endpoint);
    assert.equal(options.timeout,BOARD_LISTING_MS);
    return Response.json(data);
  };
  return {fetcher,calls};
}

test('Atlassian identifies its board and its own iCIMS posting URLs', () => {
  for (const url of [board,endpoint,board + '/?utm_source=test']) {
    const config = detectSource(url);
    assert.equal(config.provider,'atlassian');
    assert.equal(config.id,'atlassian:atlassian');
    assert.equal(config.endpoint,endpoint);
    assert.equal(boardRoot(config),board);
  }
  assert.deepEqual(ATLASSIAN_BOARD_ORIGINS,[origin+'/*']);
  assert.equal(DISCOVERY_EMPLOYERS.find(row => row.id === source.id).name,'Atlassian');
  const identity = postingIdentity(portalUrl(90103) + '?utm_source=test');
  assert.equal(identity.key,'atlassian:atlassian:90103');
  assert.equal(identity.externalId,'90103');
  assert.equal(identity.source.endpoint,endpoint);
  // Most US roles link to the Americas portals, whose hosts do not name Atlassian.
  for (const host of ['careers-americas.icims.com','campus-americas.icims.com','globalcareers-atlassian.icims.com'])
    assert.equal(postingIdentity('https://' + host + '/jobs/90108/engineer/job')?.key,'atlassian:atlassian:90108');
  for (const host of ['careers-australia.icims.com','careers-1-atlassian.icims.com','careers-atlassian.icims.com','careers-australia-atlassian.icims.com.example.org'])
    assert.equal(postingIdentity('https://' + host + '/jobs/90103/title/job'),null);
  for (const path of ['/company/careers','/company/careers/detail/90103','/endpoint/careers/listings/90103'])
    assert.notEqual(detectSource(origin + path).provider,'atlassian');
  assert.equal(postingIdentity(board),null);
});

test('Atlassian reads the same listing in quick and full mode and marks malformed rows partial', async () => {
  const data = [
    posting(90103,['San Francisco - United States -   San Francisco, California 94104 United States',
      'Mountain View - United States or Remote -   Mountain View, California 94041 United States','Canada -     Canada']),
    posting(90104,['Remote - Remote']),
    posting(90105,['Remote - UK - Remote','Remote - Remote']),
    posting(90106,['Bengaluru - India -   Bengaluru,  560071 India','Hybrid - India']),
    {...posting(90107),id:'90107'}
  ];
  const site = atlassianSite(data);
  const full = await collect(source,{fetcher:site.fetcher,full:true});
  const quick = await collect(source,{fetcher:site.fetcher,quick:true});
  assert.deepEqual(quick.items,full.items);
  assert.deepEqual(site.calls,[robotsUrl,endpoint,robotsUrl,endpoint]);
  assert.equal(full.partial,true);
  assert.equal(full.snapshot.complete,false);
  assert.equal(full.snapshot.total,5);
  const [us,remote,uk,hybrid] = full.items;
  assert.equal(us.externalId,'90103');
  assert.equal(us.title,'Account Executive');
  assert.equal(us.url,portalUrl(90103));
  assert.equal(us.location,'San Francisco, California, United States');
  assert.equal(us.locationDetails,'San Francisco, California, United States · Mountain View, California, United States or Remote · Canada');
  assert.deepEqual(us.countries,['United States','Canada']);
  assert.equal(us.workMode,undefined);
  assert.equal(us.employmentType,'Full-Time');
  assert.equal(us.jd,'Work with Atlassian customers & partners.\nSupport customers.\nSales experience.');
  assert.equal(us.ageFloor,'2026-11-23T00:00:00Z');
  assert.equal(us.postedAt,null);
  assert.equal(us.postedAfter,undefined);
  assert.equal(us.dateKind,undefined);
  assert.equal(remote.location,'Remote');
  assert.deepEqual(remote.countries ?? [],[]);
  assert.equal(remote.workMode,'Remote');
  assert.deepEqual(uk.countries,['United Kingdom']);
  assert.equal(uk.locationDetails,'Remote, United Kingdom · Remote');
  assert.equal(uk.workMode,'Remote');
  assert.deepEqual(hybrid.countries,['India']);
  assert.equal(hybrid.workMode,undefined);
});

test('Atlassian rejects invalid listings and checks robots before every listing read', async () => {
  await assert.rejects(collect(source,atlassianSite({jobs:[]})),/unrecognized listing/);
  await assert.rejects(collect(source,atlassianSite([null,{...posting(90103),title:' '}])),/unrecognized postings/);
  const blocked = atlassianSite([posting(90103)],'User-agent: *\nDisallow: /endpoint/careers/listings');
  await assert.rejects(collect(source,blocked),error => error.robots === true);
  await assert.rejects(postingOpen(postingIdentity(portalUrl(90103)),portalUrl(90103),blocked.fetcher),error => error.robots === true);
  assert.deepEqual(blocked.calls,[robotsUrl,robotsUrl]);
});

test('Atlassian details and availability read the listing and match by ID', async () => {
  const site = atlassianSite([posting(90103)]);
  const identity = postingIdentity(portalUrl(90103));
  const absent = postingIdentity(portalUrl(404));
  const details = await jobDetails({url:portalUrl(90103),externalId:identity.externalId},source,site.fetcher);
  assert.equal(details.key,identity.key);
  assert.match(details.jd,/Support customers\./);
  const boards = new Map();
  assert.equal(await postingOpen(identity,portalUrl(90103),site.fetcher,{boards}),true);
  assert.equal(await postingOpen(absent,portalUrl(404),site.fetcher,{boards}),false);
  await assert.rejects(jobDetails({url:portalUrl(404),externalId:absent.externalId},source,site.fetcher),error => error.status === 404);
  assert.deepEqual(site.calls,[robotsUrl,endpoint,robotsUrl,endpoint,robotsUrl,endpoint]);
});
