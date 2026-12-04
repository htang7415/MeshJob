import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { normalized, trim } from '../src/domain.js';
import { createFillPlan, fieldKey, pickOption, pickOracleCounty, pickOraclePostal, pickRegionOption } from '../src/form-rules.js';
import { expectedRow, reportFields } from '../scripts/autofill-harness.mjs';
import { clientRead, fakeAnswers, fakeJob, fakeProfile, fakeResume } from './fixtures/ats-autofill.mjs';

const row=(id,label,type='combobox',options=[],extra={})=>({id,label,type,options,oracle:true,...extra});
const radio=(id,label,options=['Yes','No'])=>row(id,label,'radio',options);
const address=(street,countryFilled=false)=>[
  row('country','Country','combobox',[],{name:'country',filled:countryFilled}),
  row('street',street,'combobox',[],{name:'addressLine1'}),
  row('unit',street==='Address Line 1'?'Address Line 2':'Apartment or Unit Number','text',[],{name:'addressLine2'}),
  row('zip','ZIP Code','combobox',[],{name:'postalCode'}),
  row('city','City','combobox',[],{name:'city'}),
  row('county','County','combobox',[],{name:'region1'}),
  row('state','State','combobox',[],{name:'region2'})
].map(field=>({...field,oracleAddress:true}));
const legalAge='Do you meet the legal minimum age requirement for the location of the position in which you are applying?';
const fordSponsorship='Will you now or in the future require visa sponsorship (e.g., H-1B or another employer-sponsored work authorization) to work in the United States?';
const contextualSponsorship='Please take note that candidates who intentionally falsify information on their application will be removed from consideration. The role you are applying for does not offer sponsorship now, or in the future, beyond student status. Will you now, OR IN THE FUTURE, require any form of visa sponsorship to work in the country of the position in which you are applying?';
const cumminsSponsorship='WORK AUTHORIZATION - U.S. Part II: Will you now or in the future require sponsorship for employment visa status? (e.g., H-1B Visa Status?)';
const formerCummins='Have you previously worked at Cummins, received a Cummins ID badge or account login as a (Contingent worker, Intern, Joint venture, Supplier and Co-ops)?';
const evaluation='Cummins would like to use tools, such as automated evaluation support technologies, to help us to more effectively identify and manage qualified candidates. Your choice below will not impact your application for this position or the outcome of an employment decision.';
const verified=(question,value,extra={})=>({question,questionKey:question,value,scope:'global',type:'any',verified:true,...extra});
const planFor=(fields,company,answers=fakeAnswers,job={})=>new Map(createFillPlan(fields,{
  profile:fakeProfile,answers,job:{...fakeJob,company,...job},materials:{resume:fakeResume}
}).map(entry=>[entry.id,entry]));

test('Ford Candidate Experience plans the supporting resume, address, pills and disclosure choices',()=>{
  const fields=[
    row('import','Import your profile from resume','file'),
    row('resume','UPLOAD RESUME / CV','file',[],{oracleResume:true}),
    row('email','Email Address','email',[],{filled:true}),
    ...address('Street Number and Name or P.O. Box'),
    radio('title','Title',['Dr','Miss','Mr.','Mrs.','Ms.','Mx']),
    radio('age',legalAge),
    radio('employer','Do you now or have you ever worked for Ford Motor Company in any working relationship (employee, agency/contract, purchased service or intern)?'),
    radio('years','How many years of related work experience do you have that is applicable to this position?',
      ['Less than 1 year','1+ years','3+ years','5+ years','7+ years','9+ years']),
    radio('authorized','Are you legally authorized to work in the US?'),
    radio('sponsor',fordSponsorship),
    radio('source','How did you hear about this opportunity?',['Social Media','Job Board','Ford Careers Site','Other']),
    radio('contextSponsor',contextualSponsorship),
    row('authType','What is your work authorization?','combobox',[],{critical:true}),
    row('gender','Gender','combobox',[],{critical:true}),
    radio('ethnicity','Please enter Ethnicity',['Hispanic or Latino','Not Hispanic or Latino','I choose not to disclose']),
    row('updates','I agree to receive updates about new job opportunities.','checkbox'),
    row('marketing','I agree to receive marketing communications','checkbox')
  ];
  const plan=planFor(fields,'Ford Global',fakeAnswers,{location:'',countries:[]});
  assert.equal(plan.get('resume').file,fakeResume);
  assert.deepEqual(Object.fromEntries([...plan].filter(([,entry])=>entry.value).map(([id,{value}])=>[id,value])),{
    country:'United States',street:'100 Fixture Avenue',unit:'Unit 2',zip:'60601',city:'Chicago',state:'Illinois',
    age:'Yes',employer:'No',years:'5+ years',authorized:'Yes',sponsor:'No',source:'Job Board',contextSponsor:'No',
    gender:'Prefer not to answer',ethnicity:'Not Hispanic or Latino'
  });
  assert.deepEqual(plan.get('county').countyAddress,{city:'Chicago',postal:'60601'});
  assert.equal(plan.get('zip').oracleCity,'Chicago');
  for(const id of ['import','email','updates','marketing']) assert.ok(!plan.has(id),id);
  assert.ok(!plan.has('authType'),'authType needs a saved answer');
  assert.ok(!plan.has('title'),'title needs a saved answer');
  for(const id of ['gender']) assert.equal(pickOption(['Other','I choose not to disclose'],plan.get(id).value),1);
  assert.equal(pickRegionOption(['IN','IL'],plan.get('state').value),1);
  const withoutEthnicity=fakeAnswers.filter(answer=>answer.question!=='Are you Hispanic or Latino?');
  assert.equal(planFor(fields,'Ford',withoutEthnicity).get('ethnicity').value,'I choose not to disclose');
});

