// Live check of window reads in a disposable Chrome profile: loads the unpacked build, adds large and small public
// Workday and SmartRecruiters boards, lets the scheduler run, and records every request the extension sends to them
// (through the DevTools Network domain on its service worker). Afterwards each job a board closed is looked up at its
// posting endpoint (was it really gone?), and the newest pages of NVIDIA are compared with what the extension holds.
// It enters no personal data and submits nothing.
// MESHJOB_HEADED=1 MESHJOB_BROWSER=<Chrome executable> MESHJOB_TEST_ROOT=<scratch dir> [MESHJOB_MINUTES=65] [MESHJOB_RECHECK=12] node scripts/live-window.mjs
import { openChrome } from './chrome-cdp.mjs';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const executable = process.env.MESHJOB_BROWSER, scratch = process.env.MESHJOB_TEST_ROOT, minutes = Number(process.env.MESHJOB_MINUTES ?? 65);
// MESHJOB_RECHECK=<minute> reads every board again (a complete read) at that minute, to compare two complete reads sooner.
const recheck = Number(process.env.MESHJOB_RECHECK ?? 0);
if (!executable || !scratch) throw new Error('Set MESHJOB_BROWSER and MESHJOB_TEST_ROOT.');
await mkdir(scratch, {recursive:true});
const run = await mkdtemp(join(scratch, 'live-window-'));
const {send, close, on} = openChrome(executable, join(run, 'profile'), {stderr:null});
const boards = [
  {url:'https://cvshealth.wd1.myworkdayjobs.com/CVS_Health_Careers', name:'CVS Health', permitted:true},
  {url:'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite', name:'NVIDIA', permitted:true},
  {url:'https://visa.wd5.myworkdayjobs.com/Visa', name:'Visa', permitted:true},
  {url:'https://adobe.wd5.myworkdayjobs.com/external_experienced', name:'Adobe', permitted:true},
  {url:'https://jobs.smartrecruiters.com/BoschGroup', name:'Bosch'},
  {url:'https://jobs.smartrecruiters.com/ServiceNow', name:'ServiceNow'},
  {url:'https://jobs.smartrecruiters.com/Experian', name:'Experian'}
];
// The listing endpoint of each board, as the extension calls it.
const listingOf = url => {
  const workday = /^https:\/\/([\w-]+)\.wd\d+\.myworkdayjobs\.com\/wday\/cxs\/[\w-]+\/([\w-]+)\/jobs$/.exec(url);
  if (workday) return workday[1] + '/' + workday[2];
  const smart = /^https:\/\/api\.smartrecruiters\.com\/v1\/companies\/([\w-]+)\/postings\?/.exec(url);
  return smart ? 'sr/' + smart[1] : null;
};
const requests = [];
const results = {observedAt:new Date().toISOString(), samples:[]};
on(message => {
  if (message.method === 'Target.attachedToTarget' && message.params.targetInfo.type === 'service_worker')
    void send('Network.enable', {}, message.params.sessionId).catch(() => {});
  if (message.method === 'Network.requestWillBeSent') {
    const {url, method} = message.params.request;
    requests.push({at:Date.now(), url, method, listing:listingOf(url)});
  }
});
const curl = (url, body) => {
  const args = ['-s', '-w', '\n%{http_code}', '-H', 'Accept: application/json', url];
  if (body) args.unshift('-X', 'POST', '-H', 'Content-Type: application/json', '-d', JSON.stringify(body));
  const out = execFileSync('curl', args, {maxBuffer:1e8}).toString();
  const cut = out.lastIndexOf('\n');
  return {status:Number(out.slice(cut + 1)), text:out.slice(0, cut)};
};
try {
  await send('Target.setAutoAttach', {autoAttach:true, waitForDebuggerOnStart:false, flatten:true});
  const {id} = await send('Extensions.loadUnpacked', {path:resolve(process.env.MESHJOB_DIST ?? 'dist')});
  for (const target of (await send('Target.getTargets')).targetInfos.filter(row => row.type === 'service_worker')) {
    const {sessionId} = await send('Target.attachToTarget', {targetId:target.targetId, flatten:true});
    await send('Network.enable', {}, sessionId);
  }
  const {targetId} = await send('Target.createTarget', {url:'chrome-extension://' + id + '/dashboard.html'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten:true});
  const page = async expression => {
    const result = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true}, sessionId, 300_000);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await wait(1500);
  const helpers = `
    const rpc=async(type,data={})=>{const r=await chrome.runtime.sendMessage({type,...data});if(!r?.ok)throw new Error(r?.error);return r.value;};
    const store=(name,mode,fn)=>new Promise((ok,fail)=>{const open=indexedDB.open('meshjob');open.onerror=()=>fail(open.error);
      open.onsuccess=()=>{const db=open.result,tx=db.transaction(name,mode),req=fn(tx.objectStore(name));tx.oncomplete=()=>{db.close();ok(req?.result);};tx.onerror=()=>fail(tx.error);};});`;
  const started = Date.now();
  // An onboarded profile looking for software roles in the United States, posted in the past 24 hours (a 48-hour window).
  await page(`(async()=>{${helpers}
    const saved=await store('settings','readonly',s=>s.get('settings'))??{id:'settings'};
    await store('settings','readwrite',s=>s.put({...saved,id:'settings',onboarded:true,mode:'Active',autoMatch:false,dailySearch:false,
      preferences:{...(saved.preferences??{}),titles:['Software Engineer'],seniority:[],countries:['United States'],freshnessHours:24}}));
    await rpc('sources:add',{entries:${JSON.stringify(boards)}});
    return true;})()`);
  for (let minute = 1; minute <= minutes; minute++) {
    await wait(60_000);
    if (minute === recheck) console.log('recheck', JSON.stringify(await page(`(async()=>{${helpers}
      const names=${JSON.stringify(boards.map(board => board.name))};
      const sources=(await store('sources','readonly',s=>s.getAll())).filter(row=>names.includes(row.name));
      const out=[];for(const row of sources) out.push(await rpc('sources:refresh',{id:row.id,full:true}).then(r=>row.name+':'+r.checked,e=>row.name+':'+e.message));
      return out;})()`)));
    const sample = await page(`(async()=>{${helpers}
      const names=${JSON.stringify(boards.map(board => board.name))};
      const sources=(await store('sources','readonly',s=>s.getAll())).filter(row=>names.includes(row.name));
      const jobs=await store('jobs','readonly',s=>s.getAll());
      const footer=document.querySelector('.source-status')?.innerText??null;
      return {footer,boards:sources.map(row=>{const own=jobs.filter(job=>job.sourceIds?.includes(row.id));
        return {name:row.name,enabled:row.enabled,nextIn:Math.round(((row.nextAt??0)-Date.now())/60000),complete:row.lastCompleteAt??null,quick:row.lastQuickAt??null,windowSince:row.windowSince??null,count:row.count??null,
          error:row.error??null,transient:row.transient??null,unsorted:row.unsortedAt??null,active:own.filter(job=>job.active).length,
          closed:own.filter(job=>!job.active).length};})};})()`);
    sample.minute = minute;
    sample.requests = requests.length;
    results.samples.push(sample);
    console.log(JSON.stringify({minute, footer:sample.footer, boards:sample.boards.map(row => [row.name, row.active, row.closed, row.error ? 'ERR ' + row.error.slice(0, 50) : row.windowSince ? 'window' : row.complete ? 'full' : row.quick ? 'quick' : (row.enabled ? 'in' + row.nextIn : 'off')].join(':'))}));
    if (minute % 5 === 0) await page(`(async()=>{location.hash='#discover';location.reload();return true;})()`).catch(() => {});
    if (minute % 5 === 0) await wait(3000);
  }
  results.minutes = (Date.now() - started) / 60_000;
  // Requests per read: listing requests to one board, grouped where they follow each other within 20 seconds.
  const reads = {};
  for (const request of requests.filter(row => row.listing)) {
    const list = reads[request.listing] ??= [];
    const last = list.at(-1);
    if (last && request.at - last.end < 20_000) { last.requests++; last.end = request.at; }
    else list.push({start:request.at, end:request.at, requests:1});
  }
  results.reads = Object.fromEntries(Object.entries(reads).map(([board, list]) => [board, list.map(row => ({minute:Math.round((row.start - started) / 6000) / 10, requests:row.requests}))]));
  results.requestsTo = Object.fromEntries(Object.entries(reads).map(([board, list]) => [board, list.reduce((sum, row) => sum + row.requests, 0)]));
  console.log('reads', JSON.stringify(results.reads));
  // Every job a board closed during the run, looked up at its posting endpoint.
  const state = await page(`(async()=>{${helpers}
    const sources=await store('sources','readonly',s=>s.getAll());
    const jobs=await store('jobs','readonly',s=>s.getAll());
    return {sources:sources.map(({id,name,provider,tenant,site,origin,endpoint,windowSince,count})=>({id,name,provider,tenant,site,origin,endpoint,windowSince,count})),
      closed:jobs.filter(job=>!job.active&&job.closedAt>=${JSON.stringify(new Date(started).toISOString())}).map(job=>({url:job.url,title:job.title,sourceIds:job.sourceIds,postedAfter:job.postedAfter??null})),
      nvidia:jobs.filter(job=>job.active&&job.url.includes('nvidia.wd5')).map(job=>job.url)};})()`);
  const checks = [];
  for (const job of state.closed) {
    const source = state.sources.find(row => job.sourceIds.includes(row.id));
    if (!source || !['workday', 'smartrecruiters'].includes(source.provider)) continue;
    const path = new URL(job.url).pathname;
    const endpoint = source.provider === 'workday' ? source.origin + '/wday/cxs/' + source.tenant + '/' + source.site + path.slice(path.indexOf('/job/'))
      : source.endpoint + '/' + path.split('/').filter(Boolean)[1].split('-')[0];
    const answer = curl(endpoint);
    const open = answer.status === 200 && (source.provider !== 'workday' || JSON.parse(answer.text).jobPostingInfo?.posted !== false);
    checks.push({board:source.name, title:job.title, status:answer.status, stillOpen:open});
    await wait(300);
  }
  results.closures = checks;
  results.falseClosures = checks.filter(row => row.stillOpen);
  console.log('closed', checks.length, 'still open at their posting', results.falseClosures.length);
  // NVIDIA: every job its site lists as posted in the last two days should be open in the extension.
  const held = new Set(state.nvidia.map(url => url.split('_').at(-1)));
  const missing = [];
  for (let offset = 0; offset < 400; offset += 20) {
    const data = JSON.parse(curl('https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs', {appliedFacets:{}, limit:20, offset, searchText:''}).text);
    const fresh = data.jobPostings.filter(line => /today|yesterday|posted 2 days/i.test(line.postedOn ?? ''));
    for (const line of fresh) if (!held.has(line.externalPath.split('_').at(-1))) missing.push(line.title + ' · ' + line.postedOn);
    if (!fresh.length && offset >= 20) break;
    await wait(300);
  }
  results.nvidiaMissing = missing;
  console.log('NVIDIA jobs in the window missing from the extension', missing.length, JSON.stringify(missing.slice(0, 5)));
  results.final = results.samples.at(-1);
  results.attentionSeen = results.samples.filter(row => /need attention/.test(row.footer ?? '')).map(row => ({minute:row.minute, footer:row.footer}));
  console.log('attention samples', JSON.stringify(results.attentionSeen));
} finally {
  await writeFile(join(run, 'live-window.json'), JSON.stringify({...results, requests:requests.filter(row => row.listing).map(row => ({at:row.at, listing:row.listing}))}, null, 2));
  console.log('evidence', run);
  close();
}
