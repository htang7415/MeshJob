import { cp,readFile,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { createFillPlan,educationField,fieldKey,fieldQuestion,pickBinaryOption,pickDegree,pickLocationOption,pickOption,pickPhoneCountry,pickRaceOption,pickSourceOption,pickWorkdayStudy,radioOptionLabel,reusableAnswer,sameWorkdaySkill,workdayDegreeField,workdayPhoneParts,workdaySourceFallbackRank,workdaySourceOptions,workdayStudyField,workQuestion } from '../src/form-rules.js';
import { clientRead,fakeAnswers,fakeJob,fakeProfile,fakeResume,fixtureValue } from '../test/fixtures/ats-autofill.mjs';

export const profileOptions={profile:fakeProfile,answers:fakeAnswers,job:fakeJob,materials:{resume:fakeResume}};

export async function copyTestExtension(dir,hosts=['https://*/*'],dist=resolve(process.env.MESHJOB_DIST??'dist')) {
  await cp(dist,dir,{recursive:true});
  // The disposable copy needs explicit host permissions even for fixture hosts.
  const manifestPath=join(dir,'manifest.json'), manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  manifest.host_permissions=hosts;
  manifest.permissions=[...new Set([...manifest.permissions,'webNavigation'])];
  manifest.optional_permissions=(manifest.optional_permissions??[]).filter(name=>name!=='webNavigation');
  await writeFile(manifestPath,JSON.stringify(manifest));
}

export async function rpc(page,type,data={}) {
  const result=await page.evaluate(({type,data})=>chrome.runtime.sendMessage({type,...data}),{type,data});
  if(!result?.ok) throw new Error(result?.error??'Extension did not reply to '+type);
  return result.value;
}
export async function seed(dashboard,{answersOnly=false}={}) {
  if(!answersOnly) {
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    const saved=await rpc(dashboard,'settings:update',{config:{profile:fakeProfile,onboarded:true,defaultResume:'fixture-resume',advance:false}});
    assertFixtureContact(saved?.profile);
  }
  await dashboard.evaluate(({answers,resume,answersOnly})=>new Promise((ok,fail)=>{
    const request=indexedDB.open('meshjob');
    request.onerror=()=>fail(request.error);
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction(answersOnly?['answers']:['answers','materials'],'readwrite');
      const store=tx.objectStore('answers');
      answers.forEach((answer,index)=>{
        const id='fixture-answer-'+index;
        if(!answersOnly) store.put({...answer,id});
        else {
          const existing=store.get(id);
          existing.onsuccess=()=>{
            const saved=existing.result;
            // Fixture rows have no revision. An edit through Saved Answers adds one.
            if(saved?.revision===undefined) store.put({...answer,id});
          };
        }
      });
      if(!answersOnly) tx.objectStore('materials').put({id:'fixture-resume',type:'resume',name:resume.name,revision:1,
        blob:new Blob([Uint8Array.from(atob(resume.data),char=>char.charCodeAt(0))],{type:resume.mime})});
      tx.oncomplete=()=>{db.close();ok();};tx.onerror=()=>{db.close();fail(tx.error);};
    };
  }),{answers:fakeAnswers,resume:fakeResume,answersOnly});
}
export function assertFixtureContact(profile) {
  if(profile?.email!==fakeProfile.email||profile?.phone!==fakeProfile.phone||profile?.phoneCountry!==fakeProfile.phoneCountry) {
    throw new Error('The saved test contact differs from the current fixtures. Run MESHJOB_RESEED=1 update for this session.');
  }
}
function matches(row,value) {
  if(!value) return false;
  if(Object.hasOwn(row,'custom')) return fixtureValue(row,value)===fixtureValue(row,row.expected);
  if(row.key==='phone') {
    const digits=number=>(row.dialingCode?workdayPhoneParts(number,row.dialingCode).number:number).replace(/\D/g,'');
    return digits(value)===digits(row.expected);
  }
  if(row.key==='phoneCountry') return pickPhoneCountry([value],row.expected,row.phoneHome)===0;
  if(row.type==='skill-picker') {
    const selected=value.split(/[,;]/).map(skill=>skill.trim());
    return row.expected.split(',').every(skill=>selected.some(label=>sameWorkdaySkill(skill.trim(),label)));
  }
  const datePart=row.workday&&{
    'dateSectionMonth-input':/^(?:0?[1-9]|1[0-2])$/,
    'dateSectionDay-input':/^(?:0?[1-9]|[12]\d|3[01])$/
  }[row.name];
  if(datePart&&[row.expected,value].every(part=>datePart.test(part))) {
    return Number(value)===Number(row.expected);
  }
  if(row.workday&&workdayStudyField(educationField(row))) return pickWorkdayStudy([value],row.expected)===0;
  if(row.key==='consent') return /^(yes|true)$/i.test(value);
  if(row.place) return pickLocationOption([value],row.place,{typeahead:true})===0;
  if(row.workdaySource) return workdaySourceOptions([value],row.workdaySource).specific.length>0;
  if(row.choices) return pickSourceOption([value],row.choices)===0;
  if(row.oracle&&row.race&&row.type==='checkboxes') {
    const selected=value.split(/\s*;\s*/), wanted=row.expected.split(/\s*;\s*/);
    return selected.length===wanted.length&&wanted.every(race=>pickRaceOption(selected,race)>=0);
  }
  const options=[row.type==='radio'?radioOptionLabel(value,row.label):value];
  return (row.degree?pickDegree:row.race?pickRaceOption:row.binary?pickBinaryOption:pickOption)(options,row.expected)===0;
}
export function reportFields(rows,values,{baseline=[],lostForm=false,blockedUpload=false,controls=[]}={}) {
  return rows.map((row,index)=>{
    const value=values[index]??null;
    const options=controls[index]?.options?.length?controls[index].options:row.options??[];
    const needsUser=row.oracle&&row.type==='combobox'&&!row.disabled&&value===''&&
      fieldQuestion(row.label)==='what is your gender'&&(!row.expected||pickOption([row.expected],'Prefer not to answer')===0)&&
      pickOption(options,'Female')>=0&&pickOption(options,'Male')>=0&&pickOption(options,'Prefer not to answer')<0;
    const expected=needsUser?'':row.expected||'', matched=!!expected&&matches(row,value);
    const before=baseline[index];
    // The picker implements prompt options with generated, unlabeled native checkboxes.
    const promptOption=row.workday&&row.type==='checkbox'&&row.name==='checkboxPanel'&&row.domId&&row.label===row.domId;
    const categoryFallback=value&&row.sourceFallback&&row.workdaySource&&
      (workdaySourceOptions([value],row.workdaySource).categories.length||workdaySourceFallbackRank(value)>=0);
    const state=needsUser?'needs user':matched?(matches(row,before)?'preserved':'filled'):row.untouched&&value&&before===value?'preserved':
      !expected&&row.key==='none'&&!row.untouched&&!promptOption&&value?'wrong':!expected?'none':
      lostForm||value===null||row.type==='file'&&!value&&blockedUpload?'unmeasured':
      categoryFallback||row.fallback&&matches({...row,expected:row.fallback},value)?'fallback':value?'wrong':'missed';
    return {label:row.label,type:row.type,domId:row.domId,name:row.name,required:row.required,disabled:row.disabled,options:row.options,
      expectedKey:row.key??'none',expected,value,before,filled:state==='filled',state};
  });
}
export function reportSiteValidation(field,row,validation) {
  const value=validation?.value??null;
  const valuePresent=Boolean(value);
  const valueLost=Boolean(field.value&&!valuePresent);
  const errors=[...new Set([validation?.errorText,validation?.validationMessage].filter(Boolean))];
  if(!errors.length&&validation?.requiredEmpty) errors.push('Required field is empty');
  if(!errors.length&&(validation?.ariaInvalid||validation?.nativeValid===false)) errors.push('Invalid value');
  const rejected=Boolean((field.expected||field.value)&&errors.length);
  return {...validation,value,valuePresent,valueLost,rejected,
    accepted:field.filled&&valuePresent&&matches(row,value)&&!errors.length,
    errors};
}
export function summarizeSiteValidation(fields) {
  const checked=fields.filter(field=>field.siteValidation);
  return {
    accepted:checked.length?checked.filter(field=>field.siteValidation.accepted).length:null,
    planned:fields.filter(field=>field.expected).length,
    siteIssues:checked.flatMap(({label,siteValidation:result})=>[
      ...result.rejected?['site rejected: '+label+': '+result.errors.join(' ')]:[],
      ...result.valueLost?['value lost: '+label]:[]
    ])
  };
}
export function addFillDiagnostics(fields,rows,diagnostics) {
  const byId=new Map();
  const attempted=new Set(diagnostics?.attempted);
  for(const result of [...diagnostics?.issues??[],...diagnostics?.results??[]]) {
    for(const id of new Set([result.id,...result.fieldIds??[]])) {
      if(id==null) continue;
      if(!byId.has(id)) byId.set(id,[]);
      byId.get(id).push(result);
    }
  }
  const identity=row=>JSON.stringify([row.domId||row.name,row.label,row.type]);
  const uniqueIds=(fields,key)=>[...new Set(fields.filter(row=>(row.domId||row.name)&&identity(row)===key).map(row=>row.id))];
  fields.forEach((field,index)=>{
    const row=rows[index];
    const key=identity(row);
    const matches=diagnostics?.fields&&uniqueIds(rows,key).length===1?uniqueIds(diagnostics.fields,key):[];
    const id=byId.has(row.id)||attempted.has(row.id)||matches.length!==1?row.id:matches[0];
    const results=byId.get(id)??[];
    const trace=results.flatMap(result=>result.promptTrace??[]);
    if(trace.length) field.promptTrace=trace;
    const latest=results.at(-1);
    const outcome=field.state==='preserved'?'The form retained its original value.':
      field.state==='filled'?'The form retained the profile value.':null;
    field.meshJob=latest?{state:latest.state??'failed',reason:latest.error??outcome,
      results:results.map(({state='failed',error,fallback})=>({state,error,fallback}))}:
      {state:'no result',reason:outcome??(!diagnostics?'MeshJob fill diagnostics were unavailable.':
        attempted.has(id)?'MeshJob returned no result for this planned field.':
          'MeshJob did not plan a fill for this field.'+(field.expected?'':' No matching profile value or saved answer.'))};
  });
}
const fieldSignature=row=>JSON.stringify([row.oracle&&(row.oraclePills||row.type==='file'&&fieldKey(row)==='resume')?row.name:
  row.domId||row.name||row.id,row.label,row.type,row.group]);
