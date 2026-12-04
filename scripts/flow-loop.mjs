import { fork } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { readFile,readdir,rename,stat,unlink,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import { isWorkdayHost } from './live-autofill-policy.mjs';
import { flowTabKey,workdayRunExhausted,workdayTelemetry } from './session-flow.mjs';

const missing=error=>{if(error.code!=='ENOENT') throw error;};
const flowStateFile='flow-state.json';

export async function publishFlowFile(dir,name,body) {
  const staged=join(dir,'.'+name+'-'+randomUUID());
  try {
    await writeFile(staged,body,{mode:0o600,flag:'wx'});
    await rename(staged,join(dir,name));
  } finally {await unlink(staged).catch(missing);}
}

export async function readFlowState(dir) {
  const saved=await readFile(join(dir,flowStateFile),'utf8').catch(missing);
  return saved&&JSON.parse(saved);
}

export function saveFlowState(dir,scheduler) {
  return publishFlowFile(dir,flowStateFile,JSON.stringify(scheduler.snapshot())+'\n');
}

export async function readLegacyRoundRequests(dir) {
  const files=await readdir(dir);
  const read=name=>readFile(join(dir,name),'utf8').then(JSON.parse).catch(missing);
  const tabs=await Promise.all(files.filter(name=>/^tab-\d+-step-1\.json$/.test(name)).map(async name=>{
    const row=await read(name);
    if(row?.provider!=='workday'||!row.url) return null;
    const requests=await read('tab-'+row.tab+'-requests.json')??[];
    return [flowTabKey(row.url),{
      count:requests.filter(request=>isWorkdayHost(request.host)&&!request.blockedReason&&!workdayTelemetry(request.endpoint)).length,
      starved:row.status===workdayRunExhausted||requests.some(request=>request.blockedReason===workdayRunExhausted)
    }];
  }));
  return tabs.filter(Boolean);
}

export async function watchFlowCode(root,entry,startedAt=performance.timeOrigin) {
  const {metafile}=await build({absWorkingDir:root,entryPoints:[entry],bundle:true,packages:'external',
    platform:'node',format:'esm',write:false,metafile:true,logLevel:'silent'});
  const files=Object.keys(metafile.inputs).filter(file=>/^(scripts|test\/fixtures)\//.test(file));
  async function fingerprint(file) {
    const body=await readFile(join(root,file)).catch(missing);
    return body&&createHash('sha256').update(body).digest('hex');
  }
  const original=await Promise.all(files.map(fingerprint));
  // Also catch edits made while Node was loading modules before the first snapshot.
  const startupStats=await Promise.all(files.map(file=>stat(join(root,file)).catch(missing)));
  const checkedAt=performance.timeOrigin+performance.now();
  const changedDuringStartup=startupStats.some(info=>!info||(info.mtimeMs>startedAt&&info.mtimeMs<=checkedAt));
  return async ()=>{
    if(changedDuringStartup) return true;
    const current=await Promise.all(files.map(fingerprint));
    return files.some((_,index)=>current[index]!==original[index]);
  };
}

export const flowWorker=process.send&&process.env.MESHJOB_FLOW_WORKER;

export async function requestFlowReload() {
  if(!process.connected) return;
  const disconnected=once(process,'disconnect');
  process.send('reload',error=>{if(error&&process.connected) process.disconnect();});
  await disconnected;
}

export async function superviseFlow(script,args) {
  // Keep the shell's foreground job alive across worker replacements.
  const children=new Set();
  let stopping=false;
  let finished;
  const done=new Promise(resolve=>{finished=resolve;});
  function remove(child) {
    children.delete(child);
    if(!children.size) finished();
  }
  // Unattended rounds keep a log beside the session, and a crashed worker restarts
  // (at most 5 times in a row) instead of silently ending the loop.
  const dirIndex=args.indexOf('--dir');
  const log=dirIndex>=0&&args[dirIndex+1]?createWriteStream(join(args[dirIndex+1],'flow-loop.log'),{flags:'a',mode:0o600}):null;
  let crashes=0;
  function start(previous) {
    const child=fork(script,args,{stdio:['inherit',log?'pipe':'inherit',log?'pipe':'inherit','ipc'],
      env:{...process.env,MESHJOB_FLOW_WORKER:previous?'resume':'start'}});
    if(log) {
      child.stdout.on('data',chunk=>{process.stdout.write(chunk);log.write(chunk);});
      child.stderr.on('data',chunk=>{process.stderr.write(chunk);log.write(chunk);});
    }
    children.add(child);
    child.once('message',message=>{
      if(message!=='reload') return;
      if(stopping) {
        if(child.connected) child.disconnect();
      } else start(child);
    });
    child.once('spawn',()=>{if(previous?.connected) previous.disconnect();});
    child.once('error',error=>{
      console.error(error.message);
      process.exitCode=1;
      if(previous?.connected) previous.disconnect();
      if(!child.pid) remove(child);
    });
    child.once('exit',(code,signal)=>{
      if(!stopping&&code!==0&&signal!=='SIGINT'&&children.size===1&&crashes<5) {
        crashes++;
        log?.write(`${new Date().toISOString()} worker exited (${code??signal}); restarting in 60 s (${crashes}/5)\n`);
        setTimeout(()=>{if(!stopping) start(child); remove(child);},60000);
        return;
      }
      if(code===0) crashes=0;
      if(!stopping&&code!==0) process.exitCode=code??(signal==='SIGINT'?130:1);
      remove(child);
    });
  }
  function interrupt() {
    stopping=true;
    for(const child of children) child.kill('SIGINT');
  }
  process.on('SIGINT',interrupt);
  try {
    start();
    await done;
  } finally {process.removeListener('SIGINT',interrupt);}
}
