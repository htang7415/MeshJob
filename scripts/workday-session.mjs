import { fork,spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { appendFile,mkdir,mkdtemp,readFile,readdir,readlink,rename,rm,rmdir,stat,unlink,writeFile } from 'node:fs/promises';
import { platform } from 'node:os';
import { basename,dirname,join,resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { clientRead,fakeProfile } from '../test/fixtures/ats-autofill.mjs';
import { addFillDiagnostics,assertFixtureContact,auditForm,copyTestExtension,expectedRow,inspect,readAddedFields,reportFields,resetFixtureInputs,rpc,seed,summarizeFields } from './autofill-harness.mjs';
import { backgroundPage,emulateActivePage,openChrome } from './chrome-cdp.mjs';
import { blockWorkdayRequest,guardWorkdayForm,isWorkdayApplication,isWorkdayHost,readOnlyGraphql,workdayBodyHint,workdayNavigation } from './live-autofill-policy.mjs';
import { applicationDestination,blockFlowRequest,flowGuard,flowPage,flowProvider,flowScheduler,flowTabKey,flowUpdateMarker,guardFrame,runFlowTabs,singlePageFlow,workdayFlowBudget,workdayFlowInterceptor,workdayRunExhausted } from './session-flow.mjs';
import { checkStorage } from './test-storage.mjs';
import { appendSnapshotChoices,snapshotChoices } from './workday-snapshot.mjs';
import { serializeFormSnapshot } from './form-snapshot.mjs';
import { flowWorker,publishFlowFile,readFlowState,readLegacyRoundRequests,requestFlowReload,saveFlowState,superviseFlow,watchFlowCode } from './flow-loop.mjs';
import { ORACLE_BOARD_ORIGINS,JIBE_BOARD_ORIGINS } from '../src/default-job-boards.js';

const boards=new Map([
  ['Intel','https://intel.wd1.myworkdayjobs.com/External'],
  ['Adobe','https://adobe.wd5.myworkdayjobs.com/external_experienced'],
  ['CrowdStrike','https://crowdstrike.wd5.myworkdayjobs.com/crowdstrikecareers'],
  ['Workday','https://workday.wd5.myworkdayjobs.com/Workday'],
  ['Rockwell Automation','https://rockwellautomation.wd1.myworkdayjobs.com/External_Rockwell_Automation']
]);
const hosts=['https://*.myworkdayjobs.com/*','https://*.myworkdaysite.com/*','https://jobs.smartrecruiters.com/*',
  'https://jobs.ashbyhq.com/*','https://*.greenhouse.io/*','https://jobs.lever.co/*','https://jobs.eu.lever.co/*',
  'https://apply.workable.com/*','https://*.icims.com/*','https://*.oraclecloud.com/*',...ORACLE_BOARD_ORIGINS,...JIBE_BOARD_ORIGINS];
const formMarker='[data-automation-id^="formField-"], form[data-automation-id], [data-automation-id^="applyFlow"] :is(input,select,textarea)';
const connect=url=>chromium.connectOverCDP(url,{timeout:15000,noDefaults:true});
const errorText=error=>error.message.split('\n')[0];
const script=fileURLToPath(import.meta.url);
const sessionPath=dir=>join(dir,'session.json');
const missing=error=>{if(error.code!=='ENOENT') throw error;};
const controlName=/^control-[a-z0-9]{6}$/i;
const sessionBusy='This session already has a fill, flow, update, or reopen in progress.';
const updateName=/^update-[a-z0-9]{6}$/i;

async function sessionOperation(dir,run) {
  const lock=join(dir,'.session-running');
  await mkdir(lock,{mode:0o700}).catch(error=>{
    if(error.code==='EEXIST') throw new Error(sessionBusy);
    throw error;
  });
  try {return await run();}
  finally {await rmdir(lock);}
}

async function hasWorkdayForm(frame) {
  return frame.locator(formMarker).count().then(Boolean).catch(()=>false);
}


async function readSession(dir) {
  const session=JSON.parse(await readFile(sessionPath(dir),'utf8'));
  if(!/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-f-]+$/i.test(session?.socketUrl)||
    !/^[a-p]{32}$/.test(session?.extensionId)) {
    throw new Error('session.json must name a local Chrome session and the test extension.');
  }
  return session;
}

async function openDashboard(page,id) {
  const missingExtension=()=>new Error('The test extension is missing or unavailable. Run update --dir <D> for this session.');
  try {
    await page.goto('chrome-extension://'+id+'/dashboard.html');
  } catch(error) {
    if(/net::ERR_(?:BLOCKED_BY_CLIENT|FILE_NOT_FOUND|FAILED)\b/.test(error.message)) throw missingExtension();
    throw error;
  }
  if(await page.evaluate(()=>globalThis.chrome?.runtime?.id)!==id) throw missingExtension();
}

async function savedProfile(dashboard) {
  return dashboard.evaluate(()=>new Promise((done,fail)=>{
    const open=indexedDB.open('meshjob');
    open.onerror=()=>fail(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      if(!db.objectStoreNames.contains('settings')) {
        db.close();
        done(null);
        return;
      }
      const request=db.transaction('settings').objectStore('settings').get('settings');
      request.onsuccess=()=>done(request.result?.profile??null);
      request.onerror=()=>fail(request.error);
      db.close();
    };
  }));
}

async function prepareDashboard(dashboard,{reseed=process.env.MESHJOB_RESEED==='1',checkContact=false}={}) {
  const profile=reseed?null:await savedProfile(dashboard);
  if(reseed||!Object.values(profile??{}).some(value=>value?.length>0)) await seed(dashboard);
  else await rpc(dashboard,'mode:set',{mode:'Paused'});
  if(checkContact) {
    const saved=await savedProfile(dashboard);
    assertFixtureContact(saved);
    if(profile&&!reseed) await seed(dashboard,{answersOnly:true});
    const [education]=saved.education??[];
    if(education?.school==='Example College'&&education.degree==='Bachelors') {
      const {school,degree}=fakeProfile.education[0];
      await rpc(dashboard,'settings:update',{config:{profile:{education:[{...education,school,degree},...saved.education.slice(1)]}}});
    }
  }
}

async function checkExtensionId(extensionDir,expected) {
  const {key}=JSON.parse(await readFile(join(extensionDir,'manifest.json'),'utf8'));
  const id=key&&createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32)
    .replace(/[\da-f]/g,digit=>String.fromCharCode(97+parseInt(digit,16)));
  if(id!==expected) throw new Error('The rebuilt extension must use the same manifest key as this session.');
}

async function publishSession(dir,session) {
  const staged=join(session.extensionDir,'.session.json');
  await writeFile(staged,JSON.stringify(session,null,2)+'\n',{mode:0o600,flag:'wx'});
  try {await rename(staged,sessionPath(dir));}
  finally {await unlink(staged).catch(missing);}
}

async function lastFillUrls(dir) {
  const reports=await Promise.all((await readdir(dir)).filter(name=>/^workday-tab-\d+\.json$/.test(name)).map(async name=>{
    const path=join(dir,name);
    const [info,body]=await Promise.all([stat(path),readFile(path,'utf8')]);
    return {mtime:info.mtimeMs,...JSON.parse(body)};
  }));
  if(!reports.length) return [];
  reports.sort((a,b)=>b.mtime-a.mtime);
  const summaryPath=join(dir,'summary.md');
  const [summary,info]=await Promise.all([readFile(summaryPath,'utf8').catch(missing),stat(summaryPath).catch(missing)]);
  const latest=reports[0];
  if(info?.mtimeMs>=latest.mtime&&summary.includes('No Workday application URLs were open.')) return [];
  // Older fills identify their tabs through the summary. New fills also identify partial runs.
  const tabs=new Set([...String(summary??'').matchAll(/^\| (\d+) \/ /gm)].map(match=>Number(match[1])));
  return [...new Set(reports.filter(report=>latest.runId?report.runId===latest.runId:!summary||tabs.has(report.tab))
    .sort((a,b)=>a.tab-b.tab).map(report=>report.url).filter(url=>isWorkdayApplication(url,true)))];
}