test('Cummins Candidate Experience plans verified sponsorship and race choices, and leaves consent pending',()=>{
  const fields=[
    row('resume','Upload Resume','file',[],{oracleResume:true}),
    ...address('Address Line 1',true),
    row('title','Title'),
    row('gender','Gender'),
    radio('evaluation',evaluation),
    radio('employer','Do you currently work at Cummins (Including Contingent worker, Intern, Joint venture, Supplier and Co-ops)?'),
    radio('priorEmployer',formerCummins),
    radio('authorized','WORK AUTHORIZATION - U.S. Part I: Are you legally authorized to work in the United States?'),
    radio('sponsor',cumminsSponsorship),
    row('hispanic','I am Hispanic or Latino.','checkbox'),
    row('race','Select the races you identify with.','checkboxes',['American Indian or Alaska Native','Asian','White']),
    row('marketing',"Get the latest Cummins' Jobs, News and Articles delivered to your inbox",'checkbox')
  ];
  const plan=planFor(fields,'Cummins Talent Acquisition',fakeAnswers,{location:'',countries:[]});
  assert.equal(plan.get('resume').file,fakeResume);
  assert.deepEqual(Object.fromEntries([...plan].filter(([,entry])=>entry.value).map(([id,{value}])=>[id,value])),{
    street:'100 Fixture Avenue',unit:'Unit 2',zip:'60601',city:'Chicago',state:'Illinois',
    gender:'Prefer not to answer',employer:'No',priorEmployer:'No',authorized:'Yes',sponsor:'No',race:'Asian'
  });
  for(const id of ['country','evaluation','hispanic','marketing']) assert.ok(!plan.has(id),id);
  const optedIn=planFor(fields,'Cummins',[
    verified(evaluation,'Yes',{scope:'company',context:'Cummins'}),
    verified('Are you Hispanic or Latino?','Yes',{type:'radio'})
  ]);
  assert.equal(optedIn.get('evaluation').value,'Yes');
  assert.equal(optedIn.get('hispanic').value,'true');
  assert.ok(!planFor(fields,'Cummins',[verified(evaluation,'Yes',{verified:false})]).has('evaluation'));
  assert.equal(planFor(fields,'Cummins',[verified(formerCummins,'Yes',{scope:'company',context:'Cummins'})]).get('priorEmployer').value,'Yes');
  assert.equal(createFillPlan([radio('priorEmployer',formerCummins)],{
    job:{...fakeJob,company:'Cummins'},profile:{experience:[{employer:'Cummins',current:false}]}
  })[0].value,'Yes');
  assert.ok(!planFor([row('gender','Gender','combobox',['Female','Male'])],'Cummins',[]).has('gender'));
});

test('Which Job Board uses a saved matching source and leaves other sources to the applicant',()=>{
  const field=radio('board','Which Job Board?',['Glassdoor','Indeed','LinkedIn','Other']);
  assert.equal(planFor([field],'Ford').get('board').value,'LinkedIn');
  assert.equal(planFor([field],'Ford',[verified('How did you hear about us?',' indeed ')]).get('board').value,'Indeed');
  assert.equal(planFor([field],'Ford',[verified('How did you hear about us?','Company Website')]).size,0);
  assert.equal(planFor([field],'Ford',[]).size,0);
});

