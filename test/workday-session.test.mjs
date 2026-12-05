import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import { DomUtils,parseDocument } from 'htmlparser2';
import { blockWorkdayRequest,guardWorkdayForm,isWorkdayApplication,workdayBodyHint,workdayNavigation } from '../scripts/live-autofill-policy.mjs';
import { assertFixtureContact,expectedRow,reportFields,seed } from '../scripts/autofill-harness.mjs';
import { normalized,workdayPageCompany } from '../src/domain.js';
import * as formRules from '../src/form-rules.js';
import { agreeOption,applicationAttestation,cleanLabel,consentField,createFillPlan,fieldQuestion,learnedAnswerTarget,pickAttestationOption,pickBinaryOption,pickOption,pickPhoneCountry,pickRaceOption,pickVeteranOption,pickWorkdayDegree,pickWorkdaySkill,pickWorkdayStudy,radioOptionLabel,sameWorkdaySkill,workdayPhoneParts,workdaySchoolField,workdaySchoolQueries,workdaySkillQueries,workdaySourceOptions } from '../src/form-rules.js';
import { clientRead,fakeAnswers,fakeProfile,fakeResume,groupedWorkdaySources,signedInWorkdayInformation,workdayMatcherCases } from './fixtures/ats-autofill.mjs';
import { applicationDestination,blockFlowRequest,flowGuard,flowPage,flowProvider,flowScheduler,runFlowTabs,workdayFlowBudget,workdayFlowInterceptor,workdayRunExhausted } from '../scripts/session-flow.mjs';
import { fillOwnership,refreshOwnedFill } from '../src/fill-ownership.js';
import { contact,rejectedDraft } from './fixtures/workday-fourth-flow.mjs';
import { workdayExperience,optionalWorkdayExperience,experienceDraftRequests,roundFiveExperience } from './fixtures/workday-experience.mjs';
import { applicantTermsLabel,arbitrationAgree,arbitrationQuestion,employerSupportField,questionnaires,standardApplicationQuestions,unrelatedConsentLabels } from './fixtures/workday-application-questions.mjs';
import { roundTen } from './fixtures/workday-round-ten.mjs';

const posting='https://intel.wd1.myworkdayjobs.com/en-US/External/job/Chicago/Engineer_R123';
const content=readFileSync(new URL('../src/content.js',import.meta.url),'utf8');
const contentFunction=(signature,nextComment,bindings)=>runInNewContext(
  '('+content.slice(content.indexOf(signature),content.indexOf(nextComment,content.indexOf(signature)))+')',bindings);

test('Workday adds and assigns every entry in empty optional history sections',async()=>{
  const sections=DomUtils.findAll(node=>node.attribs.role==='group',parseDocument(optionalWorkdayExperience).children);
  const fields=new Map(), rows=[];
  const history={experience:fakeProfile.experience,education:[...fakeProfile.education,{school:'Example University'}]};
  const profile={...fakeProfile,...history};
  const groupOf=contentFunction('function groupOf(', 'function linkSectionKind(',{
    providerOf:()=> 'workday',WORKDAY_ROWS:'[role="group"]'
  });
  const groups=sections.map(section=>{
    const heading=section.attribs['aria-labelledby'];
    const add=DomUtils.findOne(node=>node.attribs['data-automation-id']==='add-button',section.children);
    const button=add&&{textContent:DomUtils.textContent(add),getAttribute:()=>null};
    const group={dataset:{},getAttribute:name=>section.attribs[name],querySelectorAll:()=>button?[button]:[],
      contains:node=>node.section===group};
    if(button) {
      let count=0;
      button.click=()=>{
        const index=++count, panel=heading.replace(/-section$/, `-${index}-panel`);
        const wrapper={dataset:{},getAttribute:()=>panel};
        const node={section:group,closest:()=>wrapper};
        const row={id:panel,label:heading.startsWith('Education')?'School or University':'Company',type:'text',workday:true,group:groupOf(node,true)};
        rows.push(row);
        fields.set(row.id,{node});
        button.textContent='Add Another';
      };
    }
    return group;
  });
  const root={querySelectorAll:()=>groups};
  const bindings={busy:false,cancelled:false,currentForm:()=>true,providerOf:()=> 'workday',normalized,
    getStep:()=> 'My Experience',blockers:()=>({}),hasChallenge:()=>false,first:()=>root,WORKDAY_EXPERIENCE:'',visible:Boolean,
    trim:value=>value.trim(),scan:()=>rows,fields,safeClick:button=>{button.click();return true;},waitingFor:async read=>read()};
  const definitions=content.slice(content.indexOf('const WORKDAY_SECTIONS'),content.indexOf('const WORKDAY_SECTION_TITLE'));
  const sectionFinder=content.slice(content.indexOf('function workdayHistorySection'),content.indexOf('const linkSections'));
  const prepareRows=contentFunction('async function prepareRows(', 'function fillRegistration(',{
    ...bindings,WORKDAY_SECTIONS:runInNewContext(definitions+'WORKDAY_SECTIONS'),
    workdayHistorySection:runInNewContext('('+sectionFinder+')',bindings)
  });
  for(let pass=0;pass<2;pass++) {
    const result=await prepareRows({history});
    assert.equal(result.issues.length,0);
    assert.equal(rows.length,4);
    const assigned=result.fields.map(row=>({...row,group:{...row.group,index:result.assignments[row.group.kind][row.group.index]}}));
    assert.deepEqual(createFillPlan(assigned,{profile}).map(row=>row.value),[
      ...history.experience.map(row=>row.employer),...history.education.map(row=>row.school)
    ]);
  }
});

test('Workday plans the LinkedIn URL from the captured standalone text field',()=>{
  const nodes=parseDocument(optionalWorkdayExperience).children;
  const input=DomUtils.findOne(node=>node.attribs.name==='linkedInAccount',nodes);
  const label=DomUtils.findOne(node=>node.attribs.for===input.attribs.id,nodes);
  const field={id:input.attribs.id,name:input.attribs.name,type:input.attribs.type,label:DomUtils.textContent(label),workday:true};
  assert.equal(createFillPlan([field],{profile:fakeProfile})[0]?.value,fakeProfile.linkedin);
});

test('Workday employer support uses the saved sponsorship answer',()=>{
  const job={provider:'workday',countries:['United States']};
  const sponsor=fakeAnswers.find(answer=>answer.question.startsWith('Will you now or in the future require employer sponsorship'));
  for(const value of ['Yes','No']) {
    const plan=createFillPlan([employerSupportField],{job,answers:[{...sponsor,value}]});
    assert.equal(plan[0]?.value,value);
  }
  assert.deepEqual(createFillPlan([employerSupportField],{job}),[]);
  assert.deepEqual(createFillPlan([employerSupportField],{job:{...job,countries:['Canada']},answers:[sponsor]}),[]);
});

test('Workday dispatches a single focusout when native blur is silent or emits one',()=>{
  class FocusEvent extends Event {}
  for(const nativeFocusout of [false,true]) {
    const node=new EventTarget(), doc={activeElement:node}, events=[];
    const blur=()=>node.dispatchEvent(new FocusEvent('blur',{composed:true}));
    const focusout=()=>node.dispatchEvent(new FocusEvent('focusout',{bubbles:true,composed:true}));
    node.blur=()=>{
      events.push('native blur called');
      doc.activeElement=null;
      if(nativeFocusout) {blur();focusout();}
    };
    node.addEventListener('change',()=>events.push('change'));
    node.addEventListener('blur',()=>events.push('blur'));
    node.addEventListener('focusout',event=>{
      assert.equal(event.bubbles,true);
      assert.equal(event.composed,true);
      events.push('focusout');
    });
    const commit=contentFunction('function commitWorkdayInput(', 'function typeWorkdayInput(',{doc,Event,FocusEvent});
    commit(node);
    assert.deepEqual(events,['change','native blur called','blur','focusout']);
  }
});

test('Workday round 10 snapshots match verified answers to the captured controls',()=>{
  const expected=[
    ['Not declared','Asian (Not Hispanic or Latino) (United States of America)','Yes'],
    ['Decline','Asian (United States of America)','Yes'],
    ['Email only'],['No'],['Yes']
  ];
  for(const [index,{company,fields}] of roundTen.entries()) {
    const job={company,provider:'workday'};
    const rows=fields.map(({html,type,options},id)=>{
      const label=DomUtils.textContent(parseDocument(html.replace(/<br>|<\/p>/g,' $&'))).replace(/\s*\*$/,'').replace(/\s+/g,' ').trim();
      return {id,label,type,options,workday:true,consent:consentField(label)};
    });
    const plan=(row,answers=fakeAnswers,employer=job)=>createFillPlan([row],{job:employer,profile:fakeProfile,answers})[0];
    for(const row of rows) {
      const entry=plan(row), options=row.options??[];
      const pick=entry?.race?pickRaceOption:entry?.binary?pickBinaryOption:pickOption;
      const chosen=entry&&options.length?
        options[entry.exact?options.indexOf(entry.value):pick(options,entry.value)]:entry?.value;
      assert.equal(chosen??null,expected[index][row.id],row.label);
      assert.equal(plan(row,[]),undefined,row.label);
    }
    if(company==='Adobe'||company==='Intel') {
      const gender=rows[0],race=rows[1];
      assert.equal(plan(gender,fakeAnswers.map(answer=>answer.question==='What is your gender?'?{...answer,value:'Non-binary'}:answer)),undefined);
      assert.equal(pickRaceOption(race.options,'Middle Eastern or North African'),race.options.findIndex(option=>/^White\b/.test(option)));
      const raceDecline=pickRaceOption(race.options,'I do not wish to answer');
      assert.match(race.options[raceDecline],/^Declined? to State /);
    }
    if(company==='Adobe'||company==='CrowdStrike') {
      const row=rows.at(-1);
      assert.equal(plan(row,fakeAnswers,{...job,company:'Unrelated employer'}),undefined);
      assert.equal(plan(row,fakeAnswers.map(answer=>({...answer,scope:'global'}))),undefined);
      if(company==='CrowdStrike') {
        assert.equal(plan({...row,type:'checkbox'})?.value,'Yes');
        assert.equal(plan({...row,label:row.label.split(' I understand that using unauthorized')[0]}),undefined);
      }
    }
    if(company.startsWith('Rockwell')) {
      const legacy=fakeAnswers.map(answer=>answer.value==='Email only'?{...answer,value:'Email'}:answer);
      assert.equal(plan(rows[0],legacy)?.value,'Email only');
    }
    if(company==='Workday') {
      const row=rows[0];
      const saved=fakeAnswers.map(answer=>({...answer,questionKey:fieldQuestion(answer.question)}));
      assert.equal(plan({...row,label:row.label.replace('’',"'")},saved)?.value,'No');
      assert.equal(plan({...row,label:row.label.replace(/, or \(ii\).+/, '?')}),undefined);
    }
  }
  for(const wording of ['Decline','Prefer not to say','I do not wish to answer','Not specified']) {
    assert.equal(pickOption(['Female',wording],'Prefer not to answer'),1);
    assert.equal(pickOption(['Female',wording],'Non-binary'),-1);
    assert.equal(pickRaceOption(['White',wording+' (United States of America)'],'Asian'),-1);
  }
});

