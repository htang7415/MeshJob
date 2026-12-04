import { db, settings } from './db.js';
import { COUNTRY_OPTIONS, localSlot, searchTimes, structuredValue } from './domain.js';
import { ANSWER_PRESETS, ANSWER_QUESTION_LIMIT, applicationOnlyAnswer, calendarDate, citizenshipCountries, CITIZENSHIPS, fieldKey, fieldQuestion, legacyCitizenshipCountry, PROFILE_KEYS, retiredWorkAnswer, sponsorshipQuestion, sponsorshipStatus, startDateQuestion } from './form-rules.js';
import { PRICES, PRICE_VERSION } from './intelligence.js';
import { MAIL_CHECK_MINUTES, MAIL_PROVIDERS } from './mail.js';
import { removeMaterial, saveAnswer, storeMaterial, versionLabel } from './materials.js';
import { previewBackup, restoreBackup } from './portability.js';
import { badge,button,check,dataTable,dateLabel,el,elements,field,formDialog,input,link,money,paragraph,permit,readTokens,rpc,select,task,textarea,toast,tokenField } from './ui.js';
import { compareReleaseVersion } from './version.js';

const defaultSelect=(name,material,rows,current)=>field(material,select(name,[['','No default'],...rows.map(row=>[row.id,row.label])],current??''));
const buildForm=(children,submit,label='Save changes')=>el('form',{class:'stack',autocomplete:'off',onsubmit:task(async event=>{
  event.preventDefault();
  await submit(elements(event.currentTarget));
})},children,el('div',{class:'actions'},el('button',{class:'button primary',type:'submit'},label)));
function factsForm(config) {
  const fields=Object.entries(PROFILE_KEYS).filter(([key])=>key!=='fullName');
  return buildForm([
    el('div',{class:'form-grid'},fields.map(([key,label])=>field(label,key==='phoneType'?
      select(key,[['Mobile','Mobile'],['Home','Home'],['Work','Work']],config.profile.phoneType||'Mobile'):
      input(key,config.profile[key],{
        type:key==='email'?'email':key==='phone'?'tel':['linkedin','website','github'].includes(key)?'url':'text',maxlength:240
      }))))
  ],async values=>{
    values.fullName=[values.givenName,values.familyName].filter(Boolean).join(' ');
    await rpc('settings:update',{config:{profile:values}});toast('Profile saved.');
  },'Save profile');
}
function skillsForm(profile) {
  return el('div',{class:'stack'},el('h3',{},'Skills'),
    buildForm(tokenField('skills','Add skills',profile.skills,{placeholder:'Python, PyTorch'}).root,async values=>{
      await rpc('settings:update',{config:{profile:{skills:readTokens(values,'skills')}}});toast('Skills saved.');
    },'Save skills'));
}
const workFields={education:[['school','School'],['degree','Degree'],['field','Major'],['gpa','GPA'],['start','Start month'],['end','End month']],
  experience:[['employer','Employer'],['title','Job title'],['location','Location'],['start','Start month'],['end','End month'],['description','Description']]};