test('Oracle-specific wording does not add answers to other providers',()=>{
  const fields=[radio('age',legalAge),radio('sponsor',cumminsSponsorship),radio('evaluation',evaluation)];
  assert.deepEqual([...planFor(fields.map(field=>({...field,oracle:false})),'Cummins')],[]);
});

test('Oracle county selection requires an exact match or a single available county',()=>{
  assert.equal(pickOracleCounty(['Select a county','Cook County'],''),1);
  assert.equal(pickOracleCounty(['Cook County','DuPage County'],'Cook'),0);
  assert.equal(pickOracleCounty(['Cook County','DuPage County'],''),-1);
  assert.equal(pickOracleCounty(['DuPage County'],'Cook'),-1);
  assert.equal(pickOracleCounty(['No results'],''),-1);
});

const content=readFileSync(new URL('../src/content.js',import.meta.url),'utf8');
const section=(start,end)=>content.slice(content.indexOf(start),content.indexOf(end,content.indexOf(start)));

test('Oracle cx-select picks the first exact ZIP and city in listboxes and grids',()=>{
  const items=['606010, Chicago, Cook, IL','60601, CHICAGO-RTA/METROPIEREXPO, Cook, IL',
    '60601, Chicago, Cook, IL','60601, Chicago, DuPage, IL','60601, Chicago, Cook, IL'].map((textContent,index)=>
    ({textContent,matches:()=>index===2}));
  const findOption=runInNewContext('(function(options,key,value,entry,node){const label=item=>item.textContent;'+
    section("if(cxCombo&&row.oracleAddress&&['country','postal','city'].includes(key)) {",'return region?')+'})',{
    row:{oracleAddress:true},cxCombo:true,normalized,pickOraclePostal
  });
  for(const role of ['option','gridcell']) {
    const popup={querySelectorAll:selector=>selector.startsWith('[role="'+role+'"]')?items:[]};
    const comboOptions=runInNewContext(section('const comboOptions=','// A location search')+'comboOptions',{
      comboPopup:()=>popup,visible:()=>true,oracleCombo:()=>true,providerOf:()=> 'oracle'
    });
    const options=comboOptions({});
    assert.equal(findOption(options,'postal','60601',{oracleCity:' cHiCaGo '}),items[3]);
    assert.equal(findOption(options,'postal','60601',{oracleCity:'Naperville'}),undefined);
    assert.equal(findOption(options,'postal','60601',{oracleCity:''}),undefined);
    const city={closest:()=>({querySelector:()=>({value:'60601'})})};
    assert.equal(findOption(options,'city','Chicago',{},city),items[3]);
  }
});

test('Oracle street dismisses suggestions and verifies the typed value after blur',async()=>{
  const street='100 Fixture Avenue';
  const typed=[];
  let focused=false, model='', suggestionsReady=false;
  const field={
    value:'',focus:()=>{focused=true;},blur:()=>{
      assert.ok(suggestionsReady);
      focused=false;
      field.value=model;
    },
    dispatchEvent(event) {
      if(event.key==='Escape') model='';
      if(event.type==='keyup'&&this.value===model+event.key) model=this.value;
    }
  };
  const fill=runInNewContext('('+section('async function fillOracleStreet','async function fillLeverLocation')+')',{
    setNative:(input,value,property,complete)=>{
      assert.ok(focused);
      assert.equal(complete,false);
      input[property]=value;
      typed.push(value);
    },
    KeyboardEvent:class { constructor(type,options){ Object.assign(this,{type},options); } },
    Event,liveControl:()=>field,rejected:()=>!model,settle:async()=>{},nextTask:async()=>{},trim,
    waitingFor:async read=>{
      assert.equal(model,street);
      assert.equal(read(),false);
      suggestionsReady=true;
      assert.equal(read(),true);
    },
    comboOptions:()=>suggestionsReady?[{}]:[]
  });
  const retained=await fill(field,{oracle:true},street,()=>true);
  assert.deepEqual(typed,[...street].map((_,index)=>street.slice(0,index+1)));
  assert.equal(retained(),true);
  field.value='102 Fixture Avenue';
  assert.equal(retained(),false);
});

