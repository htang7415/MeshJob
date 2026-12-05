import { officialPosting } from './official-postings.js';
import { liveQuery } from 'dexie';
import { db, settings } from './db.js';
import { sidebarNewJobs } from './discover-visibility.js';
import { autoFillFieldKey, canAutoFillField, recordAutoFillPass } from './autofill-attempts.js';
import { ATS_ORIGINS, canonicalUrl, cleanWorkdayCompany, experienceRequirement, httpUrl, levelOf, normalized, preferenceDecision, sponsorshipEvidence, usableWorkdayCompany, workdayTenant } from './domain.js';
import { createFillPlan, fieldKey, fieldQuestion, learnedAnswerTarget, officeChoice, pickBinaryOption, preferenceQuestion, registrationEmailField, savedFieldQuestion, screeningPreset, screeningQuestion, validPriorRoles } from './form-rules.js';
import { pickResume } from './resumes.js';
import { currentMaterials, saveAnswer, TAILORED_RESUME, versionLabel } from './materials.js';
import { appliedLevel, LEVELS } from './preferences.js';
import { applicationJobKey, smartApplicationKey } from './source-identity.js';
import { answerSubmissionPrompt, findPlatformApplication, findJob, saveApplication, setTailoredResume, SOURCE_CHOICES, trackedJobs } from './tracker.js';
import { badge, button, check, el, field, formDialog, input, paragraph, permit, rpc, select, tableCache, task, toast } from './ui.js';

// One state at a time, derived from the active tab (spec 2): home · access · posting · form.
const root=document.getElementById('app');
// Disposable test extensions make webNavigation required and can bind a panel to a specific tab.
const harnessTab=chrome.runtime.getManifest().permissions?.includes('webNavigation')&&
  /^#autofill-tab-([1-9]\d*)$/.exec(location.hash)?.[1];
const pinnedTab=harnessTab?Number(harnessTab):null;
if(pinnedTab) root.dataset.autofillTab=String(pinnedTab);
const state={tab:null,inspection:null,app:null,job:null,related:null,config:null,materials:[],answers:[],resumeChosen:false,selected:{resume:'',cover:''},
  draft:{},editing:false,suggestions:null,approved:new Set(),coverText:'',result:null,busy:false,cancelled:false,issue:'',loading:true,
  siteAllowed:false,revision:0,claude:false,home:null,learn:null};
let panelWindow, activeTab, watchedTab, lastPage;
const watchPorts=new Map();
let scanQueued=false, scanPending=false, autoScanning=false;

const pageRef=()=>({tabId:state.tab.id,page:state.inspection.page,revision:state.inspection.revision,
  documentId:state.inspection.formDocumentId,applicationId:state.app?.id});
const requiredOpen=fields=>fields.filter(row=>row.required&&!row.disabled&&!row.filled);
const fullView=hash=>rpc('dashboard',{hash});
const shortDate=value=>value?new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(value)):'';
function sameJob(left,right) {
  if(!left||!right) return false;
  const identity=applicationJobKey(left);
  const canonical=canonicalUrl(left);
  const publication=smartApplicationKey(right);
  return !!canonical && canonical===canonicalUrl(right) || !!identity && identity===applicationJobKey(right) ||
    !!publication&&(publication===smartApplicationKey(left)||sameSmartPosting(left,publication));
}
const sameSmartPosting=(url,key)=>canonicalUrl(url)===canonicalUrl(state.inspection?.job?.url)&&key===smartApplicationKey(state.inspection?.job?.applyUrl);
function clearJob() {
  Object.assign(state,{app:null,result:null,related:null,job:null,suggestions:null,approved:new Set(),coverText:'',draft:{},editing:false,learn:null});
  state.selected={resume:'',cover:''};state.resumeChosen=false;
}
function watch(tabId,documentId) {
  const targets=tabId==null?[]:[0,...(documentId?[documentId]:[])];
  for(const [target,port] of watchPorts) {
    if(watchedTab!==tabId||!targets.includes(target)) {watchPorts.delete(target);port.disconnect();}
  }
  watchedTab=tabId;
  for(const target of targets) {
    if(watchPorts.has(target)) continue;
    const port=chrome.tabs.connect(tabId,{name:'meshjob:watch',...(target===0?{frameId:0}:{documentId:target})});
    watchPorts.set(target,port);
    port.onMessage.addListener(message=>{if(watchPorts.get(target)===port&&message.type==='page:changed') scheduleScan();});
    port.onDisconnect.addListener(()=>{void chrome.runtime.lastError;if(watchPorts.get(target)===port) watchPorts.delete(target);});
  }
}
let appWatch=null, submissionWatch=null, pendingSubmission=null;
// Keep the card current when the Tracker, Gmail or a submit receipt changes this application.
function watchApp(id) {
  if(appWatch?.id===id) return;
  appWatch?.subscription.unsubscribe();
  appWatch=id?{id,subscription:liveQuery(()=>Promise.all([db.applications.get(id),db.runtime.get('learn:'+id)])).subscribe(([app,learn])=>{
    if(state.app?.id!==id||state.busy) return;
    state.app=app??null;state.learn=learn??null;render();
  })}:null;
}
async function refreshApp(id) {
  state.app=id?await db.applications.get(id)??null:null;
  state.learn=state.app?await db.runtime.get('learn:'+state.app.id)??null:null;
  watchApp(state.app?.id);
}
async function scan({keepResult=false}={}) {
  const revision=++state.revision;
  try {
    const tab=pinnedTab?await chrome.tabs.get(pinnedTab):(await chrome.tabs.query({active:true,windowId:panelWindow}))[0];
    if(revision!==state.revision || activeTab!=null && tab?.id!==activeTab)return;
    activeTab=tab?.id;
    if(state.tab?.id!==tab?.id || !sameJob(lastPage,tab?.url)) clearJob();
    state.tab=tab;
    watchSubmission(tab?.id,tab?.url);
    const address=httpUrl(tab?.url);
    state.issue='';state.siteAllowed=false;
    if(address?.protocol!=='https:') {state.inspection=null;watch(null);await loadHome();return;}
    const prior=state.inspection;
    const [found,allowed,config]=await Promise.all([rpc('form:inspect',{tabId:tab.id,watch:true}),
      chrome.permissions.contains({origins:[address.origin+'/*']}),settings()]);
    if(revision!==state.revision)return;
    watch(tab.id,found.formDocumentId);
    const key=applicationJobKey(found.job.url);
    const bridged=key&&sameSmartPosting(lastPage,key)?state.job:null;
    const job=bridged??await findJob(key?[key]:[],[canonicalUrl(found.job.url)]).catch(()=>null);
    const appId=found.sessionAppId || (sameJob(lastPage,found.page)?state.app?.id:null);
    const related=(job?await db.applications.where('jobId').equals(job.id).first():null)??await findPlatformApplication(found.job.url);
    await refreshApp(appId||related?.id);
    if(revision!==state.revision)return;
    state.inspection=found;state.siteAllowed=allowed;state.config=config;
    if(!keepResult || prior && (prior.page!==found.page || prior.step!==found.step || prior.formDocumentId!==found.formDocumentId ||
      prior.revision!==found.revision&&found.job.provider!=='workday')) {
      state.result=null;state.suggestions=null;
    } else {
      if(prior?.revision!==found.revision) state.suggestions=null;
      if(state.result) state.result={...state.result,fields:found.fields,unresolved:requiredOpen(found.fields)};
    }
    lastPage=found.page;state.job=job;state.related=related;
    chooseDefaults(job);
    if(mode()==='home') await loadHome();
  } catch(error) {
    if(revision!==state.revision)return;
    state.inspection=null;state.issue=error.message;
    await loadHome();
  } finally {
    if(revision===state.revision) {state.loading=false;render();autoFill();}
  }
}
// The user attaches a tailored resume directly on the employer page.
const TAILORED='tailored';
function chooseDefaults(job) {
  const app=state.app, upload=state.materials.find(row=>row.type==='resume'&&row.id===app?.materials?.resume?.id);
  if(!state.resumeChosen&&app?.materials?.resume?.tailored) state.selected.resume=TAILORED;
  else if(!state.resumeChosen) state.selected.resume=app?.materials?.resume?.external?'':upload?.id??pickResume({
    title:state.draft.title||app?.title||job?.title||state.inspection?.job?.title,
    jd:app?.jobDescription??job?.jd??state.inspection?.job?.jd
  },state.materials,state.config.defaultResume)?.id??'';
  const covers=state.materials.filter(row=>row.type==='cover');
  if(!covers.some(row=>row.id===state.selected.cover)) {
    state.selected.cover=[app?.materials?.cover?.id,job?.match?.coverId,state.config.defaultCover].find(id=>id&&covers.some(row=>row.id===id))??'';
  }
}
async function refreshStatus() {
  const status=await rpc('integrations:status').catch(()=>({}));
  state.claude=!!status.claude;state.atsAccess=!!status.atsAccess;state.signUp=!!status.registrationPassword;
}
async function initialize() {
  let window;
  [state.config,state.materials,state.answers,window]=await Promise.all([settings(),db.materials.toArray(),db.answers.toArray(),chrome.windows.getCurrent()]);
  state.materials=currentMaterials(state.materials);
  await refreshStatus();
  panelWindow=window.id;
  chooseDefaults();
  await scan();
}

