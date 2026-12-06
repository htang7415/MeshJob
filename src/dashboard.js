import { LIST_LEAD_EMPLOYERS, manualOfficialPosting, officialPosting } from './official-postings.js';
import { unverifiedListJob } from './list-lead.js';
import { liveQuery } from 'dexie';
import { db, settings } from './db.js';
import { checkMinutes, countriesIn, lastChecked, needsAttention, freshness, httpUrl, JOB_DESCRIPTION_LIMIT, normalized, postingCalendarDay, preferenceDecision, STAGES, uid } from './domain.js';
import { computeDiscover, trackedDiscoverJobs } from './discover-results.js';
import { BOARD_API_ORIGINS, detectSource, workdayAgeLabel } from './sources.js';
import { analyze, claudeSearchJobIds, claudeSearchYield, statsPeriod } from './stats.js';
import { applicationOnlyAnswer, retiredWorkAnswer } from './form-rules.js';
import { applicationHistory, changeStage, deleteApplication, saveApplication, SOURCE_CHOICES, stageChangeMessage, undoEvent } from './tracker.js';
import { applicationCSV, csvPreview, eventsCSV, importApplicationCSV, jobsCSV, makeBackup, readSources, sourcePack, sourcesCSV } from './portability.js';
import { blank,badge,button,check,dataTable,dateLabel,download,el,field,formDialog,input,link,paragraph,permit,readTokens,rpc,section,select,task,tableCache,textarea,toast,tokenField,watchData } from './ui.js';
import { addMailDialog, mailState, profileView, sectionId, settingsView } from './profile.js';
import { linkStoredMail, mailCandidates, mailSenders, matchesMailSearch, storedMail } from './mail.js';
import { pickResume } from './resumes.js';
import { materialFor, versionLabel } from './materials.js';
import { h1bRecord, h1bText } from './h1b.js';
import { EMPLOYMENT_TYPES, LEVELS, normalizeLevels, PRIORITIES, US_REGION_OPTIONS, WORKPLACE_TYPES } from './preferences.js';
import { LEAD_HEALTH_PREFIX, LEAD_PERMISSION_ORIGINS, leadHealthId, PRIORITY_BOARDS, PRIORITY_CAREERS, PRIORITY_EMPLOYERS, PRIORITY_LEAD_SCAN, priorityCoverage, priorityEmployer } from './priority-employers.js';
import { careerIndex } from './career-indexes.js';
import { JIBE_BOARD_ORIGINS } from './default-job-boards.js';
import { jobrightPosting } from './jobright.js';
import { linkSuggestedApplicationJob, suggestedApplicationJob } from './application-details.js';

const root=document.querySelector('#app');
const tabs=['Discover','Tracker','Stats','Profile','Settings'];
const view={query:'',sort:'match',
  trackQuery:'',mailQuery:'',mailLimit:30,stage:'',trackSort:{key:'applied',dir:-1},includeResolved:false,trackerMode:'table',statsRange:'all',limit:70,columns:{}};
let main,nav,banner,inspector,subscription,routeData,routeKey,openedDetail,screeningTimer;
const selected=()=>{
  const key=location.hash.slice(1).split('/')[0];
  return tabs.find(title=>title.toLowerCase()===key)??'Discover';
};
const detail=()=>decodeURIComponent(location.hash.split('/')[1]??'');
const icon=path=>{
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');
  svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
  const node=document.createElementNS('http://www.w3.org/2000/svg','path');node.setAttribute('d',path);svg.append(node);
  return svg;
};
const ICONS={Discover:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4',Tracker:'M4 6h16M4 12h16M4 18h10',
  Stats:'M5 20V10m7 10V4m7 16v-7',Profile:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8a7 7 0 0 1 14 0',Settings:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z'};
const stageStyle=stage=>['Applied','OA','Interview','Offer','Accepted'].includes(stage)?'ok':['Rejected','Withdrawn'].includes(stage)?'muted':'warn';
const smallSearch=(id,value,label,fn)=>input(id,value,{id,type:'search',placeholder:label,'aria-label':label,oninput:event=>fn(event.target.value)});
const origin=url=>new URL(url).origin+'/*';
const relative=value=>{
  const minutes=(Date.now()-Date.parse(value))/60000;
  if(!Number.isFinite(minutes)) return '';
  if(minutes<60) return Math.max(1,Math.round(minutes))+'m ago';
  if(minutes<48*60) return Math.round(minutes/60)+'h ago';
  return Math.round(minutes/1440)+'d ago';
};
const pageHead=(title,subtitle,actions)=>el('header',{class:'page-head'},el('div',{},el('h1',{},title),typeof subtitle==='string'?paragraph(subtitle):subtitle),actions&&el('div',{class:'actions'},actions));
const menu=(label,items)=>el('details',{class:'menu'},el('summary',{'aria-label':label,title:label},'⋯'),el('div',{},items.filter(Boolean)));

function runDialog(label,type,args,message) {
  const id=uid();
  const status=el('p',{role:'status'},'Working…');
  let running=true;
  const cancel=button('Cancel',task(async()=>{await rpc('operation:cancel',{op:id});status.textContent='Cancelling…';}));
  const {dialog}=formDialog(label,[status,cancel]);
  dialog.addEventListener('cancel',event=>{if(running) {event.preventDefault();cancel.click();}});
  return rpc(type,{...args,op:id}).then(result=>{
    running=false;status.textContent=message(result);
    cancel.replaceWith(button('Close',()=>dialog.close(),'primary'));
    return result;
  },error=>{
    running=false;status.textContent=error.message;
    cancel.replaceWith(button('Close',()=>dialog.close(),'primary'));
  });
}
// Right-hand inspector instead of modal dialogs (spec 2).
function openInspector(title,children) {
  inspector.replaceChildren(el('div',{class:'inspector-head'},el('h2',{},title),button('×',closeInspector,'icon',{'aria-label':'Close'})),...[children].flat().filter(Boolean));
  inspector.hidden=false;inspector.setAttribute('aria-label',title);
  inspector.querySelector('button')?.focus({preventScroll:true});
}
function closeInspector() {inspector.hidden=true;inspector.replaceChildren();}
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!inspector.hidden&&!document.querySelector('dialog[open]')) closeInspector();});
document.addEventListener('click',event=>{
  for(const open of document.querySelectorAll('details.menu[open]')) if(!open.contains(event.target)||event.target.closest('.menu>div .button')) open.open=false;
});
function redrawResults() {
  if(!routeData) return;
  const container=document.getElementById('view-results');
  if(!container) return;
  container.replaceChildren(...(selected()==='Discover'?discoverResults(routeData):trackerResults(routeData)));
}
function navigation() {
  nav=el('nav',{'aria-label':'Main navigation'},tabs.slice(0,4).map(title=>el('a',{href:'#'+title.toLowerCase()},icon(ICONS[title]),title)));
  const settingsLink=el('a',{href:'#settings'},icon(ICONS.Settings),'Settings');
  banner=el('div',{class:'banner',hidden:true});
  main=el('main',{id:'main',class:'workspace',tabindex:'-1'},paragraph('Opening MeshJob…'));
  inspector=el('aside',{class:'inspector',hidden:true,role:'complementary'});
  root.replaceChildren(el('div',{class:'shell'},
    el('aside',{class:'side-nav'},el('a',{class:'brand',href:'#discover'},el('img',{src:'icons/icon32.png',alt:''}),'MeshJob'),nav,el('div',{class:'spacer'}),
      el('nav',{'aria-label':'Settings'},settingsLink)),
    el('div',{},el('div',{class:'workspace',style:'padding-bottom:0'},banner),main)),inspector);
}
// The bundled H-1B history (h1b.js), read once when Discover first opens.
let h1bTable=null, h1bLoading=null;
const loadH1b=()=>h1bLoading??=fetch(chrome.runtime.getURL('h1b.json')).then(response=>response.json()).then(data=>{h1bTable=data;}).catch(()=>{});
// Only for a posting that says nothing itself: a stated policy always comes first.
const h1bHint=job=>!job.sponsorship?.status||job.sponsorship.status==='Unknown'?h1bRecord(h1bTable,job.company):null;
const sponsorWanted=config=>config.preferences.sponsorship==='Required';
// Tables each page shows. Lease and directory writes from every scheduler tick leave the pages alone.
const PAGE_TABLES={Discover:['settings','jobs','applications','sources'],Tracker:['settings','applications','events','materials','runtime'],
  Stats:['settings','applications','events','jobs'],Settings:['settings','materials','answers','runtime','usage']};
