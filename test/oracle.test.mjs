import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardRoot, collect, detectSource, jobDetails, oraclePostingOf, postingIdentity, postingOpen } from '../src/sources.js';
import { ORACLE_BOARD_ORIGINS } from '../src/default-job-boards.js';
import { usStatus } from '../src/domain.js';

const DAY = 86_400_000;
const site = 'https://edel.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_2001';
const source = {...detectSource(site + '/jobs'),name:'Fortinet'};
const day = offset => new Date(Date.now() - offset * DAY).toISOString().slice(0,10);

// An Oracle site as its candidate REST listing serves it: newest first, the total on every page.
function oracleSite(jobs, {onPage} = {}) {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    const finder = /finder=findReqs;siteNumber=CX_2001,limit=(\d+),offset=(\d+),sortBy=POSTING_DATES_DESC/.exec(url);
    if (finder) {
      const [limit, offset] = [Number(finder[1]), Number(finder[2])];
      onPage?.(offset, jobs);
      return Response.json({items:[{TotalJobsCount:jobs.length,requisitionList:jobs.slice(offset, offset + limit)}]});
    }
    const detail = /recruitingCEJobRequisitionDetails\?.*finder=ById;Id=%22(\d+)%22,siteNumber=CX_2001$/.exec(url);
    if (detail) {
      const job = jobs.find(row => row.Id === detail[1]);
      return Response.json({items:job ? [{...job,ExternalPostedStartDate:job.PostedDate + 'T09:30:00+00:00',
        ExternalDescriptionStr:'<p>Build network security.</p>',RequisitionId:'R' + job.Id,JobSchedule:'Full time'}] : []});
    }
    throw new Error('Unexpected network access ' + url);
  };
  return {fetcher, calls};
}
const posting = (id, offset, extra = {}) => ({Id:String(id),Title:'Security Engineer ' + id,PostedDate:day(offset),
  PrimaryLocation:'Sunnyvale, CA, United States',PrimaryLocationCountry:'US',WorkplaceType:'On-site',WorkplaceTypeCode:'ORA_ON_SITE',secondaryLocations:[],...extra});

test('an Oracle Recruiting site is identified by host and site, and its postings by number', () => {
  assert.equal(source.provider, 'oracle');
  assert.equal(source.id, 'oracle:edel:cx_2001');
  assert.equal(source.endpoint, 'https://edel.fa.us2.oraclecloud.com/hcmRestApi/resources/latest/recruitingCEJobRequisitions');
  assert.equal(detectSource(boardRoot(source)).id, source.id);
  assert.equal(detectSource('https://fa-espx-saasfaprod1.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/requisitions').id, 'oracle:fa-espx-saasfaprod1:cx_1');
  assert.equal(postingIdentity(site + '/job/90100?utm_source=x').key, 'oracle:edel:cx_2001:90100');
  assert.equal(postingIdentity(site + '/requisitions/preview/90100').key, 'oracle:edel:cx_2001:90100');
  assert.equal(postingIdentity(site + '/jobs'), null);
  // A custom domain in front of Oracle (Dell) stays a careers site, and other Oracle Cloud services are not boards.
  assert.equal(detectSource('https://enterpriseplatform.dell.com/hcmUI/CandidateExperience/en/sites/careers/jobs').provider, 'careers');
  assert.equal(detectSource('https://edel.fa.us2.oraclecloud.com/fscmUI/faces').provider, 'careers');
  assert.equal(postingIdentity('https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_45001/job/90102'), null);
  assert.ok(ORACLE_BOARD_ORIGINS.includes('https://edel.fa.us2.oraclecloud.com/*'));
});