function historyDialog(key,index) {
  void (async()=>{
    const profile=(await settings()).profile;
    const rows=profile[key]??[];
    const existing=rows[index]??{};
    const education=key==='education';
    const end=input('end',historyDate(existing.end),{type:'month'});
    const endField=field('End month',end);
    const dayInput=name=>input(name+'Day',existing[name]?.slice(8,10)||'',{type:'number',min:1,max:31});
    const endDay=dayInput('end'), endDayField=field('End day (if known)',endDay);
    const currentField=check('current',education?'I currently study here':'I currently work in this role',existing.current===true);
    currentField.classList.add('wide');
    const current=currentField.querySelector('input');
    const sync=()=>{endField.hidden=endDayField.hidden=end.disabled=endDay.disabled=current.checked;};
    current.addEventListener('change',sync);
    sync();
    formDialog(index==null?'Add '+key:'Edit '+key,[el('div',{class:'form-grid'},workFields[key].map(([name,label],i)=>{
      if(name==='start') return [currentField,field(label,input('start',historyDate(existing.start),{type:'month'})),field('Start day (if known)',dayInput('start'))];
      if(name==='end') return [endField,endDayField];
      const value=existing[name]??'';
      if(name==='description') return Object.assign(field(label,textarea(name,value,{maxlength:12000})),{className:'field wide'});
      return field(label,input(name,value,{required:i===0}));
    }))],async values=>{
      values.current=values.current==='1';
      if(values.current) delete values.end;
      for(const key of ['start','end']) {
        const day=values[key+'Day'];
        if(day) {
          const date=calendarDate(values[key]+'-'+String(Number(day)).padStart(2,'0'));
          if(!date) throw new Error('Choose a valid '+key+' month and day.');
          values[key]=date;
        }
        delete values[key+'Day'];
      }
      const current=(await settings()).profile[key]??[];
      if(index==null) current.push(values);else current[index]=values;
      await rpc('settings:update',{config:{profile:{[key]:current}}});toast('Profile history saved.');
    });
  })().catch(error=>toast(error.message,true));
}
const historyDate=value=>value?.slice(0,7);
function profileHistory(profile,key) {
  const records=profile[key]??[];
  const drop=index=>formDialog('Remove profile entry',[paragraph('Remove this entry from future autofill plans.')],async()=>{
    const current=(await settings()).profile[key]??[];
    current.splice(index,1);
    await rpc('settings:update',{config:{profile:{[key]:current}}});toast('Removed.');
  },'Remove');
  return el('div',{class:'stack'},
    el('div',{class:'flex between'},el('h3',{},key==='experience'?'Work experience':'Education'),button('Add '+key,()=>historyDialog(key))),
    records.length?dataTable(['Entry','Dates',''],records.map((row,i)=>[
      [row.employer??row.school,row.title??row.degree].filter(Boolean).join(' · '),
      [historyDate(row.start)||'Unknown',row.current===true?'Present':historyDate(row.end)||'—'].join(' — '),
      el('div',{class:'actions'},button('Edit',()=>historyDialog(key,i)),button('Remove',()=>drop(i),'danger'))
    ])):paragraph('No '+key+' entries.','meta'));
}
function materialDialog(type,item) {
  const file=input('file','',{type:'file',accept:'.pdf,application/pdf',required:!item});
  const state=el('p',{role:'status'});
  const cancel=button('Cancel extraction',()=>operation?.abort(),'quiet',{hidden:true});
  let operation;
  formDialog((item?'Edit ':'Add ')+(type==='resume'?'resume':'cover letter'),[
    field(item?'Replacement PDF · optional':'PDF file',file),
    field('Target roles',input('label',item?.label,{maxlength:200,placeholder:'Software Engineer, ML Engineer'}),
      type==='resume'?'Shown as this resume’s name and used to pick the best resume for each job.':'Shown as this letter’s name.'),
    el('details',{},el('summary',{},'Review or supply extracted text'),field('Material text',textarea('text',item?.text??'',{maxlength:150000}))),
    state,cancel
  ],async values=>{
    state.textContent=file.files[0]?'Reading PDF locally…':'Saving material…';cancel.hidden=false;
    operation=new AbortController();
    try {
      const text=file.files[0]&&item&&values.text===item.text?'':values.text;
      const result=await storeMaterial({...values,tags:[],type,text,file:file.files[0],id:item?.id,signal:operation.signal});
      toast(result.warning||'PDF material saved.');
    } finally {state.textContent='';cancel.hidden=true;}
  });
}
function pdfPreview(item) {
  const url=URL.createObjectURL(item.blob);
  window.open(url,'_blank','noopener,noreferrer');
  setTimeout(()=>URL.revokeObjectURL(url),120_000);
}
function documentsView(config,rows) {
  const remove=item=>formDialog('Delete document',[
    paragraph('Delete '+item.name+' from local documents. Application history retains the recorded name and revision.')
  ],async()=>{
    await removeMaterial(item.id);toast('Document deleted.');
  },'Delete document');
  return ['resume','cover'].map(type=>{
    const label=type==='resume'?'Resume':'Cover letter';
    const items=rows.filter(row=>row.type===type);
    const key=type==='resume'?'defaultResume':'defaultCover';
    return el('div',{class:'document-group stack'},
      el('div',{class:'flex between'},el('h3',{},type==='resume'?'Resumes':'Cover letters'),button('Add '+label.toLowerCase(),()=>materialDialog(type))),
      items.length?el('ul',{class:'inset'},items.map(item=>el('li',{},
        el('div',{},el('strong',{},versionLabel(item)),paragraph(item.name,'meta')),
        el('div',{class:'actions'},button('Preview',()=>pdfPreview(item),'small'),button('Edit',()=>materialDialog(type,item),'small',{'aria-label':'Edit '+item.label}),button('Delete',()=>remove(item),'danger small'))
      ))):paragraph('No '+label.toLowerCase()+' PDFs yet.','meta'),
      items.length>0&&buildForm(defaultSelect(key,'Default '+label.toLowerCase(),items,config[key]),async values=>{
        await rpc('settings:update',{config:values});toast('Default document saved.');
      },'Save default'));
  });
}
function answerDialog(answer,preset,duplicates=[],otherClearRows=[]) {
  const question=preset?.question??answer?.question??'';
  const conflict=new Set(duplicates.map(row=>row.value)).size>1;
  const value=conflict?'':answer?.value??preset?.initial??'';
  let answerControl;
  if(preset?.countries) {
    answerControl=tokenField('countries',preset?.question===CITIZENSHIPS?'All countries of citizenship or nationality':'Answer',value,
      {choices:COUNTRY_OPTIONS,custom:false}).root;
  } else if(preset?.date) {
    const date=calendarDate(value);
    answerControl=field('Earliest start date',input('value',date,{type:'date',required:true}),value&&!date?'Previously saved: '+value:null);
  } else if(preset?.multiple) {
    answerControl=tokenField('choices','Answer',value.split(/\s*;\s*/),{choices:preset.choices,custom:false}).root;
  } else if(preset?.choices) {
    const options=value&&!preset.choices.includes(value)?[...preset.choices,value]:preset.choices;
    answerControl=field('Answer',select('value',[['','Choose an answer'],...options],value,{required:true}));
  } else {
    answerControl=field('Answer',textarea('value',value,{required:true,maxlength:6000}));
  }
  const {dialog}=formDialog(answer?'Edit answer':'Set answer',[
    preset?el('p',{class:'answer-question'},question):field('Question',textarea('question',question,{required:true,maxlength:ANSWER_QUESTION_LIMIT})),
    conflict&&paragraph('Saved answers disagree. Confirm which answer to keep.','meta'),
    answerControl,
    (answer||otherClearRows.length>0)&&el('div',{class:'actions'},button('Clear answer',task(async()=>{
      await db.answers.bulkDelete([...new Set([answer,...duplicates,...otherClearRows].filter(Boolean).map(row=>row.id))]);
      dialog.close();toast('Answer cleared.');
    }),'danger small'))
  ],async values=>{
    const response=preset?.countries?readTokens(values,'countries').join(', '):preset?.multiple?readTokens(values,'choices').join('; '):values.value;
    if(preset?.question===CITIZENSHIPS&&!response) throw new Error('Select at least one country to confirm the list.');
    if(preset?.date&&!calendarDate(response)) throw new Error('Choose a valid start date.');
    if(preset?.multiple&&response.includes(';')&&response.includes('Prefer not to answer')) throw new Error('Choose disclosures or Prefer not to answer.');
    if(structuredValue(response))throw new Error('Enter a plain-text answer.');
    if(!preset&&applicationOnlyAnswer(values.question)) throw new Error('Save application-specific answers from the application’s side panel.');
    if(!preset&&startDateQuestion(values.question)) throw new Error('Choose your earliest start date in Profile → Answers.');
    if(!preset&&(fieldQuestion(values.question)===fieldQuestion(CITIZENSHIPS)||
      legacyCitizenshipCountry({verified:true,scope:'global',questionKey:values.question})))
      throw new Error('Edit Citizenships and nationalities in Profile → Answers.');
    if(!preset&&Object.hasOwn(PROFILE_KEYS,fieldKey({label:values.question,type:'text'}))) throw new Error('Edit this detail in Profile → About you.');
    await saveAnswer({question:preset?question:values.question,value:response,id:answer?.id,scope:'global'});
    toast('Answer saved.');
  });
}