const discoverJobs=tableCache(db.jobs,job=>job.active||job.lead||job.hidden);
async function pageData(tab) {
  if(tab==='Discover') {
    const [config,jobs,apps,sources]=await Promise.all([settings(),discoverJobs(),db.applications.toArray(),db.sources.toArray(),loadH1b()]);
    // Discover uses the queue to count otherwise matching jobs awaiting country evidence (spec 3.4).
    const screening=new Set((await db.runtime.where('kind').equals('candidate').filter(row=>row.expiresAt>=Date.now()).toArray()).map(row=>row.jobId));
    return {config,jobs,apps,sources,screening};
  }
  const config=await settings();
  if(tab==='Tracker') {
    const [apps,events,mailHealth,senders]=await Promise.all([db.applications.toArray(),db.events.toArray(),db.runtime.get('health:gmail'),mailSenders()]);
    const resumeIds=new Set();
    for(const app of apps) {
      const ref=app.materials?.resume;
      if(ref?.id&&!ref.external) resumeIds.add(ref.id);
    }
    const resumes=await db.materials.bulkGet([...resumeIds]);
    const resumeLabels=new Map(resumes.filter(row=>row?.type==='resume'&&!row.archived).map(row=>[row.id,row.label||row.name]));
    return {config,apps,events,mailHealth,senders,resumeLabels};
  }
  if(tab==='Stats') {
    const [applications,events,jobIds]=await Promise.all([
      db.applications.toArray(),db.events.toArray(),claudeSearchJobIds(Date.now())
    ]);
    return {config,applications,events,searchYield:claudeSearchYield(jobIds,applications)};
  }
  const [materials,answers,health,usage]=await Promise.all([db.materials.filter(row=>!row.archived).toArray(),db.answers.toArray(),db.runtime.get('health:gmail'),db.usage.toArray()]);
  return {config,materials,answers,health,usage};
}
function updateHeader(config) {
  for(const a of root.querySelectorAll('.side-nav nav a')) {
    if(a.textContent===selected())a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  }
  banner.hidden=config.mode==='Active';
  if(config.mode!=='Active') banner.replaceChildren(el('span',{},'Search '+config.mode.toLowerCase()+'. Automatic checks and alerts are off.'),
    button('Search status',()=>searchMode(config),'small',{'aria-label':'Search '+config.mode.toLowerCase()}));
}
function render(data,force=false) {
  routeData=data;
  updateHeader(data.config);
  const tab=selected();
  const editing=main.contains(document.activeElement)&&document.activeElement?.matches('input,textarea,select,button,a');
  const sectioned=['Profile','Settings'].includes(tab);
  if(!force&&editing&&document.querySelector('#view-results')&&!sectioned) {redrawResults();performance.mark('meshjob-render');return;}
  // Typing in a form is never interrupted by a redraw.
  if(!force&&sectioned&&main.contains(document.activeElement)&&document.activeElement?.matches('input,textarea,select')) return;
  const content=tab==='Discover'?discover(data):tab==='Tracker'?tracker(data):tab==='Stats'?stats(data):tab==='Profile'?profileView(data):
    settingsView(data,{backup,storageHelp,searchMode,discoveryPreferences});
  main.replaceChildren(content);
  performance.mark('meshjob-render');
  const target=detail();
  if(target&&openedDetail!==location.hash) {
    openedDetail=location.hash;
    if(tab==='Tracker'&&target!=='actions') {const app=data.apps.find(row=>row.id===target);if(app) void showApplication(app);}
    if(tab==='Tracker'&&target==='actions') document.querySelector('#action-queue')?.scrollIntoView({block:'start'});
    if(tab==='Discover') {
      if(target==='import') {
        let url;
        try {url=decodeURIComponent(location.hash.split('/')[2]??'');} catch { /* Ignore a malformed import link. */ }
        const posting=officialPosting(url);
        history.replaceState(null,'','#discover');
        officialJobDialog(posting?.company,posting?.url);
      } else {
        const job=data.jobs.find(row=>row.id===target);
        if(job) {
          const app=trackedDiscoverJobs(data).get(job.id);
          if(app) location.hash='#tracker/'+encodeURIComponent(app.id);
          else jobDetails(job,data.config);
        }
      }
    }
    if(sectioned) requestAnimationFrame(()=>document.getElementById(sectionId(tab.toLowerCase(),target))?.scrollIntoView({block:'start'}));
  }
}
function navigate(force=false) {
  const tab=selected();
  if(routeKey===tab&&!force&&routeData) {render(routeData,true);return;}
  clearTimeout(screeningTimer);
  // Another page opens at its top.
  if(routeKey&&routeKey!==tab) window.scrollTo(0,0);
  routeKey=tab;routeData=null;view.limit=70;view.columns={};
  if(tab==='Tracker') rpc('mail:relink').catch(()=>{});
  subscription?.unsubscribe();
  subscription=watchData(PAGE_TABLES[tab]??PAGE_TABLES.Settings,()=>pageData(tab),{
    next:data=>{if(routeKey===tab)render(data,force);force=false;},
    error:error=>main.replaceChildren(blank('Local database unavailable',error.message,button('Retry',()=>navigate(true))))
  });
}
navigation();
navigate(true);
window.addEventListener('hashchange',()=>{if(location.hash==='#main') return;openedDetail=null;closeInspector();navigate();});

function searchMode(config) {
  const mode=select('mode',['Active','Paused','Finished'],config.mode);
  const {dialog}=formDialog('Search status',[
    field('Mode',mode),paragraph('Paused and Finished stop automatic checks, AI, Gmail sync and alerts. Your data stays available.')
  ],async ({mode})=>{
    if(mode==='Finished'&&config.mode!=='Finished') {dialog.close();await finishSearch();return false;}
    await rpc('mode:set',{mode});toast('Search is '+mode.toLowerCase()+'.');
  },'Update');
}
async function finishSearch() {
  const apps=await db.applications.toArray();
  formDialog('Finish your job search',[
    paragraph('Stop scheduled checks and notifications. Requests already sent may still finish or be billed.'),
    field('Accepted application · optional',select('accepted',[['','Choose an application'],...apps.filter(app=>['Offer','Accepted'].includes(app.status)).map(app=>[app.id,app.company+' · '+app.title])],'')),
    button('Download a backup first',task(backup),''),
    check('confirm','I want to stop scheduled services.')
  ],async ({accepted,confirm})=>{
    if(!confirm) throw new Error('Confirm that you want to stop scheduled services.');
    if(accepted) await changeStage(accepted,'Accepted');
    await rpc('mode:set',{mode:'Finished',confirm:true});
    toast('Search finished. Your data stays available.');
  },'Finish search');
}
async function backup() {
  toast('Preparing a backup with your personal data and PDFs…');
  download('meshjob-backup.zip',await makeBackup(),'application/zip');
  toast('Backup prepared.');
}
function storageHelp() {
  formDialog('Local storage',[
    paragraph('Applications, answers and PDFs stay in this Chrome profile. Export a backup before uninstalling.'),
    button('Download backup',task(backup),'primary')
  ]);
}

