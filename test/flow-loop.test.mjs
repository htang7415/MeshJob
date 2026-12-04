import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir,mkdtemp,rm,stat,unlink,utimes,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readFlowState,readLegacyRoundRequests,saveFlowState,watchFlowCode } from '../scripts/flow-loop.mjs';
import { flowScheduler,workdayRunExhausted } from '../scripts/session-flow.mjs';

async function scratch(t) {
  const dir=await mkdtemp(join(tmpdir(),'meshjob-flow-loop-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('flow code watch detects edits and removals of imported harness files',async t=>{
  const root=await scratch(t);
  for(const subdir of ['scripts','src','test/fixtures']) await mkdir(join(root,subdir),{recursive:true});
  const entry=join(root,'scripts','flow.mjs');
  const fixture=join(root,'test','fixtures','data.mjs');
  await writeFile(entry,"import '../src/bridge.mjs';\nawait Promise.resolve();\n");
  await writeFile(join(root,'src','bridge.mjs'),"import '../test/fixtures/data.mjs';\n");
  await writeFile(fixture,'export const value=1;\n');
  const time=new Date(1700000000000);
  await utimes(fixture,time,time);
  const changed=await watchFlowCode(root,entry,Infinity);
  assert.equal(await changed(),false);
  await writeFile(join(root,'scripts','unrelated.mjs'),'export {};\n');
  assert.equal(await changed(),false);
  await writeFile(fixture,'export const value=2;\n');
  await utimes(fixture,time,time);
  assert.equal((await stat(fixture)).mtimeMs,+time);
  assert.equal(await changed(),true);
  const refreshed=await watchFlowCode(root,entry,Infinity);
  assert.equal(await refreshed(),false);
  await unlink(fixture);
  assert.equal(await refreshed(),true);
});

test('flow reload restores cooldown escalation, round spacing and the consumed marker from disk',async t=>{
  const dir=await scratch(t);
  assert.equal(await readFlowState(dir),undefined);
  const minute=60_000;
  let time=0;
  const now=()=>time;
  const scheduler=flowScheduler({now,marker:'build-1'});
  scheduler.begin('build-1');
  scheduler.startWorkday();
  assert.equal(scheduler.rateLimit('intel'),60*minute);
  const host='intel.wd1.myworkdayjobs.com', url='https://'+host+'/jobs/job/Engineer_R123/apply';
  const starved='https://crowdstrike.wd5.myworkdayjobs.com/jobs/job/Engineer_R124/apply';
  const fixture=(name,value)=>writeFile(join(dir,name),JSON.stringify(value));
  await Promise.all([
    fixture('tab-1-step-1.json',{tab:1,provider:'workday',url}),
    fixture('tab-1-requests.json',[
      {host,endpoint:'/wday/cxs/example'},
      {host,endpoint:'/wday/diagnostics/log/info'},
      {host:'cdn.example.com',endpoint:'/assets/runtime.js'}
    ]),
    fixture('tab-2-step-1.json',{tab:2,provider:'workday',url:starved,status:workdayRunExhausted})
  ]);
  scheduler.finishRound(await readLegacyRoundRequests(dir));
  await saveFlowState(dir,scheduler);
  const state=await readFlowState(dir);
  assert.deepEqual(new Map(state.previousRequests),new Map([[url,{count:1,starved:false}],[starved,{count:0,starved:true}]]));
  const restored=flowScheduler({now,marker:'build-2',state,resume:true});
  assert.equal(restored.cooling('intel'),true);
  assert.equal(restored.ready('build-2'),false);
  time=20*minute;
  assert.equal(restored.ready('build-1'),false);
  assert.equal(restored.ready('build-2'),true);
  restored.begin('build-2');
  time=60*minute;
  assert.equal(restored.ready('build-2'),true);
  assert.equal(restored.rateLimit('intel'),180*minute);
});

test('foreground launcher replaces the worker with the same arguments and forwards Ctrl-C', {timeout:10000}, async t=>{
  const dir=await scratch(t);
  const script=join(dir,'worker.mjs');
  const helpers=new URL('../scripts/flow-loop.mjs',import.meta.url).href;
  await writeFile(script,`import {flowWorker,requestFlowReload,superviseFlow} from ${JSON.stringify(helpers)};
const args=process.argv.slice(2);
if(!flowWorker) await superviseFlow(process.argv[1],args);
else if(flowWorker==='start') {
  await requestFlowReload();
  console.log('old worker stopped');
} else {
  await new Promise(resolve=>{
    process.once('SIGINT',resolve);
    process.on('message',()=>{});
    console.log(JSON.stringify(args));
  });
  process.removeAllListeners('message');
  console.log('new worker interrupted');
}
`);
  const args=['flow','--loop','--dir',dir,'-o','relative path.md'];
  const launcher=spawn(process.execPath,[script,...args],{stdio:['ignore','pipe','pipe']});
  t.after(()=>{if(launcher.exitCode===null&&launcher.signalCode===null) launcher.kill('SIGINT');});
  let output='',errors='',interrupted=false;
  launcher.stderr.setEncoding('utf8').on('data',chunk=>{errors+=chunk;});
  launcher.stdout.setEncoding('utf8').on('data',chunk=>{
    output+=chunk;
    if(!interrupted&&output.includes('old worker stopped')&&output.includes(JSON.stringify(args))) {
      interrupted=true;
      launcher.kill('SIGINT');
    }
  });
  assert.deepEqual(await once(launcher,'close'),[0,null],errors);
  assert.match(output,/new worker interrupted/);
});