export function expectedRow(row,job,initial,form=[]) {
  if(job.provider==='oracle'&&!row.oracle) row={...row,oracle:true};
  if(row.oracle&&['addressLine1','addressLine2','postalCode','city','region1','region2'].includes(row.name)) {
    row={...row,oracleAddress:true};
  }
  const target=row.oracle?{...row,filled:false,edited:false,meshJobOwned:false,meshJobPlan:undefined}:
    initial?row:{...row,filled:false};
  const context=row.oracle?form.filter(other=>other.id!==row.id).map(other=>({...other,oracle:true,filled:true,meshJobOwned:false,preset:undefined})):[];
  const index=job.provider==='greenhouse'?form.findIndex(other=>other.id===row.id):-1;
  const fields=index>0?[...form.slice(0,index),target]:[target,...context];
  const entry=createFillPlan(fields,{...profileOptions,job}).find(fill=>fill.id===row.id);
  const saved=reusableAnswer(row,fakeAnswers,job);
  const key=fieldKey(row)??(entry?(saved&&workQuestion(row.label,job)?.intent)||fieldQuestion(row.label):'none');
  return {...row,key,expected:entry?.file?.name??(entry?.value==='true'?'Yes':entry?.value),
    degree:entry?.degree||row.workday&&workdayDegreeField(educationField(row)),binary:entry?.binary,
    untouched:initial&&row.filled&&!row.meshJobOwned,phoneHome:key==='phoneCountry'?entry?.country:undefined,race:entry?.race,fallback:entry?.fallback,
    choices:entry?.choices,workdaySource:entry?.workdaySource,sourceFallback:entry?.sourceFallback,
    dialingCode:row.workday&&key==='phone'?fakeProfile.phoneCountry:undefined,
    place:key==='currentLocation'&&entry?.place?{...entry.place,country:fakeProfile.country}:null};
}
export const inspect=async (dashboard,page,tabId)=>{
  const url=page.url();
  const id=tabId??await dashboard.evaluate(async url=>{
    const tabs=(await chrome.tabs.query({})).filter(tab=>tab.url===url);
    if(tabs.length!==1) throw new Error('Could not uniquely identify the sampling tab.');
    if(!tabs[0].active) throw new Error('The sampling tab is inactive in its browser window.');
    return tabs[0].id;
  },url);
  const view=await rpc(dashboard,'form:inspect',{tabId:id});
  const frameUrl=view.formDocumentId?await dashboard.evaluate(({id,documentId})=>chrome.webNavigation.getFrame({tabId:id,documentId}).then(frame=>frame?.url),
    {id,documentId:view.formDocumentId}):page.url();
  const frames=view.formDocumentId?page.frames().filter(frame=>frame.parentFrame()&&frame.url()===frameUrl):[page.mainFrame()];
  return {view,frame:frames.length===1?frames[0]:null,tabId:id};
};