const preferenceLists=['titles','locations','seniority','employmentType','workMode'];
const optionalNumber=value=>value===''||value==null?null:Number(value);
function readPreferences(values) {
  return {
    // Alternative titles are kept by MeshJob (ensureTitleAliases) and are not part of this form, so saving keeps them.
    ...Object.fromEntries([...preferenceLists,'excludeTitles','excludeCompanies'].map(key=>[key,readTokens(values,key)])),
    sponsorship:values.sponsorship||'Unspecified',maxYears:optionalNumber(values.maxYears),minimumPay:optionalNumber(values.minimumPay),
    period:values.period||'year',
    ...(values.freshnessHours ? {freshnessHours:Number(values.freshnessHours)} : {})
  };
}
function preferencesForm(p) {
  const regions=tokenField('locations','Regions or cities',p.locations,{choices:US_REGION_OPTIONS,placeholder:'Add a region, state, or city'});
  return el('div',{class:'stack large'},
    tokenField('titles','Target job titles',p.titles,{placeholder:'Software engineer, Data analyst'}).root,
    el('div',{class:'form-grid'},regions.root,
      tokenField('seniority','Level',normalizeLevels(p.seniority),{choices:LEVELS,custom:false}).root,
      tokenField('workMode','Workplace type',p.workMode,{choices:WORKPLACE_TYPES,custom:false}).root,
      field('Visa sponsorship',select('sponsorship',[['Unspecified','No preference'],'Required','Not required'],p.sponsorship)),
      field('Posted or discovered',select('freshnessHours',[
        ['24','Past 24 hours'],['72','Past 3 days'],['168','Past week'],['720','Past month'],
        ...([24,72,168,720].includes(p.freshnessHours)?[]:[[String(p.freshnessHours),'Past '+p.freshnessHours+' hours']])
      ],String(p.freshnessHours)))),
    el('details',{class:'more'},el('summary',{},'More'),el('div',{class:'form-grid'},
      tokenField('excludeTitles','Exclude title words',p.excludeTitles,{placeholder:'Senior, Manager'}).root,
      tokenField('excludeCompanies','Exclude companies',p.excludeCompanies,{}).root,
      field('Maximum experience a job can require',input('maxYears',p.maxYears??'',{type:'number',min:0,max:40,placeholder:'Any number of years'})),
      tokenField('employmentType','Employment type',p.employmentType,{choices:EMPLOYMENT_TYPES,custom:false}).root,
      field('Minimum pay (USD)',input('minimumPay',p.minimumPay??'',{type:'number',min:0,placeholder:'Any'})),
      field('Per',select('period',[['year','Year'],['month','Month'],['hour','Hour']],p.period??'year'))))
  );
}
function discoveryPreferences() {
  formDialog('Preferences',[preferencesForm(routeData.config.preferences)],async values=>{
    await rpc('settings:update',{config:{preferences:readPreferences(values)}});
    view.limit=70;
    redrawResults();
    toast('Preferences saved.');
  },'Save preferences');
}
const WINDOWS={24:'Past 24 hours',72:'Past 3 days',168:'Past week',720:'Past month'};
const windowLabel=hours=>WINDOWS[hours]??'Past '+hours+' hours';
// Preferences read as chips; any chip opens Preferences.
function preferenceChips(p) {
  const titles=p.titles.length?p.titles[0]+(p.titles.length>1?' +'+(p.titles.length-1):''):'All roles';
  const chips=[titles,...normalizeLevels(p.seniority),windowLabel(p.freshnessHours)];
  return el('div',{class:'chips','aria-label':'Discovery preferences'},chips.map(label=>
    el('button',{type:'button',class:'chip',onclick:()=>discoveryPreferences()},label)));
}
// Scores only appear when Claude is connected and matching is on; read once per visit.
let scoringReady=false;
function refreshScoring(config) {
  rpc('integrations:status').then(status=>{
    const next=!!status?.claude&&!!config.autoMatch;
    if(next!==scoringReady) {scoringReady=next;redrawResults();}
  },()=>{});
}
function discover(data) {
  const {config}=data;
  refreshScoring(config);
  return el('div',{class:'discover'},
    pageHead('Discover',sourceStatus(data),[
      button('Preferences',()=>discoveryPreferences()),
      menu('More actions',[button('Import official job',()=>officialJobDialog()),button('Manage sources',()=>sourceDialog(data)),
        button('Refresh',()=>runDialog('Refresh sources','sources:refresh',{},r=>r.checked+' sources checked.'+(r.errors.length?' '+r.errors.length+' need attention.':'')))])
    ]),
    preferenceChips(config.preferences),
    el('div',{class:'toolbar'},
      smallSearch('discover-query',view.query,'Search roles or companies',value=>{view.query=value;view.limit=70;redrawResults();}),
      el('div',{class:'segmented','aria-label':'Sort by'},[['match','Best match'],['recent','Recent']].map(([key,label])=>button(label,event=>{
        view.sort=key;view.limit=70;
        for(const control of event.currentTarget.parentElement.children)control.setAttribute('aria-pressed',String(control===event.currentTarget));
        redrawResults();
      },'',{'aria-pressed':String(view.sort===key)})))),
    el('div',{id:'view-results'},discoverResults(data)));
}
const PLATFORMS={greenhouse:'Greenhouse',ashby:'Ashby',lever:'Lever',workday:'Workday',smartrecruiters:'SmartRecruiters',workable:'Workable',oracle:'Oracle Recruiting',jibe:'iCIMS Jibe',atlassian:'Atlassian Careers',careers:'Careers sites'};
const FEEDS={github:'list',hn:'Hacker News',rss:'feed'};
const employerSources=sources=>sources.filter(source=>!FEEDS[source.provider]);
const attention=(source,config)=>needsAttention(source,undefined,config.mode==='Active'?{activeSince:config.modeChangedAt}:{paused:true});
function sourceStatus(data) {
  const failing=data.sources.filter(source=>source.enabled&&attention(source,data.config)).length;
  return failing?el('p',{class:'source-status'},
    el('button',{type:'button',class:'inline-link',onclick:()=>sourceDialog(data)},failing===1?'1 source needs attention':failing+' sources need attention')):null;
}
root.addEventListener('change',event=>{
  const target=event.target;
  const keys={discoverSort:'sort',resolved:'includeResolved'};
  const viewKey=keys[target.name];
  if(!viewKey||target.closest('dialog')||['Profile','Settings'].includes(selected())) return;
  view[viewKey]=target.type==='checkbox'?target.checked:target.value;
  view.limit=70;redrawResults();
});
function discoverResults(data) {
  const {checking,nextScreeningExpiry,at,hasListings,count,includesUndated,hasMore,sections}=computeDiscover(data,{
    query:view.query,sort:view.sort,limit:view.limit,targeted:selected()==='Discover'?detail():'',h1bHint
  });
  clearTimeout(screeningTimer);
  if(checking) screeningTimer=setTimeout(redrawResults,Math.max(0,nextScreeningExpiry-Date.now()));
  return [
    el('div',{class:'results-bar inline-group'},el('strong',{},count.toLocaleString()+' '+(count===1?'role':'roles')),
      ' · '+windowLabel(data.config.preferences.freshnessHours).toLowerCase(),
      includesUndated&&' · includes undated postings',
      checking>0&&' · '+checking.toLocaleString()+' being checked'),
    count?sections.map(section=>el('section',{class:'job-section'},
      section.label&&el('h2',{},section.label),
      el('ul',{class:'result-list','aria-label':section.label?section.label+' jobs':'Discovered jobs'},section.rows.map((row,index)=>
        jobRow(row,data.config,at,view.sort==='recent'&&index>0&&normalized(section.rows[index-1].job.company)===normalized(row.job.company)))))) :
      blank(normalized(view.query)?'No matching jobs in MeshJob':hasListings?'No new matching jobs':'Waiting for the first job checks',
        normalized(view.query)?'Try a different term or adjust your filters. Sources update in the background.':
          data.config.mode==='Active'?'Postings appear here as automatic checks finish.':'Automatic job checks are paused.'),
    hasMore&&el('div',{class:'actions',style:'margin-top:12px'},button('Show more',()=>{view.limit+=70;redrawResults();}))
  ].flat().filter(Boolean);
}
function whyShown(job,config) {
  const decision=preferenceDecision(job,config.preferences);
  return [decision.matched&&'Matches “'+decision.matched+'”',decision.unknown.length&&'Not stated: '+decision.unknown.join(', ').toLowerCase()].filter(Boolean).join(' · ');
}
// A soft tinted square with the company's initial; no logos are fetched, so browsing reveals nothing to third parties.
function monogram(company) {
  const name=String(company||'?').trim();
  let sum=0;for(const char of name) sum=(sum*31+char.charCodeAt(0))>>>0;
  return el('span',{class:'monogram hue-'+(sum%6),'aria-hidden':'true'},(name.match(/\p{L}|\p{N}/u)?.[0]??'?').toUpperCase());
}
const salaryText=salary=>salary?.max?(salary.currency||'')+' '+(salary.min&&salary.min!==salary.max?Math.round(salary.min/1000)+'–':'')+Math.round(salary.max/1000)+'k'+(salary.period&&salary.period!=='year'?'/'+salary.period:''):null;
const places=jobs=>{
  const names=[...new Set(jobs.map(job=>job.location).filter(Boolean))];
  return names.length>3?names.slice(0,2).join(', ')+' +'+(names.length-2):names.join(', ');
};
// Only known facts appear; a missing level says so once, everything else unknown is simply absent.
function facts(job,config) {
  const levelWanted=normalizeLevels(config.preferences.seniority).length>0;
  const sponsor=job.sponsorship?.status;
  return [job.seniority||levelWanted&&'Level not stated',job.minYears!=null&&job.minYears+'+ years',job.workMode,salaryText(job.salary),
    sponsor&&sponsor!=='Unknown'&&(sponsor==='Not Supported'?'No sponsorship':'Sponsorship '+sponsor.toLowerCase()),
    sponsorWanted(config)&&h1bHint(job)&&'Sponsored H-1B before'].filter(Boolean);
}
function scoreView(job) {
  if(job.match) return el('div',{class:'score'+(job.match.score>=85?' high':''),title:'Match score'},el('strong',{},job.match.score),el('span',{},'match'));
  if(scoringReady&&job.official&&!job.detailError&&!job.analysisError) return el('div',{class:'score pending'},el('span',{},'Scoring…'));
  return null;
}
const postingLink=(job,style)=>link(jobrightPosting(job.url)?'View on Jobright':'Apply',job.url,style);
function jobRow({job,others},config,at,continued) {
  const recentOnly=config.preferences.freshnessHours<=24;
  const fresh=!recentOnly&&freshness(job,24,at,at)==='verified';
  const chips=facts(job,config);
  const high=(job.match?.score??0)>=80;
  return el('li',{class:'job-row'+(continued?' continued':''),'data-highlight':String(detail()===job.id)},
    continued?el('span',{class:'monogram blank','aria-hidden':'true'}):monogram(job.company),
    el('div',{class:'job-body'},
      el('div',{class:'inline-group'},el('button',{type:'button',class:'job-title',onclick:()=>jobDetails(job,config)},job.title),
        fresh&&badge('New','ok'),
        job.identityReview&&badge('Identity needs review','warn'),job.hidden&&badge('Hidden')),
      el('p',{class:'meta'},[job.company,places([job,...others]),
        unverifiedListJob(job)&&job.attribution,
        workdayAgeLabel(job,at)??postingCalendarDay(job)??(
        job.official&&freshness(job,config.preferences.freshnessHours,at,at)==='unknown'?'Posting date unknown':
        job.careerIndexId&&job.lastAbsentAt&&!job.postedAt?'First seen '+relative(job.firstSeenAt):
        unverifiedListJob(job)?job.listedAt?'Listed '+relative(job.listedAt):'First seen '+relative(job.firstSeenAt):
          relative(job.postedAt||job.postedAfter||job.listedAt||job.firstSeenAt))].filter(Boolean).join(' · ')),
      chips.length>0&&el('div',{class:'facts'},chips.map(label=>el('span',{class:'fact'},label)))),
    el('div',{class:'row-end'},
      scoreView(job),
      el('div',{class:'row-tools'},
        button(job.hidden?'Unhide':'Hide',task(()=>db.jobs.where('id').anyOf([job,...others].map(item=>item.id)).modify({hidden:!job.hidden})),'quiet small',{'aria-label':(job.hidden?'Unhide ':'Hide ')+job.title}),
        postingLink(job,high?'button primary small':'button small'))));
}
function jobDetails(job,config) {
  const sponsor=job.sponsorship, match=job.match, history=h1bRecord(h1bTable,job.company);
  const bar=(label,value)=>el('div',{class:'subscore'},el('span',{},label),el('span',{class:'bar'},el('span',{style:'width:'+Math.max(0,Math.min(100,value))+'%'})),el('span',{},value));
  const pair=(label,value)=>value?[el('dt',{},label),el('dd',{},value)]:null;
  // The resume the score was made with; a deleted one keeps its version so the score stays explainable.
  const scored=match?.resumeId?el('dd',{}):null;
  if(scored) db.materials.get(match.resumeId).then(row=>{scored.textContent=versionLabel({label:row?.label||row?.name||'Deleted resume',revision:match.resumeRevision});});
  openInspector(job.title,[
    el('div',{class:'detail-head'},monogram(job.company),el('div',{class:'stack compact'},el('strong',{},job.company||'Unknown company'),paragraph(job.location||'','meta')),
      match&&el('div',{class:'score'+(match.score>=85?' high':'')},el('strong',{},match.score),el('span',{},'match'))),
    el('div',{class:'actions'},postingLink(job,'button primary'),
      button('Mark as applied',()=>formDialog('Mark as applied',[
        field('Actual submission date · optional',input('date','',{type:'datetime-local'}))
      ],async values=>{
        await saveApplication(null,{jobId:job.id,submittedAt:values.date?new Date(values.date).toISOString():null});
        if(detail()===job.id) location.hash='#discover';
        closeInspector();
        toast('Marked as applied.');
      },'Mark as applied')),
      button(job.hidden?'Unhide':'Hide',task(async()=>{await db.jobs.update(job.id,{hidden:!job.hidden});closeInspector();}),'quiet'),
      job.jd&&button(match?'Score again':'Evaluate with Claude',task(async()=>{await rpc('job:evaluate',{id:job.id});jobDetails(await db.jobs.get(job.id),config);}),'quiet')),
    match&&el('div',{class:'subscores'},bar('Skills',match.skills),bar('Experience',match.experience),bar('Level',match.seniority),bar('Domain',match.domain)),
    match&&(match.strengths.length||match.gaps.length)&&el('ul',{class:'fit-list'},
      match.strengths.slice(0,3).map(item=>el('li',{class:'plus'},item)),match.gaps.slice(0,3).map(item=>el('li',{class:'minus'},item))),
    el('dl',{class:'detail-list'},
      pair('Level',job.seniority||'Not stated'),pair('Experience',job.minYears!=null&&job.minYears+'+ years'),pair('Workplace',job.workMode),
      pair('Salary',salaryText(job.salary)),pair('Sponsorship',sponsor?.status),
      pair('H-1B history',history&&h1bText(history)),
      scored&&[el('dt',{},'Scored with'),scored],
      pair('Posted',workdayAgeLabel(job)??postingCalendarDay(job)??(job.postedAt?dateLabel(job.postedAt):null)),
      pair('First seen',dateLabel(job.firstSeenAt)),
      pair('Discovered via',unverifiedListJob(job)||job.attribution==='Jobright'?job.attribution:null),
      pair('Appeared between',job.lastAbsentAt&&dateLabel(job.lastAbsentAt)+' and '+dateLabel(job.firstSeenAt)),
      job.dateEvidence&&[el('dt',{},'Date source'),el('dd',{},job.dateEvidence.kind||'Source',' · ',link('Open',job.dateEvidence.url))]),
    paragraph(whyShown(job,config),'why'),
    sponsor?.items?.length>0&&el('ul',{class:'stack compact'},sponsor.items.map(item=>el('li',{},el('small',{},item.scope+' · '+item.text+' '),link('Evidence',item.url)))),
    job.detailError&&paragraph('Couldn’t read the description: '+job.detailError,'meta'),
    job.analysisError&&paragraph(job.analysisError,'meta'),
    job.jd&&el('details',{},el('summary',{},'Job description'),paragraph(job.jd.slice(0,12500),'job-description')),
    button('Add sponsorship evidence',()=>evidenceDialog(job),'quiet small')
  ]);
}
function evidenceDialog(job) {
  formDialog('Add sponsorship evidence',[
    field('Evidence type',select('kind',[['policy','Employer or recruiter policy'],['history','US historical evidence']],'policy')),
    field('Assessment',select('status',['Likely','Not Supported'],'Likely')),field('Evidence URL',input('url','',{type:'url',required:true})),
    field('Evidence date',input('date','',{type:'date'})),field('What does it say?',textarea('text','',{required:true,maxlength:700}))
  ],async values=>{await rpc('job:sponsor',{...values,id:job.id});toast('Evidence added.');});
}

