import { questionnaireAnswers } from './workday-application-questions.mjs';

export const workdayMatcherCases={
  skills:[
    ['machine learning','Machine Learning (ML)'],['Kubernetes','Kubernetes (K8s)'],
    ['AWS','Amazon Web Services (AWS)'],['LLM','Large Language Models (LLMs)'],
    ['PyTorch','PyTorch (Machine Learning Library)'],
    // 0.0.3 review: kind-of-thing descriptors are not part of the skill name.
    ['PyTorch','PyTorch (Deep Learning Framework)'],['Pandas','Pandas (Python Package)'],['NumPy','NumPy (Python Package)'],
    ['React','React.js (JavaScript Library)'],['Git','Git (Version Control System)'],['Django','Django (Web Framework)'],
    ['Tableau','Tableau (Business Intelligence Software)']
  ],
  pluralSkills:['Kubernetes','Jenkins','Rails','Statistics','Analytics','Microservices','Graphics'],
  distinctSkills:[
    ['LLM','LLM Evaluation'],['Swift','SwiftUI'],['Machine Learning','Maximum Likelihood (ML)'],
    ['Machine Learning','TensorFlow (ML)'],['AWS','Amazon S3 (AWS)'],['SQL','PostgreSQL (SQL)'],
    ['C','Objective-C (C)'],['Salesforce (Administration)','Salesforce (Development)'],['Excel','Excel (Beginner)'],
    ['Machine Learning','TensorFlow (ML Library)'],['AWS','Amazon S3 (AWS Service)'],['Testing','Testing (QA)']
  ],
  masterOptions:[['BS','MS','PhD'],['B.S.','M.S.','Ph.D.'],["Master's Degree (or equivalent)"],['Master (M.S.)']],
  school:{value:'University of Wisconsin-Madison',
    queries:['University of Wisconsin-Madison','University of Wisconsin Madison','Wisconsin Madison'],
    match:'University of Wisconsin–Madison',ambiguous:['University of Wisconsin–Madison School of Medicine','University of Wisconsin–Madison Extension']}
};

export const fixtureUrls={
  greenhouse:'https://job-boards.greenhouse.io/meshjob-fixture/jobs/111',
  ashby:'https://jobs.ashbyhq.com/meshjob-fixture/13e1e478-6330-47c5-9fb0-d07889111cc2/application',
  lever:'https://jobs.lever.co/meshjob-fixture/13e1e478-6330-47c5-9fb0-d07889111cc2/apply',
  workable:'https://apply.workable.com/meshjob-fixture/j/1234567890/apply/',
  smartrecruiters:'https://jobs.smartrecruiters.com/oneclick-ui/company/MeshJobFixture/publication/13e1e478-6330-47c5-9fb0-d07889111cc2',
  workday:'https://meshjob-fixture.wd5.myworkdayjobs.com/Careers/job/Chicago/Coordinator_R123/apply',
  oracle:'https://fixture.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/123/apply',
  icims:'https://careers-meshjob.icims.com/jobs/1234/coordinator/job'
};
export const fakeProfile={autoConfirmAttestations:true,givenName:'Test',familyName:'Applicant',fullName:'Test Applicant',preferredName:'Tester',
  email:'test.applicant@example.net',phone:'312-555-0147',phoneType:'Mobile',phoneCountry:'+1',
  address1:'100 Fixture Avenue',address2:'Unit 2',city:'Chicago',region:'Illinois',postal:'60601',country:'United States',
  linkedin:'https://www.linkedin.com/in/fixture-applicant-example',github:'https://github.com/fixture-applicant-example',
  website:'https://example.com/fixture',currentEmployer:'Fixture Engineering',currentTitle:'Test Engineer',summary:'Software testing and quality engineering.',skills:['Python','SQL'],
  experience:[{employer:'Fixture Engineering',title:'Test Engineer',location:'Chicago, IL',description:'Testing example systems.',start:'2020-03',current:true},
    {employer:'Sample Lab',title:'Test Technician',location:'Chicago, IL',description:'Reviewed sample data.',start:'2018-06',end:'2020-02',current:false}],
  education:[{school:'Stanford University',degree:'Bachelor of Science',field:'Computer Science',gpa:'3.5',start:'2014-09',end:'2018-05',current:false}]};
const answers={
  authorization:['Are you legally authorized to work in the United States?','Yes'],
  sponsorship:['Will you now or in the future require employer sponsorship in the United States?','No'],
  gender:['What is your gender?','Prefer not to answer'],race:['How would you identify your race?','Asian'],
  hispanic:['Are you Hispanic or Latino?','No'],disability:['Do you have a disability?','Prefer not to answer'],
  veteran:['Are you a veteran?','No'],pronouns:['What are your pronouns?','They/them'],
  orientation:['How would you describe your sexual orientation? (Mark all that apply)','Prefer not to answer'],
  lgbtq:['Do you identify as LGBTQ+?','Prefer not to answer'],
  citizenship:['Citizenships and nationalities','United States'],
  authorizationBasis:['United States: Authorization basis','U.S. citizen'],
  visa:['United States: Work permit or visa type','None needed (citizen or permanent resident)'],
  relocation:['Are you open to relocation?','Yes'],salary:['What are your salary expectations?','100000'],
  startDate:['When are you available to start full-time work?','2032-09-15'],
  source:['How did you hear about us?','LinkedIn'],years:['Years of professional experience','6'],
  age:['Are you at least 18 years of age?','Yes'],
  legalWorkingAge:['Are you of legal age to work in the United States?','Yes'],
  workDocuments:['Can you provide documentation of your identity and right to work in the United States?','Yes'],
  backgroundCheck:['Are you willing to undergo a background check?','Yes'],
  adobeRelocation:['Are you able to work on a daily basis in the work location listed for this position? If not, are you willing to relocate at your own expense to accept a position with Adobe?','Yes'],
  workdaySystem:['In your current job, do you use or work on the Workday system?','No'],
  workdayFiling:['Do you now or in the future require any immigration filing or visa sponsorship to maintain work authorization, including sponsorship by Workday, renewal/extension of open work permit, permanent residency, etc.?','No'],
  usGovernment:['Are you a current or former employee of the United States government?','No'],
  defenseDepartment:['Are you a current employee of the US Department of Defense (DOD) or were you an employee of the US Department of Defense (DOD) on or after January 28, 2008?','No'],
  recentGovernment:['Are you a current Federal, State or Local Government employee; including military (other than the DOD) or have you at any time in the past 5 years been an employee of one of these entities?','No']
};
export const fakeAnswers=[
  ...Object.values(answers).map(([question,value])=>({question,questionKey:question,value,verified:true,type:'any',scope:'global'})),
  ...questionnaireAnswers.map(([context,question,value])=>({question,questionKey:question,value,verified:true,type:'any',scope:'company',context}))
];
export const fakeJob={title:'Test Engineer',company:'Fixture Engineering Jobs',location:'Chicago, IL',countries:['United States'],source:'LinkedIn'};
export const signedInWorkdayInformation=[
  ['Country / Territory','Country / Territory Phone Code','India'],
  ['Country/Region','Country/Region Phone Code','China'],
  ['Country','Country Phone Code','United States']
].map(([country,dial,countryOfJob])=>({
  job:{provider:'workday',countries:[countryOfJob]},
  fields:[
    {id:'country',name:'country',type:'combobox',label:country,display:'United States of America',value:'bc33aa3152ec42d4995f4791a106ed09'},
    {id:'state',name:'countryRegion',type:'combobox',label:'State',display:'Illinois',value:'d8bb292ed9fe44a2899a990ad569538c'},
    {id:'phone-type',name:'phoneType',type:'combobox',label:'Phone Device Type',display:'Mobile',value:'dc8bf79476611087d61e8daac308700c'},
    {id:'dial',name:'phoneNumber--countryPhoneCode',type:'prompt',label:dial,display:'United States of America (+1)',value:''}
  ]
}));
export const groupedWorkdaySources={
  field:{id:'source--source',label:'How Did You Hear About Us?',type:'prompt',options:[]},
  categories:{
    'Job Boards':['Job Board','Indeed.com'],
    'Social Media':['Social Media','Linked In','Facebook'],
    'Website':['Company website']
  }
};
export const smartRecruitersOneClickHtml=`<!doctype html><h1>Engineer</h1>
  <spl-wrapper style="display:contents"><template shadowrootmode="open">
    <form><spl-form-field required style="display:contents">
      <span slot="label">First name</span><spl-input style="display:block"></spl-input>
    </spl-form-field><spl-input label="Email" required style="display:block"></spl-input>
    <button type="submit">Submit application</button></form>
  </template></spl-wrapper>
  <script>
    const root=document.querySelector('spl-wrapper').shadowRoot;
    window.submissions=0;
    root.querySelector('form').addEventListener('submit',event=>{event.preventDefault();window.submissions++;});
    window.mountOneClick=()=>{
      root.querySelector('spl-form-field spl-input').attachShadow({mode:'open'}).innerHTML='<input id="first">';
      root.querySelector('spl-input[label]').attachShadow({mode:'open'}).innerHTML='<input id="email" type="email">';
    };
  </script>`;
