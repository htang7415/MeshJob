// Disposable Chrome acceptance for zero-configuration discovery and the 55-company corpus.
// The first pass uses an untouched profile. Only the second pass advances due times in the test database.
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { openChrome } from './chrome-cdp.mjs';
import { DISCOVERY_EMPLOYERS, PUBLIC_CAREER_INDEXES } from '../src/default-job-boards.js';
import { normalized, usStatus } from '../src/domain.js';

const root=process.env.MESHJOB_TEST_ROOT, executable=process.env.MESHJOB_BROWSER;
if(!root||!executable) throw new Error('Set MESHJOB_TEST_ROOT and MESHJOB_BROWSER.');
await mkdir(root,{recursive:true});
const run=await mkdtemp(join(root,'live-discovery-'));
console.log('Evidence directory',run);
const chrome=openChrome(executable,join(run,'profile'),{socket:true,stderr:null});
const selected=process.env.MESHJOB_AUDIT_COMPANIES?.split(',').map(value=>value.trim()).filter(Boolean);
const cohort=selected?.length?DISCOVERY_EMPLOYERS.filter(source=>selected.includes(source.name)):DISCOVERY_EMPLOYERS;
const accelerateSecond=process.env.MESHJOB_NATURAL_CADENCE!=='1';
const requireComplete=process.env.MESHJOB_REQUIRE_COMPLETE==='1';
const fullFollowUp=process.env.MESHJOB_FULL_FOLLOWUP==='1';
const allowed=new Set(PUBLIC_CAREER_INDEXES.map(source=>source.id));
const targets=cohort.filter(source=>source.provider!=='careers'||allowed.has(source.id));
const ids=targets.map(source=>source.id);
const names=cohort.map(source=>normalized(source.name));
const horizon=Date.now()-30*86_400_000;
let browser;
function summarize(s) {
  const sources=new Map(s.sources.map(row=>[row.id,row]));
  const byName = new Map(cohort.map(source=>[source.name,[]]));
  for(const job of s.jobs) {
    if(!job.active||!job.official||usStatus(job)!=='us') continue;
    for(const source of cohort) {
      if(job.sourceIds.includes(source.id)||normalized(job.company)===normalized(source.name)||
        (source.name==='DoorDash'&&normalized(job.company)==='doordash usa')) byName.get(source.name).push(job);
    }
  }
  return cohort.map(target=>{
    const source=sources.get(target.id), jobs=byName.get(target.name);
    const unique=[...new Map(jobs.map(job=>[job.key||job.url,job])).values()];
    const date30=unique.filter(job=>Date.parse(job.postedAt)>=horizon||
      Date.parse(job.dateEvidence?.earliest)>=horizon||Date.parse(job.postedAfter)>=horizon);
    const sample=date30[0]??unique[0];
    return {company:target.name,source:source?.url??target.url,provider:target.provider,
      attempt:source?.lastAttemptAt??null,success:source?.lastCompleteAt??source?.lastQuickAt??null,
      complete:source?.lastCompleteAt??null,quick:source?.lastQuickAt??null,nextAt:source?.nextAt??null,
      providerCount:source?.count??null,
      checks:source?.consecutiveChecks??0,error:source?.error??null,
      usOpen:unique.length,datedLast30:date30.length,duplicates:jobs.length-unique.length,
      sample:sample&&{title:sample.title,url:sample.url,location:sample.location,postedAt:sample.postedAt??null,
        dateEvidence:sample.dateEvidence,postedAfter:sample.postedAfter,ageFloor:sample.ageFloor}};
  });
}