function mode() {
  if(state.loading) return 'loading';
  const found=state.inspection;
  if(!found) return httpUrl(state.tab?.url)?.protocol==='https:'&&state.issue||state.tab?.id!=null&&!state.tab.url?'access':'home';
  if(canFillPage(found,state.config.profile)||found.embedded||found.registration||
    found.job.provider==='smartrecruiters'&&found.step==='Application') return 'form';
  if(found.job.title&&(applicationJobKey(found.page)||found.job.jd)) return 'posting';
  return 'home';
}
const homeJobs=tableCache(db.jobs,job=>job.active&&job.official&&!job.hidden);
async function loadHome() {
  const [config,events,jobs,apps]=await Promise.all([settings(),db.events.toArray(),homeJobs(),db.applications.toArray()]);
  const undone=new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  const tracked=trackedJobs(jobs,apps);
  state.home={
    actions:events.filter(event=>event.urgent&&!event.resolvedAt&&!event.acknowledgedAt&&!undone.has(event.id)).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,3),
    jobs:sidebarNewJobs(jobs,config.preferences,tracked),
    apps:apps.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,3)
  };
}

function draftCompany(existing) {
  const found=state.inspection?.job;
  const saved=[state.draft.company,existing?.company];
  const names=[...saved,found?.company,state.job?.company];
  if(found?.provider!=='workday') return names.find(Boolean)??'';
  const confirmed=saved.map(cleanWorkdayCompany).find(name=>usableWorkdayCompany(name));
  if(confirmed) return confirmed;
  const tenant=workdayTenant(httpUrl(found?.url)?.hostname);
  // Workday's inspected company may be supported by evidence in the page header or form.
  return names.map(cleanWorkdayCompany).find(name=>name&&(name===found.company||name!==tenant&&usableWorkdayCompany(name)))??'';
}
// The levels the posting is open to, which can be a range ("Senior–Staff+").
const postingLevel=(title=state.inspection?.job?.title)=>state.job?.seniority||levelOf(title??'',state.inspection?.job?.jd);
function draftJob(existing=state.app??state.related) {
  const j=state.job??{}, from=state.inspection?.job??{};
  const title=state.draft.title||existing?.title||from.title||j.title||'';
  return {
    company:draftCompany(existing),title,
    url:existing?.url||(smartApplicationKey(from.url)&&j.url)||from.url||j.url||state.tab?.url||'',
    location:existing?.location||from.location||j.location||'',
    countries:existing?.location?existing.countries??[]:from.location?from.countries??[]:j.countries??[],
    requisition:existing?.requisition||from.requisition||j.requisition||'',
    seniority:state.draft.seniority??existing?.seniority??appliedLevel(postingLevel(title),state.config.preferences.seniority),
    attribution:state.draft.source??existing?.source??from.attribution??''
  };
}
// The application and this tab are bound together: an application found in the Tracker, or one whose tab session
// expired or closed, binds to this tab before anything is filled.
async function ensureApp(stage='Preparing') {
  const {inspection,tab}=state;
  if(state.app&&inspection?.sessionAppId===state.app.id&&
    (inspection.job.provider!=='workday'||state.app.company===draftCompany(state.app))) return state.app;
  const job=draftJob();
  if(!job.company||!job.title) {state.editing=true;render();throw new Error('Add the company and job title to track this job.');}
  const result=await rpc('form:prepare',{tabId:tab.id,inspection,job,existingId:state.app?.id??state.related?.id,stage});
  if(tab.id!==activeTab || inspection.page!==state.inspection?.page) return null;
  state.inspection.sessionAppId=result.application.id;
  await refreshApp(result.application.id);state.related=state.app;
  return state.app;
}
async function updateDetails(change) {
  Object.assign(state.draft,change);
  if(state.app) {
    const job=draftJob();
    await saveApplication({...job,source:job.attribution},{existingId:state.app.id});
    await refreshApp(state.app.id);
  }
  render();
}
async function chooseResume(value) {
  const tailored=value===TAILORED;
  if(tailored||state.app?.materials?.resume?.tailored) {
    const revision=state.revision;
    const app=state.app??(tailored?await ensureApp():null);
    if(!app) return;
    const updated=await setTailoredResume(app.id,tailored);
    if(revision!==state.revision||state.app?.id!==app.id) return;
    state.app=updated;
  }
  state.resumeChosen=!tailored;
  state.selected.resume=value;
}
const reference=type=>type==='resume'&&state.selected.resume===TAILORED?null:state.materials.find(item=>item.id===state.selected[type]&&item.type===type);
async function serializedFile(type) {
  const material=reference(type);
  if(!material) return null;
  if(material.blob.size>24_000_000) throw new Error(material.name+' is too large to attach automatically. Upload it on the page.');
  const data=new Uint8Array(await material.blob.arrayBuffer());
  let binary='';
  for(let offset=0;offset<data.length;offset+=0x4000) binary+=String.fromCharCode(...data.subarray(offset,offset+0x4000));
  return {name:material.name,data:btoa(binary)};
}
let busyRun=null;
// An explicit fill waits for a running automatic pass instead of being dropped.
async function busyWith(fn,{wait=false}={}) {
  if(state.busy&&wait) await busyRun?.catch(()=>{});
  if(state.busy) return;
  state.busy=true;state.cancelled=false;render();
  busyRun=(async()=>{
    try {return await fn();}
    catch(error) {if(!state.cancelled)throw error;}
    finally {state.busy=false;render();if(scanPending)scheduleScan();}
  })();
  return busyRun;
}
// Under an office question MeshJob could not decide: the offices in the user's countries, or that none is.
function officeHint(row) {
  const pick=officeChoice(row,{preferences:state.config.preferences});
  if(!pick?.matches) return null;
  return el('small',{class:'block'},pick.matches.length?'In your countries: '+pick.matches.join(' · '):'None in your countries');
}
const needsType=(fields,type)=>fields.some(row=>row.type==='file'&&!row.filled&&!row.disabled&&fieldKey(row)===type);
const canPrepareRows=(found,profile)=>found.job.provider==='workday'&&normalized(found.step)==='my experience'&&
  !!(profile.experience?.length||profile.education?.length||httpUrl(profile.website)||httpUrl(profile.linkedin));