test('Workday round 12 fills only scoped consent answers and matches the regional race option',()=>{
  const workdayLabel=questionnaires.find(({company})=>company==='Workday').fields[10][0];
  const consents=[['Workday',workdayLabel,'combobox'],
    ['Intel','Yes, I have read and consent to the terms and conditions','checkbox'],
    ['Rockwell Automation (USA)','I agree to the Terms and Agreement exercises as use of its Career Site.','checkbox']];
  for(const [company,label,type] of consents) {
    const row={id:'consent',label,type,workday:true,consent:true};
    const job={company,provider:'workday'};
    const plan=(field=row,answers=fakeAnswers,employer=job)=>createFillPlan([field],{job:employer,answers})[0];
    assert.equal(plan()?.value,'Yes',company);
    assert.equal(plan()?.authority,'verified');
    assert.equal(plan(row,[]),undefined);
    assert.equal(plan(row,fakeAnswers,{...job,company:'Another employer'}),undefined);
    assert.equal(plan({...row,label:label+' Additional consent applies.'}),undefined);
    if(type==='checkbox') {
      assert.equal(plan(row,fakeAnswers.map(answer=>({...answer,value:'No'}))),undefined);
      assert.equal(plan({...row,type:'checkboxes'}),undefined);
    }
  }
  const row={id:'race',label:'Please select the corresponding race/ethnicity with which you identify (Select one):',
    type:'combobox',workday:true,options:[]};
  const job={company:'CrowdStrike',provider:'workday'};
  const [entry]=createFillPlan([row],{job,profile:fakeProfile,answers:fakeAnswers});
  const options=['Select One','Asian (Not Hispanic) Region specific: (United States of America)',
    'Hispanic or Latine (United States of America)','White (Not Hispanic) Region specific: (United States of America)'];
  assert.equal(entry.race,true);
  assert.equal(pickRaceOption(options,entry.value),1);
  assert.equal(pickRaceOption(options.slice(2),'Asian'),-1);
  assert.equal(reportFields([expectedRow(row,job,false)],[options[1]])[0].state,'filled');
});

test('answers-only seeding refreshes stale fixture rows and keeps edited rows',async()=>{
  const indexedDB=new IDBFactory();
  const workday=fakeAnswers.findIndex(answer=>answer.question.startsWith('I acknowledge that I have read'));
  const intel=fakeAnswers.findIndex(answer=>answer.question==='Yes, I have read and consent to the terms and conditions');
  const rockwell=fakeAnswers.findIndex(answer=>answer.question==='I agree to the Terms and Agreement exercises as use of its Career Site.');
  const nda=fakeAnswers.findIndex(answer=>answer.question.includes('Have you read and agree to the Non Disclosure Agreement?'));
  const crowdstrike=fakeAnswers.findIndex(answer=>answer.question==='Yes, I understand and acknowledge the terms and conditions.');
  const record=(index,overrides={})=>({...fakeAnswers[index],id:'fixture-answer-'+index,...overrides});
  const edited=record(intel,{value:'No',revision:1});
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('meshjob');
    open.onupgradeneeded=()=>{
      const store=open.result.createObjectStore('answers',{keyPath:'id'});
      store.put(record(workday,{value:null}));
      store.put(record(rockwell,{context:'Rockwell'}));
      store.put(edited);
    };
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try {
    await seed({evaluate:(fn,args)=>runInNewContext('('+fn+')(args)',{indexedDB,args})},{answersOnly:true});
    const rows=await new Promise((resolve,reject)=>{
      const request=db.transaction('answers').objectStore('answers').getAll();
      request.onsuccess=()=>resolve(new Map(request.result.map(row=>[row.id,row])));
      request.onerror=()=>reject(request.error);
    });
    assert.equal(rows.size,fakeAnswers.length);
    for(const index of [workday,rockwell,nda,crowdstrike]) assert.deepEqual(rows.get(record(index).id),record(index));
    assert.deepEqual(rows.get(edited.id),edited);
  } finally {
    db.close();
  }
});

test('Rockwell round 11 plans veteran status and records the selected gender decline option',()=>{
  // Labels and button text from the snapshot. Gender options from the round 11 prompt trace.
  const snapshot=parseDocument(`
    <label for="personalInfoUS--veteranStatus"><span>Please confirm your veteran status:<abbr aria-hidden="true">*</abbr></span></label>
    <button aria-haspopup="listbox" id="personalInfoUS--veteranStatus">Select One</button>
    <label for="personalInfoUS--gender"><span>Please select your gender:<abbr aria-hidden="true">*</abbr></span></label>
    <button aria-haspopup="listbox" id="personalInfoUS--gender">Choose not to disclose</button>
  `).children;
  const rows=DomUtils.findAll(node=>node.name==='label',snapshot).map(node=>({
    id:node.attribs.for,domId:node.attribs.for,label:cleanLabel(DomUtils.textContent(node)),
    type:'combobox',required:true,workday:true,options:[]
  }));
  const job={company:'Rockwell Automation (USA)',provider:'workday'};
  const [veteran,gender]=createFillPlan(rows,{job,profile:fakeProfile,answers:fakeAnswers});
  const veteranOptions=['I am not a veteran','I am not a protected veteran',"I don't wish to answer"];
  assert.equal(veteran.value,'No');
  assert.equal(pickVeteranOption(veteranOptions,veteran.veteran),0);
  assert.equal(pickVeteranOption(veteranOptions.slice(1),veteran.veteran),0);
  assert.equal(pickVeteranOption(veteranOptions.slice(2),veteran.veteran),-1);
  const answers=fakeAnswers.map(answer=>answer.question==='Are you a veteran?'?{...answer,value:'Prefer not to answer'}:answer);
  const [decline]=createFillPlan(rows,{job,profile:fakeProfile,answers});
  assert.equal(pickVeteranOption(veteranOptions,decline.veteran),2);

  const genderOptions=['Select One','Choose not to disclose','Female','Male'];
  assert.equal(genderOptions[pickOption(genderOptions,gender.value)],'Choose not to disclose');
  assert.equal(pickOption(genderOptions,'I do not wish to self-identify'),1);
  assert.equal(pickOption(genderOptions,'Non-binary'),-1);
  const buttons=rows.map(({id})=>{
    const node=DomUtils.getElementById(id,snapshot);
    return {id,tagName:'BUTTON',textContent:DomUtils.textContent(node),matches:()=>true,closest:()=>null,
      getAttribute:name=>node.attribs[name]??null};
  });
  const document={getElementById:id=>buttons.find(button=>button.id===id),querySelectorAll:()=>buttons};
  const values=runInNewContext('('+clientRead+')({rows,workday:true})',{rows,document});
  assert.deepEqual([...values],['','Choose not to disclose']);
  assert.equal(reportFields(rows.map(row=>expectedRow(row,job,false)),values)[1].state,'filled');
});

test('Workday round 9 questionnaire labels fill from the fake profile and saved answers',()=>{
  for(const {company,location,title,requisition,fields} of questionnaires) {
    const job={company,location,title,requisition,provider:'workday',countries:['United States']};
    const rows=fields.map(([label,,type='combobox',options=[]],id)=>({id,label,type,options,workday:true,required:type!=='textarea',consent:consentField(label)}));
    const plan=(overrides={})=>new Map(createFillPlan(rows,{job,profile:fakeProfile,answers:fakeAnswers,...overrides})
      .map(({id,value})=>[id,value]));
    const values=plan(), withoutAnswers=plan({answers:[]});
    for(const [id,[label,expected]] of fields.entries()) {
      assert.equal(values.get(id)??null,expected,company+' '+label);
      if(expected===null) assert.equal(withoutAnswers.get(id),undefined,label);
    }
    if(company==='Intel') {
      assert.equal(plan({profile:{experience:[{employer:'Ernst & Young LLP'}]}}).get(1),'Yes');
      assert.equal(plan({profile:{}}).get(1),undefined);
      assert.equal(withoutAnswers.get(8),undefined,'Export control requires explicit evidence');
    }
    if(company==='Adobe') {
      const onlyAgeAndAuthorization=fakeAnswers.filter(answer=>/^Are you (?:at least 18|legally authorized)/.test(answer.question));
      const limited=plan({answers:onlyAgeAndAuthorization});
      assert.equal(limited.get(0),undefined,'Age and legal working age are separate saved answers');
      assert.equal(plan({profile:{experience:[{employer:'Adobe Inc.'}]}}).get(1),undefined,'History does not specify the capacity');
      assert.equal(limited.get(3),undefined,'Work authorization does not establish possession of documents');
    }
    if(company==='Workday') {
      const onlySponsorship=fakeAnswers.filter(answer=>answer.question.startsWith('Will you now or in the future require employer sponsorship'));
      assert.equal(plan({answers:onlySponsorship}).get(4),undefined,'Immigration filing includes more than sponsorship');
    }
    if(requisition) {
      assert.equal(withoutAnswers.get(4),undefined,'Qualifications require an answer specific to the role');
      assert.equal(plan({job:{...job,requisition:'different'}}).get(4),undefined);
    }
  }
});

const chooseQuestionOption=contentFunction('function choose(', 'const phoneFlag=',{
  agreeOption,consentField,normalized,pickAttestationOption,pickBinaryOption,pickOption,radioOptionLabel,trim:value=>value.trim()
});
const applicationQuestionJob={provider:'workday',company:'Salesforce'};

for(const [id,label,options,expected] of standardApplicationQuestions) {
  test('Workday Application Questions fills '+id+' after opening its dropdown',()=>{
    const row={id,label,type:'combobox',workday:true,critical:id==='i9',options:[]};
    const empty=createFillPlan([row],{job:applicationQuestionJob,profile:fakeProfile});
    if(expected===null) assert.deepEqual(empty,[]);
    const answers=expected===null?[{questionKey:fieldQuestion(label),value:'Yes',verified:true,type:'any',scope:'global'}]:[];
    const [entry]=answers.length?createFillPlan([row],{job:applicationQuestionJob,profile:fakeProfile,answers}):empty;
    const opened=['Select One',...options.map(option=>label.toLowerCase()+' — '+option)];
    assert.equal(chooseQuestionOption(opened,entry.value,value=>value,entry,label),opened[(expected??0)+1]);
  });
}

test('Workday compares saved consent answers to the wording of the available option',()=>{
  const cases=[
    [standardApplicationQuestions.find(([id])=>id==='acknowledgement')[1],'YES','Yes, I acknowledge.'],
    [standardApplicationQuestions.find(([id])=>id==='restrictions')[1],'I Agree','Agree!'],
    [arbitrationQuestion,arbitrationAgree,arbitrationAgree.toUpperCase()+'!']
  ];
  for(const [label,value,option] of cases) {
    const row={id:'saved',label,type:'combobox',workday:true};
    const answer={question:label,questionKey:fieldQuestion(label),value,verified:true,type:'any',scope:'company',context:applicationQuestionJob.company};
    const [entry]=createFillPlan([row],{job:applicationQuestionJob,answers:[answer],profile:fakeProfile});
    assert.equal(entry.authority,'verified');
    const repeated=label+' – '+option;
    assert.equal(chooseQuestionOption(['No',repeated],entry.value,text=>text,entry,label),repeated);
  }
});