function mountSmartRecruitersHistory() {
  const render=(host,html)=>Object.assign(host.attachShadow({mode:'open'}),{innerHTML:html});
  const append=(root,tag,attrs={})=>{
    const node=document.createElement(tag);
    for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    root.append(node);
    return node;
  };
  let nextId=0;
  const summary=document.querySelector('[data-test="validation-summary"]');
  const check=checks=>{
    summary.replaceChildren(...checks.filter(([valid])=>!valid).map(([,message])=>{
      const item=document.createElement('li');
      item.textContent=message;
      return item;
    }));
    return !summary.children.length;
  };
  const autocomplete=(root,test,label,{options=[],custom=false,required=false}={})=>{
    const host=append(root,'spl-autocomplete',{'data-test':test,label});
    if(custom) host.setAttribute('allowcustomvalues','');
    const id='fixture-menu-'+(++nextId);
    const shadow=render(host,'<spl-input></spl-input><div slot="menu" id="'+id+'" role="listbox" hidden></div>');
    const list=shadow.getElementById(id);
    const input=render(shadow.querySelector('spl-input'),'<input role="combobox" aria-controls="'+id+'" aria-autocomplete="'+
      (custom?'both':'list')+'" aria-label="'+label+'" aria-required="'+required+'">').querySelector('input');
    let timer;
    input.addEventListener('input',()=>{
      clearTimeout(timer);
      host.removeAttribute('value');
      list.hidden=true;
      const typed=input.value.trim();
      const query=typed.toLowerCase().replace(/\s+/g,' ');
      timer=setTimeout(()=>{
        list.replaceChildren();
        const matches=options.filter(([name])=>query&&name.toLowerCase().replace(/\s+/g,' ').startsWith(query));
        if(custom&&typed) matches.unshift([typed,'#spl-custom-option']);
        for(const [name,value=name,disabled=false] of matches) {
          const option=append(list,'spl-select-option',{value});
          append(option,'spl-truncate').textContent=name;
          if(value==='#spl-custom-option') append(option,'div',{class:'c-spl-autocomplete-default-option'}).textContent=name;
          const item=render(option,'<spl-dropdown-item><slot></slot></spl-dropdown-item>').firstElementChild;
          const target=render(item,'<div class="c-spl-dropdown-item" role="option" aria-disabled="'+disabled+
            '" aria-selected="false"><slot></slot></div>').firstElementChild;
          target.addEventListener('click',()=>{
            if(disabled) return;
            input.value=name;
            host.setAttribute('value',value==='#spl-custom-option'?typed:value);
            list.hidden=true;
          });
        }
        list.hidden=!list.children.length;
      },35);
    });
    input.addEventListener('blur',()=>{
      clearTimeout(timer);
      list.hidden=true;
    });
    return ()=>host.getAttribute('value')??'';
  };
  const button=(root,test,label,action)=>{
    const wrap=append(root,'oc-button',{'data-test':test});
    const host=append(wrap,'spl-button',{'aria-label':label});
    render(host,'<button type="button">'+label+'</button>').firstElementChild.addEventListener('click',action);
    return wrap;
  };
  const date=(form,test,label)=>{
    const wrap=append(form,'oc-datepicker',{'data-test':test});
    const field=append(wrap,'spl-date-field',{type:'month-year'});
    const picker=render(field,'<spl-date-picker allowinput></spl-date-picker>').firstElementChild;
    const shadow=render(picker,`<input data-input aria-controls="calendar" aria-label="${label}">
      <div role="dialog" id="calendar" hidden><input class="cur-year" type="number" aria-label="Year" value="2025">
      <span class="flatpickr-prev-month" role="button" aria-label="Previous year">‹</span>
      <span class="flatpickr-next-month" role="button" aria-label="Next year">›</span><div role="grid"></div></div>`);
    const input=shadow.querySelector('[data-input]');
    const calendar=shadow.getElementById('calendar'), year=calendar.querySelector('input');
    const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    let selected='';
    input.addEventListener('click',()=>{calendar.hidden=false;});
    input.addEventListener('blur',()=>{input.value=selected;});
    calendar.querySelector('.flatpickr-prev-month').addEventListener('click',()=>year.stepDown());
    calendar.querySelector('.flatpickr-next-month').addEventListener('click',()=>year.stepUp());
    for(const [index,month] of months.entries()) {
      const cell=append(calendar.querySelector('[role="grid"]'),'span',{role:'gridcell'});
      cell.textContent=month;
      cell.addEventListener('click',()=>{
        input.value=selected=year.value+'-'+String(index+1).padStart(2,'0');
        calendar.hidden=true;
      });
    }
    return ()=>selected;
  };
  const personal=document.querySelector('form');
  for(const dropzone of personal.querySelectorAll('spl-dropzone')) {
    const parser=dropzone.hasAttribute('hidefilelist');
    const id='spl-dropzone-file-input-'+(parser?2:1);
    const shadow=render(dropzone,`<div><label for="${id}">Choose a file or drop it here</label>
      <input type="file" id="${id}" accept="${parser?'.doc, .pdf':'.doc, .docx, .pdf'}" hidden></div>
      ${parser?'':'10MB size limit<ul class="c-spl-file-list"></ul>'}`);
    if(parser) continue;
    const input=shadow.getElementById(id);
    input.addEventListener('change',()=>{
      const list=shadow.querySelector('.c-spl-file-list');
      list.replaceChildren();
      for(const file of input.files) append(list,'li').textContent=file.name;
      input.value='';
    });
  }
  const resume=()=>personal.querySelector('[data-test="resume-upload"]').shadowRoot.querySelector('.c-spl-file-list li')?.textContent;
  const cities=[['Chicago, Colorado, United States'],['Chicago, Illinois, United States','disabled-chicago-il',true],
    ['Chicago, Illinois, United States','chicago-il']];
  const city=autocomplete(personal,'location-autocomplete','City',{options:cities,required:true});
  const phone=append(personal,'spl-phone-field');
  const country=render(phone,'<spl-select value="CA"></spl-select>').firstElementChild;
  const phoneRoot=render(country,`<button type="button" role="combobox" aria-label="Country code"
    aria-controls="phone-menu" aria-expanded="false"></button><div id="phone-menu" role="listbox" hidden>
    <slot></slot></div>`);
  const trigger=phoneRoot.querySelector('button'), menu=phoneRoot.getElementById('phone-menu');
  trigger.addEventListener('click',()=>{menu.hidden=false;trigger.setAttribute('aria-expanded','true');});
  for(const [code,label] of [['CA','Canada'],['US','United States']]) {
    const option=append(country,'spl-select-option',{value:code,label});
    option.textContent=label+' + 1';
    const item=render(option,'<spl-dropdown-item><slot></slot></spl-dropdown-item>').firstElementChild;
    render(item,'<div role="option"><slot></slot></div>').firstElementChild.addEventListener('click',()=>{
      country.setAttribute('value',code);
      menu.hidden=true;
      trigger.setAttribute('aria-expanded','false');
    });
  }
  const email=()=>document.querySelector('#email').value;
  const confirm=()=>document.querySelector('#confirm-email-input').value;
  const state=window.smartHistoryFixture={added:{experience:0,education:0},saved:{experience:[],education:[]},cancelled:0,submissions:0,
    contact:()=>({city:city(),country:country.getAttribute('value'),confirm:confirm()})};
  personal.addEventListener('submit',event=>{event.preventDefault();state.submissions++;});
  for(const kind of ['experience','education']) {
    const section=document.querySelector('oc-'+kind);
    const experience=kind==='experience';
    const card=(entry,values)=>{
      entry.replaceChildren();
      for(const key of experience?['title','employer']:['school']) {
        append(entry,'spl-typography-body').textContent=values[key];
      }
    };
    const imported=experience?{title:'Imported Engineer',employer:'Imported Studio'}:{school:'Imported College'};
    card(append(section,'oc-'+kind+'-entry'),imported);
    state.saved[kind].push(imported);
    const open=()=>{
      if(section.querySelector('oc-'+kind+'-edit-form')) throw new Error('Another editor is already open.');
      const entry=append(section,'oc-'+kind+'-entry');
      const form=append(entry,'oc-'+kind+'-edit-form');
      const combo=(test,label,options=[],custom=true)=>autocomplete(form,test,label,{options,custom,required:custom});
      const field=(test,label,host,tag='input')=>{
        const wrapper=append(form,'div',{'data-test':kind+'-'+test});
        const node=render(append(wrapper,host),tag==='textarea'?'<textarea></textarea>':'<input>').firstElementChild;
        node.setAttribute('aria-label',label);
        return ()=>node.value;
      };
      const fields=experience?{
        title:combo('job-title-autocomplete','Title',[['TEST  ENGINEER','TEST ENGINEER']]),
        employer:combo('company-autocomplete','Company',[['Fixture Engineering']]),
        location:combo('location-autocomplete','Office location',cities,false),
        description:field('description','Description','spl-textarea','textarea')
      }:{
        school:combo('institution-autocomplete','Institution',[['Fixture University']]),
        field:field('major','Major','spl-input'),
        degree:field('degree','Degree','spl-input')
      };
      const current=append(form,'oc-checkbox',{'data-test':kind+'-current'});
      const checkbox=render(append(current,'spl-checkbox'),'<input type="checkbox" id="" aria-labelledby="-label">').firstElementChild;
      fields.start=date(form,kind+'-date-from','From');
      fields.end=date(form,kind+'-date-to','To');
      fields.current=()=>checkbox.checked;
      button(form,kind+'-cancel','Cancel adding '+kind+' entry',()=>{state.cancelled++;entry.remove();});
      button(form,kind+'-save','Save '+kind+' entry',()=>{
        const values=Object.fromEntries(Object.entries(fields).map(([key,read])=>[key,read()]));
        const required=experience?[[values.title,'Title is required'],[values.employer,'Company is required'],
          [!values.description.includes(';'),'This field cannot contain following characters: ;']]:
          [[values.school,'Please provide institution']];
        if(!check([[city(),'City is required'],[country.getAttribute('value')==='US','Select the US country code'],
          [email()&&email()===confirm(),'Confirm your email'],[resume(),'Please attach your resume to complete this application'],...required,
          [!experience||values.start,'From is required'],[!experience||values.current||values.end,'To is required']])) return;
        setTimeout(()=>{card(entry,values);state.saved[kind].push(values);},45);
      });
    };
    button(section,'add-'+kind,'Add '+kind+' entry',()=>{
      state.added[kind]++;
      setTimeout(open,45);
    });
    if(experience) open();
  }
}
export const smartRecruitersHistoryHtml=`<!doctype html><h1>Engineer</h1>
  <style>oc-apply-with-resume,oc-resume-upload,spl-dropzone,oc-experience,oc-education,oc-experience-entry,oc-education-entry,oc-button,
    oc-experience-edit-form,oc-education-edit-form,spl-autocomplete,spl-select-option{display:block}
    [role="gridcell"]{margin:3px}</style>
  <form><oc-apply-with-resume><spl-form-field>
    <spl-dropzone data-test="apply-with-resume-container" hidefilelist label=""></spl-dropzone>
    </spl-form-field></oc-apply-with-resume>
    <label>Email <input type="email" id="email" required></label>
    <label>Confirm your email <input type="email" id="confirm-email-input" required></label>
    <oc-experience></oc-experience><oc-education></oc-education>
    <oc-resume-upload><spl-typography-title data-test="section-title">Resume *</spl-typography-title><spl-form-field>
      <spl-dropzone data-test="resume-upload" label="" browselabel="" enablefiledeletions></spl-dropzone>
    </spl-form-field></oc-resume-upload>
    <ul data-test="validation-summary"></ul><button type="submit">Submit application</button>
  </form><script>(${mountSmartRecruitersHistory})();</script>`;