try {
  const {id}=await chrome.send('Extensions.loadUnpacked',{path:resolve(process.env.MESHJOB_DIST??'dist')});
  for(let i=0;i<120&&!chrome.socketUrl();i++) await wait(50);
  browser=await chromium.connectOverCDP(chrome.socketUrl());
  const context=browser.contexts()[0], page=context.pages()[0]??await context.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto('chrome-extension://'+id+'/dashboard.html');
  await page.getByRole('heading',{name:'Discover',exact:true}).waitFor();
  const search=page.getByRole('searchbox',{name:'Search roles or companies'});
  await search.waitFor();
  if(await page.getByRole('button',{name:'Set up discovery',exact:true}).count()) throw new Error('Discover still requires setup.');

  async function state(due=false) {
    return page.evaluate(({ids,names,due,fullFollowUp})=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('meshjob');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result, tx=db.transaction(['jobs','sources','settings'],due?'readwrite':'readonly');
        const table=tx.objectStore('sources'), sources=table.getAll(), jobs=tx.objectStore('jobs').getAll();
        const settings=tx.objectStore('settings').get('settings');
        sources.onsuccess=()=>{
          if(due)for(const row of sources.result) if(ids.includes(row.id)&&row.lastCompleteAt&&!row.error)
            table.put({...row,nextAt:0,...(fullFollowUp?{fullNext:true}:{})});
        };
        tx.oncomplete=()=>{
          db.close();
          const normalize=value=>String(value??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
          const selected=sources.result.filter(row=>ids.includes(row.id));
          const fields=jobs.result.filter(job=>job.sourceIds?.some(id=>ids.includes(id))||names.includes(normalize(job.company)))
            .map(({id,key,sourceIds,url,title,company,location,locationDetails,locationCertain,countries,workMode,active,official,postedAt,postedAfter,ageFloor,dateEvidence})=>
              ({id,key,sourceIds,url,title,company,location,locationDetails,locationCertain,countries,workMode,active,official,postedAt,postedAfter,ageFloor,dateEvidence}));
          resolve({sources:selected,jobs:fields,settings:settings.result??null,sourceTotal:sources.result.length});
        };
        tx.onerror=()=>reject(tx.error);
      };
    }),{ids,names,due,fullFollowUp});
  }
  async function poll(label,done,seconds) {
    let snapshot,last=-1;
    for(let elapsed=0;elapsed<seconds;elapsed+=5){
      snapshot=await state();
      const count=snapshot.sources.filter(row=>row.lastAttemptAt&&!row.inProgressAt).length;
      if(count!==last){console.log(label,count+'/'+ids.length,'attempted',snapshot.jobs.length,'stored');last=count;}
      if(done(snapshot))break;
      await wait(5000);
    }
    return snapshot;
  }
  const first=await poll('First',snapshot=>snapshot.sources.filter(source=>source.lastAttemptAt&&!source.inProgressAt).length===ids.length,
    Number(process.env.MESHJOB_FIRST_SECONDS??480));
  const firstRows=summarize(first);
  await writeFile(join(run,'first.json'),JSON.stringify({config:first.settings,rows:firstRows},null,2));
  if(accelerateSecond) await state(true);
  const completed=first.sources.filter(source=>source.lastCompleteAt&&!source.error);
  const second=await poll('Second',snapshot=>completed.every(old=>snapshot.sources.some(row=>row.id===old.id&&row.lastAttemptAt>old.lastAttemptAt&&!row.inProgressAt)),
    Number(process.env.MESHJOB_SECOND_SECONDS??300));
  // Freeze the background after the collection passes so request monitoring isolates the user search.
  const paused=await page.evaluate(()=>chrome.runtime.sendMessage({type:'mode:set',mode:'Paused'}));
  if(!paused?.ok)throw new Error(paused?.error??'Could not pause the test scheduler.');
  await page.getByText('Search paused. Automatic checks and alerts are off.',{exact:true}).waitFor();
  const remote=[],messages=[];
  page.on('request',request=>{if(/^https?:/.test(request.url()))remote.push(new URL(request.url()).origin);});
  await page.exposeFunction('trackSearchMessage',type=>messages.push(type));
  await page.evaluate(()=>{
    const original=chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage=(message,...args)=>{
      void globalThis.trackSearchMessage(message?.type??'other');
      return original(message,...args);
    };
  });
  const searchResults=[];
  for(const {name} of cohort){
    await search.fill(name);
    const count=await page.locator('.results-bar strong').textContent();
    searchResults.push({company:name,displayed:Number(count.match(/[\d,]+/)?.[0]?.replaceAll(',','')??0)});
  }
  const results=summarize(second).map((row,i)=>({...row,...searchResults[i],firstPass:firstRows[i]}));
  const existing=new Map(first.jobs.filter(job=>job.active&&job.official).map(job=>[job.key,job.id]));
  const identityConflicts=second.jobs.filter(job=>job.active&&job.official&&existing.has(job.key)&&existing.get(job.key)!==job.id);
  await writeFile(join(run,'result.json'),JSON.stringify({asOf:new Date().toISOString(),officialDateWindowDays:30,
    firstProfileSettings:first.settings,sourceTotal:first.sourceTotal,pageErrors:errors,searchRequests:remote,searchMessages:messages,
    secondPassAccelerated:accelerateSecond,fullFollowUp,identityConflicts,rows:results},null,2));
  console.log('Results',JSON.stringify({companies:results.length,attempted:results.filter(row=>row.attempt).length,
    recent:results.filter(row=>row.datedLast30).length,visible:results.filter(row=>row.displayed).length,errors,remote,messages}));
  if(errors.length||remote.length||messages.length||identityConflicts.length||first.settings?.preferences?.titles?.length||!firstRows.some(row=>row.datedLast30)) {
    throw new Error('The zero-configuration acceptance checks failed.');
  }
  if(requireComplete && results.some(row=>!row.firstPass.complete||!(row.attempt>row.firstPass.attempt)||
      (fullFollowUp&&!(row.complete>row.firstPass.complete))||row.error||!row.firstPass.datedLast30||!row.displayed||row.duplicates)) {
    throw new Error('An audited company did not complete its initial snapshot and successful follow-up.');
  }
} finally {
  await browser?.close();
  await chrome.close();
}
