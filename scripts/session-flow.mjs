import { setTimeout as delay } from 'node:timers/promises';
import { blockWorkdayRequest,finalApplicationAction,guardWorkdayForm,intermediateAction,isWorkdayApplication,isWorkdayHost,workdayBodyHint,workdayNavigation } from './live-autofill-policy.mjs';
import { greenhouseEmbed } from '../src/form-rules.js';
import { postingIdentity,smartApplicationKey } from '../src/sources.js';

// One real application uses about 120-150 page requests per tenant; actions stay 10 s apart and a 429 stops the host.
export const workdayFlowLimits={run:400,host:150,actionSpacingMs:10000};
export const workdayRunExhausted='Workday run request budget exhausted';
export const workdayTelemetry=path=>path.includes('/diagnostics/log/');
export const flowTabKey=address=>{const {origin,pathname}=new URL(address);return origin+pathname;};

function workdayErrorEvidence(body) {
  const references=[...new Set(body.match(/\bVPS\|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi)??[])];
  const kind=/access.{0,25}restrict|access denied|forbidden/i.test(body)?'access':
    /csrf|xsrf|invalid.{0,25}session|session.{0,25}expir/i.test(body)?'session':
      /number length does not match|enter a phone number in the valid format/i.test(body)?'phone validation':
        /email address.{0,35}invalid/i.test(body)?'email validation':undefined;
  return {kind,references:references.length?references.slice(0,10):undefined};
}

export const flowUpdateMarker='flow-update.json';
const minute=60_000;
// Actions are already 10 s apart and capped per host; rounds only need a short gap.
const roundSpacing=2*minute;

export function flowScheduler({now=Date.now, marker, state, resume=false}={}) {
  const hosts=new Map(state?.hosts);
  let previousRequests=new Map(state?.previousRequests);
  let first=resume?(state?.first??true):true, lastWorkday=state?.lastWorkday??-Infinity;
  if(resume&&state) marker=state.marker;
  return {
    cooling(host) {return (hosts.get(host)?.until??0)>now();},
    recovering(host) {return hosts.has(host)&&hosts.get(host).until<=now();},
    rateLimit(host) {
      const state=hosts.get(host);
      if(state?.until>now()) return state.until;
      const until=now()+(state?120:60)*minute;
      hosts.set(host,{until,pending:true});
      return until;
    },
    complete(host) {
      const state=hosts.get(host);
      if(state) state.pending=false;
    },
    ready(build) {
      return now()-lastWorkday>=roundSpacing&&(first||build!==marker||
        [...hosts.values()].some(state=>state.pending&&state.until<=now()));
    },
    begin(build) {
      first=false;
      marker=build;
      for(const state of hosts.values()) if(state.until<=now()) state.pending=false;
    },
    startWorkday() {lastWorkday=now();},
    orderTabs(tabs) {
      const history=tab=>tab.provider==='workday'?previousRequests.get(tab.key):undefined;
      const workday=tabs.filter(tab=>tab.provider==='workday').sort((a,b)=>
        Number(!!history(b)?.starved)-Number(!!history(a)?.starved)||
        (history(a)?.count??0)-(history(b)?.count??0));
      let index=0;
      return tabs.map(tab=>tab.provider==='workday'?workday[index++]:tab);
    },
    finishRound(requests) {previousRequests=new Map(requests);},
    snapshot() {return {first,marker,lastWorkday:Number.isFinite(lastWorkday)?lastWorkday:null,hosts:[...hosts],
      previousRequests:[...previousRequests]};}
  };
}

export async function runFlowTabs(tabs,{signal,run,failed,finish}) {
  const results=[];
  for(const tab of tabs) {
    if(signal?.aborted) break;
    let rows;
    try {rows=await run(tab);}
    catch(error) {rows=await failed(tab,error);}
    results.push(...rows);
    await finish(tab,rows);
  }
  return results;
}