export const smartRecruitersScreeningLabels={
  authorization:'Are you legally authorized to work in the location of this job?',
  sponsorship:'Will you now or in the future require employer sponsorship?',
  age:'Are you 18 years of age or older?',
  related:'Are you related to a current Fixture Engineering employee?',
  noncompete:'Are you currently bound by a non-compete agreement?',
  conflict:'Are you an owner, investor, or affiliated with a company doing business with Fixture Engineering?',
  hispanic:'Are you Hispanic or Latino?',
  veteran:'Are you a protected veteran?',
  disability:'Do you have a disability?',
  referral:'If you were referred, who referred you?',
  consent:'You declare that you have read and understand the privacy notice of Fixture Engineering.'
};
// SmartRecruiters Wabtec page 2 race menu.
export const smartRecruitersRaceEntries=[[1,'American Indian or Alaska Native'],[2,'Asian'],[0,'Black or African American'],
  [3,'Hispanic or Latino'],[7,'Native Hawaiian or Other Pacific Islander'],[5,'Two or More Races'],[6,'Prefer not to answer']];
export const smartRecruitersScreeningHtml=`<!doctype html><h1>Engineer</h1>
  <style>spl-radio-group,spl-radio,spl-input,spl-checkbox,spl-autocomplete,spl-select-option{display:block}</style>
  <oc-screening-questions><h2>Preliminary questions</h2><oc-screening-questions-form><spl-form id="question-form-1">
    ${Object.entries(smartRecruitersScreeningLabels).slice(0,-2).map(([key,label])=>{
      const options=key==='disability'?['Yes, I have a disability, or have had one in the past.',
        'No, I do not have a disability and have not had one in the past.','I do not want to answer.']:
        key==='veteran'?['Yes','No','Prefer not to answer']:['Yes','No'];
      const slot=key==='related'?'label':'label-content';
      const attribute=key==='noncompete'?` label="${label}"`:'';
      const slotted=attribute?'':`<span slot="${slot}">${label}</span>`;
      return `<spl-radio-group id="${key}" required value=""${attribute}>${slotted}
        ${options.map((option,index)=>`<spl-radio role="radio" label="${option}" value="${[1,0,9][index]}" aria-checked="false"
          tabindex="${index?-1:0}">${option}</spl-radio>`).join('')}</spl-radio-group>`;
    }).join('')}
    <spl-input data-spl-field id="question_referral" maxlength="200"><span slot="label-content">${smartRecruitersScreeningLabels.referral}</span></spl-input>
    <spl-form-field label="Gender, Race and Ethnicity"></spl-form-field>
    <spl-autocomplete data-test="question-eeo-gender-select" aria-label="Select Gender" placeholder="Gender" required minquerylength="0"></spl-autocomplete>
    <spl-autocomplete data-test="question-eeo-ethnicity-select" aria-label="Select Race/Ethnicity" placeholder="Race/Ethnicity" required minquerylength="0"></spl-autocomplete>
  </spl-form></oc-screening-questions-form></oc-screening-questions>
  <oc-consent><spl-checkbox data-test="consent-box" id="spl-form-element_51" required>
    <span slot="label-content">${smartRecruitersScreeningLabels.consent}</span>
  </spl-checkbox></oc-consent>
  <oc-button data-test="footer-submit"><button type="button">Submit application</button></oc-button>
  <script>
    window.submitClicks=0;
    document.querySelector('[data-test="footer-submit"]').onclick=()=>window.submitClicks++;
    const mount=(host,html)=>Object.assign(host.attachShadow({mode:'open'}),{innerHTML:html});
    const label=(host,id=host.id+'-label')=>'<label slot="label" id="'+id+'" for="'+host.id+'">'+
      '<spl-typography-label><slot name="label-content"></slot></spl-typography-label></label>';
    for(const group of document.querySelectorAll('spl-radio-group')) {
      const id=group.id==='authorization'?'authorization-title':group.id+'-label';
      mount(group,(group.id==='related'?'<slot name="label"></slot>':label(group,id))+
        '<fieldset role="radiogroup" aria-labelledby="'+id+'" aria-required="true"><slot></slot></fieldset>');
      const radios=[...group.querySelectorAll('spl-radio')];
      for(const radio of radios) radio.addEventListener('click',()=>setTimeout(()=>{
        radios.forEach(option=>option.setAttribute('aria-checked',String(option===radio)));
        group.setAttribute('value',radio.getAttribute('value'));
      },40));
    }
    for(const host of document.querySelectorAll('#question_referral,[data-test="consent-box"]')) {
      const checkbox=host.matches('spl-checkbox');
      const root=mount(host,label(host)+'<input id="'+host.id+'" '+(checkbox?
        'type="checkbox" aria-labelledby="'+host.id+'-label" required':'maxlength="200"')+'>');
      mount(root.querySelector('spl-typography-label'),'<span><slot></slot></span>');
    }
    for(const host of document.querySelectorAll('spl-autocomplete')) {
      const race=host.dataset.test.includes('ethnicity');
      const entries=race?${JSON.stringify(smartRecruitersRaceEntries)}:
        [[0,'Male'],[1,'Female'],[2,'Prefer not to answer']];
      const root=mount(host,'<spl-input></spl-input><div slot="menu" id="suggestions" role="listbox" hidden></div>');
      const input=mount(root.firstElementChild,'<input role="combobox" aria-controls="suggestions" placeholder="'+host.getAttribute('placeholder')+'">').firstElementChild;
      const list=root.getElementById('suggestions');
      const show=()=>{list.hidden=false;};
      if(race) input.addEventListener('focus',show);
      input.addEventListener('input',()=>{
        for(const option of list.children) option.hidden=!option.textContent.toLowerCase().startsWith(input.value.toLowerCase());
        show();
      });
      for(const [value,name] of entries) {
        const option=document.createElement('spl-select-option');
        option.setAttribute('value',value);
        option.textContent=name;
        list.append(option);
        option.onclick=()=>{
          host.setAttribute('value',value);
          input.value=name;
          list.hidden=true;
        };
      }
    }
  </script>`;