test('Oracle plans the selected resume when the attachment placeholder has no filename',()=>{
  const panel=readFileSync(new URL('../src/panel.js',import.meta.url),'utf8');
  const needsType=runInNewContext(panel.match(/const needsType=.*;/)[0]+'needsType',{fieldKey});
  const attachment={innerText:'\n  '};
  const input={files:[],closest:()=>({querySelectorAll:()=>[attachment]})};
  const valueExists=runInNewContext(section('const ORACLE_UPLOAD=','const ORACLE_PILLS=')+
    section('function oracleAttachment','const oracleCombo=')+
    section('function valueExists','function scan()')+'valueExists',{trim,visible:()=>true,providerOf:()=> 'oracle'});
  for(const [company,label] of [['Ford','UPLOAD RESUME / CV'],['Cummins','Upload Resume']]) {
    const scan=()=>[row('oracle-resume',label,'file',[],{oracleResume:true,filled:valueExists(input,'file')})];
    const plan=rows=>createFillPlan(rows,{materials:{resume:needsType(rows,'resume')?fakeResume:null},job:{company}});
    attachment.innerText='\n  ';
    assert.deepEqual(plan(scan()).map(entry=>entry.file),[fakeResume]);
    attachment.innerText='existing-resume.pdf';
    assert.deepEqual(plan(scan()),[]);
  }
});

test('Oracle reads the selected pill label after a redraw and strips U+200B',async()=>{
  const label='How did you hear about this opportunity?';
  const pick={textContent:'  Job Board\u200b  '};
  const arm={querySelector:()=>pick,matches:()=>true,closest:()=>old};
  const live={querySelector:selector=>selector.includes('[aria-checked="true"]')?
    selector.endsWith('.cx-select-pill-name')?pick:arm:null,
    getClientRects:()=>[{}],getAttribute:()=>label};
  const root={querySelectorAll:selector=>selector.startsWith('ul')?[live]:[]};
  const old={getRootNode:()=>root,isConnected:true,querySelector:()=>null};
  const setRadio=runInNewContext([
    section('const ORACLE_PILLS=','function oracleAttachment'),
    '(async (node,row,value,entry,active)=>{',
    section("if (row.type==='radio') {\n      const arm = choose","if (row.type==='select' && row.multiple)"),'})'
  ].join('\n'),{
    trim,cleanLabel:trim,visible:()=>true,choose:()=>arm,radioNodes:()=>[arm],optionLabel:()=>'',providerOf:()=> 'oracle',
    safeClick:()=>{old.isConnected=false;return true;},waitingFor:async read=>read(),verifySource:verify=>verify
  });
  const field=radio('source',label,['Job Board']);
  const retained=await setRadio(arm,field,'Job Board',{},()=>true);
  assert.equal(retained(),true);
  const values=clientReadIn({rows:[field]},root);
  assert.equal(values[0],'Job Board');
  pick.textContent='Other';
  assert.equal(retained(),false);
});

function clientReadIn(args,document) {
  return runInNewContext('('+clientRead+')(args)',{args,document,getComputedStyle:()=>({visibility:'visible'})});
}

test('Oracle plans one supporting resume and finds its input after an ID change',()=>{
  const input=(id,imported=false)=>({id,labels:[{}],closest:()=>imported?{}:null});
  const before=input('attachment-upload-4'), after=input('attachment-upload-60');
  const importInput=input('profile-resume',true);
  let mounted=before;
  let ambiguous=false;
  const root={querySelectorAll:selector=>{
    assert.equal(selector,'.apply-flow-block--file-upload .file-upload-wrapper__section resume-upload-button input[type="file"].upload-button');
    return [importInput,mounted,...(ambiguous?[input('duplicate')]:[])];
  }};
  const resumeInput=runInNewContext(section('const ORACLE_IMPORT=','const ORACLE_ATTACHMENT=')+'oracleResumeInput',{
    visible:node=>!node.id
  });
  for(const [control,label] of [[before,'UPLOAD RESUME / CV'],[after,'Upload Resume']]) {
    mounted=control;
    const fields=[
      row('import','Import your profile from resume','file'),
      row('drop','Upload Resume','file'),
      row('cover','Upload Cover Letter','file'),
      row('oracle-resume',label,'file',[],{name:'attachment-upload',domId:control.id,oracleResume:resumeInput(root)===control})
    ];
    const plan=planFor(fields.map(field=>({...field,oracleResumeSlot:true})),'Ford');
    assert.deepEqual([...plan.keys()],['oracle-resume']);
    assert.equal(plan.get('oracle-resume').file,fakeResume);
    assert.equal(resumeInput(root),control);
    assert.equal(planFor(fields.map(field=>({...field,oracleResumeSlot:true,filled:field.oracleResume||undefined})),'Ford').size,0);
  }
  ambiguous=true;
  assert.equal(resumeInput(root),null);
});