export async function readAddedFields(dashboard,page,scanned,rows,values,job) {
  const current=await inspect(dashboard,page,scanned.tabId).catch(()=>null);
  if(!current||!current.frame||current.frame!==scanned.frame||current.view.page!==scanned.view.page||
    current.view.step!==scanned.view.step||current.view.formDocumentId!==scanned.view.formDocumentId) return;
  const initial=new Set(rows.map(fieldSignature));
  const added=current.view.fields.filter(row=>!initial.has(fieldSignature(row))).map(row=>expectedRow(row,job,false,current.view.fields));
  if(added.length) {
    const extra=await scanned.frame.evaluate(clientRead,{rows:added,fixture:false,workday:job.provider==='workday'}).catch(()=>[]);
    rows.push(...added);values.push(...extra);
  }
}

export async function auditDocument({sweep}) {
  const roots=[document];
  const discover=()=>{
    for(const root of roots) for(const node of root.querySelectorAll('*')) {
      if(node.shadowRoot&&!roots.includes(node.shadowRoot)) roots.push(node.shadowRoot);
    }
  };
  const tidy=text=>String(text??'').trim().replace(/\s+/g,' ');
  const visible=node=>node?.getClientRects().length>0&&getComputedStyle(node).visibility==='visible';
  const controls='input:not([type=hidden],[type=submit],[type=button],[type=reset],[type=password]),select,textarea,'+
    '[role=combobox],[role=radio],[role=checkbox],[aria-haspopup=listbox],.ashby-application-form-input-yesno,[contenteditable=true]';
  const fields=new Map();
  let sweepLimited=false;
  const collect=()=>{
    discover();
    for(const [index,root] of roots.entries()) {
      for(const node of root.querySelectorAll(controls)) {
        if(!visible(node)&&!(node.type==='file'&&([...node.labels??[]].some(visible)||visible(node.parentElement)))) continue;
        const container=node.closest('fieldset,section,[role=group],[role=radiogroup],.application-question');
        const section=tidy(container?.querySelector('legend,h1,h2,h3,h4,[role=heading]')?.innerText);
        const name=node.name||node.getAttribute('data-automation-id')||node.id;
        const label=tidy(node.getAttribute('aria-label')||node.getAttribute('aria-labelledby')?.split(/\s+/)
          .map(id=>root.getElementById(id)?.innerText).join(' ')||[...node.labels??[]].map(item=>item.innerText).join(' ')||
          node.getAttribute('placeholder')||name);
        const type=node.getAttribute('role')||node.type||
          (node.hasAttribute('aria-haspopup')?'combobox':node.tagName.toLowerCase());
        const value=node.type==='file'?[...node.files??[]].map(file=>file.name).join('; '):
          node.tagName==='SELECT'?[...node.selectedOptions].map(option=>tidy(option.textContent)).join('; '):
            ['checkbox','radio'].includes(type)?(node.checked||node.getAttribute('aria-checked')==='true'?'Yes':''):
              tidy(node.value??node.getAttribute('aria-valuetext')??node.textContent);
        fields.set(node,{id:node.id,name,label,type,section,value,shadow:index!==0,lazy:fields.get(node)?.lazy??afterInitialRead});
      }
    }
  };
  let afterInitialRead=false;
  collect();
  afterInitialRead=true;
  if(sweep) {
    // Read native disclosure panels and bring lazy sections into the viewport without activating site controls.
    for(const root of roots) for(const details of root.querySelectorAll('details')) if(visible(details)) details.open=true;
    const scrolls=new Set([document.scrollingElement]);
    for(const root of roots) for(const node of root.querySelectorAll('main,form,section,div,[role=main]')) {
      if(visible(node)&&node.scrollHeight>node.clientHeight+80&&/auto|scroll/.test(getComputedStyle(node).overflowY)) scrolls.add(node);
    }
    const deadline=Date.now()+18000;
    for(const node of scrolls) {
      if(!node) continue;
      const original=node.scrollTop, stride=Math.max(200,Math.floor(node.clientHeight*0.75));
      let count=0;
      for(let position=0;position<node.scrollHeight+stride;position+=stride) {
        if(count++===50||Date.now()>deadline) {sweepLimited=true;break;}
        node.scrollTop=position;
        await new Promise(done=>setTimeout(done,100));
        collect();
        if(position>=node.scrollHeight-node.clientHeight) break;
      }
      node.scrollTop=original;
    }
    collect();
  }
  return {openShadowRoots:roots.length-1,sweepLimited,controls:[...fields.values()]};
}