const canFillInlineHistory=(found,profile)=>found.inlineHistory&&(profile.experience?.length||profile.education?.length);
const canFillPage=(found,profile)=>found.fields.length>0||canPrepareRows(found,profile)||canFillInlineHistory(found,profile);
// After explicit Autofill, fill newly revealed fields and retry incomplete fields once per step.
const autoSteps=new Map();
const autoApplications=new Set();
const preparedSteps=new Map();
const appKey=(tabId,appId)=>appId?`${tabId}|${appId}`:'';
function autoFill() {
  const found=state.inspection, app=appKey(state.tab?.id,state.app?.id);
  if(!found||!autoApplications.has(app)||state.busy||!canFillPage(found,state.config.profile)||found.challenge||found.login||found.registration||
    found.receipt||state.app.submission==='needs_check'||state.app.appliedAt||normalized(found.step)==='review') return;
  const key=app+'|'+normalized(found.step), attempts=autoSteps.get(key);
  if(attempts&&!found.fields.some(row=>canAutoFillField(row,attempts))) return;
  void busyWith(()=>fillPage(key)).catch(error=>toast(error.message));
}
async function fillPage(autoKey) {
  if(pinnedTab&&!autoKey) delete root.dataset.autofillResults;
  const [,answers]=await Promise.all([scan({keepResult:true}),db.answers.toArray()]);
  state.answers=answers;
  const found=state.inspection;
  if(!found||state.cancelled) return;
  if(found.challenge||found.login||found.registration||found.receipt) return;
  const profile=state.config.profile;
  if(!canFillPage(found,profile)) throw new Error('Open the application form to continue.');
  const step=normalized(found.step);
  if(autoKey&&autoKey!==appKey(state.tab.id,state.app?.id)+'|'+step) return;
  const app=await ensureApp();
  if(!app||state.cancelled) return;
  const ref=pageRef();
  const key=appKey(ref.tabId,app.id), stepKey=key+'|'+step;
  const attempts=autoKey&&autoSteps.get(stepKey)||new Map();
  const firstPass=!autoSteps.has(stepKey);
  autoApplications.add(key);autoSteps.set(stepKey,attempts);
  let fields=found.fields;
  let prepared=autoKey?preparedSteps.get(stepKey):null;
  if((!autoKey||firstPass)&&canPrepareRows(found,profile)) {
    const website=httpUrl(profile.website)?.href;
    const linkedin=httpUrl(profile.linkedin)?.href;
    const history={experience:(profile.experience??[]).map(({employer,title})=>({employer,title})),
      education:(profile.education??[]).map(({school,degree,field,start,end})=>({school,degree,field,start,end})),
      website:website?[website]:[],linkedin:linkedin?[linkedin]:[]};
    prepared=await rpc('form:rows',{...ref,history});
    // A section Workday had not rendered yet is retried on the next pass.
    if(!prepared?.issues?.some(issue=>/did not show this section/.test(issue.error))) preparedSteps.set(stepKey,prepared);
    fields=prepared.fields;
  }
  const considered=new Map();
  let result=null, job=app, applications;
  const diagnostics=pinnedTab?JSON.parse(root.dataset.autofillResults??'{"attempted":[],"results":[],"fields":[]}'):null;
  const publish=()=>{
    if(!diagnostics) return;
    root.dataset.autofillResults=JSON.stringify(diagnostics);
  };
  const files={};
  const material=type=>files[type]??=(serializedFile(type));
  for(let pass=0;pass<5&&!state.cancelled&&!prepared?.cancelled&&!prepared?.challenge;pass++) {
    const previousFields=new Set(considered.values());
    const pending=fields.flatMap(row=>{
      if(row.edited||row.disabled||row.attachmentPending||autoKey&&!canAutoFillField(row,attempts)) return [];
      const key=autoFillFieldKey(row);
      if(previousFields.has(key)) return [];
      considered.set(row.id,key);
      if(!prepared||!row.group) return [row];
      const index=prepared.assignments[row.group.kind]?.[row.group.index];
      return index==null?[]:[{...row,group:{kind:row.group.kind,index}}];
    });
    const otherSchool=!!result?.results.some(row=>row.fallback&&!row.sourceFallback);
    if(!applications&&pending.some(row=>screeningQuestion(row.label)?.kind==='prior')) {
      applications=await db.applications.filter(row=>row.id!==app.id&&!!row.appliedAt).toArray();
    }
    const plan=createFillPlan(pending,{profile,answers,job,applications,preferences:state.config.preferences,otherSchool,materials:{
      resume:needsType(pending,'resume')?await material('resume'):null,
      cover:needsType(pending,'cover')?await material('cover'):null,coverText:state.coverText}});
    const inlineHistory=pass===0&&!autoKey&&!!canFillInlineHistory(found,profile);
    if(!plan.length&&!inlineHistory) break;
    if(diagnostics) {
      const ids=new Set(plan.map(entry=>entry.id));
      diagnostics.attempted.push(...ids);
      diagnostics.fields.push(...pending.filter(row=>ids.has(row.id)).map(({id,domId,name,label,type})=>({id,domId,name,label,type})));
      publish();
    }
    let next;
    try {
      next=await rpc('form:fill',{...ref,applicationId:app.id,plan,materials:state.selected,tracePrompts:!!diagnostics,inlineHistory});
    } catch(error) {
      queueRetry();
      throw error;
    }
    if(diagnostics) {
      diagnostics.results.push(...next.results);
      if(next.checks) {
        const previous=new Map((diagnostics.checks??[]).map(row=>[row.id,row.ourValue]));
        diagnostics.checks=next.checks.map(row=>({...row,ourValue:row.ourValue??previous.get(row.id)}));
      }
      publish();
    }
    // The office chosen on the form becomes the application's place.
    const office=plan.find(entry=>entry.office&&next.results.some(row=>row.id===entry.id&&row.state==='filled'));
    if(office) {
      job={...job,location:office.value,countries:office.countries};
      const draft=draftJob();
      await saveApplication({...draft,source:draft.attribution,location:office.value,countries:office.countries},{existingId:app.id});
    }
    result=result?{...next,historyIssues:result.historyIssues??next.historyIssues,results:[...result.results,...next.results]}:next;
    fields=next.fields;
    if(next.challenge||next.cancelled) break;
  }
  function queueRetry() {
    const completed=result?.results??[];
    const retryAt=recordAutoFillPass(attempts,considered,completed);
    if(retryAt&&!state.cancelled&&!result?.cancelled&&!result?.challenge)
      setTimeout(()=>{if(activeTab===ref.tabId&&state.inspection?.page===ref.page)scheduleScan();},Math.max(0,retryAt-Date.now()));
  }
  queueRetry();
  if(activeTab!==ref.tabId||state.inspection?.page!==ref.page) return;
  result??={results:[],fields,unresolved:requiredOpen(fields),errors:0,cancelled:prepared?.cancelled||state.cancelled,challenge:prepared?.challenge};
  const issues=prepared?.issues??result.historyIssues??(autoKey&&found.inlineHistory?state.result?.issues:undefined)??[];
  if(diagnostics) {
    diagnostics.issues=issues;
    publish();
  }
  const priorResults=autoKey?state.result?.results??[]:[];
  const latest=new Map([...priorResults,...result.results].map(row=>[row.id,row]));
  state.result={...result,results:[...latest.values()],issues};state.inspection.fields=result.fields;
  await refreshApp(app.id);
  const filled=result.results.filter(row=>row.state==='filled').length;
  if(!autoKey||filled||result.challenge) toast(result.challenge?'Paused for verification.':result.cancelled?'Stopped. Review the page.':issues.length?'Review the sections MeshJob could not fill.':filled?filled+' fields filled.':'Nothing new to fill.');
}
async function stopFill() {
  state.cancelled=true;
  autoApplications.delete(appKey(state.tab?.id,state.app?.id));
  await rpc('form:stop',{tabId:state.tab.id,documentId:state.inspection?.formDocumentId});
}
function setScreeningAnswers(questions) {
  const {tabId,page}=pageRef(), step=state.inspection.step, app=state.app, company=draftCompany(app), applicationId=app.id;
  const plan=createFillPlan(questions.map(preset=>preset.row),{
    profile:state.config.profile,answers:state.answers,job:state.app,preferences:state.config.preferences
  });
  const saved=new Map(plan.filter(entry=>['verified','messaging'].includes(entry.authority)).map(entry=>[entry.id,entry.value]));
  const choices=preset=>preset.choices??['Yes','No'];
  const control=(preset,index)=>{
    const value=saved.get(preset.row.id)??'';
    const help=preset.roleSpecific||preset.scope==='role'?'Saved for this role.':preset.scope==='company'?'Saved for '+company+'.':null;
    const input=preset.multiple?el('fieldset',{class:'stack'},el('legend',{},preset.short),
      choices(preset).map((choice,option)=>check('answer-'+index+'-'+option,choice,value.split(/\s*;\s*/).includes(choice)))):
      field(preset.short,select('answer-'+index,[['','Choose an answer'],...choices(preset)],
        choices(preset).includes(value)?value:choices(preset)[pickBinaryOption(choices(preset),value)]??''),help);
    return el('div',{class:'stack'},input,el('details',{},el('summary',{},'Employer question'),paragraph(preset.row.label,'subtle')));
  };
  formDialog('Set screening answers',[
    paragraph('Use the employer’s full wording on the page. Saved answers will be reused on matching questions.'),
    questions.map(control)
  ],async values=>{
    if(activeTab!==tabId||state.inspection?.page!==page||state.inspection.step!==step) throw new Error('The application step changed. Open the questions again.');
    const selected=questions.flatMap((preset,index)=>{
      const selected=preset.multiple?choices(preset).filter((choice,option)=>values['answer-'+index+'-'+option]==='1'):
        choices(preset).filter(choice=>choice===values['answer-'+index]);
      if(!selected.length) return [];
      if(preset.multiple&&!validPriorRoles(selected)) throw new Error('Choose previous roles or the option that says you never worked for this employer.');
      return [{question:preset.question,scope:preset.scope,context:preset.scope==='company'?company:preset.scope==='role'?applicationId:'',value:selected.join('; ')}];
    });
    if(!selected.length) throw new Error('Choose at least one answer.');
    await db.transaction('rw',db.answers,async()=>{
      for(const answer of selected) await saveAnswer(answer,app);
    });
    await busyWith(()=>fillPage(),{wait:true});
  },'Save and fill');
}
const canSuggest=row=>!row.critical&&!row.consent&&!row.multiple&&!screeningQuestion(row.label)&&
  ['text','textarea','search','url','number','select','radio','combobox'].includes(row.type);
