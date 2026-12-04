import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { db } from '../src/db.js';
import { saveApplication, setTailoredResume, undoEvent } from '../src/tracker.js';

test('submit ignores an attached file for Tailored resume and Undo restores the prior selection',async()=>{
  const listener={addListener(){}};
  const storage={setAccessLevel:async()=>{}};
  let receive;
  globalThis.chrome={
    runtime:{id:'fixture',getURL:path=>'chrome-extension://fixture/'+path,onStartup:listener,onInstalled:listener,
      onMessage:{addListener(callback){receive=callback;}}},
    alarms:{onAlarm:listener,clear:async()=>true},
    storage:{local:storage,session:storage},
    action:{onClicked:listener},notifications:{onClicked:listener},tabs:{onRemoved:listener,onUpdated:listener}
  };
  await import('../src/background.js');
  const url='https://boards.greenhouse.io/example/jobs/123';
  const {application}=await saveApplication({url,company:'Example',title:'Backend Engineer'});
  const original={id:'resume',name:'Saved.pdf',label:'Backend',revision:1};
  await db.materials.add({...original,type:'resume'});
  await db.applications.update(application.id,{materials:{resume:original}});
  const selected=await setTailoredResume(application.id,true);
  const marker={tailored:true};
  assert.deepEqual(selected.materials.resume,marker);
  await db.runtime.add({id:'form-tab:1',kind:'form',appId:application.id,origin:new URL(url).origin,
    url,provider:'greenhouse',expiresAt:Date.now()+10_000});
  const submit=files=>new Promise((resolve,reject)=>{
    assert.equal(receive({type:'page:intent',page:url,files},{id:'fixture',url,frameId:0,tab:{id:1}},
      response=>response.ok?resolve(response.value):reject(new Error(response.error))),true);
  });
  const originalFilter=db.materials.filter;
  db.materials.filter=()=>assert.fail('Tailored resume must skip the saved-file search');
  try {
    await submit([{name:original.name,label:'Resume'}]);
    assert.deepEqual((await db.applications.get(application.id)).materials.resume,marker);
    await submit(undefined);
    assert.deepEqual((await db.applications.get(application.id)).materials.resume,marker);
  } finally {
    db.materials.filter=originalFilter;
  }
  const history=await db.events.filter(row=>row.kind==='materials').toArray();
  assert.equal(history.length,1);
  await undoEvent(history[0].id);
  assert.deepEqual((await db.applications.get(application.id)).materials.resume,original);
});
