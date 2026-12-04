import { test } from 'node:test';
import assert from 'node:assert/strict';
import Dexie from 'dexie';

const windowEvents=new EventTarget();
globalThis.addEventListener=windowEvents.addEventListener.bind(windowEvents);
const {sameData,watchData}=await import('../src/ui.js');
delete globalThis.addEventListener;

test('sameData compares cached rows by index and nested records by defined keys',()=>{
  const row={id:'job',detail:{title:'Engineer'}};
  const other={id:'another-job'};
  assert.equal(sameData([row,other],[row,other]),true);
  assert.equal(sameData([row,other],[other,row]),false);
  assert.equal(sameData([row],[row,undefined]),false);
  assert.equal(sameData(row,{detail:{note:undefined,title:'Engineer'},id:'job',note:undefined}),true);
  assert.equal(sameData(row,{detail:{title:'Designer'},id:'job'}),false);
  assert.equal(sameData({a:1,b:undefined},{a:undefined,b:1}),false);
});

test('sameData detects Map and Set entry changes and compares Dates by time',()=>{
  const senders=new Map([['example.com',{company:'Example'}],['other.com',{company:'Other'}]]);
  assert.equal(sameData(senders,new Map([...structuredClone(senders)].reverse())),true);
  assert.equal(sameData(senders,new Map(senders).set('example.com',{company:'Renamed'})),false);
  assert.equal(sameData(new Map([['a',undefined]]),new Map([['b',undefined]])),false);
  assert.equal(sameData(new Set(['a','b']),new Set(['b','a'])),true);
  assert.equal(sameData(new Set(['a','b']),new Set(['a','c'])),false);
  assert.equal(sameData(new Date(100),new Date(100)),true);
  assert.equal(sameData(new Date(100),new Date(200)),false);
  const instance=new URL('https://example.com/');
  assert.equal(sameData(instance,instance),true);
  assert.equal(sameData(instance,new URL(instance)),false);
});

function watch(t,load,callbacks) {
  globalThis.document=new EventTarget();
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10_000});
  const subscription=watchData(['settings','applications','events'],load,callbacks);
  t.after(()=>{
    subscription.unsubscribe();
    delete globalThis.document;
  });
}

function write(...tables) {
  Dexie.on.storagemutated.fire(Object.fromEntries(tables.map(table=>['idb://meshjob/'+table+'/',{}])));
}

function pointerDown(inNavigation) {
  const event=new Event('pointerdown');
  Object.defineProperty(event,'target',{value:{closest:()=>inNavigation}});
  windowEvents.dispatchEvent(event);
}

test('watchData folds background writes after navigation and advances the timer for application writes',async t=>{
  let loads=0;
  watch(t,async()=>++loads,{next:()=>{},error:assert.fail});
  await Promise.resolve();

  pointerDown(true);
  write('settings','runtime');
  t.mock.timers.tick(4999);
  assert.equal(loads,1);
  t.mock.timers.tick(1);
  assert.equal(loads,2);
  await Promise.resolve();

  write('settings');
  t.mock.timers.tick(50);
  write('applications');
  t.mock.timers.tick(99);
  assert.equal(loads,2);
  t.mock.timers.tick(1);
  assert.equal(loads,3);
  await Promise.resolve();

  write('events');
  t.mock.timers.tick(100);
  assert.equal(loads,4);
  await Promise.resolve();

  pointerDown(false);
  write('settings');
  t.mock.timers.tick(100);
  assert.equal(loads,5);
});

test('watchData skips equal reloads and delivers equal data again after an error',async t=>{
  const values=[],failures=[];
  let loads=0;
  watch(t,async()=>{
    if(++loads===3) throw new Error('Database unavailable');
    return {senders:new Map([['example.com',loads===5?'Renamed':'Example']])};
  },{next:data=>values.push(data.senders.get('example.com')),error:error=>failures.push(error.message)});
  await Promise.resolve();
  assert.deepEqual(values,['Example']);

  for(let i=0;i<4;i++) {
    write('applications');
    t.mock.timers.tick(100);
    await Promise.resolve();
  }
  assert.equal(loads,5);
  assert.deepEqual(failures,['Database unavailable']);
  assert.deepEqual(values,['Example','Example','Renamed']);
});