export async function auditForm(page,{sweep=false,scanned,rows=[]}={}) {
  const frames=new Set(page.frames()), reports=[];
  // Sweeping two nested documents concurrently can move a lazy frame out of the viewport.
  for(const frame of frames) {
    const url=new URL(frame.url()||'about:blank');
    const record={frame:url.origin==='null'?url.protocol:url.origin+url.pathname,embedded:frame!==page.mainFrame(),
      inspected:frame===scanned?.frame};
    try {
      if(record.embedded&&sweep) {
        const element=await frame.frameElement();
        try {await element.evaluate(node=>node.scrollIntoView({block:'nearest'}));}
        finally {await element.dispose();}
      }
      const result=await frame.evaluate(auditDocument,{sweep});
      reports.push({...record,...result});
    } catch(error) {reports.push({...record,error:error.message.split('\n')[0]});}
    if(sweep) for(const mounted of page.frames()) frames.add(mounted);
  }
  return matchFormCoverage(reports,rows);
}

export function matchFormCoverage(reports,rows) {
  return reports.map(record=>({...record,unscanned:record.controls?.filter(control=>!record.inspected||!rows.some(row=>
    (control.id&&control.id===row.domId)||(control.name&&control.name===row.name)||
    (!control.id&&!control.name&&control.label&&control.label===row.label&&control.type===row.type)))}));
}

