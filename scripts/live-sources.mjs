// Live coverage check in a disposable Chrome profile: loads the unpacked build, adds real public boards through the
// extension's own background (so requests carry Chrome's headers), checks them, waits for the early-career lists
// to be added from the preferred level, and records what was read. It enters no personal data and submits nothing.
// MESHJOB_BROWSER=<Chrome executable> MESHJOB_TEST_ROOT=<scratch dir> node scripts/live-sources.mjs
import { openChrome } from './chrome-cdp.mjs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const executable = process.env.MESHJOB_BROWSER, scratch = process.env.MESHJOB_TEST_ROOT;
if (!executable || !scratch) throw new Error('Set MESHJOB_BROWSER and MESHJOB_TEST_ROOT.');
await mkdir(scratch, {recursive:true});
const run = await mkdtemp(join(scratch, 'live-sources-'));
const {send, close} = openChrome(executable, join(run, 'profile'), {stderr:null});
const boards = [
  {url:'https://visa.wd5.myworkdayjobs.com/Visa', name:'Visa', permitted:true},
  {url:'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite', name:'NVIDIA', permitted:true},
  {url:'https://jobs.ashbyhq.com/evenup', name:'EvenUp'},
  {url:'https://job-boards.greenhouse.io/stripe', name:'Stripe'}
];
const results = {observedAt:new Date().toISOString(), boards:[]};
try {
  results.chrome = (await send('Browser.getVersion')).product;
  const {id} = await send('Extensions.loadUnpacked', {path:resolve(process.env.MESHJOB_DIST ?? 'dist')});
  const {targetId} = await send('Target.createTarget', {url:'chrome-extension://'+id+'/dashboard.html'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten:true});
  const page = async expression => {
    // Full checks of large Workday boards read dozens of pages in sequence.
    const result = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true}, sessionId, 300_000);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await wait(1500);
  const helpers = `
    const rpc=async(type,data={})=>{const r=await chrome.runtime.sendMessage({type,...data});if(!r?.ok)throw new Error(r?.error);return r.value;};
    const store=(name,mode,fn)=>new Promise((ok,fail)=>{const open=indexedDB.open('meshjob');open.onerror=()=>fail(open.error);
      open.onsuccess=()=>{const db=open.result,tx=db.transaction(name,mode),req=fn(tx.objectStore(name));tx.oncomplete=()=>{db.close();ok(req?.result);};tx.onerror=()=>fail(tx.error);};});`;
  // An onboarded profile looking for entry-level software roles in the United States; Claude is not connected.
  await page(`(async()=>{${helpers}
    const saved=await store('settings','readonly',s=>s.get('settings'))??{id:'settings'};
    await store('settings','readwrite',s=>s.put({...saved,id:'settings',onboarded:true,mode:'Active',autoMatch:false,dailySearch:false,
      preferences:{...(saved.preferences??{}),titles:['Software Engineer'],seniority:['Entry'],countries:['United States'],freshnessHours:72}}));
    return true;})()`);
  for (const board of boards) {
    const started = Date.now();
    const row = await page(`(async()=>{${helpers}
      await rpc('sources:add',{entries:[${JSON.stringify(board)}]});
      const all=await store('sources','readonly',s=>s.getAll());
      const source=all.find(row=>row.name===${JSON.stringify(board.name)});
      const outcome=await rpc('sources:refresh',{id:source.id,full:true});
      const after=await store('sources','readonly',s=>s.get(source.id));
      const jobs=(await store('jobs','readonly',s=>s.getAll())).filter(job=>job.sourceIds?.includes(source.id));
      return {name:after.name,provider:after.provider,error:after.error??outcome.errors[0]?.error??null,complete:!!after.lastCompleteAt,jobs:jobs.length,
        sample:jobs.slice(0,2).map(job=>job.title+' · '+(job.location||''))};})()`);
    results.boards.push({...row, seconds:Math.round((Date.now()-started)/100)/10});
    console.log(JSON.stringify(results.boards.at(-1)));
  }
  // The scheduler adds the early-career lists for the Entry level by itself (every 30 s while active).
  let feeds = [];
  for (let i = 0; i < 12 && feeds.length < 3; i++) {
    await wait(10_000);
    feeds = await page(`(async()=>{${helpers}return (await store('sources','readonly',s=>s.getAll())).filter(row=>row.provider==='github').map(row=>({name:row.name,addedBy:row.addedBy}));})()`);
  }
  results.feeds = feeds;
  console.log('feeds', JSON.stringify(feeds));
  const grad = await page(`(async()=>{${helpers}
    const list=(await store('sources','readonly',s=>s.getAll())).find(row=>row.tenant==='SimplifyJobs/New-Grad-Positions');
    if(!list) return null;
    const outcome=await rpc('sources:refresh',{id:list.id,full:true});
    const sources=await store('sources','readonly',s=>s.getAll());
    const jobs=(await store('jobs','readonly',s=>s.getAll())).filter(job=>job.sourceIds?.includes(list.id));
    return {error:outcome.errors[0]?.error??null,rows:jobs.length,entry:jobs.filter(job=>job.seniority==='Entry').length,
      added:sources.filter(row=>row.addedBy===list.name).map(row=>row.provider+':'+row.name)};})()`);
  results.newGradList = grad;
  console.log('new grad list', JSON.stringify(grad));
  // Workday boards added from the list: a full read and one posting detail with its exact date.
  results.workday = await page(`(async()=>{${helpers}
    const sources=(await store('sources','readonly',s=>s.getAll())).filter(row=>row.provider==='workday'&&row.lastCompleteAt);
    const jobs=await store('jobs','readonly',s=>s.getAll());
    return sources.map(row=>({name:row.name,jobs:jobs.filter(job=>job.sourceIds?.includes(row.id)).length,
      exactDates:jobs.filter(job=>job.sourceIds?.includes(row.id)&&job.dateEvidence?.kind==='Workday.startDate').length}));})()`);
  console.log('workday', JSON.stringify(results.workday));
  // Boards added automatically store only jobs passing the title filters; count is still the board's full size.
  // matchedAt (cadence) comes from the newest matching listing, so boards found through old listings start quiet.
  await wait(90_000);
  results.automatic = await page(`(async()=>{${helpers}
    const sources=(await store('sources','readonly',s=>s.getAll())).filter(row=>row.auto&&row.provider!=='github'&&row.lastCompleteAt);
    const jobs=await store('jobs','readonly',s=>s.getAll());
    const fast=at=>!!at&&Date.parse(at)>Date.now()-14*86400000;
    return sources.map(row=>({board:row.provider+':'+row.name,listed:row.count,stored:jobs.filter(job=>job.sourceIds?.includes(row.id)).length,
      cadence:fast(row.matchedAt)?'interval':'quiet'}));})()`);
  console.log('automatic', JSON.stringify(results.automatic));
  results.errors = await page(`(async()=>{${helpers}return (await store('sources','readonly',s=>s.getAll())).filter(row=>row.error).map(row=>row.provider+':'+row.name+' · '+row.error);})()`);
  console.log('errors', JSON.stringify(results.errors));
  results.footer = await page(`(async()=>{location.hash='#Discover';await new Promise(r=>setTimeout(r,2500));return document.querySelector('.source-status')?.innerText??null;})()`);
  console.log('footer', results.footer);
  const shot = await send('Page.captureScreenshot', {format:'png'}, sessionId);
  await writeFile(join(run, 'discover.png'), Buffer.from(shot.data, 'base64'));
} finally {
  await writeFile(join(run, 'live-sources.json'), JSON.stringify(results, null, 2));
  console.log('evidence', run);
  close();
}