test('Workday checks only applicant terms and honors the profile switch',async()=>{
  const row={id:'terms',label:applicantTermsLabel,type:'checkbox',workday:true,consent:true};
  const unrelated=unrelatedConsentLabels.map((label,id)=>({...row,id,label,type:id===2?'text':'checkbox'}));
  const questions=standardApplicationQuestions.map(([id,label,options])=>({...row,id,label,options,type:'combobox'}));
  const plan=profile=>createFillPlan([row,...unrelated,...questions],{job:applicationQuestionJob,profile});
  assert.deepEqual(plan({autoConfirmAttestations:false}).map(entry=>entry.id),[]);
  const [entry]=plan(fakeProfile);
  assert.equal(entry.id,'terms');
  assert.equal(applicationAttestation(row),'terms');
  const box={checked:false,matches:()=>true,click(){this.checked=true;}};
  const setField=contentFunction('async function setField(', 'function getStep(',{
    HTMLInputElement:class {},workdayDegreeField:()=>false,educationField:()=>null,
    inputFormat:(_node,_row,value)=>value,check:contentFunction('function check(', 'function choose(',{}),
    valueExists:node=>node.checked
  });
  const verify=await setField(box,row,entry,()=>true);
  assert.equal(verify(),true);
});

test('Rockwell retries a focused Workday dropdown when clicking does not open its menu',async()=>{
  let popup=null;
  const steps=[], doc={activeElement:null};
  const button={
    focus:()=>{doc.activeElement=button;},
    getAttribute:()=>null,
    dispatchEvent:event=>{if(event.type==='keydown'&&event.key==='ArrowDown') popup={};}
  };
  const open=contentFunction('async function openWorkdayButton(', 'function comboValue(',{
    doc,visible:Boolean,liveControl:node=>node,waitingFor:async read=>read(),
    safeClick:(node,pointer)=>node===doc.activeElement&&pointer,
    KeyboardEvent:class { constructor(type,options) { Object.assign(this,{type},options); } }
  });
  assert.equal(await open(button,()=>popup,()=>true,steps),true);
  assert.equal(steps[0].key,'ArrowDown');
});

test('Round 13 disclosure controls use the saved answers and recognize Workday’s date display',async()=>{
  const gender={id:'gender',type:'combobox',workday:true,
    label:"Please select the corresponding sex with which you identify: (Government reporting uses terminology that references sex, however what we're capturing relates to gender):",
    options:['Male','Female','I do not wish to answer (United States of America)']};
  const crowdstrike={company:'CrowdStrike',provider:'workday'};
  const [decline]=createFillPlan([gender],{answers:fakeAnswers,job:crowdstrike});
  assert.equal(pickOption(gender.options,decline.value),2);
  const otherGender=fakeAnswers.map(answer=>answer.question==='What is your gender?'?{...answer,value:'Non-binary'}:answer);
  assert.deepEqual(createFillPlan([gender],{answers:otherGender,job:crowdstrike}),[]);
  assert.deepEqual(createFillPlan([gender],{job:crowdstrike}),[]);

  const options=['Yes, I have a disability, or have had one in the past',
    'No, I do not have a disability and have not had one in the past','I do not want to answer'];
  const row={id:'disability',type:'checkboxes',workday:true,label:'Please check one of the boxes below:',options};
  for(const [index,value] of ['Yes','No','Prefer not to answer'].entries()) {
    const answers=fakeAnswers.map(answer=>answer.question==='Do you have a disability?'?{...answer,value}:answer);
    const [entry]=createFillPlan([row],{answers});
    assert.equal(pickOption(options,entry.value),index);
  }
  const [entry]=createFillPlan([row],{answers:fakeAnswers});
  const makeBox=text=>{
    const label={text};
    return {text,labels:[label],checked:false,closest:()=>({}),getAttribute:()=>label.committed?'true':'false'};
  };
  let boxes=options.map(makeBox);
  const setField=contentFunction('async function setField(', 'function getStep(',{
    HTMLInputElement:class {},workdayDegreeField:()=>false,educationField:()=>null,existingCombobox:()=>false,
    inputFormat:(_node,_row,value)=>value,liveControl:()=>boxes[0],checkboxNodes:()=>boxes,trim:value=>value.trim(),
    choose:(boxes,value,label)=>boxes[pickOption(boxes.map(label),value)],optionLabel:box=>box.text,visible:Boolean,
    safeClick:target=>{
      assert.equal(target,boxes[2].labels[0]);
      boxes=options.map(makeBox);
      boxes[2].checked=boxes[2].labels[0].committed=true;
      return true;
    },
    waitingFor:async read=>read()
  });
  const verify=await setField(boxes[0],row,entry,()=>true);
  assert.equal(verify(),true);
  assert.deepEqual(boxes.map(box=>box.checked),[false,false,true]);

  const name={id:'name',label:'Name',type:'text',workday:true};
  const segments=[['Month','12'],['Day','03'],['Year','2026']].map(([part,expected])=>
    ({id:part,label:'Date '+part,name:'dateSection'+part+'-input',type:'text',workday:true,expected}));
  assert.deepEqual(reportFields(segments,['12','3','2026']).map(field=>field.state),['filled','filled','filled']);
  assert.equal(reportFields([segments[1]],['4'])[0].state,'wrong');
  const now=new Date();
  assert.deepEqual(createFillPlan([name,...segments],{profile:fakeProfile}).map(entry=>entry.value),[
    fakeProfile.fullName,String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0'),String(now.getFullYear())
  ]);
});

test('Workday round 14 snapshot controls use exact, scoped agreement answers',async()=>{
  const ndaHtml=`<legend><div data-automation-id="richText">
    <h2><b>Click on the link below to review the Non Disclosure Agreement.</b><br><br><a><b>Workday Non Disclosure Agreement</b></a></h2>
    <p></p><p><b>Have you read and agree to the Non Disclosure Agreement?<br><br>(NOTE: Workday will not consider any applications with "DO NOT agree" selected.)<abbr title="required">*</abbr></b></p>
  </div></legend>`;
  const termsHtml='<label for="termsAndConditions--acceptTermsAndAgreements"><span>Yes, I understand and acknowledge the terms and conditions.<abbr aria-hidden="true">*</abbr></span></label>';
  const choose=contentFunction('function choose(', 'const phoneFlag=',{trim:value=>value.trim()});
  for(const [company,html,type,value] of [
    ['Workday',ndaHtml,'combobox','I have read and agree to the Non Disclosure Agreement'],['CrowdStrike',termsHtml,'checkbox','Yes']
  ]) {
    const label=cleanLabel(DomUtils.textContent(parseDocument(html.replace(/<[^>]+>/g,' $&'))));
    const row={id:'agreement',label,type,workday:true,required:true,consent:consentField(label),options:[]};
    const job={company,provider:'workday'};
    const plan=(field=row,answers=fakeAnswers,employer=job)=>createFillPlan([field],{answers,job:employer})[0];
    const entry=plan();
    assert.equal(entry?.value,value);
    assert.equal(entry.authority,'verified');
    assert.equal(plan(row,[]),undefined);
    assert.equal(plan(row,fakeAnswers.map(answer=>({...answer,scope:'global'}))),undefined);
    assert.equal(plan(row,fakeAnswers,{...job,company:'Another employer'}),undefined);
    if(type==='combobox') {
      assert.equal(entry.exact,true);
      assert.equal(choose(['Select One','I have read and agree to the Non Disclosure Agreement','I have read and DO NOT agree to the Non Disclosure Agreement'],entry.value,label=>label,entry),'I have read and agree to the Non Disclosure Agreement');
      assert.equal(choose(['DO NOT agree'],entry.value,label=>label,entry),null);
    } else {
      const box={checked:false,matches:selector=>selector==='input[type=checkbox]',click(){this.checked=!this.checked;}};
      const setField=contentFunction('async function setField(', 'function getStep(',{
        HTMLInputElement:class {},workdayDegreeField:()=>false,educationField:()=>null,
        inputFormat:(_node,_row,value)=>value,check:contentFunction('function check(', 'function choose(',{}),
        valueExists:node=>node.checked
      });
      const verify=await setField(box,row,entry,()=>true);
      assert.equal(box.checked,true);
      assert.equal(verify(),true);
    }
  }
});

test('Workday round 16 arbitration and date use the saved choice and the local calendar date',()=>{
  const job={company:'Workday',provider:'workday'};
  const row={id:'arbitration',label:arbitrationQuestion,type:'combobox',workday:true,required:true,options:[]};
  const saved=fakeAnswers.find(answer=>answer.question===row.label);
  const plan=(answers,field=row)=>createFillPlan([field],{job,answers,profile:fakeProfile,drafts:[{id:row.id,answer:'Yes'}]});
  assert.deepEqual(plan([]),[]);
  assert.deepEqual(plan([{...saved,verified:false}]),[]);
  assert.deepEqual(plan([saved],{...row,label:row.label+' Additional terms apply.'}),[]);
  const [entry]=plan([saved]);
  assert.deepEqual(entry,{id:row.id,value:arbitrationAgree,authority:'verified',exact:true});
  const choose=contentFunction('function choose(', 'const phoneFlag=',{trim:value=>value.trim()});
  assert.equal(choose(['Select One',arbitrationAgree],entry.value,label=>label,entry),arbitrationAgree);
  assert.equal(choose(['Yes','I do not agree'],entry.value,label=>label,entry),null);
  assert.deepEqual(learnedAnswerTarget({...row,question:row.label},job,[]),
    {question:row.label,scope:'company',context:'Workday'});
  // A plain privacy-notice acknowledgement is still checked; binding agreements need the saved answer.
  assert.deepEqual(plan([],{...row,label:'Applicant Privacy Policy',type:'checkbox',agreement:true}),[{id:row.id,value:'true',authority:'agreement'}]);

  const today="Please enter today's date:";
  const segments=['Month','Day','Year'].map(part=>({id:part,label:today+' '+part,name:'dateSection'+part+'-input',type:'text',workday:true}));
  const date={id:'date',label:'Signature Date',type:'date',consent:true};
  const now=new Date(), pad=value=>String(value).padStart(2,'0');
  const parts=[pad(now.getMonth()+1),pad(now.getDate()),String(now.getFullYear())];
  assert.deepEqual(createFillPlan([...segments,date],{job}).map(entry=>entry.value),[...parts,[parts[2],parts[0],parts[1]].join('-')]);
  assert.deepEqual(createFillPlan([{id:'age',label:"As of today's date, are you 18 or older?",type:'text'}],{job}),[]);
});

test('Workday saves questionnaire choices for another application at the same employer',()=>{
  const first={id:'first',company:'Intel Corporation',url:posting};
  const target=learnedAnswerTarget({question:'1)* Are you subject to a conflict of interest with Intel Corporation?',type:'combobox'},first,[]);
  assert.equal(target?.scope,'company');
  const answer={...target,questionKey:fieldQuestion(target.question),type:'any',verified:true,value:'No'};
  const field={id:'choice',label:'7) * Are you subject to a conflict of interest with this company?',type:'radio',options:['Yes','No'],workday:true};
  const plan=company=>createFillPlan([field],{answers:[answer],job:{id:'second',company}});
  assert.equal(plan('Intel')[0]?.value,'No');
  assert.deepEqual(plan('Other employer'),[]);
});