test('Oracle resume read-back accepts the filename in its attachment section after input removal',()=>{
  const name=fakeResume.name;
  const text={innerText:'Uploaded\n'+name,getClientRects:()=>[{}]};
  const upload={querySelector:()=>true,querySelectorAll:()=>[text],getClientRects:()=>[{}]};
  const root={querySelectorAll:selector=>selector.startsWith('.apply-flow-block')?[upload]:[]};
  const rows=[{...row('resume','Upload Resume','file'),key:'resume',expected:name}];
  const readAttachment=runInNewContext(section('const ORACLE_ATTACHMENT=','const ORACLE_PILLS=')+
    section('function oracleAttachment','const oracleCombo=')+'oracleAttachment',{trim,visible:()=>true});
  assert.equal(readAttachment(upload,name),true);
  assert.equal(clientReadIn({rows},root)[0],name);
  text.innerText='other-'+name;
  assert.equal(readAttachment(upload,name),false);
  assert.equal(clientReadIn({rows},root)[0],'');
});

test('Oracle recognizes and preserves the saved race in a native checkbox group',()=>{
  const box=(id,checked)=>({id,type:'checkbox',checked,dataset:{},getAttribute:key=>key==='aria-labelledby'?'label-'+id:null,
    closest:selector=>selector==='.input-row--radiogroup[role="group"]'?group:null});
  const first=box('dq-option-7',false), asian=box('dq-option-2',true);
  const group={querySelectorAll:()=>[first,asian]};
  const labels={'label-dq-option-7':{innerText:'American Indian or Alaska Native'},'label-dq-option-2':{innerText:'Asian'}};
  const root={querySelectorAll:selector=>selector==='*'?[]:[first,asian],getElementById:id=>labels[id]};
  const race=row('race','Select the races you identify with.','checkboxes',['American Indian or Alaska Native','Asian'],{
    domId:first.id,name:first.id,filled:true,checkedOptions:['Asian']
  });
  assert.equal(planFor([race],'Cummins').get('race').value,'Asian');
  assert.equal(planFor([{...race,checkedOptions:['American Indian or Alaska Native']}],'Cummins').size,0);
  const rows=[expectedRow(race,{...fakeJob,provider:'oracle',company:'Cummins'},true)];
  const values=clientReadIn({rows},root);
  assert.equal(values[0],'Asian');
  assert.equal(reportFields(rows,values,{baseline:values})[0].state,'preserved');
});

test('Oracle harness marks empty gender as needs user when the menu offers no decline option',()=>{
  const rows=[expectedRow(row('gender','Gender'),{...fakeJob,provider:'oracle',company:'Cummins'},true)];
  assert.equal(reportFields(rows,[''],{controls:[{options:['Female','Male']}]})[0].state,'needs user');
  assert.equal(reportFields(rows,[''],{controls:[{options:['Female','Male','I choose not to disclose']}]})[0].state,'missed');
});

test('Oracle harness expects address lines and planned screening answers on rescans',()=>{
  const fields=[
    ...address('Street Number and Name or P.O. Box').slice(1,3),
    radio('ethnicity','Please enter Ethnicity',['Hispanic or Latino','Not Hispanic or Latino']),
    radio('prior',formerCummins),
    radio('sponsor',cumminsSponsorship)
  ].map(field=>({...field,oracle:undefined,oracleAddress:undefined,filled:true,edited:true}));
  const job={...fakeJob,provider:'oracle',company:'Cummins Talent Acquisition'};
  const values=[fakeProfile.address1,fakeProfile.address2,'Not Hispanic or Latino','No','No'];
  const rows=fields.map(field=>expectedRow(field,job,false,fields));
  assert.deepEqual(reportFields(rows,values).map(field=>field.state),values.map(()=> 'filled'));
  const ford=[radio('age',legalAge),radio('authorized','Are you legally authorized to work in the US?')];
  assert.equal(expectedRow(ford[0],{...job,company:'Ford',location:'',countries:[]},false,ford).expected,'Yes');
});
