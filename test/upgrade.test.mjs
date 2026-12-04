import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { db, isKeptJob, settings } from '../src/db.js';
import { createFillPlan } from '../src/form-rules.js';
import { standardApplicationQuestions } from './fixtures/workday-application-questions.mjs';
import { materialFor } from '../src/materials.js';
import { deriveApplication } from '../src/tracker.js';
import { legacySchemas, retiredFeedId, seedLegacyDb } from './fixtures/legacy-db.mjs';

test.afterEach(async () => {
  db.close();
  await db.delete();
});

async function assertUpgradedRows(rows, version) {
  const applications = rows.applications.map(app => app.status === 'Saved' ? {...app, status:'Preparing'} : app);
  const events = rows.events.map(event => event.stage === 'Saved' ? {...event, stage:'Preparing'} : event);
  const sources = rows.sources.map(source => source.id === retiredFeedId ? {...source, enabled:false} : source);
  const upgradedSettings=rows.settings.map(row=>row.id==='settings'?{...row,profile:{...row.profile,
    autoConfirmAttestations:row.profile?.autoConfirmAttestations??true}}:row);
  const expected = {...rows, settings:upgradedSettings, applications, events, sources, directory:rows.directory ?? []};
  for (const [table, records] of Object.entries(expected)) {
    const stored = await db.table(table).toArray();
    assert.equal(stored.length, records.length, table);
    const byId = new Map(stored.map(record => [record.id, record]));
    for (const record of records) {
      const actual = byId.get(record.id);
      assert.ok(actual, `${table}/${record.id} exists`);
      assert.deepEqual(actual, record, `${table}/${record.id} retains its fields`);
      if (table === 'materials') {
        assert.ok(actual.blob instanceof Blob);
        assert.equal(actual.blob.type, 'application/pdf');
        assert.deepEqual(await actual.blob.arrayBuffer(), await record.blob.arrayBuffer());
      }
    }
  }
  for (const app of await db.applications.toArray()) {
    const history = await db.events.where('applicationId').equals(app.id).toArray();
    assert.deepEqual(deriveApplication(app, history), app, `Tracker state for ${app.id}`);
  }
  for (const job of await db.jobs.toArray()) assert.ok(await isKeptJob(job), job.id);
  const {materials} = await db.applications.get('app-applied');
  assert.equal((await materialFor(materials.resume)).id, 'resume@1');

  const [saved] = upgradedSettings;
  const live = await settings();
  const {countries, currency, ...preferences} = saved.preferences;
  assert.deepEqual(live.preferences, preferences);
  assert.deepEqual(live.profile, saved.profile);
  const factFields=standardApplicationQuestions.filter(([, , ,expected])=>expected===null)
    .map(([id,label,options])=>({id,label,options,type:'select'}));
  assert.deepEqual(createFillPlan(factFields,{profile:live.profile}),[]);
  assert.deepEqual(live.slots, version === 1 ? ['10:00','14:00','18:00'] : saved.slots);
  for (const key of ['mode','generation','budget','searchesPerRound','autoMatch','defaultResume']) {
    assert.equal(live[key], saved[key], key);
  }
}

for (const [tag, version] of Object.entries(legacySchemas)) {
  test(`direct in-place upgrade from ${tag} (Dexie ${version}) preserves user data`, async () => {
    const {rows, indexedDbVersion} = await seedLegacyDb(version);
    assert.equal(indexedDbVersion, version * 10);
    await db.open();
    assert.equal(db.backendDB().version, db.verno * 10);
    assert.equal(db.verno,11);
    await assertUpgradedRows(rows, version);

    db.close();
    await db.open();
    await assertUpgradedRows(rows, version);
  });
}

for (const version of [1, 4]) {
  test(`Dexie ${version} preserves a user-added copy of the retired catalog feed`, async () => {
    const {rows} = await seedLegacyDb(version, {userAddedRetiredFeed:true});
    await db.open();
    const feed = rows.sources.find(source => source.id === retiredFeedId);
    assert.equal(feed.enabled, true);
    assert.deepEqual(await db.sources.get(retiredFeedId), feed);
  });
}

test('Dexie 10 preserves a catalog feed the user re-enabled after the retirement migration', async () => {
  const {rows} = await seedLegacyDb(10, {reenabledCatalogFeed:true});
  await db.open();
  const feed = rows.sources.find(source => source.id === retiredFeedId);
  assert.equal(feed.enabled, true);
  assert.deepEqual(await db.sources.get(retiredFeedId), feed);
});

test('Dexie 11 opts in an existing v10 profile with no preference and keeps protected rows',async()=>{
  const {rows}=await seedLegacyDb(10,{legacyAttestations:true});
  await db.open();
  await assertUpgradedRows(rows,10);
});

test('a fresh Dexie 11 database leaves attestations off',async()=>{
  await db.open();
  assert.equal(db.verno,11);
  assert.equal(await db.settings.get('settings'),undefined);
  assert.equal((await settings()).profile.autoConfirmAttestations,undefined);
});