test('Workday progress identifies each numbered questionnaire page',()=>{
  const marker={getClientRects:()=>[1]};
  const sandbox={flowGuard,document:{body:{innerText:''},querySelector:()=>null,querySelectorAll:selector=>
    selector.includes('progressBarActiveStep')?[marker]:[]},getComputedStyle:()=>({visibility:'visible'}),location:{href:posting}};
  const read=title=>{
    marker.innerText=title;
    return runInNewContext('('+flowPage+')({provider:"workday",...flowGuard})',sandbox);
  };
  for(const {progress} of questionnaires) {
    const first=read(progress);
    assert.equal(first.step,progress.replace(/^current step \d+ of \d+\s+/,''));
    if(!progress.endsWith('1 of 2')) continue;
    const second=read(progress.replace(/1 of 2$/,'2 of 2'));
    assert.equal(second.step,'Application Questions 2 of 2');
    assert.notEqual(second.stepKey,first.stepKey);
  }
});

test('Rockwell commits the search through the initial A–Z load and clicks the live match',async()=>{
  class Option {
    constructor(textContent) {this.textContent=textContent;}
    querySelector() {return {hidden:true};}
  }
  const options=labels=>labels.map(label=>new Option(label));
  let visibleOptions=[], selected=[];
  const widget={}, search={value:'',getAttribute:()=>null};
  const fillPrompt=contentFunction('async function fillPrompt(', '// JazzHR keeps its file box',{
    Element:Option,normalized,pickWorkdayStudy,WORKDAY_OPTION_LABEL:'[data-automation-id=promptOption]',
    workdayPrompt:()=>widget,workdaySchoolField:()=>false,workdayStudyField:()=>true,workdayDegreeField:()=>false,fieldKey:()=>null,
    workdayPromptTrace:()=>()=>{},promptSelected:()=>[],promptSelections:()=>selected,
    openWorkdaySearch:async()=>search,workdaySearchInput:()=>search,workdayPopup:()=>widget,
    workdayOptions:()=>visibleOptions,workdayOptionLabel:option=>option.textContent,
    searchWorkday:async(input,query,active,current,ready)=>{
      assert.equal(ready(input),null);
      visibleOptions=options(['Accounting','Actuarial Science']);
      assert.equal(ready(input),null,'The unfiltered list must not suppress the search');
      return true;
    },
    waitingFor:async(read,timeout)=>{
      if(timeout!==9000) return read();
      const labels=['Computer and Information Science','Computer Science'];
      visibleOptions=options(labels);
      const result=read();
      visibleOptions=options(labels);
      return result;
    },
    safeClick:option=>{
      if(option.hidden||!visibleOptions.includes(option)) return false;
      selected=[option.textContent];
      return true;
    },
    closeWorkdaySearch:()=>{}
  });
  const verify=await fillPrompt(search,{}, {value:'Computer Science'},()=>true);
  assert.equal(verify(),true);
  assert.deepEqual(selected,['Computer Science']);
});

test('Workday school prompts try at most three searches and require a unique match',async()=>{
  const {value,queries,match,ambiguous}=workdayMatcherCases.school;
  class Option {
    constructor(textContent) {this.textContent=textContent;}
    querySelector() {return null;}
  }
  // Captured Workday school results include punctuation variants of the same campus.
  const listed=['The University of Wisconsin - Madison','The University of Wisconsin Madison','The University of Wisconsin-Madison',
    'Univeristy of Wisconsin Madison','UNIVERISTY OF WISCONSIN – MADISON','University Of Wisconsin-Madison','University if Wisconsin - Madison',
    'University of Wisconsin - Madison','University of Wisconsin, Madison','UNIVERSITY OF MADISON-WISCONSIN','University of Wisconsin - Madison'];
  for(const [results,expected] of [
    [[[match]],match],[[[],[match]],match],[[[],[],[match]],match],[[[],[],ambiguous],null],
    [[listed],listed[5]],[[listed.slice(0,2)],listed[0]]
  ]) {
    const widget={}, search={value:''}, searched=[], selected=[];
    let options=[], cleaned;
    const fillPrompt=contentFunction('async function fillPrompt(', '// JazzHR keeps its file box',{
      ...formRules,Element:Option,normalized,WORKDAY_OPTION_LABEL:'',
      workdayPrompt:()=>widget,workdayStudyField:()=>false,workdayDegreeField:()=>false,fieldKey:()=>null,
      workdayPromptTrace:()=>()=>{},promptSelected:()=>[],promptSelections:()=>selected,
      openWorkdaySearch:async()=>search,workdaySearchInput:()=>search,workdayPopup:()=>widget,
      workdayOptions:()=>options,workdayOptionLabel:option=>option.textContent,
      searchWorkday:async(input,query)=>{
        options=results[searched.length].map(label=>new Option(label));
        searched.push(query);
        return true;
      },
      waitingFor:async read=>read(),safeClick:option=>{selected.push(option.textContent);return true;},
      closeWorkdaySearch:(input,widget,query)=>{cleaned=query;}
    });
    const fill=fillPrompt(search,{label:'School or University'},{value},()=>true);
    if(expected) {
      assert.equal((await fill)(),true);
      assert.deepEqual(selected,[expected]);
    } else {
      await assert.rejects(fill,/No option matches/);
      assert.deepEqual(selected,[]);
      assert.equal(cleaned,queries.at(-1));
    }
    assert.deepEqual(searched,queries.slice(0,results.length));
  }
});

test('Workday degree prompts abstain from a generic level until the option list is known complete',async()=>{
  for(const [size,value,expected] of [
    [null,'Master',null],['3','Master',null],['1','Master','MS'],[null,'Master of Science in Computer Science','MS']
  ]) {
    class Option {
      textContent='MS';
      querySelector() {return null;}
      getAttribute(name) {return name==='aria-setsize'?size:null;}
    }
    const input={value:''}, option=new Option(), selected=[];
    const popup={querySelectorAll:()=>[option]};
    const workdayOptions=()=>[option];
    const fillPrompt=contentFunction('async function fillPrompt(', '// JazzHR keeps its file box',{
      ...formRules,Element:Option,normalized,WORKDAY_OPTION_LABEL:'',
      workdayPrompt:()=>popup,workdaySchoolField:()=>false,workdayStudyField:()=>false,workdayDegreeField:()=>true,
      workdayPromptTrace:()=>()=>{},promptSelected:()=>[],promptSelections:()=>selected,
      openWorkdaySearch:async()=>input,workdaySearchInput:()=>input,workdayPopup:()=>popup,
      workdayOptions,workdayOptionLabel:item=>item.textContent,
      workdayDegreeListComplete:contentFunction('function workdayDegreeListComplete(', 'function workdaySearchInput(',{workdayOptions}),
      searchWorkday:async()=>true,waitingFor:async read=>read(),
      safeClick:item=>{selected.push(item.textContent);return true;},closeWorkdaySearch:()=>{}
    });
    const fill=fillPrompt(input,{}, {value},()=>true);
    if(expected) {
      assert.equal((await fill)(),true);
      assert.deepEqual(selected,[expected]);
    } else {
      await assert.rejects(fill,/No option matches/);
      assert.deepEqual(selected,[]);
    }
  }
});

test('Workday degree listboxes require a positive size before choosing a generic level',async()=>{
  for(const size of [null,'0','2','1']) {
    let popup={contains:()=>false};
    const button={tagName:'BUTTON',matches:()=>true,getAttribute:()=>null};
    const option={textContent:'MS',getAttribute:name=>name==='aria-setsize'?size:null,querySelector:()=>null};
    const workdayOptions=list=>list?[option]:[];
    const setField=contentFunction('async function setField(', 'function getStep(',{
      ...formRules,HTMLInputElement:class {},WORKDAY_LIST:'button',workdayLists:'[role="listbox"]',
      doc:{querySelectorAll:()=>[]},normalized,visible:Boolean,existingCombobox:()=>true,
      workdayDegreeField:()=>true,providerOf:()=> 'workday',reactSelectControl:()=>false,
      liveControl:node=>node,workdayButtonPopup:()=>popup,openWorkdayButton:async()=>true,
      workdayOptions,workdayOptionLabel:item=>item.textContent,WORKDAY_OPTION_LABEL:'',
      workdayDegreeListComplete:contentFunction('function workdayDegreeListComplete(', 'function workdaySearchInput(',{workdayOptions}),
      waitingFor:async read=>read(),
      safeClick:item=>{button.textContent=item.textContent;popup=null;return true;}
    });
    const fill=setField(button,{type:'combobox',workday:true},{value:'Master'},()=>true);
    if(size==='1') assert.equal((await fill)(),true);
    else await assert.rejects(fill,/No exact accessible option/);
  }
});

test('Workday skills search each distinct alias once and report unmatched skills once',async()=>{
  class Option {
    constructor(textContent) {this.textContent=textContent;}
    querySelectorAll() {return [];}
    querySelector() {return null;}
  }
  const widget={getAttribute:()=>null,textContent:''}, input={value:'',getAttribute:()=>null}, searched=[], selected=[];
  let available=[];
  const fillSkills=contentFunction('async function fillSkills(', 'function workdayPromptTrace(',{
    Element:Option,WORKDAY_OPTION_LABEL:'',sameWorkdaySkill,pickWorkdaySkill,workdaySkillQueries,performance,
    skillPicker:()=>widget,selectedSkills:()=>selected,workdayPromptTrace:()=>()=>{},workdayPopup:()=>widget,
    workdayOptions:()=>available,workdayOptionLabel:option=>option.textContent,
    openWorkdaySearch:async()=>input,workdaySearchInput:()=>input,closeWorkdaySearch:()=>{input.value='';},
    searchWorkday:async(input,query)=>{
      searched.push(query);
      input.value=query;
      available=[new Option(query==='LLM'?workdayMatcherCases.distinctSkills[0][1]:workdayMatcherCases.skills[1][1])];
      return true;
    },
    waitingFor:async read=>read(),visible:Boolean,picked:()=>false,safeClick:option=>{selected.push(option.textContent);return true;}
  });
  await assert.rejects(fillSkills(input,['LLM','Kubernetes'],()=>true),
    {message:'Selected 1 of 2 skills. No confirmed match: LLM.'});
  assert.deepEqual(searched,['LLM','Large Language Model','K8s']);
  assert.deepEqual(selected,[workdayMatcherCases.skills[1][1]]);
});