export function workdayFlowBudget(limits=workdayFlowLimits,{cooling=()=>false,onRateLimit=()=>{},stopOnForbidden=false,signal}={}) {
  const counts=new Map(), tabs=new Map(), actions=new Map(), limited=new Map(), forbidden=new Set(), controllers=new Map();
  let total=0;
  const stopReason=(host,passive=false)=>limited.has(host)||cooling(host)?'Host cooling down after rate limit':
    forbidden.has(host)?'Workday returned HTTP 403':signal?.aborted?'Interrupted':
      passive?null:total>=limits.run?workdayRunExhausted:
        (counts.get(host)??0)>=limits.host?'Workday host request budget exhausted':null;
  const actionDelay=(host,now)=>Math.max(0,(actions.get(host)??-Infinity)+limits.actionSpacingMs-now);
  const hostSignal=host=>{
    if(!controllers.has(host)) controllers.set(host,new AbortController());
    const local=controllers.get(host).signal;
    return signal?AbortSignal.any([local,signal]):local;
  };
  const startAction=(host,now=performance.now())=>{
    if(stopReason(host)||actionDelay(host,now)) return false;
    actions.set(host,now);
    return true;
  };
  return {
    get total() {return total;},
    get rateLimits() {return [...limited.values()];},
    hostSignal,stopReason,
    requestsFor(tab) {return tabs.get(tab)??0;},
    admit(host,tab) {
      if(stopReason(host)) return false;
      total++;
      counts.set(host,(counts.get(host)??0)+1);
      if(tab!==undefined) tabs.set(tab,(tabs.get(tab)??0)+1);
      return true;
    },
    observe(evidence) {
      const {host,status}=evidence;
      if(status===403&&stopOnForbidden&&!forbidden.has(host)) {
        forbidden.add(host);
        hostSignal(host);
        controllers.get(host).abort(new Error('Workday returned HTTP 403'));
      }
      if(status!==429||limited.has(host)) return;
      const receivedAt=Date.now(), until=onRateLimit(host);
      limited.set(host,{...evidence,receivedAt,until});
      hostSignal(host);
      controllers.get(host).abort(new Error('Host cooling down after rate limit'));
    },
    startAction,
    async pace(host,valid=()=>true) {
      while(valid()&&!stopReason(host)) {
        if(startAction(host)) return true;
        try {
          await delay(Math.max(1,Math.ceil(actionDelay(host,performance.now()))),undefined,{signal:hostSignal(host)});
        } catch(error) {
          if(!hostSignal(host).aborted) throw error;
        }
      }
      return false;
    }
  };
}

// Pause at both stages so the policy can inspect requests and reject redirects while
// Chromium retains its own cookies, headers, body and connection for approved traffic.
export function workdayFlowInterceptor(cdp,{tab,application,phase,budget,record}) {
  const origin=new URL(application).origin, pending=new Map();
  let reloadAdmitted=false;
  return async ({requestId,request,resourceType,redirectedRequestId,responseStatusCode,responseErrorReason,responseHeaders})=>{
    const {method,url,postData,hasPostData,postDataEntries}=request;
    const target=new URL(url);
    const metered=isWorkdayHost(target.hostname);
    const fail=()=>cdp.send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'});
    let evidence;
    try {
      if(responseStatusCode!==undefined||responseErrorReason) {
        evidence=pending.get(requestId);
        pending.delete(requestId);
        if(evidence) {
          evidence.status=responseStatusCode;
          if(responseErrorReason) evidence.transportFailure=true;
          if(metered) budget.observe(evidence);
          if(target.origin===origin&&responseStatusCode>=400&&responseStatusCode!==429&&/\/(?:jobapplication|package|values)\//i.test(target.pathname)&&
            responseHeaders?.some(({name,value})=>name.toLowerCase()==='content-type'&&/^application\/(?:[^;]+\+)?json\b/i.test(value))) {
            const response=await cdp.send('Fetch.getResponseBody',{requestId}).catch(()=>null);
            if(response?.body) {
              const body=response.base64Encoded?Buffer.from(response.body,'base64').toString('utf8'):response.body;
              evidence.responseError=workdayErrorEvidence(body);
            }
          }
        }
        // Page assets such as Workday's shared-vendors.min.js redirect to a CDN; blocking
        // those leaves a blank app, so only navigations and writes stop at a redirect.
        if(responseStatusCode>=300&&responseStatusCode<400&&responseStatusCode!==304&&(resourceType==='Document'||method!=='GET')) {
          if(evidence) evidence.redirectBlocked=true;
          return await fail();
        }
        return await cdp.send('Fetch.continueResponse',{requestId});
      }
      const headers=Object.fromEntries(Object.entries(request.headers).map(([name,value])=>[name.toLowerCase(),value]));
      const body=postDataEntries?.length&&postDataEntries.every(entry=>entry.bytes!==undefined)?
        Buffer.concat(postDataEntries.map(entry=>Buffer.from(entry.bytes,'base64'))).toString('utf8'):postData;
      const navigation=resourceType==='Document', currentPhase=phase();
      const passive=!navigation&&workdayTelemetry(target.pathname);
      const blocked=redirectedRequestId&&(navigation||method!=='GET')||hasPostData&&body===undefined||
        navigation&&target.origin!==origin||
        currentPhase==='reload'&&navigation&&reloadAdmitted||
        (currentPhase==='validate'&&blockWorkdayRequest({method,url,body,navigation,headers,active:true}))||
        blockFlowRequest({provider:'workday',origin,application,phase:currentPhase==='validate'?'fill':currentPhase,method,url,body,navigation,headers});
      let reason=blocked?'Request policy':metered&&budget.stopReason(target.hostname,passive);
      if(!reason&&metered&&navigation) {
        const current=()=>phase()===currentPhase&&(currentPhase!=='reload'||!reloadAdmitted);
        if(!await budget.pace(target.hostname,current)||!current()) {
          reason=budget.stopReason(target.hostname)??'Navigation no longer authorized';
        }
      }
      if(!reason&&metered&&!passive&&!budget.admit(target.hostname,tab)) reason=budget.stopReason(target.hostname);
      evidence={tab,host:target.hostname,method,endpoint:target.pathname,
        bodyHint:workdayBodyHint(body,headers['content-type']),phase:currentPhase,at:Date.now()};
      if(reason) evidence.blockedReason=reason;
      record(evidence);
      if(reason) return await fail();
      if(currentPhase==='reload'&&navigation) reloadAdmitted=true;
      pending.set(requestId,evidence);
      await cdp.send('Fetch.continueRequest',{requestId,interceptResponse:true});
    } catch {
      pending.delete(requestId);
      if(evidence) evidence.transportFailure=true;
      await fail().catch(()=>{});
    }
  };
}