async function suggest() {
  await busyWith(async()=>{
    const app=await ensureApp();
    const fields=state.inspection.fields.filter(row=>!row.filled&&!row.disabled&&canSuggest(row));
    const rows=await rpc('form:ai',{...pageRef(),applicationId:app.id,ids:fields.map(row=>row.id)});
    const labels=new Map(fields.map(row=>[row.id,row.label]));
    state.suggestions=rows.map(row=>({...row,label:labels.get(row.id)}));
    state.approved=new Set();
    if(!rows.length) toast('No suggestions are supported by your profile.');
  });
}
async function fillApproved(remember) {
  await busyWith(async()=>{
    const selected=state.suggestions.filter(row=>state.approved.has(row.id));
    const plan=selected.map(row=>({id:row.id,value:row.value,authority:'reviewed',exact:row.choice}));
    if(!plan.length) throw new Error('Choose at least one suggestion.');
    const result=await rpc('form:fill',{...pageRef(),plan,materials:state.selected});
    state.result={...result,results:[...(state.result?.results??[]),...result.results]};
    state.inspection.fields=result.fields;state.suggestions=null;
    if(remember) {
      const filled=new Set(result.results.filter(row=>row.state==='filled').map(row=>row.id));
      for(const row of selected.filter(row=>row.choice&&filled.has(row.id))) {
        await saveAnswer({question:row.label,value:row.value,scope:'role',context:state.app.id});
      }
      state.answers=await db.answers.toArray();
    }
  });
}
async function focusField(id) {
  await rpc('form:focus',{tabId:state.tab.id,page:state.inspection.page,documentId:state.inspection.formDocumentId,id});
}
// The tracker can record a submit after the panel's last scan (no Autofill first, a success view, a redirect such as
// Workday's): follow the tab's form session so Submitted? appears without a rescan.
function watchSubmission(tabId,url) {
  if(submissionWatch?.tabId===tabId&&submissionWatch?.url===url) return;
  submissionWatch?.subscription?.unsubscribe();
  const address=httpUrl(url);
  if(submissionWatch?.tabId!==tabId||httpUrl(submissionWatch?.url)?.origin!==address?.origin||
    pendingSubmission&&applicationJobKey(url)&&!sameJob(pendingSubmission.url,url)) pendingSubmission=null;
  const watch=submissionWatch={tabId,url};
  if(tabId==null||!address) return;
  watch.subscription=liveQuery(async()=>{
    const session=await db.runtime.get('form-tab:'+tabId);
    if(!session||session.origin!==address.origin||session.expiresAt<=Date.now()) return null;
    if(applicationJobKey(url)&&!sameJob(session.url,url)) return null;
    const app=await db.applications.get(session.appId);
    return app?.submission==='needs_check'?app:null;
  }).subscribe(app=>{
    if(submissionWatch!==watch) return;
    pendingSubmission=app;
    const current=pendingSubmission??state.app;
    if((current?.submission==='needs_check'?current.id:null)!==promptId) render();
  });
}
async function submitted(id,yes) {
  const app=await answerSubmissionPrompt(id,yes);
  if(pendingSubmission?.id===id) pendingSubmission=null;
  if(state.app?.id===id) state.app=app??null;
  render();
}