test('Workday unmatched skill searches finish in under one second once results settle',async()=>{
  for(const [label,elapsed] of [['No Items.',0],['No results found',0],['Unrelated skill',300]]) {
    const widget={textContent:label,getAttribute:()=>null};
    const input={value:'',getAttribute:()=>null};
    const attempt={searched:false};
    const options=elapsed?[{textContent:label}]:[];
    let now=0;
    const fillSkills=contentFunction('async function fillSkills(', 'function workdayPromptTrace(',{
      Element:class {},sameWorkdaySkill,pickWorkdaySkill,workdaySkillQueries,performance:{now:()=>now},
      skillPicker:()=>widget,selectedSkills:()=>[],workdayPromptTrace:()=>()=>{},workdayPopup:()=>widget,
      workdayOptions:()=>options,workdayOptionLabel:option=>option.textContent,
      openWorkdaySearch:async()=>input,workdaySearchInput:()=>input,closeWorkdaySearch:()=>{input.value='';},
      searchWorkday:async(input,query,active,current,ready,delay,onSearch)=>{onSearch();input.value=query;return true;},
      waitingFor:async(read,limit,poll=limit)=>{
        let result=read();
        for(const deadline=now+limit;!result&&now<deadline;) {
          now=Math.min(now+poll,deadline);
          result=read();
        }
        return result;
      }
    });
    await assert.rejects(fillSkills(input,['Fixture skill'],()=>true,undefined,attempt),/No confirmed match: Fixture skill/);
    assert.ok(now>=elapsed&&now<1000,`${label} took ${now} ms`);
    assert.equal(attempt.searched,true);
  }
});

test('Adobe questionnaire buttons keep the legend as their label after selection',()=>{
  const fieldset={title:questionnaires[0].fields[4][0]};
  const nativeLabel=contentFunction('function nativeLabel(', 'function regionForRadio(',{
    WORKDAY_LIST:'button[aria-haspopup=listbox]',providerOf:()=> 'workday',questionTitle:node=>node.title,
    textOf:()=>'',normalized,trim:value=>value.trim()
  });
  for(const arm of ['Select One Required','Yes Required','No Required']) {
    const button={matches:()=>true,closest:()=>fieldset,getAttribute:name=>name==='aria-label'?arm:null};
    assert.equal(nativeLabel(button),fieldset.title);
  }
});
test('selects only marked Workday application steps on either Workday domain',()=>{
  for(const url of [posting+'/apply',posting+'/apply/',posting+'/apply/autofillWithResume?source=x',
    'https://wd5.myworkdaysite.com/recruiting/tenant/jobs/apply/step2']) {
    assert.equal(isWorkdayApplication(url,true),true,url);
    assert.equal(isWorkdayApplication(url,false),false,url);
  }
  for(const url of [posting,posting+'?next=/apply/step2',posting+'#/apply/step2',
    'https://intel.wd1.myworkdayjobs.com/External/apply','https://myworkdayjobs.com.evil.test/job/123/apply',
    'https://other.test/job/123/apply','http://wd5.myworkdaysite.com/apply/step','not a URL']) {
    assert.equal(isWorkdayApplication(url,true),false,url);
  }
});

test('allows Workday lookups during autofill and blocks save or submit requests',()=>{
  const blocked=(options={})=>blockWorkdayRequest({method:'POST',url:posting,body:null,active:true,navigation:false,...options});
  for(const action of ['save','saveAndContinue','save-and-continue','submitJobApplication','commit','finalize','%73ave','apply/submit']) {
    assert.equal(blocked({url:posting+'/'+action}),true,action);
    assert.equal(blocked({body:JSON.stringify({operationName:action})}),true,action);
  }
  assert.equal(blocked({url:posting+'?action=save%20and%20continue'}),true);
  const application=new URL('/wday/calypso/cxs/jobapplication/example/jobapplication/123',posting).href;
  for(const action of ['source','countryRegion','phoneType','validate','readOptions']) {
    assert.equal(blocked({url:application+'/'+action,body:'{"query":"LinkedIn"}'}),false);
  }
  assert.equal(blocked({url:application}),true);
  assert.equal(blocked({url:application+'/source',body:'action=saveAndContinue'}),true);
  assert.equal(blocked({url:posting+'/apply/applyManually'}),true);
  assert.equal(blocked({url:posting+'/assets/jobs.js',method:'HEAD'}),false);
  assert.equal(blocked({url:application+'/source',method:'OPTIONS'}),false);
  assert.equal(blocked({url:application+'/source',navigation:true}),true);
  assert.equal(blocked({url:application+'/source',headers:{'x-http-method-override':'PUT'}}),true);
  assert.equal(blocked({url:'https://example.com/save'}),true);
  assert.equal(blocked({method:'GET',active:true}),false);
  assert.equal(blocked({method:'GET',url:posting+'/apply/submit'}),true);
  assert.equal(blocked({method:'GET',active:true,navigation:true}),true);
  assert.equal(blocked({method:'GET',active:false,navigation:true}),false);
  assert.equal(blocked({method:'GET',url:posting.replace('Engineer','Save-Energy-Engineer')+'/apply/applyManually',
    active:false,navigation:true}),false);
  const body='{"source":"LinkedIn","email":"applicant@example.test"}';
  assert.equal(workdayBodyHint(body,'application/json'),Buffer.byteLength(body)+' bytes (source)');
});

test('reads branded Workday headers even when the name matches the tenant',()=>{
  assert.equal(workdayPageCompany({tenant:'example',logoLabels:['Example Logo'],board:'External_Experienced'}),'Example');
  // Live HPE shape (2026-12-04): the logo label is only chrome, so it never names the employer.
  assert.equal(workdayPageCompany({tenant:'hpe',logoLabels:['Logo search for jobs'],board:'Jobsathpe'}),'');
  assert.equal(workdayPageCompany({tenant:'hpe',logoLabels:['HPE Logo search for jobs'],board:'Jobsathpe'}),'HPE');
  assert.equal(workdayPageCompany({tenant:'hpe',catalogName:'Hewlett Packard Enterprise',logoLabels:['Logo search for jobs']}),'Hewlett Packard Enterprise');
  assert.equal(workdayPageCompany({tenant:'example',employerQuestion:'Have you been employed by Example in the past?'}),'Example');
  assert.equal(workdayPageCompany({tenant:'workday',logoLabels:['Careers at Workday']}),'Workday');
  assert.equal(workdayPageCompany({tenant:'example',logoLabels:['Workday','Search for Jobs'],board:'External_Careers'}),'');
  assert.equal(workdayPageCompany({tenant:'example',organization:'1234 Example Inc.',logoLabels:['Example Careers']}),'Example');
});

test('My Experience identifies the employer and plans Skills and required Resume/CV',()=>{
  const nodes=parseDocument(workdayExperience).children;
  const find=match=>DomUtils.findOne(match,nodes);
  const header=find(node=>node.attribs['data-automation-id']==='headerTitle');
  const logo=find(node=>node.name==='img');
  const skills=find(node=>node.attribs.id==='skills--skills');
  const resume=find(node=>node.attribs['data-automation-id']==='file-upload-input-ref');
  const title=id=>DomUtils.textContent(find(node=>node.attribs.id===id));
  assert.equal(workdayPageCompany({tenant:'workday',board:'Workday',logoLabels:[logo.attribs.alt]}),'');
  assert.equal(workdayPageCompany({tenant:'workday',board:'Workday',logoLabels:[logo.attribs.alt],
    headerTitle:DomUtils.textContent(header)}),'Workday');
  const rows=[
    {id:1,workday:true,type:'skill-picker',name:skills.attribs.id,label:title('Skills-section')},
    {id:2,workday:true,type:resume.attribs.type,name:resume.attribs['data-automation-id'],label:title('Resume/CV-section'),
      required:DomUtils.textContent(find(node=>node.name==='label'&&node.attribs.for==='resumeAttachments--attachments')).includes('(5MB max)*')}
  ];
  assert.equal(rows[1].required,true);
  const [skillPlan,resumePlan]=createFillPlan(rows,{profile:fakeProfile,materials:{resume:fakeResume}});
  assert.deepEqual(skillPlan.skills,['Python','SQL']);
  assert.equal(resumePlan.file.name,fakeResume.name);
  const pdf=Buffer.from(resumePlan.file.data,'base64');
  assert.match(pdf.toString(),/^%PDF-1\.4\n/);
  assert.ok(pdf.length<5_000_000);
  const field={querySelectorAll:()=>[]};
  const input={type:'file',dataset:{automationId:rows[1].name},files:[{name:fakeResume.name}],matches:()=>true,closest:()=>field};
  const read=()=>runInNewContext('('+clientRead+')({rows,workday:true})',{
    document:{querySelectorAll:()=>[input]},rows:[rows[1]]
  })[0];
  assert.equal(read(),'');
  input.files=[];
  field.querySelectorAll=()=>[{querySelector:()=>null,textContent:fakeResume.name}];
  assert.equal(read(),fakeResume.name);
});

test('round-five education, skill and month readback uses the Workday catalog and displayed values',()=>{
  const {rockwellDegrees,workdayDegrees,adobeSkills,studies,months,promptCheckbox}=roundFiveExperience;
  const education=fakeProfile.education[0];
  assert.equal(pickWorkdayDegree(rockwellDegrees,'Bachelors'),2);
  assert.equal(pickWorkdayDegree(rockwellDegrees,education.degree),2);
  assert.equal(pickWorkdayDegree(workdayDegrees,education.degree),2);
  assert.equal(pickWorkdayDegree(workdayDegrees,'Bachelors'),-1);
  assert.equal(pickWorkdaySkill(adobeSkills,'SQL'),0);
  assert.equal(pickWorkdaySkill(adobeSkills.slice(1),'SQL'),-1);
  assert.equal(pickWorkdayStudy(studies,education.field),1);
  const row=(label,type='text',name=label,index=0)=>expectedRow({id:label,label,type,name,workday:true,
    group:{kind:index===0&&['Degree','School or University','Field of Study'].includes(label)?'education':'experience',index}},
    {provider:'workday'},false);
  const fields=[row('From Month','text','dateSectionMonth-input'),row('From Month','text','dateSectionMonth-input',1),
    row('To Month','text','dateSectionMonth-input',1),row('Degree','combobox'),row('School or University','prompt'),
    row('Field of Study','prompt'),{...row('Skills','skill-picker'),expected:'Python, SQL'},
    {...row(promptCheckbox,'checkbox','checkboxPanel'),domId:promptCheckbox}];
  const values=[...months,rockwellDegrees[2],education.school,studies[1],'Python (Programming Language); '+adobeSkills[0],'Yes'];
  assert.deepEqual(reportFields(fields,values).map(field=>field.state),[
    'filled','filled','filled','filled','filled','filled','filled','none'
  ]);
  assert.deepEqual(reportFields([fields[0],fields[5]],['4',studies[0]]).map(field=>field.state),['wrong','wrong']);
});

test('signed-in variants use applicant address and read Workday labels instead of option IDs',()=>{
  for(const variant of signedInWorkdayInformation) {
    const rows=variant.fields.map(field=>expectedRow({...field,domId:field.id,filled:true},variant.job,false));
    assert.deepEqual(rows.map(row=>row.expected),['United States','Illinois','Mobile','+1']);
    const prompt={querySelectorAll:()=>[{textContent:variant.fields[3].display,getAttribute:()=>null,querySelector:()=>null}]};
    const nodes=variant.fields.map(({id,type,value,display})=>({
      id,value,dataset:{},tagName:type==='combobox'?'BUTTON':'INPUT',type:type==='combobox'?'button':'text',
      textContent:type==='combobox'?display:'',getAttribute:()=>null,matches:()=>true,
      closest:selector=>selector.includes('formField-')?prompt:null
    }));
    const document={querySelectorAll:()=>nodes,getElementById:id=>nodes.find(node=>node.id===id)};
    const values=runInNewContext('('+clientRead+')({rows,workday:true})',{document,rows});
    assert.deepEqual([...values],variant.fields.map(field=>field.display));
    assert.deepEqual(reportFields(rows,values,{baseline:[values[0],'',values[2],values[3]]}).map(row=>row.state),
      ['preserved','filled','preserved','preserved']);
    assert.deepEqual(reportFields(rows,[values[0],null,values[2],values[3]],{lostForm:true}).map(row=>row.state),
      ['filled','unmeasured','filled','filled']);
  }
  const options=['Canada (+1)','United States of America (+1)','China (+86)'];
  assert.equal(pickPhoneCountry(options,'+1','United States'),1);
  assert.equal(pickPhoneCountry(options,'+1','Canada'),0);
  assert.equal(pickPhoneCountry(options,'+86','United States'),2);
  assert.equal(pickPhoneCountry(options,'+1'),-1);
});