export function summarizeFields(fields) {
  const misses=fields.filter(row=>row.state==='missed'||row.state==='wrong');
  const frequent=Object.entries(misses.reduce((counts,row)=>(counts[row.expectedKey]=(counts[row.expectedKey]??0)+1,counts),{}));
  return {withProfile:fields.filter(row=>row.expected).length,
    filled:fields.filter(row=>row.filled).length,missed:fields.filter(row=>row.state==='missed').length,wrong:fields.filter(row=>row.state==='wrong').length,
    preserved:fields.filter(row=>row.state==='preserved').length,
    unmeasured:fields.filter(row=>row.state==='unmeasured').length,needsLiveData:fields.filter(row=>row.state==='needs live data').length,fallback:fields.filter(row=>row.state==='fallback').length,
    topMisses:frequent.sort((a,b)=>b[1]-a[1]).slice(0,6).map(([key,count])=>key+' ('+count+')')};
}

// Restrict normalization to exact legacy fixture values on identified, untouched inputs.
export function replaceLegacyFixtureInputs(rows) {
  const roots=[document];
  for(const root of roots) for(const node of root.querySelectorAll('*')) if(node.shadowRoot) roots.push(node.shadowRoot);
  const inputs=roots.flatMap(root=>[...root.querySelectorAll('input')]);
  let cleared=0;
  for(const row of rows) {
    const matches=inputs.filter(input=>row.domId?input.id===row.domId:input.name===row.name);
    if(matches.length!==1) continue;
    const [node]=matches;
    if(!row.values.includes(node.value)||node.disabled||node.readOnly) continue;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,row.replacement??'');
    node.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
    node.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    cleared++;
  }
  return cleared;
}

export async function resetFixtureInputs({view,frame}) {
  const rows=view.fields.flatMap(row=>{
    if(row.edited||!row.filled||row.disabled||(!row.domId&&!row.name)) return [];
    if(row.workday&&row.group?.kind==='education'&&row.type==='text'&&row.name==='schoolName') {
      return [{domId:row.domId,name:row.name,values:['Example College'],replacement:fakeProfile.education[0].school}];
    }
    if(row.meshJobOwned) return [];
    const key=fieldKey(row);
    const values=key==='phone'?['555-0100','5550100']:key==='email'?['test.applicant@example.com']:null;
    return values?[{domId:row.domId,name:row.name,values}]:[];
  });
  return rows.length?frame.evaluate(replaceLegacyFixtureInputs,rows):0;
}
