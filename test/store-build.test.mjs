import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';

const run=promisify(execFile);

test('the store ZIP contains the normal extension manifest without its public key',async t=>{
  const root=await mkdtemp(join(tmpdir(),'meshjob-build-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const normal=join(root,'normal'), store=join(root,'store'), zip=join(root,'store.zip');
  await Promise.all([
    run(process.execPath,['scripts/build.mjs'],{env:{...process.env,MESHJOB_DIST:normal,MESHJOB_ZIP:''}}),
    run(process.execPath,['scripts/build.mjs','--store'],{env:{...process.env,MESHJOB_DIST:store,MESHJOB_ZIP:zip,MESHJOB_EXTENSION_PUBLIC_KEY:'unused!'}})
  ]);
  const {key,...expected}=JSON.parse(await readFile(join(normal,'manifest.json'),'utf8'));
  assert.ok(key);
  const actual=JSON.parse(await readFile(join(store,'manifest.json'),'utf8'));
  assert.deepEqual(actual,expected);
  const files=unzipSync(new Uint8Array(await readFile(zip)));
  assert.deepEqual(JSON.parse(strFromU8(files['manifest.json'])),expected);
  assert.ok(files['background.js']);
});