const answerValue=value=>el('span',{class:'answer-value',title:value||null},value?badge(value):el('span',{class:'meta'},'Not set'));
function sponsorshipRow(country,answers,displayed) {
  const questions=['now','future',undefined].map(timing=>sponsorshipQuestion(country,timing));
  const keys=questions.map(fieldQuestion);
  const rows=answers.filter(answer=>answer.verified&&answer.scope==='global'&&keys.includes(fieldQuestion(answer.questionKey)));
  rows.forEach(answer=>displayed.add(answer.id));
  const status=sponsorshipStatus(country,rows), title='Employer sponsorship · '+country;
  const summary=status.conflict?'Confirm saved answers':status.now||status.future?
    `Now: ${status.now||'Not set'} · Future: ${status.future||'Not set'}`:status.combined==='Yes'?'Yes · Timing not set':'';
  const edit=()=>formDialog(title,[
    status.conflict&&paragraph('Saved answers disagree. Confirm your answer for each time period.','meta'),
    field('Required now',select('now',[['','Not set'],'Yes','No'],status.now??'')),
    field('Required in the future',select('future',[['','Not set'],'Yes','No'],status.future??'')),
    status.combined==='Yes'&&status.now!=='Yes'&&status.future!=='Yes'&&check('legacy','Keep Yes for combined questions when timing is unknown',true)
  ],async values=>{
    const combined=values.legacy&&values.now!=='Yes'&&values.future!=='Yes'&&!(values.now==='No'&&values.future==='No')?'Yes':'';
    await db.transaction('rw',db.answers,async()=>{
      const current=await db.answers.filter(answer=>answer.verified&&answer.scope==='global'&&keys.includes(fieldQuestion(answer.questionKey))).toArray();
      for(const [index,value] of [values.now,values.future,combined].entries()) {
        const matching=current.filter(answer=>fieldQuestion(answer.questionKey)===keys[index]);
        if(value) {
          const saved=await saveAnswer({id:matching[0]?.id,question:questions[index],value,scope:'global'});
          await db.answers.bulkDelete(matching.filter(answer=>answer.id!==saved.id).map(answer=>answer.id));
        } else await db.answers.bulkDelete(matching.map(answer=>answer.id));
      }
    });
    toast('Sponsorship saved.');
  });
  return el('li',{class:'answer-row'},el('span',{class:'answer-label'},title),answerValue(summary),
    button(rows.length?'Edit':'Set answer',edit,'quiet',{'aria-label':(rows.length?'Edit: ':'Set answer: ')+title}));
}
function answersView(answers,profile) {
  const displayed=new Set();
  const split=ANSWER_PRESETS.findIndex(preset=>preset.question==='Do you have a disability?');
  const work=ANSWER_PRESETS.slice(0,split);
  const answerRow=preset=>{
    if(preset.sponsorship) return sponsorshipRow(preset.sponsorship,answers,displayed);
    const matches=answers.filter(row=>row.verified&&row.scope==='global'&&fieldQuestion(row.questionKey)===fieldQuestion(preset.question));
    const [answer]=matches;
    matches.forEach(match=>displayed.add(match.id));
    const conflict=new Set(matches.map(row=>row.value)).size>1;
    if(preset.question===CITIZENSHIPS) {
      const legacy=Map.groupBy(answers.filter(legacyCitizenshipCountry),legacyCitizenshipCountry);
      const known=[...legacy].flatMap(([country,entries])=>{
        entries.forEach(entry=>displayed.add(entry.id));
        const values=new Set(entries.map(entry=>/^yes\b/i.test(entry.value)?'Yes':/^no\b/i.test(entry.value)?'No':null));
        return values.size===1&&!values.has(null)?[[country,[...values][0]]]:[];
      });
      const countries=citizenshipCountries(answers);
      const summary=conflict?'Confirm saved answers':countries?.join(', ')||known.map(([country,value])=>country+': '+value).join(' · ');
      return el('li',{class:'answer-row'},el('span',{class:'answer-label'},preset.question),answerValue(summary),
        button(answer?'Edit':'Set answer',()=>answerDialog(answer,{...preset,initial:known.filter(([,value])=>value==='Yes').map(([country])=>country).join(', ')},
          matches,[...legacy.values()].flat()),
          'quiet',{'aria-label':(answer?'Edit: ':'Set answer: ')+preset.question}));
    }
    return el('li',{class:'answer-row'},el('span',{class:'answer-label'},preset.question),
      answerValue(conflict?'Confirm saved answers':answer?.value),
      button(answer?'Edit':'Set answer',()=>answerDialog(answer,preset,matches),'quiet',{'aria-label':(answer?'Edit answer: ':'Set answer: ')+preset.question}));
  };
  const workRows=work.map(answerRow), equalRows=ANSWER_PRESETS.slice(split).map(answerRow);
  const custom=Map.groupBy(answers.filter(answer=>{
    if(displayed.has(answer.id)||answer.scope!=='global'||applicationOnlyAnswer(answer.question)||retiredWorkAnswer(answer.question)) return false;
    const key=fieldKey({label:answer.question,type:answer.type});
    return !(key==='fullName'?profile.fullName||profile.givenName&&profile.familyName:profile[key]);
  }),answer=>JSON.stringify([fieldQuestion(answer.questionKey),answer.type]));
  const attestations=input('autoConfirmAttestations','1',{type:'checkbox',checked:profile.autoConfirmAttestations===true,
    'aria-label':'Auto-confirm standard application attestations'});
  attestations.addEventListener('change',task(()=>rpc('settings:update',{
    config:{profile:{autoConfirmAttestations:attestations.checked}}
  }),'Saved.'));
  return [
    el('ul',{class:'settings-list'},row('Auto-confirm standard application attestations',attestations,
      'Confirm standard application statements, agree to applicant terms and privacy policies, and opt in to future job consideration.')),
    el('div',{class:'actions'},button('Add reusable answer',()=>answerDialog(),'small')),
    el('h3',{},'Work and contact'),el('ul',{class:'inset'},workRows),
    el('h3',{},'Equal employment'),el('ul',{class:'inset'},equalRows),
    custom.size>0&&el('h3',{},'Custom answers'),
    custom.size>0&&el('ul',{class:'inset'},[...custom.values()].map(matches=>{const [answer]=matches;return el('li',{class:'answer-row'},
      el('span',{class:'answer-label'},answer.question),
      answerValue(new Set(matches.map(row=>row.value)).size>1?'Confirm saved answers':answer.value),
      button('Edit',()=>answerDialog(answer,undefined,matches),'quiet',{'aria-label':'Edit answer: '+answer.question}));}))
  ];
}
function operation(label,type,describe) {
  const id=crypto.randomUUID();
  const status=el('p',{role:'status'},'Working…');
  let done=false;
  const action=button('Cancel',task(async()=>{await rpc('operation:cancel',{op:id});status.textContent='Cancelling…';}));
  const {dialog}=formDialog(label,[status,action]);
  dialog.addEventListener('cancel',e=>{if(!done){e.preventDefault();action.click();}});
  void rpc(type,{op:id}).then(data=>{status.textContent=(data?.result&&describe?.(data.result))||'Completed. See integration status.';},
    error=>{status.textContent=error.message;}).finally(()=>{done=true;action.replaceWith(button('Close',()=>dialog.close(),'primary'));});
}
const row=(label,control,help)=>el('li',{},el('div',{class:'label'},el('span',{},label),help&&el('small',{},help)),el('div',{class:'control'},control));
const toggle=(name,label,checked,help)=>{
  const box=input(name,'1',{type:'checkbox',checked,'aria-label':label});
  box.addEventListener('change',task(()=>rpc('settings:update',{config:{[name]:box.checked}}),'Saved.'));
  return row(label,box,help);
};
function jobSearch(config,{searchMode,discoveryPreferences}) {
  return el('ul',{class:'settings-list'},
    row('Discovery preferences',button('Edit',()=>discoveryPreferences(),'small')),
    row('Search status',button(config.mode,()=>searchMode(config),'small',{'aria-label':'Search '+config.mode.toLowerCase()}),'Pause or finish automatic checks and alerts.'),
    toggle('directAlerts','New job notifications',config.directAlerts),
    row('Test notification',button('Send test',task(()=>rpc('notification:test'),'Test notification sent. If nothing appears, allow notifications for Google Chrome in System Settings → Notifications.'),'small')));
}
function claude(config,usage) {
  const status=el('span',{});
  const refresh=async()=>{const data=await rpc('integrations:status');status.replaceChildren(data.claude?badge('Connected','ok'):badge('Not connected'));};
  void refresh().catch(()=>{});
  const day=localSlot(new Date(),[]).day;
  const month=day.slice(0,7);
  const spent=usage.filter(item=>item.month===month).reduce((total,item)=>total+item.cost,0);
  const overshoot=spent-config.budget;
  const dailySpent=usage.filter(item=>item.day===day).reduce((total,item)=>total+item.cost,0);
  const dailyOvershoot=dailySpent-config.dailyBudget;
  const key=()=>formDialog('Claude API key',[
    field('API key',input('key','',{type:'password',autocomplete:'off',required:true})),
    paragraph('MeshJob stores your key in this Chrome profile, unencrypted, and uses it to authenticate with Anthropic. Depending on the feature, Anthropic receives search preferences and leads, posting URLs or descriptions, relevant profile facts and resume text, form labels and field types, or selected recruiting email excerpts, sender details and Tracker matches.'),
    !config.claudeConsentAt&&check('consent','I agree to send this data to Anthropic when using Claude.')
  ],async ({key,consent})=>{
    if(!config.claudeConsentAt&&!consent) throw new Error('Agree to the Claude disclosure to continue.');
    await permit(['https://api.anthropic.com/*']);
    await rpc('secret:claude',{key,agreed:!!consent});
    await refresh();toast('Claude connected.');
  },'Connect');
  const budget=input('budget',config.budget,{type:'number',min:0,max:10000,step:'1','aria-label':'Monthly limit (estimated) in USD'});
  budget.addEventListener('change',task(()=>rpc('settings:update',{config:{budget:Number(budget.value)}}),'Budget saved.'));
  const times=input('slots',config.slots.join(', '),{'aria-label':'Search times','placeholder':'10:00, 14:00, 18:00',autocomplete:'off'});
  times.addEventListener('change',task(async()=>{
    const value=searchTimes(times.value);
    if(!value.length) throw new Error('Enter 1 to 6 times, such as 10:00, 14:00, 18:00.');
    await rpc('settings:update',{config:{slots:value}});times.value=value.join(', ');
  },'Search times saved.'));
  const models=Object.keys(PRICES);
  const model=select('model',models,config.model,{'aria-label':'Model'});
  model.addEventListener('change',task(()=>rpc('settings:update',{config:{model:model.value,draftModel:model.value}}),'Model saved.'));
  return [el('ul',{class:'settings-list'},
    row('Claude',el('span',{class:'actions'},status,button('Set key',key,'small'),button('Clear',task(async()=>{await rpc('secret:claude',{key:''});await refresh();}),'quiet small'))),
    row('Model',model,'Pricing checked '+PRICE_VERSION+'.'),
    row('Monthly limit (estimated) · USD',budget,[
      'Spent this month '+money(spent)+'. Estimates can differ from provider billing.',
      overshoot>0&&[el('br',{}),'Over the estimated limit by '+money(overshoot)+'. New paid requests are stopped until next month or a higher limit.']
    ]),
    row('Daily limit (estimated) · USD',money(config.dailyBudget),[
      'Spent today '+money(dailySpent)+'.',
      dailyOvershoot>0&&[el('br',{}),'Over the estimated limit by '+money(dailyOvershoot)+'. New paid requests are stopped until tomorrow.']
    ]),
    toggle('autoMatch','Match new jobs',config.autoMatch,'Scores new matching jobs against your profile.'),
    toggle('dailySearch','Daily web search',config.dailySearch,'Looks for employers hiring for your roles at the times below, local time.'),
    row('Search times',times,'Up to 6 times a day; one extra search is kept for a manual search or new titles.'))];
}
function copyable(value,label) {
  return el('span',{class:'actions'},el('code',{class:'copy'},value),button('Copy',task(async()=>{await navigator.clipboard.writeText(value);},'Copied.'),'quiet small',{'aria-label':'Copy '+label}));
}
// Any Google account works; if the build ships no OAuth client, the user adds their own once (no rebuild).
// Google keeps Publish app disabled until Branding has a home page and privacy policy on an authorized domain.
const MESHJOB_HOME='https://github.com/htang7415/MeshJob';
const MESHJOB_PRIVACY=MESHJOB_HOME+'/blob/main/PRIVACY.md';
// Each step: what to open, then the exact values to enter, in the order the console asks for them.
const step=(title,url,...body)=>el('li',{class:'setup-step'},el('div',{class:'step-body'},
  el('div',{class:'step-head'},el('strong',{},title),url&&link('Open ↗',url)),body.filter(Boolean)));