async function launch(dir,restoreSession,{urls:openUrls,cookies}={}) {
  const urls=restoreSession?(openUrls??await lastFillUrls(dir)):[];
  const extensionDir=await mkdtemp(join(dir,'extension-'));
  await copyTestExtension(extensionDir,hosts);
  if(restoreSession) await checkExtensionId(extensionDir,(await readSession(dir)).extensionId);
  const executable=process.env.MESHJOB_BROWSER??(platform()==='darwin'?
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':chromium.executablePath());
  const native=openChrome(executable,join(dir,'profile'),{socket:true,visible:!restoreSession,headless:false,stderr:null,
    args:['--use-mock-keychain','--disable-sync']});
  let browser;
  try {
    const {id}=await native.send('Extensions.loadUnpacked',{path:extensionDir});
    if(cookies?.length) await native.send('Storage.setCookies',{cookies});
    for(let i=0;!native.socketUrl()&&!native.exited()&&i<100;i++) await delay(50);
    const socketUrl=native.socketUrl();
    if(!socketUrl) throw new Error('Chrome did not publish a local DevTools socket.');
    browser=await connect(socketUrl);
    const context=browser.contexts()[0];
    const dashboard=restoreSession?await backgroundPage(browser):await context.newPage();
    const startup=context.pages().find(page=>page!==dashboard&&page.url()==='about:blank');
    await openDashboard(dashboard,id);
    await prepareDashboard(dashboard);
    // Replay tabs explicitly so Chrome's startup session restore cannot open normal windows.
    for(const url of urls.length?urls:boards.values()) await native.send('Target.createTarget',{url,background:true});
    await dashboard.close();
    if(startup) await startup.close();
    const controlDir=await mkdtemp(join(dir,'control-'));
    const session={socketUrl,extensionId:id,extensionDir,control:basename(controlDir)};
    await publishSession(dir,session);
    return {native,session,controlDir};
  } catch(error) {
    await native.close();
    throw error;
  } finally {
    // Playwright closes only its transport for a browser attached over CDP.
    await browser?.close().catch(()=>{});
  }
}

async function replaceExtension(dir,native,session,dist) {
  const {socketUrl,extensionId,extensionDir:previous}=session;
  const extensionDir=await mkdtemp(join(dir,'extension-'));
  let browser,dashboard,loading=false,keepCopy=false;
  try {
    await copyTestExtension(extensionDir,hosts,dist);
    await checkExtensionId(extensionDir,extensionId);
    const marker=basename(extensionDir), markerFile='meshjob-session-build.txt';
    await writeFile(join(extensionDir,markerFile),marker,{mode:0o600,flag:'wx'});
    browser=await connect(socketUrl);
    loading=true;
    // The manifest key gives both builds the same ID. Chrome replaces the registration in place,
    // keeping extension storage and avoiding an uninstall that could erase the saved profile.
    const {id}=await native.send('Extensions.loadUnpacked',{path:extensionDir});
    if(id!==extensionId) throw new Error('Chrome returned an unexpected extension ID.');
    dashboard=await backgroundPage(browser);
    await openDashboard(dashboard,id);
    const active=await dashboard.evaluate(name=>fetch(chrome.runtime.getURL(name),{cache:'no-store'}).then(response=>response.text()),markerFile);
    if(active!==marker) throw new Error('Chrome did not activate the new extension copy.');
    await prepareDashboard(dashboard,{reseed:false});
    await publishSession(dir,{...session,extensionDir});
    session.extensionDir=extensionDir;
    keepCopy=true;
    await rm(previous,{recursive:true,force:true}).catch(()=>{});
  } catch(error) {
    if(loading) {
      try {await native.send('Extensions.loadUnpacked',{path:previous});}
      catch(restoreError) {
        keepCopy=true;
        throw new Error(errorText(error)+' Previous extension could not be restored: '+errorText(restoreError));
      }
    }
    throw error;
  } finally {
    await dashboard?.close().catch(()=>{});
    await browser?.close().catch(()=>{});
    if(!keepCopy) await rm(extensionDir,{recursive:true,force:true}).catch(()=>{});
  }
}

async function serveUpdates(dir,{native,session,controlDir}) {
  while(!native.exited()) {
    for(const name of await readdir(controlDir)) {
      if(!updateName.test(name)) continue;
      const request=join(controlDir,name);
      const command=join(request,'dist');
      const dist=await readFile(command,'utf8').catch(missing);
      if(!dist) continue;
      await unlink(command);
      let result;
      try {
        await sessionOperation(dir,()=>replaceExtension(dir,native,session,dist));
        result={extensionDir:session.extensionDir};
      } catch(error) {result={error:errorText(error)};}
      const staged=join(request,'.result');
      await writeFile(staged,JSON.stringify(result),{mode:0o600,flag:'wx'});
      await rename(staged,join(request,'result'));
    }
    await delay(350,undefined,{ref:false});
  }
}

async function requestUpdate(dir,control) {
  const request=await mkdtemp(join(dir,control,'update-'));
  const staged=join(request,'.dist'), response=join(request,'result');
  await writeFile(staged,resolve(process.env.MESHJOB_DIST??'dist'),{mode:0o600,flag:'wx'});
  await rename(staged,join(request,'dist'));
  const deadline=Date.now()+120000;
  do {
    const body=await readFile(response,'utf8').catch(missing);
    if(body) {
      await unlink(response);
      await rmdir(request);
      return JSON.parse(body);
    }
    await delay(250);
  } while(Date.now()<deadline);
  throw new Error('No update result yet. Check the helper response at '+response+'.');
}

async function update(dir) {
  const {control}=await readSession(dir);
  if(!controlName.test(control??'')) throw new Error(
    'This session uses the old helper. One emergency reopen is required to enable updates and may sign you out.');
  let result=await requestUpdate(dir,control);
  if(result.error===sessionBusy) console.error('Update is waiting for the active session operation.');
  while(result.error===sessionBusy) {
    await delay(1000);
    result=await requestUpdate(dir,control);
  }
  if(result.error) throw new Error(result.error);
  // The keeper may predate this invocation. Seed using the update caller's fixtures.
  if(process.env.MESHJOB_RESEED==='1') await sessionOperation(dir,async ()=>{
    const {socketUrl,extensionId}=await readSession(dir);
    const browser=await connect(socketUrl);
    let dashboard;
    try {
      dashboard=await backgroundPage(browser);
      await openDashboard(dashboard,extensionId);
      await seed(dashboard);
    } finally {
      await dashboard?.close().catch(()=>{});
      await browser.close().catch(()=>{});
    }
  });
  await publishFlowFile(dir,flowUpdateMarker,JSON.stringify({build:basename(result.extensionDir)})+'\n');
  console.log(result.extensionDir);
}

async function open(dir) {
  await mkdir(dir,{recursive:true,mode:0o700});
  // Claim this profile before launching so two invocations cannot adopt each other's Chrome.
  await mkdir(join(dir,'profile'),{mode:0o700}).catch(error=>{
    if(error.code==='EEXIST') throw new Error('This directory already has a Chrome profile. Use reopen for that session or choose a fresh directory for open.');
    throw error;
  });
  await startKeeper(dir,false).catch(async error=>{
    await rmdir(join(dir,'profile')).catch(()=>{});
    throw error;
  });
}

async function startKeeper(dir,restoreSession,session) {
  // Chrome requires the debugging pipe for extension installation. The detached helper owns the pipe
  // until Chrome exits, while this command waits only for the session file.
  const keeper=fork(script,['keep-open',...(restoreSession?['--restore-session']:[]),'--dir',dir],{
    detached:true,stdio:['ignore','ignore','ignore','ipc'],execArgv:[]
  });
  const sessionFile=await new Promise((done,fail)=>{
    keeper.once('error',fail);
    keeper.once('exit',()=>fail(new Error('Chrome session helper exited during setup.')));
    keeper.once('message',({file,error})=>error?fail(new Error(error)):done(file));
    keeper.send({session},error=>{if(error) fail(error);});
  }).finally(()=>{
    if(keeper.connected) keeper.disconnect();
    keeper.unref();
  });
  console.log(sessionFile);
}

function processInfo(pid) {
  const result=spawnSync('/bin/ps',['-ww','-p',String(pid),'-o','ppid=','-o','lstart=','-o','args='],{encoding:'utf8'});
  if(result.error) throw result.error;
  if(result.status===1&&!result.stdout.trim()&&!result.stderr.trim()) return null;
  if(result.status!==0) throw new Error('Could not inspect session process '+pid+'.');
  const match=/^\s*(\d+)\s+(.+)$/.exec(result.stdout.trimEnd());
  if(!match) throw new Error('Could not identify session process '+pid+'.');
  return {pid,parent:Number(match[1]),signature:match[2]};
}

function stillRunning(identity) {
  return processInfo(identity.pid)?.signature===identity.signature;
}

async function waitForExit(identities,timeout) {
  const deadline=Date.now()+timeout;
  let running;
  while((running=identities.filter(stillRunning)).length&&Date.now()<deadline) await delay(200);
  return running;
}

function requestChromeClose(socketUrl) {
  return new Promise(done=>{
    const socket=new WebSocket(socketUrl);
    const timer=setTimeout(finish,3000);
    function finish() {
      clearTimeout(timer);
      socket.close();
      done();
    }
    socket.addEventListener('open',()=>socket.send(JSON.stringify({id:1,method:'Browser.close'})),{once:true});
    socket.addEventListener('message',finish,{once:true});
    socket.addEventListener('close',finish,{once:true});
    socket.addEventListener('error',finish,{once:true});
  });
}

async function stopSession(dir,socketUrl) {
  const profile=join(dir,'profile');
  // Legacy sessions only recorded the socket. Chrome's profile lock identifies its owner.
  const lock=await readlink(join(profile,'SingletonLock')).catch(missing);
  if(!lock) return;
  const pid=Number(/-(\d+)$/.exec(lock)?.[1]);
  if(!Number.isSafeInteger(pid)||pid<=1) throw new Error('Could not identify the Chrome process from the profile lock.');
  const chrome=processInfo(pid);
  if(!chrome) return;
  const keeper=chrome.parent>1&&processInfo(chrome.parent);
  const helperArgs='scripts/workday-session.mjs keep-open';
  const keeperMatches=keeper&&['',' --restore-session'].some(option=>
    keeper.signature.endsWith(helperArgs+option+' --dir '+dir));
  const chromeArgs=' --remote-debugging-pipe --user-data-dir='+profile+' --remote-debugging-port=0 ';
  if(!keeperMatches||!chrome.signature.includes(chromeArgs)) {
    if(!stillRunning(chrome)) return;
    throw new Error('The Chrome profile is owned by a process outside this session helper.');
  }
  const portFile=await readFile(join(profile,'DevToolsActivePort'),'utf8').catch(missing);
  const [port,path]=(portFile??'').trim().split(/\r?\n/);
  if(socketUrl!=='ws://127.0.0.1:'+port+path) {
    if(!stillRunning(chrome)&&!(await waitForExit([keeper],3000)).length) return;
    throw new Error('session.json does not match the DevTools socket of the Chrome profile.');
  }
  let session;
  let browser;
  try {
    browser=await connect(socketUrl);
    const urls=browser.contexts()[0].pages().map(page=>page.url()).filter(address=>{
      const url=new URL(address);
      return url.protocol==='https:'&&(isWorkdayHost(url.hostname)||flowProvider(address));
    });
    session={urls};
    // Session cookies normally depend on Chrome's window restore. Pass only Workday's through local IPC.
    const cdp=await browser.newBrowserCDPSession();
    const {cookies}=await cdp.send('Storage.getCookies');
    session.cookies=cookies.filter(({domain,session,partitionKeyOpaque})=>
      session&&!partitionKeyOpaque&&(isWorkdayHost(domain)||/(^|\.)myworkday\.com$/i.test(domain)))
      .map(({domain,session,size,expires,partitionKeyOpaque,...cookie})=>domain.startsWith('.')?{...cookie,domain}:
        {...cookie,url:(cookie.sourceScheme==='NonSecure'?'http':'https')+'://'+domain+'/'});
  } catch { /* An exited or unreachable browser can fall back to its last fill report. */ }
  finally {await browser?.close().catch(()=>{});}
  await requestChromeClose(socketUrl);
  let running=await waitForExit([chrome,keeper],10000);
  if(running.length) console.error('The session Chrome or its keep-open helper did not exit after Browser.close. Stopping the remaining session processes.');
  for(const signal of ['SIGTERM','SIGKILL']) {
    if(!running.length) return session;
    for(const identity of running) {
      if(!stillRunning(identity)) continue;
      try {process.kill(identity.pid,signal);}
      catch(error) {if(error.code!=='ESRCH') throw error;}
    }
    running=await waitForExit(running,3000);
  }
  if(running.length) throw new Error('The session Chrome or keep-open helper did not exit.');
  return session;
}

async function reopen(dir) {
  const {socketUrl}=await readSession(dir);
  const profile=await stat(join(dir,'profile')).catch(missing);
  if(!profile?.isDirectory()) throw new Error('The session profile is missing.');
  const session=await stopSession(dir,socketUrl);
  await startKeeper(dir,true,session);
}

async function inspectedTab(dashboard,page,address) {
  const tabs=await dashboard.evaluate(url=>chrome.tabs.query({}).then(tabs=>tabs.filter(tab=>tab.url===url)),address);
  if(tabs.length===1&&page.url()===address) return tabs[0];
  if(tabs.length>1&&page.url()===address) {
    const token=randomUUID();
    const marker='data-meshjob-session-'+token;
    await page.evaluate(name=>document.documentElement.setAttribute(name,''),marker);
    try {
      const ids=await dashboard.evaluate(async ({ids,marker})=>(await Promise.all(ids.map(async tabId=>{
        const [result]=await chrome.scripting.executeScript({target:{tabId},args:[marker],
          func:name=>document.documentElement.hasAttribute(name)}).catch(()=>[]);
        return result?.result?tabId:null;
      }))).filter(Boolean),{ids:tabs.map(tab=>tab.id),marker});
      if(ids.length===1&&page.url()===address) return tabs.find(tab=>tab.id===ids[0]);
    } finally {
      await page.evaluate(name=>document.documentElement.removeAttribute(name),marker).catch(()=>{});
    }
  }
  throw new Error('Could not identify the inspected tab at its current URL.');
}

async function settledForm(dashboard,page,tabId,address) {
  const deadline=Date.now()+15000;
  let signature, since;
  do {
    if(page.url()!==address) throw new Error('The Workday apply URL changed after reload.');
    const scanned=await inspect(dashboard,page,tabId);
    const {view,frame}=scanned;
    if(view.login||view.registration||view.challenge||view.receipt) return scanned;
    if(view.step&&view.fields.length&&frame&&await hasWorkdayForm(frame)) {
      const current=JSON.stringify([view.revision,view.job.title,view.job.company,view.fields.map(row=>[row.filled,row.options])]);
      if(current!==signature) {signature=current;since=Date.now();}
      if(Date.now()-since>=750) return scanned;
    } else signature=undefined;
    await delay(250);
  } while(Date.now()<deadline);
  throw new Error('The Workday application form did not settle after reload.');
}

async function measure(browser,dashboard,extension,page,address,index,dir,stepScan,signal,blockedRequests=[]) {
  const url=new URL(address);
  const company=[...boards].find(([,board])=>new URL(board).hostname===url.hostname)?.[0]??url.hostname;
  const result={tab:index,company,url:url.origin+url.pathname,fields:[],blockedRequests:[],allowedRequests:[]};
  let cdp,panel,scanned,capture=false,watching=false,clickStarted=false,active=false;
  const guardedFrames=[];
  const barrier=async route=>{
    const request=route.request();
    const method=request.method(), target=request.url(), headers=request.headers();
    const body=method==='GET'?null:request.postData();
    const blocked=blockWorkdayRequest({method,url:target,body,active,navigation:request.isNavigationRequest(),headers});
    if(blocked||method!=='GET') {
      const requests=blocked?result.blockedRequests:result.allowedRequests;
      requests.push({method,endpoint:new URL(target).pathname,bodyHint:workdayBodyHint(body,headers['content-type']),
        at:Date.now(),phase:active?'fill':'reload'});
    }
    if(blocked) await route.abort();
    else await route.continue();
  };
  try {
    const tab=stepScan?{id:stepScan.tabId}:await inspectedTab(dashboard,page,address);
    result.tabId=tab.id;
    if(!stepScan) {
      await page.route('**/*',barrier);
      cdp=await page.context().newCDPSession(page);
      await cdp.send('Network.setBypassServiceWorker',{bypass:true});
      await emulateActivePage(cdp);
      // A fresh GET also recovers tabs left on Workday's error screen by a prior run.
      await page.goto(address,{waitUntil:'domcontentloaded',timeout:30000});
    }
    scanned=stepScan??await settledForm(dashboard,page,tab.id,address);
    const {view,frame}=scanned;
    result.step=view.step;
    result.jobTitle=view.job.title;
    result.company=view.job.company||company;
    if(view.challenge||view.login||view.registration||view.receipt||!frame||
      (!stepScan&&!await hasWorkdayForm(frame))||
      await frame.locator('input[type=password]:visible,input[autocomplete=one-time-code]:visible').count()) {
      result.status='skipped: signed-in application form unavailable';
      return result;
    }

    capture=!stepScan;
    panel=await backgroundPage(browser);
    await panel.goto(extension+'/panel.html#autofill-tab-'+tab.id);
    if(await panel.locator('#app').getAttribute('data-autofill-tab')!==String(tab.id)) {
      throw new Error('Run update --dir <D> to load the background-capable test extension.');
    }
    const button=panel.getByRole('button',{name:/^(Autofill|Fill this page)$/}).and(panel.locator('button:enabled'));
    await button.waitFor({timeout:15000});
    const job=stepScan?{...view.job,provider:stepScan.provider}:view.job;
    const rows=view.fields.map(row=>({...expectedRow(row,job,false,view.fields),untouched:row.filled&&!row.meshJobOwned}));

    active=true;
    for(const target of stepScan?[]:new Set([page.mainFrame(),frame])) {
      await target.evaluate(guardWorkdayForm,workdayNavigation.source);
      guardedFrames.push(target);
    }
    const current=await inspect(dashboard,page,tab.id);
    if(current.frame!==frame||page.url()!==address||current.view.page!==view.page||
      current.view.step!==view.step||current.view.revision!==view.revision||
      current.view.login||current.view.registration||current.view.challenge||current.view.receipt) {
      throw new Error('The application step changed before Autofill.');
    }
    const workday=!stepScan||stepScan.provider==='workday';
    await frame.evaluate(clientRead,{rows,watch:true,workday,validate:stepScan?.validate});
    watching=true;
    await panel.locator('#toast').evaluate(node=>{node.hidden=true;},undefined,{timeout:300}).catch(()=>{});
    signal?.throwIfAborted();
    clickStarted=true;
    await button.evaluate(async (node,{id,address})=>{
      const tab=await chrome.tabs.get(id);
      if(tab.url!==address||document.querySelector('#app')?.dataset.autofillTab!==String(id)||!node.isConnected||node.disabled) {
        throw new Error('The side panel is no longer ready for this tab.');
      }
      node.click();
    },{id:tab.id,address});
    const toast=panel.locator('#toast:visible');
    try {
      if(signal) {
        signal.throwIfAborted();
        let abort;
        try {
          result.fillFeedback=await Promise.race([
            toast.innerText({timeout:90000}),
            new Promise((_,reject)=>{
              abort=()=>reject(signal.reason);
              signal.addEventListener('abort',abort,{once:true});
            })
          ]);
        } finally {signal.removeEventListener('abort',abort);}
      } else result.fillFeedback=await toast.innerText({timeout:90000});
    } catch(error) {
      if(!stepScan) throw error;
      // The form may already contain several successful writes when the panel times out.
      result.error=errorText(error);
    }
    if(/^Add the company and job title\b/i.test(result.fillFeedback)) result.error=result.fillFeedback;
    // Let Workday apply responses queued by the last field before measuring the rendered values.
    if(stepScan) await settleReadback(dashboard,page,scanned,rows,workday,signal).catch(error=>{
      result.readbackWarning=errorText(error);
    });
    else await delay(750);
    const snapshot=await frame.evaluate(()=>globalThis.meshJobAutofillReadback?.()).catch(()=>null);
    watching=false;
    const {values=[],baseline=[],controls=[],validation=[],...readback}=snapshot??{source:'unavailable'};
    result.readback=readback;
    if(readback.source==='mounted') await readAddedFields(dashboard,page,scanned,rows,values,job);
    const blockedUpload=readback.filesSelected?.length>0&&[...result.blockedRequests,...blockedRequests]
      .some(request=>request.phase==='fill'&&request.method==='POST'&&/upload|resume|attachment|file/i.test(request.endpoint));
    result.fields=reportFields(rows,values,{baseline,blockedUpload,controls,lostForm:readback.source==='before form loss'});
    if(stepScan&&readback.source==='before form loss') for(const row of result.fields) {
      if(row.state==='filled') Object.assign(row,{filled:false,state:'unmeasured'});
    }
    const diagnostics=await panel.locator('#app').getAttribute('data-autofill-results',{timeout:1000}).catch(()=>null);
    const fillDiagnostics=diagnostics?JSON.parse(diagnostics):null;
    addFillDiagnostics(result.fields,rows,fillDiagnostics);
    if(stepScan?.validate) result.checks=fillDiagnostics?.checks??result.fields.map((row,index)=>({
      label:row.label,value:row.value,...validation[index]
    }));
    for(const [i,control] of controls.entries()) if(control&&result.fields[i]) result.fields[i].control=control;
    result.status=result.error?'error':readback.source==='mounted'?'measured':readback.source;
    return result;
  } catch(error) {
    result.status=signal?.aborted?errorText(signal.reason):'error';
    if(!signal?.aborted) result.error=errorText(error);
    return result;
  } finally {
    // Closing the owned panel ends its automatic follow-up scans before the guards come down.
    await panel?.close().catch(()=>{});
    if(clickStarted) await rpc(dashboard,'form:stop',{tabId:scanned.tabId,documentId:scanned.view.formDocumentId}).catch(()=>{});
    if(capture) {
      const screenshot='workday-tab-'+index+'.png';
      try {
        await page.screenshot({path:join(dir,screenshot),fullPage:true,timeout:8000});
        result.screenshot=screenshot;
      } catch(error) {result.screenshotError=errorText(error);}
    }
    if(watching) await scanned.frame.evaluate(()=>globalThis.meshJobAutofillReadback?.()).catch(()=>{});
    for(const frame of guardedFrames) await frame.evaluate(()=>globalThis.meshJobRemoveWorkdayGuard?.()).catch(()=>{});
    await cdp?.send('Emulation.setFocusEmulationEnabled',{enabled:false}).catch(()=>{});
    await cdp?.send('Network.setBypassServiceWorker',{bypass:false}).catch(()=>{});
    await cdp?.detach().catch(()=>{});
    if(!stepScan) await page.unroute('**/*',barrier).catch(()=>{});
  }
}

async function validate(dir) {
  const {socketUrl,extensionId}=await readSession(dir);
  const scheduler=flowScheduler({state:await readFlowState(dir),resume:true});
  const budget=workdayFlowBudget(undefined,{
    stopOnForbidden:true,cooling:host=>scheduler.cooling(host),onRateLimit:host=>scheduler.rateLimit(host)
  });
  const browser=await connect(socketUrl);
  let dashboard;
  try {
    const tabs=browser.contexts()[0].pages().filter(page=>isWorkdayApplication(page.url(),true));
    dashboard=await backgroundPage(browser);
    await openDashboard(dashboard,extensionId);
    await prepareDashboard(dashboard,{checkContact:true});
    for(const [index,page] of tabs.entries()) {
      const address=page.url(), {hostname}=new URL(address);
      console.log('\n'+hostname+' ('+(index+1)+')');
      if(!await budget.pace(hostname)) {
        console.log(budget.stopReason(hostname));
        continue;
      }
      const cdp=await page.context().newCDPSession(page);
      const frames=page.frames();
      const intercept=workdayFlowInterceptor(cdp,{tab:index+1,application:address,phase:()=>'validate',budget,record:()=>{}});
      try {
        await cdp.send('Network.setBypassServiceWorker',{bypass:true});
        cdp.on('Fetch.requestPaused',intercept);
        await cdp.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
        await emulateActivePage(cdp);
        for(const frame of frames) await frame.evaluate(guardWorkdayForm,workdayNavigation.source);
        budget.hostSignal(hostname).throwIfAborted();
        const {id}=await inspectedTab(dashboard,page,address);
        const scanned=await settledForm(dashboard,page,id,address);
        const result=await measure(browser,dashboard,'chrome-extension://'+extensionId,page,address,index+1,dir,
          {...scanned,tabId:id,provider:'workday',validate:true},budget.hostSignal(hostname));
        console.log([result.step,result.error??result.status].filter(Boolean).join(' · '));
        if(result.error) process.exitCode=1;
        console.table((result.checks??[]).map(({label,ourValue,value,errorText,ariaInvalid})=>({
          Field:label,'MeshJob value':ourValue??'', 'DOM value':value??'', 'Workday error':errorText??'','aria-invalid':ariaInvalid??''
        })));
      } catch(error) {
        console.error(errorText(error));
        process.exitCode=1;
      } finally {
        for(const frame of frames) await frame.evaluate(()=>globalThis.meshJobRemoveWorkdayGuard?.()).catch(()=>{});
        await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:false}).catch(()=>{});
        await cdp.send('Fetch.disable').catch(()=>{});
        await cdp.send('Network.setBypassServiceWorker',{bypass:false}).catch(()=>{});
        await cdp.detach().catch(()=>{});
      }
    }
    if(!tabs.length) console.log('No Workday application URLs were open.');
  } finally {
    await dashboard?.close().catch(()=>{});
    await browser.close();
    if(budget.rateLimits.length) await saveFlowState(dir,scheduler);
  }
}

