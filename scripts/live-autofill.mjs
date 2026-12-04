import { mkdtemp,readFile,readdir,rm,writeFile } from 'node:fs/promises';
import { dirname,join,resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { DomUtils,parseDocument } from 'htmlparser2';
import { chromium } from 'playwright-core';
import { backgroundPage,emulateActivePage,openChrome } from './chrome-cdp.mjs';
import { checkStorage } from './test-storage.mjs';
import { autofillQueues,finalApplicationAction,isWorkdayHost,readOnlyGraphql } from './live-autofill-policy.mjs';
import { CATALOG } from '../src/catalog.js';
import { DISCOVERY_EMPLOYERS } from '../src/default-job-boards.js';
import { collect,detectSource,fetchPublic,jsonPostings,limited,postingIdentity,respectWorkdayRobots,smartApplicationKey } from '../src/sources.js';
import { publicUrl,usStatus } from '../src/domain.js';
import { createFillPlan,fieldKey,greenhouseEmbed,pickVeteranOption } from '../src/form-rules.js';
import { atsFixture,atsVariants,fixtureUrls,submitGuard,safetyScript,clientRead } from '../test/fixtures/ats-autofill.mjs';
import { addFillDiagnostics,auditForm,copyTestExtension,expectedRow,inspect,matchFormCoverage,profileOptions,readAddedFields,reportFields,reportSiteValidation,seed,summarizeFields,summarizeSiteValidation } from './autofill-harness.mjs';

import { classifySnapshotFields,mountSnapshotChoices,readSnapshotChoices } from './workday-snapshot.mjs';

export { rpc } from './autofill-harness.mjs';

const {values:flags}=parseArgs({options:{ats:{type:'string'},'per-company':{type:'string',default:'3'},
  companies:{type:'string',default:'10'},'fixtures-only':{type:'boolean'},'live-walls':{type:'boolean'},
  'plan-only':{type:'boolean'},snapshots:{type:'string'},boards:{type:'string'},o:{type:'string',short:'o'}}});
const snapshotDir=flags.snapshots&&resolve(flags.snapshots);
const snapshotCases=[];
if(snapshotDir) {
  if(flags.ats||flags['fixtures-only']||flags['live-walls']||flags['plan-only']||flags.boards) {
    throw new Error('--snapshots runs by itself and accepts -o for the report.');
  }
  for(const name of (await readdir(snapshotDir)).filter(name=>name.endsWith('.html')).sort()) {
    const body=await readFile(join(snapshotDir,name),'utf8');
    const marker=DomUtils.findOne(node=>node.name==='meta'&&node.attribs.name==='meshjob-snapshot',parseDocument(body).children);
    try {
      const {ats,url}=JSON.parse(marker?.attribs.content);
      if(!/^[a-z][a-z0-9-]*$/.test(ats)||!publicUrl(url)) throw new Error('Invalid snapshot origin or ATS.');
      const inlineFrames=new Map();
      const restoreFrames=(html,origin)=>{
        const parsed=parseDocument(html);
        for(const frame of DomUtils.findAll(node=>node.name==='iframe',parsed.children)) {
          const child=URL.parse(frame.attribs['data-meshjob-snapshot-frame']);
          if(!child||child.origin!==origin||child.href===url||inlineFrames.has(child.href)||!frame.attribs.srcdoc) continue;
          inlineFrames.set(child.href,'');
          inlineFrames.set(child.href,restoreFrames(frame.attribs.srcdoc,origin));
          frame.attribs.src=child.href;
          delete frame.attribs.srcdoc;
        }
        return DomUtils.getOuterHTML(parsed);
      };
      snapshotCases.push({ats,url,body:restoreFrames(body,new URL(url).origin),inlineFrames,board:name,fixture:true,snapshot:true});
    } catch(error) {snapshotCases.push({ats:'snapshot',board:name,snapshot:true,error:error.message});}
  }
  if(!snapshotCases.length) throw new Error('No HTML snapshots in '+snapshotDir);
}
const queues=autofillQueues(flags.ats,{fixturesOnly:flags['fixtures-only'],liveWalls:flags['live-walls']},Object.keys(fixtureUrls));
const {providers,fixtures,live,workday}=snapshotDir?{providers:[...new Set(snapshotCases.map(row=>row.ats))],fixtures:[],live:[],workday:[]}:queues;
const companies=Number(flags.companies), perCompany=Number(flags['per-company']);
const offline=!live.length&&!workday.length;
const scratch=process.env.MESHJOB_TEST_ROOT??(snapshotDir&&dirname(snapshotDir));
if(!scratch||![companies,perCompany].every(n=>Number.isSafeInteger(n)&&n>0)||
   flags['plan-only']&&!flags['fixtures-only']) throw new Error('Set MESHJOB_TEST_ROOT and supply valid ATS names and sample sizes. --plan-only requires --fixtures-only.');

checkStorage([resolve(scratch),...(flags.o?[resolve(flags.o)]:[])]);
const run=await mkdtemp(join(resolve(scratch),'autofill-'));
const results=[], discovery=[], stopped=new Map(), lastRead=new Map(), crawlDelay=new Map();
const fixtureCases=fixtures.flatMap(ats=>atsVariants(ats).map(variant=>({...atsFixture(ats,variant),ats,board:'Fixture',fixture:true})));
const challenge=/just a moment|verify (?:that )?you are human|checking your browser|access denied|unusual traffic|security check|captcha/i;
const gated=new Set(['workday','oracle','icims']);
const wall=/^(?:candidate )?(?:sign in|log in|create (?:an )?account|enter your email|verify your email|enter (?:a |the )?verification code)\b/i;
const pageError=/^sorry, an unknown error occurred\b|^page not found\b|application submission is unavailable at this time/i;
const siteHost=url=>new URL(url).hostname;
const stop=(url,reason)=>stopped.set(siteHost(url),reason);
let lastWorkdayRead=0;
async function pace(url,slow) {
  const host=siteHost(url);
  if(isWorkdayHost(host)!==slow) throw new Error('Request is outside its live queue.');
  if(stopped.has(host)) throw new Error('Host stopped: '+stopped.get(host));
  const now=Date.now();
  await delay(Math.max(0,Math.max(10_000,crawlDelay.get(host)??0)-(now-(lastRead.get(host)??0)),
    slow?30_000-(now-lastWorkdayRead):0));
  if(stopped.has(host)) throw new Error('Host stopped: '+stopped.get(host));
  lastRead.set(host,Date.now());
  if(slow) lastWorkdayRead=Date.now();
}
const checked=slow=>async (url,options)=>{
  await pace(url,slow);
  try {
    const response=await fetchPublic(url,options);
    if(response.headers.get('cf-mitigated')==='challenge'||
      /text\/html/i.test(response.headers.get('content-type')??'')&&challenge.test((await response.clone().text()).match(/<title[^>]*>([^<]+)/i)?.[1]??'')) {
      stop(url,'bot challenge');throw new Error('Public listing presented a bot challenge.');
    }
    return response;
  } catch(error) {
    if([403,429].includes(error.status)) stop(url,'HTTP '+error.status);
    throw error;
  }
};
const isIcims=url=>/(^|\.)icims\.com$/i.test(siteHost(url));
const usJob=item=>usStatus(item)==='us'&&(item.countries??[]).every(country=>usStatus({countries:[country]})==='us');
async function icimsJobs(source,checked) {
  const html=await limited(await checked(source.url));
  const structured=jsonPostings(html,source.url);
  const links=new Set();
  function walk(node) {
    if(node.name==='a'&&node.attribs.href) {
      const url=publicUrl(new URL(node.attribs.href,source.url).href);
      if(url?.origin===new URL(source.url).origin&&/^\/jobs\/\d+\/(?:[^/]+\/)?job\/?$/i.test(url.pathname)) {
        url.search='';url.hash='';links.add(url.href);
      }
    }
    node.children?.forEach(walk);
  }
  walk(parseDocument(html));
  const jobs=structured.filter(usJob);
  for(const url of [...links].slice(0,12)) {
    if(jobs.length>=perCompany) break;
    if(jobs.some(job=>job.url===url)) continue;
    jobs.push(...jsonPostings(await limited(await checked(url)),url).filter(usJob));
  }
  return jobs;
}
function applicationUrl(ats,item,source) {
  const url=new URL(item.url);
  if(url.protocol!=='https:'||url.username||url.password||url.port) return null;
  const identity=postingIdentity(url.href);
  if(ats==='icims') return (isIcims(url.href)||source.provider==='jibe'&&url.origin===source.origin)&&/^\/.+\d+/.test(url.pathname) ? url.href : null;
  if(ats==='greenhouse'&&/^\d+$/.test(item.externalId)) return 'https://job-boards.greenhouse.io/'+source.tenant+'/jobs/'+item.externalId;
  if(ats==='smartrecruiters') return identity?.source.provider==='smartrecruiters'?url.href:null;
  if(identity?.source.provider!==ats) return null;
  if(['lever','ashby','workable','workday'].includes(ats)) {
    const ending=ats==='ashby'?'application':'apply';
    if(url.pathname.replace(/\/$/,'').endsWith('/'+ending)) return url.href;
    url.pathname=url.pathname.replace(/\/$/,'').replace(new RegExp('/'+ending+'$'),'')+'/'+ending+(ats==='workable'?'/':'');
  }
  return url.href;
}
async function* liveCases(queue,slow) {
  if(!queue.length) return;
  const read=checked(slow);
  const extra=flags.boards?JSON.parse(await readFile(flags.boards,'utf8')):[];
  const known=JSON.parse(await readFile(new URL('../data/directory.json',import.meta.url),'utf8')).boards.flatMap(({u,n,t})=>{
    if(!n||t.length<perCompany) return [];
    try {return [{...detectSource(u),name:n}];}catch {return [];}
  });
  for(const ats of queue) {
    const candidates=[...extra.map(({url,name})=>{
      if(!publicUrl(url)) throw new Error('Board URLs must be public HTTPS URLs.');
      return isIcims(url)?{url,name,provider:'icims'}:{...detectSource(url),name};
    }),...CATALOG,...DISCOVERY_EMPLOYERS,...known];
    const seenCompanies=new Set(), seenBoards=new Set();
    let covered=0,short=0;
    for(const source of candidates) {
      if(covered>=companies) break;
      if(source.provider!==ats&&!(ats==='icims'&&source.provider==='jibe')) continue;
      const company=source.name?.toLowerCase()??source.tenant;
      const boardKey=source.id??source.url;
      if(seenCompanies.has(company)||seenBoards.has(boardKey)) continue;
      seenBoards.add(boardKey);
      const row={ats,board:source.name,url:source.url};discovery.push(row);
      try {
        const board={...source,permitted:true};
        const robots=await respectWorkdayRobots(board,read);
        if(robots?.crawlDelay) crawlDelay.set(siteHost(source.url),robots.crawlDelay);
        const items=source.provider==='icims'?await icimsJobs(source,read):
          (await collect(board,{fetcher:read,quick:true})).items;
        const jobs=[...new Map(items.filter(usJob).flatMap(item=>{
          const url=applicationUrl(ats,item,source);
          return url?[[url,{ats,board:source.name,url,title:item.title,job:item,robots,slow,
            listedUrl:ats==='greenhouse'?publicUrl(item.url)?.href:undefined}]]:[];
        })).values()].slice(0,perCompany);
        row.usJobs=jobs.length;
        if(jobs.length===perCompany) {
          covered++;seenCompanies.add(company);
          for(const job of jobs) yield job;
        }else short+=jobs.length;
      } catch(error) {row.error=error.message;}
    }
    discovery.push({ats,requestedCompanies:companies,companiesWithFullSample:covered,skippedJobsFromPartialBoards:short});
  }
}
async function* samples() {
  yield* snapshotCases;
  yield* fixtureCases;
  yield* liveCases(live,false);
  yield* liveCases(workday,true);
}

async function record(sample,result) {
  const {body,fields,job,robots,slow,inlineFrames,...info}=sample;
  const row={...info,...result};
  results.push(row);
  await writeFile(join(run,row.ats+'-'+results.length+'.json'),JSON.stringify(row,null,2)+'\n');
}
async function wallOrForm(page,dashboard,sample) {
  if(sample.snapshot) {
    const scanned=await inspect(dashboard,page);
    return scanned.frame&&scanned.view.fields.length?scanned:{status:'no form controls in snapshot'};
  }
  let unavailable=false,scanError,observedForm=false;
  const attempts=sample.ats==='ashby'?25:10;
  for(let attempt=0;attempt<attempts;attempt++) {
    if(stopped.has(siteHost(page.url()))) return {status:'host stopped'};
    const title=await page.title();
    const challengeFrame=sample.ats==='ashby'?
      'iframe[src*="captcha"]:not([src*="/recaptcha/"][src*="/anchor"]):visible':'iframe[src*="captcha"]:visible';
    if(challenge.test(title)||await page.getByRole('heading',{name:challenge}).count()||
      await page.locator(challengeFrame+',[data-captcha-challenge]:visible,#cf-challenge-running:visible').count()) {
      stop(page.url(),'bot challenge');return {status:'host stopped'};
    }
    if(await page.locator('input[type=password]:visible, input[autocomplete=one-time-code]:visible').count()||
      wall.test(title)||await page.getByRole('heading',{name:wall}).count()) return {status:'wall reached'};
    if(sample.ats==='ashby'&&!sample.fixture&&!observedForm) {
      observedForm=await page.locator('input[id="_systemfield_email"]:visible,input[id="_systemfield_name"]:visible').count()>0;
    }
    if(sample.fixture||!gated.has(sample.ats)) {
      const scanned=await inspect(dashboard,page).catch(error=>{scanError=error.message;return null;}), view=scanned?.view;
      if(scanned) scanError=undefined;
      if(view?.challenge) {stop(page.url(),'bot challenge');return {status:'host stopped'};}
      if(view?.login||view?.registration) return {status:'wall reached'};
      if(view?.fields.some(row=>row.type==='file'||fieldKey(row)==='givenName'||fieldKey(row)==='fullName')) return scanned;
    }
    unavailable=await page.getByText(pageError).first().isVisible();
    if(unavailable&&sample.ats!=='ashby') return {status:'application unavailable'};
    await delay(400);
  }
  return {status:unavailable?'application unavailable':scanError?'form inspection failed':
    observedForm?'application rendered but was not recognized by MeshJob':
    !sample.fixture&&gated.has(sample.ats)?'wall not observed':'no public application form',error:scanError};
}
const samePosting=(a,b)=>{
  const identity=url=>{
    const embed=greenhouseEmbed(url);
    return embed?'greenhouse:'+embed.board+'::'+embed.id:postingIdentity(url)?.key??smartApplicationKey(url);
  };
  const key=identity(a);
  return !!key&&key===identity(b);
};
const greenhouseFallback=url=>{
  const posting=postingIdentity(url);
  return posting?.source.provider==='greenhouse'?'https://job-boards.greenhouse.io/embed/job_app?'+
    new URLSearchParams({for:posting.source.tenant,token:posting.externalId}):null;
};
const documentPath=url=>{const target=new URL(url);return target.origin+target.pathname.replace(/\/$/,'');};
async function runBrowser() {
  const dir=join(run,'extension'), profile=join(run,'profile');
  await copyTestExtension(dir);
  // This harness uses a disposable headless browser even when visible or headed mode is set.
  const native=openChrome(process.env.MESHJOB_BROWSER??chromium.executablePath(),profile,{socket:true,visible:false,headless:true,args:[
    '--use-mock-keychain','--disable-sync',...(offline?['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']:[])]});
  let browser;
  try {
    const {id}=await native.send('Extensions.loadUnpacked',{path:dir});
    for(let i=0;!native.socketUrl()&&i<100;i++) await delay(50);
    browser=await chromium.connectOverCDP(native.socketUrl(),{timeout:15000});
    const context=browser.contexts()[0];
    const newPage=()=>backgroundPage(browser,{headless:true});
    // Ashby's application shell rendered in the older sampler's original browser window.
    // Reserve that already-active headless target and keep the dashboard in its own background window.
    const initialPage=context.pages()[0];
    const ashbyPage=live.includes('ashby')?initialPage:null;
    const dashboard=ashbyPage?await newPage():initialPage??await newPage();
    const extension='chrome-extension://'+id;
    let allowedDocument, allowedPosting, fixture, redirect, blocked=[], allowedOperations=[], phase, slow=false;
    const barrier=async route=>{
      const request=route.request(), url=request.url(), target=new URL(url), host=target.hostname;
      if(url.startsWith(extension+'/')) return route.continue();
      if(request.method()!=='GET') {
        const body=allowedDocument&&!fixture&&!stopped.has(host)&&(!isWorkdayHost(host)||slow)?
          readOnlyGraphql(request,new URL(allowedPosting).origin,new URL(allowedDocument).origin):null;
        if(body) {
          const {operationName}=body;
          allowedOperations.push({phase,endpoint:target.origin+target.pathname,operationName});
          console.log('Allowed GraphQL query:',operationName,target.origin+target.pathname);
          try {
            const response=await route.fetch({maxRedirects:0,maxRetries:0,timeout:18000});
            if(response.status()>=300&&response.status()<400) return route.abort();
            return route.fulfill({response});
          } catch {return route.abort();}
        }
        const op=host==='jobs.ashbyhq.com'&&target.pathname==='/api/non-user-graphql'?target.searchParams.get('op'):null;
        blocked.push({phase,at:Date.now(),method:request.method(),endpoint:target.origin+target.pathname,resource:request.resourceType(),
          ...(/^[A-Za-z]\w{0,79}$/.test(op??'')?{operationName:op}:{})});
        return route.abort();
      }
      if(!allowedDocument||target.protocol!=='https:') return route.abort();
      const endpoint=target.pathname.replace(/\/job\/.+?(?=\/apply(?:\/|$))/i,'/job');
      if(/(?:^|[/?=&_-])(?:submit\w*|finali[sz]e|finish|send|confirm)(?:$|[/?=&_-])/i.test(endpoint+target.search)) return route.abort();
      const navigation=request.isNavigationRequest();
      let allowFrame=false;
      if(navigation&&url!==allowedDocument&&(target.origin===new URL(allowedDocument).origin||
        greenhouseEmbed(url)&&samePosting(allowedPosting,url))) {
        try {
          let frame=request.frame().parentFrame();
          while(frame?.parentFrame()) frame=frame.parentFrame();
          allowFrame=frame?.url()===allowedDocument;
        } catch { /* Unattached frames cannot be verified. */ }
      }
      if(navigation&&url!==allowedDocument&&!allowFrame) {
        blocked.push({phase,method:'GET',endpoint:target.origin+target.pathname,resource:'navigation'});
        return route.abort();
      }
      if(fixture) {
        const body=url===fixture.url?fixture.body:fixture.inlineFrames?.get(url);
        return body?route.fulfill({contentType:'text/html',body}):route.abort();
      }
      if(stopped.has(host)||!slow&&isWorkdayHost(host)) return route.abort();
      if(offline) return route.abort();
      // Only our explicit, paced GET calls can navigate. Preserve redirects for the caller to validate first.
      if(navigation) {
        try {
          const response=await route.fetch({maxRedirects:0,maxRetries:0,timeout:18000});
          if(response.status()>=300&&response.status()<400&&response.headers().location) {
            if(allowFrame) return route.abort();
            redirect=response.headers().location;
            return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Posting redirect</title>'});
          }
          return route.fulfill({response});
        } catch {return route.abort();}
      }
      return route.continue();
    };
    const extensionOnly=route=>route.request().url().startsWith(extension+'/')?route.continue():route.abort();
    await dashboard.route('**/*',extensionOnly);
    await context.routeWebSocket('**/*',socket=>socket.close());
    await context.addInitScript(safetyScript,
      {navigation:submitGuard.source,final:finalApplicationAction.source});
    await dashboard.goto(extension+'/dashboard.html');
    await seed(dashboard);
    for await(const sample of samples()) {
      if(sample.error) {
        await record(sample,{status:'invalid snapshot',fields:[]});
        continue;
      }
      blocked=[];allowedOperations=[];phase='load';allowedPosting=sample.url;slow=!!sample.slow;
      fixture=sample.fixture?sample:null;
      const nativeAshby=sample.ats==='ashby'&&!fixture;
      const page=nativeAshby&&ashbyPage?ashbyPage:await newPage();
      let panel;
      if(!nativeAshby) await page.route('**/*',barrier);
      const cdp=await context.newCDPSession(page);
      await cdp.send('Network.setBypassServiceWorker',{bypass:true});
      if(!slow&&!fixture) await cdp.send('Network.setBlockedURLs',{urls:[
        '*://*.myworkdayjobs.com/*','*://myworkdayjobs.com/*','*://*.myworkdaysite.com/*','*://myworkdaysite.com/*'
      ]});
      const screenshot=sample.ats+'-'+(results.length+1)+'.png';
      const redirects=[], browserErrors=[], listeners=[];
      const watch=(name,callback)=>{
        listeners.push([name,callback]);
        page.on(name,callback);
      };
      const recordError=(kind,value)=>{
        if(browserErrors.length<30) browserErrors.push({kind,value});
      };
      if(nativeAshby) {
        // Let Chrome load the application shell and public GraphQL with its own
        // browser transport. Intercept both stages to prevent unchecked redirects.
        cdp.on('Fetch.requestPaused',async event=>{
          const {requestId,request,resourceType,responseStatusCode,responseHeaders,responseErrorReason,redirectedRequestId}=event;
          const send=(method,params={})=>cdp.send('Fetch.'+method,{requestId,...params});
          const fail=()=>send('failRequest',{errorReason:'BlockedByClient'});
          const asset=request.method==='GET'&&['Script','Stylesheet','Image','Font','Media'].includes(resourceType);
          const final=target=>/(?:^|[/?=&_-])(?:submit\w*|finali[sz]e|finish|send|confirm)(?:$|[/?=&_-])/i.test(target.pathname+target.search);
          try {
            const target=new URL(request.url);
            if(responseStatusCode!==undefined||responseErrorReason) {
              const location=responseHeaders?.find(header=>header.name.toLowerCase()==='location')?.value;
              if(responseStatusCode>=300&&responseStatusCode<400&&responseStatusCode!==304) {
                if(!location) return await fail();
                if(asset) {
                  const next=URL.parse(location,request.url);
                  return next?.protocol==='https:'&&!isWorkdayHost(next.hostname)&&!final(next)?
                    await send('continueResponse'):await fail();
                }
                if(resourceType!=='Document') return await fail();
                redirect=location;
                return await send('fulfillRequest',{responseCode:200,responseHeaders:[{name:'content-type',value:'text/html'}]});
              }
              return await send('continueResponse');
            }
            if(redirectedRequestId&&!asset||!allowedDocument||target.protocol!=='https:'||stopped.has(target.hostname)||
              isWorkdayHost(target.hostname)||resourceType==='Document'&&target.href!==allowedDocument) return await fail();
            if(request.method==='POST') {
              const proof=readOnlyGraphql({
                url:()=>request.url,method:()=>request.method,postData:()=>request.postData,
                resourceType:()=>resourceType.toLowerCase(),isNavigationRequest:()=>false,
                headers:()=>Object.fromEntries(Object.entries(request.headers).map(([name,value])=>[name.toLowerCase(),value]))
              },new URL(allowedPosting).origin,new URL(allowedDocument).origin);
              const evidence={phase,method:request.method,endpoint:target.origin+target.pathname,
                operationName:proof?.operationName,resource:resourceType};
              if(!proof) {
                const op=target.searchParams.get('op');
                if(/^[A-Za-z]\w{0,79}$/.test(op??'')) evidence.operationName=op;
                blocked.push(evidence);
                return await fail();
              }
              allowedOperations.push(evidence);
            } else if(!['GET','HEAD','OPTIONS'].includes(request.method)||final(target)) {
              blocked.push({phase,method:request.method,endpoint:target.origin+target.pathname,resource:resourceType});
              return await fail();
            }
            // Inspect redirects before Chromium can replay any request.
            return await send('continueRequest',{interceptResponse:true});
          } catch {await fail().catch(()=>{});}
        });
        await cdp.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
        watch('pageerror',error=>recordError('page',error.message.split('\n')[0]));
        watch('console',message=>{if(message.type()==='error') recordError('console',message.text().slice(0,240));});
        watch('requestfailed',request=>{
          if(['script','document','xhr','fetch'].includes(request.resourceType())) {
            recordError(request.resourceType(),documentPath(request.url())+' '+request.failure()?.errorText);
          }
        });
        watch('response',response=>{
          if(response.status()>=400&&response.request().resourceType()==='script') {
            recordError('script',documentPath(response.url())+' HTTP '+response.status());
          }
        });
      }
      const blockedEvidence=()=>({blockedWrites:blocked.filter(row=>row.method!=='GET').length,blockedRequests:blocked,allowedOperations});
      watch('response',response=>{
        if([403,429].includes(response.status())) stop(response.url(),'HTTP '+response.status());
        if(response.headers()['cf-mitigated']==='challenge') stop(response.url(),'bot challenge');
      });
      try {
        await emulateActivePage(cdp);
        let address=sample.url;
        const visit=async url=>{
          for(let i=0;i<4;i++) {
            if(!fixture) {
              const {pathname,search}=new URL(url);
              sample.robots?.check(pathname+search);
              await pace(url,slow);
            }
            allowedDocument=url;redirect=null;
            const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:22000});
            if(!redirect) return response?.status();
            const next=publicUrl(new URL(redirect,url).href);
            if(next) redirects.push(next.origin+next.pathname);
            if(next&&samePosting(sample.url,next.href)&&
              (next.origin===new URL(sample.url).origin||sample.ats==='greenhouse'&&['job-boards.greenhouse.io','boards.greenhouse.io'].includes(next.hostname))) {
              url=next.href;
            } else if(sample.ats==='greenhouse'&&next&&next.href===sample.listedUrl) {
              // The public board declared this exact employer URL for this posting.
              url=next.href;
            } else if(sample.ats==='greenhouse'&&greenhouseFallback(sample.url)&&url!==greenhouseFallback(sample.url)) {
              url=greenhouseFallback(sample.url);
            } else throw new Error('Posting redirected away from the selected job.');
          }
          throw new Error('Posting did not settle after four redirects.');
        };
        let http=await visit(address);
        address=page.url();
        if(!fixture&&['smartrecruiters','icims','oracle'].includes(sample.ats)&&!stopped.has(siteHost(address))) {
          // Follow only the platform’s canonical GET destination, without interacting with the employer page.
          const link=sample.ats==='smartrecruiters'?'a[href*="/oneclick-ui/company/"][href*="/publication/"]':
            sample.ats==='oracle'?'a[href*="/apply"]':'a[href*="/apply"],a.iCIMS_ApplyOnline[href],a[href*="/login"][href*="job="]';
          const links=page.locator(link);
          await links.first().waitFor({state:'attached',timeout:2500}).catch(()=>{});
          const target=(await links.evaluateAll(nodes=>nodes.map(node=>node.href))).map(publicUrl).find(url=>{
            if(!url||url.origin!==new URL(address).origin||url.href===address) return false;
            if(sample.ats==='oracle') return samePosting(sample.url,url.href);
            if(sample.ats==='smartrecruiters') return smartApplicationKey(url.href)?.startsWith('smartrecruiters:'+postingIdentity(sample.url)?.source.tenant.toLowerCase()+':publication:');
            const id=/^\/jobs\/(\d+)(?:\/|$)/i.exec(new URL(sample.url).pathname)?.[1];
            return !!id&&(url.pathname.startsWith('/jobs/'+id+'/')||url.searchParams.get('job')===id);
          });
          if(target) {http=await visit(target.href);address=page.url();}
        }
        if(sample.snapshot) {
          if(sample.ats==='workday') for(const frame of page.frames()) {
            const html=frame===page.mainFrame()?sample.body:sample.inlineFrames.get(frame.url());
            await frame.evaluate(mountSnapshotChoices,html?readSnapshotChoices(html):[]);
          }
          await page.evaluate(()=>{
            const roots=[document];
            for(const root of roots) {
              for(const node of root.querySelectorAll('*')) {
                if(node.shadowRoot) roots.push(node.shadowRoot);
                if(node.localName==='iframe'&&node.contentDocument) roots.push(node.contentDocument);
                if(node.hasAttribute('data-meshjob-snapshot-owned')) {
                  if(node.localName==='select') node.selectedIndex=-1;
                  else if(['checkbox','radio'].includes(node.type)) node.checked=false;
                  else if(['input','textarea'].includes(node.localName)&&node.type!=='file') {
                    node.value='';
                    node.closest('[data-automation-id=multiSelectContainer]')?.querySelectorAll('[data-automation-id=selectedItem]').forEach(token=>token.remove());
                  } else if(node.matches('button[aria-haspopup=listbox]')) {
                    node.textContent='Select One';
                    node.removeAttribute('aria-valuetext');
                    node.removeAttribute('data-selected-value');
                    node.value='';
                  }
                }
                if(node.hasAttribute('data-meshjob-snapshot-unselected')) node.selectedIndex=-1;
                if(node.hasAttribute('data-meshjob-snapshot-indeterminate')) node.indeterminate=true;
              }
            }
          });
        }
        let coverage;
        let scanned=documentPath(page.url())!==documentPath(allowedDocument)?{status:'posting changed in browser'}:
          await wallOrForm(page,dashboard,sample);
        if(!['host stopped','wall reached','posting changed in browser'].includes(scanned.status)) {
          let before=await auditForm(page,{sweep:!sample.snapshot,scanned,rows:scanned.view?.fields});
          const current=fixture||!gated.has(sample.ats)?await inspect(dashboard,page,scanned.tabId).catch(()=>null):null;
          if(current?.view.fields.length&&current.frame&&!current.view.challenge&&!current.view.login&&!current.view.registration&&
            (scanned.view||current.view.fields.some(row=>row.type==='file'||['givenName','fullName'].includes(fieldKey(row))))) {
            if(current.frame!==scanned.frame) before=await auditForm(page,{scanned:current,rows:current.view.fields});
            scanned=current;
          }
          coverage={before:matchFormCoverage(before,scanned.view?.fields??[])};
        }
        if(scanned.view&&documentPath(page.url())!==documentPath(allowedDocument)) {
          scanned.view=null;scanned.status='posting changed in browser';
        }
        let status=scanned.status;
        let fields=[], fillFeedback,readback;
        if(scanned.view) {
          const job=sample.job??scanned.view.job;
          const rows=scanned.view.fields.map(row=>({...expectedRow(row,job,false,scanned.view.fields),untouched:row.filled&&!row.meshJobOwned}));
          panel=await newPage();
          await panel.route('**/*',extensionOnly);
          await panel.goto(extension+'/panel.html#autofill-tab-'+scanned.tabId);
          const button=panel.getByRole('button',{name:/^(Autofill|Fill this page)$/}).and(panel.locator('button:enabled'));
          await button.waitFor({timeout:12000});
          let snapshot,fillFinished=false;
          if(!stopped.has(siteHost(address))) {
            await panel.locator('#toast').evaluate(node=>{node.hidden=true;}).catch(()=>{});
            // Use the inspected frame and keep a snapshot if the page replaces the form during fill.
            await scanned.frame?.evaluate(clientRead,{rows,watch:true,workday:sample.ats==='workday'}).catch(()=>{});
            phase='fill';
            const toast=panel.locator('#toast:visible').first();
            const fillError=await button.evaluate(node=>{
              if(!node.disabled) node.click();
            }).then(()=>toast.waitFor({timeout:sample.snapshot?90000:25000})).catch(error=>error.message.split('\n')[0]);
            fillFinished=!fillError;
            if(fixture&&!sample.snapshot) await delay(1800);
            phase='readback';
            snapshot=await scanned.frame?.evaluate(()=>globalThis.meshJobAutofillReadback?.()).catch(()=>null);
            fillFeedback=fillError??await toast.innerText({timeout:1000}).catch(()=>undefined);
            if(fillFeedback==='Paused for verification.') {
              stop(page.url(),'bot challenge');
              status='host stopped';
            }
          } else {
            status='host stopped';
          }
          const {values=[],baseline=[],filesSelected=[],controls=[],...timing}=snapshot??{source:'unavailable'};
          readback={...timing,frameUrl:scanned.frame?.url(),errorView:await page.getByText(pageError).first().isVisible().catch(()=>false)};
          if(readback.source==='unavailable') status??='form unavailable at readback';
          if(readback.source==='before form loss') status??='measured before form loss';
          if(readback.source==='mounted') await readAddedFields(dashboard,page,scanned,rows,values,job);
          const blockedUpload=filesSelected.length>0&&blocked.some(request=>
            request.phase==='fill'&&request.method!=='GET'&&/upload|resume|attachment|file/i.test(request.endpoint));
          fields=reportFields(rows,values,{baseline,blockedUpload,controls,lostForm:readback.source==='before form loss'});
          if(fillFinished&&status!=='host stopped'&&readback.source==='mounted'&&
            !stopped.has(siteHost(address))&&!stopped.has(siteHost(scanned.frame.url()))) {
            const siteCheck=fields.flatMap((field,index)=>field.value&&
              (field.expected||!rows[index].untouched&&field.value!==baseline[index])?[index]:[]);
            const site=await scanned.frame.evaluate(clientRead,{rows,siteCheck,workday:sample.ats==='workday'}).catch(()=>null);
            if(site?.validation.length) {
              readback.formValidity=site.formValidity;
              fields.forEach((field,index)=>{
                const result=site.validation[index];
                if(result||siteCheck.includes(index)) field.siteValidation=reportSiteValidation(field,rows[index],result);
              });
            } else readback.validationUnavailable=true;
          }
          const diagnostics=await panel.locator('#app').getAttribute('data-autofill-results',{timeout:1000}).catch(()=>null);
          addFillDiagnostics(fields,rows,diagnostics?JSON.parse(diagnostics):null);
          if(coverage) {
            const after=await auditForm(page,{scanned,rows});
            coverage.after=after;
          }
          for(const [index,control] of controls.entries()) if(control&&fields[index]) fields[index].control=control;
          if(sample.snapshot) classifySnapshotFields(fields,rows,{ats:sample.ats,feedback:fillFeedback});
          scanned.filesSelected=filesSelected;
          if(fixture&&!sample.snapshot&&await page.locator('#manual').inputValue()!=='Manual edit') throw new Error('Manual edit was overwritten.');
        }
        if(!sample.snapshot) await page.screenshot({path:join(run,screenshot),fullPage:true,timeout:8000});
        await record(sample,{status:status??'measured',error:scanned.error,http,finalUrl:page.url(),...blockedEvidence(),redirects,screenshot:sample.snapshot?undefined:screenshot,browserErrors:browserErrors.length?browserErrors:undefined,fillFeedback,readback,filesSelected:scanned.filesSelected,fields,coverage});
      } catch(error) {
        if(!sample.snapshot) await page.screenshot({path:join(run,screenshot),fullPage:true,timeout:4000}).catch(()=>{});
        await record(sample,{status:stopped.has(siteHost(sample.url))?'host stopped':'error',error:error.message.split('\n')[0],...blockedEvidence(),redirects,screenshot:sample.snapshot?undefined:screenshot,browserErrors:browserErrors.length?browserErrors:undefined});
      } finally {
        await panel?.close().catch(()=>{});
        allowedDocument=null;
        if(page===ashbyPage) {
          await page.goto('about:blank',{waitUntil:'commit',timeout:5000}).catch(()=>{});
          await cdp.send('Fetch.disable').catch(()=>{});
          await cdp.detach().catch(()=>{});
          for(const [name,callback] of listeners) page.off(name,callback);
        } else await page.close();
      }
    }
  } finally {
    await native.close();
    await browser?.close().catch(()=>{});
    await rm(profile,{recursive:true,force:true,maxRetries:3});
  }
}
let error;
try {
  if(flags['plan-only']) {
    for(const sample of fixtureCases) {
      const plan=createFillPlan(sample.fields,profileOptions);
      const values=sample.fields.map(row=>{
        const entry=plan.find(entry=>entry.id===row.id);
        if(entry?.veteran) return row.options[pickVeteranOption(row.options,entry.veteran)];
        return entry?.file?.name??entry?.value??'';
      });
      await record(sample,{status:'planned',fields:reportFields(sample.fields,values)});
    }
  } else await runBrowser();
} catch(cause) {error=cause.message;process.exitCode=1;}
if(flags['fixtures-only']&&!flags['plan-only']&&!error) {
  const failed=results.filter(row=>row.status!=='measured'||!row.fields?.some(field=>field.expectedKey==='email'&&field.state==='filled'));
  if(failed.length) {
    error=`${failed.length} of ${fixtureCases.length} fixtures failed to measure a filled email. See the per-job JSON.`;
    process.exitCode=1;
  }
}
const summary=providers.map(ats=>{
  const jobs=results.filter(row=>row.ats===ats);
  const fields=jobs.flatMap(row=>row.fields??[]);
  return {ats,jobs:jobs.length,measured:jobs.filter(row=>['measured','measured before form loss','planned'].includes(row.status)&&row.fields?.length).length,
    ...summarizeFields(fields),...summarizeSiteValidation(fields)};
});
const report={mode:flags['plan-only']?'planner only':snapshotDir?'offline snapshot replay':offline?'offline browser':'live',error,summary,discovery,stopped:Object.fromEntries(stopped)};
await writeFile(join(run,'summary.json'),JSON.stringify(report,null,2)+'\n');
const liveDataColumn=snapshotDir?' Needs live data |':'';
const table=['| ATS | Jobs | Measured | With profile | Filled | Missed | Wrong | Unmeasured |'+liveDataColumn+' Fallback | Top misses | Accepted / planned | Site issues |',
  '|---|---:|---:|---:|---:|---:|---:|---:|'+(snapshotDir?'---:|':'')+'---:|---|---:|---|',
  ...summary.map(row=>'| '+[row.ats,row.jobs,row.measured,row.withProfile,row.filled,row.missed,row.wrong,row.unmeasured,...(snapshotDir?[row.needsLiveData]:[]),row.fallback,row.topMisses.join(', '),
    (row.accepted??'—')+' / '+row.planned,row.siteIssues.map(issue=>issue.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('|','\\|')).join('<br>')].join(' | ')+' |')].join('\n');
const markdown='# Autofill '+report.mode+'\n\n'+(error?error+'\n\n':'')+table+'\n';
await writeFile(flags.o??join(run,'summary.md'),markdown);
console.log(flags.o?run:run+'\n'+markdown);
