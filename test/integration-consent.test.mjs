import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { db, settings, updateSettings } from '../src/db.js';
import { makeBackup, previewBackup, restoreBackup } from '../src/portability.js';

const listener={addListener(){}};
const extension='chrome-extension://fixture/';
const local={};
let authCalls, receive;
globalThis.chrome={
  runtime:{id:'fixture',getURL:path=>extension+path,onStartup:listener,onInstalled:listener,
    onMessage:{addListener(callback){receive=callback;}}},
  action:{onClicked:listener},
  notifications:{onClicked:listener},
  tabs:{onRemoved:listener,onUpdated:listener},
  alarms:{get:async()=>true,clear:async()=>true,onAlarm:listener},
  permissions:{contains:async()=>true},
  storage:{
    local:{setAccessLevel:async()=>{},get:async keys=>Object.fromEntries([keys].flat().map(key=>[key,local[key]])),
      set:async values=>Object.assign(local,values),remove:async key=>{delete local[key];}},
    session:{setAccessLevel:async()=>{},get:async()=>({})}
  },
  identity:{getRedirectURL:()=> 'https://fixture.chromiumapp.org/',launchWebAuthFlow:async ()=>{
    authCalls++;
    assert.equal(new Date((await settings()).mailConsentAt).toISOString(),(await settings()).mailConsentAt);
    return 'https://fixture.chromiumapp.org/#state=invalid-fixture-state';
  }}
};
await import('../src/background.js');

const rpc=(type,values={})=>new Promise((resolve,reject)=>{
  assert.equal(receive({type,...values},{id:'fixture',url:extension+'dashboard.html'},response=>{
    if(response.ok) resolve(response.value);
    else reject(new Error(response.error));
  }),true);
});
beforeEach(async()=>{
  await db.settings.clear();
  for(const key of Object.keys(local)) delete local[key];
  authCalls=0;
});

test('the background saves a new Claude key only after explicit consent',async()=>{
  const key='sk-ant-fixture';
  for(const agreed of [undefined,false,'true']) await assert.rejects(rpc('secret:claude',{key,agreed}),/Agree/);
  assert.equal(local.claudeKey,undefined);
  assert.equal((await settings()).claudeConsentAt,undefined);
  await rpc('secret:claude',{key,agreed:true});
  const at=(await settings()).claudeConsentAt;
  assert.equal(new Date(at).toISOString(),at);
  assert.equal(local.claudeKey,key);
  await rpc('secret:claude',{key:'sk-ant-fixture-replacement'});
  assert.equal((await settings()).claudeConsentAt,at);
});

test('the background records consent before opening OAuth with either provider',async()=>{
  local.gmailClientId='123456-fixture.apps.googleusercontent.com';
  local.outlookClientId='00000000-0000-4000-8000-000000000001';
  for(const provider of ['gmail','outlook']) {
    await db.settings.clear();
    const before=authCalls;
    await assert.rejects(rpc('mail:connect',{provider}),/Agree/);
    assert.equal(authCalls,before);
    assert.equal((await settings()).mailConsentAt,undefined);
    await assert.rejects(rpc('mail:connect',{provider,agreed:true}),/state did not match/);
    assert.equal(authCalls,before+1);
  }
});

test('normalization recognizes legacy credentials and backup replacement keeps local consent',async()=>{
  await updateSettings({gmail:true,gmailSince:'2026-12-01T00:00:00.000Z'});
  // A restored mail setting alone is not a connected mailbox.
  assert.equal((await rpc('integrations:status')).mailConsentAt,undefined);
  local.mailAccount='sam@example.invalid';
  local.claudeKey='sk-ant-fixture';
  const {claudeConsentAt,mailConsentAt}=await rpc('integrations:status');
  for(const at of [claudeConsentAt,mailConsentAt]) assert.equal(new Date(at).toISOString(),at);
  const backup=await previewBackup(await makeBackup());
  for(const field of ['claudeConsentAt','mailConsentAt']) assert.equal(backup.records.settings[field],undefined);
  await restoreBackup(backup,'replace');
  assert.equal((await settings()).claudeConsentAt,claudeConsentAt);
  assert.equal((await settings()).mailConsentAt,mailConsentAt);
  await db.settings.clear();
  await restoreBackup(backup,'replace');
  assert.equal((await settings()).claudeConsentAt,undefined);
  assert.equal((await settings()).mailConsentAt,undefined);
});