export const singlePageFlow=new Set(['ashby','greenhouse','lever','smartrecruiters','workable']);

export function flowProvider(address) {
  const url=URL.parse(address);
  if(!url||url.protocol!=='https:'||url.port||url.username||url.password) return null;
  if(isWorkdayApplication(address,true)) return 'workday';
  if(smartApplicationKey(address)||url.hostname==='jobs.smartrecruiters.com'&&postingIdentity(address)) return 'smartrecruiters';
  const identity=postingIdentity(address);
  if(greenhouseEmbed(address)) return 'greenhouse';
  const ats=identity?.source.provider;
  if(ats==='greenhouse'||
    ats==='ashby'&&/\/application\/?$/i.test(url.pathname)||
    ['lever','workable'].includes(ats)&&/\/apply\/?$/i.test(url.pathname)) return ats;
  if(identity?.source.provider==='oracle') return 'oracle';
  if(/\.icims\.com$/i.test(url.hostname)||['jibe','atlassian'].includes(identity?.source.provider)) return 'icims';
  return null;
}

export function applicationDestination(address,links,provider) {
  const posting=new URL(address);
  const identity=postingIdentity(address);
  const jobId=/\/jobs\/(\d+)(?:\/|$)/i.exec(posting.pathname)?.[1]??identity?.externalId;
  const destinations=links.filter(link=>{
    const target=URL.parse(link);
    if(!target||target.href===address||flowProvider(target.href)!==provider||
      blockFlowRequest({method:'GET',url:target.href,phase:'advance',navigation:true})) return false;
    if(provider==='smartrecruiters') return target.origin===posting.origin&&identity&&
      smartApplicationKey(target.href)?.startsWith('smartrecruiters:'+identity.source.tenant.toLowerCase()+':publication:');
    if(provider==='oracle') return target.origin===posting.origin&&/\/apply(?:\/|$)/i.test(target.pathname)&&
      identity&&postingIdentity(target.href)?.key===identity.key;
    return provider==='icims'&&jobId&&(target.origin===posting.origin||/\.icims\.com$/i.test(target.hostname))&&
      (/\/(?:apply|login)(?:\/|$)/i.test(target.pathname)||target.searchParams.get('mode')==='apply')&&
      (target.pathname.startsWith('/jobs/'+jobId+'/')||target.searchParams.get('job')===jobId);
  });
  const unique=[...new Set(destinations)];
  return unique.length===1?unique[0]:null;
}