const enter=(label,value,copy)=>el('div',{class:copy?'step-field stacked':'step-field'},el('span',{},label),copy?copyable(value,label):el('b',{},value));
const note=text=>el('p',{class:'step-note'},text);
const SETUP={
  gmail:{label:'Gmail',idLabel:'Client ID',placeholder:'1234-abc.apps.googleusercontent.com',steps:redirect=>[
    step('Enable the Gmail API','https://console.cloud.google.com/apis/library/gmail.googleapis.com',
      note('Create a project if Google asks (any name), then click Enable.')),
    step('Set up Google Auth Platform','https://console.cloud.google.com/auth/overview',
      note('Click Get started and fill in:'),
      enter('App name','MeshJob'),enter('Support and contact email','your own email'),enter('Audience','External'),
      note('Agree to the policy and click Create.')),
    step('Add the app links','https://console.cloud.google.com/auth/branding',
      note('On Branding, fill in these three and click Save. Leave the logo empty, or Google requires a review.'),
      enter('Application home page',MESHJOB_HOME,true),enter('Privacy policy link',MESHJOB_PRIVACY,true),
      enter('Authorized domain (Add domain)','github.com',true),
      note('Google may later say “Your branding is not being shown to users” or list verification issues. Ignore it: sign-in still works.')),
    step('Publish the app','https://console.cloud.google.com/auth/audience',
      note('On Audience, click Publish app, then Confirm. The status changes to In production.')),
    step('Create the OAuth client','https://console.cloud.google.com/auth/clients/create',
      enter('Application type','Web application'),
      enter('Authorized redirect URIs (Add URI)',redirect,true),
      note('Click Create and copy the Client ID it shows.')),
    step('Paste the Client ID below and click Connect',null,
      note('Chrome first asks to let MeshJob read Gmail: click Allow. A Google window then opens; it may be behind this one.'),
      note('Choose your account. On “Google hasn’t verified this app” (it is your own app), click Advanced → Go to MeshJob. If Google shows a “View your email messages” checkbox, tick it. Click Continue.'),
      note('Just published? Google can take a few minutes to apply it. If you see “Access blocked”, wait and try again.'))]},
  outlook:{label:'Outlook',idLabel:'Application (client) ID',placeholder:'00000000-0000-0000-0000-000000000000',steps:redirect=>[
    step('Register an app','https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/CreateApplicationBlade',
      enter('Name','MeshJob'),enter('Supported account types','Any organization and personal Microsoft accounts'),
      enter('Redirect URI platform','Web'),enter('Redirect URI',redirect,true),note('Click Register.')),
    step('Turn on access tokens',null,note('Open Authentication, tick Access tokens under Implicit grant, and click Save.')),
    step('Paste the Application (client) ID below and click Connect',null,
      note('Copy it from the app’s Overview page. Work accounts may need an administrator to approve the app.'),
      note('Chrome first asks to let MeshJob read Outlook mail: click Allow. A Microsoft window then opens; it may be behind this one.'))]}
};
// Each user connects their own mailbox with their own app: no shared client, no user cap, any account.
// One Connect button: the user picks the email type, and only that type's setup is shown.
const PROVIDER_CHOICES=[['gmail','Gmail or Google Workspace'],['outlook','Outlook, Hotmail or Microsoft 365'],['other','Other (Yahoo, iCloud, QQ, 163…)']];
function mailSetup(status,initial,after) {
  const provider=select('provider',PROVIDER_CHOICES,initial,{'aria-label':'Email type'});
  const guide=el('div',{class:'stack'});
  let steps,submit,cancel,errors;
  const render=()=>{
    const name=provider.value,spec=SETUP[name],saved=status.clients[name];
    if(errors) errors.hidden=true;
    if(submit) {submit.textContent=name==='other'?'Close':'Connect';cancel.hidden=name==='other';}
    if(!spec) {
      steps=null;
      guide.replaceChildren(paragraph('MeshJob can read Gmail and Outlook. In your mailbox settings, forward recruiting mail to a Gmail or Outlook address, then connect that address here.'),
        paragraph('To add a single message instead, use Tracker → ⋯ → Add email.','meta'));
      return;
    }
    const list=el('ol',{class:'steps'},spec.steps(status.mailRedirect));
    steps=saved?el('details',{},el('summary',{},'Setup steps'),list):null;
    guide.replaceChildren(...(!status.mailConsentAt?[
      paragraph('MeshJob uses read-only access and checks only mail received after connecting. It classifies mail locally. If Claude is connected, selected recruiting email subjects, sender details, excerpts and Tracker matches may be sent to Anthropic.'),
      check('consent','I agree to this use of my email.')
    ]:[]),steps??el('div',{class:'stack'},paragraph('One-time setup, about five minutes. The app is yours alone; MeshJob only reads mail.','meta'),list),
      field(spec.idLabel,input('clientId',saved,{required:true,placeholder:spec.placeholder})));
  };
  provider.addEventListener('change',render);render();
  // While sign-in runs, say where to finish it: Chrome's sign-in window can open behind this one.
  const waiting=el('p',{class:'meta',role:'status',hidden:true});
  const {form}=formDialog('Connect email',[field('Email type',provider),guide,waiting],async ({provider:name,clientId,consent})=>{
    if(name==='other') return;
    if(!status.mailConsentAt&&!consent) throw new Error('Agree to the email disclosure to continue.');
    try {
      if(clientId!==status.clients[name]) await rpc('mail:client',{provider:name,clientId});
      await connectMail(name,!!consent,()=>{waiting.textContent=(name==='outlook'?'A Microsoft sign-in window is open. Choose your account and accept the permissions there.':
        'A Google sign-in window is open. Choose your account, then Advanced → Go to MeshJob → Continue.')+' Don’t see it? It may be behind this window (press Cmd+` or Alt+Tab).';
        waiting.hidden=false;submit.textContent='Waiting for sign-in…';});
      after?.();
    } catch(error) {
      // Keep the dialog open with the cause, the steps in view and a retry.
      waiting.hidden=true;if(steps) steps.open=true;
      submit.textContent='Try again';
      throw error;
    }
  },'Connect');
  submit=form.querySelector('button[type=submit]');cancel=form.querySelector('.dialog-actions button:not([type=submit])');errors=form.querySelector('.form-error');render();
}
async function connectMail(provider,agreed,signingIn) {
  await permit(MAIL_PROVIDERS[provider].origins,['identity']).catch(()=>{throw new Error('Chrome permission was declined. Click Try again and choose Allow.');});
  signingIn?.();
  const {account}=await rpc('mail:connect',{provider,agreed});
  toast((account||MAIL_PROVIDERS[provider].label)+' connected. MeshJob reads recruiting mail only.');
}
export function addMailDialog() {
  const file=input('eml','',{type:'file',accept:'.eml,message/rfc822,text/plain'});
  formDialog('Add an email',[
    paragraph('For any mailbox: paste the subject and text of a recruiting email, or choose a saved .eml file.'),
    field('Email',textarea('text','',{rows:8,placeholder:'Subject: Interview invitation\n\nHi …'})),field('Or a saved email file',file)
  ],async values=>{
    const text=file.files[0]?await file.files[0].text():values.text;
    const result=await rpc('mail:add',{text});
    toast(result.duplicate?'This email was already added.':[result.category&&result.category!=='unknown'?result.category:'Email added',
      result.linked?'linked to '+result.linked:'review it in Needs attention',result.urgent&&'action required'].filter(Boolean).join(' · '));
  },'Add email');
}
// MeshJob never changes the mailbox (read-only scope); the mail app's own filter or rule marks routine confirmations read.
const QUIET_PHRASES=['thank you for applying','thanks for applying','application received','we received your application','thank you for your application'];
const QUIET_QUERY='subject:('+QUIET_PHRASES.map(phrase=>'"'+phrase+'"').join(' OR ')+')';
function quietMailDialog(provider,account) {
  const outlook=provider==='outlook';
  const gmailSearch='https://mail.google.com/mail/'+(account?'?authuser='+encodeURIComponent(account):'u/0/')+'#search/'+encodeURIComponent(QUIET_QUERY);
  formDialog('Mark confirmation emails as read',[
    paragraph('MeshJob only reads your mailbox and never changes it. To stop “Thank you for applying” emails showing as unread, add a '+(outlook?'rule in Outlook':'filter in Gmail')+'. MeshJob still reads these emails and updates Tracker; rejections, assessments and interviews stay unread.'),
    el('ol',{class:'steps'},...(outlook?[
      step('Add a rule','https://outlook.live.com/mail/0/options/mail/rules',note('In Outlook settings, open Mail → Rules → Add new rule.')),
      step('Match the subject','',note('Condition: Subject includes. Add each phrase:'),...QUIET_PHRASES.map(phrase=>enter('Phrase',phrase,true))),
      step('Mark as read','',note('Action: Mark as read. Click Save.'))
    ]:[
      step('Search for confirmation emails',gmailSearch,note('Open ↗ runs this search in Gmail, or paste it into the Gmail search bar:'),enter('Search',QUIET_QUERY,true)),
      step('Create the filter','',note('In the search bar, click Show search options (the sliders icon), then Create filter.')),
      step('Mark as read','',note('Tick Mark as read. Optional: Apply the label (for example Job/Applied), Skip the Inbox, and Also apply filter to matching conversations. Click Create filter.'))
    ]))
  ]);
}
// Connected means a check of the mailbox has succeeded since connecting, not only that sign-in finished.
export function mailState(config,health) {
  if(!config.gmail) return 'off';
  if(health?.error) return 'error';
  return health?.successAt?'ok':'checking';
}
// One row: Connect email when off; once connected, the address and whether its last check worked.
function email(config,health) {
  const provider=MAIL_PROVIDERS[config.mailProvider]?.label??'Gmail';
  const state=mailState(config,health);
  const title=el('span',{},state==='off'?'Not connected':provider);
  const status=el('span',{class:'actions'});
  const setup=(data,name)=>()=>mailSetup(data,name,refresh);
  const disconnect=()=>formDialog('Disconnect email',[paragraph('Recorded events stay.'),config.mailProvider==='gmail'&&check('revoke','Also revoke Google access')],
    async values=>{await rpc('mail:disconnect',{revoke:!!values.revoke});toast('Email disconnected.');},'Disconnect');
  const mark={off:'',checking:'⏳',ok:'✅',error:'⚠️'}[state];
  const detail={
    off:'Reads application emails to update Tracker. Read-only.',
    checking:'Connected · checking your inbox…',
    ok:'Connected · checked '+dateLabel(health?.successAt)+' · checks every '+MAIL_CHECK_MINUTES+' minutes'+(config.mode==='Active'?'':' while search is Active'),
    error:'Not working · '+(health?.error||'The last check failed.')
  }[state];
  // Check now says what was read and since when, so “nothing new” reads as a working check.
  const checked=({accepted=0,urgent=0,hasMore})=>[
    accepted?'Found '+accepted+' new recruiting email'+(accepted===1?'':'s')+(urgent?', '+urgent+' need'+(urgent===1?'s':'')+' action':'')+'. Tracker is updated.':
      'No new recruiting email.',
    hasMore?'More mail is waiting; MeshJob continues in a minute.':
      'MeshJob reads mail received '+(config.gmailSince?'since '+dateLabel(config.gmailSince):'after you connected')+'.'].join(' ');
  const refresh=async()=>{
    const data=await rpc('integrations:status');
    if(config.gmail&&data.mailAccount) title.textContent=data.mailAccount;
    const remove=button('Disconnect',disconnect,'quiet small');
    const reconnect=()=>button('Reconnect',setup(data,config.mailProvider),'primary small');
    status.replaceChildren(...{
      off:[button('Connect email',setup(data,data.clients[config.mailProvider]?config.mailProvider:['gmail','outlook'].find(name=>data.clients[name])??'gmail'),'primary small')],
      checking:data.mailAccount?[remove]:[reconnect(),remove],
      ok:[button('Check now',()=>operation('Check email','gmail:sync',checked),'small'),remove],
      error:[reconnect(),remove]
    }[state]);
  };
  void refresh().catch(()=>{});
  const quiet=state!=='off'&&row('Confirmation emails',button('Mark as read…',()=>quietMailDialog(config.mailProvider,title.textContent.includes('@')?title.textContent:''),'small'),
    'Mark “Thank you for applying” emails as read with a '+(config.mailProvider==='outlook'?'rule in Outlook.':'filter in Gmail.'));
  return el('ul',{class:'settings-list'},
    el('li',{class:'mail-status '+state,role:'status'},
      el('div',{class:'label'},el('span',{class:'mail-heading'},mark&&el('span',{class:'mail-mark','aria-hidden':'true'},mark),title),el('small',{},detail)),
      el('div',{class:'control'},status)),quiet);
}
function registrationEmail(config) {
  const email=input('registrationEmail','',{type:'email',placeholder:config.profile.email||'name@example.com','aria-label':'Sign-up email',maxlength:254});
  const password=input('registrationPassword','',{type:'password',autocomplete:'new-password','aria-label':'Sign-up password',maxlength:256,placeholder:'Not set'});
  // The saved password never returns to the page; dots stand in for it.
  const saved=on=>{password.placeholder=on?'••••••••••':'Not set';password.classList.toggle('masked',on);password.title=on?'Saved · type to replace':'';clear.hidden=!on;};
  const clear=button('Clear',task(async()=>{await rpc('secret:registration',{password:''});password.value='';saved(false);},'Password cleared.'),'quiet small');
  void rpc('integrations:status').then(data=>{
    email.value=data.registrationEmail;
    saved(!!data.registrationPassword);
  }).catch(()=>{});
  email.addEventListener('change',task(()=>rpc('secret:registration',{email:email.value}),'Registration email saved.'));
  password.addEventListener('change',task(async()=>{
    if(!password.value) return;
    await rpc('secret:registration',{password:password.value});
    password.value='';saved(true);
  },'Registration password saved.'));
  return el('div',{class:'stack compact'},el('ul',{class:'settings-list'},
    row('Sign-up email',email),
    row('Sign-up password',el('span',{class:'actions'},password,clear))),
    note('Filled only into Create Account forms on job sites. Use upper and lower case letters, a number and a symbol so most sites accept it. Chrome Password Manager saves each account; sign in with it later.'));
}
function restoreDialog() {
  const file=input('backup','',{type:'file',accept:'.zip,application/zip',required:true});
  const details=el('div',{class:'stack'});
  const {dialog}=formDialog('Import a MeshJob backup',[
    field('Backup ZIP',file),details
  ],async ()=>{
    if(!file.files[0]) throw new Error('Choose a backup ZIP.');
    const snapshot=await previewBackup(file.files[0]);
    const counts=Object.keys(snapshot.records).filter(key=>Array.isArray(snapshot.records[key])).map(key=>[key,snapshot.records[key].length]);
    const selected=select('mode',[['merge','Merge new records into this profile'],['replace','Replace all local records']],'merge');
    const restore=async mode=>{
      const result=await restoreBackup(snapshot,mode);
      // The transaction already paused the search. Stop browser-side background work after it commits.
      await rpc('mode:set',{mode:'Paused',cleanupOnly:true}).catch(()=>{});
      dialog.close();
      toast(result.applications+(mode==='replace'?' applications restored.':' applications added.'));
    };
    details.replaceChildren(paragraph('Checksums verified · exported '+dateLabel(snapshot.manifest.exportedAt)),
      dataTable(['Records','Count'],counts),field('Restore mode',selected),
      button('Restore verified backup',()=>{
        if(selected.value==='replace') {
          formDialog('Replace local MeshJob records',[
            paragraph('This removes current jobs, applications, history, sources, answers, and PDFs. Export a backup of this profile before continuing.'),
            check('confirm','I want to replace local records.')
          ],async values=>{
            if(!values.confirm) throw new Error('Confirm local replacement.');
            await restore('replace');
          },'Replace local records');
        } else task(()=>restore('merge'))();
      },'primary'));
    return false;
  },'Verify and preview');
}
function localData({backup,storageHelp}) {
  const estimate=el('p',{class:'meta'},'Checking browser storage…');
  if(navigator.storage?.estimate) void navigator.storage.estimate().then(data=>{
    estimate.textContent=typeof data.usage==='number'?'Chrome reports '+(data.usage/1048576).toFixed(2)+' MiB in use for this extension.':'Storage estimate unavailable.';
  }).catch(()=>{estimate.textContent='Storage estimate unavailable.';});
  return [
    estimate,el('div',{class:'actions'},button('Download backup ZIP',task(backup),'primary'),button('Import backup ZIP',restoreDialog),button('Storage details',storageHelp),
      button('Clear all MeshJob data',()=>formDialog('Clear local MeshJob data',[
        paragraph('This permanently removes MeshJob records and local credentials on this device. You can export a backup first.'),
        button('Download a backup',task(backup)),field('Type DELETE to confirm',input('confirm','',{required:true,pattern:'DELETE'}))
      ],async values=>{await rpc('data:clear',{confirm:values.confirm});toast('Local MeshJob data cleared.');},'Permanently delete'),'danger'))
  ];
}
const RELEASES_URL='https://github.com/htang7415/MeshJob/releases';
const LATEST_RELEASE_API='https://api.github.com/repos/htang7415/MeshJob/releases/latest';
let aboutContent;
export function about() {
  const {version,update_url}=chrome.runtime.getManifest();
  if(update_url) return el('div',{class:'stack'},el('ul',{class:'settings-list'},
    row('Current version',version),row('Updates','Chrome Web Store updates MeshJob automatically.')));
  const status=el('p',{class:'meta',role:'status'});
  const checkUpdates=button('Check for updates',async()=>{
    if(checkUpdates.disabled) return;
    checkUpdates.disabled=true;
    status.textContent='Checking for updates…';
    try {
      const response=await fetch(LATEST_RELEASE_API,{
        method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10_000)
      });
      if(!response.ok) throw new Error('Release request failed');
      const {tag_name:tag}=await response.json();
      if(compareReleaseVersion(tag,version)>0) {
        status.textContent='Version '+tag.replace(/^v/,'')+' is available. ';
        status.append(link('View release',RELEASES_URL+'/tag/'+encodeURIComponent(tag)));
      } else status.textContent='MeshJob is up to date';
    } catch {
      status.textContent='Could not check for updates.';
    } finally {
      checkUpdates.disabled=false;
    }
  },'small');
  return el('div',{class:'stack'},el('ul',{class:'settings-list'},
    row('Current version',version),row('Updates',[link('GitHub Releases',RELEASES_URL),checkUpdates])),status,
    paragraph('The MeshJob folder holds only program files. Your data is stored in Chrome’s own storage for MeshJob, so replacing the files keeps it.','meta'),
    el('ol',{class:'steps'},
      el('li',{},'In Settings → Data, choose ',el('strong',{},'Download backup ZIP'),'.'),
      el('li',{},'Download and extract the MeshJob release ZIP from GitHub Releases.'),
      el('li',{},'In ',el('code',{},'chrome://extensions'),', open MeshJob ',el('strong',{},'Details'),' and note the ',el('strong',{},'Loaded from'),' folder.'),
      el('li',{},'Delete everything inside that folder, then copy everything from the new release folder into it. Never click ',el('strong',{},'Remove'),': that deletes all MeshJob data.'),
      el('li',{},'Open ',el('code',{},'chrome://extensions'),' and click ',el('strong',{},'Reload'),' on the MeshJob card. Your data stays because the extension ID stays the same.')));
}
// Profile: who the user is, what they send, and how they answer.
export function profileView({config,materials,answers}) {
  return sectionedPage('Profile','profile',[
    ['About you',[factsForm(config),profileHistory(config.profile,'education'),profileHistory(config.profile,'experience'),skillsForm(config.profile)]],
    ['Documents',documentsView(config,materials)],
    ['Answers',answersView(answers,config.profile)]
  ]);
}
// Settings: how MeshJob searches, what it connects to, and the local data.
export function settingsView({config,health,usage},controls) {
  return sectionedPage('Settings','settings',[
    ['Job search',jobSearch(config,controls)],
    ['Claude',claude(config,usage)],
    ['Email',email(config,health)],
    ['Registration',registrationEmail(config)],
    ['Data',localData(controls)],
    // Keep the update check and its result across automatic Dashboard redraws.
    ['About',aboutContent??=about()]
  ]);
}
// A page of sections with a contents list beside them; "#profile/documents" opens a section.
const slug=label=>label.toLowerCase().replace(/\s+/g,'-');
export const sectionId=(page,section)=>page+'-'+section;
function sectionedPage(title,page,parts) {
  const id=label=>sectionId(page,slug(label));
  const jump=label=>event=>{
    event.preventDefault();pinnedSection=id(label);markSection();
    document.getElementById(id(label))?.scrollIntoView({behavior:'smooth',block:'start'});
  };
  requestAnimationFrame(markSection);
  return el('div',{class:'stack large'},el('header',{class:'page-head'},el('h1',{},title)),
    el('div',{class:'settings-layout'},
      el('nav',{class:'settings-nav','aria-label':title+' sections'},parts.map(([label])=>el('a',{href:'#'+page+'/'+slug(label),'data-target':id(label),onclick:jump(label)},label))),
      el('div',{class:'stack large'},parts.map(([label,content])=>el('section',{class:'section settings-section',id:id(label)},el('h2',{},label),el('div',{class:'stack'},content))))));
}
// Highlights the section at the top of the window, the last one at the page end, or the one just clicked
// until the user scrolls by hand (short sections near the end cannot reach the top).
let pinnedSection='';
function markSection() {
  const nav=document.querySelector('.settings-nav');
  if(!nav) return;
  const sections=[...document.querySelectorAll('.settings-section')];
  const end=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-4;
  const current=pinnedSection?document.getElementById(pinnedSection):end?sections.at(-1):sections.filter(node=>node.getBoundingClientRect().top<=120).at(-1)??sections[0];
  for(const link of nav.querySelectorAll('a')) {
    if(link.dataset.target===current?.id) link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');
  }
}
window.addEventListener('scroll',markSection,{passive:true});
for(const type of ['wheel','touchstart','keydown','hashchange']) window.addEventListener(type,()=>{if(pinnedSection){pinnedSection='';markSection();}},{passive:true});