// The platform a job is applied on, from its URL: an ATS, a known careers host, or nothing for a company's own site.
const ATS_PLATFORMS=[[/(?:^|\.)greenhouse\.io$/,'Greenhouse'],[/(?:^|\.)ashbyhq\.com$/,'Ashby'],[/(?:^|\.)lever\.co$/,'Lever'],
  [/(?:^|\.)(?:myworkdayjobs|myworkdaysite)\.com$/,'Workday'],[/(?:^|\.)smartrecruiters\.com$/,'SmartRecruiters'],[/(?:^|\.)workable\.com$/,'Workable'],
  [/^[\w-]+\.fa(?:\.[\w-]+)*\.oraclecloud\.com$/,'Oracle Recruiting']];
function platformOf(url) {
  let address;
  try { address=new URL(url); } catch { return ''; }
  const host=address.hostname;
  if(JIBE_BOARD_ORIGINS.includes(address.origin+'/*')) return PLATFORMS.jibe;
  // A company page that embeds Greenhouse carries gh_jid.
  return ATS_PLATFORMS.find(([pattern])=>pattern.test(host))?.[1] || (address.searchParams.has('gh_jid')?'Greenhouse':'') ||
    HOST_NAMES.find(([part])=>host.includes(part))?.[1] || '';
}
// A location with its country when the location does not name it ("San Francisco · United States").
const placeText=app=>{
  const named=countriesIn(app.location), missing=(app.countries??[]).filter(country=>!named.includes(country));
  return [app.location,...missing].filter(Boolean).join(' · ');
};
function officialJobDialog(company,initialUrl='') {
  const notice=el('div',{'aria-live':'polite'});
  const urlInput=input('url',initialUrl,{type:'url',required:true,placeholder:'https://…',
    oninput:()=>notice.replaceChildren()});
  formDialog('Import official job',[
    company&&link('Open '+company+' Careers',PRIORITY_CAREERS[company]),
    field('Official job URL',urlInput),notice
  ],async ({url},form,dialog)=>{
    const posting=officialPosting(url);
    if(!posting||company&&posting.company!==company) throw new Error('Enter the official link for a specific job'+(company?' at '+company:'')+'.');
    try {
      if(!manualOfficialPosting(posting)) await permit([origin(posting.url)]);
      const result=await rpc('job:official-import',{url:posting.url});
      location.hash='#discover/'+encodeURIComponent(result.id);
      toast(result.added?'Official job imported.':'Official job already in MeshJob.');
      return true;
    } catch(error) {
      notice.replaceChildren(paragraph(error.message),button('Add manually in Tracker',()=>{
        dialog.close();
        applicationEditor(null,'',{company:posting.company,url:posting.url,requisition:posting.id});
      },'small'));
      return false;
    }
  },'Verify and import');
}
function sourceDialog(data) {
  let current=data.sources;
  const rows=el('div',{},paragraph('Loading sources…','meta'));
  const {dialog}=formDialog('Sources',[
    el('div',{class:'actions'},button('Add companies',()=>{dialog.close();companySources();},'primary'),button('Add or test URL',()=>{dialog.close();urlSource();}),
      button('Browse catalog',()=>{dialog.close();catalogDialog();}),
      menu('Import and export',[button('Import source pack',()=>{dialog.close();sourceImport();}),
        button('Export CSV',()=>download('meshjob-sources.csv',sourcesCSV(current))),
        button('Export source pack',()=>download('meshjob-sources.json',JSON.stringify({format:'MeshJob sources',version:1,sources:sourcePack(current)},null,2),'application/json'))])),rows
  ]);
  const live=liveQuery(()=>Promise.all([db.sources.toArray(),db.runtime.where('id').startsWith(LEAD_HEALTH_PREFIX).toArray(),
    db.runtime.get(PRIORITY_LEAD_SCAN),settings(),db.directory.filter(row=>row.state==='waiting').count()])).subscribe(([next,leadHealth,leadScan,config,directory])=>{
    current=next;
    const open=[...rows.querySelectorAll('details[open]')].map(item=>item.className);
    rows.replaceChildren(sourceRows(next,config,data.jobs,directory,leadHealth,leadScan));
    for(const item of rows.querySelectorAll('details')) if(open.includes(item.className)) item.open=true;
  });
  dialog.addEventListener('close',()=>live.unsubscribe(),{once:true});
}
function prioritySources(boards,config,leadHealth=[],leadScan) {
  const groups=new Map(PRIORITY_EMPLOYERS.map(name=>[name,[]]));
  for(const board of boards) groups.get(priorityEmployer(board))?.push(board);
  const candidates=new Map(PRIORITY_BOARDS.map(board=>[board.name,board]));
  const ids=new Set(boards.map(board=>board.id));
  const ready=PRIORITY_BOARDS.filter(board=>!ids.has(board.id));
  const currentSources=new Map();
  const items=[...groups].map(([name,sources])=>{
    const preferred=candidates.get(name);
    const checked=sources.filter(source=>source.enabled&&!source.error&&!source.dormant&&!attention(source,config)&&lastChecked(source));
    const stable=checked.filter(source=>source.consecutiveChecks>=2);
    const current=stable.find(source=>!careerIndex(source))??stable[0];
    const partial=current&&careerIndex(current);
    if(current) currentSources.set(name,current);
    const best=current??checked[0]??sources.find(source=>source.id===preferred?.id&&source.enabled)??sources.find(source=>source.enabled)??sources[0];
    const awaitingSource=!preferred&&PRIORITY_CAREERS[name]&&(!best||[404,410].includes(best.errorStatus));
    const supplemental=manualOfficialPosting({company:name})?undefined:leadHealth.find(row=>row.id===leadHealthId(name));
    const leadCount=leadScan?.expiresAt>Date.now()?leadScan.counts?.[name]:0;
    const state=partial?'Monitoring recent listings':current?'Healthy':supplemental?.error?'Supplemental check failed':
      supplemental?.running?'Checking supplemental lists':supplemental?.result?.confirmed?'Supplemental lists':
      supplemental?.successAt?(supplemental.result?.candidates?'No verified leads':'No recent official links'):
      awaitingSource?'Awaiting authorized source':
      best?.errorStatus===429&&best.enabled?'Rate limited':
      best?.dormant&&best.enabled?'Paused':best?.error&&best.enabled?'Error':checked.length?'Verifying':
      best?.enabled&&lastChecked(best)?'Overdue':best?.enabled?'Waiting':preferred&&!best?'Ready to connect':best?'Off':'Official site only';
    const interval=best?.enabled&&checkMinutes({...best,priority:true});
    const details=[supplemental&&'Public job lists · every hour',supplemental?.error,
      !current&&leadCount>0&&(leadCount===1?'1 official link found':leadCount+' official links found'),
      supplemental?.successAt&&'Last lead scan '+relative(supplemental.successAt),
      supplemental?.result?.readErrors>0&&'Some lists could not be read',
      interval&&(interval<60?'Every '+interval+' min':'Every '+(interval/60)+' h'),
      best&&lastChecked(best)&&'Last success '+relative(lastChecked(best)),
      !checked.length&&best?.error,
      best?.enabled&&best.nextAt&&(best.nextAt>Date.now()?'Next '+new Date(best.nextAt).toLocaleString():'Check due')].filter(Boolean).join(' · ');
    const url=PRIORITY_CAREERS[name]??preferred?.url??best?.url;
    const grantOrigin=LEAD_PERMISSION_ORIGINS[name];
    const connectLeads=grantOrigin&&!supplemental&&!best?.enabled;
    return el('li',{},el('div',{class:'stack tight'},url?link(name,url):el('strong',{},name),details&&el('small',{},details),
      connectLeads&&button('Enable '+name+' job leads',task(async()=>{
        await permit([origin(grantOrigin)]);
        toast(name+' job leads will be checked automatically.');
      }),'small')),
      badge(state,current?'ok':['Error','Overdue','Paused','Rate limited','Supplemental check failed'].includes(state)?'hot':'muted'));
  });
  const connect=entries=>task(async()=>{
    await permit(entries.map(board=>origin(board.endpoint)));
    const count=await rpc('sources:add',{entries:entries.map(board=>({...board,permitted:board.provider==='workday',addedBy:'Priority employers'}))});
    toast(count+' sources connected.');
  });
  const indexes=ready.filter(careerIndex);
  const {healthy,boards:boardCount,monitoring,viaLists}=priorityCoverage(groups,currentSources);
  return el('details',{class:'priority-sources'},el('summary',{},'Priority employers · '+healthy+' / '+boardCount+' boards healthy'+
    (monitoring?' · '+monitoring+' monitoring recent listings':'')+(viaLists?' · '+viaLists+' via job lists':'')),
    ready.length>0&&el('div',{class:'actions'},button('Connect '+ready.length+' priority sources',connect(ready),'small'),
      indexes.length>0&&ready.length>indexes.length&&button('Monitor '+indexes.map(index=>index.name).join(' and '),connect(indexes),'small')),
    el('ul',{class:'inset'},items));
}
// A count per platform and only the sources that need attention; the full list (to change or remove one) stays folded.
function sourceRows(sources,config,jobs=[],directory=0,leadHealth,leadScan) {
  if(!sources.length) return prioritySources([],config,leadHealth,leadScan);
  const failing=sources.filter(row=>row.enabled&&attention(row,config)).sort((a,b)=>a.name.localeCompare(b.name));
  const boards=employerSources(sources), feeds=sources.filter(row=>FEEDS[row.provider]);
  const counts=Object.keys(PLATFORMS).map(key=>[PLATFORMS[key],boards.filter(row=>row.provider===key).length]).filter(([,count])=>count).sort((a,b)=>b[1]-a[1]);
  const number=value=>value.toLocaleString('en-US');
  // One grouped list: what is checked, how often, and how many; counts line up on the right.
  const coverage=(label,count,detail)=>el('li',{class:'coverage-row'},
    el('div',{class:'stack tight'},el('span',{},label),el('small',{},detail)),el('strong',{class:'count'},number(count)));
  const liveLeads=leadScan?.expiresAt>Date.now()?leadScan:null;
  const leadInfo=liveLeads&&el('section',{class:'group'},el('h2',{},'Employer lead checks'),el('ul',{class:'inset'},
    LIST_LEAD_EMPLOYERS.filter(name=>liveLeads?.counts?.[name]>0).map(name=>
      coverage(name,liveLeads.counts[name],'Public job lists')),
    liveLeads?.counts?.['Goldman Sachs']>0&&!leadHealth?.some(row=>row.id===leadHealthId('Goldman Sachs'))&&
      el('li',{},button('Enable Goldman Sachs role checks',task(async()=>{
        await permit([origin(LEAD_PERMISSION_ORIGINS['Goldman Sachs'])]);
        toast('Goldman Sachs role links will be checked automatically.');
      }),'small'))));
  return el('div',{class:'stack large'},
    el('div',{class:'coverage-total'},el('strong',{},number(boards.length+directory)),el('span',{},'employers covered')),
    el('section',{class:'group'},el('h2',{},'Coverage'),el('ul',{class:'inset'},
      coverage('Company boards',boards.length,'Every 10 min – 6 h'+(counts.length?' · '+counts.map(([label,count])=>label+' '+count).join(' · '):'')),
      directory>0&&coverage('Directory',directory,'Every 6–24 h; moves up when it posts a job for you'),
      feeds.length>0&&coverage(feeds.length===1?'Job list':'Job lists',feeds.length,feeds.map(row=>row.name).join(' · ')))),
    prioritySources(boards,config,leadHealth,leadScan),
    leadInfo,
    failing.length?el('section',{class:'group'},el('h2',{},'Needs attention · '+failing.length),el('ul',{class:'inset'},failing.map(sourceRow)))
      :paragraph('All sources are working.','meta'),
    unsupportedPlatforms(jobs),
    el('details',{class:'all-sources'},el('summary',{},'All '+sources.length+' sources'),
      el('ul',{class:'inset'},[...sources].sort((a,b)=>a.name.localeCompare(b.name)).map(sourceRow))));
}
// Where listed jobs live on platforms without an adapter; Claude reads the ones that pass the filters.
const HOST_NAMES=[['oraclecloud.com','Oracle Cloud'],['taleo.net','Taleo'],['icims.com','iCIMS'],['ultipro.com','UltiPro'],['bamboohr.com','BambooHR'],
  ['jobvite.com','Jobvite'],['rippling.com','Rippling'],['eightfold.ai','Eightfold'],['successfactors','SuccessFactors'],['adp.com','ADP'],['paylocity.com','Paylocity'],
  ['avature.net','Avature'],['applytojob.com','JazzHR'],['breezy.hr','Breezy'],['recruitee.com','Recruitee'],['teamtailor.com','Teamtailor'],['dover.com','Dover']];