test('Workday source prompts rank category paths and recognize leaf synonyms and category fallbacks',()=>{
  const {field,categories}=groupedWorkdaySources;
  const top=Object.keys(categories);
  const fixture=expectedRow({...field,required:true},{provider:'workday',source:'Company Website'},false);
  assert.equal(fixture.expected,'LinkedIn');
  const root=workdaySourceOptions(top,fixture.workdaySource);
  assert.deepEqual(root.specific,[]);
  assert.deepEqual(root.categories.map(index=>top[index]),['Social Media','Job Boards']);
  assert.deepEqual(workdaySourceOptions(categories['Social Media'],fixture.workdaySource).specific,[1]);
  assert.deepEqual(workdaySourceOptions(categories['Job Boards'],fixture.workdaySource),{specific:[],categories:[0]});
  assert.deepEqual(reportFields([fixture,fixture,fixture],['Linked In','Job Board','Indeed.com']).map(row=>row.state),
    ['filled','fallback','wrong']);

  for(const [answer,category,leaf] of [['Indeed','Job Boards','Indeed.com'],['Company site','Website','Company website']]) {
    const [entry]=createFillPlan([field],{job:{source:'LinkedIn'},answers:[
      {verified:true,scope:'global',type:'any',questionKey:field.label,value:answer}
    ]});
    const matches=workdaySourceOptions(top,entry.workdaySource);
    assert.equal(top[(matches.specific.length?matches.specific:matches.categories)[0]],category);
    assert.equal(categories[category][workdaySourceOptions(categories[category],entry.workdaySource).specific[0]],leaf);
  }
});

test('Workday normalizes a national phone beside its selected dialing code and fills a separate extension',()=>{
  for(const [value,dialing,number,extension] of [
    ['312-555-0147','United States (+1)','3125550147'],
    ['+1 (312) 555-0147 x23','Canada (+1)','3125550147','23'],
    ['1-312-555-0147','+1','3125550147'],
    ['+44 (0)20 0555 0158','United Kingdom (+44)','2005550158'],
    ['0044 20 0555 0158','+44','2005550158'],
    ['020 0555 0158','+44','02005550158'],
    ['+39 02 0555 0159','+39','0205550159']
  ]) assert.deepEqual(workdayPhoneParts(value,dialing),{number,extension},value);
  assert.equal(workdayPhoneParts('+44 20 0555 0158','+1').mismatch,true);
  assert.equal(workdayPhoneParts('+44 20 0555 0158').number,'+44 20 0555 0158');
  const extension={id:'extension',workday:true,name:'extension',label:'Phone Extension',type:'text'};
  const profile={phone:'+1 (312) 555-0147;ext=23'};
  assert.deepEqual(createFillPlan([extension],{profile}),[{id:'extension',value:'23',authority:'profile'}]);
  assert.deepEqual(createFillPlan([{...extension,filled:true}],{profile}),[]);
});

test('Rockwell rejects a stale seven-digit seed beside +1 and accepts the current national number',()=>{
  assert.throws(()=>assertFixtureContact(contact.before),/RESEED=1 update/);
  assert.doesNotThrow(()=>assertFixtureContact(contact.after));
  assert.deepEqual(workdayPhoneParts(contact.before.phone,contact.dialing),
    {number:contact.rockwellReadback,extension:undefined,invalidLength:true});
  const [entry]=createFillPlan([contact.rows[0]],{profile:contact.after});
  assert.equal(workdayPhoneParts(entry.value,contact.dialing).number,'3125550147');
});

test('contact refresh requires matching MeshJob ownership in the same document and application step',()=>{
  const ledger=fillOwnership(), tab={}, otherTab={}, scope='/apply My Information';
  for(const row of contact.rows) {
    const [oldEntry]=createFillPlan([row],{profile:contact.before});
    const existing=oldEntry.value;
    assert.deepEqual(createFillPlan([{...row,filled:true}],{profile:contact.after}),[]);
    ledger.remember(tab,scope,row,existing,oldEntry);
    const owned=ledger.current(tab,scope,row,existing);
    const scanned={...row,filled:true,meshJobOwned:true,meshJobPlan:owned.plan};
    assert.deepEqual(createFillPlan([scanned],{profile:contact.before}),[]);
    const [nextEntry]=createFillPlan([scanned],{profile:contact.after});
    assert.notEqual(nextEntry.value,existing);
    const remounted={...row,id:row.id+'-new'};
    assert.equal(refreshOwnedFill(ledger.current(tab,scope,remounted,existing),nextEntry,false),true);
    assert.equal(refreshOwnedFill(ledger.current(tab,scope,remounted,existing),{...oldEntry},false),false);
    assert.equal(refreshOwnedFill(ledger.current(tab,scope,remounted,existing),oldEntry,true),true);
    assert.equal(ledger.current(otherTab,scope,remounted,existing),undefined);
    assert.equal(ledger.current(tab,'/other My Information',remounted,existing),undefined);
    assert.equal(ledger.current(tab,scope+' My Experience',remounted,existing),undefined);
    assert.equal(ledger.current(tab,scope,remounted,'User value'),undefined);
    ledger.remember(tab,scope,row,existing,oldEntry);
    ledger.forget(tab,scope,remounted);
    assert.equal(ledger.current(tab,scope,remounted,existing),undefined);
  }
});

test('capture guard blocks Workday navigation and submit while permitting field controls',()=>{
  class Button {
    constructor({label='',id='',isSubmit=false,isCalendar=false,isPromptPager=false}={}) {
      Object.assign(this,{innerText:label,id,isSubmit,isCalendar,isPromptPager});
    }
    matches(selector) {
      return selector.startsWith('[type=submit]')?
        this.isSubmit||this.id.startsWith('bottom-navigation'):true;
    }
    closest(selector) { return selector.includes('datePicker')?this.isCalendar:this.isPromptPager; }
    getAttribute(name) { return name==='data-automation-id'?this.id:null; }
  }
  class Form {
    submit() { return 'submit'; }
    requestSubmit() { return 'requestSubmit'; }
  }
  const listeners=new Map();
  const sandbox={
    Element:Button,HTMLFormElement:Form,pattern:workdayNavigation.source,
    addEventListener:(type,fn,capture)=>{assert.equal(capture,true);listeners.set(type,fn);},
    removeEventListener:(type,fn,capture)=>{assert.equal(capture,true);assert.equal(listeners.get(type),fn);listeners.delete(type);}
  };
  runInNewContext('('+guardWorkdayForm+')(pattern)',sandbox);
  const dispatch=(type,path=[],key)=> {
    const calls=[];
    listeners.get(type)({type,key,composedPath:()=>path,preventDefault:()=>calls.push('prevent'),
      stopImmediatePropagation:()=>calls.push('stop')});
    return calls;
  };
  for(const label of ['Save and Continue','Next','Submit','Back','Previous','Review','Next page']) {
    const button=new Button({label});
    for(const type of ['click','pointerdown','mouseup','keydown']) {
      assert.deepEqual(dispatch(type,[{},button],'Enter'),['prevent','stop'],label);
    }
  }
  for(const details of [{id:'bottom-navigation-next-button'},{id:'goBackButton'},{id:'saveAndContinue'},{isSubmit:true}]) {
    assert.deepEqual(dispatch('click',[new Button(details)]),['prevent','stop']);
  }
  for(const details of [{label:'Add Experience'},{label:'Choose a country'},{label:'Next Month',isCalendar:true},{label:'Next page',isPromptPager:true}]) {
    assert.deepEqual(dispatch('click',[new Button(details)]),[]);
  }
  assert.deepEqual(dispatch('submit'),['prevent','stop']);
  assert.equal(new Form().submit(),undefined);
  assert.equal(new Form().requestSubmit(),undefined);
  sandbox.meshJobRemoveWorkdayGuard();
  assert.equal(listeners.size,0);
  assert.equal(new Form().submit(),'submit');
  assert.equal(new Form().requestSubmit(),'requestSubmit');
});

test('flow admits same-tenant draft writes while filling and advancing, never final actions',()=>{
  const origin=new URL(posting).origin;
  const draft=origin+'/wday/calypso/cxs/jobapplication/intel/jobapplication/draft-id';
  const blocked=(options={})=>blockFlowRequest({provider:'workday',origin,phase:'advance',method:'POST',url:draft,
    body:'{"step":"My Experience","resume":"fixture.pdf"}',...options});
  assert.equal(blocked(),false);
  assert.equal(blocked({phase:'fill'}),false);
  assert.equal(blocked({phase:'review'}),true);
  assert.equal(blocked({phase:'fill',url:draft+'/uploadAttachment'}),false);
  assert.equal(blocked({phase:'fill',url:draft+'/validate'}),false);
  assert.equal(blocked({url:draft+'/saveAndContinue'}),false);
  for(const action of ['submit','submitJobApplication','finish','send','confirmApplication','applyNow','completeApplication','%73ubmit']) {
    assert.equal(blocked({url:draft+'/'+action}),true,action);
    assert.equal(blocked({url:draft+'/'+action,method:'GET'}),true,action);
  }
  for(const body of ['{"action":"Submit Job Application"}','{"variables":{"isSubmitted":true}}','{"intent":"FINALIZE"}']) {
    assert.equal(blocked({body}),true,body);
  }
  assert.equal(blocked({body:'action=submit',headers:{'content-type':'application/x-www-form-urlencoded'}}),true);
  assert.equal(blocked({headers:{'x-http-method-override':'PATCH'}}),true);
  assert.equal(blocked({url:draft.replace('intel.wd1','other.wd1')}),true);
  assert.equal(blocked({provider:'smartrecruiters',url:origin+'/drafts'}),true);
  assert.equal(blocked({provider:'oracle',url:origin+'/steps/contact'}),false);
  assert.equal(blocked({provider:'icims',url:origin+'/jobs/12/apply'}),true);
});

