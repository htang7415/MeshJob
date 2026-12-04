import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import Dexie from 'dexie';
import { seededRandom } from '../scripts/discover-bench.mjs';
import { db } from '../src/db.js';
import { legacySchemas, seedLegacyDb } from './fixtures/legacy-db.mjs';

test('schema upgrades preserve seeded manual edits to protected rows from every supported fixture',async t=>{
  t.after(()=>db.delete());
  const random=seededRandom(15707);
  for(const version of Object.values(legacySchemas)) {
    await db.delete();
    await seedLegacyDb(version);
    const old=new Dexie('meshjob');
    await old.open();
    const marker='User edit '+Math.floor(random()*1_000_000);
    const edits=[
      ['applications','app-applied','notes'],['events','incorrect-stage','note'],['jobs','job-manual','title'],
      ['materials','resume@1','label'],['answers','answer','value'],['settings','settings','profile.familyName']
    ];
    try {
      for(const [table,id,field] of edits) assert.equal(await old.table(table).update(id,{[field]:marker}),1);
    } finally {
      old.close();
    }
    await db.open();
    for(const [table,id,field] of edits) {
      const row=await db.table(table).get(id);
      assert.equal(Dexie.getByKeyPath(row,field),marker,JSON.stringify({version,table,id,field,marker}));
    }
  }
});