test('an Oracle site is read completely in pages of 100 with dated postings and every location', async () => {
  const jobs = Array.from({length:150}, (_, i) => posting(1000 - i, Math.floor(i / 10)));
  jobs[3] = posting(997, 0, {PrimaryLocation:'Ireland',PrimaryLocationCountry:'IE',WorkplaceType:'Remote',WorkplaceTypeCode:'ORA_REMOTE',
    secondaryLocations:[{Name:'Austin, TX, United States',CountryCode:'US'}]});
  const {fetcher, calls} = oracleSite(jobs);
  const read = await collect(source, {fetcher, full:true});
  assert.equal(read.items.length, 150);
  assert.ok(!read.partial);
  assert.equal(calls.length, 2);
  const remote = read.items.find(item => item.externalId === '997');
  assert.deepEqual(remote.countries, ['Ireland','United States']);
  assert.equal(usStatus(remote),'us');
  assert.equal(remote.locationCertain, false);
  assert.equal(remote.workMode, 'Remote');
  assert.equal(remote.locationDetails, 'Ireland · Austin, TX, United States');
  const first = read.items.find(item => item.externalId === '1000');
  assert.equal(first.url, site + '/job/1000');
  assert.equal(first.ageFloor, day(0) + 'T00:00:00Z');
  assert.equal(first.key, 'oracle:edel:cx_2001:1000');
  assert.equal(first.postedAt, null);
});

test('a large Oracle site is read back to the posting window; a shifted list is read again, then fails', async () => {
  const jobs = Array.from({length:1200}, (_, i) => posting(5000 - i, Math.floor(i / 20)));
  const {fetcher, calls} = oracleSite(jobs);
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const read = await collect(source, {fetcher, full:true, since});
  assert.ok(!read.partial);
  assert.ok(read.items.length >= 600 && read.items.length < 1200);
  assert.ok(Date.parse(read.since) < Date.parse(since));
  assert.ok(calls.length < 12);

  // Without a window, a posting added on every page keeps the pages out of step.
  let added = 0;
  const shifting = oracleSite(jobs.slice(0,250), {onPage:(offset, list) => {if (offset) list.unshift(posting(9000 + ++added, 0));}});
  await assert.rejects(collect(source, {fetcher:shifting.fetcher, full:true}), /pagination was incomplete/);
});

test('an Oracle posting without an id is skipped and makes the read partial; a page of only such rows fails', async () => {
  const jobs = [posting(1, 0), {...posting(2, 0), Id:null}, posting(3, 1)];
  const read = await collect(source, {fetcher:oracleSite(jobs).fetcher, full:true});
  assert.equal(read.items.length, 2);
  assert.equal(read.partial, true);
  await assert.rejects(collect(source, {fetcher:oracleSite([{...posting(4, 0), Title:''}]).fetcher, full:true}), /unrecognized postings/);
  await assert.rejects(collect(source, {fetcher:async () => Response.json({items:[]}), full:true}), /unrecognized listing/);
});

test('an Oracle posting detail gives the exact posting time and description; a missing posting is closed', async () => {
  const jobs = [posting(90100, 2)];
  const {fetcher} = oracleSite(jobs);
  const [item] = (await collect(source, {fetcher, full:true})).items;
  const detail = await jobDetails(item, source, fetcher);
  assert.equal(detail.postedAt, day(2) + 'T09:30:00.000Z');
  assert.equal(detail.dateKind, 'Oracle.ExternalPostedStartDate');
  assert.match(detail.jd, /Build network security/);
  assert.equal(detail.requisition, 'R90100');
  const identity = postingIdentity(item.url);
  assert.equal(await postingOpen(identity, item.url, fetcher), true);
  assert.equal(await postingOpen(postingIdentity(site + '/job/404'), site + '/job/404', fetcher), false);
  const lead = await oraclePostingOf(identity, fetcher);
  assert.equal(lead.key, item.key);
  assert.equal(lead.postedAt, day(2) + 'T09:30:00.000Z');
  await assert.rejects(oraclePostingOf(postingIdentity(site + '/job/404'), fetcher), error => error.status === 404);
});

test('an Oracle requisition number with letters is a posting like any other', async () => {
  const jobs = [posting(1, 0), {...posting(2, 0), Id:'990001ZZ'}];
  const read = await collect(source, {fetcher:oracleSite(jobs).fetcher, full:true});
  assert.equal(read.items.length, 2);
  assert.ok(!read.partial);
  assert.equal(postingIdentity(site + '/job/990001ZZ').key, 'oracle:edel:cx_2001:990001ZZ');
  assert.equal(postingIdentity(site + '/job/2400-03'), null);
});