// ---- Views ----
function jobCard(app,prompt=true) {
  const job=draftJob(app);
  // The posting's range stays a choice after one level of it is picked.
  const ranges=[...new Set([postingLevel(job.title),job.seniority].filter(level=>level&&!LEVELS.includes(level)))];
  const levelSelect=select('level',[['','Not set'],...ranges,...LEVELS],job.seniority||'',{'aria-label':'Level'});
  levelSelect.addEventListener('change',task(()=>updateDetails({seniority:levelSelect.value})));
  const source=input('source',job.attribution||'',{list:'source-choices',placeholder:'Source','aria-label':'Source'});
  source.addEventListener('change',task(()=>updateDetails({source:source.value.trim()})));
  chooseDefaults(state.job);
  const resumes=state.materials.filter(row=>row.type==='resume');
  const savedResume=app?.materials?.resume;
  const resume=select('resume',[['',savedResume?.external?versionLabel(savedResume):'No resume'],
    ...resumes.map(row=>[row.id,versionLabel(row)]),[TAILORED,TAILORED_RESUME]],state.selected.resume,{'aria-label':'Resume',disabled:state.busy});
  resume.addEventListener('change',task(()=>busyWith(()=>chooseResume(resume.value))));
  const details=state.editing?el('div',{class:'stack compact'},
    input('company',job.company,{placeholder:'Company','aria-label':'Company'}),input('title',job.title,{placeholder:'Job title','aria-label':'Job title'}),
    button('Done',task(async event=>{
      const box=event.currentTarget.parentElement;
      state.editing=false;
      await updateDetails({company:box.querySelector('[name=company]').value.trim(),title:box.querySelector('[name=title]').value.trim()});
    }),'primary small')):
    el('div',{class:'card-head'},el('div',{},el('h1',{},job.title||'Untitled job'),paragraph(job.company||'Add company','subtle')),
      button('Edit',()=>{state.editing=true;render();},'quiet small',{'aria-label':'Edit company and title'}));
  return el('section',{class:'card'},details,prompt&&app?.id===promptId&&submissionPrompt,
    el('dl',{class:'rows'},
      el('div',{},el('dt',{},'Level'),el('dd',{},levelSelect)),
      el('div',{},el('dt',{},'Source'),el('dd',{},source,el('datalist',{id:'source-choices'},SOURCE_CHOICES.map(value=>el('option',{value}))))),
      mode()==='form'&&el('div',{},el('dt',{},'Resume'),el('dd',{},resume,!resumes.length&&button('Add a resume',task(()=>fullView('#profile/documents')),'quiet small'))),
      app?.status&&el('div',{},el('dt',{},'Status'),el('dd',{},badge(app.status,['Rejected','Withdrawn'].includes(app.status)?'muted':'ok')))));
}
function list(title,items) {
  return items.length>0&&el('section',{class:'group'},el('h2',{},title),el('ul',{class:'inset'},items));
}
function homeView() {
  const home=state.home??{actions:[],jobs:[],apps:[]};
  const item=(main,meta,onclick)=>el('li',{},el('button',{type:'button',class:'row-button',onclick},el('span',{},main),meta&&el('small',{},meta)));
  const sections=[
    list('Needs attention',home.actions.map(event=>item(event.subject||'Recruiting message',shortDate(event.at),task(()=>fullView('#tracker/actions'))))),
    list('New jobs',home.jobs.map(job=>item(job.title,job.company,()=>chrome.tabs.create({url:job.url})))),
    list('Recent applications',home.apps.map(app=>item(app.company+' · '+app.title,app.status,task(()=>fullView('#tracker/'+app.id)))))
  ].filter(Boolean);
  return [...sections,!sections.length&&paragraph('Open a job page. MeshJob fills the application and tracks it here.','empty-line')];
}
function accessView() {
  // Without host access Chrome hides the URL. One grant covers every supported ATS; elsewhere the toolbar icon grants this tab.
  if(!state.tab?.url) return [el('section',{class:'group'},
    !state.atsAccess&&el('div',{class:'stack compact'},el('h1',{},'Read job pages automatically'),
      paragraph('Allow MeshJob on Greenhouse, Ashby, Lever, Workday, SmartRecruiters, Workable, Amazon Jobs and Comeet. The panel then follows job pages and forms without extra clicks.','subtle'),
      button('Allow on job sites',task(async()=>{await permit(ATS_ORIGINS);await refreshStatus();await scan();}),'primary wide')),
    paragraph(state.atsAccess?'Click the MeshJob toolbar icon to read this page.':'On other sites, click the MeshJob toolbar icon.','empty-line'))];
  return [el('section',{class:'group'},paragraph('MeshJob needs access to read this page.','empty-line'),
    button('Allow on this site',task(async()=>{
      const current=httpUrl(state.tab?.url);
      await permit([current.origin+'/*']);await scan();
    }),'primary wide'))];
}
function postingScreening(showUnknown=false) {
  const cached=state.job??{}, current=state.inspection.job;
  const experience=current.jd?experienceRequirement(current.jd):null;
  const sameDescription=!!current.jd&&normalized(cached.jd)===normalized(current.jd);
  const visa=current.jd?sponsorshipEvidence(current.jd,current.url,cached.userVisaEvidence):null;
  const info={...cached,...current,
    minYears:experience?.years??(!current.jd||sameDescription?cached.minYears:null),
    sponsorship:!visa||sameDescription&&visa.status==='Unknown'&&!visa.items.some(item=>item.status!=='Unknown')?
      cached.sponsorship??visa:visa};
  const decision=preferenceDecision(info,state.config.preferences);
  const reason=decision.reasons.find(value=>value==='Role excludes sponsorship'||value==='Requires more experience');
  const quote=reason==='Role excludes sponsorship'?info.sponsorship?.items?.find(item=>item.status==='Not Supported')?.text:
    experience?.text??((!current.jd||sameDescription)?cached.experienceEvidence:null);
  return reason?el('div',{class:'notice'},el('strong',{},reason),quote&&paragraph(quote.slice(0,360))):
    showUnknown&&decision.unknown.includes('Sponsorship')?paragraph('Sponsorship not confirmed','subtle'):null;
}
function postingView() {
  const app=state.app??state.related;
  return [jobCard(app),
    postingScreening(true),
    app&&el('div',{class:'actions'},button('Open in Dashboard',task(()=>fullView('#tracker/'+app.id)),'wide')),
    submissionView(),learnView()];
}
function submissionView() {
  const app=state.app;
  if(!app) return null;
  if(app.appliedAt) return el('section',{class:'group'},el('p',{class:'done'},'Applied · '+shortDate(app.appliedAt)));
  return null;
}
function learnView() {
  if(!state.app) return null;
  const rows=(state.learn?.answers??[]).flatMap(row=>{
    const target=learnedAnswerTarget(row,state.app,state.answers);
    if(!target||state.answers.some(answer=>savedFieldQuestion(answer,state.app)===fieldQuestion(target.question,state.app)&&answer.scope===target.scope&&
      (target.scope==='global'||normalized(answer.context)===normalized(target.context)))) return [];
    return [{row,target}];
  });
  if(!rows.length) return null;
  const boxes=rows.map(({row,target},i)=>el('label',{class:'check'},input('learn-'+i,'1',{type:'checkbox',checked:!row.critical}),
    el('span',{},el('strong',{},target.question),el('small',{class:'block'},row.value),
      target.scope!=='global'&&el('small',{class:'block'},target.scope==='role'?'This application':state.app.company))));
  return el('section',{class:'group'},el('h2',{},'Save '+rows.length+' answers for next time?'),el('div',{class:'inset padded stack'},boxes),
    el('div',{class:'actions'},button('Save',task(async()=>{
      const chosen=rows.filter((_,i)=>boxes[i].querySelector('input').checked).map(({row})=>row);
      await rpc('answers:save',{applicationId:state.app.id,answers:chosen});
      state.answers=await db.answers.toArray();state.learn=null;render();toast(chosen.length+' answers saved.');
    }),'primary small'),button('Not now',task(async()=>{await db.runtime.delete('learn:'+state.app.id);state.learn=null;render();}),'small')));
}
// A sign-up form: one click fills the email and password; Autofill stays for any other questions on it.
function signUpButtons(fields) {
  const others=fields.filter(row=>!row.filled&&!row.disabled&&!row.consent&&!registrationEmailField(row)&&!['password','checkbox'].includes(row.type));
  return el('div',{class:'stack compact'},
    button('Fill email and password',task(async()=>{
      await ensureApp();
      const r=await rpc('form:registration',pageRef());
      toast(r.count?'Email and password filled. Create the account on the page.':'No empty sign-up fields.');
      await scan();
    }),'primary wide',{disabled:!state.signUp||state.busy}),
    others.length>0&&button('Autofill',task(()=>busyWith(()=>fillPage(),{wait:true})),'wide',{disabled:state.busy}));
}
function formView() {
  const found=state.inspection;
  const promptApp=state.app?.id===promptId ||
    (pendingSubmission?.id===promptId && sameJob(pendingSubmission?.url,found.page));
  const {fields,challenge,login,registration,receipt,embedded,embedAccess}=found;
  const open=requiredOpen(fields);
  const needsYou=found.job.provider==='workday'&&/^application questions\b/i.test(found.step??'')?
    [...open,...fields.filter(row=>!row.required&&!row.filled&&!row.disabled&&row.type==='textarea'&&/^why\b/i.test(row.label))]:open;
  const result=state.result;
  const failed=[...result?.issues??[],...result?.results.filter(row=>row.state==='failed')??[]];
  const unconfirmed=result?.results.filter(row=>row.state==='unconfirmed')??[];
  const sources=result?.results.filter(row=>row.sourceFallback)??[];
  const failedFields=new Set(failed.map(row=>row.id));
  const filled=fields.filter(row=>row.filled&&!row.disabled);
  const optional=fields.filter(row=>!row.filled&&!row.disabled&&!row.required&&canSuggest(row)&&!['file','checkbox'].includes(row.type));
    const screening=state.app?fields.flatMap(row=>{
    if(row.filled||row.disabled) return [];
    const preset=screeningPreset(row,state.app,state.answers);
    if(!preset||!preset.choices&&(!row.required||row.options?.length&&['Yes','No'].some(value=>pickBinaryOption(row.options,value)<0))) return [];
    return [{...preset,row}];
  }):[];
  const questions=[...new Map(screening.map(preset=>[preset.question,preset])).values()];
  const screeningButton=questions.length>0&&button('Set screening answers',()=>setScreeningAnswers(questions),'wide',{disabled:state.busy||challenge||login||!!receipt});
  const notice=(title,text)=>el('div',{class:'notice'},el('strong',{},title),paragraph(text));
  const needsEmbed=embedded&&!embedAccess;
  return [
    challenge&&(found.accessRestricted?notice('Access is temporarily restricted','The employer’s application form is unavailable.'):
      notice('Verification required','Complete it on the page. MeshJob continues afterwards.')),
    login&&notice('Sign in required','Sign in on the page with Chrome Password Manager.'),
    registration&&(state.signUp?notice('Create an account','MeshJob fills your sign-up email and password. Create the account yourself; Chrome Password Manager then saves it for signing in next time.'):
      el('div',{class:'notice'},el('strong',{},'Create an account'),paragraph('Set a sign-up password once in Settings. MeshJob then fills your email and password on sign-up forms.'),
        button('Open Settings',task(()=>fullView('#settings/registration')),'small'))),
    jobCard(state.app,false),
    postingScreening(),
    el('section',{class:'group'},
      el('p',{class:'progress','aria-live':'polite'},[found.job.provider==='workday'&&found.step,fields.length?fields.length+' fields · '+open.length+' required to fill':
        canPrepareRows(found,state.config.profile)||canFillInlineHistory(found,state.config.profile)?'Ready to add profile entries':!found.accessRestricted&&'Waiting for the form…'].filter(Boolean).join(' · ')),
      needsEmbed?button(embedded.provider==='comeet'?'Allow Comeet form':'Allow Greenhouse form',task(async()=>{await permit([embedded.origin+'/*'],['webNavigation']);await scan();}),'primary wide'):
        state.busy?el('div',{class:'actions'},el('span',{class:'subtle',role:'status'},'Filling…'),button('Stop',task(stopFill),'small')):
          registration?signUpButtons(fields):
          button(state.app&&found.job.provider==='workday'&&found.step?'Fill this page':'Autofill',task(()=>busyWith(()=>fillPage(),{wait:true})),'primary wide',{disabled:!canFillPage(found,state.config.profile)||challenge||login||!!receipt}),
      // After a submit without a receipt, Submitted? sits directly under the Autofill button.
      promptId&&promptApp&&submissionPrompt,
      screeningButton),
    needsYou.length>0&&list('Needs you',needsYou.slice(0,30).map(row=>el('li',{},el('button',{type:'button',class:'row-button',onclick:task(()=>focusField(row.id))},
      el('span',{},screeningPreset(row,state.app??found.job,state.answers)?.short||screeningQuestion(row.label)?.short||row.label?.slice(0,420)||'Unlabeled field',officeHint(row)),
      el('small',{},row.consent?'Review on page':failedFields.has(row.id)?'See fill result':row.type==='file'?'Upload':
        row.critical||preferenceQuestion(row.label)?'Your answer':result?'No matching saved answer':''))))),
    state.claude&&result&&optional.length+open.filter(canSuggest).length>0&&!state.suggestions&&
      button('Suggest answers',task(suggest),'wide',{disabled:state.busy}),
    state.suggestions?.length>0&&el('section',{class:'group'},el('h2',{},'Suggestions'),el('ul',{class:'inset'},state.suggestions.map(row=>
      el('li',{},el('label',{class:'check'},input('approve',row.id,{type:'checkbox',checked:state.approved.has(row.id),
        onchange:event=>{event.target.checked?state.approved.add(row.id):state.approved.delete(row.id);}}),
        el('span',{},el('strong',{},row.label),el('small',{class:'block'},row.value),el('small',{class:'block'},row.basis)))))),
      el('form',{onsubmit:task(event=>{event.preventDefault();return fillApproved(new FormData(event.currentTarget).has('remember'));})},
        state.suggestions.some(row=>row.choice)&&check('remember','Save confirmed choices for this application'),
        el('button',{type:'submit',class:'button primary small'},'Fill selected'))),
    failed.length>0&&list('Could not fill',failed.map(row=>el('li',{},el('span',{},row.label),el('small',{},row.error)))),
    unconfirmed.length>0&&list('Check attachments',unconfirmed.map(row=>el('li',{},el('span',{},row.label),el('small',{},row.error)))),
    sources.length>0&&list('Fallback choices',sources.map(row=>el('li',{},el('span',{},row.label),el('small',{},row.sourceFallback)))),
    filled.length>0&&el('details',{class:'group'},el('summary',{},filled.length+
      (found.job.provider==='workday'&&normalized(found.step)==='my experience'?' fields with values':' filled')),el('ul',{class:'inset'},filled.map(row=>
      el('li',{},screeningPreset(row,state.app??found.job,state.answers)?.short||screeningQuestion(row.label)?.short||row.label)))),
    submissionView(),learnView()
  ];
}
const submissionPrompt=el('section',{class:'submission-prompt',hidden:true,'aria-label':'Application submission'});
const workspace=el('main',{class:'workspace panel stack'});
// Rescans rebuild the panel. Keep the pressed button mounted until its click can complete.
let pressingSubmission=false;
submissionPrompt.addEventListener('pointerdown',event=>{
  if(event.target.closest('button')) pressingSubmission=true;
});
for(const type of ['pointerup','pointercancel','blur']) window.addEventListener(type,()=>{
  if(!pressingSubmission) return;
  setTimeout(()=>{pressingSubmission=false;render();},0);
});
let promptId;
function renderSubmission() {
  const app=pendingSubmission??state.app;
  const id=app?.submission==='needs_check'?app.id:null;
  if(promptId===id) return;
  promptId=id;
  submissionPrompt.hidden=!id;
  submissionPrompt.replaceChildren(...(id?[el('div',{class:'inline-question'},el('span',{},'Submitted?'),
    button('Yes',task(()=>submitted(id,true)),'primary'),button('No',task(()=>submitted(id,false))))]:[]));
}
root.append(el('header',{class:'app-header'},el('div',{class:'header-inner'},
  el('span',{class:'brand'},el('img',{alt:'',src:'icons/icon32.png'}),'MeshJob'),
  button('Dashboard',task(()=>fullView(state.app?'#tracker/'+state.app.id:'')),'quiet small',{title:'Open the MeshJob Dashboard'}))),workspace);
