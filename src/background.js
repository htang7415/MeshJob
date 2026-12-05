import { db, guarded, normalizeIntegrationConsent, requireIntegrationConsent, settings, updateSettings } from './db.js';
import { CATALOG } from './catalog.js';
import { amazonPosting, amazonSubmitted, ATS_ORIGINS, canonicalUrl, comeetPosting, httpUrl, list, normalized, nowISO, publicUrl, searchTimes, sponsorshipEvidence, uid, workableApplication } from './domain.js';
import { ANSWER_QUESTION_LIMIT, applicationOnlyAnswer, consentField, criticalField, embeddedApplication, learnedAnswerTarget, pickOption, preferenceQuestion, PROFILE_KEYS, screeningQuestion } from './form-rules.js';
import { addMail, disconnectMail, getMailToken, gmailHttp, graphHttp, MAIL_PROVIDERS, mailClient, redirectUri } from './mail.js';
import { portableConfig } from './portability.js';
import { candidateDetails, refreshBoards, retainRecords } from './discovery.js';
import { evaluateCandidate, relevantFacts } from './intelligence.js';
import { applicationJobKey as formJobKey, collect, detectSource, jibePostingOf, jsonPostings, plain, postingIdentity, smartApplicationKey } from './sources.js';
import {
  addSources, arm, cancelOperation, claudeFor, importOfficialCareerPosting, notifyUrgent, pattern, previewSource, recordManualMail, registerSchedules, resolveBoards, runSource,
  removeSource, reviewStoredMail, scopedFetch, setMode, stopMail, stopSource, testNotification, tick
} from './service.js';
import { actionState, amazonApplicationKey, appendEvent, channelSources, expiryEvidence, findPlatformApplication, findJob, levelRanges, repairBoardSlugCompanies, repairWorkdayChromeCompanies, repairWorkdayCompanies, recordEvent, saveApplication, sourceFromReferrer } from './tracker.js';
import { saveAnswer } from './materials.js';

const base=chrome.runtime.getURL('');
const opened=new Set();
void chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
void chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
registerSchedules();

async function dashboard(hash='') {
  const [tab]=await chrome.tabs.query({url:base+'dashboard.html*',currentWindow:true});
  if (!tab) return chrome.tabs.create({url:base+'dashboard.html'+hash});
  return chrome.tabs.update(tab.id,{active:true,...(hash?{url:base+'dashboard.html'+hash}:{})});
}
// The toolbar icon always opens the Side Panel (spec 2); the Dashboard is one click away inside it.
chrome.action.onClicked.addListener(tab=>{
  const opened=chrome.sidePanel.open({windowId:tab.windowId});
  void chrome.runtime.sendMessage({type:'panel:access',tabId:tab.id,windowId:tab.windowId}).catch(()=>false);
  void opened.catch(()=>dashboard());
});
chrome.commands?.onCommand.addListener(command=>{if(command==='open-full-view') void dashboard();});
// Highlight the toolbar icon on application pages without host access (declarativeContent).
async function highlightRules() {
  if(!chrome.declarativeContent) return;
  const response=await fetch(chrome.runtime.getURL('icons/icon32.png'));
  const bitmap=await createImageBitmap(await response.blob());
  const canvas=new OffscreenCanvas(32,32), context=canvas.getContext('2d');
  context.drawImage(bitmap,0,0,32,32);
  context.fillStyle='#0a84ff';context.beginPath();context.arc(25,25,6,0,Math.PI*2);context.fill();
  const imageData={32:context.getImageData(0,0,32,32)};
  const hosts=['greenhouse.io','ashbyhq.com','lever.co','myworkdayjobs.com','myworkdaysite.com','smartrecruiters.com','workable.com'];
  const conditions=[...hosts.map(hostSuffix=>new chrome.declarativeContent.PageStateMatcher({pageUrl:{hostSuffix,schemes:['https']}})),
    new chrome.declarativeContent.PageStateMatcher({pageUrl:{schemes:['https']},css:['form input[type="file"]']})];
  await chrome.declarativeContent.onPageChanged.removeRules(undefined);
  await chrome.declarativeContent.onPageChanged.addRules([{conditions,actions:[new chrome.declarativeContent.SetIcon({imageData})]}]);
}
chrome.runtime.onInstalled.addListener(()=>{
  void highlightRules().catch(()=>{});
  void chrome.storage.local.get(['claudeKey','mailAccount']).then(normalizeIntegrationConsent).catch(()=>{});
  void chrome.storage.local.remove('conveniencePassword');void chrome.storage.session.remove('conveniencePassword');
  void channelSources().catch(()=>{});
  void levelRanges().catch(()=>{});
  void repairWorkdayCompanies().catch(()=>{});
  void repairWorkdayChromeCompanies().catch(()=>{});
  void repairBoardSlugCompanies().catch(()=>{});
  // Apply the one-month, U.S.-only and wanted-title retention rules on install or update.
  void settings().then(config=>retainRecords(config,null)).catch(()=>{});
});

chrome.notifications.onClicked.addListener(id=>{
  if (id.startsWith('meshjob:mail:')) void dashboard('#tracker/actions');
  else if (id==='meshjob:mail-health') void dashboard('#settings/email');
  else if (id.startsWith('meshjob:job:')) void dashboard('#discover/'+encodeURIComponent(id.slice('meshjob:job:'.length)));
  else void dashboard();
});