export const fakeResume={name:'test-applicant.pdf',mime:'application/pdf',data:(()=>{
  const stream='BT /F1 12 Tf 12 100 Td (Test Applicant) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
  let pdf='%PDF-1.4\n';
  const offsets=objects.map((object,index)=>{const offset=pdf.length;pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n';return offset;});
  const xref=pdf.length;
  return Buffer.from(pdf+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n').toString('base64');
})()};
const yesNo=['Yes','No'];
export const greenhouseCompany='Example Systems';
export const greenhouseQuestions=[
  {key:'currentLocation',label:'Where are you currently located? (city, state)',type:'text',expected:'Chicago, IL'},
  {key:'address1',label:'Legal Address',type:'text',expected:'100 Fixture Avenue, Unit 2, Chicago Illinois 60601, United States'},
  {key:'sponsorship',label:'Do you now or will you in the future require sponsorship to work in the United States? (e.g. H-1B, H-1B1, TN, E-3, F-1 CPT, F-1 OPT/STEM OPT, H-4, J-2, or other visa type)',type:'combobox',options:yesNo,expected:'No'},
  {key:'formerEmployee',label:'Are you a former '+greenhouseCompany+' employee?',type:'combobox',options:yesNo,expected:'No'},
  {key:'employmentHistory',label:'Are you now or have you ever been employed by '+greenhouseCompany+'?',type:'combobox',options:yesNo,expected:'No'},
  {key:'citizenship',label:'Are you a U.S. citizen or national, U.S. lawful permanent resident, refugee (as defined under 8 U.S.C. § 1157), or asylee (as defined under 8 U.S.C. § 1158)?',type:'combobox',options:yesNo,expected:'Yes'},
  {key:'citizenshipFollowup',label:"If no, please identify your most recent country of citizenship or permanent residency. If yes, select 'N/A'.",type:'combobox',options:['Canada','United States','N/A'],expected:'N/A'},
  {key:'none',label:'Are you open to working 3 days from one of our office hubs in NY, NJ, CA, WA?',type:'combobox',options:yesNo,expected:''},
  {key:'none',label:'Are you comfortable interviewing for the salary outlined in the job description?',type:'combobox',options:yesNo,expected:''}
];
const workableAuthorization='Are you eligible to work in the country you are applying?';
export const workableAuthorizationField={key:'authorization',label:workableAuthorization,type:'radio',prefixedRadio:true,
  options:[workableAuthorization.toUpperCase()+' YES',workableAuthorization+' NO'],expected:'Yes'};
const core=[
  ['givenName','First name','Given name','What is your legal first name?'],
  ['familyName','Last name','Surname','Please enter your family name'],
  ['fullName','Full name','Applicant name','What is your full legal name?'],
  ['preferredName','Preferred name','Name you go by','What name should we call you?'],
  ['email','Email address','E-mail Address (personal)','Where can we email you?','email'],
  ['phone','Phone number','Best contact number','What is the best phone number to reach you at?','tel'],
  ['phoneType','Phone device type','Type of phone','Phone number type','select',['Home','Mobile','Work']],
  ['phoneCountry','Phone country code','Dialling code','International calling code','select',['+44','+1']],
  ['address1','Street address','Address line 1','Street address line 1'],
  ['address2','Address line 2','Apartment or suite','Address line 2 (optional)'],
  ['city','City','Town / City','City or town'],
  ['region','State / Province','State or province','State or region','select',['Indiana','Illinois']],
  ['postal','Zip / Postal code','ZIP code','Postal / ZIP code'],
  ['country','Country','Country of residence','Country / Region','combo',['Canada','United States']],
  ['linkedin','LinkedIn URL','LinkedIn profile link','Please provide a link to your LinkedIn profile','url'],
  ['github','GitHub URL','GitHub link','Please share a URL to your GitHub profile','url'],
  ['website','Portfolio URL','Personal website','Please share a link to your portfolio','url'],
  ['currentEmployer','Current employer','Current company','Who is your current employer?'],
  ['currentTitle','Current job title','Current position','What is your current job title?'],
  ['resume','Resume','Curriculum Vitae','Upload your résumé','file'],
  ['skills','Skills','Skills','Please list your skills','textarea'],
  ['authorization','Are you legally authorized to work in the United States?','Do you have permission to work in the US?',
    'For purposes of employment eligibility, please confirm: are you legally permitted to work in the United States for this position?','radio',yesNo],
  ['sponsorship','Will you now or in the future require visa sponsorship?','Will you need employer sponsorship for an employment visa?',
    'We ask all applicants this question. Will you at any time require this company to sponsor an employment visa in the United States to take up or continue this role?','radio',yesNo],
  ['relocation','Are you willing to relocate?','Open to relocation','If selected for this position, would you be willing to relocate to the location where the role is based?','radio',yesNo],
  ['salary','Desired compensation','Please provide your target annual base salary in USD',
    'To help our recruiting team understand alignment with your goals for this opportunity, please indicate your expected annual base salary in USD','number'],
  ['startDate','Earliest start date','When could you start this role?','If offered this position, what is your earliest available start date?','date'],
  ['source','Application source','Where did you first learn about this job?','Please tell us how you first heard about this employment opportunity','combo',['Company website','LinkedIn']],
  ['gender','Gender identity','Please select your gender identity','For voluntary reporting, please indicate the gender identity with which you most closely identify','select',['Woman','Non-binary','Prefer not to answer']],
  ['race','Race / Ethnicity','Please select your race','For voluntary reporting, please indicate the race or ethnicity with which you most closely identify','select',['White','Asian','Prefer not to answer']],
  ['disability','Disability status','Do you have a disability?','Voluntary self-identification of disability status','select',['Yes','No','Prefer not to answer']],
  ['veteran','Veteran status','Are you a protected veteran?','Please indicate your protected veteran status','select',['I am a protected veteran','I am not a protected veteran','Prefer not to answer']],
  ['hispanic','Hispanic or Latino','Are you Hispanic/Latino?','Please indicate if you are of Hispanic or Latino descent','radio',yesNo],
  ['pronouns','Pronouns','What are your pronouns?','Please indicate your preferred pronouns','select',['She/her','They/them']],
  ['orientation','Sexual orientation','How would you describe your sexual orientation?','Please select your sexual orientation','select',['Heterosexual','Prefer not to answer']],
  ['lgbtq','LGBTQ+','Do you identify as LGBTQ+?','Do you identify as LGBTQ+?','select',['Yes','No','Prefer not to answer']],
  ['age','Are you at least 18 years of age?','Are you 18 years old or older?','When you apply are you at least eighteen years old?','radio',yesNo],
  ['years','Years of professional experience','Years of professional experience','How many years of professional experience do you have?','number'],
  ['education.school','School','College or university','Institution name'],
  ['education.degree','Degree','Degree earned','Type of degree','select',['High school','Bachelors','Masters']],
  ['education.field','Field of study','Major','Area of study'],
  ['education.gpa','GPA','Cumulative GPA','Overall GPA'],
  ['experience.employer','Employer','Company name','Organization name'],
  ['experience.title','Job title','Position','Role'],
  ['experience.location','Location','Location','Job location'],
  ['experience.description','Responsibilities','Role description','Description','textarea'],
  ['experience.start','Start date','From','Employment start date','month'],
  ['consent','I acknowledge the applicant privacy notice','I have read the applicant privacy policy',
    'I acknowledge that I have read and understood the applicant privacy statement','checkbox'],
  ['none','Tell us why you want this role','What interests you about this opportunity?','What makes you an exceptional candidate?','textarea']
];
const classes={greenhouse:'field',ashby:'ashby-application-form-field-entry',lever:'application-question',
  workable:'application-field',smartrecruiters:'spl-form-field',workday:'workday-field',oracle:'candidate-experience-form-field',icims:'iCIMS_Field'};
const escape=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
export const atsVariants=provider=>['greenhouse','lever','workable'].includes(provider)?[0,1,2,3]:[0,1,2];
const leverRace=['White (Not Hispanic or Latino) A person having origins in any of the original peoples of Europe',
  'Asian (Not Hispanic or Latino) A person having origins in any of the original peoples of the Far East, Southeast Asia, or the Indian Subcontinent'];
// Structured location control from Lever's application form.
export const leverLocationMarkup=`<label><div class="application-label">Current location</div>
  <div class="application-field"><input class="location-input" id="location-input" name="location" type="text" maxlength="100">
    <input id="selected-location" name="selectedLocation" type="hidden">
    <div class="dropdown-container" hidden><div class="dropdown-results"></div></div>
  </div></label>`;
export function installLeverLocation(doc,debounce=(callback)=>setTimeout(callback,500)) {
  const input=doc.querySelector('#location-input'), selected=doc.querySelector('#selected-location');
  const dropdown=doc.querySelector('.dropdown-container'), results=doc.querySelector('.dropdown-results');
  let locations=[];
  input.addEventListener('input',()=>{dropdown.hidden=false;});
  input.addEventListener('keydown',()=>debounce(()=>{
    locations=input.value==='Chicago, Illinois, United States'?[
      {name:'Chicago, Alabama, United States',id:'wrong-state'},
      {name:'Chicago, IL, Canada',id:'wrong-country'},
      {name:'Chicago, IL',id:'no-country'},
      {name:'Chicago, IL, USA',id:'correct'}
    ]:[];
    results.replaceChildren(...locations.map(({name},index)=>{
      const option=doc.createElement('div');
      option.className='dropdown-location';
      option.id='location-'+index;
      option.textContent=name;
      return option;
    }));
  }));
  input.addEventListener('blur',()=>{
    if(dropdown.hidden) return;
    dropdown.hidden=true;
    results.replaceChildren();
    input.value=selected.value='';
  });
  doc.addEventListener('mousedown',event=>{
    if(!event.target.matches('.dropdown-location')) return;
    dropdown.hidden=true;
    input.value=event.target.textContent;
    selected.value=JSON.stringify(locations[event.target.id.split('-')[1]]);
    results.replaceChildren();
  });
}
export const ashbySourceOptions=["I'm a user",'News article','Job board','Social media (LinkedIn, Instagram, X etc)',
  'In person event','Referral','I was reached out to','Other (please specify)'];
const liveFields={
  greenhouse:[
    {key:'gender',label:'I identify my gender as:',type:'combobox',options:['Woman','Man','Non-binary or third gender'],expected:''},
    {key:'race',label:'Race and Ethnicity',type:'combobox',options:['White','Asian (Not Hispanic or Latino)'],expected:'Asian'},
    {key:'race',label:'Race or Ethnicity (optional)',type:'combobox',options:['White','Asian'],expected:'Asian'},
    {key:'race',label:'I identify my race/ethnicity as (please mark all that apply):',type:'combobox',options:['White','Asian'],expected:'Asian'},
    {key:'race',label:'Race',type:'combobox',options:['White','Asian / Asian American','Prefer not to disclose'],expected:'Asian'},
    {key:'none',label:'Do you consent to Fixture Engineering processing your personal information under its Applicant Privacy Policy?',type:'combobox',options:['Consent','Decline'],expected:''},
    {key:'none',label:'Do you consent to us collecting your personal data under our Applicant Privacy Notice?',type:'checkbox',expected:''},
    {key:'orientation',label:'I identify my sexual orientation as:',type:'combobox',options:['Heterosexual','Prefer not to answer'],expected:'Prefer not to answer'},
    {key:'disability',label:'I have a disability:',type:'combobox',options:['Yes','No','Prefer not to answer'],expected:'Prefer not to answer'},
    {key:'lgbtq',label:'I consider myself a member of the LGBTQ+ community. (optional)',type:'combobox',options:['Yes','No','Prefer not to answer'],expected:'Prefer not to answer'},
    {id:'resume',key:'resume',label:'Resume/CV',type:'file',newGreenhouseUpload:true,expected:fakeResume.name},
    ...greenhouseQuestions,
    {key:'education.school',label:'School',type:'combobox',options:['Sample University','Other'],expected:fakeProfile.education[0].school,fallback:'Other'},
    {key:'currentLocation',label:'From where do you intend to work?',type:'text',expected:'Chicago, Illinois, United States'},
    {key:'source',label:'How did you hear about ElevenLabs?',type:'radio',options:ashbySourceOptions,expected:ashbySourceOptions[3]}
  ],
  lever:[
    {key:'currentLocation',label:'Current location',type:'text',options:['Chicago, Alabama, United States','Chicago, IL, USA'],expected:'Chicago, Illinois, United States',place:true},
    {key:'currentLocation',label:'Current location',type:'text',expected:'Chicago, Illinois, United States',legacyPlace:true},
    {key:'currentLocation',label:'Current location',type:'text',expected:'Chicago, Illinois, United States',id:'location-input',leverLocation:true},
    {key:'currentLocation',label:'What is your location?',type:'select',options:['Canada','United States'],expected:'United States'},
    {key:'gender',label:'Gender',type:'select',options:['Female','Male','Nonbinary'],expected:''},
    {key:'gender',label:'Gender',type:'select',options:['Male','Female','Decline to self-identify'],expected:'Prefer not to answer'},
    {key:'race',label:'Race',type:'radio',options:leverRace,expected:'Asian'},
    {key:'source',label:'How did you hear about us?',type:'radio',options:['Referral','Company Website','Job Board','Social Media','Other'],expected:'Job Board'},
    {key:'address1',label:'What is your full street address? (Street, City, State, Zip)',type:'text',expected:'100 Fixture Avenue, Unit 2, Chicago Illinois 60601'},
    {key:'currentLocation',label:'Current city and state of residence?',type:'text',expected:'Chicago, Illinois'},
    {key:'education.degree',label:'What is the highest level of education completed? Do not include degrees that are in progress or with a future graduation date.',type:'select',
      options:['High School','Associate','Bachelor','Master','Doctoral','Other'],expected:fakeProfile.education[0].degree}
  ],
  workable:[
    {key:'resume',label:'Resume Choose file',type:'file',expected:fakeResume.name},
    workableAuthorizationField,
    {key:'startDate',label:'Earliest Start Date',type:'text',expected:'2032-09-15',dateFormat:true},
    {key:'github',label:'Do you have an active GitHub profile, link it below.',type:'textarea',expected:fakeProfile.github},
    {key:'linkedin',label:'Please provide your LinkedIn profile URL, if available.',type:'text',expected:fakeProfile.linkedin},
    {key:'source',label:'Where did you originally hear about this role?',type:'text',expected:'LinkedIn'}
  ]
};
export function atsFixture(provider,variant) {
  const newGreenhouse=provider==='greenhouse'&&variant===3;
  const company=newGreenhouse?greenhouseCompany:fakeJob.company;
  const fields=core.map(([key,...columns],index)=>{
    const [a,b,c,widget='text',options=[]]=columns;
    const label=[a,b,c][variant%3];
    const group=key.includes('.')?{kind:key.split('.')[0],index:0}:null;
    // Every ATS varies its widgets independently of the wording.
    const custom=(variant+Object.keys(fixtureUrls).indexOf(provider))%3;
    const dateFormat=key==='startDate'&&variant===1&&['oracle','ashby','workable'].includes(provider);
    const type=dateFormat?'text':widget==='combo'?(custom===0?'select':'combobox'):widget==='radio'&&custom===2?'select':widget;
    const expected=group?fakeProfile[group.kind][0][key.split('.')[1]]:key==='resume'?fakeResume.name:
      key==='consent'?'Yes':key==='skills'?fakeProfile.skills.join(', '):answers[key]?.[1]??fakeProfile[key]??'';
    return {id:'f'+index,key,label,type,options,group,expected,custom,dateFormat};
  });
  if(variant===3) fields.push(...liveFields[provider].map((field,index)=>({id:'live-'+index,options:[],custom:null,...field})));
  const render=row=>{
    const {id,label,type,custom,options,key}=row, title=escape(label);
    const labelTag=custom===1?'<span id="'+id+'-label">'+title+'</span><span id="'+id+'-required">*</span>':
      '<label for="'+id+'" id="'+id+'-label">'+title+'</label>';
    const attrs=' id="'+id+'" aria-labelledby="'+id+'-label'+(custom===1?' '+id+'-required':'')+'"'+
      (row.name?' name="'+row.name+'"':'')+(row.legacyPlace?' class="pac-target-input" autocomplete="off"':'')+
      (key==='phone'&&variant===2?' pattern="[0-9]{10}"':'')+(row.dateFormat?' placeholder="MM/DD/YYYY" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}"':'');
    if(row.leverLocation) return '<div class="application-question">'+leverLocationMarkup+'</div>';
    if(row.newGreenhouseUpload) return '<div class="file-upload" id="resume-upload"><div id="resume-label">Resume/CV *</div>'+
      '<div id="attach-controls"><label for="resume">Attach</label><input type="file" id="resume" name="resume" '+
      'aria-labelledby="resume-label" accept=".pdf,.doc,.docx" required hidden><button type="button">Dropbox</button></div></div>';
    if(row.place) return '<div class="application-question">'+labelTag+'<input type="text" autocomplete="off"'+attrs+
      ' aria-autocomplete="list" aria-controls="'+id+'-suggestions"><div role="listbox" id="'+id+'-suggestions" hidden></div></div>';
    const control=type==='select'?'<select'+attrs+'><option value="">Choose</option>'+options.map((name,i)=>'<option value="'+(i+1)+'">'+escape(name)+'</option>').join('')+'</select>':
      type==='combobox'?(provider==='workday'?'<button type="button" aria-haspopup="listbox" aria-expanded="false"'+attrs+'>Choose</button>':
        '<div role="combobox" tabindex="0" aria-expanded="false"'+attrs+'>Choose</div>')+'<div role="listbox" id="'+id+'-choices" hidden>'+
        options.map(name=>'<div role="option" tabindex="-1">'+escape(name)+'</div>').join('')+'</div>':
      type==='textarea'?'<textarea'+attrs+'></textarea>':'<input type="'+type+'"'+attrs+(type==='file'?' accept=".pdf,.doc,.docx"':'')+'>';
    if(type==='radio') {
      if(provider==='ashby') return '<div class="'+classes[provider]+'" id="'+id+'"><div class="ashby-application-form-question-title">'+title+
        '</div><div class="ashby-application-form-input-yesno">'+options.map(name=>'<button type="button" aria-pressed="false">'+escape(name)+'</button>').join('')+'</div></div>';
      if(row.prefixedRadio) return '<div><div>'+title+'</div><div id="'+id+'">'+options.map(name=>
        // Live Workable shape (2026-12-04): the [role=radio] wrapper ignores clicks; its aria-hidden native radio drives the state.
        '<div data-fixture-radio role="radio" tabindex="0" aria-checked="false" aria-label="'+escape(name)+'"><label>'+
        '<input type="radio" tabindex="-1" aria-hidden="true" name="'+id+'-native" value="'+escape(name.split(' ').at(-1))+'">'+
        '<span>'+escape(name.split(' ').at(-1))+'</span></label></div>').join('')+'</div></div>';
      const controls=options.map(name=>{
        const [caption,definition]=name.split(/ (?=A person having origins)/);
        return '<label><input type="radio" name="'+id+'" value="'+escape(caption)+'">'+escape(caption)+
          (definition?' <small>'+escape(definition)+'</small>':'')+'</label>';
      }).join('');
      if(provider==='lever'&&custom===null) return '<div class="application-question" id="'+id+'"><div class="application-label">'+title+'</div>'+controls+'</div>';
      return '<fieldset id="'+id+'"><legend>'+title+'</legend>'+controls+'</fieldset>';
    }
    return '<div class="'+classes[provider]+'"'+(provider==='workday'?' data-automation-id="formField-'+key+'"':'')+'>'+labelTag+control+'</div>';
  };
  const group=kind=>'<fieldset '+(provider==='workday'?'data-automation-id="'+(kind==='experience'?'workExperience':'education')+'-1"':
    'aria-labelledby="'+kind+'-1-panel"')+'><legend id="'+kind+'-1-panel">'+kind+'</legend>'+fields.filter(row=>row.group?.kind===kind).map(render).join('')+'</fieldset>';
  const late=fields.find(row=>row.key==='years');
  const shadow=provider==='smartrecruiters'&&variant===2;
  const body='<!doctype html><html lang="en"><meta charset="utf-8"><title>Test Engineer</title>'+
    (provider==='workday'?'<header data-automation-id="header"><button data-automation-id="languageSelectorButton" aria-haspopup="listbox">English</button></header>':'')+
    '<main><h1>Test Engineer</h1>'+
    '<script type="application/ld+json">'+JSON.stringify({'@type':'JobPosting',title:fakeJob.title,hiringOrganization:{name:company},
      jobLocation:{address:{addressLocality:'Chicago',addressRegion:'IL',addressCountry:'US'}}})+'</script>'+
    (shadow?'<spl-wrapper style="display:block"><template shadowrootmode="open">':'')+
    '<form method="post" action="/fixture-submission">'+fields.filter(row=>!row.group&&row!==late).map(render).join('')+group('education')+group('experience')+
    '<label for="manual">Preferred name</label><input id="manual" value="Manual edit"><div id="late"></div><template>'+render(late)+'</template>'+
    '<button type="submit">Submit application</button></form>'+(shadow?'</template></spl-wrapper>':'')+'</main><script>'+
    "document.addEventListener('click',event=>{const node=event.composedPath()[0];const button=node.closest('.ashby-application-form-input-yesno > button');if(button){for(const sibling of button.parentElement.children) sibling.setAttribute('aria-pressed',String(sibling===button));}const box=node.closest('[role=combobox],[aria-haspopup=listbox]');if(box){const list=box.nextElementSibling;list.hidden=false;box.setAttribute('aria-controls',list.id);box.setAttribute('aria-expanded','true');}const option=node.closest('[role=option]');if(option){const list=option.parentElement,box=list.previousElementSibling;box.textContent=option.textContent;box.setAttribute('aria-expanded','false');option.setAttribute('aria-selected','true');list.hidden=true;}});"+
    "const root=document.querySelector('spl-wrapper')?.shadowRoot??document;root.querySelector('input[type=email]').addEventListener('change',()=>setTimeout(()=>root.querySelector('#late').append(root.querySelector('template').content),650),{once:true});"+
    (newGreenhouse?`document.getElementById('resume').addEventListener('change',event=>{
      const name=event.target.files[0]?.name;
      if(!name) return;
      const controls=document.getElementById('attach-controls');
      controls.innerHTML='<progress aria-label="Uploading resume"></progress>';
      setTimeout(()=>{
        const attachment=document.createElement('span');
        attachment.textContent=name;
        controls.replaceChildren(attachment);
      },700);
    });`:'')+
    (provider==='lever'&&variant===3?`(${installLeverLocation})(document);
    for(const input of document.querySelectorAll('input[aria-autocomplete=list],.pac-target-input')) {
      const legacy=input.matches('.pac-target-input');
      const list=legacy?document.body.appendChild(document.createElement('div')):input.nextElementSibling;
      if(legacy) list.className='pac-container';
      list.hidden=true;
      input.onblur=()=>{list.hidden=true;if(input.value==='Chicago') input.value='';};
      input.oninput=()=>{list.replaceChildren();if(input.value!=='Chicago') return;list.hidden=false;
        setTimeout(()=>{if(input.value!=='Chicago') return;
          for(const state of ['Alabama, United States','IL, USA']) {
            const option=document.createElement('div');
            if(legacy) { option.className='pac-item';option.innerHTML='<span>Chicago</span>'+state; }
            else { option.setAttribute('role','option');option.textContent='Chicago, '+state; }
            option.onclick=event=>{event.stopPropagation();input.value='Chicago, '+state;list.hidden=true;};
            list.append(option);
          }
        },600);
      };
    }`:'')+
    (provider==='lever'&&variant===3?`document.querySelector('form').addEventListener('input',event=>{
      if(event.target.type==='file') setTimeout(()=>document.getElementById('location-input').value='',80);
    });`:'')+
    (provider==='workable'&&variant===3?`for(const option of document.querySelectorAll('[data-fixture-radio]')) {
      option.querySelector('input').addEventListener('change',()=>{for(const arm of option.parentElement.children) arm.setAttribute('aria-checked',String(arm===option));});
    }
    document.querySelector('form').addEventListener('change',event=>{
      if(event.target.type==='file'&&document.querySelector('[placeholder="MM/DD/YYYY"]').value!=='09/15/2032')
        event.target.value='';
    });`:'')+
    '</script></html>';
  const url=newGreenhouse?new URL('/embed/job_app?for=meshjob-fixture&token=114',fixtureUrls.greenhouse).href:
    fixtureUrls[provider]+'?fixture='+variant;
  return {provider,variant,company,fields,body,url};
}

export const submitGuard=/\b(?:submit\w*|apply\w*|next|continue|send|sign|create|verify|log in|register)\b/i;
export function safetyScript(pattern) {
  if(location.protocol==='chrome-extension:') return;
  const deny=new RegExp(typeof pattern==='string'?pattern:pattern.navigation,'i');
  const final=new RegExp(pattern.final??'(?!)','i');
  const stop=event=>{event.preventDefault();event.stopImmediatePropagation();};
  addEventListener('submit',stop,true);
  for(const method of ['submit','requestSubmit']) Object.defineProperty(HTMLFormElement.prototype,method,{value:()=>{},writable:false,configurable:false});
  if('ServiceWorkerContainer' in window) Object.defineProperty(ServiceWorkerContainer.prototype,'register',{
    value:()=>Promise.reject(new Error('Service workers are disabled during autofill sampling.'))
  });
  const dangerous=node=>node&&(node.matches('[type=submit],[formaction],[data-automation-id^="bottom-navigation"]')||
    [node.innerText,node.value,node.title,node.getAttribute('aria-label'),node.getAttribute('data-automation-id'),node.id]
      .filter(Boolean).some(text=>{const words=text.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ');return deny.test(words)||final.test(words);}));
  const target=event=>event.composedPath().find(node=>node instanceof Element&&node.matches('a,button,[role=button],input[type=submit],input[type=button]'));
  for(const type of ['click','mousedown','mouseup','pointerdown','pointerup']) addEventListener(type,event=>{if(dangerous(target(event))) stop(event);},true);
  const click=HTMLElement.prototype.click;
  HTMLElement.prototype.click=function(){if(!dangerous(this.matches('[role=option],label,input[type=radio],input[type=checkbox]')?null:this)) click.call(this);};
  addEventListener('keydown',event=>{
    if(event.key!=='Enter') return;
    if(dangerous(target(event))) stop(event);
    else if(event.target instanceof HTMLInputElement) {
      // Let Workday's synthetic prompt search reach the input. Default actions and submit are still blocked.
      if(!event.isTrusted&&event.target.matches('[data-uxi-multiselect-id],[data-automation-id=searchBox]')&&
        event.target.closest('[data-automation-id=multiSelectContainer]')) event.preventDefault();
      else stop(event);
    }
  },true);
}
export function clientRead({rows,fixture,watch,workday,validate,siteCheck}) {
  const controls=[], validation=[];
  const tidy=text=>String(text??'').trim().replace(/\s+/g,' ');
  const visible=node=>node.getClientRects().length&&getComputedStyle(node).visibility==='visible';
  const fieldControls='input:not([type=hidden],[type=button],[type=submit],[type=reset]),select,textarea,'+
    '[role=combobox],[role=radio],[role=checkbox],[contenteditable=true]';
  const fieldContainer='[data-automation-id^="formField-"],.ashby-application-form-field-entry,.application-question,'+
    '.field,.form-group,.form-field,.input-row,.field-container,.field-wrapper,fieldset,[role=group],[role=radiogroup]';
  const errorSelector='[role=alert],[aria-live=assertive],[class*="error" i],[id$="-error"],'+
    '[data-automation-id="errorMessage"],[data-automation-id="inputAlert"]';
  const errorDescription=/\b(?:error|invalid|required|must|missing|incorrect|not valid|can[’']?t be blank)\b|^please (?:enter|select|choose|provide|upload|fill)\b/i;
  const fieldValidation=({nodes,owner},value,planned)=>{
    const anchor=nodes[0]??owner;
    // A Workday date shares its validation container across several inputs.
    owner??=anchor.closest('[data-automation-id^="formField-"]');
    // Stop before reaching a container shared by separate fields.
    for(let parent=anchor;!owner&&parent&&!parent.matches('form,section,main,body,html');parent=parent.parentElement) {
      if([...parent.querySelectorAll(fieldControls)].some(control=>
        !nodes.some(node=>node===control||node.contains(control)||control.contains(node)))) break;
      if(parent.matches(fieldContainer)||parent.querySelector(errorSelector)) owner=parent;
    }
    const related=[...new Set([...nodes,...(owner?[owner]:[])])];
    const ariaInvalid=related.some(node=>node.getAttribute('aria-invalid')==='true');
    const links=(node,attribute)=>(node.getAttribute(attribute)??'').split(/\s+/).filter(Boolean)
      .map(id=>node.getRootNode().getElementById(id)??document.getElementById(id)).filter(Boolean);
    const message=node=>tidy(node.textContent);
    const errors=[...related.flatMap(node=>[
      ...links(node,'aria-errormessage'),
      ...links(node,'aria-describedby').filter(target=>target.matches(errorSelector)||errorDescription.test(message(target)))
    ]),...owner?.querySelectorAll(errorSelector)??[]];
    const errorText=[...new Set(errors.filter(node=>visible(node)&&!node.closest('[aria-hidden=true]')&&
      !node.matches(fieldControls)&&!node.querySelector(fieldControls)).map(message)
      .filter(text=>text&&!/\bsuccessfully (?:uploaded|saved)\b/i.test(text)))].join(' ');
    const invalid=nodes.filter(node=>node.willValidate!==false&&node.validity?.valid===false);
    const requiredEmpty=Boolean(planned&&!value&&related.some(node=>
      !node.matches(':disabled,[aria-disabled=true]')&&(node.required||node.getAttribute('aria-required')==='true')));
    return {ariaInvalid,errorText,requiredEmpty,nativeValid:invalid.length===0,
      validationMessage:[...new Set(invalid.map(node=>tidy(node.validationMessage)).filter(Boolean))].join(' ')};
  };
  const read=(targets)=>{
    const roots=[document];
    for(const root of roots) for(const node of root.querySelectorAll('*')) if(node.shadowRoot) roots.push(node.shadowRoot);
    const get=key=>roots.map(root=>root.getElementById(key)).find(Boolean);
    const label=node=>tidy(node.getAttribute('aria-label')||
      node.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>get(id)?.innerText).join(' ')||
      [...node.labels??[]].map(label=>label.innerText).join(' '));
    const elements=roots.flatMap(root=>[...root.querySelectorAll('input,select,textarea,[role=combobox],[role=radio],[role=checkbox],[contenteditable=true],button')]);
    const workdayUpload='[data-automation-id="file-upload-input-ref"]';
    const oraclePills='ul[role="radiogroup"].cx-select-pills-container';
    const oracleUpload='.apply-flow-block--file-upload .file-upload-wrapper__section';
    const skillSection='[data-automation-id="skillsSection"],[data-automation-id="formField-skills"],[data-automation-id="skills"]';
    const mounted=node=>visible(node)||node.type==='file'&&([...node.labels??[]].some(visible)||
      node.matches(workdayUpload)&&node.parentElement&&visible(node.parentElement));
    const ofType=(node,type)=>type==='prompt'||type==='skill-picker'?
      node.type==='text'||node.type==='search':type==='select'?node.tagName==='SELECT':type==='textarea'?node.tagName==='TEXTAREA'||node.isContentEditable:
      type==='radio'?node.matches('input[type=radio],[role=radio],.ashby-application-form-input-yesno > button'):
        type==='checkboxes'?node.type==='checkbox':type==='combobox'?node.matches('[role=combobox],[aria-haspopup=listbox],input'):
          node.type===type||node.getAttribute('role')===type;
    const state=node=>node.checked||node.getAttribute('aria-checked')==='true'||node.getAttribute('aria-pressed')==='true';
    const types=new Map();
    return rows.map((row,index)=>{
      const track=(nodes,value,owner,blurNodes=nodes)=>{
        if(targets) targets[index]={nodes,owner,value,blurNodes};
        if(validate) validation[index]=fieldValidation({nodes,owner},value,!!row.expected);
        return value;
      };
      if(row.newGreenhouseUpload) {
        const attachment=get('attach-controls')?.querySelector('span');
        return track(attachment?[attachment]:[],attachment&&visible(attachment)?tidy(attachment.innerText):'');
      }
      if(!fixture&&row.oracle&&row.type==='radio'&&(row.oraclePills||!row.domId&&!row.name)) {
        const groups=roots.flatMap(root=>[...root.querySelectorAll(oraclePills)]).filter(group=>
          visible(group)&&tidy(group.getAttribute('aria-label')).replace(/\s*(?:[*✱]|\(required\))$/i,'')===row.label);
        if(groups.length===1) {
          const [group]=groups;
          const selected=group.querySelector(':scope > li > button[role="radio"][aria-checked="true"]');
          const owner=(targets||validate)?group.closest('.input-row')??group:undefined;
          return track(selected?[selected,group]:[group],tidy(selected?.querySelector('.cx-select-pill-name')?.textContent?.replace(/\u200b/g,'')),
            owner,selected?[selected]:[]);
        }
      }
      if(!types.has(row.type)) types.set(row.type,fixture?[]:elements.filter(node=>ofType(node,row.type)&&
        (!(watch||siteCheck)||mounted(node)||siteCheck&&node.type==='file')));
      const candidates=types.get(row.type);
      const named=candidates.filter(node=>row.name&&(node.name===row.name||node.id===row.name||node.dataset.automationId===row.name));
      let node=fixture?get(row.id):(row.domId&&candidates.find(node=>node.id===row.domId))||
        (named.length===1||row.type==='radio'?named[0]:null);
      if(!node&&!fixture) {
        const byLabel=candidates.filter(node=>label(node).replace(/\s*[*✱]\s*$/,'')===row.label);
        if(byLabel.length===1) node=byLabel[0];
      }
      if(!fixture&&row.oracle&&row.type==='file') {
        const direct=node?.closest(oracleUpload);
        const sections=direct?[direct]:row.key==='resume'?roots.flatMap(root=>[...root.querySelectorAll(oracleUpload)])
          .filter(section=>visible(section)&&section.querySelector('resume-upload-button')):[];
        if(sections.length===1) {
          const items=[...sections[0].querySelectorAll('attachment-preuploaded,.attachment-upload-button--saved,.attachment-upload-button--filled')];
          return track(node?[node]:[],row.expected&&items.some(item=>visible(item)&&
            item.innerText.split('\n').some(text=>tidy(text)===tidy(row.expected)))?row.expected:'',sections[0]);
        }
      }
      if(!node) return null;
      if(watch&&!fixture&&(row.key==='currentLocation'||row.critical&&row.type==='combobox'||
        workday&&['combobox','prompt','skill-picker'].includes(row.type))) {
        const known=controls[index];
        const ids=[node.getAttribute('aria-controls'),node.getAttribute('aria-owns')].filter(Boolean).join(' ').split(/\s+/);
        const popups=ids.filter(Boolean).map(get).filter(Boolean);
        const options=popups.flatMap(popup=>[...popup.querySelectorAll(row.oracle?'[role=option],[role=gridcell]':'[role=option]')]).filter(visible)
          .map(option=>tidy(option.textContent)).filter(Boolean).slice(0,60);
        controls[index]={role:node.getAttribute('role'),ariaAutocomplete:node.getAttribute('aria-autocomplete'),
          id:node.id||undefined,name:node.name||undefined,type:node.type||undefined,
          legacyPlaces:node.matches('.pac-target-input'),snapshotMissingOptions:node.hasAttribute('data-meshjob-snapshot-missing-options')||undefined,options:options.length>(known?.options.length??0)?options:known?.options??[]};
      }
      if(!fixture&&(row.type==='prompt'||row.type==='skill-picker')) {
        const widget=node.closest('[data-automation-id="multiSelectContainer"]');
        const root=row.type==='skill-picker'?(widget??node.closest(skillSection)):
          (node.closest('[data-automation-id^="formField-"]')??widget);
        const tokens=row.type==='skill-picker'?
          '[data-selected-skill],[data-automation-id="selectedItem"],[data-automation-id="selectedItemLabel"],[data-automation-id="selectedItemText"],[data-automation-id="multiSelectValue"]':
          '[data-automation-id="selectedItem"]';
        return track([node],[...new Set([...root?.querySelectorAll(tokens)??[]].map(item=>tidy(item.getAttribute('data-selected-skill')||
          item.querySelector('[data-automation-id="promptOption"]')?.getAttribute('data-automation-label')||
          item.querySelector('[data-automation-id="selectedItemLabel"]')?.textContent||item.textContent)).filter(Boolean))].join('; '));
      }
      if(row.type==='file') {
        if(!workday||!node.matches(workdayUpload)) return track([node],[...node.files??[]].map(file=>file.name).join('; '));
        const section=node.closest('[data-automation-id^="formField-"],[data-automation-id="resumeAttachments"],[data-automation-id="resumeSection"]')??
          node.closest('[data-automation-id="file-upload-drop-zone"]')?.parentElement;
        const names='[data-automation-id="fileName"],[data-automation-id="file-upload-file-name"],[data-automation-id="attachmentName"]';
        const items=[...section?.querySelectorAll('[data-automation-id="file-upload-item"]')??[]];
        return track([node],[...new Set((items.length?items:[...section?.querySelectorAll(names)??[]])
          .map(item=>tidy(item.querySelector(names)?.textContent??item.textContent)).filter(Boolean))].join('; '),section);
      }
      if(row.type==='select') return track([node],[...node.selectedOptions].filter(option=>option.value&&
        (option.index!==0||!/^(?:select|choose|please select|no selection|no answer)\b/i.test(tidy(option.textContent))))
        .map(option=>tidy(option.textContent)).join('; '));
      if(row.type==='radio'||row.type==='checkboxes') {
        const container=row.oracle&&row.type==='checkboxes'?node.closest('.input-row--radiogroup[role="group"]'):null;
        const groupOwner=container??node.closest('fieldset,[role=radiogroup],.application-question,.ashby-application-form-input-yesno')??
          (node.getAttribute('role')==='radio'?node.parentElement:null);
        const group=fixture?[...node.querySelectorAll('input,button,[role=radio]')]:row.type==='radio'&&named.length>1?named:
          [...groupOwner?.querySelectorAll('input,[role=radio],button')??[]]
            .filter(item=>ofType(item,row.type));
        const selected=group.filter(state);
        return track([...new Set([node,...group])],
          selected.map(option=>label(option)||tidy(option.innerText)||option.value).join('; '),undefined,selected);
      }
      if(row.type==='checkbox') return track([node],state(node)?'Yes':'');
      if(row.type==='combobox') {
        const popup=get(node.getAttribute('aria-controls'));
        const val=tidy(node.closest('.select__control')?.querySelector('.select__single-value')?.textContent||
          (workday&&node.tagName==='BUTTON'&&(node.getAttribute('aria-valuetext')||tidy(node.textContent)))||
          (row.oracle&&node.value)||popup?.querySelector('[aria-selected=true]')?.textContent||node.value||node.textContent);
        return track([node],/^(?:choose(?!\s+not\s+to\b)|select|please select)(?:\b|…)/i.test(val)?'':val);
      }
      return track([node],tidy(node.value??node.textContent));
    });
  };
  if(siteCheck) return (async()=>{
    const url=location.href, before=[];
    read(before);
    const filled=new Set(siteCheck.flatMap(index=>before[index]?.value?before[index].blurNodes:[]));
    for(const node of filled) {
      for(const type of ['blur','focusout']) node.dispatchEvent(new FocusEvent(type,{bubbles:type==='focusout',composed:true}));
    }
    await new Promise(resolve=>setTimeout(resolve,0));
    if(location.href!==url) return {validation:[]};
    const settled=[];
    read(settled);
    const forms=new Set(settled.flatMap(({nodes,owner})=>
      [...nodes,...(owner?[owner]:[])].map(node=>node.form??node.closest('form')).filter(Boolean)));
    const formValidity=[...forms].map(form=>form.checkValidity());
    const targets=[];
    read(targets);
    return {formValidity,validation:rows.map((row,index)=>{
      const target=targets[index];
      return target?{value:target.value,...fieldValidation(target,target.value,!!row.expected)}:null;
    })};
  })();
  if(!watch) return read();

  const url=location.href, baseline=read(), filesSelected=[];
  const observed=baseline.map((value,index)=>value!==null?index:-1).filter(index=>index>=0);
  const identity=observed.filter(index=>['givenName','familyName','fullName','email','resume'].includes(rows[index].key));
  const anchors=identity.length?identity:observed;
  let lastMounted, lostAt, timer;
  const sample=()=>{
    const values=location.href===url?read():[];
    const mounted=anchors.some(index=>values[index]!=null);
    const at=Date.now();
    if(!mounted) lostAt??=at;
    else lastMounted=values.some((value,index)=>value!==null&&value!==baseline[index])?{values,at}:undefined;
    return {mounted,values,at};
  };
  const onEdit=event=>{
    const node=event.composedPath()[0];
    if(event.type==='change'&&node instanceof HTMLInputElement&&node.type==='file'&&node.files.length) {
      filesSelected.push(...[...node.files].map(file=>file.name));
    }
    // Capture inputs before the site's handlers can replace the form.
    if(node instanceof Element&&node.matches('input,select,textarea,[contenteditable=true]')) sample();
  };
  const observer=new MutationObserver(()=>{
    timer??=setTimeout(()=>{timer=undefined;sample();},0);
  });
  observer.observe(document,{childList:true,subtree:true,attributes:true,characterData:true});
  for(const type of ['input','change']) addEventListener(type,onEdit,true);
  globalThis.meshJobAutofillReadback=()=>{
    observer.disconnect();
    clearTimeout(timer);
    for(const type of ['input','change']) removeEventListener(type,onEdit,true);
    delete globalThis.meshJobAutofillReadback;
    const current=sample();
    const selected=current.mounted?current:lastMounted;
    return {values:selected?.values??[],baseline,filesSelected,controls,validation:validate?validation:undefined,source:current.mounted?'mounted':lastMounted?'before form loss':'unavailable',
      capturedAt:selected?.at,firstMissingAt:lostAt,observedFields:observed.length};
  };
}

export function fixtureValue(row,value) {
  if(row.prefixedRadio) return /(?:^|\s)(yes|no)$/i.exec(value??'')?.[1].toLowerCase()??'';
  if(row.key==='phone') return value?.replace(/\D/g,'')??'';
  if(row.key==='veteran'&&value==='I am not a protected veteran') return 'No';
  if(row.key==='consent'&&value==='true') return 'Yes';
  if(row.key==='gender'&&value==='Decline to self-identify') return 'Prefer not to answer';
  if(row.key==='race'&&/^Asian (?:\(Not Hispanic or Latino\)|\/ Asian American)/.test(value)) return 'Asian';
  if((row.place||row.legacyPlace||row.leverLocation)&&value==='Chicago, IL, USA') return 'Chicago, Illinois, United States';
  if(row.key==='education.degree'&&/^(?:Bachelor|Bachelors)$/.test(value)) return fakeProfile.education[0].degree;
  if(row.dateFormat&&/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return value.slice(6)+'-'+value.slice(0,2)+'-'+value.slice(3,5);
  return value??'';
}

export const genericAttachmentCases=[
  {mode:'local',indicators:[],errors:[],state:'unconfirmed'},
  {mode:'verified',indicators:[fakeResume.name],errors:[],state:'filled'},
  {mode:'empty-list',indicators:[''],errors:[],state:'failed'},
  {mode:'rejected',indicators:[fakeResume.name],errors:['Upload failed. Try a different PDF.'],state:'failed'}
];

export function genericAttachmentFixture({mode,errors}) {
  const id=genericAttachmentCases.findIndex(row=>row.mode===mode)+1;
  const url=fixtureUrls.lever.replace('89111cc2','89111cc'+(4+id))+'?attachment='+mode;
  const body=`<!doctype html><main><h1>Test Engineer</h1><form>
    <div class="application-question"><label for="resume">Resume</label><input id="resume" name="resume" type="file" accept=".pdf" required>
      ${mode==='local'?'':'<ul class="file-list" aria-label="Uploaded files"><li></li></ul>'}
      <div role="alert"></div>
    </div><label for="first">First name</label><input id="first" autocomplete="given-name">
    <label for="last">Last name</label><input id="last" autocomplete="family-name">
    </form></main><script>
    const input=document.getElementById('resume');
    input.addEventListener('change',()=>setTimeout(()=>{
      const list=document.querySelector('.file-list li');
      if(list&&${JSON.stringify(mode)}!=='empty-list') list.textContent=input.files[0].name;
      if(${JSON.stringify(mode)}==='verified') input.value='';
      document.querySelector('[role="alert"]').textContent=${JSON.stringify(errors[0]??'')};
    },400));
    </script>`;
  return {url,body};
}

export const retryFields={
  transient:{id:'first',name:'first',label:'First name',type:'text'},
  persistent:{id:'last',name:'last',label:'Last name',type:'text'},
  noPlan:{id:'gender',name:'gender',label:'What is your gender?',type:'select',options:['Option A'],critical:true},
  edited:{id:'manual',name:'manual',label:'Preferred name',type:'text',edited:true}
};

const retryPosting='<script type="application/ld+json">'+JSON.stringify({'@type':'JobPosting',title:fakeJob.title,
  hiringOrganization:{name:fakeJob.company}})+'</script>';

export const autofillRetryFixture={
  url:fixtureUrls.lever.replace('89111cc2','89111cc9')+'?autofill=retry',
  body:`<!doctype html><main><h1>Test Engineer</h1>${retryPosting}<form>
    <label for="first">First name</label><input id="first" name="first" autocomplete="given-name">
    <label for="last">Last name</label><input id="last" name="last" autocomplete="family-name">
    <label for="gender">What is your gender?</label><select id="gender" name="gender"><option value="">Choose</option><option value="a">Option A</option></select>
    <label for="manual">Preferred name</label><input id="manual" name="manual">
    </form></main><script>
    const first=document.getElementById('first'), last=document.getElementById('last'), gender=document.getElementById('gender');
    const attempts=window.fillAttempts={first:0,last:0,gender:0};
    first.addEventListener('input',()=>{
      if(++attempts.first===1) {
        first.value='';
        setTimeout(()=>gender.append(new Option('Prefer not to answer','decline')),450);
      }
    });
    last.addEventListener('input',()=>{attempts.last++;last.value='';});
    gender.addEventListener('change',()=>attempts.gender++);
    </script>`
};

// Live Workable apply shape (2026-12-04, anonymized): the job title is an h1 inside the banner, the employer is named only by
// the logo, and empty required fields stop the browser's submit, so the page does not change after Submit application.
export const workableSubmitFixture={
  url:'https://apply.workable.com/meshjob-fixture-1/j/2A431B1123/apply',
  title:'Member of Technical Staff, Model Training',company:'Fixture AI',
  body:`<!doctype html><html lang="en"><meta charset="utf-8"><title>Member of Technical Staff, Model Training - Fixture AI - Application</title>
  <div id="app"><header role="banner"><div data-ui="header-logo"><a data-ui="company-logo" href="/meshjob-fixture-1/"><img alt="Fixture AI" src="data:,"></a></div>
  <h1 data-ui="job-title">Member of Technical Staff, Model Training</h1></header>
  <main role="main"><form data-ui="application-form"><h2>Personal information</h2>
  <label for="firstname">First name</label><input id="firstname" name="firstname" required>
  <label for="lastname">Last name</label><input id="lastname" name="lastname" required>
  <label for="email">Email</label><input id="email" name="email" type="email" required>
  <button data-ui="apply-button" type="submit">Submit application</button></form></main></div>`
};

function mountWorkableHistory() {
  const state=window.workableHistoryFixture={
    saved:{experience:[{title:'Test Engineer',company:'Imported Studio'}],education:[{school:'Fixture University',degree:'Certificate'}]},
    added:{experience:0,education:0},cancelled:0,submissions:0,cookieClicks:0,fileChanges:0
  };
  const select=value=>document.querySelector(value);
  const form=select('form');
  const addButtons=[...form.querySelectorAll('button[data-ui="add-section"]')];
  form.addEventListener('submit',event=>{event.preventDefault();state.submissions++;});
  form.addEventListener('change',event=>{
    const input=event.target;
    if(input.type!=='file') return;
    state.fileChanges++;
    if(input.dataset.ui==='resume') select('[data-ui="resume-filename"]').textContent=input.files[0]?.name??'';
  });
  select('[data-ui="cookie-consent"]').addEventListener('click',()=>state.cookieClicks++);

  function card(kind,record) {
    const item=document.createElement('li');
    item.innerHTML='<div data-ui="group"><dl data-ui="date-range"><dt>Period</dt><dd data-ui="period"></dd></dl>'+
      (location.hash==='#icons'?'<div><a data-ui="edit-section" title="Edit" tabindex="0" role="button"></a><a data-ui="remove-section" title="Delete" tabindex="0" role="button"></a></div></div>':
        '<button data-ui="section-actions" type="button" aria-haspopup="true" aria-expanded="false"></button></div>');
    const group=item.firstElementChild;
    const name=record.title??record.school;
    // Narrow layouts show an options menu; wide layouts show edit and delete icons.
    if(location.hash==='#icons') {
      group.querySelector('[data-ui="edit-section"]').setAttribute('aria-label','Edit '+name);
      group.querySelector('[data-ui="remove-section"]').setAttribute('aria-label','Delete '+name);
    } else group.querySelector('button').setAttribute('aria-label','Options for '+name);
    for(const key of ['title','company','school','field_of_study','degree']) {
      if(!record[key]) continue;
      const definition=document.createElement('dl');
      definition.innerHTML='<dt></dt><dd><span></span></dd>';
      definition.querySelector('dt').textContent=key;
      definition.querySelector('dd').dataset.ui=key;
      definition.querySelector('span').textContent=record[key];
      group.prepend(definition);
    }
    const month=value=>{
      const [month,year]=value.split('/');
      return new Date(Date.UTC(Number(year),Number(month)-1,1)).toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
    };
    if(record.start_date) group.querySelector('[data-ui="period"]').textContent=month(record.start_date)+
      (record.current?' - Present':record.end_date?' - '+month(record.end_date):'');
    select('[data-ui="'+kind+'"] ul').append(item);
  }

  function open(kind) {
    state.added[kind]++;
    for(const button of addButtons) {
      button.disabled=true;
      button.setAttribute('aria-disabled','true');
    }
    const experience=kind==='experience';
    const name=experience?'title':'school';
    const input=(key,label,attributes='')=>'<label><span id="'+key+'_label">'+label+'</span>'+
      '<input type="text" id="'+key+'" name="'+key+'" aria-labelledby="'+key+'_label" '+attributes+'></label>';
    const date='inputmode="tel" placeholder="MM/YYYY"';
    const item=document.createElement('li');
    item.innerHTML='<div data-ui="editor">'+input(name,experience?'Title':'School','required aria-required="true"')+
      (experience?input('company','Company')+input('industry','Industry')+
        '<label><span id="summary_label">Summary</span><textarea id="summary" name="summary" aria-labelledby="summary_label"></textarea></label>':
        input('field_of_study','Field of study')+input('degree','Degree'))+
      input('start_date','Start date',date)+input('end_date','End date',date)+
      (experience?'<label><div id="current" role="checkbox" aria-checked="false" aria-labelledby="checkbox_label_current" tabindex="0">'+
        '<input type="checkbox" name="current" tabindex="-1" aria-hidden="true"></div><span id="checkbox_label_current">I currently work here</span></label>':'')+
      '<div role="alert" hidden></div><button data-ui="save-section" type="button">Update</button>'+
      '<button data-ui="cancel-section" type="button">Cancel</button></div>';
    const field=id=>item.querySelector('#'+id);
    const dates={start_date:'',end_date:''};
    for(const key of Object.keys(dates)) {
      const control=field(key);
      let value='',caret=0,editing=false,insertion;
      control.addEventListener('focusin',()=>{editing=true;});
      control.addEventListener('beforeinput',event=>{
        insertion=undefined;
        if(!editing||event.inputType!=='insertText'||!/^\d$/.test(event.data)) return;
        const start=control.selectionStart,end=control.selectionEnd;
        insertion={digit:event.data,value:value.slice(0,start)+event.data+value.slice(end),caret:start+1};
      });
      control.addEventListener('input',event=>{
        if(insertion&&event.inputType==='insertText'&&event.data===insertion.digit&&
          control.value===insertion.value&&control.selectionStart===insertion.caret&&control.selectionEnd===insertion.caret) {
          const digits=control.value.replace(/\D/g,'');
          if(digits.length<=6) {
            const digitCaret=control.value.slice(0,insertion.caret).replace(/\D/g,'').length;
            value=digits.replace(/^(\d{2})/,'$1/');
            caret=digitCaret+(digitCaret>=2?1:0);
          }
        }
        insertion=undefined;
        control.value=value;
        control.setSelectionRange(caret,caret);
      });
      control.addEventListener('focusout',()=>{
        editing=false;
        insertion=undefined;
        dates[key]=value;
        control.value=value.replace(/^0([1-9]\/\d{4})$/,'$1');
      });
    }
    const checkbox=item.querySelector('input[name="current"]');
    checkbox?.addEventListener('change',()=>{
      field('current').setAttribute('aria-checked',String(checkbox.checked));
      field('end_date').disabled=checkbox.checked;
    });
    const close=()=>{
      item.remove();
      for(const button of addButtons) {
        button.disabled=false;
        button.removeAttribute('aria-disabled');
      }
    };
    item.querySelector('[data-ui="cancel-section"]').onclick=()=>{state.cancelled++;close();};
    item.querySelector('[data-ui="save-section"]').onclick=()=>{
      const error=item.querySelector('[role="alert"]');
      const monthOrder=value=>value.slice(3)+value.slice(0,2);
      const message=!field(name).value?name+' is required.':
        Object.values(dates).some(value=>value&&!/^(0[1-9]|1[0-2])\/\d{4}$/.test(value))?'Use MM/YYYY.':
        dates.start_date&&dates.end_date&&monthOrder(dates.end_date)<monthOrder(dates.start_date)?'End date must be after start date.':'';
      if(message) {
        error.textContent=message;
        error.hidden=false;
        return;
      }
      const record={...Object.fromEntries([...item.querySelectorAll('input[type="text"]:not([inputmode]),textarea')].map(node=>[node.name,node.value])),...dates};
      if(experience) record.current=checkbox.checked;
      // Workable re-enables Add and renders the card after updating form state.
      setTimeout(()=>{state.saved[kind].push(record);card(kind,record);close();},25);
    };
    select('[data-ui="'+kind+'"] ul').append(item);
  }
  for(const kind of ['experience','education']) {
    for(const record of state.saved[kind]) card(kind,record);
    select('[data-ui="'+kind+'"] button[data-ui="add-section"]').onclick=()=>open(kind);
  }
}

export const workableHistoryHtml=`<!doctype html><html lang="en"><meta charset="utf-8"><title>Test Engineer - Fixture AI - Application</title>
  <header role="banner"><a data-ui="company-logo"><img alt="Fixture AI" src="data:,"></a><h1 data-ui="job-title">Test Engineer</h1></header>
  <main><form data-ui="application-form"><section data-ui="section"><h2>Profile</h2><div data-ui="section-fields">
    <div><strong id="avatar_label">Photo</strong> <small>(Optional)</small><div data-role="dropzone">
      <label id="avatar_description" for="avatar">Choose file</label>
      <input type="file" data-ui="avatar" id="avatar" aria-labelledby="avatar_label avatar_description" accept=".jpg,.jpeg,.gif,.png,image/jpeg,image/gif,image/png">
    </div></div>
    <div data-ui="education"><p>Education <small>(Optional)</small></p><button data-ui="add-section" aria-label="Add Education" type="button">+ Add</button><ul></ul></div>
    <div data-ui="experience"><p>Experience <small>(Optional)</small></p><button data-ui="add-section" aria-label="Add Experience" type="button">+ Add</button><ul></ul></div>
    <label><strong id="summary_label">Summary</strong> <small>(Optional)</small>
      <textarea id="summary" data-ui="summary" name="summary" aria-labelledby="summary_label" aria-required="false"></textarea>
    </label>
    <div>* <strong id="resume_label">Resume</strong><div data-role="dropzone">
      <label id="resume_description" for="resume">Choose file</label>
      <input type="file" data-ui="resume" id="resume" aria-labelledby="resume_label resume_description"
        accept=".pdf,.doc,.docx,.odt,.rtf,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.oasis.opendocument.text,application/rtf" required>
      <span data-ui="resume-filename"></span>
    </div></div>
  </div></section><section data-ui="section"><h2>Details</h2><div data-ui="section-fields">
    <label><strong id="cover_letter_label">Cover letter</strong> <small>(Optional)</small>
      <textarea id="cover_letter" data-ui="cover_letter" name="cover_letter" aria-labelledby="cover_letter_label" aria-required="false" maxlength="200000"></textarea>
    </label>
  </div></section><button data-ui="apply-button" type="submit">Submit application</button></form></main>
  <div data-ui="cookie-consent" role="dialog" aria-modal="true" aria-label="Cookie Consent" style="position:fixed;inset:0;background:#fff8">
    <button type="button" data-ui="cookie-consent-accept">Accept all</button>
  </div><script>(${mountWorkableHistory})();</script>`;