test('flow admits same-origin My Experience draft writes with the final-action guard intact',()=>{
  for(const {tenant,cluster,section} of experienceDraftRequests) {
    const origin='https://'+tenant+'.'+cluster+'.myworkdayjobs.com';
    const draft=origin+'/wday/calypso/cxs/jobapplication/'+tenant+'/jobapplication/draft-id/';
    const blocked=options=>blockFlowRequest({provider:'workday',origin,phase:'fill',method:'POST',
      url:draft+section,body:'{}',...options});
    assert.equal(blocked(),false,tenant);
    for(const name of ['workexperiences','educations','webaddresses','socials']) {
      assert.equal(blocked({url:draft+name+'/row-id',method:'PUT'}),false,name);
    }
    for(const options of [{phase:'review'},{navigation:true},{method:'DELETE'},
      {url:draft+section+'/submit'},{body:'{"action":"Submit Application"}'},
      {url:draft.replace(origin,'https://different.example')+section}]) {
      assert.equal(blocked(options),true,JSON.stringify(options));
    }
  }
});

test('round-five attachment POST is allowed only as a same-tenant multipart fill',async()=>{
  const origin='https://adobe.wd5.myworkdayjobs.com';
  const application=origin+'/jobs/job/test/R123/apply';
  const url=origin+'/wday/calypso/cxs/common/adobe/attachments';
  const headers={'content-type':'multipart/form-data; boundary=fixture'};
  const body='--fixture\r\nContent-Disposition: form-data; name="file"; filename="'+fakeResume.name+'"' +
    '\r\nContent-Type: application/pdf\r\n\r\n'+Buffer.from(fakeResume.data,'base64').toString()+'\r\n--fixture--\r\n';
  const request={method:'POST',url,headers,hasPostData:true,postDataEntries:[{bytes:Buffer.from(body).toString('base64')}]};
  const log=[], calls=[], budget=workdayFlowBudget();
  const intercept=workdayFlowInterceptor({send:async name=>calls.push(name)},
    {tab:2,application,phase:()=> 'fill',budget,record:row=>log.push(row)});
  await intercept({requestId:'file',request,resourceType:'XHR'});
  await intercept({requestId:'file',request,resourceType:'XHR',responseStatusCode:200});
  assert.deepEqual(calls,['Fetch.continueRequest','Fetch.continueResponse']);
  assert.equal(log[0].status,200);
  assert.equal(budget.requestsFor(2),1);
  const blocked=options=>blockFlowRequest({provider:'workday',origin,application,phase:'fill',method:'POST',url,headers,body,...options});
  for(const options of [{phase:'review'},{phase:'advance'},{navigation:true},{method:'PUT'},{headers:{}},{body:''},
    {url:url+'?action=draft'},{url:url.replace('/adobe/','/workday/')},{url:url.replace('https://adobe.','https://intel.')},
    {headers:{...headers,'x-http-method-override':'PUT'}},
    {body:body.replace('--fixture--','--fixture\r\nContent-Disposition: form-data; name="action"\r\n\r\nsubmit\r\n--fixture--')}]) {
    assert.equal(blocked(options),true,JSON.stringify(options));
  }
});


test('Workday validate meters allowed reads and blocks navigation and draft saves',async()=>{
  const origin=new URL(posting).origin, host=new URL(posting).hostname;
  const application=posting+'/apply';
  const draft=origin+'/wday/calypso/cxs/jobapplication/intel/jobapplication/draft-id';
  const calls=[], log=[];
  const budget=workdayFlowBudget(undefined,{stopOnForbidden:true});
  const intercept=workdayFlowInterceptor({send:async method=>calls.push(method)},
    {tab:1,application,phase:()=> 'validate',budget,record:row=>log.push(row)});
  const request=(id,method,url,resourceType='XHR')=>({requestId:id,resourceType,request:{method,url,headers:{}}});
  await intercept(request('nav','GET',application,'Document'));
  await intercept(request('save','POST',draft+'/saveAndContinue'));
  await intercept(request('draft','PATCH',draft));
  const validate=request('value','POST',draft+'/validate');
  await intercept(validate);
  await intercept({...validate,responseStatusCode:403});
  await intercept(request('later','GET',draft+'/readOptions'));
  assert.deepEqual(calls,['Fetch.failRequest','Fetch.failRequest','Fetch.failRequest','Fetch.continueRequest',
    'Fetch.continueResponse','Fetch.failRequest']);
  assert.equal(log.at(-1).blockedReason,'Workday returned HTTP 403');
  assert.equal(budget.requestsFor(1),1);
  assert.equal(budget.hostSignal(host).aborted,true);
});
test('passive Workday diagnostics are recorded without consuming the request budget',async()=>{
  const origin=new URL(posting).origin;
  const url=origin+'/wday/calypso/cxs/common/intel/diagnostics/log/info/ApplyFlowPageEvent/ApplyFlow';
  const host=new URL(url).hostname, log=[], calls=[];
  const budget=workdayFlowBudget({run:1,host:1,actionSpacingMs:10000});
  const intercept=workdayFlowInterceptor({send:async name=>calls.push(name)},
    {tab:1,application:posting+'/apply',phase:()=> 'fill',budget,record:row=>log.push(row)});
  const event={requestId:'telemetry',resourceType:'XHR',request:{method:'GET',url,headers:{}}};
  await intercept({...event,requestId:'post',request:{...event.request,method:'POST',url:'https://other.example/diagnostics/log'}});
  assert.equal(log[0].blockedReason,'Request policy');
  assert.equal(budget.admit(host,1),true);
  await intercept(event);
  assert.equal(log[1].blockedReason,undefined);
  assert.equal(budget.total,1);
  assert.equal(budget.requestsFor(1),1);
  assert.equal(budget.stopReason(host),workdayRunExhausted);
  await intercept({...event,responseStatusCode:429});
  await intercept({...event,requestId:'after-429'});
  assert.deepEqual(calls,['Fetch.failRequest','Fetch.continueRequest','Fetch.continueResponse','Fetch.failRequest']);
  assert.equal(log[1].status,429);
  assert.equal(log[2].blockedReason,'Host cooling down after rate limit');
});

test('Workday recovery admits one paced GET to the current apply document',async ()=>{
  const application=posting+'/apply/applyManually?source=fixture';
  const calls=[], log=[];
  const cdp={send:async (method,args)=>{calls.push([method,args]);}};
  const limits={run:10,host:10,actionSpacingMs:10000};
  let paceCalls=0, phase='reload';
  const budget=workdayFlowBudget(limits);
  const pace=budget.pace;
  budget.pace=(...args)=>{paceCalls++;return pace(...args);};
  const intercept=workdayFlowInterceptor(cdp,{tab:1,application,phase:()=>phase,budget,record:row=>log.push(row)});
  const document=(requestId,url,method='GET')=>({requestId,resourceType:'Document',request:{url,method,headers:{}}});
  await intercept(document('other',application.replace('fixture','other')));
  await intercept(document('post',application,'POST'));
  await intercept(document('one',application));
  await intercept(document('two',application));
  phase='fill';
  await intercept(document('three',application));
  assert.deepEqual(calls.map(([name,args])=>[name,args.requestId]),[
    ['Fetch.failRequest','other'],['Fetch.failRequest','post'],['Fetch.continueRequest','one'],
    ['Fetch.failRequest','two'],['Fetch.failRequest','three']
  ]);
  assert.equal(budget.total,1);
  assert.equal(paceCalls,1);
  assert.equal(log.find(row=>!row.blockedReason).phase,'reload');
});

test('Workday flow shares request caps and paces actions per host across tabs',()=>{
  const budget=workdayFlowBudget({run:3,host:2,actionSpacingMs:10000});
  assert.equal(budget.startAction('intel',0),true);
  assert.equal(budget.startAction('intel',9999),false);
  assert.equal(budget.startAction('adobe',1),true);
  assert.equal(budget.startAction('intel',10000),true);
  assert.equal(budget.admit('intel'),true);
  assert.equal(budget.admit('intel'),true);
  assert.equal(budget.admit('intel'),false);
  assert.equal(budget.admit('adobe'),true);
  assert.equal(budget.admit('rockwell'),false);
  assert.equal(budget.total,3);
  const defaults=workdayFlowBudget();
  for(let host=0;host<2;host++) {
    for(let n=0;n<150;n++) assert.equal(defaults.admit(String(host)),true);
    assert.equal(defaults.admit(String(host)),false);
  }
  for(let n=0;n<100;n++) assert.equal(defaults.admit('third'),true);
  assert.equal(defaults.total,400);
  assert.match(defaults.stopReason('fourth'),/run request budget exhausted/);
});

test('SmartRecruiters one-click reports access restrictions and has no advance action',()=>{
  const location={href:'https://jobs.smartrecruiters.com/oneclick-ui/company/Example/publication/fixture'};
  const node=innerText=>({innerText,getClientRects:()=>[1],tagName:'BUTTON',matches:()=>false,getAttribute:()=>null});
  const next=node('Continue'), restriction=node('Access is temporarily restricted');
  const shadowRoot={querySelectorAll:selector=>selector.startsWith('button')?[next]:[]};
  let restricted=false;
  const document={querySelectorAll:selector=>selector==='*'?[{shadowRoot}]:
    restricted&&selector==='h1,h2,h3,[role=heading],p,div,span'?[restriction]:[]};
  const sandbox={document,location,flowGuard,getComputedStyle:()=>({visibility:'visible'}),
    meshJobAdvance:()=>assert.fail('SmartRecruiters must not advance')};
  const read=(advance=false)=>runInNewContext('('+flowPage+')({provider:"smartrecruiters",...flowGuard,advance,previous})',
    {...sandbox,advance,previous:JSON.stringify(['Application',[]])});
  assert.equal(read().step,'Application');
  assert.equal(read().next,'Continue');
  assert.equal(read(true),false);
  restricted=true;
  assert.equal(read().failure,'Access is temporarily restricted');
});

test('Workday passes draft traffic through Chromium and cools only the host returning 429',async ()=>{
  const budget=workdayFlowBudget(), calls=[], log=[];
  const cdp={send:async (...args)=>{calls.push(args);}};
  const intercept=workdayFlowInterceptor(cdp,{tab:9,application:posting+'/apply',phase:()=> 'advance',budget,
    record:entry=>log.push(entry)});
  const request={url:new URL('/wday/calypso/cxs/jobapplication/intel/jobapplication/123/phonenumber',posting).href,
    method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':'fixture'},hasPostData:true,
    postDataEntries:[{bytes:Buffer.from('{"phoneNumber":"5550100"}').toString('base64')}]};
  const event={requestId:'draft',resourceType:'XHR',request};
  await intercept(event);
  assert.deepEqual(calls.at(-1),['Fetch.continueRequest',{requestId:'draft',interceptResponse:true}]);
  await intercept({...event,responseStatusCode:200});
  assert.deepEqual(calls.at(-1),['Fetch.continueResponse',{requestId:'draft'}]);
  assert.equal(log[0].status,200);
  assert.doesNotMatch(JSON.stringify(log),/5550100|fixture/);

  await intercept({...event,requestId:'final',request:{...request,url:request.url+'/submit'}});
  assert.equal(calls.at(-1)[0],'Fetch.failRequest');
  await intercept({...event,requestId:'redirect'});
  await intercept({...event,requestId:'redirect',responseStatusCode:307});
  assert.equal(calls.at(-1)[0],'Fetch.failRequest');
  assert.equal(log.at(-1).redirectBlocked,true);
  const asset={requestId:'asset',resourceType:'Script',request:{method:'GET',headers:{},url:'https://www.myworkday.com/wday/asset/uic-shared-vendors/shared-vendors.min.js'}};
  await intercept(asset);
  await intercept({...asset,responseStatusCode:307});
  assert.deepEqual(calls.at(-1),['Fetch.continueResponse',{requestId:'asset'}]);
  await intercept({...asset,requestId:'asset-cdn',redirectedRequestId:'asset',request:{...asset.request,url:'https://cdn.example.net/shared-vendors.min.js'}});
  assert.equal(calls.at(-1)[0],'Fetch.continueRequest');

  const lookup={requestId:'lookup',resourceType:'XHR',request:{method:'GET',headers:{},url:new URL('/values/sources',posting).href}};
  await intercept(lookup);
  await intercept({...lookup,responseStatusCode:429});
  assert.equal(budget.rateLimits[0].endpoint,'/values/sources');
  assert.equal(budget.rateLimits[0].tab,9);
  const adobe=posting.replace('intel.wd1','adobe.wd5');
  const nextTab=workdayFlowInterceptor(cdp,{tab:10,application:adobe+'/apply',phase:()=> 'fill',budget,
    record:entry=>log.push(entry)});
  await intercept({...lookup,requestId:'same-host-after-429'});
  assert.equal(calls.at(-1)[0],'Fetch.failRequest');
  assert.match(log.at(-1).blockedReason,/Host cooling down/);
  await nextTab({...lookup,requestId:'other-host-after-429',request:{...lookup.request,url:new URL('/values',adobe).href}});
  assert.equal(calls.at(-1)[0],'Fetch.continueRequest');
  assert.equal(budget.hostSignal(new URL(posting).hostname).aborted,true);
  assert.equal(budget.hostSignal(new URL(adobe).hostname).aborted,false);
  assert.equal(budget.total,4);
});