function render() {
  if(pressingSubmission) return;
  renderSubmission();
  const current=mode();
  const content=current==='loading'?el('p',{role:'status',class:'subtle'},'Reading this page…'):
    current==='access'?accessView():current==='posting'?postingView():current==='form'?formView():homeView();
  const focus=document.activeElement;
  const selector=workspace.contains(focus)&&focus.name?`[name="${CSS.escape(focus.name)}"]`:null;
  workspace.dataset.mode=current;
  const posting=officialPosting(state.tab?.url);
  const importJob=posting&&!state.app&&!state.related&&button('Import official job',task(()=>
    fullView('#discover/import/'+encodeURIComponent(posting.url))),'wide');
  const nodes=[importJob,content].flat().filter(item=>item instanceof Node);
  // A redirect can leave the page without a job card while its submission is still pending.
  if(promptId&&!nodes.some(node=>node.contains(submissionPrompt))) {
    const app=pendingSubmission??state.app;
    nodes.unshift(el('section',{class:'card'},
      el('div',{class:'card-head'},el('div',{},el('h1',{},app.title||'Untitled job'),paragraph(app.company,'subtle'))),
      submissionPrompt));
  }
  workspace.replaceChildren(...nodes);
  if(selector) workspace.querySelector(selector)?.focus({preventScroll:true});
}
render();
void initialize().catch(error=>{state.loading=false;state.issue=error.message;render();}).finally(()=>{if(scanPending)scheduleScan();});
function scheduleScan() {
  scanPending=true;
  if(scanQueued||autoScanning||!state.config)return;
  scanQueued=true;
  queueMicrotask(()=>{
    scanQueued=false;
    if(state.busy||state.editing||document.activeElement?.matches?.('input,select')&&workspace.contains(document.activeElement)) return;
    scanPending=false;autoScanning=true;
    void scan({keepResult:true}).finally(()=>{autoScanning=false;if(scanPending)scheduleScan();});
  });
}
function pageTransition(id,url) {
  const differentTab=activeTab!==id;
  const differentJob=differentTab || url && !sameJob(lastPage,url);
  if(state.busy&&!differentJob)return;
  if(state.busy) {
    state.cancelled=true;
    void rpc('form:stop',{tabId:state.tab.id,documentId:state.inspection?.formDocumentId}).catch(()=>{});
  }
  activeTab=id;
  if(differentTab||url) watchSubmission(id,url);
  ++state.revision;
  watch(null);
  if(differentJob) {clearJob();lastPage=null;window.scrollTo(0,0);}
  state.result=null;state.suggestions=null;state.inspection=null;state.loading=true;
  render();
}
chrome.tabs.onActivated.addListener(({tabId,windowId})=>{
  if(pinnedTab||windowId!==panelWindow)return;
  pageTransition(tabId);
  scheduleScan();
});
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(id!==activeTab||!pinnedTab&&(tab.windowId!==panelWindow||!tab.active))return;
  const changed=change.url && change.url!==lastPage;
  if(change.status==='loading'||changed) pageTransition(id,change.url);
  if(change.url||change.status==='complete') scheduleScan();
});
chrome.tabs.onReplaced.addListener((added,removed)=>{
  if(removed===activeTab) {pageTransition(pinnedTab??added);scheduleScan();}
});
chrome.permissions.onAdded.addListener(()=>{void refreshStatus().then(scheduleScan);});
chrome.permissions.onRemoved.addListener(scheduleScan);
// A sign-up password set in Settings enables the fill here without reopening the panel.
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.registrationPassword) void refreshStatus().then(render);});
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(pinnedTab||message?.type!=='panel:access'||sender.id!==chrome.runtime.id||message.windowId!==panelWindow) return false;
  if(message.tabId!==activeTab) {pageTransition(message.tabId);}
  scheduleScan();respond(true);
  return false;
});