const actionWords=text=>text.replace(/([a-z\d])([A-Z])/g,'$1 $2').replace(/[_%/-]+/g,' ');
const requestFinal=/\b(?:submit\w*|commit\w*|finali[sz]\w*|finish(?:application)?|send(?:application)?|confirm(?:application)?|applynow|completeapplication)\b|\b(?:apply now|complete (?:job )?application|application (?:complete|submission))\b/i;
const decode=text=>{try {return decodeURIComponent(text);} catch {return text;}};
const workdayAttachment=/^\/wday\/calypso\/cxs\/common\/([\w-]+)\/attachments$/i;
const workdayBootstrap=/^\/wday\/cxs\/([\w-]+)\/jobpostings\/([^/]+)\/jobapplications\/?$/i;
const stepWrite=/\/(?:save(?:-?draft|-?and-?continue)?|next(?:-?step)?|continue|drafts?|sections?|steps?)(?:\/[\w-]+)?\/?$/i;
export function blockFlowRequest({provider,origin,application,phase,method,url,body='',navigation,headers={}}) {
  const target=new URL(url);
  const path=decode(target.pathname);
  // Role slugs can contain words such as "Send". Treat the suffix after the job as the action.
  const endpoint=path.replace(/\/job\/.+?(?=\/apply(?:\/|$))/i,'/job');
  const actions=[];
  const collect=value=>{
    if(!value||typeof value!=='object') return;
    for(const [key,entry] of Object.entries(value)) {
      if(/^(?:submit\w*|commit|finali[sz]e|isSubmitted|isFinal|submission)$/i.test(key)&&entry!==false&&entry!==null&&entry!=='false') actions.push(key);
      if(/^(?:action|operation|operationName|intent|command|event|status|step)$/i.test(key)&&typeof entry==='string') actions.push(entry);
      if(typeof entry==='object') collect(entry);
    }
  };
  if(body?.length) {
    try {collect(JSON.parse(body));}
    catch {
      if(/^application\/x-www-form-urlencoded\b/i.test(headers['content-type']??'')) collect(Object.fromEntries(new URLSearchParams(body)));
      if(/multipart\/form-data/i.test(headers['content-type']??'')) {
        for(const [,name,value] of body.matchAll(/name="([^"]+)"[^\r\n]*\r?\n\r?\n([^\r\n]*)/g)) collect({[name]:value});
      }
    }
  }
  if(requestFinal.test(actionWords([endpoint,decode(target.search),...actions].join(' ')))||
    Object.keys(headers).some(key=>/method-override|override-method|^x-http-method$/i.test(key))) return true;
  if(provider==='workday'&&phase==='reload') {
    if(navigation) return method!=='GET'||target.href!==application?.split('#')[0]||!isWorkdayApplication(application,true);
    // The reloaded document can initialize its fields before DOMContentLoaded.
    phase='fill';
  }
  if(['GET','HEAD','OPTIONS'].includes(method)) return navigation&&phase!=='advance'&&phase!=='open';
  if(target.origin!==origin||!['POST','PUT','PATCH'].includes(method)||phase==='review') return true;
  if(provider==='workday') {
    const attachment=workdayAttachment.exec(path);
    if(attachment) {
      const tenant=target.hostname.endsWith('.myworkdaysite.com')?
        application&&/\/recruiting\/([^/]+)/i.exec(new URL(application).pathname)?.[1]:target.hostname.split('.')[0];
      return !(phase==='fill'&&method==='POST'&&!navigation&&!target.search&&target.protocol==='https:'&&
        isWorkdayHost(target.hostname)&&attachment[1]===tenant&&body&&
        /^multipart\/form-data\s*;\s*boundary=\S+/i.test(headers['content-type']??''));
    }
    const bootstrap=workdayBootstrap.exec(path);
    if(bootstrap) {
      // Workday initializes the selected posting's draft with an empty JSON object.
      const page=application&&new URL(application);
      const slug=page&&/\/job\/(?:.*\/)?([^/]+)\/apply(?:\/|$)/i.exec(decode(page.pathname))?.[1];
      const tenant=target.hostname.endsWith('.myworkdaysite.com')?
        page&&/\/recruiting\/([^/]+)/i.exec(page.pathname)?.[1]:target.hostname.split('.')[0];
      return !(['fill','open'].includes(phase)&&!navigation&&method==='POST'&&!target.search&&page?.origin===origin&&
        bootstrap[1]===tenant&&bootstrap[2]===slug&&/^\{\s*\}$/.test(body?.trim())&&
        /^application\/json\b/i.test(headers['content-type']??''));
    }
    // Workday keeps a draft that every step reads and writes (questionnaires, initialize,
    // telemetry). An allowlist kept breaking new steps, so same-tenant background writes
    // pass while filling or advancing; final-submit words and the Review step stay blocked.
    return navigation||!['fill','open','advance'].includes(phase);
  }
  if(provider==='smartrecruiters'||phase!=='advance') return true;
  return !stepWrite.test(path);
}