function unsupportedPlatforms(jobs) {
  const count=new Map();
  for(const job of jobs) {
    if(!job.active||job.official||!job.url||jobrightPosting(job.url)||unverifiedListJob(job)) continue;
    let host='';
    try { host=new URL(job.url).hostname.replace(/^www\./,''); } catch { continue; }
    if(/greenhouse\.io|ashbyhq\.com|lever\.co|myworkdayjobs\.com|myworkdaysite\.com|smartrecruiters\.com|workable\.com|ycombinator\.com/.test(host)) continue;
    const label=HOST_NAMES.find(([part])=>host.includes(part))?.[1]??host.split('.').slice(-2).join('.');
    count.set(label,(count.get(label)??0)+1);
  }
  const top=[...count].sort((a,b)=>b[1]-a[1]).slice(0,8);
  return top.length?el('section',{class:'group'},el('h2',{},'Other platforms'),
    el('div',{class:'inset padded stack compact'},el('div',{class:'facts flush'},top.map(([label,n])=>el('span',{class:'fact'},label+' ',el('b',{},String(n))))),
      el('small',{},'No adapter yet. Claude reads the jobs here that pass your filters.'))):null;
}
function sourceRow(row) {
    const state=row.enabled?(row.dormant?'Paused':row.error?'Error':row.inProgressAt?'Checking':row.lastCompleteAt?'On':'Waiting'):'Off';
    const notPublic=[404,410,422].includes(row.errorStatus)||row.error?.startsWith('This career site disallows automated checks');
    const edit=()=>formDialog(row.name,[
      field('Check interval in minutes',input('interval',row.interval,{type:'number',min:10,max:1440,required:true})),
      check('enabled','Enable this source',row.enabled),
      el('p',{class:'meta'},link('Open careers page',row.url))
    ],async (values)=>{
      if(values.enabled&&!row.enabled) await permit([origin(row.endpoint)]);
      await rpc('sources:edit',{id:row.id,enabled:!!values.enabled,interval:values.interval});toast('Source updated.');
    });
    return el('li',{},el('div',{class:'stack tight'},el('div',{class:'inline-group'},el('strong',{},row.name),badge(state,state==='Error'?'hot':state==='On'?'ok':'muted')),
      el('small',{},[row.lastCompleteAt&&'checked '+relative(row.lastCompleteAt),row.addedBy&&row.addedBy!=='You'&&'added by '+row.addedBy].filter(Boolean).join(' · ')),
      row.dormant?el('small',{class:'meta'},(notPublic?'Not public since ':'Failing since ')+dateLabel(row.failingSince)+'. Checked weekly.'):row.error&&el('small',{class:'form-error'},row.error)),
      el('div',{class:'actions'},button('Settings',edit,'small'),row.enabled&&button('Check now',()=>runDialog('Check '+row.name,'sources:refresh',{id:row.id,full:true},result=>result.errors[0]?.error||(result.checked?'Check completed.':'Check already in progress.')),'small'),
        button('Remove',()=>formDialog('Remove source',[paragraph('The source stops checking. Tracked applications remain.')],async()=>{await rpc('sources:edit',{id:row.id,remove:true});toast('Source removed.');},'Remove source'),'danger small')));
}
// Type company names; MeshJob finds their public Ashby, Greenhouse, Lever, SmartRecruiters or Workable boards.
function companySources() {
  const names=textarea('names','',{rows:8,placeholder:'Rillet\nAnthropic\nFigma'});
  const results=el('div',{class:'stack'});
  const {dialog}=formDialog('Add companies',[
    field('Company names, one per line',names),results
  ],async ()=>{
    const list=names.value.split(/\n|,/).map(value=>value.trim()).filter(Boolean);
    if(!list.length) throw new Error('Enter at least one company name.');
    await permit(BOARD_API_ORIGINS);
    results.replaceChildren(paragraph('Looking up '+list.length+' companies…'));
    const rows=await rpc('sources:resolve',{names:list,op:uid()});
    const found=rows.filter(row=>row.source&&!row.source.existing);
    results.replaceChildren(el('ul',{class:'inset'},rows.map(row=>el('li',{},el('span',{},row.name),
      el('small',{},row.source?row.source.existing?'Already added':row.source.provider+' · '+row.source.count+' jobs':'No public board found · add its careers URL')))),
      found.length>0&&button('Add '+found.length+' boards',task(async()=>{
        const count=await rpc('sources:add',{entries:found.map(row=>row.source)});dialog.close();toast(count+' boards added.');
      }),'primary'));
    return false;
  },'Find boards');
}
function urlSource() {
  const url=input('url','',{type:'url',required:true,placeholder:'https://…'});
  const provider=select('provider',[['','Detect automatically'],['rss','RSS or Atom'],['careers','Careers page']],'');
  const allowed=check('permitted','I verified that this Workday site permits automated listing checks.');
  const preview=el('div',{class:'stack','aria-live':'polite'});
  const {dialog}=formDialog('Add or test a source',[
    field('Public careers, board, feed, or GitHub URL',url),field('Adapter',provider),allowed,preview
  ],async ({url,provider,permitted})=>{
    const data=detectSource(url,provider);
    await permit([origin(data.endpoint)]);
    preview.replaceChildren(paragraph('Checking the source…'));
    try {
      const result=await rpc('sources:test',{source:{url,provider,permitted:!!permitted},op:uid()});
      preview.replaceChildren(el('div',{class:'notice'},el('strong',{},result.source.name),paragraph(result.source.provider+' · '+result.count+' listings returned.')),
        result.examples.map(row=>paragraph(row.title+(row.location?' · '+row.location:''),'meta')),
        button('Activate source',task(async()=>{const count=await rpc('sources:add',{entries:[{...result.source,permitted:!!permitted}]});dialog.close();toast(count?'Source connected.':'This source is already configured.');}),'primary'));
    }catch(error){preview.replaceChildren();throw error;}
    return false;
  },'Test connection');
}
async function catalogDialog() {
  const catalog=await rpc('sources:catalog');
  const known=new Set((await db.sources.toArray()).map(s=>s.id));
  const chosen=el('div',{class:'form-grid'},catalog.map((source,i)=>el('div',{},check('board-'+i,source.name,false),el('small',{},source.method))));
  formDialog('Recommended job sources',[
    button('Select all company boards',()=>{for(const [i,source] of catalog.entries())if(!source.optional&&!known.has(source.id))chosen.querySelector('[name=board-'+i+']').checked=true;},'small'),
    chosen
  ],async values=>{
    const rows=catalog.filter((source,i)=>values['board-'+i]&&!known.has(source.id));
    if(!rows.length) throw new Error('Select at least one new source.');
    await permit(rows.map(row=>origin(row.endpoint)));
    const count=await rpc('sources:add',{entries:rows});toast(count+' sources connected.');
  },'Connect sources');
}
function sourceImport() {
  const paste=textarea('paste','',{placeholder:'One public URL per line'});
  const file=input('pack','',{type:'file',accept:'.json,.csv,text/csv,application/json'});
  const previews=el('div',{class:'stack'});
  const {dialog}=formDialog('Import sources',[
    field('Paste URLs or a source pack',paste),field('Or choose a JSON or CSV source pack',file),previews
  ],async ()=>{
    const text=file.files[0]?await file.files[0].text():paste.value;
    const rows=readSources(text,{unescape:true});
    const usable=rows.filter(row=>row.provider!=='workday');
    if(!usable.length) throw new Error('No supported sources found. Connect Workday sites individually after confirming site permission.');
    previews.replaceChildren(paragraph(usable.length+' sources ready. '+(rows.length-usable.length)+' Workday sources need individual review.'),
      usable.slice(0,12).map(row=>paragraph(row.name+' · '+row.provider,'meta')),
      button('Grant access and import',task(async()=>{
        await permit(usable.map(row=>origin(row.endpoint)));
        const count=await rpc('sources:add',{entries:usable});dialog.close();toast(count+' new sources imported.');
      }),'primary'));
    return false;
  },'Preview sources');
}