async function sameTab(tabId,expected) {
  const tab=await chrome.tabs.get(tabId);
  if (!tab.active || httpUrl(tab.url)?.protocol!=='https:' || expected && tab.url!==expected) throw new Error('Open the intended job tab and scan it again.');
  return tab;
}
async function sendForm(tabId,type,data={},inject=false) {
  const tab=await sameTab(tabId,data.url);
  if (inject || !opened.has(tabId)) {
    await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},files:['content.js']});
    opened.add(tabId);
  }
  const result=await chrome.tabs.sendMessage(tabId,{type:'form:'+type,...data},{frameId:0});
  if(!result?.ok) throw new Error(result?.error||'Unable to connect to this page.');
  if (type==='inspect' && result.value.page!==tab.url) throw new Error('The tab is opening a different page.');
  if (type!=='advance') await sameTab(tabId,type==='inspect'?tab.url:data.url);
  return result.value;
}
async function embeddedAccess(embedded) {
  return !!chrome.webNavigation && chrome.permissions.contains({
    permissions:['webNavigation'],origins:[embedded.origin+'/*']
  });
}
async function embeddedFrame(tabId,embedded,parentUrl) {
  const frames=await chrome.webNavigation.getAllFrames({tabId});
  const matches=(frames??[]).filter(frame=>{
    if(frame.parentFrameId!==0||frame.documentLifecycle!=='active'||frame.errorOccurred) return false;
    const value=embeddedApplication(frame.url,parentUrl);
    return value?.provider===embedded.provider&&value.origin===embedded.origin&&value.board===embedded.board&&value.id===embedded.id;
  });
  return matches.length===1?matches[0]:null;
}
async function sendEmbedded(tabId,frame,type,data={}) {
  const result=await chrome.tabs.sendMessage(tabId,{type:'form:'+type,...data,url:frame.url},{documentId:frame.documentId});
  if(!result?.ok) throw new Error(result?.error||'The embedded application changed. Wait for it to be detected.');
  return result.value;
}
function tabState(id) { return db.runtime.get('form-tab:'+id); }
async function rememberSmartApplication(job) {
  const key=postingIdentity(job.url)?.key, applyKey=smartApplicationKey(job.applyUrl);
  if(!key||!applyKey||!applyKey.startsWith(key.slice(0,key.lastIndexOf(':'))+'publication:')) return;
  await db.transaction('rw',db.jobs,async()=>{
    const existing=await findJob([key],[]);
    if(!existing||existing.keys.includes(applyKey)||await findJob([applyKey],[])) return;
    await db.jobs.update(existing.id,{keys:[...existing.keys,applyKey]});
  });
}
async function setTabState(tab,application,inspection) {
  const existing=await tabState(tab);
  const expectedUrl=inspection?.page||application.url;
  const amazon=amazonPosting(expectedUrl);
  const identity=postingIdentity(expectedUrl);
  const original = httpUrl(application.url), page = httpUrl(expectedUrl);
  const prior = formJobKey(application.url), current=formJobKey(expectedUrl);
  const savedJob=prior&&current&&prior!==current?await db.jobs.get(application.jobId??''):null;
  const linked=savedJob?.keys?.includes(prior)&&savedJob.keys.includes(current);
  if (prior && current && prior!==current && !linked) throw new Error('The page belongs to a different job.');
  // A posting can sit on the employer's site and on its applicant tracking system: the same posting id binds both.
  const samePosting = !!amazon && amazonApplicationKey(application)===amazon.key ||
    !!comeetPosting(expectedUrl) && !!prior && prior===current ||
    !!identity && (prior===identity.key || linked || !!(await db.jobs.get(application.jobId ?? ''))?.keys?.includes(identity.key));
  if (!page || original?.origin!==page.origin && !samePosting) throw new Error('The tracked application uses a different origin.');
  const preserve=existing?.appId===application.id && existing?.origin===page.origin;
  const entry={
    id:'form-tab:'+tab,kind:'form',appId:application.id,origin:page.origin,url:expectedUrl,
    provider:amazon?'amazon':identity?.source.provider||inspection?.job.provider||'generic',expiresAt:Date.now()+6*3600000,
    intention:preserve?existing.intention:null,checkpoint:inspection?.step??existing?.checkpoint
  };
  await db.runtime.put(entry);
  return entry;
}
async function pageMessage(message,sender) {
  const address=httpUrl(sender.url);
  if (sender.id!==chrome.runtime.id || !sender.tab?.id || !address) throw new Error('Invalid form sender.');
  let page=sender.url, pageJob=message.job;
  if(sender.url!==message.page&&canonicalUrl(sender.url)!==canonicalUrl(message.page)) {
    const session=message.type==='page:intent'&&sender.frameId===0&&await tabState(sender.tab.id);
    const key=formJobKey(message.page), currentKey=formJobKey(sender.url);
    if(session?.provider!=='workday'||session.origin!==address.origin||httpUrl(message.page)?.origin!==address.origin||
      !key||formJobKey(session.url)!==key||currentKey&&currentKey!==key)
      throw new Error('Invalid form sender.');
    page=message.page;
  }
  if(sender.frameId!==0) {
    if(!comeetPosting(page)?.application || !sender.documentId || !chrome.webNavigation) return null;
    const top=await chrome.webNavigation.getFrame({tabId:sender.tab.id,frameId:0});
    if(top?.documentLifecycle!=='active' || !embeddedApplication(page,top.url)) return null;
    const {embedded,job}=await sendEmbedded(sender.tab.id,top,'embedded');
    if(embedded?.provider!=='comeet' || !await embeddedAccess(embedded)) return null;
    const frame=await embeddedFrame(sender.tab.id,embedded,top.url);
    if(frame?.documentId!==sender.documentId || frame.frameId!==sender.frameId || frame.url!==sender.url ||
        job?.url!==canonicalUrl(top.url)) return null;
    page=top.url;
    pageJob=job;
  } else if(comeetPosting(page)) {
    return null;
  }
  let state=await tabState(sender.tab.id);
  if(sender.frameId!==0 && state && formJobKey(state.url)!==formJobKey(page)) state=null;
  const amazon=amazonPosting(page);
  if (message.type==='page:intent' && amazon?.application &&
      (!state || state.expiresAt<=Date.now() || formJobKey(state.url)!==amazon.key || state.origin!==httpUrl(sender.url).origin)) {
    const existing=await findPlatformApplication(sender.url);
    const job=existing?null:await findJob([amazon.key],[canonicalUrl(sender.url)]);
    const application=existing ?? (job?await saveApplication(null,{jobId:job.id,stage:'Preparing'}):null)?.application;
    if(!application) return null;
    state=await setTabState(sender.tab.id,application,{page:sender.url,job:{provider:'amazon'}});
  }
  if(amazon&&!amazon.application&&message.type==='page:intent') return null;
  if (message.type==='page:intent' && (!state||state.expiresAt<=Date.now()) && pageJob && pageJob.provider!=='generic' &&
      formJobKey(page) && pageJob.company && pageJob.title) {
    // Submitting without Autofill still tracks the application (spec 6).
    const {application}=await saveApplication({company:pageJob.company,title:pageJob.title,url:canonicalUrl(page),
      requisition:pageJob.requisition,location:pageJob.location,attribution:sourceFromReferrer(pageJob.referrer,page)},{stage:'Preparing'});
    state=await setTabState(sender.tab.id,application,{page,job:{provider:pageJob.provider}});
  }
  if (!state||state.expiresAt<=Date.now()||state.origin!==httpUrl(page)?.origin) return null;
  if (message.type==='page:intent') {
    const app=await db.applications.get(state.appId);
    if (!app || (formJobKey(state.url) && formJobKey(state.url) !== formJobKey(page)) ||
      canonicalUrl(state.url)!==canonicalUrl(page)&&!formJobKey(page)) return null;
    const at=nowISO();
    await db.runtime.update(state.id,{intention:at});
    const pending=app.submission==='needs_check'||app.appliedAt?null:await appendEvent({
      id:'submit-attempt:'+state.appId+':'+at,applicationId:state.appId,kind:'needs-check',at,url:canonicalUrl(page)});
    await recordSubmission(app,message);
    return pending;
  }
  if (message.type==='page:receipt' && state.intention && Date.now()-Date.parse(state.intention)<30*60_000) {
    const evidence=expiryEvidence(message.proof,state,page);
    if (!evidence || !formJobKey(state.url) || state.provider==='workday') return null;
    return appendEvent({id:'ats-receipt:'+state.appId,applicationId:state.appId,kind:'ats-receipt',stage:'Applied',at:nowISO(),...evidence});
  }
  return null;
}
// Amazon's applicant portal confirms a submit on its own success page. Its job ID names the posting, so the listed job
// becomes an Applied application even when the submit click was not seen (spec 6).
async function amazonReceipt(message,sender) {
  const posting=sender.frameId===0&&sender.url===message.page&&amazonSubmitted(sender.url);
  if(!posting) return null;
  const listing='https://www.amazon.jobs/en/jobs/'+posting.id;
  const existing=await findPlatformApplication(listing);
  const job=existing?null:await findJob([posting.key],[]);
  const application=existing??(job?(await saveApplication(null,{jobId:job.id,stage:'Preparing'})).application:null);
  if(!application) return null;
  return appendEvent({id:'ats-receipt:'+application.id,applicationId:application.id,kind:'ats-receipt',stage:'Applied',at:nowISO(),
    url:listing,signature:'Thank you for your application'});
}
const fileRef=async name=>{
  const found=(await db.materials.filter(row=>row.name===name).toArray()).sort((a,b)=>b.revision-a.revision)[0];
  return found?{id:found.parentId??found.id,name:found.name,label:found.label,revision:found.revision,hash:found.hash}:{name,external:true};
};
// Record hand-attached files and offer hand-typed answers for reuse.
async function recordSubmission(app,message) {
  const files=Array.isArray(message.files)?message.files.filter(file=>typeof file?.name==='string').slice(0,6):[];
  const resumeFile=files.find(file=>!/cover/i.test(file.label)), coverFile=files.find(file=>/cover/i.test(file.label));
  if(resumeFile||coverFile) await db.transaction('rw',db.applications,db.events,db.materials,async()=>{
    const current=await db.applications.get(app.id);
    if(!current) return;
    const materials={resume:current.materials?.resume??null,cover:current.materials?.cover??null};
    let changed=false;
    if(resumeFile&&!materials.resume?.tailored&&materials.resume?.name!==resumeFile.name) {
      materials.resume=await fileRef(resumeFile.name);changed=true;
    }
    if(coverFile&&materials.cover?.name!==coverFile.name) {materials.cover=await fileRef(coverFile.name);changed=true;}
    if(changed) await recordEvent({id:uid(),applicationId:app.id,kind:'materials',materials});
  });
  const answers=(Array.isArray(message.answers)?message.answers:[]).filter(row=>typeof row?.question==='string'&&typeof row.value==='string').slice(0,40)
    .map(({question,value,type,critical,consent})=>({question:question.slice(0,ANSWER_QUESTION_LIMIT),value:value.slice(0,400),
      type:String(type??'').slice(0,40),critical:!!critical,consent:consent===true}));
  if(answers.length) await db.runtime.put({id:'learn:'+app.id,kind:'learn',appId:app.id,answers,expiresAt:Date.now()+3*86_400_000});
}
chrome.tabs.onRemoved.addListener(id=>{opened.delete(id);void db.runtime.delete('form-tab:'+id);});
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(change.status!=='complete'||!tab.url) return;
  opened.delete(id);
  void (async()=>{
    const state=await tabState(id);
    if(state?.intention && Date.now()-Date.parse(state.intention)<30*60_000 && state.origin===httpUrl(tab.url)?.origin) {
      const identity=postingIdentity(tab.url);
      if (identity && identity.key!==postingIdentity(state.url)?.key) return;
      await chrome.scripting.executeScript({target:{tabId:id,frameIds:[0]},files:['content.js']});
    }
  })().catch(()=>{});
});
async function formContext(message,app) {
  const state=await tabState(message.tabId);
  const tab=await sameTab(message.tabId,message.page);
  if (!state || state.appId!==app.id || state.expiresAt<=Date.now() || state.origin!==httpUrl(tab.url)?.origin) throw new Error('Prepare this application before filling.');
  const original=formJobKey(state.url);
  const current=formJobKey(tab.url);
  if (canonicalUrl(state.url)!==canonicalUrl(tab.url) && !(original && original===current)) {
    throw new Error('The job identity changed.');
  }
  return state;
}
async function materialRefs(ids,result) {
  const entries=await db.materials.bulkGet([ids.resume||'',ids.cover||'']);
  const reference = material=>material ? {id:material.id,name:material.name,label:material.label,revision:material.revision,hash:material.hash} : null;
  const success=key=>entries[key]&&result.results.some(row=>row.state==='filled'&&(row.file===entries[key].name||key===1&&row.materialText));
  return {resume:success(0)?reference(entries[0]):null,cover:success(1)?reference(entries[1]):null};
}
function searchTimesOrThrow(values) {
  const times=searchTimes(values);
  if(!times.length) throw new Error('Enter 1 to 6 search times, such as 10:00, 14:00, 18:00.');
  return times;
}
async function integrationPatch(raw) {
  const cleaned=portableConfig(raw);
  const before=await settings();
  const conf=await updateSettings(current=>({...current,...cleaned,
    profile:cleaned.profile?{...current.profile,...cleaned.profile}:current.profile,
    preferences:cleaned.preferences?{...current.preferences,...cleaned.preferences}:current.preferences,
    ...(cleaned.slots?{slots:searchTimesOrThrow(cleaned.slots),slotsSet:true}:{})
  }));
  // Only jobs with a wanted title are stored: other filters apply at once, and new titles bring their jobs in with one
  // full read of every board. Scores depend only on the profile; the next check fetches missing descriptions and
  // rescores what Discover shows (spec 3.4), and old scores stay until then.
  const titles=preferences=>JSON.stringify([preferences.titles,preferences.aliases].map(list=>list.map(normalized).sort()));
  if(titles(conf.preferences)!==titles(before.preferences)) await refreshBoards();
  const profileChanged=JSON.stringify(relevantFacts(before.profile))!==JSON.stringify(relevantFacts(conf.profile)) || conf.model!==before.model;
  if (profileChanged || cleaned.preferences) await db.runtime.delete('run:backfill');
  if(Object.keys(cleaned).some(key=>key!=='preferences')) void arm().then(tick).catch(()=>{});
  return conf;
}
const handlers={
  'dashboard': message=>dashboard(message.hash),
  'settings:update': message=>integrationPatch(message.config),
  'mode:set': async message=>{
    if(message.mode==='Finished'&&message.confirm!==true) throw new Error('Confirm that you want to finish the search.');
    return setMode(message.mode,{cleanupOnly:message.cleanupOnly===true});
  },
  'sources:catalog':()=>CATALOG,
  'sources:add':message=>addSources(message.entries),
  'sources:test':message=>previewSource(message.source,message.op),
  'sources:resolve':message=>resolveBoards(Array.isArray(message.names)?message.names:[],message.op),
  'sources:refresh':async message=>{
    const ids=message.id?[message.id]:(await db.sources.filter(source=>source.enabled).toArray()).sort((a,b)=>(a.nextAt??0)-(b.nextAt??0)).map(source=>source.id);
    let checked=0;const errors=[];
    for(const id of ids.slice(0,160)) {
      if(await db.runtime.get('cancel:'+message.op)) break;
      try {const result=await runSource(id,{op:message.op,full:message.full});if(!result?.busy)checked++;}
      catch(error){errors.push({id,error:error.message});if(error.name==='AbortError')break;}
    }
    if(message.op) await db.runtime.delete('cancel:'+message.op);
    return {checked,errors};
  },
  'sources:edit': async message=>{
    const row=await db.sources.get(message.id);
    if(!row) throw new Error('Source was removed.');
    stopSource(row.id);
    if(message.remove) {
      // A removed board is never added back automatically; adding it by hand clears this.
      await removeSource(row.id);
      return true;
    }
    const interval=Math.max(10,Math.min(1440,Math.round(Number(message.interval)||row.interval)));
    const enabled=message.enabled===undefined?row.enabled:!!message.enabled;
    if(enabled&&(!await chrome.permissions.contains({origins:[pattern(row.endpoint)]})||row.provider==='workday'&&!row.permitted)) throw new Error('Grant this source origin and verify site permission first.');
    await db.sources.update(row.id,{enabled,interval,nextAt:Date.now()+1000,inProgressAt:null});
    if(enabled) void tick().catch(()=>{});
    return true;
  },
  'operation:cancel': async message=>{
    cancelOperation(message.op);
    if(message.op) await db.runtime.put({id:'cancel:'+message.op,kind:'cancel',expiresAt:Date.now()+60_000});
    return true;
  },
  'secret:claude':async message=>{
    const key=String(message.key??'').trim();
    if(key && (!/^sk-ant-[\w-]+$/.test(key)||key.length>280)) throw new Error('Enter a Claude API key.');
    if(key) {
      await normalizeIntegrationConsent(await chrome.storage.local.get('claudeKey'));
      await requireIntegrationConsent('claudeConsentAt',message.agreed);
      await chrome.storage.local.set({claudeKey:key});
    } else await chrome.storage.local.remove('claudeKey');
    return {connected:!!key};
  },
  // Preset sign-up details for ATS account creation; Chrome Password Manager saves the account after sign-up (spec 4).
  'secret:registration':async message=>{
    if(message.email!==undefined) {
      const email=String(message.email??'').trim();
      if(email&&(email.length>254||!(/^[^\s@]+@[^\s@]+$/).test(email))) throw new Error('Enter a valid registration email.');
      if(email) await chrome.storage.local.set({registrationEmail:email});else await chrome.storage.local.remove('registrationEmail');
    }
    if(message.password!==undefined) {
      const password=String(message.password??'');
      if(password.length>256) throw new Error('The password is too long.');
      if(password&&password.length<8) throw new Error('Use at least 8 characters.');
      if(password) await chrome.storage.local.set({registrationPassword:password});else await chrome.storage.local.remove('registrationPassword');
    }
    return true;
  },
  'integrations:status':async ()=>{
    const local=await chrome.storage.local.get(['claudeKey','registrationEmail','registrationPassword','mailAccount','gmailClientId','outlookClientId']);
    const {claudeConsentAt,mailConsentAt}=await normalizeIntegrationConsent(local);
    return {claude:!!local.claudeKey,claudeConsentAt,mailConsentAt,registrationEmail:local.registrationEmail??'',registrationPassword:!!local.registrationPassword,mailAccount:local.mailAccount??'',
      clients:{gmail:local.gmailClientId??'',outlook:local.outlookClientId??''},mailRedirect:redirectUri(),extensionId:chrome.runtime.id,
      atsAccess:await chrome.permissions.contains({origins:ATS_ORIGINS})};
  },
  'mail:connect':async message=>{
    const provider=MAIL_PROVIDERS[message.provider]?message.provider:'gmail';
    const local=await chrome.storage.local.get('mailAccount');
    await normalizeIntegrationConsent(local);
    await requireIntegrationConsent('mailConsentAt',message.agreed);
    const token=await getMailToken({provider,interactive:true});
    const account=provider==='outlook'?await graphHttp(token)('/me?$select=mail,userPrincipalName').then(me=>me.mail||me.userPrincipalName):
      (await gmailHttp(token)('/profile')).emailAddress;
    const address=typeof account==='string'?account.slice(0,254):'';
    const {mailAccount}=local;
    await chrome.storage.local.set({mailAccount:address});
    const previous=await settings();
    // A different mailbox starts fresh: new cursor and reading from now on; reconnecting the same one keeps its start.
    const fresh=!previous.gmail||mailAccount!==address||previous.mailProvider!==provider;
    if(fresh) await db.runtime.bulkDelete(['gmail-cursor','outlook-cursor']);
    // Settings shows connected only after a check succeeds for this connection.
    await db.runtime.delete('health:gmail');
    await updateSettings({gmail:true,mailProvider:provider,markRead:false,...(fresh||!previous.gmailSince?{gmailSince:nowISO()}:{})});
    // Check the mailbox right away, even while search is paused, so Settings can confirm the connection works.
    void recordManualMail().catch(()=>{});
    return {account:address};
  },
  'mail:disconnect':async message=>{
    stopMail();
    const previous=await settings();
    try { await disconnectMail(!!message.revoke,previous.mailProvider); }
    finally {
      await updateSettings({gmail:false,gmailSince:null});
      await db.runtime.bulkDelete(['gmail-cursor','outlook-cursor','health:gmail']);
    }
    return previous.gmail;
  },
  'mail:client':async message=>{
    const spec=MAIL_PROVIDERS[message.provider];
    if(!spec) throw new Error('Choose Gmail or Outlook.');
    const id=String(message.clientId??'').trim();
    if(id&&!spec.client.test(id)) throw new Error(message.provider==='gmail'?'Enter a Google client ID ending in .apps.googleusercontent.com.':'Enter the Application (client) ID, a 36-character ID with dashes.');
    if(id) await chrome.storage.local.set({[message.provider+'ClientId']:id});else await chrome.storage.local.remove(message.provider+'ClientId');
    await chrome.storage.session.remove('mailToken');
    return true;
  },
  'mail:add':async message=>{
    const config=await settings();
    const ai=await claudeFor(config,null).catch(()=>null);
    const result=await addMail(String(message.text??''),{ai});
    await notifyUrgent(null);
    return {duplicate:!!result.duplicate,category:result.event?.category,urgent:!!result.event?.urgent,
      linked:result.application?result.application.company+' · '+result.application.title:null};
  },
  'mail:relink':()=>reviewStoredMail(),
  'gmail:sync':message=>recordManualMail(message.op),
  'notification:test':()=>testNotification(),
  'action:status':async message=>{
    await actionState(message.id,message.operation);
    if(message.operation!=='reopen') await chrome.notifications.clear('meshjob:mail:'+message.id);
    await notifyUrgent(null);
    return true;
  },
  'job:description':async message=>{
    const job=await db.jobs.get(message.id);
    if(!job?.official||!job.active||job.identityReview) throw new Error('An active official record is required.');
    const source=(await db.sources.bulkGet(job.sourceIds)).find(source=>source?.enabled&&job.members[source.id]?.active&&job.members[source.id]?.official);
    if(!source) throw new Error('The original source is no longer active.');
    const fetcher=scopedFetch(null,null,source.origin);
    const config=await settings();
    let item={...job,externalId:postingIdentity(job.url)?.externalId??job.externalId};
    if(!['greenhouse','workday','smartrecruiters','workable','oracle','jibe','atlassian'].includes(source.provider)) {
      const snapshot=await collect(source,{fetcher,full:true});
      item=snapshot.items.find(item=>item.key===job.members[source.id].key);
      if(!item) throw new Error('The official source no longer lists this job.');
    }
    const result=await candidateDetails({job,item},source,{config,generation:null,fetcher});
    if(!result.jd) throw new Error('No description is available within your discovery preferences. Use the official link to review the posting.');
    return true;
  },
  'job:evaluate':async message=>{
    const job=await db.jobs.get(message.id), config=await settings();
    if(!job) throw new Error('Job was removed.');
    const provider=await claudeFor(config,null);
    if(!provider) throw new Error('Connect Claude in Profile.');
    const result=await evaluateCandidate(job,config,provider,null);
    if(!result) throw new Error('A matching candidate description is required.');
    return result;
  },
  'job:sponsor':async message=>{
    const job=await db.jobs.get(message.id), url=publicUrl(message.url);
    if(!job||!url||!['history','policy'].includes(message.kind)||!['Likely','Not Supported'].includes(message.status)||
      message.kind==='history'&&message.status!=='Likely') throw new Error('Enter a valid evidence URL and scope.');
    const evidence={scope:'visa sponsorship',kind:message.kind,status:message.status,url:url.href,
      date:message.date||nowISO().slice(0,10),text:String(message.text??'').trim().slice(0,700)};
    if(!evidence.text) throw new Error('Describe the source evidence.');
    const rows=[...(job.userVisaEvidence??[]),evidence].slice(-24);
    await db.jobs.update(job.id,{userVisaEvidence:rows,sponsorship:sponsorshipEvidence(job.jd,job.url,rows)});
    return true;
  },
  'job:official-import':message=>importOfficialCareerPosting(message.url),
  'job:url-preview':async message=>{
    const target=publicUrl(message.url);
    if(!target) throw new Error('Enter a public HTTPS URL or fill in the company and job title manually.');
    const identity=postingIdentity(target.href);
    if(identity&&await chrome.permissions.contains({origins:[pattern(identity.source.endpoint)]})&&identity.source.provider!=='workday') {
      const fetcher=scopedFetch(null,null,identity.source.origin);
      const found=identity.source.provider==='jibe'?await jibePostingOf(identity,fetcher):
        (await collect(identity.source,{fetcher})).items.find(job=>job.keys.includes(identity.key));
      if(found) return {title:found.title,company:found.company,location:found.location,url:target.href,requisition:found.requisition??found.externalId};
      if(identity.source.provider==='atlassian') throw new Error('Atlassian no longer lists this posting.');
    }
    const response=await scopedFetch(null,null,target.origin)(target.href);
    const posting=jsonPostings((await response.text()).slice(0,3_000_000),target.href)[0];
    if(!posting) throw new Error('This page did not expose job details. You can enter the job manually.');
    return {title:posting.title,company:posting.company,location:posting.location,url:target.href,requisition:posting.externalId};
  },
  'form:inspect':async message=>{
    const inspection=await sendForm(message.tabId,'inspect',{watch:!!message.watch},true);
    const {descriptionHtml,...job}=inspection.job;
    inspection.job={...job,jd:descriptionHtml?plain(descriptionHtml)||job.jd:job.jd,attribution:sourceFromReferrer(job.referrer,inspection.page)};
    if(job.applyUrl) await rememberSmartApplication(job).catch(()=>{});
    if(inspection.embedded) {
      inspection.fields=[];
      inspection.embedAccess=await embeddedAccess(inspection.embedded);
      if(inspection.embedAccess) {
        const frame=await embeddedFrame(message.tabId,inspection.embedded,inspection.page);
        if(frame) {
          // A reload between enumeration and injection is handled by the next frame load scan.
          try {
            await chrome.scripting.executeScript({target:{tabId:message.tabId,documentIds:[frame.documentId]},files:['content.js']});
            const form=await sendEmbedded(message.tabId,frame,'inspect',{watch:!!message.watch});
            if(form.page===frame.url) {
              const {fields,revision,step,challenge,login,receipt}=form;
              Object.assign(inspection,{fields,revision,step,challenge:inspection.challenge||challenge,login,registration:false,receipt,
                formDocumentId:frame.documentId});
            }
          } catch { /* Frame is still loading or just navigated. */ }
        }
      }
      await sameTab(message.tabId,inspection.page);
    }
    const local=await tabState(message.tabId);
    if(local && local.expiresAt>Date.now() && local.origin===httpUrl(inspection.page)?.origin) {
      const identity=formJobKey(inspection.page), prior=formJobKey(local.url);
      if(canonicalUrl(inspection.page)===canonicalUrl(local.url) || identity && identity===prior) inspection.sessionAppId=local.appId;
    }
    return inspection;
  },
  'form:prepare':async message=>{
    const {url:page}=await sameTab(message.tabId,message.inspection.page);
    const target=message.existingId ? (await db.applications.get(message.existingId))?.url :
      message.jobId ? (await db.jobs.get(message.jobId))?.url : message.job.url;
    const key=formJobKey(page);
    const exact=canonicalUrl(page)===canonicalUrl(target) || !!key && key===formJobKey(target);
    const result=await saveApplication(message.job,{jobId:message.jobId,existingId:message.existingId,
      pageDescription:exact?message.inspection.job.jd:''});
    if(exact&&message.inspection.job.applyUrl) await rememberSmartApplication(message.inspection.job).catch(()=>{});
    await setTabState(message.tabId,result.application,message.inspection);
    return result;
  },
  'form:fill':async message=>{
    const app=await db.applications.get(message.applicationId);
    if(!app) throw new Error('Prepare this application first.');
    await formContext(message,app);
    const data={revision:message.revision,url:message.page,plan:message.plan,tracePrompts:message.tracePrompts===true};
    if(message.inlineHistory===true&&!message.documentId&&(smartApplicationKey(message.page)||workableApplication(message.page))) {
      const {experience,education}=(await settings()).profile;
      data.history={experience,education};
    }
    let result;
    if(message.documentId) {
      const {embedded,challenge}=await sendForm(message.tabId,'embedded',{url:message.page});
      if(challenge) throw new Error('Complete the verification in the employer tab before filling.');
      const frame=embedded && await embeddedAccess(embedded) && await embeddedFrame(message.tabId,embedded,message.page);
      if(!frame||frame.documentId!==message.documentId) throw new Error('The embedded application changed. Wait for it to be detected.');
      result=await sendEmbedded(message.tabId,frame,'fill',data);
      await sameTab(message.tabId,message.page);
    } else {
      result=await sendForm(message.tabId,'fill',data);
    }
    const materials=await materialRefs(message.materials??{},result);
    await appendEvent({id:uid(),applicationId:app.id,kind:'autofill',duration:result.duration,at:nowISO()});
    if(materials.resume||materials.cover) await db.transaction('rw',db.applications,db.events,async()=>{
      const current=await db.applications.get(app.id);
      if(!current) return;
      const {resume,cover}=current.materials??{};
      if(resume?.tailored&&!materials.cover) return;
      await recordEvent({id:uid(),applicationId:app.id,kind:'materials',materials:{
        resume:resume?.tailored?resume:materials.resume??resume??null,cover:materials.cover??cover??null
      }});
    });
    return result;
  },
  'form:ai':async message=>{
    const app=await db.applications.get(message.applicationId);
    if(!app) throw new Error('Prepare this application first.');
    await formContext(message,app);
    const config=await settings(), provider=await claudeFor(config,null);
    if(!provider) throw new Error('Connect Claude in Settings.');
    const data={revision:message.revision,url:message.page,ids:(message.ids??[]).slice(0,25)};
    let available;
    if(message.documentId) {
      const {embedded,challenge}=await sendForm(message.tabId,'embedded',{url:message.page});
      const frame=!challenge&&embedded&&await embeddedAccess(embedded)&&await embeddedFrame(message.tabId,embedded,message.page);
      if(!frame||frame.documentId!==message.documentId) throw new Error('The embedded application changed. Scan it again.');
      available=await sendEmbedded(message.tabId,frame,'suggestion-options',data);
      await sameTab(message.tabId,message.page);
    } else available=await sendForm(message.tabId,'suggestion-options',data);
    const fields=available.filter(field=>!criticalField(field.label)&&!consentField([field.label,...field.options].join(' '))&&
      !screeningQuestion(field.label)&&!applicationOnlyAnswer(field.label)&&!preferenceQuestion(field.label))
      .map(({id,label,options,type})=>({id,label:String(label).slice(0,420),type,options}));
    const profile=config.profile, education=profile.education?.[0];
    const keys=['currentEmployer','currentTitle','linkedin','website','github','city','region','country'];
    const facts={
      ...Object.fromEntries(keys.map(key=>[key,{label:PROFILE_KEYS[key],value:profile[key]}])),
      educationSchool:{label:'School or university attended',value:education?.school},
      educationDegree:{label:'Degree in the education record',value:education?.degree},
      educationField:{label:'Field of study',value:education?.field}
    };
    const availableKeys=Object.entries(facts).filter(([,fact])=>fact.value).map(([key,{label}])=>({key,label}));
    if(!fields.length||!availableKeys.length) return [];
    const results=await provider.mapFields({fields:fields.map(({id,label,type})=>({id,label,type})),keys:availableKeys});
    const byId=new Map(fields.map(field=>[field.id,field]));
    const seen=new Set();
    return results.flatMap(row=>{
      const field=byId.get(row.id), fact=Object.hasOwn(facts,row.key)?facts[row.key]:null;
      if(!field||seen.has(row.id)||!fact?.value) return [];
      const choice=field.options.length>0;
      const value=choice?field.options[pickOption(field.options,fact.value)]:fact.value;
      if(!value) return [];
      seen.add(row.id);
      return [{id:row.id,value,choice,basis:'Profile · '+fact.label}];
    });
  },
  'form:rows':async message=>{
    const app=await db.applications.get(message.applicationId);
    if(!app) throw new Error('Prepare this application first.');
    await formContext(message,app);
    return sendForm(message.tabId,'rows',{revision:message.revision,url:message.page,history:message.history??{}});
  },
  'form:focus':async message=>{
    await sameTab(message.tabId,message.page);
    const result=await chrome.tabs.sendMessage(message.tabId,{type:'form:focus',id:message.id},message.documentId?{documentId:message.documentId}:{frameId:0});
    if(!result?.ok) throw new Error(result?.error||'Scan again to find this field.');
    return true;
  },
  'answers:save':async message=>{
    const app=message.applicationId?await db.applications.get(message.applicationId):null;
    if(message.applicationId&&!app) throw new Error('Open a tracked application to save its answers.');
    return db.transaction('rw',db.answers,db.runtime,async()=>{
      const answers=await db.answers.toArray();
      let saved=0;
      for(const row of (message.answers??[]).slice(0,40)) {
        const target=learnedAnswerTarget(row,app??{},answers);
        if(!target) continue;
        await saveAnswer({...target,value:row.value},app);
        saved++;
      }
      if(app) await db.runtime.delete('learn:'+app.id);
      return saved;
    });
  },
  'form:stop':message=>chrome.tabs.sendMessage(message.tabId,{type:'form:cancel'},message.documentId?{documentId:message.documentId}:{frameId:0}),
  'form:registration':async message=>{
    const state=await sameTab(message.tabId,message.page);
    const identity=postingIdentity(state.url);
    if(!identity||httpUrl(state.url)?.protocol!=='https:') throw new Error('This tab is not a verified ATS registration flow.');
    const app=await db.applications.get(message.applicationId);
    if(!app) throw new Error('Prepare this application first.');
    await formContext(message,app);
    const [local,config]=await Promise.all([chrome.storage.local.get(['registrationEmail','registrationPassword']),settings()]);
    const email=local.registrationEmail||config.profile.email;
    if(!email&&!local.registrationPassword) throw new Error('Add a registration email and password in Settings.');
    // The password goes only to the verified registration form in this tab, never to AI, logs or backups.
    return sendForm(message.tabId,'registration',{revision:message.revision,url:message.page,email,value:local.registrationPassword});
  },
  'data:clear':async message=>{
    if(message.confirm!=='DELETE') throw new Error('Type DELETE to remove local MeshJob data.');
    await setMode('Finished');
    stopMail();
    await Promise.all([chrome.storage.local.remove(['claudeKey','registrationEmail','registrationPassword']),disconnectMail(false)]);
    await db.transaction('rw',db.tables,async()=>{
      await Promise.all(db.tables.filter(table=>table!==db.settings).map(table=>table.clear()));
      const before=await settings();
      await db.settings.put({id:'settings',mode:'Finished',generation:before.generation+1});
    });
    return true;
  }
};
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id || !message?.type) return false;
  const fromUI = sender.url?.startsWith(base) && /\/(?:dashboard|panel)\.html(?:[?#]|$)/.test(sender.url);
  const operation=fromUI ? Object.hasOwn(handlers,message.type)&&handlers[message.type] : ['page:receipt','page:intent'].includes(message.type) ? value=>pageMessage(value,sender) :
    message.type==='page:amazon-submitted' ? value=>amazonReceipt(value,sender) : null;
  if(!operation) return false;
  void Promise.resolve().then(()=>operation(message)).then(value=>respond({ok:true,value}),error=>respond({ok:false,error:String(error.message??error).slice(0,600)}));
  return true;
});