export const flowGuard={navigation:workdayNavigation.source,final:finalApplicationAction.source,intermediate:intermediateAction.source};
export async function guardFrame(frame) {
  if(await frame.evaluate(()=>typeof globalThis.meshJobAdvance==='function')) return;
  await frame.evaluate(guardWorkdayForm,flowGuard);
}

// This runs in the application document. Re-read the controls in the same task as the click.
export function flowPage({provider,advance=false,previous,final,intermediate}) {
  const roots=[document];
  for(const root of roots) for(const node of root.querySelectorAll('*')) if(node.shadowRoot) roots.push(node.shadowRoot);
  const all=selector=>roots.flatMap(root=>[...root.querySelectorAll(selector)]);
  const visible=node=>node.getClientRects().length>0&&getComputedStyle(node).visibility==='visible';
  const tidy=text=>String(text??'').trim().replace(/\s+/g,' ');
  const unique=list=>[...new Set(list.filter(Boolean))];
  const text=node=>tidy(node.innerText||node.textContent);
  const current=all('[data-automation-id="progressBarActiveStep"],[aria-current="step"],[role=tab][aria-selected=true],.iCIMS_Steps_Active,.oj-train-step-list-item.oj-selected')
    .filter(visible).map(node=>node.getAttribute?.('aria-label')||text(node));
  const headings=all('[data-automation-id="pageHeaderTitle"],[data-automation-id="adventureTitle"],h1,h2,h3,h4,h5,h6,legend,[role=heading]').filter(visible).map(text);
  const known=/^(?:my information|my experience|(?:job )?application questions(?:\s+\d+(?: of \d+)?)?|voluntary disclosures?|self[ -]identif\w*|review(?: and submit)?|contact (?:info(?:rmation)?|details)|(?:(?:work|professional) )?experience(?: and education)?|questions|disclosures?|e[ -]?sign(?:ature)?|profile(?: information)?|candidate (?:profile|information)|job[- ]specific questions|application (?:information|profile)|personal information|education|attachments|supplemental questions|additional information|employment history|resume|résumé|diversity|equal employment opportunity|terms(?: and conditions)?|acknowledg(?:e)?ments?)$/i;
  const single=['ashby','greenhouse','lever','workable'].includes(provider)||
    provider==='smartrecruiters'&&/\/oneclick-ui\/company\/[^/]+\/publication\/[^/?#]+/i.test(location.href);
  const step=unique([...current,...headings].map(value=>value.replace(/^(?:current )?step \d+(?: of \d+)?[\s:.-]*/i,''))).find(title=>known.test(title))||
    (single?'Application':undefined);
  const stepKey=step&&JSON.stringify([step,current]);
  const controls=all('button,[role=button],input[type=submit],input[type=button],a[href]').filter(visible);
  const labelled=node=>tidy(node.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>node.getRootNode().getElementById(id)?.textContent).join(' '));
  const label=node=>tidy(node.innerText)||tidy(node.value)||tidy(node.getAttribute('aria-label'))||labelled(node);
  const isFinal=new RegExp(final,'i'), isNext=new RegExp(intermediate,'i');
  const ids=node=>[node.getAttribute('data-automation-id'),node.getAttribute('data-testid'),node.id,node.getAttribute('aria-label'),node.title]
    .filter(Boolean).join(' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ');
  const finalButtons=controls.filter(node=>[label(node),labelled(node),node.getAttribute('aria-label')].some(value=>isFinal.test(value??''))||
    /\b(?:submit|finalize|finish|confirm|send)\b/i.test(ids(node)));
  // A long single page (Oracle) shows Submit beside editable fields: that is a form to fill, not Review.
  const editable=all('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=file]),textarea,select,[role=combobox]')
    .some(node=>visible(node)&&!node.matches(':disabled,[readonly],[aria-disabled=true],[aria-readonly=true]'));
  const onePage=!single&&provider!=='smartrecruiters'&&provider!=='workday'&&editable&&
    finalButtons.some(node=>/^(?:submit\b|finish\b|send\b)/i.test(label(node)));
  const review=!onePage&&(/^(?:review\b|e[ -]?sign(?:ature)?\b)/i.test(step??'')||headings.some(title=>/^(?:review (?:your )?application|application review|e[ -]?signature)\b/i.test(title))||
    /(?:^|[/?#])(?:review|e-?signature)(?:[/?#]|$)/i.test(location.href)||
    !single&&provider!=='smartrecruiters'&&finalButtons.some(node=>/^(?:submit\b|finish\b|send\b|confirm\b)/i.test(label(node))||
      /(?:review|bottom navigation).*submit|submit.*application/i.test(ids(node))));
  const wall=headings.find(title=>/^(?:(?:candidate )?(?:sign in|log[ -]?in)|create (?:an |your )?account|(?:enter|verify) your email|enter (?:a |the )?verification code|access denied|just a moment|verify (?:that )?you are human)\b/i.test(title))||
    (all('input[type=password],input[autocomplete=one-time-code]').some(visible)?'Sign-in or verification required':null);
  const rateLimitTitle=/^(?:too many requests|(?:request )?rate limit(?: exceeded)?|(?:http (?:error )?)?429)(?:[ .:!]|$)|^you (?:have |are )?(?:made |making |sent |sending )too many requests/i;
  const rateLimited=provider==='workday'&&(headings.some(title=>rateLimitTitle.test(title))||
    all('title,h1,h2,div,p,strong,span,[role=alert]').some(node=>!node.children?.length&&
      rateLimitTitle.test(tidy(node.textContent))&&(node.tagName==='TITLE'||visible(node))));
  const failureTitle=/^(?:something went wrong|too many requests|page not found|application unavailable)[.!]?$/i;
  const errorTitle=provider==='workday'&&all('div,p,strong,span,[role=alert]').find(node=>
    !node.children?.length&&failureTitle.test(tidy(node.textContent))&&visible(node));
  const restriction=/^access is temporarily restricted[.!]?$/i;
  const smartRestriction=provider==='smartrecruiters'&&all('h1,h2,h3,[role=heading],p,div,span')
    .find(node=>!node.children?.length&&restriction.test(text(node))&&visible(node));
  const failure=(smartRestriction?text(smartRestriction):undefined)||
    headings.find(title=>/^(?:something went wrong|too many requests|page not found|application unavailable)\b/i.test(title))||
    (errorTitle?text(errorTitle):undefined);
  const candidates=controls.filter(node=>node.tagName!=='A'&&!node.matches('[formaction],[aria-haspopup]')&&
    isNext.test(label(node))&&!finalButtons.includes(node));
  const enabled=candidates.filter(node=>!node.matches(':disabled,[aria-disabled=true]')&&!node.closest?.('[inert],[aria-disabled=true]'));
  const workday=enabled.filter(node=>node.matches('[data-automation-id="bottom-navigation-next-button"],[data-automation-id="saveAndContinue"],[data-automation-id="nextButton"]'));
  const next=provider==='workday'&&workday.length?workday:enabled;
  const errors=unique([
    ...globalThis.meshJobValidation?.()??[],
    ...all('[role=alert],[aria-live=assertive],[data-automation-id*="error" i],.iCIMS_Error,.oj-message-error,.validation-error,[id$="-error"]').filter(visible).map(text),
    ...all('input,textarea,select,[aria-invalid=true]').filter(visible).flatMap(node=>{
      const issue=node.getAttribute('aria-errormessage')||node.getAttribute('aria-describedby');
      const related=issue?.split(/\s+/).map(id=>node.getRootNode().getElementById(id)).filter(node=>node&&visible(node)).map(text);
      return node.matches('[aria-invalid=true]')||node.validity?.valid===false?related?.length?related:[node.validationMessage||'Invalid: '+(node.getAttribute('aria-label')||node.name||node.id)]:[];
    })
  ]).filter(message=>!/\bsuccessfully (?:uploaded|saved)\b/i.test(message));
  if(advance) {
    return Boolean(!single&&!onePage&&provider!=='smartrecruiters'&&!wall&&!failure&&!rateLimited&&!review&&step&&stepKey===previous&&next.length===1&&globalThis.meshJobAdvance?.(next[0]));
  }
  return {step:step??(onePage?'Application':undefined),stepKey:stepKey??(onePage?JSON.stringify(['Application',current]):undefined),single:onePage,review,wall,failure,rateLimited,errors,next:next.length===1?label(next[0]):null,nextPending:!next.length&&candidates.length>0,
    reviewText:review?((document.querySelector('main,[role=main]')??document.body)?.innerText??'').trim():undefined};
}