function tracker(data) {
  return el('div',{},
    pageHead('Tracker',null,[
      menu('More actions',[button('Add email',addMailDialog),button('Previous application answers',task(previousApplicationAnswers)),
        button('Import CSV',()=>applicationImport()),button('Export',()=>exportDialog(data))]),
      button('Add application',()=>applicationEditor(),'primary')
    ]),
    el('div',{class:'toolbar'},el('div',{class:'segmented','aria-label':'Tracker view'},[['table','Table'],['status','Status']].map(([key,label])=>button(label,event=>{
      view.trackerMode=key;firstPage();
      for(const control of event.currentTarget.parentElement.children)control.setAttribute('aria-pressed',String(control===event.currentTarget));
      redrawResults();
    },'',{'aria-pressed':String(view.trackerMode===key)}))),
      smallSearch('tracker-query',view.trackQuery,'Search applications',value=>{view.trackQuery=value;firstPage();redrawResults();})),
    data.events.some(event=>['email','email-confirmation'].includes(event.kind))&&
      smallSearch('mail-query',view.mailQuery,'Search recruiting emails',value=>{view.mailQuery=value;view.mailLimit=30;redrawResults();}),
    el('div',{id:'view-results',class:'stack large'},trackerResults(data))
  );
}
// Pages restart whenever what is listed changes; the Status board pages each column on its own.
const firstPage=()=>{view.limit=70;view.columns={};};
// The live pipeline: everything that has not ended.
const CLOSED=new Set(['Rejected','Withdrawn','Accepted']);
const inStage=(app,stage=view.stage)=>!stage||(stage==='active'?!CLOSED.has(app.status):stage==='email'?!!view.fromEmail?.has(app.id):stage===app.status);
// Applications whose current status an email set, so automatic changes can be looked over (and undone) together.
function statusFromEmail(apps,events) {
  const undone=new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  const latest=new Map();
  for(const event of [...events].sort((a,b)=>a.at.localeCompare(b.at))) if(event.applicationId&&event.stage&&!undone.has(event.id)&&event.kind!=='undo') latest.set(event.applicationId,event);
  return new Set(apps.filter(app=>latest.get(app.id)?.messageId&&latest.get(app.id).stage===app.status).map(app=>app.id));
}
const searchedApps=apps=>{
  const query=normalized(view.trackQuery);
  return query?apps.filter(app=>normalized([app.company,app.title,app.requisition,app.location,...(app.countries??[]),app.notes,app.source,app.seniority].join(' ')).includes(query)):apps;
};
const collator=new Intl.Collator(undefined,{sensitivity:'base',numeric:true});
const recent=(a,b)=>(b.appliedAt||b.updatedAt||'').localeCompare(a.appliedAt||a.updatedAt||'');
// Ascending orders; Status follows the pipeline, not the alphabet. Ties stay newest first.
const ORDERS={company:(a,b)=>collator.compare(a.company??'',b.company??''),status:(a,b)=>STAGES.indexOf(a.status)-STAGES.indexOf(b.status),applied:(a,b)=>recent(b,a)};
const matchingApps=apps=>{
  const {key,dir}=view.trackSort;
  return searchedApps(apps).filter(app=>inStage(app)).sort((a,b)=>dir*ORDERS[key](a,b)||recent(a,b));
};
// Counts follow the search but not the status filter, so every chip says what clicking it would show.
function statusChips(apps) {
  const count=new Map(STAGES.map(status=>[status,0]));
  for(const app of apps) count.set(app.status,(count.get(app.status)??0)+1);
  const emailed=apps.filter(app=>view.fromEmail?.has(app.id)).length;
  const chips=[['','All',apps.length],['active','Active',apps.filter(app=>!CLOSED.has(app.status)).length],...(emailed||view.stage==='email'?[['email','From email',emailed]]:[]),
    ...STAGES.filter(status=>count.get(status)||view.stage===status).map(status=>[status,status,count.get(status)])];
  return el('div',{class:'chips status-chips',role:'group','aria-label':'Filter by status'},chips.map(([key,label,total])=>
    el('button',{type:'button',class:'chip','data-stage':key,'aria-pressed':String(view.stage===key),onclick:()=>{
      view.stage=key;firstPage();redrawResults();
      // The chips are redrawn with the results; keep keyboard focus on the one just pressed.
      document.querySelector('.status-chips [data-stage="'+key+'"]')?.focus();
    }},label,' ',el('small',{},total.toLocaleString()))));
}
const dateOnly=new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});
const shortDate=timestamp=>timestamp?dateOnly.format(new Date(timestamp)):'—';
const openApplication=(app,label)=>button(label??(app.title||'Untitled job'),()=>showApplication(app),'quiet application-link',
  {'aria-label':label===undefined?(app.title||'Untitled job'):'Open '+(app.company||'application')});
const needsApplicationCheck=app=>app.submission==='needs_check'||!app.title||!app.company;
const applicationStatus=app=>el('div',{class:'inline-group'},badge(app.status,stageStyle(app.status)),
  needsApplicationCheck(app)&&badge('Needs check','warn'),app.review&&badge('Conflict','warn'));
