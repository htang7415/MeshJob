// Live directory check in a disposable Chrome profile: loads the unpacked build with its bundled employer directory,
// sets an entry-level software search in the United States (Claude not connected), lets the scheduler run, and
// records how the directory is looked at and which boards become sources. It enters no personal data.
// MESHJOB_HEADED=1 MESHJOB_BROWSER=<Chrome executable> MESHJOB_TEST_ROOT=<scratch dir> [MESHJOB_MINUTES=12] node scripts/live-directory.mjs
import { openChrome } from './chrome-cdp.mjs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const executable = process.env.MESHJOB_BROWSER, scratch = process.env.MESHJOB_TEST_ROOT, minutes = Number(process.env.MESHJOB_MINUTES ?? 12);
if (!executable || !scratch) throw new Error('Set MESHJOB_BROWSER and MESHJOB_TEST_ROOT.');
await mkdir(scratch, {recursive:true});
const run = await mkdtemp(join(scratch, 'live-directory-'));
const {send, close} = openChrome(executable, join(run, 'profile'), {stderr:null});
const results = {observedAt:new Date().toISOString(), samples:[]};
try {
  const {id} = await send('Extensions.loadUnpacked', {path:resolve(process.env.MESHJOB_DIST ?? 'dist')});
  const {targetId} = await send('Target.createTarget', {url:'chrome-extension://'+id+'/dashboard.html'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten:true});
  await send('Emulation.setDeviceMetricsOverride', {width:1200, height:1100, deviceScaleFactor:1, mobile:false}, sessionId);
  const page = async expression => {
    const result = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true}, sessionId, 120_000);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await wait(1500);
  const helpers = `
    const store=(name,mode,fn)=>new Promise((ok,fail)=>{const open=indexedDB.open('meshjob');open.onerror=()=>fail(open.error);
      open.onsuccess=()=>{const db=open.result,tx=db.transaction(name,mode),req=fn(tx.objectStore(name));tx.oncomplete=()=>{db.close();ok(req?.result);};tx.onerror=()=>fail(tx.error);};});`;
  const started = Date.now();
  await page(`(async()=>{${helpers}
    const saved=await store('settings','readonly',s=>s.get('settings'))??{id:'settings'};
    await store('settings','readwrite',s=>s.put({...saved,id:'settings',onboarded:true,mode:'Active',autoMatch:false,dailySearch:false,
      preferences:{...(saved.preferences??{}),titles:['Software Engineer'],seniority:['Entry'],countries:['United States'],freshnessHours:24}}));
    await chrome.runtime.sendMessage({type:'settings:update',config:{preferences:{titles:['Software Engineer'],seniority:['Entry'],countries:['United States'],freshnessHours:24}}});
    return true;})()`);
  for (let minute = 1; minute <= minutes; minute++) {
    await wait(60_000);
    const sample = await page(`(async()=>{${helpers}
      const directory=await store('directory','readonly',s=>s.getAll());
      const sources=await store('sources','readonly',s=>s.getAll());
      const jobs=await store('jobs','readonly',s=>s.count());
      const states={};for(const row of directory) states[row.state]=(states[row.state]??0)+1;
      const looked=directory.filter(row=>row.sweptAt||row.error).length;
      const due=directory.filter(row=>row.state==='waiting'&&row.nextAt<=Date.now()).length;
      const checked=row=>[row.lastCompleteAt,row.lastQuickAt].filter(Boolean).sort().at(-1);
      const attention=sources.filter(row=>row.enabled&&!row.dormant&&row.error).length;
      const footer=document.querySelector('.source-status')?.innerText??null;
      return {directory:directory.length,states,looked,due,errors:directory.filter(row=>row.error).length,
        promoted:sources.filter(row=>row.addedBy==='Directory').map(row=>row.provider+':'+row.name),sources:sources.length,jobs,errorSources:attention,footer};})()`);
    sample.minute = minute;
    results.samples.push(sample);
    console.log(JSON.stringify({...sample, promoted:sample.promoted.length}));
    if (minute % 5 === 0) await page(`(async()=>{location.hash='#discover';location.reload();return true;})()`).catch(()=>{});
  }
  results.final = await page(`(async()=>{${helpers}
    const directory=await store('directory','readonly',s=>s.getAll());
    const errors={};for(const row of directory.filter(row=>row.error)) errors[row.provider+' · '+row.error.slice(0,60)]=(errors[row.provider+' · '+row.error.slice(0,60)]??0)+1;
    const byProvider={};for(const row of directory.filter(row=>row.sweptAt)) byProvider[row.provider]=(byProvider[row.provider]??0)+1;
    const sources=await store('sources','readonly',s=>s.getAll());
    return {errors,lookedByProvider:byProvider,promoted:sources.filter(row=>row.addedBy==='Directory').map(row=>({board:row.provider+':'+row.name,matchedAt:row.matchedAt,checked:!!row.lastCompleteAt,count:row.count??null}))};})()`);
  results.minutes = (Date.now() - started) / 60_000;
  await page(`(async()=>{location.hash='#Discover';await new Promise(r=>setTimeout(r,2500));document.querySelector('.source-status button')?.click();await new Promise(r=>setTimeout(r,800));return true;})()`);
  results.footer = await page(`document.querySelector('.source-status')?.innerText ?? null`);
  results.dialog = await page(`document.querySelector('dialog[open]')?.innerText?.slice(0,600) ?? null`);
  await writeFile(join(run, 'sources.png'), Buffer.from((await send('Page.captureScreenshot', {format:'png'}, sessionId)).data, 'base64'));
  results.preferencesShowAliases = await page(`(async()=>{document.querySelector('dialog[open]')?.close();
    [...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Preferences')?.click();
    await new Promise(r=>setTimeout(r,800));const text=document.querySelector('dialog[open]')?.innerText??'';
    document.querySelector('dialog[open]')?.close();return /Also match these titles/.test(text);})()`);
  console.log('preferences show aliases', results.preferencesShowAliases);
  await page(`(async()=>{document.querySelector('dialog[open]')?.close();location.hash='#settings';await new Promise(r=>setTimeout(r,2000));
    [...document.querySelectorAll('[aria-label="Search times"]')][0]?.scrollIntoView({block:'center'});return true;})()`);
  results.searchTimes = await page(`document.querySelector('[aria-label="Search times"]')?.value ?? null`);
  await writeFile(join(run, 'settings.png'), Buffer.from((await send('Page.captureScreenshot', {format:'png'}, sessionId)).data, 'base64'));
  console.log('final', JSON.stringify(results.final));
  console.log('footer', results.footer);
  console.log('dialog', JSON.stringify(results.dialog));
  console.log('search times', results.searchTimes);
} finally {
  await writeFile(join(run, 'live-directory.json'), JSON.stringify(results, null, 2));
  console.log('evidence', run);
  close();
}