test('records CrowdStrike-shaped draft responses without replaying requests or logging private data',async()=>{
  const {application,endpoint,companion,reference}=rejectedDraft;
  const budget=workdayFlowBudget(), calls=[], log=[];
  const cdp={send:async (...args)=>{
    calls.push(args);
    if(args[0]==='Fetch.getResponseBody') return {body:JSON.stringify({error:'Page Error - Error Code: '+reference,
      email:contact.before.email})};
  }};
  const intercept=workdayFlowInterceptor(cdp,{tab:11,application,phase:()=> 'advance',budget,record:row=>log.push(row)});
  for(const [method,path] of [['PUT',endpoint],['POST',companion]]) {
    const request={method,url:new URL(path,application).href,headers:{Cookie:'private-cookie','X-CSRF-Token':'private-token'}};
    const event={requestId:method,resourceType:'XHR',request};
    await intercept(event);
    await intercept({...event,responseStatusCode:400,responseHeaders:[{name:'Content-Type',value:'application/json'}]});
    assert.deepEqual(calls.splice(0),[
      ['Fetch.continueRequest',{requestId:method,interceptResponse:true}],
      ['Fetch.getResponseBody',{requestId:method}],
      ['Fetch.continueResponse',{requestId:method}]
    ]);
  }
  assert.deepEqual(log.map(row=>[row.method,row.endpoint,row.status,row.responseError.references]),[
    ['PUT',endpoint,400,[reference]],['POST',companion,400,[reference]]
  ]);
  assert.doesNotMatch(JSON.stringify(log),/private-|example\.com/);
  assert.equal(budget.total,2);
});

test('canonical apply destinations stay within the selected provider and posting',()=>{
  const oracle='https://eofe.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/BNY-Careers/job/123';
  assert.equal(flowProvider(oracle),'oracle');
  assert.equal(applicationDestination(oracle,[oracle+'/apply/email',oracle+'/apply/submit',oracle.replace('/123','/456')+'/apply/email'],'oracle'),oracle+'/apply/email');
  const amd='https://careers.amd.com/careers-home/jobs/123';
  const login='https://careers-amd.icims.com/jobs/123/login';
  assert.equal(flowProvider(amd),'icims');
  assert.equal(applicationDestination(amd,[login,login.replace('/123','/456')],'icims'),login);
});

test('Workday bootstraps only the open posting draft with an empty JSON body',()=>{
  const origin=new URL(posting).origin, application=posting+'/apply/applyManually';
  const url=origin+'/wday/cxs/intel/jobpostings/Engineer_R123/jobapplications';
  const check=options=>blockFlowRequest({provider:'workday',origin,application,url,phase:'fill',
    method:'POST',headers:{'content-type':'application/json'},body:'{}',...options});
  assert.equal(check({}),false);
  assert.equal(check({phase:'open'}),false);
  for(const options of [
    {body:'{"step":"My Information"}'},{body:'{"submit":true}'},{body:'[]'},{body:null},
    {phase:'review'},{phase:'advance'},{application:posting},{url:url.replace('R123','R234')},
    {url:url.replace('/intel/','/other/')},{url:url+'?action=submit'},{navigation:true},{headers:{}}
  ]) assert.equal(check(options),true,JSON.stringify(options));
});

test('review and reused Workday next IDs never arm a final click',()=>{
  const buttons=[], errors=[];
  const marker={innerText:'current step 2 of 6 My Experience',getClientRects:()=>[1]};
  const button=(label,id='bottom-navigation-next-button',attrs={})=>({
    tagName:'BUTTON',innerText:label,getClientRects:()=>[1],matches:selector=>attrs.disabled&&selector.includes(':disabled'),
    getRootNode:()=>({getElementById:()=>({textContent:attrs.reference})}),
    getAttribute:name=>name==='data-automation-id'?id:attrs[name]??null
  });
  const activated=[];
  const sandbox={
    document:{body:{innerText:'Application details'},querySelector:()=>null,querySelectorAll:selector=>
      selector.includes('progressBarActiveStep')?[marker]:selector.startsWith('button')?buttons:(selector.startsWith('div,p,')||selector.startsWith('title,h1,'))?errors:[]},
    getComputedStyle:()=>({visibility:'visible'}),location:{href:posting},flowGuard,
    meshJobAdvance:node=>{activated.push(node.innerText);return true;}
  };
  sandbox.previous=JSON.stringify(['My Experience',[marker.innerText]]);
  const navigate=()=>runInNewContext('('+flowPage+')({provider:"workday",advance:true,previous,...flowGuard})',sandbox);
  const read=()=>runInNewContext('('+flowPage+')({provider:"workday",...flowGuard})',sandbox);
  buttons.push(button('Save and Continue'));
  assert.equal(navigate(),true);
  for(const label of ['Submit','Submit application','Apply','Send','Finish','Confirm']) {
    buttons[0]=button(label);
    assert.equal(navigate(),false,label);
  }
  buttons[0]=button('Next','reviewPageSubmitButton');
  assert.equal(navigate(),false);
  buttons[0]=button('Continue','bottom-navigation-next-button',{'aria-label':'Submit'});
  assert.equal(navigate(),false);
  buttons[0]=button('Next','applyFlowNext');
  assert.equal(navigate(),true);
  buttons[0]=button('','footerAdvance',{'aria-labelledby':'continue-label',reference:'Continue',disabled:true});
  assert.equal(read().nextPending,true);
  assert.equal(navigate(),false);
  buttons[0]=button('','footerAdvance',{'aria-labelledby':'continue-label',reference:'Continue'});
  assert.equal(read().next,'Continue');
  assert.equal(navigate(),true);
  buttons[0]=button('Continue','footerAdvance',{'aria-labelledby':'submit-label',reference:'Submit Application'});
  assert.equal(navigate(),false);
  buttons[0]=button('Save & Continue','footerAdvance');
  errors.push({textContent:'Something went wrong',getClientRects:()=>[1]});
  assert.equal(read().failure,'Something went wrong');
  assert.equal(navigate(),false);
  errors[0].textContent='Request rate limit exceeded';
  assert.equal(read().rateLimited,true);
  assert.equal(navigate(),false);
  errors.pop();
  assert.equal(navigate(),true);
  buttons[0]=button('Next');
  marker.innerText='current step 6 of 6 Review';
  assert.equal(navigate(),false);
  assert.deepEqual(activated,['Save and Continue','Next','','Save & Continue']);
});

test('flow scheduler coalesces update markers and spaces Workday rounds',()=>{
  let time=0;
  const scheduler=flowScheduler({now:()=>time,marker:'build-1'});
  assert.equal(scheduler.ready('build-1'),true);
  scheduler.begin('build-1');
  scheduler.startWorkday();
  time=2*60_000-1;
  assert.equal(scheduler.ready('build-2'),false);
  time++;
  assert.equal(scheduler.ready('build-1'),false);
  assert.equal(scheduler.ready('build-2'),true);
  scheduler.begin('build-3');
  assert.equal(scheduler.ready('build-3'),false);
});

test('flow scheduler retries unfinished hosts after 60 minutes then 120 minutes',()=>{
  const minute=60_000;
  let time=0;
  const scheduler=flowScheduler({now:()=>time});
  scheduler.begin();
  scheduler.startWorkday();
  assert.equal(scheduler.rateLimit('intel'),60*minute);
  assert.equal(scheduler.cooling('intel'),true);
  assert.equal(scheduler.cooling('adobe'),false);
  time=59*minute;
  assert.equal(scheduler.rateLimit('intel'),60*minute);
  assert.equal(scheduler.ready(),false);
  time=60*minute;
  assert.equal(scheduler.cooling('intel'),false);
  assert.equal(scheduler.ready(),true);
  const restarted=flowScheduler({now:()=>time,state:JSON.parse(JSON.stringify(scheduler.snapshot()))});
  restarted.begin();
  restarted.startWorkday();
  assert.equal(restarted.ready(),false);
  assert.equal(restarted.rateLimit('intel'),180*minute);
  time=180*minute-1;
  assert.equal(restarted.ready(),false);
  time++;
  assert.equal(restarted.ready(),true);
  restarted.complete('intel');
  assert.equal(restarted.ready(),false);
});

test('round continues after a tab operation throws and finishes each tab once',async()=>{
  const finished=[];
  const rows=await runFlowTabs([1,2,3],{
    run(tab) {
      if(tab===2) throw new Error('Tab closed');
      return [{tab,status:'measured'}];
    },
    failed:(tab,error)=>[{tab,status:error.message}],
    finish:(tab,rows)=>finished.push([tab,rows[0].status])
  });
  assert.deepEqual(finished,[[1,'measured'],[2,'Tab closed'],[3,'measured']]);
  assert.deepEqual(rows.map(row=>row.tab),[1,2,3]);
});

test('the next round prioritizes starved and low-request Workday tabs from persisted state',()=>{
  const tabs=['rockwell','adobe','workday','intel','crowdstrike','ashby'].map((key,index)=>({
    key,tab:index+1,provider:key==='ashby'?'ashby':'workday'
  }));
  const scheduler=flowScheduler();
  assert.deepEqual(scheduler.orderTabs(tabs),tabs);
  scheduler.finishRound(tabs.map(({key},index)=>[key,{count:[36,34,28,2,0,0][index],starved:index===3||index===4}]));
  const loaded=flowScheduler({state:JSON.parse(JSON.stringify(scheduler.snapshot())),resume:true});
  assert.deepEqual(loaded.orderTabs(tabs).map(({tab})=>tab),[5,4,3,2,1,6]);
});