// A new column starts in its natural order (A–Z, pipeline, newest); pressing it again reverses.
const FIRST_DIR={company:1,status:1,applied:-1};
function sortHeader(key,label) {
  const active=view.trackSort.key===key;
  return [el('button',{type:'button',class:'sort-header','data-sort':key,onclick:()=>{
    view.trackSort={key,dir:active?-view.trackSort.dir:FIRST_DIR[key]};view.limit=70;redrawResults();
    document.querySelector('.sort-header[data-sort="'+key+'"]')?.focus();
  }},label,el('span',{'aria-hidden':'true'},active?(view.trackSort.dir>0?' ↑':' ↓'):'')),
  {'aria-sort':active?(view.trackSort.dir>0?'ascending':'descending'):'none'}];
}
function applicationTable(apps,total,resumeLabels) {
  const range=apps.length<total?'1–'+apps.length.toLocaleString()+' of '+total.toLocaleString()+' applications':total.toLocaleString()+(total===1?' application':' applications');
  const table=dataTable([sortHeader('company','Company'),'Job title','Level',sortHeader('status','Status'),sortHeader('applied','Applied'),'Resume','Source'],
    apps.map(app=>{
      const applied=shortDate(app.appliedAt);
      const resume=app.materials?.resume;
      const resumeLabel=resume?.external?null:resumeLabels.get(resume?.id);
      return [
        el('div',{class:'stack tight'},openApplication(app,app.company||'Unknown company'),platformOf(app.url)&&el('small',{},platformOf(app.url))),
        el('div',{class:'tracker-job'},openApplication(app),button('Edit',task(async()=>{
          const job=app.jobDescription===undefined?await db.jobs.get(app.jobId):null;
          applicationEditor(app,app.jobDescription??job?.jd??'');
        }),'quiet small',{'aria-label':'Edit '+app.title})),
        app.seniority||'—',applicationStatus(app),
        app.appliedAt?el('time',{class:'tracker-date',datetime:app.appliedAt,title:applied},applied):applied,
        versionLabel(resumeLabel?{...resume,label:resumeLabel}:resume)||'—',app.source||'—'
      ];
    }),range,'tracker-table');
  table.tabIndex=0;
  table.setAttribute('role','region');
  table.setAttribute('aria-label','Applications');
  return table;
}
// Grouped over every matching application so each header carries its true count; only the rows are paged.
const COLUMN_PAGE=25;
function statusBoard(apps) {
  return el('div',{class:'status-board'},STAGES.map(status=>{
    const group=apps.filter(app=>app.status===status);
    const shown=view.columns[status]??COLUMN_PAGE;
    return group.length>0&&el('section',{class:'status-group'},
      el('h3',{},status,' ',el('small',{},group.length.toLocaleString())),
      el('ul',{class:'clean-list'},group.slice(0,shown).map(app=>el('li',{},Object.assign(openApplication(app),{title:app.title}),
        el('small',{class:'block'},app.company+(app.appliedAt?' · '+shortDate(app.appliedAt):'')),
        needsApplicationCheck(app)&&badge('Needs check','warn')))),
      group.length>shown&&el('div',{class:'flex between'},el('small',{},shown.toLocaleString()+' of '+group.length.toLocaleString()),
        button('Show more',()=>{view.columns[status]=shown+100;redrawResults();},'small',{'aria-label':'Show more '+status}))
    );
  }));
}
function trackerResults(data) {
  view.fromEmail=statusFromEmail(data.apps,data.events);
  const apps=matchingApps(data.apps);
  const board=view.trackerMode==='status';
  const contents=apps.length?(board?statusBoard(apps):applicationTable(apps.slice(0,view.limit),apps.length,data.resumeLabels)):
    blank('No applications here',view.trackQuery||view.stage?'Adjust the search or status filter.':'Applications you add or fill appear here.',button('Add application',()=>applicationEditor(),'primary'));
  return [
    mailNotice(data),...trackerMail(data),
    el('div',{class:'stack'},data.apps.length>0&&statusChips(searchedApps(data.apps)),contents,
      !board&&apps.length>view.limit&&el('div',{},button('Show more applications',()=>{view.limit+=70;redrawResults();})))
  ].filter(Boolean);
}
function trackerMail({apps,events,senders}) {
  const reversed=new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  const emails=events.filter(event=>['email','email-confirmation'].includes(event.kind)&&!reversed.has(event.id))
    .sort((a,b)=>b.at.localeCompare(a.at));
  const byId=new Map(apps.map(app=>[app.id,app]));
  const list=items=>el('ul',{class:'inset actions-list'},items.map(event=>actionRow(event,byId,apps,senders)));
  const paged=items=>[list(items.slice(0,view.mailLimit)),
    items.length>view.mailLimit&&button('Show more emails',()=>{view.mailLimit+=30;redrawResults();},'small')];
  if(normalized(view.mailQuery)) {
    const found=emails.filter(event=>matchesMailSearch(event,view.mailQuery,byId.get(event.applicationId)) ||
      !event.applicationId&&matchesMailSearch(event,view.mailQuery,null,
        [...(event.suggest??[]).map(id=>byId.get(id)).filter(Boolean),
          ...mailCandidates(storedMail(event),apps,[],event.category,senders).map(entry=>entry.app)]));
    return [el('section',{class:'group'},el('h2',{},'Matching emails'),found.length?paged(found):paragraph('No matching emails.','empty-line'))];
  }
  const pending=emails.filter(event=>event.urgent&&(view.includeResolved||!event.resolvedAt));
  const openActions=pending.filter(event=>!event.resolvedAt).length;
  const unlinked=emails.filter(event=>!event.urgent&&event.review&&!event.applicationId);
  return [
    (pending.length>0||detail()==='actions')&&el('section',{class:'group',id:'action-queue'},
      el('div',{class:'flex between'},el('h2',{},'Needs attention ',openActions>0&&badge(String(openActions),'hot')),check('resolved','Show resolved',view.includeResolved)),
      pending.length?list(pending):paragraph('No open actions.','empty-line')),
    unlinked.length>0&&el('details',{class:'group email-review',open:view.reviewOpen||detail()==='review',ontoggle:event=>{view.reviewOpen=event.currentTarget.open;}},
      el('summary',{},el('h2',{},'Email review ',el('small',{},unlinked.length.toLocaleString()+' · not urgent'))),paged(unlinked))
  ];
}
// A failing mailbox check is said where its results would appear; otherwise new mail silently stops updating Tracker.
function mailNotice({config,mailHealth}) {
  if(mailState(config,mailHealth)!=='error') return null;
  return el('div',{class:'notice flex between',role:'status'},
    paragraph('Email checks are failing'+(mailHealth.successAt?' since '+dateLabel(mailHealth.successAt):'')+': '+mailHealth.error),
    button('Email settings',()=>{location.hash='#settings/email';},'small'));
}
// The applications an unlinked email most likely belongs to, so linking it is one click: Claude's pick first, then the
// best matches by title, company and sender.
function suggestions(event,apps,senders) {
  if(event.applicationId||!event.review) return [];
  const byId=new Map(apps.map(app=>[app.id,app]));
  const ranked=mailCandidates(storedMail(event),apps,[],event.category,senders).map(entry=>entry.app);
  return [...new Set([...(event.suggest??[]).map(id=>byId.get(id)).filter(Boolean),...ranked])].slice(0,2);
}
const RESOLVED_BY={reply:'You replied',followup:'Later email',stage:'Status moved on',stale:'Expired'};
function actionRow(event,byId,apps,senders) {
  const app=byId.get(event.applicationId);
  const status=event.resolvedAt?RESOLVED_BY[event.resolvedBy]??'Resolved':event.acknowledgedAt?'Acknowledged':'Open';
  const likely=suggestions(event,apps,senders);
  return el('li',{class:'action-row'+(event.acknowledgedAt?' acknowledged':'')},
    el('div',{class:'flex between'},el('strong',{},event.action||event.subject||event.category||'Recruiting message'),event.urgent&&badge(status,status==='Open'?'hot':'muted')),
    event.action&&event.subject&&paragraph(event.subject,'meta'),
    paragraph([app?app.company+' · '+app.title:'Not linked',event.sender,dateLabel(event.at),event.deadline&&'Due '+event.deadline.text].filter(Boolean).join(' · '),'meta'),
    event.excerpt&&paragraph(event.excerpt,'meta'),
    el('div',{class:'actions'},link('Open email',event.url,'button small'),!event.resolvedAt&&event.urgent&&!event.acknowledgedAt&&button('Acknowledge',task(()=>rpc('action:status',{id:event.id,operation:'ack'})),'small'),
      event.urgent&&button(event.resolvedAt?'Reopen':'Resolve',task(()=>rpc('action:status',{id:event.id,operation:event.resolvedAt?'reopen':'resolve'})),'small'),
      ...likely.map(app=>button('Link to '+app.company+' · '+app.title,task(async()=>{
        if(!await linkStoredMail(event,app.id,null,{learn:true})) throw new Error('Email is no longer available.');
        toast('Email linked to '+app.company+' · '+app.title+'.');
      }),'small')),
      event.review&&button(likely.length?'Other application…':'Link to application',()=>emailReview(event),likely.length?'quiet small':'small'),
      !event.urgent&&button('Undo sync',task(()=>undoEvent(event.id)),'quiet small')));
}
async function emailReview(event) {
  const apps=(await db.applications.toArray()).sort((a,b)=>collator.compare(a.company,b.company)||collator.compare(a.title,b.title));
  const picker=select('application',[],event.applicationId??'',{required:true});
  const filter=value=>{
    const current=picker.value||event.applicationId;
    const options=apps.filter(app=>matchesMailSearch({},value,app));
    picker.replaceChildren(el('option',{value:''},options.length?'Choose an application':'No matching applications'),
      ...options.map(app=>el('option',{value:app.id},app.company+' · '+app.title)));
    picker.value=options.some(app=>app.id===current)?current:'';
  };
  filter('');
  formDialog('Link email to an application',[
    paragraph(event.subject),paragraph(event.excerpt,'meta'),link('Open email',event.url),
    field('Search applications',input('applicationQuery','',{type:'search',oninput:event=>filter(event.target.value)})),
    field('Application',picker),
    field('Stage change · optional',select('stage',[['','Keep current stage'],...STAGES],''))
  ],async values=>{
    if(!values.application)throw new Error('Choose an application.');
    // Linked as if it had matched when read, so the email's stage applies; a chosen stage then overrides it.
    if(!await linkStoredMail(event,values.application,null,{learn:true})) throw new Error('Email is no longer available.');
    const changed=values.stage?await changeStage(values.application,values.stage,event.at,'Reviewed email'):null;
    toast(changed?'Email linked. '+stageChangeMessage(values.stage,changed.status):'Email linked.');
  },'Link email');
}
function pickOptional(name,label,options,current) {
  const values=current&&!options.includes(current)?[...options,current]:options;
  return field(label,select(name,[['','Not set'],...values],current??''));
}
function confirmDeleteApplication(app) {
  formDialog('Delete application',[paragraph(app.company+' · '+app.title),paragraph('Delete this application and its history? The job and documents stay.')],async()=>{
    await deleteApplication(app.id);closeInspector();toast('Application deleted.');
  },'Delete application');
}
function applicationEditor(app,description='',initial=app) {
  const applied=app?.appliedAt?new Date(app.appliedAt):null;
  const originalDate=applied?new Date(applied.getTime()-applied.getTimezoneOffset()*60_000).toISOString().slice(0,16):'';
  const formFields={};
  for(const [name,value] of Object.entries({company:initial?.company,title:initial?.title,url:initial?.url,requisition:initial?.requisition,location:initial?.location,source:initial?.source})) {
    formFields[name]=input(name,value,{required:['company','title'].includes(name),type:name==='url'?'url':'text',...(name==='source'?{list:'tracker-sources'}:{})});
  }
  const {dialog}=formDialog(app?'Edit application':'Add application',[
    el('div',{class:'form-grid'},field('Company',formFields.company),field('Job title',formFields.title),field('Job URL',formFields.url),field('Requisition ID',formFields.requisition),
      field('Location',formFields.location),field('Source',formFields.source),el('datalist',{id:'tracker-sources'},SOURCE_CHOICES.map(value=>el('option',{value}))),
      pickOptional('seniority','Level',LEVELS,app?.seniority),
      pickOptional('workMode','Workplace type',WORKPLACE_TYPES,app?.workMode),
      pickOptional('priority','Priority',PRIORITIES,app?.priority)),
    button('Read public job URL',task(async()=>{
      const url=formFields.url.value;const parsed=httpUrl(url);
      if(!parsed||parsed.protocol!=='https:')throw new Error('Enter an HTTPS job URL.');
      await permit([origin(url)]);
      const details=await rpc('job:url-preview',{url});
      for(const [key,value] of Object.entries(details)) if(value && formFields[key]&&!formFields[key].value) formFields[key].value=value;
      toast('Job details loaded.');
    }),'small'),
    el('div',{class:'form-grid'},field('Current stage',select('stage',STAGES,app?.status??'Preparing')),
      field('Actual submission date · optional',input('date',originalDate,{type:'datetime-local'}))),
    field('Notes',textarea('notes',app?.notes??'')),
    el('details',{},el('summary',{},'Job description'),
      field('Job description · optional',textarea('jobDescription',description,{rows:7,maxlength:JOB_DESCRIPTION_LIMIT,placeholder:'Paste the job description here'}))),
    app&&el('div',{class:'actions'},button('Delete application',()=>{dialog.close();confirmDeleteApplication(app);},'danger'))
  ],async values=>{
    if(!app&&!values.jobDescription.trim()) delete values.jobDescription;
    const tracking={stage:values.stage,submissionDate:values.date===originalDate?undefined:values.date?new Date(values.date).toISOString():null};
    const result=await saveApplication(values,{existingId:app?.id,tracking});
    if(result.duplicate&&!app){toast('This requisition is already tracked.');dialog.close();showApplication(result.application);return false;}
    rpc('mail:relink').catch(()=>{});
    toast(result.similar?'Saved separately. A similar role already exists.':app?'Application updated.':'Application added.');
  });
}
async function openMaterial(ref) {
  const material=await materialFor(ref);
  if(!material?.blob) {toast('That file is no longer stored. Its name is kept in history.',true);return;}
  const url=URL.createObjectURL(material.blob);
  window.open(url,'_blank','noopener,noreferrer');
  setTimeout(()=>URL.revokeObjectURL(url),120_000);
}
const applicationAnswerList=answers=>el('ul',{class:'inset'},answers.map(answer=>el('li',{},el('div',{class:'stack compact'},
  el('strong',{},answer.question),paragraph(answer.value)))));