async function fill(dir,output) {
  const {socketUrl,extensionId}=await readSession(dir);
  const browser=await connect(socketUrl);
  const runId=randomUUID();
  let dashboard;
  const results=[];
  try {
    const context=browser.contexts()[0], extension='chrome-extension://'+extensionId;
    const tabs=context.pages();
    dashboard=await backgroundPage(browser);
    await openDashboard(dashboard,extensionId);
    await prepareDashboard(dashboard);
    for(const [index,page] of tabs.entries()) {
      const address=page.url();
      if(!isWorkdayApplication(address,true)) continue;
      const result=await measure(browser,dashboard,extension,page,address,index+1,dir);
      Object.assign(result,summarizeFields(result.fields),{runId});
      await writeFile(join(dir,'workday-tab-'+result.tab+'.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
      results.push(result);
    }
  } finally {
    await dashboard?.close().catch(()=>{});
    await browser.close();
  }
  const cell=value=>String(value??'').replaceAll('|','\\|').replace(/[\r\n]/g,' ');
  const lines=['# Workday signed-in autofill','',
    '| Tab / company | Step | With profile | Filled | Preserved | Missed | Wrong | Unmeasured | Top misses | Status |',
    '|---|---|---:|---:|---:|---:|---:|---:|---|---|',
    ...results.map(row=>'| '+[row.tab+' / '+row.company,row.step,row.withProfile,row.filled,row.preserved,row.missed,row.wrong,
      row.unmeasured,row.topMisses.join(', '),row.error??row.status].map(cell).join(' | ')+' |')];
  if(!results.length) lines.push('','No Workday application URLs were open.');
  const markdown=lines.join('\n')+'\n';
  const summary=join(dir,'summary.md');
  await writeFile(summary,markdown,{mode:0o600});
  if(output&&output!==summary) await writeFile(output,markdown,{mode:0o600});
  console.log(output??summary);
  if(results.some(row=>row.status==='error'||row.status==='unavailable'||row.screenshotError)) process.exitCode=1;
}

async function settleReadback(dashboard,page,scanned,rows,workday,signal) {
  const deadline=Date.now()+12000;
  let signature,since;
  do {
    signal?.throwIfAborted();
    const {view,frame,state}=await flowView(dashboard,page,scanned.tabId,scanned.provider);
    if(state.failure||state.wall||state.review||!view||frame!==scanned.frame||view.page!==scanned.view.page||view.step!==scanned.view.step) return;
    const current=JSON.stringify([view.revision,view.fields,state.next,state.nextPending,await frame.evaluate(clientRead,{rows,workday})]);
    if(current!==signature) {signature=current;since=Date.now();}
    if(Date.now()-since>=1500) return;
    await delay(300);
  } while(Date.now()<deadline);
  throw new Error('The form was still changing after Autofill.');
}

async function add(dir,addresses) {
  const urls=[...new Set(addresses.split(',').map(url=>url.trim()))];
  if(!urls.length||urls.some(url=>!flowProvider(url)||blockFlowRequest({
    method:'GET',url,phase:'advance',navigation:true
  }))) throw new Error('Provide comma-separated HTTPS application or posting URLs for supported ATSs.');
  const {socketUrl}=await readSession(dir);
  const browser=await connect(socketUrl);
  try {
    const cdp=await browser.newBrowserCDPSession();
    try {
      for(const url of urls) await cdp.send('Target.createTarget',{url,background:true});
    } finally {await cdp.detach();}
    console.log('Added '+urls.length+' background tab(s).');
  } finally {await browser.close();}
}

async function flowView(dashboard,page,tabId,provider) {
  const top=await page.mainFrame().evaluate(flowPage,{provider,...flowGuard});
  if(top.wall||top.review||top.failure||top.rateLimited) return {state:top,frame:page.mainFrame()};
  const scanned=await inspect(dashboard,page,tabId).catch(()=>null);
  const frame=scanned?.frame??page.mainFrame();
  const state=frame===page.mainFrame()?top:await frame.evaluate(flowPage,{provider,...flowGuard});
  if(scanned?.view.accessRestricted) state.failure='Access is temporarily restricted';
  else if(scanned?.view.login||scanned?.view.registration||scanned?.view.challenge||scanned?.view.receipt) {
    state.wall='Sign-in, verification, challenge or completed application';
  }
  return {...scanned,frame,state,provider,tabId};
}

async function afterFillView(dashboard,page,tabId,provider,previous) {
  const deadline=Date.now()+4000;
  let scanned=await flowView(dashboard,page,tabId,provider);
  while(scanned.state.nextPending&&scanned.state.stepKey===previous&&
    !scanned.state.wall&&!scanned.state.failure&&!scanned.state.review&&Date.now()<deadline) {
    await delay(250);
    scanned=await flowView(dashboard,page,tabId,provider);
  }
  return scanned;
}
async function waitForStep(dashboard,page,tabId,provider,previous,stopped=()=>false) {
  // Save and Continue on My Experience writes every row before Workday moves on; that can take 20-30 s.
  const deadline=Date.now()+(previous?45000:15000);
  let scanned,signature,since;
  do {
    scanned=await flowView(dashboard,page,tabId,provider).catch(()=>null);
    if(scanned) {
      const {state,view}=scanned;
      if(state.wall||state.review||state.failure||state.rateLimited) return scanned;
      const hasForm=scanned.frame&&view?.fields.length&&(provider!=='workday'||await hasWorkdayForm(scanned.frame));
      if((hasForm||state.errors.length)&&(state.step||provider==='smartrecruiters')&&
        (previous===undefined||state.stepKey!==previous||state.errors.length)) {
        const current=JSON.stringify([state.stepKey,state.errors,view?.revision,view?.fields]);
        if(current!==signature) {signature=current;since=Date.now();}
        if(Date.now()-since>=750) return {...scanned,ready:Boolean(hasForm)};
      } else signature=undefined;
    }
    await delay(300);
  } while(Date.now()<deadline&&!stopped());
  return scanned;
}

async function flowTab(browser,dashboard,extension,page,tab,provider,dir,snapshots,budget,scheduler,signal) {
  const address=page.url(), {hostname}=new URL(address);
  const workday=provider==='workday', results=[], requests=[];
  const hostSignal=budget.hostSignal(hostname);
  const stopReason=()=>workday?budget.stopReason(hostname):
    signal?.aborted?'Interrupted':scheduler.cooling(hostname)?'Host cooling down after rate limit':null;
  const stopped=()=>Boolean(stopReason());
  let lastStep;
  const rateLimit=frameState=>{
    if(frameState?.rateLimited) budget.observe({tab,host:hostname,status:429,endpoint:'rate-limit page'});
  };
  const snapshot=async (frame,step,fields=[])=>{
    const safe=value=>String(value).toLowerCase().replace(/[^a-z0-9.-]+/g,'-').replace(/^-|-$/g,'');
    const file=provider+'-'+safe(hostname)+'-'+safe(step)+'.html';
    const main=page.mainFrame();
    // Keep all same-origin documents inline. An inspected cross-origin form needs its own root.
    const source=frame&&URL.parse(frame.url())?.origin!==URL.parse(main.url())?.origin?frame:main;
    const owned=fields.filter(row=>row.meshJobOwned).map(({domId,name})=>({domId,name}));
    const html=await source.evaluate(serializeFormSnapshot,{ats:provider,owned,formUrl:frame?.url()});
    await publishFlowFile(snapshots,file,html);
    return file;
  };
  let origin=new URL(address).origin, opening;
  let cdp,guardScript,intercept,phase='fill',blockedRequests=[],allowedRequests=[];
  const guardInit='('+guardWorkdayForm.toString()+')('+JSON.stringify(flowGuard)+')';
  const barrier=async route=>{
    const request=route.request();
    const {method,url,headers,body,navigation}={method:request.method(),url:request.url(),headers:request.headers(),
      body:request.postData(),navigation:request.isNavigationRequest()};
    const query=provider==='ashby'&&readOnlyGraphql(request,origin,origin);
    const block=stopped()||isWorkdayHost(new URL(url).hostname)||!query&&
      (blockFlowRequest({provider,origin,application:address,phase,method,url,body,navigation,headers})||
        navigation&&(phase==='open'?url!==opening:new URL(url).origin!==origin));
    const evidence={method,endpoint:new URL(url).pathname,bodyHint:workdayBodyHint(body,headers['content-type']),phase,at:Date.now()};
    if(block||method!=='GET') (block?blockedRequests:allowedRequests).push(evidence);
    if(block) return route.abort();
    if(!navigation&&['GET','HEAD','OPTIONS'].includes(method)&&!['fetch','xhr'].includes(request.resourceType())) return route.continue();
    // Inspect redirects before Chrome can replay a write or visit a final action URL.
    try {
      const response=await route.fetch({maxRedirects:0,maxRetries:0,timeout:20000});
      evidence.status=response.status();
      if(evidence.status===429&&new URL(url).origin===origin) budget.observe({tab,host:hostname,status:429,endpoint:evidence.endpoint,method});
      if(method==='GET'&&evidence.status>=300&&evidence.status!==304) allowedRequests.push(evidence);
      // Redirected requests bypass Playwright routing and can replay a write at an unchecked URL.
      if(response.status()>=300&&response.status()<400&&response.status()!==304) return route.abort();
      return route.fulfill({response});
    } catch {
      evidence.transportFailure=true;
      if(method==='GET'&&!evidence.status) allowedRequests.push(evidence);
      return route.abort();
    }
  };
  const report=async (result,capture=true)=>{
    const name='tab-'+tab+'-step-'+(results.length+1);
    const row={tab,provider,company:hostname,url:page.url().split(/[?#]/)[0],fields:[],...result,blockedRequests,allowedRequests};
    if(capture&&!row.snapshot&&!row.snapshotError&&!row.error&&!/^something went wrong[.!]?$/i.test(row.status??'')) {
      try {row.snapshot=await snapshot(null,row.step??'unknown');}
      catch(error) {row.snapshotError=errorText(error);}
    }
    if(capture) try {
      await page.screenshot({path:join(dir,name+'.png'),fullPage:true,timeout:8000});
      row.screenshot=name+'.png';
    } catch(error) {row.screenshotError=errorText(error);}
    Object.assign(row,summarizeFields(row.fields));
    await writeFile(join(dir,name+'.json'),JSON.stringify(row,null,2)+'\n',{mode:0o600});
    results.push(row);
    blockedRequests=[];allowedRequests=[];
  };
  if(stopReason()) {
    await report({status:stopReason()},false);
    return results;
  }
  try {
    cdp=await page.context().newCDPSession(page);
    ({identifier:guardScript}=await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:guardInit}));
    await cdp.send('Network.setBypassServiceWorker',{bypass:true});
    if(workday) {
      intercept=workdayFlowInterceptor(cdp,{tab,application:address,phase:()=>phase,budget,record:evidence=>{
        requests.push(evidence);
        (evidence.blockedReason?blockedRequests:allowedRequests).push(evidence);
      }});
      cdp.on('Fetch.requestPaused',intercept);
      await cdp.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
    } else await page.route('**/*',barrier);
    await emulateActivePage(cdp);
    for(const frame of page.frames()) await guardFrame(frame);
    if(!workday&&(!singlePageFlow.has(provider)||provider==='smartrecruiters')&&!/\/(?:apply|login|oneclick-ui)(?:\/|$)/i.test(new URL(address).pathname)) {
      const links=page.locator(provider==='smartrecruiters'?'a[href*="/oneclick-ui/"]':
        'a[href*="/apply"],a[href*="/login"],a[href*="mode=apply"]');
      await links.first().waitFor({state:'attached',timeout:3000}).catch(()=>{});
      opening=applicationDestination(address,await links.evaluateAll(nodes=>nodes.map(node=>node.href)),provider);
      if(opening) {
        phase='open';
        try {await page.goto(opening,{waitUntil:'domcontentloaded',timeout:22000});}
        finally {phase='fill';}
        origin=new URL(page.url()).origin;
      }
    }
    if(workday) {
      const initial=await page.mainFrame().evaluate(flowPage,{provider,...flowGuard});
      // A blank app (its scripts failed to load) is retried with the same single reload.
      const blank=!initial.failure&&!initial.rateLimited&&await page.evaluate(()=>!document.body?.innerText.trim()).catch(()=>false);
      if(initial.rateLimited&&!scheduler.recovering(hostname)) rateLimit(initial);
      else if((/^something went wrong[.!]?$/i.test(initial.failure??'')||initial.rateLimited||blank)&&isWorkdayApplication(address,true)) {
        lastStep=initial.step;
        phase='reload';
        try {await page.reload({waitUntil:'domcontentloaded',timeout:22000});}
        finally {phase='fill';}
      }
    }
    const target=await inspectedTab(dashboard,page,page.url());
    // The extension scans only the active tab of a window; give a background tab its own unfocused window.
    if(!target.active) await dashboard.evaluate(tabId=>chrome.windows.create({tabId,focused:false}),target.id);
    let scanned=await waitForStep(dashboard,page,target.id,provider,undefined,stopped);
    const visited=new Set();
    for(let attempt=0;attempt<20;attempt++) {
      const {state,view,frame}=scanned??{};
      const step=state?.review?'Review':state?.step??lastStep??(provider==='smartrecruiters'?'Application':undefined);
      lastStep=step;
      rateLimit(state);
      if(stopReason()||state?.review||state?.wall||state?.failure||!scanned?.ready||!view?.fields.length||!step||visited.has(state.stepKey)) {
        if(state?.review) phase='review';
        await report({step,reviewText:state?.reviewText,validation:state?.errors??[],
          status:state?.review?'Review reached':stopReason()??state?.failure??(state?.review?'Review reached':state?.wall?'Manual sign-in or verification required: '+state.wall:
            visited.has(state?.stepKey)?'Step repeated':'Open the application form in this tab')});
        break;
      }
      visited.add(state.stepKey);
      await guardFrame(frame);
      const normalized=await resetFixtureInputs(scanned);
      if(normalized) scanned=await flowView(dashboard,page,target.id,provider);
      if(scanned.state.stepKey!==state.stepKey||!scanned.view||scanned.frame!==frame) {
        throw new Error('The application step changed during fixture normalization.');
      }
      const evidence={};
      try {evidence.snapshot=await snapshot(frame,step,scanned.view.fields);}
      catch(error) {evidence.snapshotError=errorText(error);}
      if(workday&&!await budget.pace(hostname)) {
        await report({...evidence,step,status:stopReason()??'Autofill pacing interrupted'});
        break;
      }
      const result=await measure(browser,dashboard,extension,page,page.url(),tab,dir,scanned,hostSignal,blockedRequests);
      if(workday&&evidence.snapshot) {
        try {
          const choices=snapshotChoices(result.fields);
          if(choices.length) {
            const html=await readFile(join(snapshots,evidence.snapshot),'utf8');
            await publishFlowFile(snapshots,evidence.snapshot,appendSnapshotChoices(html,choices));
          }
        } catch(error) {evidence.snapshotError=errorText(error);}
      }
      const after=await afterFillView(dashboard,page,target.id,provider,state.stepKey);
      const needsUserAnswer=[...new Set(result.fields.filter(row=>!row.disabled&&row.value===''&&!row.expected&&
        (row.state==='needs user'||row.required||workday&&/^application questions\b/i.test(step)&&row.type==='textarea'&&/^why\b/i.test(row.label))).map(row=>row.label))];
      const coverage=await auditForm(page,{scanned:after,rows:after.view?.fields});
      rateLimit(after.state);
      const unknown=[...new Set(coverage.flatMap(record=>record.unscanned??[]).map(control=>control.label||control.name||control.type))];
      const before={...result,...evidence,step,coverage,unknown,initialValidation:state.errors,validation:after.state.errors,needsUserAnswer};
      if(stopReason()||result.error||after.state.failure||after.state.stepKey!==state.stepKey||after.state.review||after.state.wall||
        singlePageFlow.has(provider)||after.state.single||!after.state.next||attempt===19) {
        if(after.state.review) phase='review';
        await report({...before,status:stopReason()??after.state.failure??(result.status!=='measured'?result.status:
          singlePageFlow.has(provider)||after.state.single?'Single-page form measured':after.state.review?'Review reached':
            after.state.wall?'Manual sign-in or verification required':attempt===19?'Step limit reached':'No safe intermediate control'),
          reviewText:after.state.reviewText});
        break;
      }
      // Save evidence before the draft action. Update the JSON with any validation from that action.
      await report(before);
      const row=results.at(-1);
      let clicked=false;
      if(await budget.pace(hostname)&&!stopReason()) {
        phase='advance';
        try {
          clicked=await after.frame.evaluate(flowPage,{provider,...flowGuard,advance:true,previous:state.stepKey});
          if(clicked) scanned=await waitForStep(dashboard,page,target.id,provider,state.stepKey,stopped);
        } finally {phase=scanned?.state.review?'review':'fill';}
      }
      if(!clicked&&!stopReason()) {
        const stopped=await flowView(dashboard,page,target.id,provider).catch(()=>null);
        rateLimit(stopped?.state);
        if(stopped?.state.failure) Object.assign(row,{status:stopped.state.failure,
          validation:[...new Set([...row.validation,...stopped.state.errors])]});
      }
      rateLimit(scanned?.state);
      const stayed=!scanned||scanned.state.stepKey===state.stepKey&&!scanned.state.review&&!scanned.state.wall;
      Object.assign(row,{advance:!clicked?(stopReason()?undefined:'Control changed before click'):stayed?'Stayed on step':'Advanced',
        validation:clicked&&stayed&&scanned?scanned.state.errors:row.validation,
        blockedRequests:[...row.blockedRequests,...blockedRequests],allowedRequests:[...row.allowedRequests,...allowedRequests]});
      blockedRequests=[];allowedRequests=[];
      if(clicked&&stayed) {
        const firstFailure=row.allowedRequests.find(request=>request.phase==='advance'&&
          (request.status>=400||request.transportFailure));
        if(firstFailure) row.firstAdvanceFailure=firstFailure;
        row.status=scanned?.state.failure??(row.validation.length?'Validation blocked advance':'Step did not advance');
        const name='tab-'+tab+'-step-'+results.length+'-validation.png';
        try {
          await page.screenshot({path:join(dir,name),fullPage:true,timeout:8000});
          row.validationScreenshot=name;
        } catch(error) {row.screenshotError=errorText(error);}
      }
      row.status=stopReason()??row.status;
      await writeFile(join(dir,'tab-'+tab+'-step-'+results.length+'.json'),JSON.stringify(row,null,2)+'\n',{mode:0o600});
      if(!clicked||stayed||stopReason()) break;
    }
  } catch(error) {
    await report({step:lastStep,status:stopReason()??'error',error:errorText(error)});
  } finally {
    phase='review';
    if(intercept) {
      await cdp.send('Fetch.disable').catch(()=>{});
      cdp.off('Fetch.requestPaused',intercept);
    }
    if(guardScript) await cdp.send('Page.removeScriptToEvaluateOnNewDocument',{identifier:guardScript}).catch(()=>{});
    for(const frame of page.frames()) await frame.evaluate(()=>globalThis.meshJobRemoveWorkdayGuard?.()).catch(()=>{});
    await cdp?.send('Emulation.setFocusEmulationEnabled',{enabled:false}).catch(()=>{});
    await cdp?.send('Network.setBypassServiceWorker',{bypass:false}).catch(()=>{});
    await cdp?.detach().catch(()=>{});
    if(!workday) await page.unroute('**/*',barrier).catch(()=>{});
    if(intercept) await writeFile(join(dir,'tab-'+tab+'-requests.json'),JSON.stringify(requests,null,2)+'\n',{mode:0o600}).catch(error=>{
      const row=results.at(-1);
      if(row) row.requestEvidenceError=errorText(error);
    });
  }
  return results;
}

const cell=value=>String(value??'').replaceAll('|','\\|').replace(/[\r\n]/g,' ');
const flowComplete=row=>['Review reached','Single-page form measured'].includes(row.status);
async function flowRound(dir,output,run,round,scheduler,signal) {
  const {socketUrl,extensionId}=await readSession(dir);
  const snapshots=join(dir,'snapshots');
  await mkdir(snapshots,{recursive:true,mode:0o700});
  let browser,dashboard,results=[],roundError,workdayStarted=false;
  const history=[], hosts=new Map(), requests=new Map();
  const budget=workdayFlowBudget(undefined,{
    cooling:host=>scheduler.cooling(host),onRateLimit:host=>scheduler.rateLimit(host),signal
  });
  try {
    browser=await connect(socketUrl);
    const tabs=browser.contexts()[0].pages().map((page,index)=>{
      const url=URL.parse(page.url());
      return {page,tab:index+1,host:url?.hostname,provider:flowProvider(page.url()),key:url&&flowTabKey(url)};
    });
    dashboard=await backgroundPage(browser);
    await openDashboard(dashboard,extensionId);
    await prepareDashboard(dashboard,{checkContact:true});
    results=await runFlowTabs(scheduler.orderTabs(tabs),{
      signal,
      async run({page,tab,host,provider}) {
        if(!provider) return [{tab,company:host,status:'Unsupported tab'}];
        if(!workdayStarted&&provider==='workday'&&!scheduler.cooling(host)) {
          scheduler.startWorkday();
          workdayStarted=true;
          await saveFlowState(dir,scheduler);
        }
        return flowTab(browser,dashboard,'chrome-extension://'+extensionId,page,tab,provider,run,snapshots,budget,scheduler,signal);
      },
      async failed({tab,host,provider},error) {
        const row={tab,company:host,provider,status:'error',error:errorText(error)};
        await writeFile(join(run,'tab-'+tab+'-error.json'),JSON.stringify(row,null,2)+'\n',{mode:0o600}).catch(cause=>{
          row.error+=' | Evidence write failed: '+errorText(cause);
        });
        return [row];
      },
      finish({tab,host,provider,key},rows) {
        const last=rows.at(-1);
        if(provider==='workday') requests.set(key,{count:budget.requestsFor(tab),starved:last.status===workdayRunExhausted});
        if(provider) hosts.set(host,(hosts.get(host)??true)&&flowComplete(last));
        const step=rows.findLast(row=>row.step)?.step??'—';
        const counts=['filled','missed','wrong'].map(key=>rows.reduce((sum,row)=>sum+(row[key]??0),0));
        const line=[tab,last.company??host??'—',step,counts.join('/'),last.status].map(cell);
        history.push('| '+[round,...line].join(' | ')+' |');
        console.log('Round '+round+' · Tab '+tab+' '+line[1]+' · '+line[2]+' · '+line[3]+' filled/missed/wrong · '+line[4]);
      }
    });
    if(!signal?.aborted) {
      scheduler.finishRound(requests);
      for(const [host,complete] of hosts) if(complete) scheduler.complete(host);
      for(const {host} of budget.rateLimits) if(!hosts.has(host)) scheduler.complete(host);
    }
  } catch(error) {
    roundError=errorText(error);
    console.error('Round '+round+' · '+roundError);
  } finally {
    await dashboard?.close().catch(()=>{});
    await browser?.close().catch(()=>{});
  }
  const lines=['# ATS application flow','','Round '+round,'Evidence: '+run,
    'Workday requests admitted: '+budget.total,
    ...budget.rateLimits.map(row=>row.host+' cooling until '+new Date(row.until).toISOString()+' ('+row.endpoint+')'),
    ...(roundError?[roundError]:[]),'',
    '| Tab / company | ATS | Step | Filled | Preserved | Missed | Wrong | Unmeasured | Status | Problems |',
    '|---|---|---|---:|---:|---:|---:|---:|---|---|',
    ...results.map(row=>'| '+[row.tab+' / '+(row.company??'—'),row.provider,row.step,row.filled,row.preserved,row.missed,row.wrong,row.unmeasured,
      [row.status,row.advance,row.error].filter(Boolean).join(' · '),[
        ...row.validation??[],...row.needsUserAnswer?.map(label=>'Needs answer: '+label)??[],
        ...row.unknown?.map(label=>'Unscanned: '+label)??[],...row.fields?.filter(field=>['missed','wrong','unmeasured'].includes(field.state))
          .map(field=>field.state+' '+field.label+(field.meshJob?.reason?' ('+field.meshJob.reason+')':''))??[],
        ...[row.screenshotError,row.snapshotError,row.readbackWarning,row.requestEvidenceError,row.firstAdvanceFailure&&[
          row.firstAdvanceFailure.method,row.firstAdvanceFailure.endpoint.split('/').at(-1),
          row.firstAdvanceFailure.status?'HTTP '+row.firstAdvanceFailure.status:'transport failure',
          row.firstAdvanceFailure.responseError?.kind
        ].filter(Boolean).join(' ')].filter(Boolean)
      ].join(' · ')].map(cell).join(' | ')+' |')];
  if(!results.length&&!roundError) lines.push('','No application tabs were measured.');
  const markdown=lines.join('\n')+'\n';
  await writeFile(join(run,'summary.md'),markdown,{mode:0o600});
  const latest=join(dir,'flow-summary.md');
  await publishFlowFile(dir,'flow-summary.md',markdown);
  if(output&&output!==latest&&output!==join(run,'summary.md')) await writeFile(output,markdown,{mode:0o600});
  const historyPath=join(dir,'flow-history.md');
  const exists=await stat(historyPath).catch(missing);
  const header='| Round | Tab | Company | Furthest step reached | Filled/missed/wrong | Status |\n|---:|---:|---|---|---|---|\n';
  if(history.length) await appendFile(historyPath,(exists?'':header)+history.join('\n')+'\n',{mode:0o600});
  return Boolean(roundError||results.some(row=>row.status==='error'||row.screenshotError||row.snapshotError));
}

async function flow(dir,output,loop) {
  const stop=new AbortController();
  const interrupt=()=>stop.abort(new Error('Interrupted'));
  process.on('SIGINT',interrupt);
  if(loop) process.on('disconnect',interrupt);
  const marker=()=>readFile(join(dir,flowUpdateMarker),'utf8').catch(missing);
  try {
    const initialMarker=await marker();
    let checkedMarker;
    const codeChanged=loop&&await watchFlowCode(resolve(dirname(script),'..'),script);
    const state=await readFlowState(dir);
    const rounds=join(dir,'rounds');
    await mkdir(rounds,{recursive:true,mode:0o700});
    let round=Math.max(0,...(await readdir(rounds)).filter(name=>/^\d+$/.test(name)).map(Number));
    const previousRequests=state?.previousRequests??(round?await readLegacyRoundRequests(join(rounds,String(round))):[]);
    const scheduler=flowScheduler({marker:initialMarker,state:{...state,previousRequests},resume:flowWorker==='resume'});
    while(!stop.signal.aborted) {
      const build=await marker();
      try {
        if(loop&&build!==checkedMarker) {
          if(await codeChanged()) {
            await sessionOperation(dir,()=>saveFlowState(dir,scheduler));
            if(!stop.signal.aborted) {
              console.log('Harness code changed. Reloading flow loop.');
              await requestFlowReload();
            }
            break;
          }
          checkedMarker=build;
        }
        if(stop.signal.aborted) break;
        if(scheduler.ready(build)) {
          await sessionOperation(dir,async ()=>{
            checkStorage(output?[dir,output]:[dir]);
            const current=await marker();
            if(stop.signal.aborted||loop&&current!==build) return;
            scheduler.begin(current);
            const run=join(rounds,String(++round));
            await mkdir(run,{mode:0o700});
            try {
              const failed=await flowRound(dir,output,run,round,scheduler,stop.signal);
              if(!loop&&failed) process.exitCode=1;
            } finally {
              await saveFlowState(dir,scheduler);
            }
          });
          if(!loop) break;
        }
      } catch(error) {
        if(error.message!==sessionBusy||!loop) throw error;
      }
      await delay(2000,undefined,{signal:stop.signal}).catch(error=>{
        if(!stop.signal.aborted) throw error;
      });
    }
  } finally {
    process.removeListener('SIGINT',interrupt);
    if(loop) process.removeListener('disconnect',interrupt);
  }
}

const usage='Usage: node scripts/workday-session.mjs <open|update|fill|validate|add|flow|reopen> --dir <D> [--urls <u1,u2,...> for add] [-o <summary.md> for fill or flow] [--loop for flow]\n'+
  'update loads a fresh build into the running Chrome session. Emergency only: reopen restarts Chrome and may sign you out.';
try {
  const {values,positionals:[command,...extra]}=parseArgs({
    allowPositionals:true,options:{dir:{type:'string'},o:{type:'string',short:'o'},urls:{type:'string'},loop:{type:'boolean'},help:{type:'boolean',short:'h'},'restore-session':{type:'boolean'}}
  });
  const keeper=command==='keep-open'&&Boolean(process.send);
  const publicCommand=['open','update','reopen','fill','validate','add','flow'].includes(command);
  if(values.help) {
    console.log(usage);
    process.exit(0);
  }
  if(!values.dir||extra.length||!(keeper||publicCommand)||values['restore-session']&&!keeper||
    values.o&&!['fill','flow'].includes(command)||values.loop&&command!=='flow'||(command==='add')!==Boolean(values.urls)) {
    throw new Error(usage);
  }
  const dir=resolve(values.dir), output=values.o&&resolve(values.o);
  checkStorage(output?[dir,output]:[dir]);
  if(keeper) {
    const {session}=await new Promise(done=>process.once('message',done));
    const running=await launch(dir,values['restore-session'],session);
    process.send({file:sessionPath(dir)});
    await serveUpdates(dir,running);
  }
  else if(command==='open') await open(dir);
  else if(command==='update') await update(dir);
  else if(command==='reopen') await sessionOperation(dir,()=>reopen(dir));
  else if(command==='add') await add(dir,values.urls);
  else if(command==='flow'&&values.loop&&!flowWorker) await superviseFlow(script,process.argv.slice(2));
  else if(command==='flow') await flow(dir,output,values.loop);
  else if(command==='validate') await sessionOperation(dir,()=>validate(dir));
  else await sessionOperation(dir,()=>fill(dir,output));
} catch(error) {
  if(process.connected&&!flowWorker) process.send({error:errorText(error)});
  else console.error(error.message);
  process.exitCode=1;
}