async function previousApplicationAnswers() {
  const [answers,applicationIds]=await Promise.all([db.answers.toArray(),db.applications.toCollection().primaryKeys()]);
  const ids=new Set(applicationIds);
  const previous=answers.filter(answer=>!retiredWorkAnswer(answer.question)&&(answer.scope==='global'&&applicationOnlyAnswer(answer.question)||answer.scope==='role'&&!ids.has(answer.context)));
  formDialog('Previous application answers',previous.length?[
    paragraph('These answers were saved without a matching application. They are kept here for reference.'),applicationAnswerList(previous)
  ]:[paragraph('No previous application answers.')]);
}
async function showApplication(app) {
  const [events,job,answers,config,resumes,suggestion]=await Promise.all([db.events.where('applicationId').equals(app.id).toArray(),app.jobDescription===undefined?db.jobs.get(app.jobId):null,
    db.answers.filter(answer=>!retiredWorkAnswer(answer.question)&&(answer.scope==='role'&&answer.context===app.id||
      answer.scope==='company'&&normalized(answer.context)===normalized(app.company))).toArray(),
    !app.appliedAt&&!app.materials?.resume?settings():null,
    !app.appliedAt&&!app.materials?.resume?db.materials.where('type').equals('resume').toArray():[],suggestedApplicationJob(app)]);
  const description=app.jobDescription??job?.jd??'';
  const recommended=config&&pickResume({title:app.title,jd:description},resumes,config.defaultResume);
  const history=applicationHistory(events);
  const material=ref=>ref?(ref.external||ref.tailored?versionLabel(ref):el('span',{},versionLabel(ref),' ',button('Open',task(()=>openMaterial(ref)),'quiet small'))):'Unknown';
  openInspector(app.title||'Untitled job',[
    el('div',{class:'flex between'},el('strong',{},app.company),applicationStatus(app)),
    suggestion&&el('div',{class:'inline-group'},'Is this '+suggestion.title+'?',button('Link',task(async()=>{
      const linked=await linkSuggestedApplicationJob(app.id,suggestion.id);
      toast(linked?'Job linked.':'This suggestion is no longer available.');
      const current=await db.applications.get(app.id);
      if(current) await showApplication(current);
    }),'small')),
    el('div',{class:'actions'},button('Update stage',()=>stageDialog(app),'primary small'),button('Edit details',()=>applicationEditor(app,description),'small'),
      link('Open job',jobrightPosting(app.url)?null:app.url,'button small')),
    el('dl',{class:'detail-list'},
      el('dt',{},'Level'),el('dd',{},app.seniority||'—'),el('dt',{},'Source'),el('dd',{},app.source||'—'),
      platformOf(app.url)&&el('dt',{},'Platform'),platformOf(app.url)&&el('dd',{},platformOf(app.url)),
      el('dt',{},recommended?'Suggested resume':'Resume'),el('dd',{},material(app.materials?.resume??recommended)),
      app.materials?.cover&&el('dt',{},'Cover letter'),app.materials?.cover&&el('dd',{},material(app.materials.cover)),
      el('dt',{},'Submitted'),el('dd',{},app.appliedAt?dateLabel(app.appliedAt):app.submission==='needs_check'?'Needs check':'Not yet'),
      app.requisition&&el('dt',{},'Requisition'),app.requisition&&el('dd',{},app.requisition),
      app.location&&el('dt',{},'Location'),app.location&&el('dd',{},placeText(app))),
    app.notes&&paragraph(app.notes),
    app.review&&paragraph('Conflicting stages need your review.','form-error'),
    description&&el('details',{},el('summary',{},'Job description'),paragraph(description,'job-description')),
    answers.length>0&&el('details',{},el('summary',{},'Saved application answers'),applicationAnswerList(answers)),
    el('h3',{},'History'),history.length?el('ul',{class:'inset'},history.map(({event:e,undone})=>el('li',{},
      el('div',{class:'stack compact'},el('span',{},(e.stage||e.category||e.kind)+(undone?' · Undone':'')),el('small',{},dateLabel(e.at)),e.note&&el('small',{},e.note)),
      el('div',{class:'actions'},e.url&&link('Open',e.url),!undone&&e.kind!=='stage'&&button('Undo',task(async()=>{
        await undoEvent(e.id);showApplication(await db.applications.get(app.id));
      }),'quiet small'))))):paragraph('No recorded events.','empty-line')
  ]);
}
function stageDialog(app) {
  const stageSelect=select('stage',STAGES,app.status);
  const hint=paragraph('To remove a wrong step, use Undo on it in History.','meta');
  hint.hidden=true;
  stageSelect.addEventListener('change',()=>{hint.hidden=STAGES.indexOf(stageSelect.value)>=STAGES.indexOf(app.status);});
  formDialog('Update stage',[
    field('Stage',stageSelect),hint,field('Effective date · optional',input('date','',{type:'datetime-local'})),
    field('Note · optional',textarea('note',''))
  ],async ({stage,date,note})=>{
    const result=await changeStage(app.id,stage,date?new Date(date).toISOString():undefined,note);
    toast(stageChangeMessage(stage,result.status));showApplication(result.application);
  });
}
function applicationImport() {
  const file=input('file','',{type:'file',accept:'.csv,text/csv',required:true});
  const unescape=check('meshjob','Decode escaped cells from a MeshJob export');
  const result=el('div',{class:'stack'});
  let parsed;
  const {dialog}=formDialog('Import applications from CSV',[field('CSV file',file),unescape,result],async (_,form)=>{
    if(!file.files[0]||file.files[0].size>24_000_000)throw new Error('Choose a CSV file smaller than 24 MB.');
    const text=await file.files[0].text();
    parsed=csvPreview(text,{unescape:form.elements.meshjob.checked});
    const grid=el('div',{class:'form-grid'},Object.entries(parsed.mapping).map(([key,value])=>field(key,select('map-'+key,[['','Ignore'],...parsed.head],value))));
    const summary=el('div',{class:'stack'});
    const preview=()=>{
      const mapped=Object.fromEntries(Object.keys(parsed.mapping).map(key=>[key,grid.querySelector('[name="map-'+key+'"]').value]));
      parsed=csvPreview(text,{mapping:mapped,unescape:form.elements.meshjob.checked});
      summary.replaceChildren(paragraph(parsed.entries.length+' valid · '+parsed.errors.length+' rejected'),
        parsed.entries.length>0&&dataTable(['Company','Title','Stage'],parsed.entries.slice(0,6).map(row=>[row.company,row.title,row.stage]))||el('span',{}),
        ...parsed.errors.slice(0,10).map(row=>paragraph('Row '+row.row+' · '+row.error,'form-error')));
    };
    grid.addEventListener('change',preview);preview();
    result.replaceChildren(el('h3',{},'Column mapping'),grid,summary,button('Import valid records',task(async()=>{
      if(!parsed.entries.length)throw new Error('No valid records to import.');
      const status=await importApplicationCSV(parsed);
      dialog.close();toast(status.added+' added · '+status.duplicates+' duplicates skipped · '+status.errors.length+' rejected');
    }),'primary'));
    return false;
  },'Preview CSV');
}
function exportDialog(data) {
  formDialog('Export MeshJob data',[
    paragraph('Exports contain personal data. Save them to a device you control.'),
    el('div',{class:'actions'},
      button('All applications CSV',()=>download('meshjob-applications.csv',applicationCSV(data.apps))),
      button('Current filtered CSV',()=>download('meshjob-filtered.csv',applicationCSV(matchingApps(data.apps)))),
      button('Event history CSV',()=>download('meshjob-events.csv',eventsCSV(data.events))),
      button('Matched jobs CSV',task(async()=>download('meshjob-jobs.csv',jobsCSV(await db.jobs.filter(job=>!!job.match).toArray())))),
      button('Source list CSV',task(async()=>download('meshjob-sources.csv',sourcesCSV(await db.sources.toArray())))),
      button('Full backup ZIP',task(backup),'primary'))
  ]);
}
function breakdown(title,applications,events,key) {
  const groups=new Map();
  for(const app of applications.filter(row=>row.appliedAt)) {
    const name=key(app)||'Unknown';
    groups.set(name,[...(groups.get(name)??[]),app]);
  }
  if(!groups.size) return null;
  const rows=[...groups].sort((a,b)=>b[1].length-a[1].length).slice(0,12).map(([name,apps])=>{
    const {overall}=analyze({applications:apps,events});
    return [name,overall.applications,overall.interviews,overall.offers];
  });
  return section(title,dataTable([title.replace(/^By (.)/,(_,first)=>first.toUpperCase()),'Applications','Interviews','Offers'],rows));
}
function stats({applications,events,searchYield}) {
  const range=statsPeriod(view.statsRange);
  const inRange=applications.filter(app=>!app.appliedAt||range.start==null||Date.parse(app.appliedAt)>=range.start&&Date.parse(app.appliedAt)<=range.end);
  const {overall}=analyze({applications,events,range});
  const {added,engaged}=searchYield;
  const metric=(label,value)=>el('div',{class:'metric'},el('strong',{},value.toLocaleString()),el('span',{},label));
  const percentage=value=>overall.applications?new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:1}).format(value/overall.applications):'—';
  return el('div',{class:'stack large'},
    pageHead('Stats',range.label,el('div',{class:'segmented','aria-label':'Stats period'},
      [['week','Week'],['month','Month'],['year','Year'],['all','All']].map(([key,label])=>button(label,()=>{
        view.statsRange=key;render(routeData,true);
        main.querySelector('.segmented [aria-pressed=true]')?.focus();
      },'',{'aria-pressed':String(view.statsRange===key)})))),
    el('div',{class:'metrics'},metric('Applications',overall.applications),metric('Interviews',overall.interviews),metric('Offers',overall.offers),metric('Accepted',overall.accepted)),
    section('Claude search',added?
      paragraph(`Last 14 days: ${added.toLocaleString()} jobs added by Claude web search · ${engaged.toLocaleString()} tracked`):
      paragraph('Claude web search added no jobs in the last 14 days.','empty-line')),
    section('Outcomes',overall.applications?
      dataTable(['Stage reached','Applications','Share'],[['Assessment',overall.OA],['Interview',overall.interviews],['Offer',overall.offers],
        ['Rejected',overall.rejected],['Withdrawn',overall.withdrawn],['Accepted',overall.accepted]].map(([name,count])=>[name,count,percentage(count)])):
      paragraph('No submitted applications in this period.','empty-line')),
    breakdown('By level',inRange,events,app=>app.seniority),
    breakdown('By resume',inRange,events,app=>versionLabel(app.materials?.resume)),
    breakdown('By source',inRange,events,app=>app.source),
    breakdown('By platform',inRange,events,app=>platformOf(app.url)||'Company site')
  );
}
