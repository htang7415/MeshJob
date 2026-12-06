import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { openChrome } from '../scripts/chrome-cdp.mjs';
import { percentile } from '../src/stats.js';
import { AMAZON_PORTAL_HOST, usStatus } from '../src/domain.js';
import { CATALOG } from '../src/catalog.js';
import { fakeProfile,fakeResume,fixtureUrls,groupedWorkdaySources,smartRecruitersHistoryHtml,smartRecruitersOneClickHtml,
  smartRecruitersScreeningHtml,smartRecruitersScreeningLabels,workableHistoryHtml } from './fixtures/ats-autofill.mjs';
import { workdayFromMonthYear, workdayValidationForm } from './fixtures/workday-experience.mjs';
import { mountWorkdaySourcePrompt,workdaySourcePrompts } from './fixtures/workday-source.mjs';
import { nationwideRoles, nationwideScreening, nationwideSms, screeningEmployer, screeningLabels, verifiedScreeningLabels, veteranLabel, veteranOptions } from './fixtures/workday-screening.mjs';

const scratch=process.env.MESHJOB_TEST_ROOT;
const executablePath=process.env.MESHJOB_BROWSER;
// Block live board requests from the extension scheduler while Playwright fulfills fixture routes.
const offline='--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1';
if(!scratch) throw new Error('Set MESHJOB_TEST_ROOT to a directory for browser profiles and evidence.');
await mkdir(scratch,{recursive:true});
const run=await mkdtemp(join(scratch,'run-'));
const profileBase=process.env.MESHJOB_PROFILE_ROOT??run;
await mkdir(profileBase,{recursive:true});
const baseDist=resolve(process.env.MESHJOB_DIST??'dist');
const allErrors=[];
const green='https://job-boards.greenhouse.io';
const ashby='https://jobs.ashbyhq.com';
const lever='https://jobs.lever.co';
const workday='https://meshjob-fixture.wd5.myworkdayjobs.com';
const blueYonder='https://jda.wd5.myworkdayjobs.com';
const mockBoard='https://boards-api.greenhouse.io';
const databricks='https://www.databricks.com';
const domains=[green,ashby,lever,workday,blueYonder,mockBoard,databricks];
const slug='meshjob-fixture';
const id='a1b2c3d4-0000-4000-8000-0000000000c2';
const urls={
  greenhouse:green+'/'+slug+'/jobs/111',ashby:ashby+'/'+slug+'/'+id+'/application',
  lever:lever+'/'+slug+'/'+id+'/apply',workday:workday+'/Careers/job/Remote/Program_Coordinator_R123/apply'
};
const defaultConfig={
  profile:{autoConfirmAttestations:true,givenName:'Taylor',familyName:'Example',fullName:'Taylor Example',preferredName:'Tay',email:'taylor@example.invalid',city:'Montréal',
    country:'Canada',phone:'555-0191',website:'https://example.invalid/sample',skills:['Python','PyTorch','C++'],experience:[{employer:'Example Company',title:'Coordinator',start:'2021-09',current:true}],
    education:[{school:'Example College',degree:'Bachelors'}]},preferences:{titles:[]},onboarded:true,advance:true
};
const testToken='sk-ant-meshjob-fixture-value';
const registrationEmail='registration@example.invalid';
const registrationPassword='fixture-registration-only';
function pdfFixture() {
  const stream='BT /F1 12 Tf 24 100 Td (MeshJob local fixture text) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
  let body='%PDF-1.4\n% fixture\n% '+'.'.repeat(180_000)+'\n';
  const offsets=[];
  for(const [index,object] of objects.entries()){offsets.push(body.length);body+=(index+1)+' 0 obj\n'+object+'\nendobj\n';}
  const xref=body.length;
  body+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  return Buffer.from(body+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
async function contextFor(folder,label) {
  const profile=await mkdtemp(join(profileBase,label+'-'));
  let context,close,cdpId;
  if(process.env.MESHJOB_NATIVE_CHROME==='1') {
    if(!executablePath) throw new Error('MESHJOB_NATIVE_CHROME requires MESHJOB_BROWSER.');
    const chrome=openChrome(executablePath,profile,{socket:true,stderr:null,headless:process.env.MESHJOB_VISIBLE!=='1',args:[offline]});
    try {
      ({id:cdpId}=await chrome.send('Extensions.loadUnpacked',{path:folder}));
      const endpoint=await until(()=>chrome.socketUrl());
      const browser=await chromium.connectOverCDP(endpoint,{timeout:15000});
      context=browser.contexts()[0];
      close=async()=>{await browser.close().catch(()=>{});await chrome.close();};
    } catch(error) {await chrome.close();throw error;}
  } else {
    context=await chromium.launchPersistentContext(profile,{
      channel:'chromium',executablePath,headless:process.env.MESHJOB_VISIBLE!=='1',acceptDownloads:true,artifactsDir:join(run,'artifacts'),
      args:['--disable-extensions-except='+folder,'--load-extension='+folder,'--no-first-run','--disable-background-networking','--disable-gpu',offline],
      timeout:90000
    });
    close=()=>context.close();
  }
  // Each browser profile is removed once its Chrome has exited, so runs do not pile up gigabytes of profiles.
  // Screenshots and other evidence stay in the run folder; MESHJOB_KEEP_PROFILES=1 keeps the profiles too.
  const closeBrowser=close;
  close=async()=>{
    await closeBrowser();
    if(process.env.MESHJOB_KEEP_PROFILES!=='1') await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  };
  let dashboard;
  try {
    context.on('page',page=>page.on('pageerror',error=>allErrors.push(error.message)));
    const worker=cdpId ? context.serviceWorkers()[0] : context.serviceWorkers()[0]??await context.waitForEvent('serviceworker',{timeout:20000});
    const id=cdpId??new URL(worker.url()).host;
    dashboard=context.pages()[0]??await context.newPage();
    dashboard.on('pageerror',error=>allErrors.push(error.message));
    await dashboard.goto('chrome-extension://'+id+'/dashboard.html',{waitUntil:'commit',timeout:60000});
    await dashboard.getByRole('heading',{name:'Discover',exact:true}).waitFor({timeout:15000});
    return {context,profile,dashboard,id,close};
  } catch(error) {
    const copy=dashboard?await dashboard.locator('body').innerText({timeout:2000}).catch(()=>null):null;
    console.error('Dashboard startup:',JSON.stringify({body:copy?.slice(0,1500),errors:allErrors,url:dashboard?.url()}));
    await close();
    throw error;
  }
}
async function rpc(page,type,data={}) {
  const result=await page.evaluate(({type,data})=>chrome.runtime.sendMessage({type,...data}),{type,data});
  assert.equal(result?.ok,true,result?.error);
  return result.value;
}
async function tabId(dashboard,url) {
  return dashboard.evaluate(async url=>(await chrome.tabs.query({})).find(tab=>tab.url===url)?.id,url);
}
const receiptMarkers={
  greenhouse:'id="application_confirmation"',ashby:'data-testid="application-submitted"',
  lever:'class="application-confirmation"',workday:'data-automation-id="applicationConfirmation"'
};
const variants=[
  ['First name','Last name','label'],['Given name','Family name','aria'],['Legal first name','Legal last name','input'],
  ['Forename','Surname','wrapped'],['Name','Personal email','autocomplete']
];
function fixture(provider,variant=0) {
  const [first,last,style]=variants[variant%variants.length];
  const layout=Math.floor(variant/variants.length);
  const phone=layout%2?'Telephone number':'Mobile number';
  const city=layout>=2?'Town':'City';
  const field=(id,label,attrs='')=>style==='aria'
    ? '<span id="'+id+'-label">'+label+'</span><input id="'+id+'" aria-labelledby="'+id+'-label" '+attrs+'>'
    : style==='input'?'<input id="'+id+'" placeholder="'+label+'" '+attrs+'>'
    : style==='wrapped'?'<label>'+label+'<input id="'+id+'" '+attrs+'></label>'
    : '<label for="'+id+'">'+label+'</label><input id="'+id+'" '+attrs+'>';
  const confirmation='<section '+receiptMarkers[provider]+'><h2>Application submitted</h2><p>We received your application.</p></section>';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>MeshJob form fixture</title><body><main>'+
    '<h1>Program Coordinator</h1><script type="application/ld+json">'+JSON.stringify({'@type':'JobPosting',title:'Program Coordinator',hiringOrganization:{name:'Sandbox Employer'},
      // Ashby publishes the job's place with its country; Lever shows a location line.
      ...(provider==='ashby'?{jobLocation:{'@type':'Place',address:{'@type':'PostalAddress',addressLocality:'Fremont',addressRegion:'California',addressCountry:'United States'}}}:{})})+'</script>'+
    (provider==='lever'?'<div class="posting-categories"><div class="location">Fremont, CA</div></div>':'')+
    '<form id="form" method="post">'+
      (style==='autocomplete'?field('first','Your identity','autocomplete="name" required')+field('last','Last name','autocomplete="family-name" required'):field('first',first,'required')+field('last',last,'required'))+
      field('email','Email address','type="email" required')+field('phone',phone,'type="tel" required')+
      field('city',city,'required')+field('url','Portfolio URL','type="url"')+
      (layout===3?'<div><label id="countryLabel">Country</label><button type="button" id="country" role="combobox" aria-labelledby="countryLabel" aria-controls="countries">Choose country</button><div id="countries" role="listbox" hidden><div role="option" data-value="CA">Canada</div><div role="option" data-value="US">United States</div></div></div>':'<label for="country">Country</label><select id="country" required><option value="">Choose country</option><option value="CA">Canada</option><option value="US">United States</option></select>')+
      '<label for="edited">Preferred name</label><input id="edited" value="Manual edit">'+
      '<fieldset><legend>Are you authorized to work?</legend><label>Yes<input type="radio" name="authorization" value="yes" required></label><label>No<input type="radio" name="authorization" value="no"></label></fieldset>'+
      '<fieldset><legend>Will you require sponsorship?</legend><label>Yes<input type="radio" name="sponsorship" value="yes" required></label><label>No<input type="radio" name="sponsorship" value="no"></label></fieldset>'+
      // Lever custom questions: the question sits in the card's label block, the controls carry generated names.
      (provider==='lever'?'<ul><li class="application-question custom-question"><div class="application-label"><div class="text">Are you legally authorized to work in the country for which you are applying?<span class="required">✱</span></div></div>'+
        '<div class="application-field"><ul><li><label><input type="radio" name="cards[abc][field0]" value="Yes">Yes</label></li><li><label><input type="radio" name="cards[abc][field0]" value="No">No</label></li></ul></div></li>'+
        '<li class="application-question custom-question"><div class="application-label"><div class="text">How did you hear about us?</div></div><div class="application-field"><ul>'+
        '<li><label><input type="checkbox" name="cards[def][field0]" value="LinkedIn">LinkedIn</label></li><li><label><input type="checkbox" name="cards[def][field0]" value="PR">Event, Media Interview, or other PR</label></li></ul></div></li></ul>':'')+
      '<label><input type="checkbox" id="consent">I agree to the privacy notice</label>'+
      '<label for="resume">Resume</label><input id="resume" type="file" accept="application/pdf">'+
      '<div id="adversarial">Thank you for visiting our application portal</div><button type="submit">Submit application</button></form>'+
      // Ashby asks Yes/No questions with two pressable buttons and a hidden checkbox, outside the form element.
      (provider==='ashby'?'<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title _required_x" for="q-auth">Do you have work authorization to work in that country?</label>'+
        '<div class="ashby-application-form-input-yesno"><button aria-pressed="false" data-option="yes">Yes</button><button aria-pressed="false" data-option="no">No</button><input type="checkbox" name="q-auth" style="display:none"></div></div>'+
        // A text message opt-in inside the phone field, an office choice, an in-office question and a location typeahead.
        '<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="tel2">Phone</label><input id="tel2" type="tel">'+
        '<ul><li><p>SMS</p><div><label><input type="radio" name="smsConsent" value="given">Yes - I consent to receiving SMS text messages</label><label><input type="radio" name="smsConsent" value="notGiven">No - I do not consent to receiving SMS text messages</label></div></li></ul></div>'+
        '<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title _required_x">Which office location are you applying for?</label><div>'+
        '<label><input type="radio" name="office" value="pa">Palo Alto, CA</label><label><input type="radio" name="office" value="ld">London, United Kingdom</label><label><input type="radio" name="office" value="zh">Zurich, Switzerland</label></div></div>'+
        '<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title _required_x">This position has an expectation of a minimum 3 days per week in the office. Are you able to accommodate the in-office requirements associated with this role and location?</label>'+
        '<div class="ashby-application-form-input-yesno"><button aria-pressed="false" data-option="yes">Yes</button><button aria-pressed="false" data-option="no">No</button><input type="checkbox" name="q-office" style="display:none"></div></div>'+
        // Like Ashby: the location list exists only once something is typed, and its results arrive later.
        '<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title _required_x">Your current location</label><input id="loc" role="combobox" aria-haspopup="listbox" placeholder="Start typing..." autocomplete="off"></div>'+
        '<script>const loc=document.getElementById("loc");loc.oninput=()=>{let list=document.getElementById("loc-list");if(!list){list=document.createElement("div");list.id="loc-list";list.setAttribute("role","listbox");document.body.append(list);loc.setAttribute("aria-controls","loc-list");}'+
        'list.replaceChildren();const query=loc.value;setTimeout(()=>{if(loc.value!==query||!/^montr/i.test(query))return;for(const name of ["Montréal, QC, Canada","Montréal-Est, QC, Canada"]){const o=document.createElement("div");o.setAttribute("role","option");o.textContent=name;o.onclick=()=>{loc.value=name;list.replaceChildren();};list.append(o);}},600);};'+
        // Like React: the office choice is kept from clicks, and every change re-renders the radios from it.
        'let office=null;for(const r of document.querySelectorAll("[name=office]"))r.addEventListener("click",()=>{office=r.value;});'+
        'document.addEventListener("change",e=>{if(e.target.name==="office")setTimeout(()=>{for(const r of document.querySelectorAll("[name=office]"))r.checked=r.value===office;},0);});</script>'+
        '<script>for(const b of document.querySelectorAll(".ashby-application-form-input-yesno > button"))b.onclick=()=>{for(const o of b.parentElement.querySelectorAll("button"))o.setAttribute("aria-pressed",String(o===b));b.parentElement.querySelector("input").checked=b.dataset.option==="yes";};</script>':'')+
      '</main>'+
      '<script>window.meshjobSubmits=0;const c=document.getElementById("country"),l=document.getElementById("countries");if(l){c.onclick=()=>l.hidden=false;l.onclick=e=>{c.textContent=e.target.textContent;c.dataset.selectedValue=e.target.dataset.value;e.target.setAttribute("aria-selected","true");l.hidden=true;};}const f=document.getElementById("form");f.addEventListener("submit",event=>{event.preventDefault();window.meshjobSubmits++;f.remove();document.querySelector("main").insertAdjacentHTML("beforeend",'+JSON.stringify(confirmation)+');});</script></body></html>';
}
function workdayFixture() {
  return '<!doctype html><html lang="en"><title>Workday sandbox</title><main><h1>Program Coordinator</h1><ol><li data-automation-id="progressBarActiveStep"><label>current step 1 of 4</label><h2 id="step">My Information</h2></li></ol><div id="fields"></div><button type="button" data-automation-id="bottom-navigation-next-button">Save and Continue</button></main>'+
    '<script>const root=document.getElementById("fields"),steps=["My Information","My Experience","Application Questions","Review"];let step=0;window.meshjobSubmits=0;'+
    'const input=(id,label,extra)=>"<label for="+id+">"+label+"</label><input id="+id+" "+(extra||"")+" >";function render(){document.getElementById("step").textContent=steps[step];const next=document.querySelector("[data-automation-id=bottom-navigation-next-button]");next.hidden=step===3;'+
    'if(step===0)root.innerHTML=input("email","Email","type=email required")+input("first","First name","required");'+
    // My Experience as Workday serves it: Month and Year date boxes, skills searched when Enter is released (keyup), a hidden upload input.
    'if(step===1){'+"const star='<abbr aria-hidden=\"true\">*</abbr>';const field=(id,label,control)=>'<div data-automation-id=\"formField-'+id+'\"><label for=\"'+id+'\">'+label+'</label>'+control+'</div>';const date=(id,label)=>'<div data-automation-id=\"formField-'+id+'\"><label>'+label+star+'</label><div data-automation-id=\"dateInputWrapper\"><input id=\"'+id+'M\" data-automation-id=\"dateSectionMonth-input\" role=\"spinbutton\" aria-label=\"Month\" required><input id=\"'+id+'Y\" data-automation-id=\"dateSectionYear-input\" role=\"spinbutton\" aria-label=\"Year\" required></div></div>';root.innerHTML='<div data-automation-id=\"workExperienceSection\"><button type=\"button\" data-automation-id=\"add-button\">Add</button></div><div data-automation-id=\"educationSection\"><button type=\"button\" data-automation-id=\"add-button\">Add</button></div>';for(const kind of ['workExperience','education']){let n=0;const area=root.querySelector('[data-automation-id='+kind+'Section]');area.querySelector('button').onclick=()=>{n++;  const html=kind==='workExperience'?field('title'+n,'Job Title'+star,'<input id=\"title'+n+'\" required>')+field('employer'+n,'Company'+star,'<input id=\"employer'+n+'\" required>')+field('location'+n,'Location','<input id=\"location'+n+'\">')+    '<div data-automation-id=\"formField-current\"><input type=\"checkbox\" id=\"current'+n+'\"><label for=\"current'+n+'\">I currently work here</label></div>'+date('start'+n,'From')+date('end'+n,'To')+field('description'+n,'Role Description','<textarea id=\"description'+n+'\"></textarea>'):input('school'+n,'School','required');  area.insertAdjacentHTML('beforeend','<div data-automation-id=\"'+kind+'-'+n+'\">'+html+'</div>');  if(kind==='workExperience'){const current=document.getElementById('current'+n),end=area.querySelector('[data-automation-id=formField-end'+n+']');current.onchange=()=>{end.hidden=current.checked;for(const box of end.querySelectorAll('input'))box.required=!current.checked;};}};}root.insertAdjacentHTML('beforeend','<div data-automation-id=\"formField-skills\"><label for=\"skill-query\">Type to Add Skills</label><div data-automation-id=\"multiSelectContainer\"><div id=\"tokens\"><div data-automation-id=\"selectedItem\">Python (Programming Language)</div></div><input id=\"skill-query\" data-automation-id=\"searchBox\"></div></div>');const search=document.getElementById('skill-query');search.onkeyup=event=>{if(event.key!=='Enter')return;const query=search.value.toLowerCase();document.querySelector('[data-automation-id=activeListContainer]')?.remove();setTimeout(()=>{if(search.value.toLowerCase()!==query)return;const list=document.createElement('div');list.dataset.automationId='activeListContainer';  for(const name of ['Python (Programming Language)','PyTorch','C (Programming Language)','C++ Programming','C#']){if(!name.toLowerCase().includes(query))continue;const option=document.createElement('div');option.setAttribute('role','option');option.innerHTML='<div data-automation-id=\"promptOption\" data-automation-label=\"'+name+'\">'+name+'</div>';    option.firstChild.onclick=()=>{document.getElementById('tokens').insertAdjacentHTML('beforeend','<div data-automation-id=\"selectedItem\">'+name+'</div>');list.remove();};list.append(option);}  document.body.append(list);},600);};root.insertAdjacentHTML('beforeend','<div data-automation-id=\"resumeSection\"><h3>Resume/CV</h3><label>Upload a file (5MB max)'+star+'</label><div data-automation-id=\"file-upload-drop-zone\"><p>Drop files here</p><button type=\"button\" data-automation-id=\"select-files\">Select files</button><input type=\"file\" data-automation-id=\"file-upload-input-ref\" style=\"display:none\"></div></div>');const file=root.querySelector('[data-automation-id=file-upload-input-ref]');file.onchange=()=>{const name=file.files[0]?.name;setTimeout(()=>{file.value='';root.querySelector('[data-automation-id=file-upload-drop-zone]').insertAdjacentHTML('afterend','<div data-automation-id=\"file-upload-item\">'+name+'</div>');},700);};"+'}'+
    'if(step===2)root.innerHTML=input("phone","Phone Number","type=tel required");'+
    'if(step===3)root.innerHTML="<button type=submit id=final>Submit application</button>";}'+
    'document.querySelector("[data-automation-id=bottom-navigation-next-button]").addEventListener("click",()=>{step++;render();});render();</script></html>';
}

// The BCBSMA Workday form identifies sections and numbered rows with labelled groups.
function workdayExperienceFixture({prefilled=false}={}) {
  return `<!doctype html><html lang="en"><title>Workday sandbox</title><meta property="og:site_name" content="Sandbox Employer"><main data-automation-id="applyFlowPage">
    <h1>Program Coordinator</h1><h2 data-automation-id="pageHeaderTitle"></h2><div id="fields"></div>
    <button type="button" id="next">Save and Continue</button></main><script>
    const prefilled=${prefilled}, steps=['My Information','My Experience','Application Questions','Voluntary Disclosures','Self Identify','Review'];
    const root=document.querySelector('#fields'), next=document.querySelector('#next');
    let step=prefilled?1:0;
    window.meshjobSubmits=0;
    function input(id,label,name=id) {
      return '<label for="'+id+'">'+label+'</label><input id="'+id+'" name="'+name+'">';
    }
    function year(id,label) {
      return '<div data-automation-id="formField-'+id+'"><label>'+label+'</label><input id="'+id+'" data-automation-id="dateSectionYear-input" aria-label="Year"></div>';
    }
    function section(page,id,label,controls,blocked=false) {
      const area=document.createElement('div');
      area.setAttribute('role','group');area.setAttribute('aria-labelledby',id+'-section');
      area.innerHTML='<h4 id="'+id+'-section">'+label+'</h4>';
      const add=document.createElement('button');
      add.type='button';add.dataset.automationId='add-button';add.textContent='Add';
      let n=0;
      const append=()=>{
        const heading=id+'-'+(++n)+'-panel';
        const row=document.createElement('div');
        row.setAttribute('role','group');row.setAttribute('aria-labelledby',heading);
        row.innerHTML='<h5 id="'+heading+'">'+label+' '+n+'</h5>'+controls(n);
        area.insertBefore(row,add.isConnected?add:null);add.textContent='Add Another';
      };
      add.onclick=()=>setTimeout(append,950);
      if(!blocked) area.append(add);
      page.append(area);
      return append;
    }
    function render() {
      document.querySelector('h2').textContent=steps[step];
      next.hidden=step===5;
      if(step===0) root.innerHTML=input('modern-first','First name');
      if(step===1) {
        root.innerHTML='<div data-automation-id="applyFlowMyExpPage"></div>';
        const page=root.firstElementChild;
        const addWork=section(page,'Work-Experience','Work Experience',n=>input('modern-title'+n,'Job Title')+input('modern-employer'+n,'Company')+input('modern-location'+n,'Location'));
        section(page,'Education','Education',n=>input('modern-school'+n,'School or University')+input('modern-gpa'+n,'Overall Result (GPA)')+year('modern-end'+n,'To (Actual or Expected)'),prefilled);
        section(page,'Languages','Languages',n=>input('modern-language'+n,'Language'));
        const addWebsite=section(page,'Websites','Websites',n=>input('modern-website'+n,'URL','url'));
        if(prefilled) {
          addWork();document.querySelector('#modern-title1').value='Engineer';
          document.querySelector('#modern-employer1').value='Second Employer';
          addWebsite();document.querySelector('#modern-website1').value='https://existing.example.invalid/';addWebsite();
        }
      }
      if(step===2) {
        root.innerHTML=input('modern-email','Email');
        document.querySelector('#modern-email').oninput=()=>{
          if(!document.querySelector('#modern-phone')) root.insertAdjacentHTML('beforeend',input('modern-phone','Phone Number'));
        };
      }
      if(step===3) root.innerHTML='<label for="gender">Gender</label><select id="gender" required><option value="">Select</option><option>Female</option></select>';
      if(step===4) root.innerHTML='<label for="disability">Do you have a disability?</label><select id="disability" required><option value="">Select</option><option>Yes</option><option>No</option></select>';
      if(step===5) root.innerHTML='<button id="review-submit" type="submit" onclick="window.meshjobSubmits++">Submit application</button>';
    }
    next.onclick=()=>{step++;render();};render();</script></html>`;
}
function workdayScreeningFixture({veteran=false}={}) {
  const labels=veteran?{veteran:veteranLabel}:screeningLabels;
  const choices=veteran?veteranOptions:['Yes','No'];
  return `<!doctype html><html lang="en"><title>Workday screening</title><meta property="og:site_name" content="${screeningEmployer}">
    <main><h1>Program Coordinator</h1><h2 data-automation-id="pageHeaderTitle">${veteran?'Voluntary Disclosures':'Application Questions'}</h2><div id="questions"></div>
    <button type="submit" onclick="window.meshjobSubmits++">Submit application</button></main><script>
    window.meshjobSubmits=0;
    for(const [id,label] of Object.entries(${JSON.stringify(labels)})) {
      const section=document.createElement('div');section.dataset.automationId='formField-'+id;
      const title=document.createElement('label');title.id='label-'+id;title.textContent=label;title.htmlFor=id;
      const control=document.createElement(id==='salary'?'input':'button');control.id=id;
      control.setAttribute('aria-labelledby',title.id);control.setAttribute('aria-required','true');
      section.append(title,control);document.querySelector('#questions').append(section);
      if(id==='salary')continue;
      control.type='button';control.textContent='Select One';control.setAttribute('aria-haspopup','listbox');
      const popup=document.createElement('div');popup.id='options-'+id;popup.setAttribute('role','listbox');
      control.setAttribute('aria-controls',popup.id);
      for(const value of ${JSON.stringify(choices)}) {
        const choice=document.createElement('button');choice.type='button';choice.setAttribute('role','option');choice.textContent=value;
        choice.onclick=()=>{control.dataset.selectedValue=value;control.textContent=value;popup.remove();};popup.append(choice);
      }
      control.onclick=()=>{if(popup.isConnected)popup.remove();else setTimeout(()=>section.append(popup),120);};
    }
    </script></html>`;
}
function workdayDateFixture(mode) {
  const parts=['Month','Day','Year'];
  const old=['10','04','2024'];
  const stale=mode==='stale';
  return `<!doctype html><html lang="en"><title>Workday date</title><meta property="og:site_name" content="Sandbox Employer">
    <main><h1>Program Coordinator</h1><h2 data-automation-id="pageHeaderTitle">Self Identify</h2>
    <div data-automation-id="formField-dateSignedOn"><fieldset><legend>Date<abbr aria-hidden="true">*</abbr></legend>
    <div data-automation-id="dateInputWrapper" role="group" id="date">
    ${parts.map((part,index)=>`<input id="${part}" role="spinbutton" aria-label="${part}" aria-required="true" data-automation-id="dateSection${part}-input" value="${stale?old[index]:''}">`).join('/')}
    </div><div data-automation-id="dateIcon" role="button" aria-label="Calendar" tabindex="0"></div>
    <style>[data-automation-id="dateIcon"] { width: 24px; height: 24px; }</style>
    <p data-automation-id="inputAlert" id="error" ${stale?'':'hidden'}>The field Date is required and must have a value.</p></fieldset></div>
    <button type="button" id="saveDate">Save and Continue</button></main>
    <div data-automation-id="datePicker" role="application" id="picker" hidden></div>
    <script>
    const date=document.querySelector('#date'),error=document.querySelector('#error'),picker=document.querySelector('#picker');
    const inputs=[...date.querySelectorAll('input')],now=new Date();
    const pad=value=>String(value).padStart(2,'0');
    let displayed=${stale} ? new Date(2024,8,1) : new Date(now.getFullYear(),now.getMonth(),1);
    window.dateCommits=[];
    window.committedDate='';
    function showMonth() {
      const year=displayed.getFullYear(),month=displayed.getMonth();
      picker.replaceChildren();
      for(const [direction,control] of [[-1,'previousControl'],[0,'datePickerMonth'],[1,'nextControl']]) {
        const element=document.createElement(direction?'button':'span');
        element.dataset.automationId=control;
        element.textContent=direction?(direction<0?'Previous month':'Next month'):displayed.toLocaleString('en-US',{month:'long',year:'numeric'});
        if(direction) element.onclick=()=>{displayed=new Date(year,month+direction,1);showMonth();};
        picker.append(element);
      }
      for(let day=1;day<=new Date(year,month+1,0).getDate();day++) {
        const value=[pad(month+1),pad(day),String(year)],dayButton=document.createElement('button');
        dayButton.textContent=day;
        dayButton.dataset.uxiDatepickerYear=String(year);
        dayButton.dataset.uxiDatepickerMonth=String(month+1);
        dayButton.dataset.uxiDatepickerMmdd=value[0]+value[1];
        dayButton.onclick=()=>{
          picker.hidden=true;
          inputs.forEach((input,index)=>input.value=value[index]);
          if(${mode==='reject'}) {setTimeout(()=>error.hidden=false,60);return;}
          window.committedDate=value.join('/');
          window.dateCommits.push(window.committedDate);
          error.hidden=true;
        };
        picker.append(dayButton);
      }
    }
    document.querySelector('[data-automation-id="dateIcon"]').onclick=()=>{
      picker.hidden=!picker.hidden;
      if(!picker.hidden) showMonth();
    };
    document.querySelector('#saveDate').onclick=()=>{
      if(window.committedDate) document.querySelector('h2').textContent='Review';
      else error.hidden=false;
    };
    </script></html>`;
}
// Workday's My Information widgets as Brambles serves them: the label's star is aria-hidden, dropdowns are buttons whose
// aria-label repeats the label with the value, Source is a grouped prompt (only its option text takes a click), and the
// phone code arrives already chosen.
function workdayInfoFixture(variant) {
  const star='<abbr aria-hidden="true">*</abbr>';
  const tree=variant==='grouped'?groupedWorkdaySources.categories:variant==='singleton'?{'Company Website':['Company Website']}:
    {'Sandbox Careers Portal':['Sandbox Careers Portal'],'Employee Referral':['Employee Referral'],'Job Sites':['Job Board','LinkedIn','Search Engine']};
  const list=(id,label)=>'<div data-automation-id="formField-'+id+'"><label for="'+id+'">'+label+star+'</label><button type="button" aria-haspopup="listbox" id="'+id+'" name="'+id+'" value="" aria-label="'+label+' Select One Required">Select One</button></div>';
  return '<!doctype html><html lang="en"><title>Workday sandbox</title><main><h1>Program Coordinator</h1><h2 data-automation-id="pageHeaderTitle">My Information</h2>'+
    '<div data-automation-id="formField-source"><label for="source--source"><span>How Did You Hear About Us?'+star+'</span></label><div data-automation-id="multiSelectContainer">'+
      '<input id="source--source" data-automation-id="searchBox" placeholder="Search" aria-required="true" autocomplete="off"><div id="source-pills"></div></div></div>'+
    '<fieldset><legend><label id="radio-label1"><span>Have you previously worked for this Sandbox Employer or any of our affiliated organizations? If Yes, please answer the questions below. If No, please continue to the next page.'+star+'</span></label></legend>'+
      '<div name="candidateIsPreviousWorker" aria-labelledby="radio-label1" aria-required="true"><div><input id="worked-yes" name="candidateIsPreviousWorker" type="radio" value="true"><label for="worked-yes">Yes</label></div>'+
      '<div><input id="worked-no" name="candidateIsPreviousWorker" type="radio" value="false"><label for="worked-no">No</label></div></div></fieldset>'+
    list('address--countryRegion','State')+list('phoneNumber--phoneType','Phone Device Type')+
    // Voluntary disclosures as Brambles words them, and its privacy policy acknowledgement.
    list('personalInfoUS--gender','Please select your gender.')+list('personalInfoUS--veteranStatus','Please select your veteran status.')+
    // The disability form: each box in a group of its own, the question in a label of its own.
    '<div data-automation-id="formField-disabilityStatus"><div><label>Please check one of the boxes below:'+star+'</label></div><div>'+
      [['yes','Yes, I have a disability, or have had one in the past'],['no','No, I do not have a disability and have not had one in the past'],['decline','I do not want to answer']]
        .map(([id,text])=>'<div role="group"><input type="checkbox" id="disability-'+id+'"><label for="disability-'+id+'">'+text+'</label></div>').join('')+'</div></div>'+
    '<div data-automation-id="formField-acceptTermsAndAgreements"><label for="terms">By creating an application, you are agreeing to our Sandbox Applicant Privacy Policy.'+star+'</label><input type="checkbox" id="terms" aria-required="true"></div>'+
    '<div data-automation-id="formField-countryPhoneCode"><label for="phoneNumber--countryPhoneCode">Country Phone Code'+star+'</label><div data-automation-id="multiSelectContainer">'+
      '<input id="phoneNumber--countryPhoneCode" data-automation-id="searchBox" aria-required="true" autocomplete="off"><ul role="listbox" data-automation-id="selectedItemList"><li><div role="option" data-automation-id="selectedItem">'+
      '<p data-automation-id="promptOption" data-automation-label="Canada (+1)">Canada (+1)</p></div></li></ul></div></div>'+
    (variant==='1'?'<label for="contact-email">Email</label><input type="text" id="contact-email" name="emailAddress" required>'+
      '<label for="contact-phone">Phone Number</label><input type="text" id="contact-phone" name="phoneNumber" pattern="[0-9]{10}" required>'+
      '<label for="contact-extension">Phone Extension</label><input id="contact-extension" name="extension">':'')+'</main>'+
    '<script>window.meshjobSubmits=0;const choices={"address--countryRegion":["Select One","Ontario","Quebec"],"phoneNumber--phoneType":["Select One","Mobile","Telephone"],"personalInfoUS--gender":["Select One","Female","Male","I do not wish to self-identify"],"personalInfoUS--veteranStatus":["Select One","I am not a protected veteran","I identify as one or more of the classifications of protected veteran","I don\'t wish to answer"]};'+
    'window.committedContact={};for(const node of document.querySelectorAll("#contact-email,#contact-phone")) {'+
    'let pending;node.oninput=()=>{if(document.activeElement===node) pending=node.value;};'+
    'node.onblur=event=>{if(event.isTrusted&&pending===node.value) window.committedContact[node.name]=pending;};}'+
    'for(const [id,names] of Object.entries(choices)){const b=document.getElementById(id);b.onclick=()=>{document.getElementById(id+"-list")?.remove();const ul=document.createElement("ul");ul.id=id+"-list";ul.setAttribute("role","listbox");'+
    'for(const n of names){const li=document.createElement("li");li.setAttribute("role","option");if(n==="Select One")li.setAttribute("aria-disabled","true");li.innerHTML="<div>"+n+"</div>";'+
    'li.onclick=()=>{if(n==="Select One")return;b.textContent=n;b.value="wid-"+names.indexOf(n);b.setAttribute("aria-label",b.getAttribute("aria-label").replace(/ \\S+ Required$/," "+n+" Required"));ul.remove();};ul.append(li);}'+
    'document.body.append(ul);b.setAttribute("aria-controls",ul.id);};}'+
    (Object.hasOwn(workdaySourcePrompts,variant)?
      '('+mountWorkdaySourcePrompt+')('+JSON.stringify(workdaySourcePrompts[variant])+');</script></html>':
    // Both levels render an empty popup while loading. A category and its only leaf may have the same label.
    'const tree='+JSON.stringify(tree)+';let opened=0;'+
    'function menu(names,root,delay){let box=document.querySelector("[data-automation-id=activeListContainer]");if(!box){box=document.createElement("div");box.setAttribute("data-automation-id","activeListContainer");box.setAttribute("role","listbox");document.body.append(box);}box.innerHTML="";'+
    'setTimeout(()=>{for(const n of names){const item=document.createElement("div");item.setAttribute("role","option");item.setAttribute("data-automation-id","menuItem");'+
    'item.innerHTML="<div data-automation-id=promptLeafNode><div data-automation-id=promptOption data-automation-label=\\""+n+"\\">"+n+"</div></div>";'+
    'item.querySelector("[data-automation-id=promptOption]").onclick=()=>{if(root)menu(tree[n],false,60);else{box.remove();document.getElementById("source-pills").innerHTML="<div data-automation-id=selectedItem><p data-automation-id=promptOption data-automation-label=\\""+n+"\\">"+n+"</p></div>";}};box.append(item);}},delay);}'+
    'document.getElementById("source--source").onclick=()=>menu(Object.keys(tree),true,opened++?80:2000);</script></html>');
}
async function putInStore(page,collection,row) {
  await page.evaluate(async ({collection,row})=>new Promise((resolve,reject)=>{
    const request=indexedDB.open('meshjob');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction(collection,'readwrite');
      tx.objectStore(collection).put(row);
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onerror=()=>reject(tx.error);
    };
  }),{collection,row});
}
const getFromStore=(page,table,id)=>page.evaluate(({table,id})=>new Promise((resolve,reject)=>{
  const r=indexedDB.open('meshjob');r.onerror=()=>reject(r.error);r.onsuccess=()=>{
    const db=r.result;const request=db.transaction(table).objectStore(table).get(id);
    request.onsuccess=()=>{db.close();resolve(request.result);};request.onerror=()=>reject(request.error);
  };
}),{table,id});
const getApp=(page,id)=>getFromStore(page,'applications',id);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,timeout=4000) {
  const end=Date.now()+timeout;
  do{const value=await fn();if(value)return value;await wait(100);}while(Date.now()<end);
  throw new Error('Timed out waiting for browser state.');
}
async function starter(dashboard,tab,provider) {
  await tab.bringToFront();
  const url=tab.url();
  const stored=await until(()=>tabId(dashboard,url));
  const inspection=await rpc(dashboard,'form:inspect',{tabId:stored});
  assert.equal(inspection.job.provider,provider);
  const {application}=await rpc(dashboard,'form:prepare',{tabId:stored,inspection,job:{...inspection.job,title:'Program Coordinator',company:'Sandbox Employer'}});
  return {inspection,applicationId:application.id,tabId:stored,page:inspection.page,revision:inspection.revision};
}
test('Amazon applications leave Discover after a tracked submit or manual confirmation',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'amazon-tracker');
  const origin='https://www.amazon.jobs';
  const url=req=>origin+'/en/jobs/'+req+'/software-dev-engineer';
  const apply=req=>origin+'/en-US/applicant/jobs/'+req+'/apply';
  const at=new Date().toISOString();
  const titles=['Previously applied','Missed application','Application form','Missed application'];
  const ids=['90000132','90000133','90000134','90000135'];
  const job=(req,index)=>({id:req,title:titles[index],url:url(req),urls:[url(req)],keys:[],company:'Amazon',
    active:true,official:true,firstSeenAt:at,postedAt:at,location:index===3?'Seattle, WA':'San José, Costa Rica'});
  const card=req=>dashboard.locator('.job-row').filter({has:dashboard.locator('a[href="'+url(req)+'"]')});
  try {
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    for(const [index,req] of ids.entries()) await putInStore(dashboard,'jobs',job(req,index));
    await putInStore(dashboard,'applications',{id:'legacy-amazon-app',jobId:'legacy-job',url:apply(ids[0]),company:'Amazon',
      title:'Software Dev Engineer',status:'Applied',appliedAt:at,createdAt:at,updatedAt:at,submission:'submitted'});
    await dashboard.reload();
    await card(ids[1]).getByRole('button',{name:titles[1],exact:true}).click();
    assert.equal(await card(ids[0]).count(),0);
    await dashboard.getByRole('button',{name:'Mark as applied',exact:true}).click();
    const dialog=dashboard.getByRole('dialog');
    await dialog.getByLabel('Actual submission date · optional').fill('2026-11-29T09:30');
    await dialog.getByRole('button',{name:'Mark as applied',exact:true}).click();
    await card(ids[1]).waitFor({state:'hidden'});
    await card(ids[3]).waitFor();
    await context.route(url(ids[2]),route=>route.fulfill({contentType:'text/html',body:
      `<h1>Software Dev Engineer</h1><select><option>English</option></select><a href="${apply(ids[2])}">Apply now</a>`}));
    await context.route(apply(ids[2]),route=>route.fulfill({contentType:'text/html',body:
      '<h1>Apply</h1><form><button type="submit">Submit application</button></form><script>document.querySelector("form").onsubmit=e=>e.preventDefault()</script>'}));
    const employer=await context.newPage();
    await employer.goto(url(ids[2]));
    await employer.bringToFront();
    const id=await until(()=>tabId(dashboard,url(ids[2])));
    const inspection=await rpc(dashboard,'form:inspect',{tabId:id});
    assert.deepEqual([inspection.job.provider,inspection.job.requisition,inspection.fields.length],['amazon',ids[2],0]);
    await employer.getByRole('link',{name:'Apply now'}).click();
    await employer.getByRole('button',{name:'Submit application'}).click();
    await card(ids[2]).waitFor({state:'hidden'});
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    const tracked=dashboard.getByRole('row').filter({hasText:titles[2]});
    await tracked.getByText('Needs check',{exact:true}).waitFor();
    const marked=dashboard.getByRole('row').filter({hasText:titles[1]});
    await marked.getByText('Applied',{exact:true}).waitFor();
    const localDate=await dashboard.evaluate(()=>new Date('2026-11-29T09:30').toISOString());
    assert.equal(await marked.locator('time').getAttribute('datetime'),localDate);
  } finally {await close();}
});
// Real-world bug (2026-12-05): Amazon's form submits on account.amazon.jobs, which MeshJob never saw.
test('Amazon portal success page tracks the listed job as applied without a tracked submit click',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'amazon-portal');
  const req='90000140', url='https://www.amazon.jobs/en/jobs/'+req+'/software-development-engineer-neuron-graph-compiler';
  const title='Software Development Engineer, Neuron Graph Compiler', at=new Date().toISOString();
  const success='https://account.amazon.jobs/en-US/applicant/jobs/'+req+'/summary?result=success';
  const card=dashboard.locator('.job-row').filter({has:dashboard.locator('a[href="'+url+'"]')});
  try {
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    await putInStore(dashboard,'jobs',{id:'neuron',title,url,urls:[url],keys:['amazon-jobs:'+req],company:'Amazon',active:true,official:true,
      firstSeenAt:at,postedAt:at,location:'Seattle, WA'});
    await dashboard.reload();
    await card.waitFor();
    for(const target of [success,success.replace('result=success','result=pending')]) await context.route(target,route=>route.fulfill({contentType:'text/html',
      body:'<title>Thank you for your application | Amazon.jobs</title><h1>Thank you for your application</h1>'}));
    const portal=await context.newPage();
    await portal.goto(success.replace('result=success','result=pending'));
    await portal.waitForTimeout(800);
    assert.equal(await card.count(),1);
    await portal.goto(success);
    await card.waitFor({state:'hidden'});
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    await dashboard.getByRole('row').filter({hasText:title}).getByText('Applied',{exact:true}).waitFor();
  } finally {await close();}
});
test('Comeet fills a verified iframe and tracks a manually submitted application',async()=>{
  const dir=join(run,'comeet-extension');
  await cp(baseDist,dir,{recursive:true});
  const manifestPath=join(dir,'manifest.json'), manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  manifest.permissions.push('webNavigation');
  manifest.optional_permissions=manifest.optional_permissions.filter(permission=>permission!=='webNavigation');
  manifest.host_permissions.push('https://www.comeet.co/*');
  await writeFile(manifestPath,JSON.stringify(manifest));
  const {context,dashboard,close}=await contextFor(dir,'comeet');
  const listing='https://www.comeet.com/jobs/vastdata/43.001/top-graduate-software-engineer/F1.261';
  const frame='https://www.comeet.co/jobs/43.001/F1.261/apply';
  const other='https://www.comeet.co/jobs/43.002/F1.261/apply';
  const site=src=>`<meta property="og:title" content="Job opportunity: Software Engineer at VAST Data">
    <h1>Software Engineer</h1><iframe title="Job Application form" src="${src}"></iframe>`;
  const form=`<form name="applyForm"><label>First name <input name="firstName" autocomplete="given-name" required></label>
    <button class="applyButton" ng-click="apply()">Submit application</button></form>
    <div ng-if="state.isSubmitted " hidden><div role="alert">
      <p id="success" hidden>Your application has been submitted. Good luck!</p><p id="error">Try again</p>
    </div></div><button id="receipt" hidden>Show receipt</button>
    <script>
      document.forms.applyForm.onsubmit=event=>{
        event.preventDefault();
        document.forms.applyForm.hidden=true;
        document.querySelector('[ng-if]').hidden=false;
        document.querySelector('#receipt').hidden=false;
      };
      document.querySelector('#receipt').onclick=()=>{
        document.querySelector('#success').hidden=false;
        document.querySelector('#error').hidden=true;
      };
    </script>`;
  try {
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    await context.route(listing,route=>route.fulfill({contentType:'text/html',body:site(frame)}));
    await context.route(listing+'?wrong=1',route=>route.fulfill({contentType:'text/html',body:site(other)}));
    for(const url of [frame,other]) await context.route(url,route=>route.fulfill({contentType:'text/html',body:form}));
    const employer=await context.newPage();
    const inspect=async()=>{
      await employer.bringToFront();
      const id=await until(()=>tabId(dashboard,employer.url()));
      return [id,await rpc(dashboard,'form:inspect',{tabId:id})];
    };
    await employer.goto(listing+'?wrong=1');
    assert.equal((await inspect())[1].embedded,null);

    await employer.goto(listing);
    const [id,inspection]=await inspect();
    const {job,formDocumentId,revision,fields}=inspection;
    assert.deepEqual([job.company,job.title,job.requisition],['VAST Data','Software Engineer','F1.261']);
    assert.ok(formDocumentId);
    const ref={tabId:id,inspection,job};
    const {application}=await rpc(dashboard,'form:prepare',ref);
    await rpc(dashboard,'form:fill',{tabId:id,page:listing,revision,documentId:formDocumentId,applicationId:application.id,
      plan:[{id:fields[0].id,value:'Taylor',authority:'profile'}]});
    const inside=employer.frameLocator('iframe');
    assert.equal(await inside.getByRole('textbox').inputValue(),'Taylor');
    assert.equal((await getApp(dashboard,application.id)).submission,'unverified');
    await inside.getByRole('button',{name:'Submit application'}).click();
    await until(async()=>(await getApp(dashboard,application.id))?.submission==='needs_check');
    assert.equal((await inspect())[1].receipt,null);
    await inside.getByRole('button',{name:'Show receipt'}).click();
    await until(async()=>(await getApp(dashboard,application.id))?.submission==='confirmed');

    const second=listing.replace('F1.261','F1.262'), secondFrame=frame.replace('F1.261','F1.262');
    await context.route(second,route=>route.fulfill({contentType:'text/html',body:site(secondFrame)}));
    await context.route(secondFrame,route=>route.fulfill({contentType:'text/html',body:form}));
    await employer.goto(second);
    assert.ok((await inspect())[1].formDocumentId);
    await inside.getByRole('textbox').fill('Taylor');
    await inside.getByRole('button',{name:'Submit application'}).click();
    await inside.getByRole('button',{name:'Show receipt'}).click();
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    await until(async()=>await dashboard.getByRole('row').filter({hasText:'Software Engineer'}).getByText('Applied',{exact:true}).count()===2);
  } finally {await close();}
});
test('SmartRecruiters scans and fills open shadow roots and Greenhouse fills the correct education record',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'application-controls');
  try {
    await rpc(dashboard,'settings:update',{config:{...defaultConfig,profile:{...defaultConfig.profile,education:[
      {school:'First University',start:'2020-09',end:'2022-05'},
      {school:'Second University',start:'2023-01',end:'2025-06'}]}}});
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const smart=await context.newPage();
    const listing='https://jobs.smartrecruiters.com/Example/744000163468691';
    const apply='https://jobs.smartrecruiters.com/oneclick-ui/company/Example/publication/a1b2c3d4-0000-4000-8000-000000000101';
    await rpc(dashboard,'settings:update',{config:{preferences:{sponsorship:'Required'}}});
    await smart.route(listing,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><h1>Engineer</h1>
      <section class="st-additionalInformation">We do not offer Visa Sponsorship for this role.</section><a id="st-apply" href="${apply}">Apply</a>`}));
    await smart.route(apply,route=>route.fulfill({contentType:'text/html',body:smartRecruitersOneClickHtml}));
    await smart.goto(listing);
    await smart.bringToFront();
    await panel.getByText('Role excludes sponsorship',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Save to Tracker',exact:true}).count(),0);
    await smart.getByRole('link',{name:'Apply'}).click();
    const autofill=panel.getByRole('button',{name:'Autofill',exact:true});
    await panel.getByText('Waiting for the form…',{exact:true}).waitFor();
    await smart.evaluate(()=>window.mountOneClick());
    await panel.getByText('2 fields · 2 required to fill',{exact:true}).waitFor();
    await autofill.click();
    assert.equal(await until(()=>smart.locator('#email').inputValue()),'taylor@example.invalid');
    assert.equal(await smart.locator('#first').inputValue(),'Taylor');
    assert.equal(await smart.evaluate(()=>window.submissions),0);
    const gh=await context.newPage(), address=green+'/'+slug+'/jobs/9000000138';
    const education=[0,1].map(index=>`<div class="education--form">
      <label for="start-year--${index}">Start date year</label><input id="start-year--${index}" type="number" required>
      <label for="end-month--${index}">End date month</label><select id="end-month--${index}" required>
      <option value="">Select</option><option value="MAY">May</option><option value="JUN">June</option></select></div>`).join('');
    await gh.route(address,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Engineer</h1><form>'+education+'</form>'}));
    await gh.goto(address);
    await gh.bringToFront();
    await panel.getByRole('button',{name:'Autofill',exact:true}).click();
    assert.equal(await until(()=>gh.locator('#start-year--1').inputValue()),'2023');
    assert.equal(await gh.locator('#start-year--0').inputValue(),'2020');
    assert.equal(await until(()=>gh.locator('#end-month--1').inputValue()),'JUN');
    assert.equal(await gh.locator('#end-month--0').inputValue(),'MAY');
  } finally {await close();}
});

test('SmartRecruiters saved application forms fill and save every missing history entry',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'smartrecruiters-history');
  try {
    const [current,past]=fakeProfile.experience;
    const profile={...fakeProfile,experience:[{...current,description:'Testing example systems; documenting results.'},
      {...past,location:'Chicago, IA'},
      {title:'Imported Engineer',employer:'Imported Studio'}],
    education:[{school:'Imported College'},
      {school:'Fixture University',degree:'Bachelor of Science',field:'Computer Science',start:'2014-09',end:'2018-05'},
      {school:'Sample Institute',degree:'Master of Science',field:'Statistics',start:'2024-08',current:true}]};
    await rpc(dashboard,'settings:update',{config:{...defaultConfig,profile}});
    await dashboard.evaluate(({name,data,mime})=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('meshjob');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('materials','readwrite');
        const bytes=Uint8Array.from(atob(data),character=>character.charCodeAt(0));
        tx.objectStore('materials').put({id:'sr-fixture-resume',type:'resume',name,revision:1,blob:new Blob([bytes],{type:mime})});
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>reject(tx.error);
      };
    }),fakeResume);
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const page=await context.newPage(), address=fixtureUrls.smartrecruiters;
    await page.route(address,route=>route.fulfill({contentType:'text/html',body:smartRecruitersHistoryHtml}));
    await page.goto(address);
    await page.bringToFront();
    const targetId=await tabId(dashboard,address);
    const resumeFields=async()=>(await rpc(dashboard,'form:inspect',{tabId:targetId})).fields.filter(row=>row.type==='file')
      .map(({label,required,filled})=>({label,required,filled}));
    assert.deepEqual(await resumeFields(),[{label:'Resume',required:true,filled:false}]);
    await panel.getByLabel('Resume',{exact:true}).selectOption('sr-fixture-resume');
    const autofill=panel.getByRole('button',{name:'Autofill',exact:true});
    await autofill.click();
    const saved=await until(()=>page.evaluate(()=>{
      const {saved}=window.smartHistoryFixture;
      return saved.experience.length===3&&saved.education.length===3&&saved;
    }),25000);
    // Saved autocomplete values are read from the component hosts by the fixture.
    assert.deepEqual(saved,{
      experience:[{title:'Imported Engineer',employer:'Imported Studio'},
        {...current,title:'TEST ENGINEER',location:'chicago-il',description:'Testing example systems, documenting results.',end:''},
        {...past,location:''}],
      education:[{school:'Imported College'}, {...profile.education[1],current:false}, {...profile.education[2],end:''}]
    });
    const verify=async()=>{
      assert.deepEqual(await page.evaluate(()=>{
        const {added,cancelled,submissions,contact}=window.smartHistoryFixture;
        return {added,cancelled,submissions,contact:contact()};
      }),{added:{experience:1,education:2},cancelled:0,submissions:0,
        contact:{city:'chicago-il',country:'US',confirm:fakeProfile.email}});
      assert.equal(await page.locator('oc-experience-edit-form,oc-education-edit-form').count(),0);
      assert.equal(await page.locator('ul[data-test="validation-summary"] > li').count(),0);
      assert.deepEqual(await page.locator('[data-test="resume-upload"] .c-spl-file-list li').allTextContents(),[fakeResume.name]);
      assert.equal(await page.locator('[data-test="resume-upload"] input').evaluate(node=>node.files.length),0);
      assert.equal(await page.locator('[data-test="apply-with-resume-container"] input').evaluate(node=>node.files.length),0);
      assert.deepEqual(await resumeFields(),[{label:'Resume',required:true,filled:true}]);
    };
    await verify();
    await autofill.click();
    await panel.getByText('Nothing new to fill.',{exact:true}).waitFor();
    await verify();
  } finally {await close();}
});

for(const layout of ['menu','icons']) test('Workable saves missing history entries without duplicating cards or submitting ('+layout+' cards)',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'workable-history-'+layout);
  try {
    const profile={...fakeProfile,
      experience:[...fakeProfile.experience,{title:'Test Engineer',employer:'Imported Studio'}],
      education:[{school:'Fixture University',degree:'Certificate'},
        {school:'Fixture University',degree:'Bachelor of Science',field:'Computer Science',start:'2014-09-01',end:'2018-05'},
        {school:'Sample Institute',degree:'Master of Science',field:'Statistics',start:'2024-08',current:true}]};
    await rpc(dashboard,'settings:update',{config:{...defaultConfig,profile}});
    await dashboard.evaluate(({name,data,mime})=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('meshjob');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('materials','readwrite');
        const bytes=Uint8Array.from(atob(data),character=>character.charCodeAt(0));
        tx.objectStore('materials').put({id:'fixture-resume',type:'resume',name,revision:1,blob:new Blob([bytes],{type:mime})});
        tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
      };
    }),fakeResume);
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const page=await context.newPage(), address=fixtureUrls.workable;
    await page.route(address,route=>route.fulfill({contentType:'text/html',body:workableHistoryHtml}));
    await page.goto(address+(layout==='icons'?'#icons':''));
    await page.bringToFront();
    const targetId=await tabId(dashboard,address+(layout==='icons'?'#icons':''));
    const inspect=()=>rpc(dashboard,'form:inspect',{tabId:targetId});
    const describeFields=({fields})=>fields.map(({domId,label,type,required,filled})=>({domId,label,type,required,filled}));
    const expectedFields=[
      {domId:'summary',label:'Summary',type:'textarea',required:false,filled:false},
      {domId:'resume',label:'Resume Choose file',type:'file',required:true,filled:false},
      {domId:'cover_letter',label:'Cover letter',type:'textarea',required:false,filled:false}
    ];
    const initial=await inspect();
    assert.equal(initial.inlineHistory,true);
    assert.deepEqual(describeFields(initial),expectedFields);
    const autofill=panel.getByRole('button',{name:'Autofill',exact:true});
    const state=()=>page.evaluate(()=>window.workableHistoryFixture);
    const selectedFiles=ui=>page.locator('input[type="file"][data-ui="'+ui+'"]').evaluate(node=>[...node.files].map(file=>file.name));
    const summary=profile.summary??'';
    await autofill.click();
    await panel.getByText(`${summary?6:5} fields filled.`,{exact:true}).waitFor();
    const filled=await state();
    assert.deepEqual(filled,{
      saved:{
        experience:[{title:'Test Engineer',company:'Imported Studio'},
          {title:'Test Engineer',company:'Fixture Engineering',industry:'',summary:'Testing example systems.',
            start_date:'03/2020',end_date:'',current:true},
          {title:'Test Technician',company:'Sample Lab',industry:'',summary:'Reviewed sample data.',
            start_date:'06/2018',end_date:'02/2020',current:false}],
        education:[{school:'Fixture University',degree:'Certificate'},
          {school:'Fixture University',degree:'Bachelor of Science',field_of_study:'Computer Science',start_date:'09/2014',end_date:'05/2018'},
          {school:'Sample Institute',degree:'Master of Science',field_of_study:'Statistics',start_date:'08/2024',end_date:''}]
      },
      added:{experience:2,education:2},cancelled:0,submissions:0,cookieClicks:0,fileChanges:1
    });
    assert.equal(await page.locator('[data-ui="summary"]').inputValue(),summary);
    assert.equal(await page.locator('[data-ui="cover_letter"]').inputValue(),'');
    assert.deepEqual(await selectedFiles('resume'),[fakeResume.name]);
    assert.deepEqual(await selectedFiles('avatar'),[]);
    await panel.getByText('3 fields · 0 required to fill',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-ui="editor"]').count(),0);
    await autofill.click();
    await panel.getByText('Nothing new to fill.',{exact:true}).waitFor();
    assert.deepEqual(await state(),filled);
    assert.deepEqual(await selectedFiles('resume'),[fakeResume.name]);
    assert.deepEqual(await selectedFiles('avatar'),[]);
    for(const kind of ['education','experience']) {
      assert.equal(await page.locator('[data-ui="'+kind+'"] [data-ui="group"]').count(),3);
    }

    const education=page.getByRole('button',{name:'Add Education'});
    await education.evaluate(node=>node.click());
    assert.equal(await page.getByRole('button',{name:'Add Experience'}).isDisabled(),true);
    assert.deepEqual(describeFields(await inspect()),expectedFields.map(field=>({
      ...field,filled:field.domId==='resume'||field.domId==='summary'&&!!summary
    })));
    await page.getByRole('button',{name:'Update',exact:true}).evaluate(node=>node.click());
    assert.equal(await page.getByRole('alert').textContent(),'school is required.');
    await page.getByRole('button',{name:'Cancel',exact:true}).evaluate(node=>node.click());

    const ref=await inspect();
    const {application}=await rpc(dashboard,'form:prepare',{tabId:targetId,inspection:ref,job:ref.job});
    await page.evaluate(()=>document.querySelector('form').addEventListener('focusout',event=>{
      const editor=event.target.closest('[data-ui="editor"]');
      if(event.target.id==='company'&&editor?.querySelector('#title').value==='Rejected Company Role') event.target.value='';
    }));
    await rpc(dashboard,'settings:update',{config:{profile:{
      experience:[{title:'Rejected Company Role',employer:'Sample Lab'}],
      education:[{school:'Invalid Dates College',start:'2022-01',end:'2021-01'},
        {school:'Next College',start:'2022-01',end:'2023-01'}]
    }}});
    const result=await rpc(dashboard,'form:fill',{tabId:targetId,page:ref.page,revision:ref.revision,
      applicationId:application.id,plan:[],inlineHistory:true});
    assert.deepEqual(result.historyIssues,[
      {label:'Experience · Rejected Company Role',error:'Workable did not keep the company.'},
      {label:'Education · Invalid Dates College',error:'End date must be after start date.'}
    ]);
    assert.deepEqual(result.results.map(({label,state})=>({label,state})),[{label:'Next College',state:'filled'}]);
    assert.equal(await page.locator('[data-ui="editor"]').count(),0);
    const final=await state();
    assert.equal(final.cancelled,3);
    assert.equal(final.submissions,0);
    assert.equal(final.cookieClicks,0);
  } finally {await close();}
});

test('SmartRecruiters saved application forms fill Preliminary questions without submitting',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'smartrecruiters-screening');
  try {
    await rpc(dashboard,'settings:update',{config:{...defaultConfig,profile:fakeProfile}});
    const answers=[
      ['Are you legally authorized to work in the United States?','Yes'],
      ['Will you now or in the future require employer sponsorship in the United States?','No'],
      ['Are you at least 18 years of age?','Yes'],
      ['Are you Hispanic or Latino?','No'],
      ['Are you a veteran?','Prefer not to answer'],
      ['Do you have a disability?','No'],
      ['What is your gender?','Male'],
      ['How would you identify your race?','East Asian']
    ];
    assert.equal(await rpc(dashboard,'answers:save',{answers:answers.map(([question,value])=>({question,value}))}),answers.length);
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const page=await context.newPage(), address=fixtureUrls.smartrecruiters;
    await page.route(address,route=>route.fulfill({contentType:'text/html',body:smartRecruitersScreeningHtml}));
    await page.goto(address);
    await page.bringToFront();
    const targetId=await tabId(dashboard,address);
    const inspect=async()=>(await rpc(dashboard,'form:inspect',{tabId:targetId})).fields;
    const fields=await inspect();
    assert.deepEqual(fields.filter(field=>field.type==='radio').map(field=>field.label),Object.values(smartRecruitersScreeningLabels).slice(0,-2));
    assert.deepEqual(fields.find(field=>field.label===smartRecruitersScreeningLabels.authorization).options,['Yes','No']);
    const {referral,consent}=smartRecruitersScreeningLabels;
    assert.ok(fields.some(field=>field.label===referral&&field.type==='text'&&!field.required));
    assert.ok(fields.some(field=>field.label===consent&&field.type==='checkbox'&&field.required&&field.consent));
    assert.deepEqual(fields.filter(field=>field.type==='combobox').map(field=>field.label),['Select Gender','Select Race/Ethnicity']);
    const autofill=panel.getByRole('button',{name:'Autofill',exact:true});
    await autofill.click();
    await panel.getByText('9 filled',{exact:true}).waitFor();
    assert.deepEqual(await page.locator('spl-radio-group').evaluateAll(groups=>Object.fromEntries(groups.map(group=>[
      group.id,[group.getAttribute('value'),group.querySelector('[aria-checked="true"]')?.getAttribute('label')??null]
    ]))),{
      authorization:['1','Yes'],sponsorship:['0','No'],age:['1','Yes'],
      related:['',null],noncompete:['',null],conflict:['',null],hispanic:['0','No'],
      veteran:['9','Prefer not to answer'],disability:['0','No, I do not have a disability and have not had one in the past.']
    });
    assert.deepEqual(await page.locator('spl-autocomplete').evaluateAll(hosts=>hosts.map(host=>[
      host.getAttribute('value'),host.shadowRoot.querySelector('spl-input').shadowRoot.querySelector('input').value
    ])),[['0','Male'],['2','Asian']]);
    assert.equal(await page.locator('[data-test="consent-box"] input').isChecked(),true);
    const referralInput=page.locator('spl-input#question_referral input');
    assert.equal(await referralInput.inputValue(),'');
    const {sessionAppId}=await rpc(dashboard,'form:inspect',{tabId:targetId});
    assert.ok(sessionAppId);
    assert.equal(await rpc(dashboard,'answers:save',{applicationId:sessionAppId,answers:[
      {question:referral,value:'Sam Example',type:'text'}
    ]}),1);
    await autofill.click();
    await until(async()=>await referralInput.inputValue()==='Sam Example');
    assert.equal(await page.evaluate(()=>window.submitClicks),0);
  } finally {await close();}
});

test('Workday groups and completes the Nationwide screening questionnaire from verified answers',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'workday-nationwide');
  try {
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    await rpc(dashboard,'answers:save',{answers:[
      {question:'Are you legally authorized to work in the United States?',value:'Yes'},
      {question:'Will you now or in the future require employer sponsorship in the United States?',value:'Yes'},
      {question:'How many days a week can you work in the office?',value:'5 days'}
    ]});
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const tab=await context.newPage(), address=urls.workday.replace('R123','R480');
    const yesNo=['Yes','No'];
    const answerOptions={now:['Yes, I need sponsorship now.','No, I do not need sponsorship now.'],
      future:['Yes, I may need sponsorship in the future.','No, I will not need sponsorship in the future.'],sms:nationwideSms};
    const controls=Object.entries(nationwideScreening).map(([key,label])=>{
      const control=key==='prior'?'<fieldset data-automation-id="fixture-CheckboxGroup" aria-required="true"><div role="grid">'+
        nationwideRoles.map((option,index)=>'<div role="row"><label><input type="checkbox" id="prior-'+index+'" aria-required="true">'+option+'</label></div>').join('')+
        '</div></fieldset>':`<button type="button" id="${key}" aria-labelledby="label-${key}" aria-haspopup="listbox" aria-required="true">Select One</button>`;
      return `<div data-automation-id="formField-${key}"><fieldset><legend id="label-${key}">${label}<span>*</span></legend>${control}</fieldset></div>`;
    }).join('');
    await tab.route(address,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><title>Nationwide</title>
      <meta property="og:site_name" content="Nationwide"><h1>Engineer</h1><h2 data-automation-id="pageHeaderTitle">Application Questions</h2>
      <main data-automation-id="applyFlowPrimaryQuestionsPage"><form onsubmit="window.submits++;return false">${controls}
      <button type="submit">Submit application</button></form></main>
      <script>
        window.submits=0;
        const options=${JSON.stringify(answerOptions)};
        document.addEventListener('change',event=>{
          const group=event.target.closest('fieldset[data-automation-id$="-CheckboxGroup"]');
          if(group) group.replaceWith(group.cloneNode(true));
        });
        document.addEventListener('click',event=>{
          const button=event.target.closest('button[aria-haspopup=listbox]');
          if(!button) return;
          const list=document.createElement('div');list.id=button.id+'-options';list.setAttribute('role','listbox');
          button.setAttribute('aria-controls',list.id);
          for(const value of ['Select One',...(options[button.id]??${JSON.stringify(yesNo)})]){
            const option=document.createElement('div');option.setAttribute('role','option');option.textContent=value;
            if(value==='Select One')option.setAttribute('aria-disabled','true');
            option.onclick=()=>{
              option.setAttribute('aria-selected','true');
              setTimeout(()=>{
                const updated=button.cloneNode();updated.textContent=value;updated.removeAttribute('aria-controls');
                button.replaceWith(updated);list.remove();
              },120);
            };
            list.append(option);
          }
          setTimeout(()=>document.body.append(list),button.id==='sms'?800:80);
        });
      </script>`}));
    await tab.goto(address);
    await tab.bringToFront();
    await panel.getByRole('button',{name:'Autofill',exact:true}).click();
    await panel.getByText('Application Questions · 12 fields · 10 required to fill',{exact:true}).waitFor();
    await panel.getByText('2 filled',{exact:true}).waitFor();
    assert.equal(await tab.locator('#relatives').textContent(),'Select One');
    assert.equal(await tab.locator('#now').textContent(),'Select One');
    await panel.getByRole('button',{name:'Set screening answers'}).click();
    const dialog=panel.getByRole('dialog',{name:'Set screening answers'});
    await dialog.getByRole('checkbox',{name:nationwideRoles[3]}).check();
    for(const [label,value] of [['Ability to perform this role’s essential functions','Yes'],['Employer-defined sponsorship now','No'],
      ['Employer-defined sponsorship in the future','Yes'],['Continuing outside employment or business','No'],
      ['Non-compete agreement','No'],['Non-solicitation agreement','Yes'],['For-profit board or advisory board service','No'],
      ['Relatives or affiliates working for this employer','No'],['Recruiter text messages','No']]) {
      await dialog.getByLabel(label,{exact:true}).selectOption(value);
    }
    await dialog.getByRole('button',{name:'Save and fill'}).click();
    await panel.getByText('Application Questions · 12 fields · 0 required to fill',{exact:true}).waitFor();
    const expectComplete=async()=>{
      await panel.getByText('12 filled',{exact:true}).waitFor();
      assert.deepEqual(await tab.locator('input[type=checkbox]').evaluateAll(nodes=>nodes.map(node=>node.checked)),[false,false,false,true]);
      assert.deepEqual(await tab.locator('button[aria-haspopup=listbox]').allTextContents(),
        ['Yes','Yes','Yes',answerOptions.now[1],answerOptions.future[0],'No','No','No','Yes','No',nationwideSms[1]]);
      assert.equal(await tab.evaluate(()=>window.submits),0);
    };
    await expectComplete();
    await tab.locator('#future').evaluate(control=>{control.textContent='Select One';});
    await panel.getByText('Application Questions · 12 fields · 1 required to fill',{exact:true}).waitFor();
    await panel.getByText('11 filled',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Set screening answers'}).click();
    assert.equal(await dialog.getByLabel('Employer-defined sponsorship in the future').inputValue(),'Yes');
    await dialog.getByRole('button',{name:'Save and fill'}).click();
    await expectComplete();

    await tab.reload();
    await panel.getByText('Application Questions · 12 fields · 12 required to fill',{exact:true}).waitFor();
    await panel.getByRole('button',{name:'Fill this page'}).click();
    await expectComplete();
  } finally {await close();}
});
test('Workday commits experience months through the calendar and repairs dates rejected at Save',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'workday-months');
  try {
    const tab=await context.newPage();
    const address=urls.workday.replace('R123','R479');
    const month=(id,label,shown)=>`<div data-automation-id="formField-${label==='From'?'startDate':'endDate'}"><fieldset>
      <legend>${label}<abbr aria-hidden="true">*</abbr></legend><div id="${id}" data-automation-id="dateInputWrapper" role="group">
      <input data-automation-id="dateSectionMonth-input" role="spinbutton" aria-label="Month" value="${shown?.[0]??''}">/
      <input data-automation-id="dateSectionYear-input" role="spinbutton" aria-label="Year" value="${shown?.[1]??''}">
      <button type="button" data-automation-id="dateIcon" aria-label="Calendar">Calendar</button></div>
      <p data-automation-id="inputAlert" hidden>The field ${label} is required and must have a value.</p></fieldset></div>`;
    await tab.route(address,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><h1>Workday experience fixture</h1>
      <h2 data-automation-id="pageHeaderTitle">My Experience</h2><main data-automation-id="applyFlowMyExpPage">
      <div data-automation-id="workExperience-1">${month('current-from','From',['05','2026'])}</div>
      <div data-automation-id="workExperience-2">${month('past-from','From')}${month('past-to','To',['05','2026'])}</div>
      <button type="button" id="save">Save and Continue</button></main><script>
        window.committed={};window.saves=[];window.calendarSelections=0;
        const monthNames=Array.from({length:12},(_,i)=>new Date(2020,i,1).toLocaleString('en',{month:'long'}));
        const boxes=()=>[...document.querySelectorAll('[data-automation-id=dateInputWrapper]')];
        document.getElementById('save').onclick=()=>{
          for(const box of boxes()) box.nextElementSibling.hidden=!!window.committed[box.id];
          window.saves.push(boxes().filter(box=>!window.committed[box.id]).map(box=>box.id));
        };
        document.addEventListener('click',event=>{
          const trigger=event.target.closest('[data-automation-id=dateIcon]');
          if(!trigger) return;
          const box=trigger.parentElement;
          const opened=document.querySelector('[data-automation-id=monthPicker]');
          if(opened) {opened.remove();return;}
          const picker=document.createElement('div');picker.dataset.automationId='monthPicker';document.body.append(picker);
          let year=2026;
          const render=()=>{
            picker.innerHTML='<div data-automation-id="monthPickerSpinner"><button type="button" data-automation-id="monthPickerLeftSpinner">Previous Year</button><span data-automation-id="monthPickerSpinnerLabel">'+year+'</span><button type="button" data-automation-id="monthPickerRightSpinner">Next Year</button></div><ul data-automation-id="monthPickerGrid"></ul>';
            picker.querySelector('[data-automation-id=monthPickerLeftSpinner]').onclick=()=>setTimeout(()=>{year--;render();},35);
            picker.querySelector('[data-automation-id=monthPickerRightSpinner]').onclick=()=>setTimeout(()=>{year++;render();},35);
            const grid=picker.querySelector('ul');
            monthNames.forEach((name,index)=>{
              const tile=document.createElement('li');tile.dataset.automationId='monthPickerTile';
              tile.dataset.uxiMonthpickerYear=year;tile.dataset.uxiMonthpickerMonth=index+1;
              const label=document.createElement('div');label.dataset.automationId='monthPickerTileLabel';label.setAttribute('role','button');label.textContent=name;
              tile.append(label);grid.append(tile);
              label.onclick=()=>{
                picker.remove();window.calendarSelections++;
                setTimeout(()=>{
                  const old=box.parentElement.parentElement, replacement=old.cloneNode(true);
                  const [mm,yyyy]=replacement.querySelectorAll('input');
                  mm.value=String(index+1).padStart(2,'0');yyyy.value=year;
                  replacement.querySelector('[data-automation-id=inputAlert]').hidden=true;
                  window.committed[box.id]=yyyy.value+'-'+mm.value;old.replaceWith(replacement);
                },100);
              };
            });
          };
          render();
        });
      </script>`}));
    await tab.goto(address);
    await tab.locator('#save').click();
    const ref=await starter(dashboard,tab,'workday');
    const {createFillPlan}=await import('../src/form-rules.js');
    // Preserve the month already displayed in the rejected first field, even when the profile differs.
    const profile={experience:[{start:'2026-04',current:true},{start:'2021-08',end:'2026-05'}]};
    assert.deepEqual(ref.inspection.fields.map(row=>[row.label,row.filled]),[
      ['From Month',false],['From Year',false],['From Month',false],['From Year',false],['To Month',false],['To Year',false]
    ]);
    const result=await rpc(dashboard,'form:fill',{...ref,plan:createFillPlan(ref.inspection.fields,{profile})});
    assert.deepEqual(result.unresolved,[]);
    assert.equal(result.results.filter(row=>row.state==='filled').length,6);
    await tab.locator('#save').click();
    assert.deepEqual(await tab.evaluate(()=>({committed:window.committed,saves:window.saves,selections:window.calendarSelections})),{
      committed:{'current-from':'2026-05','past-from':'2021-08','past-to':'2026-05'},saves:[['current-from','past-from','past-to'],[]],selections:3
    });
    const clean=await rpc(dashboard,'form:inspect',{tabId:ref.tabId});
    assert.deepEqual(createFillPlan(clean.fields,{profile}),[]);
  } finally {await close();}
});
test('Workday fills the two From segments from a closed-calendar snapshot',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'workday-snapshot-date');
  try {
    const tab=await context.newPage();
    const address=urls.workday.replace('R123','R480');
    await tab.route(address,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><h1>Workday experience fixture</h1>
      <main data-automation-id="applyFlowMyExpPage">${workdayFromMonthYear}</main>`}));
    await tab.goto(address);
    const ref=await starter(dashboard,tab,'workday');
    const {createFillPlan}=await import('../src/form-rules.js');
    const plan=createFillPlan(ref.inspection.fields,{profile:{experience:[{start:'2020-03',current:true}]}});
    const result=await rpc(dashboard,'form:fill',{...ref,plan});
    assert.deepEqual(result.results.map(row=>[row.label,row.state]),[['From Month','filled'],['From Year','filled']]);
    const inputs=tab.getByRole('spinbutton');
    assert.deepEqual(await inputs.evaluateAll(nodes=>nodes.map(node=>Number(node.value))),[3,2020]);
  } finally {await close();}
});

test('Workday validates visible text and dates, retries once and verifies a lazily mounted resume upload',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'workday-validation');
  try {
    const page=await context.newPage(), address=urls.workday.replace('R123','R482');
    await page.route(address,route=>route.fulfill({contentType:'text/html',body:workdayValidationForm}));
    await page.goto(address);
    const ref=await starter(dashboard,page,'workday');
    const {createFillPlan}=await import('../src/form-rules.js');
    const history={experience:[{title:'Programmer',employer:'Sandbox Labs'},
      {title:'Engineer',employer:'Sandbox Systems',location:'Chicago',current:true,description:'Build software.'}]};
    const prepared=await rpc(dashboard,'form:rows',{...ref,history});
    assert.deepEqual(prepared.issues,[]);
    assert.deepEqual(prepared.assignments.experience,{0:0,1:1});
    const plan=createFillPlan(prepared.fields,{
      profile:{...history,city:'Chicago',phone:'3125550147',education:[{start:'2024-01',end:'2026-06-14'}]},
      materials:{resume:{name:'fixture.pdf',data:Buffer.from('%PDF-1.4').toString('base64')}}
    });
    const result=await rpc(dashboard,'form:fill',{...ref,plan,tracePrompts:true});
    assert.deepEqual(await page.evaluate(()=>window.formState),
      {year:'2024',phone:'3125550147',fullDate:['06','14','2026']});
    assert.deepEqual(await page.evaluate(()=>window.typed),{year:'2024',phone:'3125550147',city:'Chicago'});
    assert.equal(await page.locator('#city').inputValue(),'Chicago');
    assert.deepEqual(await page.locator('#job1,#company1,#job2,#company2,#location2,#description2').evaluateAll(nodes=>nodes.map(node=>node.value)),
      ['Programmer','Sandbox Labs','Engineer','Sandbox Systems','Chicago','Build software.']);
    assert.equal(await page.locator('#current2').isChecked(),true);
    assert.deepEqual(result.results.filter(row=>row.state==='failed').map(row=>row.label),['City']);
    assert.deepEqual(result.unresolved.map(row=>row.label),['City']);
    assert.deepEqual(result.checks.filter(row=>row.ariaInvalid).map(row=>[row.label,row.errorText]),
      [['City','Error: Enter a supported city.']]);
    assert.equal(await page.locator('[data-automation-id="file-upload-item"]').innerText(),'fixture.pdf');
    assert.equal(result.results.find(row=>row.file==='fixture.pdf')?.state,'filled');
  } finally {await close();}
});

test('Workday fills a 14-question form from confirmed facts and keeps employer and role answers scoped',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'verified-screening');
  try {
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    const labels=verifiedScreeningLabels('Atlas Systems');
    await rpc(dashboard,'answers:save',{answers:[
      ['Are you a U.S. citizen?','No'],['Are you legally authorized to work in the United States?','Yes'],
      ['Will you require employer sponsorship in the United States in the future?','No'],
      [labels.government,'Yes'],[labels.military,'No'],[labels.debarment,'No'],[labels.clearance,'Yes'],[labels.relocate,'Yes']
    ].map(([question,value])=>({question,value}))});
    await dashboard.goto('chrome-extension://'+id+'/dashboard.html#profile/answers');
    const citizenship=dashboard.getByText('Citizenships and nationalities',{exact:true});
    await citizenship.waitFor();
    assert.equal(await dashboard.getByText('United States: No',{exact:true}).count(),1);
    await dashboard.getByRole('button',{name:'Set answer: Citizenships and nationalities'}).click();
    const citizenshipDialog=dashboard.getByRole('dialog');
    const countries=citizenshipDialog.getByLabel('Choose all countries of citizenship or nationality');
    await countries.selectOption('Canada');
    await countries.selectOption('Australia');
    await citizenshipDialog.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByText('Canada, Australia',{exact:true}).waitFor();
    // The saved list can render before the dialog, which repeats the question, is removed. A closed dialog leaves
    // the accessibility tree before it leaves the DOM, so wait for the element itself rather than its role.
    await dashboard.locator('dialog').filter({hasText:'Citizenships and nationalities'}).waitFor({state:'detached'});
    assert.equal(await citizenship.count(),1);
    assert.equal(await dashboard.getByText('Are you a citizen of the United States?',{exact:true}).count(),0);

    const tab=await context.newPage();
    const address=(brand,requisition)=>workday+'/en-US/'+brand+'_careers/job/US-MD/Engineer_'+requisition+'/apply';
    await tab.route(url=>url.hostname===new URL(workday).hostname&&url.pathname.endsWith('/apply'),route=>{
      const company=route.request().url().includes('atlas_systems')?'Atlas Systems':'Harbor Labs';
      const questions=Object.entries(verifiedScreeningLabels(company)).map(([key,label])=>
        `<div data-automation-id="formField-${key}"><label for="${key}">${label} *</label>
        <select id="${key}" required><option value="">Select One</option><option>Yes</option><option>No</option></select></div>`).join('');
      return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><title>Workday</title>
        <meta property="og:site_name" content="careers home"><h1>Engineer</h1>
        <script type="application/ld+json">{"@type":"JobPosting","title":"Engineer","jobLocation":{"address":{"addressCountry":"US"}}}</script>
        <h2 data-automation-id="pageHeaderTitle">Application Questions</h2>
        <main><form onsubmit="window.submits++;return false">${questions}<button type="submit">Submit application</button></form></main>
        <script>window.submits=0;</script>`});
    });
    const first=address('atlas_systems','R481');
    await tab.goto(first);
    const targetId=await tabId(dashboard,first);
    const inspection=await rpc(dashboard,'form:inspect',{tabId:targetId});
    assert.equal(inspection.job.company,'Atlas Systems');
    const {application}=await rpc(dashboard,'form:prepare',{tabId:targetId,inspection,job:{...inspection.job,company:'careers home'}});
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    await tab.bringToFront();
    const fill=panel.getByRole('button',{name:/^(Autofill|Fill this page)$/});
    const remaining=count=>panel.getByText('Application Questions · 14 fields · '+count+' required to fill',{exact:true});
    const values=()=>tab.locator('select').evaluateAll(nodes=>Object.fromEntries(nodes.filter(node=>node.value).map(node=>[node.id,node.value])));
    const confirmed={employer:'No',authorized:'Yes',us:'No',uk:'No',au:'Yes',multi:'Yes',government:'Yes',military:'No',debarment:'No',clearance:'Yes',relocate:'Yes'};
    await fill.click();
    await remaining(3).waitFor();
    assert.equal((await getApp(dashboard,application.id)).company,'Atlas Systems');
    assert.deepEqual(await values(),confirmed);
    await panel.getByRole('button',{name:'Set screening answers'}).click();
    const dialog=panel.getByRole('dialog',{name:'Set screening answers'});
    for(const [name,value] of [['Relatives or significant relationships at this employer','No'],
      ['Future work authorization','Yes'],['Obligations affecting this role','No']]) {
      await dialog.getByLabel(name,{exact:true}).selectOption(value);
    }
    await dialog.getByRole('button',{name:'Save and fill'}).click();
    await remaining(0).waitFor();
    assert.deepEqual(await values(),{...confirmed,employer:'No',relationships:'No',future:'Yes',obligations:'No'});
    assert.equal(await tab.evaluate(()=>window.submits),0);
    await tab.goto(address('atlas_systems','R482'));
    await remaining(14).waitFor();
    await fill.click();
    await remaining(2).waitFor();
    assert.deepEqual(await values(),{...confirmed,employer:'No',relationships:'No'});
    await tab.goto(address('harbor_labs','R483'));
    await remaining(14).waitFor();
    await fill.click();
    await remaining(3).waitFor();
    assert.deepEqual(await values(),confirmed);
  } finally {await close();}
});
test('Workday education and skills use the live input and the owning option list',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'workday-education-skills');
  try {
    const tab=await context.newPage();
    const address=urls.workday.replace('R123','R478');
    const prompt=(id,label)=>`<div data-automation-id="formField-${label==='Skills'?'skills':'fieldOfStudy'}"><label for="${id}">${label}</label>
      <div data-automation-id="multiSelectContainer" data-widget="${id}"><input id="${id}" data-uxi-widget-type="selectinput" data-uxi-multiselect-id="${id}" placeholder="Search"></div></div>`;
    const education=[1,2,3].map(index=>`<div data-automation-id="education-${index}">
      <div data-automation-id="formField-degree"><label for="degree${index}">Degree *</label>
        <button type="button" id="degree${index}" aria-haspopup="listbox" aria-required="true">Select One</button></div>
      ${prompt('study'+index,'Field of Study')}</div>`).join('');
    await tab.route(address,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><h1>Workday experience fixture</h1>
      <h2 data-automation-id="pageHeaderTitle">My Experience</h2><main data-automation-id="applyFlowMyExpPage">
      <form onsubmit="window.meshjobSubmits++;return false">${education}${prompt('skills--skills','Skills')}
      <button type="submit">Submit application</button></form></main><script>
        window.meshjobSubmits=0;window.skillQueries=[];window.otherClicks=0;
        const menu=(owner,names,onChoose)=>{
          const list=document.createElement('div');list.id=owner+'-list';list.setAttribute('role','listbox');list.dataset.automationId='activeListContainer';
          list.replaceChoices=labels=>{
            list.replaceChildren();
            for(const text of labels) {
              const option=document.createElement('div');option.setAttribute('role','option');
              option.setAttribute('aria-setsize',labels.length);
              if(text==='Select One') option.setAttribute('aria-disabled','true');
              option.innerHTML='<div data-automation-id="promptLeafNode" data-uxi-multiselect-id="'+owner+'"><div data-automation-id="promptOption"></div></div>';
              const label=option.querySelector('[data-automation-id=promptOption]');label.dataset.automationLabel=text;label.textContent=text;
              if(text==='ML') {
                const checkbox=document.createElement('input');checkbox.type='checkbox';
                checkbox.onchange=()=>onChoose(text);option.append(checkbox);
              } else label.onclick=()=>onChoose(text);
              list.append(option);
            }
          };
          list.replaceChoices(names);document.body.append(list);return list;
        };
        menu('unrelated',['Python'],()=>window.otherClicks++);
        for(const button of document.querySelectorAll('[aria-haspopup=listbox]')) button.onclick=()=>{
          const list=menu(button.id,['Select One','Bachelor of Arts (B.A.)','Bachelor of Science (B.S.)','Master of Arts (M.A.)','Master of Science (M.S.)','Master of Business Administration (MBA)','Other'],label=>{
            list.remove();button.removeAttribute('aria-controls');setTimeout(()=>button.textContent=label,45);
          });
          button.setAttribute('aria-controls',list.id);
        };
        for(const widget of document.querySelectorAll('[data-widget]')) {
          const id=widget.dataset.widget, skill=id==='skills--skills';
          const token=label=>{
            const selected=document.createElement('div');selected.dataset.automationId='selectedItem';selected.textContent=label;
            widget.append(selected);
          };
          if(skill) token('Kubernetes');
          const activate=idle=>{
            const input=idle.cloneNode();input.dataset.automationId='searchBox';idle.replaceWith(input);input.focus();
            const list=menu(id,skill?[]:['Partial List (First 500 Entries)','All'],label=>{
              token(label);list.remove();input.value='';
            });
            let query='';
            input.oninput=()=>{const entered=input.value;setTimeout(()=>query=entered,0);};
            input.onkeyup=event=>{
              if(event.key!=='Enter'||query!==input.value||!query) return;
              const term=query;
              if(skill) window.skillQueries.push(term);
              setTimeout(()=>{
                if(input.value!==term||!list.isConnected) return;
                if(skill) list.replaceChoices(({Python:['Python (Programming Language)','Python IDLE'],PyTorch:['PyTorch'],
                  Go:['Go To Market'],Golang:['Golang'],LLM:['LLM Evaluation'],ML:['ML']})[term]??['No Items.']);
                else list.replaceChoices(term==='Computer Science'?['Computer Science','Computer Science Technology']:['Mechanical Engineering']);
              },100);
            };
            input.onkeydown=event=>{
              if(event.key!=='Escape') return;
              list.remove();input.replaceWith(idle);idle.value='';
            };
          };
          const idle=widget.querySelector('input');idle.onclick=()=>activate(idle);
        }
      </script>`}));
    await tab.goto(address);
    const ref=await starter(dashboard,tab,'workday');
    const {createFillPlan}=await import('../src/form-rules.js');
    const profile={education:[{degree:'Master of Science',field:'Computer Science'},{degree:'Master of Engineering',field:'Mechanics'},
      {degree:'Bachelor of Engineering',field:'Engineering Mechanics'}],skills:['Python','Go','LLM','PyTorch','Kubernetes','Machine Learning']};
    const result=await rpc(dashboard,'form:fill',{...ref,plan:createFillPlan(ref.inspection.fields,{profile})});
    assert.deepEqual(await tab.locator('[aria-haspopup=listbox]').allTextContents(),['Master of Science (M.S.)','Other','Other']);
    assert.deepEqual(await tab.locator('[data-widget^=study] [data-automation-id=selectedItem]').allTextContents(),['Computer Science']);
    assert.deepEqual(await tab.locator('[data-widget="skills--skills"] [data-automation-id=selectedItem]').allTextContents(),
      ['Kubernetes','Python (Programming Language)','Golang','PyTorch','ML']);
    assert.deepEqual(await tab.evaluate(()=>[window.skillQueries,window.otherClicks,window.meshjobSubmits]),
      [['Python','Go','Golang','LLM','Large Language Model','PyTorch','ML'],0,0]);
    assert.deepEqual(result.results.map(({label,state})=>[label,state]),[['Degree','filled'],['Field of Study','filled'],['Degree','filled'],
      ['Field of Study','failed'],['Degree','filled'],['Field of Study','failed'],['Skills','failed']]);
    assert.match(result.results.at(-1).error,/Selected 5 of 6 skills\. No confirmed match: LLM\./);
    assert.deepEqual(result.unresolved,[]);
  } finally {await close();}
});
test('Workday completes imported education and finds general resume attachments and LinkedIn',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'workday-experience-sections');
  try {
    const profile={website:'https://example.invalid/portfolio',linkedin:'https://www.linkedin.com/in/fixture',
      education:[
        {school:'Example University',degree:'Master of Engineering',start:'2020-09',end:'2023-06',gpa:'3.86'},
        {school:'Example University',degree:'Bachelor of Engineering',start:'2016-09',end:'2020-06',gpa:'3.67'}
      ]};
    await rpc(dashboard,'settings:update',{config:{...defaultConfig,profile}});
    await dashboard.evaluate(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('meshjob');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('materials','readwrite');
        tx.objectStore('materials').put({id:'fixture-swe',type:'resume',name:'swe.pdf',label:'SWE',revision:2,
          blob:new Blob(['%PDF-1.4\n%%EOF'],{type:'application/pdf'})});
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>reject(tx.error);
      };
    }));
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const tab=await context.newPage(),address=urls.workday.replace('R123','R479');
    const education=(i,degree,end)=>`<div role="group" aria-labelledby="Education-${i}-panel">
      <h5 id="Education-${i}-panel">Education ${i}</h5>
      <label for="school${i}">School or University *</label><input id="school${i}" value="Example University">
      <div data-automation-id="formField-degree"><label for="degree${i}">Degree *</label>
      <button type="button" id="degree${i}" aria-haspopup="listbox">${degree}</button></div>
      <label for="gpa${i}">Overall Result (GPA)</label><input id="gpa${i}">
      <div data-automation-id="formField-educationTo"><label>To (Actual or Expected)</label>
      <div data-automation-id="dateInputWrapper"><input id="end${i}" data-automation-id="dateSectionYear-input" value="${end}"></div></div></div>`;
    await tab.route(address,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><title>Workday experience</title>
      <meta property="og:site_name" content="Sandbox Employer"><h1>Software Engineer</h1><h2 data-automation-id="pageHeaderTitle">My Experience</h2>
      <main data-automation-id="applyFlowMyExpPage"><form onsubmit="window.submits++;return false">
        <div role="group" aria-labelledby="Education-section"><h4 id="Education-section">Education</h4>
          ${education(1,'BEng','')}${education(2,'Master’s Degree','2023')}
          <button type="button" data-automation-id="add-button" onclick="window.extraRows++">Add Another</button>
        </div>
        <div role="group" aria-labelledby="attachment-section"><h4 id="attachment-section">Attachments</h4>
          <p>Please attach all relevant documents such as a resume/CV, cover letter or reference letter.</p>
          <div><label>Upload a file (5MB max)</label><input id="file" type="file" accept=".pdf"
            data-automation-id="file-upload-input-ref" style="display:none"><button type="button">Select files</button></div>
        </div>
        <div role="group" aria-labelledby="links-section"><h4 id="links-section">LinkedIn</h4>
          <p>Add any relevant websites.</p><button id="add-link" type="button" data-automation-id="add-button">Add</button>
        </div>
        <div data-automation-id="websitesSection"><h4>Websites</h4>
          <div data-automation-id="websites-1"><label for="portfolio">URL</label><input id="portfolio" type="url"></div>
        </div>
        <button type="submit">Save and Continue</button></form></main>
      <script>
        window.uploads=window.links=window.extraRows=window.submits=0;
        const file=document.getElementById('file');
        file.onchange=event=>{
          const input=event.currentTarget,name=input.files[0].name;
          const replacement=input.cloneNode();replacement.onchange=input.onchange;
          input.replaceWith(replacement);window.uploads++;
          setTimeout(()=>{
            const item=document.createElement('div');
            item.dataset.automationId='file-upload-item';item.textContent=name;
            replacement.parentElement.after(item);
          },150);
        };
        const add=document.getElementById('add-link');
        add.onclick=()=>{
          window.links++;
          add.insertAdjacentHTML('beforebegin','<div role="group" aria-labelledby="LinkedIn-1-panel"><h5 id="LinkedIn-1-panel">LinkedIn 1</h5><label for="link">URL</label><input id="link" type="url"></div>');
          add.textContent='Add Another';
        };
      </script>`}));
    await tab.goto(address);
    await tab.bringToFront();
    const fill=panel.getByRole('button',{name:/^(Autofill|Fill this page)$/});
    const inspection=await rpc(dashboard,'form:inspect',{tabId:await tabId(dashboard,address)});
    assert.deepEqual(inspection.fields.filter(row=>row.group?.kind==='education').map(row=>[row.label,row.filled]),[
      ['School or University',true],['Degree',true],['Overall Result (GPA)',false],['To (Actual or Expected) Year',false],
      ['School or University',true],['Degree',true],['Overall Result (GPA)',false],['To (Actual or Expected) Year',true]
    ]);
    await panel.getByRole('combobox',{name:'Resume'}).getByRole('option',{name:'SWE · v2'}).waitFor({state:'attached'});
    await fill.click();
    await until(async()=>await tab.locator('#link').inputValue({timeout:500}).catch(()=>null)===profile.linkedin,12000);
    await fill.waitFor();
    assert.deepEqual(await tab.locator('[id^=gpa]').evaluateAll(nodes=>nodes.map(node=>node.value)),['3.67','3.86'],
      await panel.locator('main').innerText());
    assert.equal(await tab.locator('#portfolio').inputValue(),profile.website);
    assert.deepEqual(await tab.locator('[data-automation-id="file-upload-item"]').allTextContents(),['swe.pdf']);
    assert.equal(await panel.getByRole('heading',{name:'Could not fill'}).count(),0);
    await panel.getByText(/^\d+ fields with values$/).waitFor();
    await fill.click();
    await fill.waitFor();
    assert.deepEqual(await tab.evaluate(()=>[window.uploads,window.links,window.extraRows,window.submits]),[1,1,0,0]);
  } finally {await close();}
});
test('Greenhouse commits phone country and city suggestions and reads them back',async()=>{
  const {context,dashboard,close}=await contextFor(baseDist,'greenhouse-contact');
  try {
    const tab=await context.newPage();
    const url=green+'/'+slug+'/jobs/9000000140';
    const field=(id,label,required)=>`<div class="select-shell"><label for="${id}">${label}</label>
      <div class="select__control"><div class="select__value-container"><div class="select__input-container">
        <input id="${id}" class="select__input" role="combobox" aria-required="${required}" aria-expanded="false">
      </div></div></div></div>`;
    await tab.route(url,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><h1>Greenhouse contact fixture</h1>
      <form onsubmit="window.meshjobSubmits++;return false">
        <fieldset class="phone-input"><div class="phone-input__country">${field('country','Country',true)}</div>
          <div class="phone-input__phone"><label for="phone">Phone</label><input id="phone" type="tel" required></div></fieldset>
        ${field('candidate-location','Location (City)',false)}<button type="submit">Submit application</button>
      </form><script>
        window.meshjobSubmits=0;
        const phone=document.getElementById('phone');
        phone.oninput=()=>{if(phone.dataset.country==='us'&&/^\\d{10}$/.test(phone.value))
          phone.value=phone.value.replace(/^(\\d{3})(\\d{3})(\\d{4})$/,'($1) $2-$3');};
        for(const input of document.querySelectorAll('.select__input')) {
          const country=input.id==='country';
          const listId='react-select-'+input.id+'-listbox';
          const list=()=>document.getElementById(listId);
          const close=()=>{list()?.remove();input.removeAttribute('aria-controls');input.setAttribute('aria-expanded','false');input.value='';};
          const add=(label,iso,code)=>{
            const option=document.createElement('div');option.setAttribute('role','option');
            const flag=iso?'<span class="iti__flag iti__'+iso+'"></span>':'';
            option.innerHTML=flag+label;
            option.onclick=()=>{
              close();
              if(country) phone.dataset.country=iso;
              setTimeout(()=>{
                const selected=document.createElement('div');selected.className='select__single-value';
                selected.innerHTML=country?flag+code:label;
                input.parentElement.before(selected);
              },120);
            };
            list()?.append(option);
          };
          input.onmouseup=()=>{
            if(list()) return close();
            const popup=document.createElement('div');popup.id=listId;popup.setAttribute('role','listbox');
            input.closest('.select-shell').append(popup);input.setAttribute('aria-controls',listId);input.setAttribute('aria-expanded','true');
            if(country) for(const [name,iso,code] of [['United States','us','+1'],['U.S. Virgin Islands','vi','+1'],['Canada','ca','+1'],['China','cn','+86']])
              add(name+' '+code,iso,code);
          };
          input.onfocusout=close;
          if(!country) input.oninput=()=>{if(input.value==='Madison') setTimeout(()=>{
            if(input.value==='Madison') {add('Madison, Alabama, United States');add('Madison, Wisconsin, United States');}
          },160);};
        }
      </script>`}));
    const {createFillPlan}=await import('../src/form-rules.js');
    for(const [country,phoneCountry,iso,code,shownPhone] of [
      ['United States',undefined,'us','+1','(202) 555-0147'],
      ['Canada','+1','ca','+1','2025550147'],
      ['United States','+86','cn','+86','2025550147'],
      ['', '+1',null,null,'2025550147']
    ]) {
      await tab.goto(url);
      const ref=await starter(dashboard,tab,'greenhouse');
      const profile={country,phoneCountry,phone:'2025550147',city:'Madison',region:'WI'};
      const plan=createFillPlan(ref.inspection.fields,{profile});
      const result=await rpc(dashboard,'form:fill',{...ref,plan});
      assert.deepEqual(result.results.map(row=>[row.label,row.state]),[
        ['Country',iso?'filled':'failed'],['Phone','filled'],['Location (City)','filled']
      ]);
      const selected=tab.locator('.phone-input__country .select__single-value');
      assert.equal(await selected.count(),iso?1:0);
      if(iso) {
        assert.equal(await selected.locator('.iti__flag.iti__'+iso).count(),1);
        assert.equal(await selected.textContent(),code);
      }
      assert.equal(await tab.locator('#phone').inputValue(),shownPhone);
      assert.equal(await tab.locator('#candidate-location').inputValue(),'');
      assert.equal(await tab.locator('.select-shell').last().locator('.select__single-value').textContent(),'Madison, Wisconsin, United States');
      const rescan=await rpc(dashboard,'form:inspect',{tabId:ref.tabId});
      assert.deepEqual(rescan.fields.map(row=>row.filled),[!!iso,true,true]);
      assert.deepEqual(createFillPlan(rescan.fields,{profile}).map(row=>row.id),iso?[]:[rescan.fields[0].id]);
      assert.equal(await tab.evaluate(()=>window.meshjobSubmits),0);
    }
  } finally {await close();}
});
async function planFor(inspection,{workday=false}={}) {
  const {createFillPlan}=await import('../src/form-rules.js');
  return createFillPlan(inspection.fields,{
    profile:defaultConfig.profile,job:{company:'Sandbox Employer',location:'San Francisco, CA'},answers:[
      {verified:true,scope:'global',type:'radio',questionKey:'are you authorized to work',value:'Yes'},
      {verified:true,scope:'global',type:'radio',questionKey:'Are you legally authorized to work in the United States?',value:'Yes'},
      {verified:true,scope:'global',type:'checkboxes',questionKey:'How did you hear about us?',value:'Event, Media Interview, or other PR'},
      {verified:true,scope:'global',type:'any',questionKey:'Text message updates about your applications',value:'No'},
      {verified:true,scope:'global',type:'any',questionKey:'How many days a week can you work in the office?',value:'3 days'}
    ],materials:{resume:{name:'fixture.pdf',data:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}}
  });
}
test('dynamic Greenhouse choices reuse one profile and retain confirmed values on a second pass',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'greenhouse-reusable-answers');
  try {
    const tab=await context.newPage(), url=green+'/'+slug+'/jobs/9000129';
    const dropdown=(key,label,multiple=false)=>`<div class="shell"><label for="${key}">${label}</label>
      <div class="select__control"><div class="select__value-container${multiple?' select__value-container--is-multi':''}">
        <input id="${key}" class="select__input" role="combobox" aria-required="true" aria-expanded="false">
      </div></div></div>`;
    await tab.route(url,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><main><h1>Greenhouse screening fixture</h1><form>
      <label for="name">Legal Name</label><input id="name" required>
      ${dropdown('degree','Degree')}${dropdown('source','How did you first hear about this role?')}
      ${dropdown('race','How would you describe your racial/ethnic background? (mark all that apply)',true)}
      ${dropdown('language','What is your preferred coding language for a technical interview?')}
      ${dropdown('age','At the time of application, are you 18+ years of age?')}
      ${dropdown('start','When will you be available to start full-time employment?')}
      <button type="submit">Submit application</button></form></main><script>
      const lists={degree:['Masters',"Master's Degree",'Master of Arts'],source:['LinkedIn','Other'],race:['East Asian','White or European','I don’t wish to answer'],language:['C++','C#','Python 3'],age:['Yes','No'],start:['Available to Start Immediately','Summer 2032','Fall 2032']};
      for(const input of document.querySelectorAll('.select__input')) {
        const id='options-'+input.id, popup=()=>document.getElementById(id);
        const close=()=>{popup()?.remove();input.removeAttribute('aria-controls');input.setAttribute('aria-expanded','false');input.value='';};
        const load=()=>{
          const list=popup();if(!list)return;
          list.replaceChildren();
          for(const name of lists[input.id].filter(name=>!input.value||name.toLowerCase().includes(input.value.toLowerCase()))) {
            if([...input.parentElement.querySelectorAll('.select__multi-value__label')].some(chip=>chip.textContent===name))continue;
            const option=document.createElement('div');option.setAttribute('role','option');option.textContent=name;
            option.onclick=()=>{
              close();
              setTimeout(()=>{
                const chip=document.createElement('div');chip.className=input.id==='race'?'select__multi-value__label':'select__single-value';
                chip.textContent=name;input.before(chip);
              },80);
            };
            list.append(option);
          }
        };
        input.onmouseup=()=>{
          if(popup())return;
          const list=document.createElement('div');list.id=id;list.setAttribute('role','listbox');
          input.closest('.shell').append(list);input.setAttribute('aria-controls',id);input.setAttribute('aria-expanded','true');
          setTimeout(load,120);
        };
        input.oninput=()=>setTimeout(load,120);
        input.onkeydown=event=>{if(event.key==='Escape')close();};
      }
      </script>`}));
    await tab.goto(url);
    const ref=await starter(dashboard,tab,'greenhouse');
    const suggested=await dashboard.evaluate(({id,revision,url,ids})=>chrome.tabs.sendMessage(id,{type:'form:suggestion-options',revision,url,ids}),
      {id:ref.tabId,revision:ref.revision,url:ref.page,ids:ref.inspection.fields.map(field=>field.id)});
    assert.equal(suggested.ok,true,suggested.error);
    assert.deepEqual(suggested.value.find(row=>row.label.includes('interview')).options,['C++','C#','Python 3']);
    assert.ok(!suggested.value.some(row=>row.label.includes('18+')||row.label.includes('racial')));
    const {createFillPlan,fieldQuestion,sponsorshipQuestion}=await import('../src/form-rules.js');
    const saved=(question,value)=>({id:question,question,questionKey:fieldQuestion(question),verified:true,scope:'global',type:'any',value});
    const planOptions={profile:{givenName:'Taylor',familyName:'Example',education:[{degree:'Master of Science'}]},job:{source:'SpeedyApply',countries:['United States']},
      answers:[saved('Race','East Asian; White'),saved('Are you at least 18 years of age?','Yes'),saved('Preferred interview programming language','C++'),saved('Earliest start date','2032-09-15')]};
    const fill=await rpc(dashboard,'form:fill',{...ref,plan:createFillPlan(ref.inspection.fields,planOptions)});
    assert.deepEqual(fill.results.map(row=>row.state),Array(7).fill('filled'),JSON.stringify(fill.results));
    assert.deepEqual(await tab.locator('.select__single-value,.select__multi-value__label').allTextContents(),["Master's Degree",'Other','East Asian','White or European','C++','Yes','Fall 2032']);
    await tab.locator('#name').fill('Edited individually');
    const rescan=await rpc(dashboard,'form:inspect',{tabId:ref.tabId});
    assert.deepEqual(createFillPlan(rescan.fields,planOptions),[]);
    assert.equal(await tab.locator('#name').inputValue(),'Edited individually');

    const combined=sponsorshipQuestion('United States');
    await putInStore(dashboard,'answers',saved(combined,'Yes'));
    await putInStore(dashboard,'answers',saved('Why Example?','A previously saved employer answer.'));
    await putInStore(dashboard,'answers',saved('First and Last Name','Taylor Example'));
    await putInStore(dashboard,'answers',saved('Earliest start date','Fall 2032'));
    await rpc(dashboard,'settings:update',{config:{profile:{givenName:'Taylor',familyName:'Example'}}});
    assert.equal(await rpc(dashboard,'answers:save',{applicationId:ref.applicationId,answers:[{
      question:'Why are you interested in this opportunity?',value:'A newly saved application answer.',type:'textarea',scope:'global'
    },{question:'Earliest start date',value:'2033-09-15',type:'date'}]}),2);
    await dashboard.bringToFront();
    await dashboard.goto('chrome-extension://'+id+'/dashboard.html#profile/answers');
    const row=dashboard.locator('.answer-row').filter({hasText:'Employer sponsorship · United States'});
    await row.waitFor();
    assert.equal(await row.count(),1);
    assert.match(await row.innerText(),/Timing not set/);
    assert.equal(await dashboard.getByText(combined,{exact:true}).count(),0);
    await row.getByRole('button',{name:/^Edit/}).click();
    const modal=dashboard.getByRole('dialog');
    await modal.getByLabel('Required now',{exact:true}).selectOption('No');
    await modal.getByLabel('Required in the future').selectOption('Yes');
    await modal.getByRole('button',{name:'Save',exact:true}).click();
    await until(async()=>await row.textContent().then(text=>text.includes('Now: No · Future: Yes')));
    assert.equal(await dashboard.getByText(combined,{exact:true}).count(),0);
    assert.equal(await dashboard.getByText('Why Example?',{exact:true}).count(),0);
    assert.equal(await dashboard.getByText('Why are you interested in this opportunity?',{exact:true}).count(),0);
    assert.equal(await dashboard.getByText('First and Last Name',{exact:true}).count(),0);
    const start=dashboard.locator('.answer-row').filter({hasText:'When are you available to start full-time work?'});
    await start.getByRole('button',{name:/^Edit/}).click();
    const picker=modal.getByLabel('Earliest start date',{exact:true});
    assert.equal(await picker.getAttribute('type'),'date');
    assert.equal(await picker.inputValue(),'');
    await modal.getByText('Previously saved: Fall 2032',{exact:true}).waitFor();
    await picker.fill('2032-09-15');
    await modal.getByRole('button',{name:'Save',exact:true}).click();
    await start.getByText('2032-09-15',{exact:true}).waitFor();
    await dashboard.goto('chrome-extension://'+id+'/dashboard.html#tracker/'+ref.applicationId);
    await dashboard.getByText('Saved application answers',{exact:true}).click();
    await dashboard.getByText('A newly saved application answer.',{exact:true}).waitFor();
    await dashboard.getByText('2033-09-15',{exact:true}).waitFor();
    await dashboard.goto('chrome-extension://'+id+'/dashboard.html#tracker');
    await dashboard.locator('details.menu summary').first().click();
    await dashboard.getByRole('button',{name:'Previous application answers',exact:true}).click();
    await dashboard.getByRole('dialog').getByText('A previously saved employer answer.',{exact:true}).waitFor();
  } finally {await close();}
});
async function measureWarm(dashboard) {
  return dashboard.evaluate(()=>new Promise(resolve=>{
    performance.clearMarks('meshjob-render');
    const started=performance.now();
    const item=[...document.querySelectorAll('nav a')].find(a=>a.textContent==='Discover');
    item.click();
    const render=()=>{
      const entries=performance.getEntriesByName('meshjob-render');
      if(entries.length) {resolve(entries.at(-1).startTime-started);return;}
      requestAnimationFrame(render);
    };
    requestAnimationFrame(render);
  }));
}

test('fresh production build runs with only job-site host grants and no credentials or external account',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'production-profile');
  dashboard.setDefaultTimeout(6500);
  try {
    const manifest=await dashboard.evaluate(()=>chrome.runtime.getManifest());
    const permissions=await dashboard.evaluate(()=>chrome.permissions.getAll());
    const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
    assert.equal(manifest.version,version);assert.equal(manifest.oauth2,undefined);
    const publicKey=await readFile(new URL('../scripts/extension-public-key.txt',import.meta.url),'utf8');
    assert.equal(manifest.key,publicKey.trim());
    const {ATS_ORIGINS,LIST_ORIGINS}=await import('../src/domain.js');
    const {ATLASSIAN_BOARD_ORIGINS,JIBE_BOARD_ORIGINS,OFFICIAL_FEED_ORIGINS,ORACLE_BOARD_ORIGINS,PUBLIC_CAREER_INDEXES}=await import('../src/default-job-boards.js');
    const {BUNDLED_LEAD_ORIGINS}=await import('../src/priority-employers.js');
    const grantedHosts=new Set((permissions.origins??[]).filter(origin=>!origin.startsWith('chrome-extension://'))
      .map(origin=>origin.replace(/^(https:\/\/[^/]+)\/.*$/,'$1/*')));
    const bundledHosts=new Set([...ATS_ORIGINS,...LIST_ORIGINS,...PUBLIC_CAREER_INDEXES.map(row=>row.origin+'/*'),
      ...ORACLE_BOARD_ORIGINS,...JIBE_BOARD_ORIGINS,...ATLASSIAN_BOARD_ORIGINS,...OFFICIAL_FEED_ORIGINS,...BUNDLED_LEAD_ORIGINS,
      // Amazon's applicant portal, only for its submit success page.
      'https://'+AMAZON_PORTAL_HOST+'/*']);
    assert.deepEqual([...grantedHosts].sort(),[...bundledHosts].sort(),JSON.stringify(permissions));
    await dashboard.getByRole('searchbox',{name:'Search roles or companies'}).waitFor();
    assert.equal(await dashboard.getByRole('button',{name:'Set up discovery'}).count(),0);
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    await dashboard.getByRole('heading',{name:'Tracker',exact:true}).waitFor();
    await dashboard.getByRole('button',{name:'Add application'}).first().click();
    await dashboard.getByLabel('Company',{exact:true}).fill('Fixture Health');
    await dashboard.getByLabel('Job title',{exact:true}).fill('Clinical Coordinator');
    await dashboard.getByLabel('Notes',{exact:true}).fill('A sandbox application.');
    await dashboard.getByLabel('Level',{exact:true}).selectOption('Entry');
    await dashboard.getByLabel('Priority',{exact:true}).selectOption('High');
    await dashboard.getByLabel('Workplace type',{exact:true}).selectOption('Hybrid');
    const date=new Date();
    const localTime=new Date(date.getTime()-date.getTimezoneOffset()*60_000).toISOString().slice(0,16);
    await dashboard.getByLabel('Actual submission date · optional').fill(localTime);
    await dashboard.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByRole('button',{name:'Clinical Coordinator',exact:true}).waitFor();
    await dashboard.getByRole('columnheader',{name:'Level'}).waitFor();
    for(const name of ['Resume','Source']) await dashboard.getByRole('columnheader',{name,exact:true}).waitFor();
    await dashboard.screenshot({path:join(run,'tracker-table.png')});
    await dashboard.locator('.segmented').getByRole('button',{name:'Status',exact:true}).click();
    await dashboard.locator('.status-group').getByRole('heading',{name:/Applied/}).waitFor();
    assert.equal(await dashboard.getByRole('button',{name:'Calendar',exact:true}).count(),0);
    await dashboard.getByRole('button',{name:'Table',exact:true}).click();
    await dashboard.getByRole('link',{name:'Stats',exact:true}).click();
    await dashboard.getByRole('heading',{name:'Stats',exact:true}).waitFor();
    await dashboard.getByRole('button',{name:'Month',exact:true}).click();
    assert.equal(await dashboard.getByRole('button',{name:'Month',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await dashboard.locator('.metric strong').first().innerText(),'1');
    await dashboard.screenshot({path:join(run,'stats-month.png')});
    await dashboard.getByRole('link',{name:'Settings',exact:true}).click();
    await dashboard.getByRole('button',{name:'Search active',exact:false}).click();
    await dashboard.getByLabel('Mode',{exact:true}).selectOption('Paused');
    await dashboard.getByRole('button',{name:'Update',exact:true}).click();
    await dashboard.getByRole('button',{name:'Search paused',exact:false}).first().waitFor();
    assert.deepEqual(await dashboard.evaluate(()=>chrome.alarms.getAll()),[]);
    await dashboard.getByRole('link',{name:'Discover',exact:true}).click();
    const postedAt=new Date().toISOString();
    for(const [id,title,location,company='Fixture Employer'] of [
      // A title no live board posts: this run reads real boards, and a live "Software Engineer" would make the
      // exact-name lookup below ambiguous.
      ['local-engineer','Software Engineer, Fixture Ledger','Chicago, Illinois'],
      ['foreign-engineer','Backend Engineer','Tokyo, Japan'],
      ['local-diagnostics','Diagnostics Engineer','Chicago, Illinois'],
      ['company-qualcomm','Circuit Engineer','San Diego, CA','Qualcomm'],
      ['title-qualcomm','Qualcomm Platform Tester','Toronto, Canada']
    ]) {
      const url='https://example.com/jobs/'+id;
      await putInStore(dashboard,'jobs',{id,title,location,url,urls:[url],keys:[],sourceIds:[],members:{},
        active:true,official:true,company,postedAt,firstSeenAt:postedAt});
    }
    await dashboard.reload();
    await dashboard.getByRole('button',{name:'Diagnostics Engineer',exact:true}).waitFor();
    const localSearch=dashboard.getByRole('searchbox',{name:'Search roles or companies'});
    await localSearch.fill('Qualcomm');
    await dashboard.getByRole('button',{name:'Circuit Engineer',exact:true}).waitFor();
    assert.equal(await dashboard.getByRole('button',{name:'Qualcomm Platform Tester',exact:true}).count(),0);
    await localSearch.fill('');
    await dashboard.getByRole('button',{name:'Preferences',exact:true}).click();
    const titles=dashboard.getByRole('textbox',{name:'Target job titles'});
    await titles.fill('Software Engineer');await titles.press('Enter');
    await titles.fill('Data Analyst');await titles.press('Enter');
    await titles.fill('[{"interestingType":"INDUSTRY"}]');
    assert.equal(await titles.inputValue(),'');
    assert.equal(await dashboard.getByRole('combobox',{name:'Choose countries',exact:true}).count(),0);
    await dashboard.getByRole('combobox',{name:'Choose regions or cities',exact:true}).selectOption('Illinois');
    await dashboard.getByRole('combobox',{name:'Choose level'}).selectOption('Entry');
    await dashboard.getByRole('button',{name:'Save preferences'}).click();
    await dashboard.getByRole('dialog',{name:'Preferences'}).waitFor({state:'hidden'});
    await dashboard.getByRole('button',{name:'Diagnostics Engineer',exact:true}).waitFor({state:'hidden'});
    assert.equal(await dashboard.getByRole('button',{name:'Backend Engineer',exact:true}).count(),0);
    await dashboard.getByRole('button',{name:'Software Engineer, Fixture Ledger',exact:true}).waitFor();
    await dashboard.getByRole('button',{name:'Preferences',exact:true}).click();
    await dashboard.getByRole('button',{name:'Remove Software Engineer'}).waitFor();
    await dashboard.getByRole('button',{name:'Remove Data Analyst'}).waitFor();
    await dashboard.getByRole('button',{name:'Remove Illinois'}).waitFor();
    assert.equal(await dashboard.getByText('Advanced preferences',{exact:true}).count(),0);
    await dashboard.screenshot({path:join(run,'discover-preferences.png')});
    await dashboard.getByRole('button',{name:'Cancel',exact:true}).click();
    await dashboard.getByRole('link',{name:'Settings',exact:true}).click();
    await dashboard.getByRole('heading',{name:'Registration',exact:true}).waitFor();
    for(const label of ['Model','Monthly limit (estimated) in USD']) assert.equal(await dashboard.getByLabel(label,{exact:true}).count(),1);
    assert.equal(await dashboard.getByText('Daily limit (estimated) · USD',{exact:true}).count(),1);
    for(const removed of ['Rounds per day','Web searches per round','Daily budget · USD','Recovery window in days'])
      assert.equal(await dashboard.getByText(removed,{exact:true}).count(),0,removed);
    const registrationField=dashboard.getByLabel('Sign-up email',{exact:true});
    await registrationField.fill(registrationEmail);await registrationField.press('Tab');
    await until(async()=>(await rpc(dashboard,'integrations:status')).registrationEmail===registrationEmail);
    const passwordField=dashboard.getByLabel('Sign-up password',{exact:true});
    await passwordField.fill(registrationPassword);await passwordField.press('Tab');
    await until(async()=>(await rpc(dashboard,'integrations:status')).registrationPassword===true);
    assert.equal(await passwordField.inputValue(),'');
    assert.equal(await dashboard.getByRole('heading',{name:'Preferences',exact:true}).count(),0);
    // Profile, documents and answers live on their own page; Settings keeps how MeshJob runs.
    for(const moved of ['About you','Documents','Answers']) assert.equal(await dashboard.getByRole('heading',{name:moved,exact:true}).count(),0,moved);
    await dashboard.getByRole('link',{name:'Profile',exact:true}).click();
    await dashboard.getByRole('heading',{name:'Profile',level:1}).waitFor();
    for(const kept of ['Claude','Registration']) assert.equal(await dashboard.getByRole('heading',{name:kept,exact:true}).count(),0,kept);
    await dashboard.screenshot({path:join(run,'profile.png')});
    await dashboard.getByRole('button',{name:'Add education',exact:true}).click();
    await dashboard.getByLabel('School',{exact:true}).fill('Fixture University');
    await dashboard.getByLabel('Start month',{exact:true}).fill('2024-09');
    await dashboard.getByLabel('End month',{exact:true}).fill('2026-09');
    await dashboard.getByRole('checkbox',{name:'I currently study here'}).check();
    assert.equal(await dashboard.getByLabel('End month',{exact:true}).isVisible(),false);
    await dashboard.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByText('2024-09 — Present',{exact:true}).waitFor();
    await dashboard.getByRole('button',{name:'Add experience',exact:true}).click();
    await dashboard.getByLabel('Employer',{exact:true}).fill('Sandbox Employer');
    await dashboard.getByRole('checkbox',{name:'I currently work in this role'}).check();
    assert.equal(await dashboard.getByLabel('End month',{exact:true}).isVisible(),false);
    await dashboard.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByText(/Sandbox Employer/).waitFor();
    const skills=dashboard.getByRole('textbox',{name:'Add skills',exact:true});
    await skills.fill('Python, PyTorch, C++');await skills.press('Enter');
    await dashboard.getByRole('button',{name:'Save skills'}).click();
    await dashboard.getByRole('button',{name:'Remove C++'}).waitFor();
    const attestations=dashboard.getByRole('checkbox',{name:'Auto-confirm standard application attestations',exact:true});
    assert.equal(await attestations.isChecked(),false);
    await attestations.check();
    await until(async()=>(await getFromStore(dashboard,'settings','settings'))?.profile?.autoConfirmAttestations===true);
    await dashboard.reload();
    assert.equal(await attestations.isChecked(),true);
    const {ANSWER_PRESETS}=await import('../src/form-rules.js');
    const presetLabels=await dashboard.getByRole('button',{name:/^Set answer: /}).evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')));
    assert.deepEqual(presetLabels.sort(),ANSWER_PRESETS.map(preset=>'Set answer: '+(preset.sponsorship?'Employer sponsorship · '+preset.sponsorship:preset.question)).sort());
    assert.equal(await dashboard.getByText('Default: No',{exact:true}).count(),0);
    await dashboard.getByRole('button',{name:'Set answer: Citizenships and nationalities'}).click();
    const countryPicker=dashboard.getByLabel('Choose all countries of citizenship or nationality');
    assert.equal(await countryPicker.inputValue(),'');
    await countryPicker.selectOption('Canada');
    await dashboard.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByRole('button',{name:'Edit: Citizenships and nationalities'}).waitFor();
    await dashboard.getByRole('heading',{name:'Cover letters',exact:true}).waitFor();
    await dashboard.getByRole('button',{name:'Add resume',exact:true}).click();
    await dashboard.getByLabel('PDF file',{exact:true}).setInputFiles({name:'fixture-material.pdf',mimeType:'application/pdf',buffer:pdfFixture()});
    await dashboard.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByText('fixture-material.pdf · v1',{exact:true}).waitFor({timeout:25000});
    await dashboard.getByRole('button',{name:'Edit fixture-material.pdf',exact:true}).click();
    await dashboard.getByText('Review or supply extracted text',{exact:true}).click();
    assert.match(await dashboard.getByLabel('Material text').inputValue(),/MeshJob local fixture text/);
    await dashboard.getByRole('button',{name:'Cancel',exact:true}).click();
    await dashboard.getByRole('button',{name:'Search paused',exact:false}).first().click();
    await dashboard.getByLabel('Mode',{exact:true}).selectOption('Finished');
    await dashboard.getByRole('button',{name:'Update',exact:true}).click();
    await dashboard.getByLabel('I want to stop scheduled services.').check();
    await dashboard.getByRole('button',{name:'Finish search',exact:true}).click();
    await dashboard.getByRole('button',{name:'Search finished',exact:false}).first().waitFor();
    assert.deepEqual(await dashboard.evaluate(()=>chrome.alarms.getAll()),[]);
    await context.setOffline(true);
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    await dashboard.getByRole('button',{name:'Clinical Coordinator',exact:true}).waitFor();
    await dashboard.locator('details.menu summary').first().click();
    await dashboard.getByRole('button',{name:'Export',exact:true}).click();
    const [download]=await Promise.all([dashboard.waitForEvent('download'),dashboard.getByRole('button',{name:'All applications CSV'}).click()]);
    assert.equal(download.suggestedFilename(),'meshjob-applications.csv');
    const [backup]=await Promise.all([dashboard.waitForEvent('download'),dashboard.getByRole('button',{name:'Full backup ZIP'}).click()]);
    const path=join(run,'offline-backup.zip');
    await backup.saveAs(path);
    const {unzipSync}=await import('fflate');
    const files=unzipSync(new Uint8Array(await readFile(path)));
    const records=Buffer.from(files['records.json']).toString();
    assert.ok(!records.includes(registrationEmail)&&!records.includes(registrationPassword));
    const data=JSON.parse(records);
    assert.equal(data.materials.length,1);assert.match(data.materials[0].text,/MeshJob local fixture text/);
    assert.deepEqual(data.settings.preferences.titles,['Software Engineer','Data Analyst']);
    assert.equal('countries' in data.settings.preferences,false);
    assert.equal('currency' in data.settings.preferences,false);
    assert.deepEqual(data.settings.preferences.locations,['Illinois']);
    assert.deepEqual(data.settings.profile.skills,['Python','PyTorch','C++']);
    assert.equal(data.settings.profile.education[0].start,'2024-09');
    assert.equal(data.settings.profile.education[0].current,true);
    assert.equal(data.settings.profile.education[0].end,undefined);
    assert.equal(data.answers[0].question,'Citizenships and nationalities');
    assert.equal(data.answers[0].value,'Canada');
    assert.equal(data.answers[0].verified,true);
    assert.equal(data.settings.profile.experience[0].current,true);
    assert.equal(data.settings.profile.experience[0].end,undefined);
    assert.deepEqual(Buffer.from(files['pdf/'+data.materials[0].hash+'.pdf']),pdfFixture());
    const session=await context.newCDPSession(dashboard);
    await session.send('ServiceWorker.enable');
    await session.send('ServiceWorker.stopAllWorkers');
    await session.detach();
    const reloaded=await context.newPage();
    await reloaded.goto('chrome-extension://'+id+'/dashboard.html#tracker');
    await reloaded.getByRole('button',{name:'Search finished',exact:false}).first().waitFor();
    await reloaded.getByRole('button',{name:'Clinical Coordinator',exact:true}).waitFor();
    const edit=reloaded.getByRole('button',{name:'Edit Clinical Coordinator',exact:true});
    await edit.click();
    const editor=reloaded.getByRole('dialog',{name:'Edit application'});
    await editor.getByLabel('Current stage').selectOption('Interview');
    await editor.getByLabel('Actual submission date · optional').fill('2026-11-23T10:00');
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await reloaded.getByRole('row').filter({hasText:'Clinical Coordinator'}).getByText('Interview',{exact:true}).waitFor();
    await edit.click();
    assert.equal(await editor.getByLabel('Actual submission date · optional').inputValue(),'2026-11-23T10:00');
    await editor.getByRole('button',{name:'Delete application',exact:true}).click();
    const confirmation=reloaded.getByRole('dialog',{name:'Delete application'});
    await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
    await edit.click();
    await editor.getByRole('button',{name:'Delete application',exact:true}).click();
    await confirmation.getByRole('button',{name:'Delete application',exact:true}).click();
    await edit.waitFor({state:'hidden'});
  } finally {await close();}
});

test('Tracker with hundreds of applications: true status counts, chips, page range and sortable columns',async()=>{
  const {dashboard,id,close}=await contextFor(baseDist,'tracker-scale-profile');
  dashboard.setDefaultTimeout(6500);
  try {
    // Oldest first: the 15 offers are older than the 70 newest, so a board grouped from one table page would lose them.
    const plan=[['Offer',15],['Accepted',5],['Rejected',35],['Withdrawn',5],['Interview',40],['Applied',200]];
    const longTitle='Coordinator for International Research Operations and Technical Programs';
    const rows=plan.flatMap(([status,count])=>Array(count).fill(status)).map((status,i)=>{
      const at=new Date(Date.UTC(2026,0,1)+i*3_600_000).toISOString();
      return {id:'scale-'+i,jobId:'scale-job-'+i,company:i===150?'Acme Robotics':'Zenith '+String(i).padStart(3,'0'),title:i===298?longTitle:'Coordinator '+i,status,
        source:i===299?'SpeedyApply':'Company site',
        appliedAt:at,updatedAt:at,createdAt:at};
    });
    // A rejection naming only the company waits in Email review; the mailbox check has been failing.
    const rejection={id:'gmail:r1',messageId:'r1',threadId:'tr1',at:new Date(Date.UTC(2026,0,20)).toISOString(),kind:'email',category:'rejection',
      subject:'Your application to Zenith 299',excerpt:'Unfortunately, we will not be moving forward with your application.',urgent:false,review:true,
      url:'https://mail.google.com/mail/u/0/#all/r1',order:1,sender:'zenith.example'};
    // An open action says what to do, not just the subject.
    const action={id:'gmail:a1',messageId:'a1',threadId:'ta1',at:new Date(Date.UTC(2026,0,21)).toISOString(),kind:'email',category:'assessment',
      subject:'Zenith online assessment',excerpt:'Please complete the HackerRank assessment.',urgent:true,review:true,action:'Complete the HackerRank assessment',
      deadline:{text:'Jan 25, 2026',timezone:null},url:'https://mail.google.com/mail/u/0/#all/a1',order:2};
    await dashboard.evaluate(async ({rows,rejection,action})=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('meshjob');open.onerror=()=>reject(open.error);open.onsuccess=()=>{
        const db=open.result;const tx=db.transaction(['applications','events','runtime','settings'],'readwrite');
        for(const row of rows) tx.objectStore('applications').put(row);
        tx.objectStore('events').put(rejection);tx.objectStore('events').put(action);
        tx.objectStore('runtime').put({id:'health:gmail',kind:'health',error:'Sign-in expired. Reconnect email.',successAt:'2026-01-19T12:00:00.000Z',nextAt:Date.now()+3_600_000});
        const config=tx.objectStore('settings').get('settings');
        config.onsuccess=()=>tx.objectStore('settings').put({...(config.result??{id:'settings'}),gmail:true,mailProvider:'gmail'});
        tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
      };
    }),{rows,rejection,action});
    // Raw IndexedDB writes bypass Dexie's live-query cache; reload so the dashboard reads them.
    await dashboard.goto('chrome-extension://'+id+'/dashboard.html#tracker');
    await dashboard.reload();
    await dashboard.getByRole('heading',{name:'Tracker',exact:true}).waitFor();
    const table=dashboard.locator('.tracker-table');
    const caption=table.locator('caption');
    const chips=dashboard.getByRole('group',{name:'Filter by status'});
    const firstCompany=()=>table.locator('tbody tr').first().locator('td').first().getByRole('button').first().innerText();
    assert.equal(await caption.innerText(),'1–70 of 300 applications');
    assert.equal(await table.locator('tbody tr').count(),70);
    const columnWidths=()=>table.getByRole('columnheader').evaluateAll(headers=>headers.map(node=>node.getBoundingClientRect().width));
    const desktopWidths=[240,310,72,106,112,160,116];
    const narrowWidths=[192,252,72,106,112,130,116];
    const tableOverflows=()=>table.evaluate(node=>node.scrollWidth>node.clientWidth);
    const rightEdge=async locator=>{const box=await locator.boundingBox();return box.x+box.width;};
    const addApplication=dashboard.getByRole('button',{name:'Add application',exact:true});
    await dashboard.setViewportSize({width:1440,height:800});
    assert.deepEqual(await columnWidths(),desktopWidths);
    assert.equal(await tableOverflows(),false);
    assert.equal(await rightEdge(table),await rightEdge(addApplication));
    const longJob=table.getByRole('button',{name:longTitle,exact:true});
    assert.ok(await longJob.evaluate(node=>node.offsetHeight>parseFloat(getComputedStyle(node).lineHeight)));
    const editButtons=table.locator('.tracker-job .button.small');
    assert.equal((await editButtons.nth(0).boundingBox()).x,(await editButtons.nth(1).boundingBox()).x);
    const sourceCells=table.locator('tbody tr').locator('td:last-child');
    assert.ok(await sourceCells.evaluateAll(cells=>cells.slice(0,2).every(cell=>{
      const range=document.createRange();range.selectNodeContents(cell);return range.getClientRects().length===1;
    })));
    await dashboard.setViewportSize({width:1280,height:800});
    assert.equal(await rightEdge(table),await rightEdge(addApplication));
    assert.equal(await tableOverflows(),false);
    await dashboard.setViewportSize({width:520,height:800});
    assert.deepEqual(await columnWidths(),narrowWidths);
    assert.equal(await tableOverflows(),true);
    assert.ok(await table.evaluate(node=>{node.scrollLeft=node.scrollWidth;return node.scrollLeft>0;}));
    await dashboard.setViewportSize({width:1440,height:800});
    for(const name of ['All 300','Active 255','Applied 200','Interview 40','Offer 15','Rejected 35','Withdrawn 5','Accepted 5'])
      await chips.getByRole('button',{name,exact:true}).waitFor();
    assert.equal(await chips.getByRole('button',{name:'Saved 0'}).count(),0);
    assert.equal(await chips.getByRole('button',{name:'All 300'}).getAttribute('aria-pressed'),'true');

    const active=chips.getByRole('button',{name:'Active 255',exact:true});
    await active.click();
    await dashboard.waitForFunction(()=>document.querySelector('.tracker-table caption')?.textContent==='1–70 of 255 applications');
    assert.deepEqual(await columnWidths(),desktopWidths);
    assert.equal(await active.getAttribute('aria-pressed'),'true');
    assert.ok(await active.evaluate(node=>document.activeElement===node));
    await chips.getByRole('button',{name:'All 300',exact:true}).click();

    // Applied starts newest first; pressing it reaches the oldest application without paging.
    const applied=table.getByRole('columnheader',{name:'Applied'});
    assert.equal(await applied.getAttribute('aria-sort'),'descending');
    assert.equal(await firstCompany(),'Zenith 299');
    await applied.getByRole('button').click();
    await dashboard.waitForFunction(()=>document.querySelector('.tracker-table th[aria-sort=ascending]'));
    assert.equal(await firstCompany(),'Zenith 000');
    await table.getByRole('columnheader',{name:'Company'}).getByRole('button').click();
    await dashboard.waitForFunction(()=>document.querySelector('.tracker-table th[aria-sort=ascending]')?.textContent.startsWith('Company'));
    assert.equal(await firstCompany(),'Acme Robotics');
    await table.getByRole('columnheader',{name:'Status'}).getByRole('button').click();
    await dashboard.waitForFunction(()=>document.querySelector('.tracker-table th[aria-sort=ascending]')?.textContent.startsWith('Status'));
    assert.equal(await table.locator('tbody tr').first().locator('.badge').first().innerText(),'Applied');
    await dashboard.getByRole('button',{name:'Show more applications'}).click();
    await dashboard.waitForFunction(()=>document.querySelector('.tracker-table caption')?.textContent==='1–140 of 300 applications');

    // The Status board counts every matching application, not the table page.
    await dashboard.locator('.segmented').getByRole('button',{name:'Status',exact:true}).click();
    const column=status=>dashboard.locator('.status-group').filter({has:dashboard.getByRole('heading',{name:new RegExp('^'+status+' ')})});
    for(const [status,count] of plan) assert.equal(await column(status).getByRole('heading').innerText(),status+' '+count);
    assert.equal(await column('Applied').locator('li').count(),25);
    assert.equal(await column('Offer').locator('li').count(),15);
    await column('Applied').getByRole('button',{name:'Show more Applied'}).click();
    await dashboard.waitForFunction(()=>document.querySelectorAll('.status-group li').length===125+15+5+25+5+25);
    assert.equal(await column('Applied').locator('li').count(),125);
    await chips.getByRole('button',{name:'Offer 15',exact:true}).click();
    await dashboard.waitForFunction(()=>document.querySelectorAll('.status-group').length===1);
    assert.equal(await column('Offer').getByRole('heading').innerText(),'Offer 15');
    const offerLayout=()=>column('Offer').evaluate(group=>({
      fillsBoard:Math.abs(group.getBoundingClientRect().width-group.parentElement.getBoundingClientRect().width)<1,
      columns:getComputedStyle(group.querySelector('ul')).gridTemplateColumns.split(' ').length
    }));
    assert.deepEqual(await offerLayout(),{fillsBoard:true,columns:2});
    await dashboard.screenshot({path:join(run,'tracker-scale-status.png')});
    await dashboard.setViewportSize({width:520,height:800});
    assert.deepEqual(await offerLayout(),{fillsBoard:true,columns:1});
    await dashboard.setViewportSize({width:1280,height:800});

    // A failing mailbox check is said in Tracker; the waiting email links to its likely application in one click.
    await dashboard.getByRole('status').filter({hasText:'Email checks are failing'}).getByText(/Sign-in expired/).waitFor();
    await dashboard.getByRole('button',{name:'Email settings'}).waitFor();
    const actions=dashboard.locator('#action-queue');
    await actions.getByText('Complete the HackerRank assessment',{exact:true}).waitFor();
    await actions.getByText(/Due Jan 25, 2026/).waitFor();
    // Email review holds nothing urgent: it stays folded until opened.
    const review=dashboard.locator('details.email-review');
    assert.equal(await review.evaluate(node=>node.open),false);
    await review.getByText('1 · not urgent').waitFor();
    await review.locator('summary').click();
    await review.getByRole('button',{name:'Link to Zenith 299 · Coordinator 299'}).waitFor();
    await dashboard.locator('#action-queue').scrollIntoViewIfNeeded();
    await dashboard.screenshot({path:join(run,'tracker-email.png')});
    await review.getByRole('button',{name:'Link to Zenith 299 · Coordinator 299'}).click();
    await dashboard.getByRole('heading',{name:'Email review'}).waitFor({state:'hidden'});
    await chips.getByRole('button',{name:'Rejected 36',exact:true}).waitFor();
    // Status changes an email made can be looked over together.
    await dashboard.locator('.segmented').getByRole('button',{name:'Table',exact:true}).click();
    await chips.getByRole('button',{name:'From email 1',exact:true}).click();
    await dashboard.waitForFunction(()=>document.querySelector('.tracker-table caption')?.textContent==='1 application');
    assert.equal(await firstCompany(),'Zenith 299');
    await table.locator('tbody tr').first().locator('td').first().getByRole('button').first().click();
    await dashboard.getByRole('button',{name:'Update stage',exact:true}).click();
    const stageDialog=dashboard.getByRole('dialog',{name:'Update stage'});
    const undoHint=stageDialog.getByText('To remove a wrong step, use Undo on it in History.',{exact:true});
    assert.equal(await undoHint.isVisible(),false);
    await stageDialog.getByRole('combobox',{name:'Stage',exact:true}).selectOption('Interview');
    await undoHint.waitFor({state:'visible'});
    await stageDialog.getByRole('combobox',{name:'Stage',exact:true}).selectOption('Accepted');
    await undoHint.waitFor({state:'hidden'});
    await stageDialog.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.deepEqual(allErrors,[]);
  } finally {await close();}
});

test('Tracker updates resume labels when Target roles is renamed in Profile',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'tracker-resume-profile');
  dashboard.setDefaultTimeout(6500);
  try {
    await dashboard.evaluate(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('meshjob');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result;
        const tx=db.transaction(['applications','materials'],'readwrite');
        const current={id:'resume-id',type:'resume',name:'resume.pdf',label:'AI Engineer',revision:2,text:'Resume text',
          blob:new Blob(['%PDF-1.4\ncurrent'],{type:'application/pdf'})};
        tx.objectStore('materials').put(current);
        const at='2026-11-26T12:00:00.000Z';
        const entries=[
          ['Old application',{id:current.id,name:current.name,label:'Original AI Resume',revision:1}],
          ['Recent application',{id:current.id,name:current.name,label:current.label,revision:2}],
          ['External application',{name:'external.pdf',external:true}],
          ['Deleted resume application',{id:'deleted-id',name:'deleted.pdf',label:'Deleted resume',revision:1}]
        ];
        for(const [index,[title,resume]] of entries.entries()) {
          tx.objectStore('applications').put({id:'resume-'+index,jobId:'resume-job-'+index,title,company:'Example',status:'Applied',
            materials:{resume},appliedAt:at,updatedAt:at,createdAt:at});
        }
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>reject(tx.error);
      };
    }));
    const url='chrome-extension://'+id+'/dashboard.html';
    await dashboard.goto(url+'#tracker');
    await dashboard.reload();
    const table=dashboard.locator('.tracker-table');
    const resumeCell=title=>table.locator('tbody tr').filter({hasText:title}).locator('td').nth(5);
    assert.equal(await resumeCell('Old application').innerText(),'AI Engineer · v1');
    assert.equal(await resumeCell('Recent application').innerText(),'AI Engineer · v2');
    const profile=await context.newPage();
    profile.setDefaultTimeout(6500);
    await profile.goto(url+'#profile/documents');
    await profile.getByRole('button',{name:'Edit AI Engineer',exact:true}).click();
    const editor=profile.getByRole('dialog',{name:'Edit resume',exact:true});
    await editor.getByLabel('Target roles').fill('Applied AI Engineer');
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await editor.waitFor({state:'hidden'});
    await profile.getByText('Applied AI Engineer · v2',{exact:true}).waitFor();
    await resumeCell('Old application').filter({hasText:/^Applied AI Engineer · v1$/}).waitFor();
    await resumeCell('Recent application').filter({hasText:/^Applied AI Engineer · v2$/}).waitFor();
    assert.equal(await resumeCell('External application').innerText(),'external.pdf · External');
    assert.equal(await resumeCell('Deleted resume application').innerText(),'Deleted resume · v1');
  } finally {await close();}
});

test('ATS sandbox variants, human-only receipt, Workday progression and warm dashboard',async t=>{
  const dir=join(run,'fixture-extension');
  await cp(baseDist,dir,{recursive:true});
  const manifestPath=join(dir,'manifest.json'), manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  // Test extension only: preauthorize the intercepted hosts. The production test checks the real permission defaults.
  manifest.permissions.push('webNavigation');
  manifest.optional_permissions=manifest.optional_permissions.filter(permission=>permission!=='webNavigation');
  manifest.host_permissions=domains.map(origin=>origin+'/*').concat('https://api.anthropic.com/*');
  await writeFile(manifestPath,JSON.stringify(manifest));
  const {context,dashboard,id,close}=await contextFor(dir,'fixture-profile');
  dashboard.setDefaultTimeout(6500);
  const metrics={forms:[],workday:[],warm:[],cold:[],panelSync:{},sandboxRequests:0,externalApplicationRequests:0};
  let hits=0;
  try {
    // The sandbox flow must not read board APIs; pause the scheduler so bundled boards are not polled meanwhile.
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    await context.route('https://www.recaptcha.net/recaptcha/**',route=>route.fulfill({contentType:'text/html',body:'<title>Verification fixture</title>'}));
    await context.route(new RegExp(domains.map(origin=>origin.replaceAll('.','\\.')).join('|')),async route=>{
      const value=new URL(route.request().url());
      if(route.request().method()!=='GET'){metrics.externalApplicationRequests++;await route.abort();return;}
      if(value.origin===databricks&&value.pathname==='/jazz/apply') {
        // JazzHR: "-- No answer --" placeholders, a hidden resume box behind "Attach resume", a placeholder-only Postal box,
        // EEO lists that open on "Decline to answer", and the disability form's Name and Date named after the form.
        const q=(id,label,options)=>`<div class="form-group"><label for="${id}">${label}<i class="asterisk">*</i></label><select id="${id}" name="${id}">${options}</select></div>`;
        const yesNo='<option value="resumator_no_selection">-- No answer --</option><option value="Yes">Yes</option><option value="No">No</option>';
        await route.fulfill({contentType:'text/html',body:`<!doctype html><title>Software Engineer I - Sandbox Solutions - Career Page</title><h1>Software Engineer I</h1>
          <form id="resumator" onsubmit="window.meshjobSubmits++;return false">
          <div class="form-group"><label for="resumator-firstname-value">First Name<i class="asterisk">*</i></label><input id="resumator-firstname-value" name="resumator-firstname-value"></div>
          <div class="form-group"><input id="resumator-postal-value" name="resumator-postal-value" placeholder="Postal"></div>
          <div id="resumator-resume" class="form-group"><label for="resumator-resume-value">Resume<i class="asterisk">*</i></label>
            <div id="resume-options"><a id="resumator-choose-upload" href="#">Attach resume</a> or <a id="resumator-choose-paste" href="#">Paste resume</a></div>
            <div id="resume-upload" style="display:none"><input type="file" id="resumator-resume-value" name="resumator-resume-value"></div></div>
          ${q('clearance','Do you have an active DoD/DOW secret clearance?',yesNo)}
          ${q('onsite','This role is not remote. Are you comfortable with this role being onsite at the location listed?',yesNo)}
          ${q('requirements','Do you meet all of the requirements in the position description?',yesNo)}
          <div class="form-group"><label for="gender">Gender</label><select id="gender" name="resumator-eeo_gender-value"><option value="0">Decline to answer</option><option value="1">Female</option><option value="2">Male</option></select></div>
          <div class="form-group"><label for="race">Race/Ethnicity</label><select id="race" name="resumator-eeo_race-value"><option value="0">Decline to answer</option><option value="50">Hispanic or Latino</option><option value="54">Asian</option></select></div>
          <div class="form-group"><p>Please check one of the boxes below:</p>
            <label><input type="radio" name="resumator-eeoc_disability-value" value="1">YES, I HAVE A DISABILITY, OR HAVE HAD ONE IN THE PAST</label>
            <label><input type="radio" name="resumator-eeoc_disability-value" value="2">NO, I DO NOT HAVE A DISABILITY AND HAVE NOT HAD ONE IN THE PAST</label>
            <label for="signature">Name<input type="text" id="signature" name="resumator-eeoc_disability_signature-value"></label>
            <label for="signed">Date<input type="text" id="signed" name="resumator-eeoc_disability_date-value"></label></div>
          <button type="submit">Submit application</button></form>
          <script>window.meshjobSubmits=0;document.getElementById('resumator-choose-upload').onclick=event=>{event.preventDefault();
            document.getElementById('resume-upload').style.display='';document.getElementById('resume-options').style.display='none';};</script>`});
        return;
      }
      if(value.origin===databricks&&value.pathname==='/gh/apply') {
        // Greenhouse's job board: react-select lists whose menus open only on the mouse button's release, with no options
        // on the page until then, and a privacy statement asked as a one-choice list.
        const pick=(id,label,options)=>`<div class="select"><label id="${id}-label" for="${id}">${label}<span>*</span></label>
          <div class="select__control"><div class="select__single-value" id="${id}-value"></div>
          <input id="${id}" class="select__input" role="combobox" aria-expanded="false" aria-haspopup="true" aria-required="true" aria-labelledby="${id}-label" data-options="${options.join('|')}" value=""></div></div>`;
        await route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><title>AI Engineer - Chicago, IL</title><h1>AI Engineer - Chicago, IL</h1>
          <form id="gh" onsubmit="window.meshjobSubmits++;return false">
          ${pick('country','Country',['United States +1','Canada +1','United Kingdom +44'])}
          ${pick('right','Do you have the legal right to work without a visa sponsorship in the chosen location?',['Yes','No'])}
          ${pick('privacy','DEPT® Privacy Statement',['I hereby agree and accept'])}
          <button type="submit">Submit application</button></form>
          <script>window.meshjobSubmits=0;window.clicksOpened=0;
            for(const input of document.querySelectorAll('.select__input')) {
              const close=()=>{document.getElementById(input.id+'-listbox')?.remove();input.setAttribute('aria-expanded','false');input.removeAttribute('aria-controls');};
              input.addEventListener('click',()=>{if(input.getAttribute('aria-expanded')==='true') window.clicksOpened++;});
              input.addEventListener('mouseup',()=>{
                if(input.getAttribute('aria-expanded')==='true') return close();
                const list=document.createElement('div');list.id=input.id+'-listbox';list.setAttribute('role','listbox');
                for(const [i,text] of input.dataset.options.split('|').entries()) {
                  const option=document.createElement('div');option.setAttribute('role','option');option.id=input.id+'-option-'+i;option.textContent=text;
                  option.onclick=()=>{document.getElementById(input.id+'-value').textContent=text;input.dataset.selectedValue=text;close();};
                  list.append(option);
                }
                input.closest('.select').append(list);input.setAttribute('aria-controls',list.id);input.setAttribute('aria-expanded','true');
              });
            }</script>`});
        return;
      }
      if(value.origin===mockBoard){hits++;await route.fulfill({json:{jobs:[]}});return;}
      if(value.origin===databricks) {
        const embedded=green+'/embed/job_app?for=databricks&token=9000000139&validityToken=fixture';
        await route.fulfill({contentType:'text/html',body:`<!doctype html><title>AI Engineer - Databricks</title>
          <main><h1>AI Engineer</h1><div>United States<p><button id="apply" type="button">Apply now</button></p></div>
          <div class="rich-text-body"><p><strong>AI Engineer</strong></p><p><strong>CSQ327R177</strong></p><p>Build engineering tools.</p></div>
          <form role="search"><label>Site search <input id="site-search" type="search"></label></form><div id="embed"></div></main>
          <script>document.getElementById('apply').onclick=()=>document.getElementById('embed').innerHTML=
            '<iframe title="Greenhouse Job Board" src="${embedded}"></iframe>';</script>`});
        return;
      }
      if(value.origin===green&&value.pathname==='/embed/job_app') {
        await route.fulfill({contentType:'text/html',body:`<!doctype html><h1>Apply for this job</h1>
          <form id="application" onsubmit="window.meshjobSubmits++;return false">
            <label>First Name <input id="first" required></label>
            <label>Preferred First Name <input id="preferred" required></label>
            <button type="button" id="more">Show more</button><div class="g-recaptcha"><iframe title="reCAPTCHA" width="304" height="78" src="https://www.recaptcha.net/recaptcha/api2/anchor?size=normal"></iframe></div><button type="submit">Submit application</button>
          </form><div style="visibility:hidden;position:absolute;top:-9999px"><iframe id="puzzle" title="recaptcha challenge expires in two minutes" width="300" height="150" src="https://www.recaptcha.net/recaptcha/api2/bframe"></iframe></div><div class="grecaptcha-badge"><iframe title="reCAPTCHA" src="https://www.recaptcha.net/recaptcha/enterprise/anchor?size=invisible"></iframe></div>
          <script>window.meshjobSubmits=0;document.getElementById('more').onclick=()=>{
            document.getElementById('more').insertAdjacentHTML('beforebegin','<label>Email <input id="email" type="email" required></label>');
          };</script>`});
        return;
      }
      if(value.origin===blueYonder) {
        await route.fulfill({status:200,contentType:'text/html',body:`<!doctype html><title>Job listing - Logo</title>
          <a data-automation-id="logoLink"><img alt="Logo search for jobs"></a>
          <h1 data-automation-id="jobPostingHeader">Backend Engineer</h1><span data-automation-id="jobReqId">900120</span>
          <script type="application/ld+json">{"@type":"JobPosting","title":"Backend Engineer","hiringOrganization":{"name":""},"description":"<p>Design APIs and verify releases.</p>"}</script>
          <div data-automation-id="jobPostingDescription"><p>Design APIs and verify releases.</p><div>Unrelated overlay</div></div>
          <button id="open-application" type="button">Apply now</button>
          <form id="application" hidden onsubmit="window.meshjobSubmits++;return false">
            <label>First Name <input id="first" autocomplete="given-name" required></label>
            <button type="submit">Submit application</button>
          </form>
          <script>window.meshjobSubmits=0;document.getElementById('open-application').onclick=()=>{
            document.getElementById('application').hidden=false;
          };</script>`});
        return;
      }
      if(value.origin===workday&&value.searchParams.has('registration')) {
        // Workday's real Create Account form: a plain h3 title, no page header title, and "Sign In" links around it.
        const signIn=value.searchParams.get('registration')==='login';
        await route.fulfill({contentType:'text/html',body:`<!doctype html><header><button data-automation-id="utilityButtonSignIn">Sign In</button></header>
          <main><h2 data-automation-id="jobTitleHeading">Fixture role</h2><ol><li>Create Account/Sign In</li><li>My Information</li></ol>
          <form onsubmit="window.meshjobSubmits++;return false"><h3>${signIn?'Sign In':'Create Account'}</h3>
          <label for="registration-email">Email Address*</label><input id="registration-email" data-automation-id="email" type="text" autocomplete="email" required>
          <label for="registration-password">Password*</label><input id="registration-password" data-automation-id="password" type="password" autocomplete="${signIn?'current-password':'new-password'}" required>
          ${signIn?'':`<label for="confirmation-password">Verify New Password*</label><input id="confirmation-password" data-automation-id="verifyPassword" type="password" autocomplete="new-password" required>
          <label><input type="checkbox" required> I understand and acknowledge the terms and conditions</label>`}
          <button type="submit">${signIn?'Sign In':'Create Account'}</button></form>
          <p>${signIn?'Don’t have an account yet? <button type="button">Create Account</button>':'Already have an account? <button type="button">Sign In</button>'}</p>
          <button type="button">Forgot your password?</button></main><script>window.meshjobSubmits=0;</script>`});
        return;
      }
      const provider=Object.keys(urls).find(key=>urls[key].startsWith(value.origin));
      const variant=Number(value.searchParams.get('variant')??0);
      metrics.sandboxRequests++;
      const body=value.searchParams.has('date')?workdayDateFixture(value.searchParams.get('date')):
        value.searchParams.has('veteran')?workdayScreeningFixture({veteran:true}):value.searchParams.has('screening')?workdayScreeningFixture():
        value.searchParams.has('modern')?workdayExperienceFixture({prefilled:value.searchParams.has('prefilled')}):
        value.searchParams.has('info')?workdayInfoFixture(value.searchParams.get('info')):
        value.searchParams.has('multi')?workdayFixture():fixture(provider,variant);
      await route.fulfill({status:200,contentType:'text/html',body});
    });
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    const discovered={keys:[],urls:[],sourceIds:[],members:{},active:true,official:false,company:'Media Inc',location:'Remote – US',lastAbsentAt:new Date(Date.now()-300_000).toISOString()};
    await putInStore(dashboard,'jobs',{...discovered,id:'sort-high',title:'High match role',match:{score:95},firstSeenAt:new Date(Date.now()-60_000).toISOString()});
    await putInStore(dashboard,'jobs',{...discovered,id:'sort-new',title:'New role',firstSeenAt:new Date().toISOString()});
    await dashboard.reload();
    await dashboard.getByRole('button',{name:'New role',exact:true}).waitFor();
    // Best match is the default; Recent groups by day with the newest first.
    assert.equal(await dashboard.locator('.job-row .job-title').first().innerText(),'High match role');
    assert.equal(await dashboard.locator('.job-row .score strong').first().innerText(),'95');
    await dashboard.getByRole('button',{name:'Recent',exact:true}).click();
    assert.equal(await dashboard.locator('.job-row .job-title').first().innerText(),'New role');
    await dashboard.locator('.job-section h2',{hasText:'Today'}).waitFor();
    assert.equal(await dashboard.getByLabel('Employment type',{exact:true}).count(),0);
    assert.equal(await dashboard.getByRole('heading',{name:'Suggested boards'}).count(),0);
    await dashboard.screenshot({path:join(run,'discover-redesign.png')});

    for(const provider of Object.keys(urls)) {
      for(let variant=0;variant<20;variant++) {
        const tab=await context.newPage();
        const address=provider==='greenhouse'?urls[provider].replace('111',String(111+variant)):
          provider==='workday'?urls[provider].replace('R123','R'+(123+variant)):
            urls[provider].replace(id,id.slice(0,-2)+variant.toString(16).padStart(2,'0'));
        await tab.goto(address+'?variant='+variant);
        const start=performance.now();
        const ref=await starter(dashboard,tab,provider);
        const plan=await planFor(ref.inspection);
        if(['ashby','lever'].includes(provider)) {
          // Only structured places (Ashby) give countries; a location line (Lever) is read as US by usStatus.
          assert.equal(usStatus(ref.inspection.job),'us',provider+' job place');
          assert.deepEqual(ref.inspection.job.countries,provider==='ashby'?['United States']:[],provider+' job country');
          assert.match(ref.inspection.job.location,/Fremont/);
        }
        if(provider==='ashby') assert.deepEqual(ref.inspection.fields.filter(row=>['SMS','Your current location','Which office location are you applying for?'].includes(row.label)).map(row=>[row.label,row.type,row.required,row.consent]),
          [['SMS','radio',false,true],['Which office location are you applying for?','radio',true,false],['Your current location','combobox',true,false]]);
        if(provider==='lever') assert.deepEqual(ref.inspection.fields.filter(row=>['radio','checkboxes'].includes(row.type)&&row.name.startsWith('cards')).map(row=>[row.type,row.label,row.required,row.options.join('|')]),
          [['radio','Are you legally authorized to work in the country for which you are applying?',true,'Yes|No'],['checkboxes','How did you hear about us?',false,'LinkedIn|Event, Media Interview, or other PR']]);
        const result=await rpc(dashboard,'form:fill',{...ref,plan,materials:{}});
        const data=await tab.evaluate(()=>({
          first:document.querySelector('#first').value,last:document.querySelector('#last').value,email:document.querySelector('#email').value,
          phone:document.querySelector('#phone').value,city:document.querySelector('#city').value,url:document.querySelector('#url').value,
          country:document.querySelector('#country').dataset.selectedValue??document.querySelector('#country').value,edited:document.querySelector('#edited').value,consent:document.querySelector('#consent').checked,
          authorized:document.querySelector('[name=authorization]:checked')?.value,sponsor:document.querySelector('[name=sponsorship]:checked')?.value,
          file:document.querySelector('#resume').files[0]?.name,submits:window.meshjobSubmits,
          ashby:document.querySelector('.ashby-application-form-input-yesno [aria-pressed=true]')?.textContent,
          sms:document.querySelector('[name=smsConsent]:checked')?.value,office:document.querySelector('[name=office]:checked')?.value,
          inOffice:document.querySelectorAll('.ashby-application-form-input-yesno')[1]?.querySelector('[aria-pressed=true]')?.textContent,location:document.querySelector('#loc')?.value,
          lever:document.querySelector('[name="cards[abc][field0]"]:checked')?.value,heard:[...document.querySelectorAll('[name="cards[def][field0]"]:checked')].map(box=>box.value)
        }));
        const expected={first:variant%5===4?'Taylor Example':'Taylor',last:'Example',email:'taylor@example.invalid',phone:'555-0191',
          city:'Montréal',url:'https://example.invalid/sample',country:'CA',edited:'Manual edit',consent:true,
          authorized:'yes',sponsor:undefined,file:'fixture.pdf',submits:0,ashby:provider==='ashby'?'Yes':undefined,
          ...(provider==='ashby'?{sms:'notGiven',office:'pa',inOffice:'Yes',location:'Montréal, QC, Canada'}:{sms:undefined,office:undefined,inOffice:undefined,location:undefined}),
          lever:provider==='lever'?'Yes':undefined,heard:provider==='lever'?['PR']:[]};
        assert.deepEqual(data,expected,provider+' variant '+variant);
        assert.equal((await getApp(dashboard,ref.applicationId)).appliedAt,null);
        metrics.forms.push({provider,variant,standardCorrect:7,standardTotal:7,duration:result.duration,flowMs:performance.now()-start,criticalCorrect:3,criticalTotal:3});
        if(provider==='greenhouse'&&variant===0) {
          await tab.getByText('Yes',{exact:true}).last().click();
          await tab.getByRole('button',{name:'Submit application'}).click();
          await tab.getByRole('heading',{name:'Application submitted'}).waitFor();
          const confirmed=await until(async()=>{
            const app=await getApp(dashboard,ref.applicationId);
            return app.submission==='confirmed'&&app;
          });
          assert.equal(confirmed.status,'Applied');
          assert.equal(await tab.evaluate(()=>window.meshjobSubmits),1);
        }
        await tab.close();
      }
    }
    // Workday's My Information: dropdown buttons, a grouped Source prompt, a previous-employer question and a chosen phone code.
    const info=await context.newPage();
    await info.goto(urls.workday.replace('_R123','_R457')+'?info=1');
    const infoRef=await starter(dashboard,info,'workday');
    const scanned=Object.fromEntries(infoRef.inspection.fields.map(row=>[row.label,row]));
    assert.equal(scanned['State']?.type,'combobox');
    assert.equal(scanned['State'].required,true);
    assert.equal(scanned['Phone Device Type']?.required,true);
    assert.equal(scanned['How Did You Hear About Us?']?.type,'prompt');
    assert.equal(scanned['Country Phone Code']?.filled,true,'a chosen phone code is not left for the user');
    assert.equal(infoRef.inspection.fields.find(row=>/previously worked/.test(row.label))?.required,true);
    const {createFillPlan}=await import('../src/form-rules.js');
    const infoPlan=createFillPlan(infoRef.inspection.fields,{profile:{...defaultConfig.profile,region:'Quebec',phone:'+1 (312) 555-0147 x23'},job:{company:'Sandbox Employer',source:'SpeedyApply'},
      answers:[{verified:true,scope:'global',type:'any',questionKey:'What is your gender?',value:'Male'},{verified:true,scope:'global',type:'any',questionKey:'Are you a veteran?',value:'No'},
        {verified:true,scope:'global',type:'any',questionKey:'Do you have a disability?',value:'No'}]});
    const infoFill=await rpc(dashboard,'form:fill',{...infoRef,plan:infoPlan});
    assert.deepEqual(infoFill.unresolved,[]);
    assert.equal(await info.locator('#address--countryRegion').textContent(),'Quebec');
    assert.equal(await info.locator('#phoneNumber--phoneType').textContent(),'Mobile');
    assert.equal(await info.locator('#personalInfoUS--gender').textContent(),'Male');
    assert.equal(await info.locator('#personalInfoUS--veteranStatus').textContent(),'I am not a protected veteran');
    assert.equal(await info.locator('#terms').isChecked(),true);
    assert.equal(scanned['Please check one of the boxes below:']?.type,'checkboxes');
    assert.deepEqual(await Promise.all(['yes','no','decline'].map(id=>info.locator('#disability-'+id).isChecked())),[false,true,false]);
    assert.equal(await info.locator('#worked-no').isChecked(),true);
    assert.equal(await info.locator('#source-pills').textContent(),'Job Board');
    assert.deepEqual(await info.evaluate(()=>window.committedContact),{emailAddress:'taylor@example.invalid',phoneNumber:'3125550147'});
    assert.equal(await info.locator('#contact-extension').inputValue(),'23');
    assert.equal(await info.locator('[data-automation-id=formField-countryPhoneCode] [data-automation-id=selectedItem]').count(),1);
    assert.equal(await info.evaluate(()=>window.meshjobSubmits),0);
    // Found on the employer's board: the careers website group, then the one entry inside it.
    await info.reload();
    const siteRef=await starter(dashboard,info,'workday');
    const sitePlan=createFillPlan(siteRef.inspection.fields,{profile:{...defaultConfig.profile,region:'Quebec'},job:{company:'Sandbox Employer',source:'Company site'}});
    await rpc(dashboard,'form:fill',{...siteRef,plan:sitePlan});
    assert.equal(await info.locator('#source-pills').textContent(),'Sandbox Careers Portal');
    await info.goto(urls.workday.replace('_R123','_R457')+'?info=grouped');
    const groupedRef=await starter(dashboard,info,'workday');
    const groupedPlan=createFillPlan(groupedRef.inspection.fields,{job:{source:'Company Website'},answers:[
      {verified:true,scope:'global',type:'any',questionKey:'How did you hear about us?',value:'LinkedIn'}
    ]});
    await rpc(dashboard,'form:fill',{...groupedRef,plan:groupedPlan});
    assert.equal(await info.locator('#source-pills').textContent(),'Linked In');
    await info.goto(urls.workday.replace('_R123','_R457')+'?info=singleton');
    const singletonRef=await starter(dashboard,info,'workday');
    const singletonPlan=createFillPlan(singletonRef.inspection.fields,{job:{source:'Company Website'}});
    await rpc(dashboard,'form:fill',{...singletonRef,plan:singletonPlan});
    assert.equal(await info.locator('#source-pills').textContent(),'Company Website');

    for(const [variant,fixture] of Object.entries(workdaySourcePrompts)) {
      await info.goto(urls.workday.replace('_R123','_R457')+'?info='+variant);
      const ref=await starter(dashboard,info,'workday');
      const source=ref.inspection.fields.find(row=>row.name==='source--source'||row.domId==='source--source');
      assert.ok(source,variant);
      const plan=createFillPlan([source],{job:{source:fixture.answer}});
      const filled=await rpc(dashboard,'form:fill',{...ref,plan,tracePrompts:true});
      assert.equal(await info.locator('#source-pills').textContent(),fixture.expected??'',variant);
      const result=filled.results.find(row=>row.id===source.id);
      assert.equal(result?.state,fixture.expected?'filled':'failed',variant);
      assert.equal(!!result.fallback,!!fixture.fallback,variant);
      assert.equal(result.sourceFallback,fixture.fallback?fixture.expected:undefined,variant);
      assert.ok(result.promptTrace.some(step=>step.event===(fixture.searchCommit?'search results':'options')),variant);
      if(fixture.search) assert.ok(result.promptTrace.some(step=>step.query===fixture.answer&&step.entered),variant);
      if(fixture.expected) assert.ok(result.promptTrace.some(step=>fixture.searchCommit?
        step.event==='search results'&&step.selected.includes(fixture.expected):step.event==='clicked'&&step.label===fixture.expected),variant);
    }
    assert.equal(await info.evaluate(()=>window.meshjobSubmits),0);
    await info.close();
    const tab=await context.newPage();
    await tab.goto(urls.workday.replace('_R123','_R456')+'?multi=1');
    let ref=await starter(dashboard,tab,'workday');
    let step;
    for(const expect of ['My Experience','Application Questions','Review']) {
      if(ref.inspection.step==='My Experience') {
        const history={experience:defaultConfig.profile.experience,education:defaultConfig.profile.education};
        const rows=await rpc(dashboard,'form:rows',{...ref,history});
        assert.deepEqual((await rpc(dashboard,'form:rows',{...ref,history})).issues,[]);
        assert.equal(await tab.locator('[data-automation-id^=workExperience-]').count(),1);
        assert.equal(await tab.locator('[data-automation-id^=education-]').count(),1);
        ref.inspection.fields=rows.fields;
      }
      const plan=await planFor(ref.inspection,{workday:true});
      const fill=await rpc(dashboard,'form:fill',{...ref,plan});
      assert.equal(fill.unresolved.length,0);
      if(ref.inspection.step==='My Experience') {
        assert.equal(await tab.locator('#current1').isChecked(),true);
        assert.equal(await tab.locator('[data-automation-id=formField-end1]').isVisible(),false);
        assert.equal(await tab.locator('#start1M').inputValue(),'09');
        assert.equal(await tab.locator('#start1Y').inputValue(),'2021');
        const skills=['Python (Programming Language)','PyTorch','C++ Programming'];
        assert.deepEqual(await tab.locator('#tokens [data-automation-id=selectedItem]').allTextContents(),skills);
        assert.deepEqual(await tab.locator('[data-automation-id=file-upload-item]').allTextContents(),['fixture.pdf']);
        await rpc(dashboard,'form:fill',{...ref,plan});
        assert.deepEqual(await tab.locator('#tokens [data-automation-id=selectedItem]').allTextContents(),skills);
        assert.equal(await tab.locator('[data-automation-id=file-upload-item]').count(),1);
      }
      await tab.locator('[data-automation-id=bottom-navigation-next-button]').click();
      step=await until(async()=>{const next=await rpc(dashboard,'form:inspect',{tabId:ref.tabId});return next.step===expect&&next;});
      metrics.workday.push(expect);
      ref.inspection=await rpc(dashboard,'form:inspect',{tabId:ref.tabId});
      ref.revision=ref.inspection.revision;
    }
    const noAdvance=await dashboard.evaluate(ref=>chrome.runtime.sendMessage({type:'form:advance',...ref}).catch(()=>undefined),ref);
    assert.ok(!noAdvance?.ok,'automatic Workday advance is removed');
    assert.equal(await tab.evaluate(()=>window.meshjobSubmits),0);
    await tab.close();

    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const panelTarget=await context.newPage();
    await panelTarget.goto(urls.greenhouse.replace('111','390')+'?variant=0');
    await panelTarget.bringToFront();
    const autofill=panel.getByRole('button',{name:/^(Autofill|Fill this page)$/});
    await autofill.waitFor({timeout:7000});
    assert.equal(await panel.getByRole('button',{name:'Prepare application'}).count(),0);
    await autofill.click();
    await panel.getByRole('heading',{name:'Needs you'}).waitFor();
    await until(async()=>await panelTarget.locator('#email').inputValue()===defaultConfig.profile.email);
    await panel.getByText('Preparing',{exact:true}).waitFor();
    assert.equal(await panel.getByLabel('Source',{exact:true}).inputValue(),'Company site');
    await panel.getByRole('button',{name:/Are you authorized to work\?/}).click();
    await until(()=>panelTarget.evaluate(()=>document.activeElement?.name==='authorization'));
    assert.equal(await panelTarget.evaluate(()=>window.meshjobSubmits),0);
    await panel.setViewportSize({width:420,height:780});
    await panel.screenshot({path:join(run,'panel-review.png')});
    await panelTarget.getByText('Yes',{exact:true}).first().click();
    await panelTarget.getByText('Yes',{exact:true}).last().click();
    await panelTarget.getByRole('button',{name:'Submit application'}).click();
    await panel.getByText(/^Applied · /).waitFor();
    await panel.getByRole('heading',{name:/^Save 2 answers/}).waitFor();
    // A work-authorization question that names no country is saved as the United States answer.
    await panel.getByRole('checkbox',{name:/Are you legally authorized to work in the United States\?/}).check();
    await panel.getByRole('button',{name:'Save',exact:true}).click();
    await until(()=>dashboard.evaluate(()=>new Promise(resolve=>{const r=indexedDB.open('meshjob');r.onsuccess=()=>{const q=r.result.transaction('answers').objectStore('answers').count();q.onsuccess=()=>{r.result.close();resolve(q.result===1);};};})));
    // A tracked application opened in a new tab binds to that tab before filling, and keeps its stage.
    const reopened=await context.newPage();
    await reopened.goto(urls.greenhouse.replace('111','390')+'?variant=0');
    await reopened.bringToFront();
    await panel.getByText(/^Applied · /).waitFor();
    await autofill.click();
    await until(async()=>await reopened.locator('#email').inputValue()===defaultConfig.profile.email);
    assert.equal(await panel.getByText('Prepare this application before filling.').count(),0);
    await panel.getByText(/^Applied · /).waitFor();
    await reopened.close();
    await panelTarget.close();
    const guidedTarget=await context.newPage();
    await guidedTarget.goto(urls.workday.replace('_R123','_R650')+'?multi=1');
    await guidedTarget.bringToFront();
    await panel.getByText(/^My Information · /).waitFor();
    await autofill.click();
    const employer=panel.getByLabel('Company',{exact:true});
    assert.equal(await employer.inputValue(),'');
    await employer.fill('Sandbox Employer');
    await panel.getByRole('button',{name:'Done',exact:true}).click();
    // Only the first step is started by hand; each later step fills itself when it opens (1.4.17).
    for(const [index,[next,filled]] of [['My Experience','#email'],['Application Questions','#employer1'],['Review','#phone']].entries()) {
      if(!index) await autofill.click();
      await until(async()=>!!await guidedTarget.locator(filled).inputValue());
      await guidedTarget.locator('[data-automation-id=bottom-navigation-next-button]').click();
      if(next!=='Review') await panel.getByText(new RegExp('^'+next)).waitFor();
    }
    await guidedTarget.locator('#final').waitFor();
    assert.equal(await guidedTarget.evaluate(()=>window.meshjobSubmits),0);
    metrics.guidedReachedReview=true;
    let syncStart=performance.now();
    await guidedTarget.evaluate(()=>{setTimeout(()=>{
      document.getElementById('step').textContent='Additional Questions';
      document.querySelector('#fields').innerHTML='<label>Favorite project <input required></label>';
    },300);});
    await panel.getByText(/^Additional Questions · .*1 required to fill$/).waitFor({timeout:3000});
    metrics.panelSync.delayedFormMs=performance.now()-syncStart;
    const originalUrl=guidedTarget.url();
    syncStart=performance.now();
    await guidedTarget.evaluate(()=>{
      const heading=document.querySelector('h1');
      window.addEventListener('popstate',()=>{heading.textContent='Program Coordinator';},{once:true});
      history.pushState({},'',location.pathname.replace('_R650','_R651')+location.search);
      heading.textContent='Platform Engineer';
    });
    await panel.getByRole('heading',{name:'Platform Engineer'}).waitFor({timeout:3000});
    metrics.panelSync.sameTabRouteMs=performance.now()-syncStart;
    syncStart=performance.now();
    await guidedTarget.goBack();
    assert.equal(guidedTarget.url(),originalUrl);
    await panel.getByRole('heading',{name:'Program Coordinator'}).waitFor({timeout:3000});
    await panel.getByRole('button',{name:'Fill this page'}).waitFor();
    metrics.panelSync.backMs=performance.now()-syncStart;
    syncStart=performance.now();
    await guidedTarget.reload();
    await panel.getByText(/^My Information · /).waitFor({timeout:3000});
    metrics.panelSync.reloadMs=performance.now()-syncStart;
    await guidedTarget.close();

    const modernProfile={website:'https://portfolio.example.invalid/',
      experience:[{employer:'First Employer',title:'Lead',location:'Chicago'},{employer:'Second Employer',title:'Engineer',location:'Boston'}],
      education:[{school:'First University',gpa:'3.9',end:'2025-05'},{school:'Second University',gpa:'3.8',end:'2022-06'}]};
    await rpc(dashboard,'settings:update',{config:{profile:modernProfile}});
    const modern=await context.newPage();
    await modern.goto(urls.workday.replace('_R123','_R653')+'?modern=1');
    await modern.bringToFront();
    await panel.getByText(/^My Information · /).waitFor();
    await autofill.click();
    await until(async()=>await modern.locator('#modern-first').inputValue()===defaultConfig.profile.givenName);
    await modern.locator('#next').click();
    await until(async()=>await modern.locator('#modern-website1').inputValue({timeout:500}).catch(()=>null)===modernProfile.website,14000);
    assert.deepEqual(await modern.locator('[id^=modern-employer]').evaluateAll(nodes=>nodes.map(node=>node.value)),['First Employer','Second Employer']);
    assert.deepEqual(await modern.locator('[id^=modern-school]').evaluateAll(nodes=>nodes.map(node=>node.value)),['First University','Second University']);
    assert.equal(await modern.locator('#modern-gpa1').inputValue(),'3.9');
    assert.equal(await modern.locator('#modern-end2').inputValue(),'2022');
    assert.equal(await modern.locator('[aria-labelledby="Languages-section"] input').count(),0);
    await autofill.click();
    await panel.getByText('Nothing new to fill.',{exact:true}).waitFor();
    assert.equal(await modern.locator('[id^=modern-employer]').count(),2);
    assert.equal(await modern.locator('[id^=modern-school]').count(),2);
    assert.equal(await modern.locator('[id^=modern-website]').count(),1);
    await modern.locator('#next').click();
    await until(async()=>await modern.locator('#modern-phone').inputValue({timeout:500}).catch(()=>null)===defaultConfig.profile.phone);
    for (const [step,id] of [['Voluntary Disclosures','gender'],['Self Identify','disability']]) {
      await modern.locator('#next').click();
      await panel.getByText(new RegExp('^'+step+' · ')).waitFor();
      assert.equal(await modern.locator('#'+id).inputValue(),'');
    }
    await modern.locator('#next').click();
    await modern.locator('#review-submit').waitFor();
    assert.equal(await modern.evaluate(()=>window.meshjobSubmits),0);
    await modern.close();

    const existingRows=await context.newPage();
    await existingRows.goto(urls.workday.replace('_R123','_R654')+'?modern=1&prefilled=1');
    await existingRows.bringToFront();
    await panel.getByText(/^My Experience · /).waitFor();
    await autofill.click();
    await panel.getByText('Workday did not show an available Add button.',{exact:true}).waitFor();
    assert.deepEqual(await existingRows.locator('[id^=modern-employer]').evaluateAll(nodes=>nodes.map(node=>node.value)),['Second Employer','First Employer']);
    assert.deepEqual(await existingRows.locator('[id^=modern-location]').evaluateAll(nodes=>nodes.map(node=>node.value)),['Boston','Chicago']);
    assert.equal(await existingRows.locator('#modern-website1').inputValue(),'https://existing.example.invalid/');
    assert.equal(await existingRows.locator('#modern-website2').inputValue(),modernProfile.website);
    await panel.getByRole('button',{name:'Fill this page'}).waitFor();
    assert.equal(await panel.getByText('Workday did not show an available Add button.',{exact:true}).count(),1);
    await existingRows.close();
    await rpc(dashboard,'settings:update',{config:{profile:{...defaultConfig.profile,website:''}}});
    metrics.workdayRepeatedSections=true;

    await rpc(dashboard,'answers:save',{answers:[{question:'What are your salary expectations?',value:'90000'}]});
    const screening=await context.newPage();
    await screening.goto(urls.workday.replace('_R123','_R655')+'?screening=1');
    await screening.bringToFront();
    await panel.getByText('Application Questions · 7 fields · 7 required to fill',{exact:true}).waitFor();
    await autofill.click();
    await panel.getByText('Application Questions · 7 fields · 6 required to fill',{exact:true}).waitFor();
    assert.equal(await screening.locator('#relatives').textContent(),'Select One');
    assert.equal(await screening.locator('#salary').inputValue(),'90000');
    await panel.getByRole('button',{name:'Set screening answers'}).click();
    const screeningDialog=panel.getByRole('dialog',{name:'Set screening answers'});
    for(const [name,value] of [['Immigration-related employment support','Yes'],['High school diploma or GED','Yes'],
      ['Previously applied to or worked for this employer or its affiliates','No'],
      ['Current contractor or temporary worker with an active company account','No'],['Relatives or affiliates working for this employer','No'],
      ['Contractual or legal restrictions on performing this job','No']]) {
      await screeningDialog.getByLabel(name,{exact:true}).selectOption(value);
    }
    await screeningDialog.getByRole('button',{name:'Save and fill'}).click();
    await panel.getByText('Application Questions · 7 fields · 0 required to fill',{exact:true}).waitFor();
    const selectedScreening=async page=>await page.locator('#questions button[data-selected-value]').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.id,node.dataset.selectedValue])));
    const expectedScreening={immigration:'Yes',diploma:'Yes',prior:'No',contractor:'No',relatives:'No',obligations:'No'};
    assert.deepEqual(await selectedScreening(screening),expectedScreening);
    const screeningId=await until(()=>tabId(dashboard,screening.url()));
    const {sessionAppId}=await rpc(dashboard,'form:inspect',{tabId:screeningId});
    await rpc(dashboard,'answers:save',{applicationId:sessionAppId,answers:[{question:screeningLabels.relatives,value:'Yes',scope:'company'}]});
    assert.equal(await screening.evaluate(()=>window.meshjobSubmits),0);
    await screening.goto(urls.workday.replace('_R123','_R656')+'?screening=1');
    await panel.getByText('Application Questions · 7 fields · 7 required to fill',{exact:true}).waitFor();
    await autofill.click();
    await panel.getByText('Application Questions · 7 fields · 0 required to fill',{exact:true}).waitFor();
    assert.deepEqual(await selectedScreening(screening),{...expectedScreening,relatives:'Yes'});
    assert.equal(await screening.locator('#salary').inputValue(),'90000');
    assert.equal(await screening.evaluate(()=>window.meshjobSubmits),0);
    await screening.close();
    metrics.workdayScreening=true;

    const saveVeteran=value=>rpc(dashboard,'answers:save',{answers:[{question:'Are you a veteran?',value}]});
    await saveVeteran('No');
    const veteran=await context.newPage();
    await veteran.goto(urls.workday.replace('_R123','_R657')+'?veteran=1');
    await veteran.bringToFront();
    const remaining=total=>panel.getByText(`Voluntary Disclosures · 1 fields · ${total} required to fill`,{exact:true});
    await remaining(1).waitFor();
    await autofill.click();
    await remaining(0).waitFor();
    assert.equal(await veteran.locator('#veteran').textContent(),veteranOptions[2]);
    assert.equal(await panel.getByRole('heading',{name:'Needs you'}).count(),0);

    await saveVeteran('Yes');
    await veteran.goto(urls.workday.replace('_R123','_R658')+'?veteran=1');
    await remaining(1).waitFor();
    await autofill.click();
    await panel.getByText('Choose your veteran status in Set screening answers or on the page.',{exact:true}).waitFor();
    assert.equal(await veteran.locator('#veteran').textContent(),'Select One');
    await panel.getByRole('button',{name:'Set screening answers'}).click();
    const veteranDialog=panel.getByRole('dialog',{name:'Set screening answers'});
    await veteranDialog.getByLabel('Veteran status',{exact:true}).selectOption('Veteran, not a protected veteran');
    await veteranDialog.getByRole('button',{name:'Save and fill'}).click();
    await remaining(0).waitFor();
    assert.equal(await veteran.locator('#veteran').textContent(),veteranOptions[1]);
    assert.equal(await veteran.evaluate(()=>window.meshjobSubmits),0);
    await veteran.close();
    metrics.workdayVeteran=true;

    const dateTab=await context.newPage();
    for(const [req,mode] of [['R659','empty'],['R660','stale'],['R661','reject']]) {
      await dateTab.goto(urls.workday.replace('R123',req)+'?date='+mode);
      await dateTab.bringToFront();
      await panel.getByText('Self Identify · 3 fields · 3 required to fill',{exact:true}).waitFor();
      await autofill.click();
      if(mode==='reject') {
        await panel.getByRole('heading',{name:'Could not fill'}).waitFor();
        assert.equal(await panel.getByText('Self Identify · 3 fields · 3 required to fill',{exact:true}).count(),1);
        assert.equal(await panel.getByText(/^[1-3] filled$/).count(),0);
        assert.equal(await dateTab.evaluate(()=>window.committedDate),'');
        continue;
      }
      await panel.getByText('Self Identify · 3 fields · 0 required to fill',{exact:true}).waitFor();
      const expected=mode==='stale'?'10/04/2024':await dateTab.evaluate(()=>{
        const now=new Date();
        return [now.getMonth()+1,now.getDate(),now.getFullYear()].map(value=>String(value).padStart(2,'0')).join('/');
      });
      assert.deepEqual(await dateTab.evaluate(()=>[window.committedDate,window.dateCommits]),[expected,[expected]]);
      assert.equal(await dateTab.locator('#error').isVisible(),false);
      await dateTab.getByRole('button',{name:'Save and Continue'}).click();
      await dateTab.getByRole('heading',{name:'Review',exact:true}).waitFor();
    }
    await dateTab.close();
    metrics.workdayDates=true;

    await rpc(dashboard,'secret:registration',{email:registrationEmail,password:registrationPassword});
    const registration=await context.newPage();
    await registration.goto(urls.workday.replace('_R123','_R652')+'?registration=1');
    await registration.bringToFront();
    await panel.getByText('Create an account',{exact:true}).waitFor();
    assert.equal(await panel.getByText('Sign in required',{exact:true}).count(),0);
    assert.equal(await panel.getByRole('button',{name:'Autofill',exact:true}).count(),0);
    const fillEmail=panel.getByRole('button',{name:'Fill email and password',exact:true});
    await fillEmail.click();
    await panel.getByLabel('Company',{exact:true}).fill('Fixture Employer');
    await panel.getByRole('button',{name:'Done',exact:true}).click();
    await registration.locator('#registration-email').fill('other@example.invalid');
    await fillEmail.click();
    await panel.getByText(/registration form has a different email/).waitFor();
    assert.equal(await registration.locator('#registration-password').inputValue(),'');
    await registration.locator('#registration-email').fill('');
    await fillEmail.click();
    await panel.getByText('Email and password filled. Create the account on the page.',{exact:true}).waitFor();
    assert.equal(await registration.locator('#registration-email').inputValue(),registrationEmail);
    assert.equal(await registration.locator('#registration-password').inputValue(),registrationPassword);
    assert.equal(await registration.locator('#confirmation-password').inputValue(),registrationPassword);
    assert.equal(await registration.evaluate(()=>window.meshjobSubmits),0);
    assert.equal(await registration.locator('input[type=checkbox]').isChecked(),false);
    await panel.screenshot({path:join(run,'panel-sign-up.png')});
    // The sign-in form of the same site is left to Chrome Password Manager.
    await registration.goto(urls.workday.replace('_R123','_R652')+'?registration=login');
    await panel.getByText('Sign in required',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Fill email and password',exact:true}).count(),0);
    assert.equal(await registration.locator('#registration-password').inputValue(),'');
    await registration.close();

    const listing=await context.newPage();
    await listing.goto(blueYonder+'/JDA_Careers/job/Dallas/Backend-Engineer_900120-1');
    syncStart=performance.now();
    await listing.bringToFront();
    await panel.getByText('Blue Yonder',{exact:true}).waitFor();
    metrics.panelSync.tabSwitchMs=performance.now()-syncStart;
    assert.equal(await panel.getByRole('button',{name:'Save to Tracker',exact:true}).count(),0);
    assert.equal(await panel.getByRole('button',{name:'Open in Dashboard',exact:true}).count(),0);
    assert.equal(await listing.url(),blueYonder+'/JDA_Careers/job/Dallas/Backend-Engineer_900120-1');
    {
      const jazz=await context.newPage();
      await jazz.goto(databricks+'/jazz/apply');
      const ref=await starter(dashboard,jazz,'generic');
      const rows=Object.fromEntries(ref.inspection.fields.map(row=>[row.label,row]));
      for(const label of ['Do you have an active DoD/DOW secret clearance?','Do you meet all of the requirements in the position description?'])
        assert.deepEqual([rows[label].required,rows[label].filled],[true,false],label);
      assert.deepEqual([rows.Name.critical,rows.Name.consent,rows.Date.critical],[false,false,false]);
      assert.equal(rows.Gender.preset,'Decline to answer');
      const {createFillPlan}=await import('../src/form-rules.js');
      const plan=createFillPlan(ref.inspection.fields,{profile:{...defaultConfig.profile,postal:'53705'},job:ref.inspection.job,
        answers:[['What is your gender?','Male'],['How would you identify your race?','Asian'],
          ['How many days a week can you work in the office?','5 days']].map(([questionKey,value])=>({verified:true,scope:'global',type:'any',questionKey,value})),
        materials:{resume:{name:'fixture.pdf',data:Buffer.from('%PDF-1.4\n%%EOF').toString('base64')}}});
      await rpc(dashboard,'form:fill',{...ref,plan,materials:{}});
      const data=await jazz.evaluate(()=>Object.fromEntries(['resumator-firstname-value','resumator-postal-value','clearance','onsite','requirements','gender','race','signature','signed']
        .map(id=>[id,document.getElementById(id).value]).concat([['file',document.getElementById('resumator-resume-value').files[0]?.name],
          ['shown',getComputedStyle(document.getElementById('resume-upload')).display],['submits',window.meshjobSubmits]])));
      assert.deepEqual(data,{'resumator-firstname-value':'Taylor','resumator-postal-value':'53705',clearance:'resumator_no_selection',onsite:'Yes',requirements:'resumator_no_selection',
        gender:'2',race:'54',signature:'Taylor Example',signed:data.signed,file:'fixture.pdf',shown:'block',submits:0});
      assert.match(data.signed,/^\d{2}\/\d{2}\/\d{4}$/);
      await jazz.close();
    }
    {
      const gh=await context.newPage();
      await gh.goto(databricks+'/gh/apply');
      const ref=await starter(dashboard,gh,'generic');
      const labels={'Country':'country','Do you have the legal right to work without a visa sponsorship in the chosen location?':'right','DEPT® Privacy Statement':'privacy'};
      const rows=ref.inspection.fields.filter(row=>labels[row.label]);
      assert.deepEqual(rows.map(row=>[labels[row.label],row.type,row.filled,row.required]),[['country','combobox',false,true],['right','combobox',false,true],['privacy','combobox',false,true]]);
      const named=Object.fromEntries(rows.map(row=>[row.id,labels[row.label]]));
      const {createFillPlan,authorizationQuestion,sponsorshipQuestion}=await import('../src/form-rules.js');
      // Work questions that name no country use the United States answers (non-US work answers are no longer used).
      const answers=[[authorizationQuestion('United States'),'No'],[sponsorshipQuestion('United States'),'Yes']]
        .map(([questionKey,value])=>({verified:true,scope:'global',type:'any',questionKey,value}));
      const plan=createFillPlan(ref.inspection.fields,{profile:defaultConfig.profile,job:{title:'AI Engineer',location:'Chicago, IL'},answers});
      assert.deepEqual(plan.map(row=>[named[row.id],row.value]).sort(),[['country','Canada'],['privacy','I agree'],['right','No']]);
      await rpc(dashboard,'form:fill',{...ref,plan,materials:{}});
      const data=await gh.evaluate(()=>Object.fromEntries(['country','right','privacy'].map(id=>[id,document.getElementById(id+'-value').textContent]).concat([['submits',window.meshjobSubmits]])));
      assert.deepEqual(data,{country:'Canada +1',right:'No',privacy:'I hereby agree and accept',submits:0});
      await gh.close();
    }
    const custom=await context.newPage();
    await custom.goto(databricks+'/company/careers/engineering/ai-engineer-9000000139');
    await custom.bringToFront();
    await panel.getByRole('heading',{name:'AI Engineer',exact:true}).waitFor();
    await panel.getByText('Databricks',{exact:true}).waitFor();
    await custom.getByRole('button',{name:'Apply now'}).click();
    const embed=custom.frameLocator('iframe[title="Greenhouse Job Board"]');
    await panel.getByText(/2 required to fill$/).waitFor();
    await embed.getByRole('button',{name:'Show more'}).click();
    await panel.getByText(/3 required to fill$/).waitFor();
    assert.equal(await autofill.isEnabled(),true);
    assert.equal(await panel.getByText('Verification required',{exact:true}).count(),0);
    await embed.locator('body').evaluate(body=>body.insertAdjacentHTML('beforeend',
      '<div id="active-verification" data-captcha-challenge>Complete the verification</div>'));
    await panel.getByText('Verification required',{exact:true}).waitFor();
    assert.equal(await autofill.isDisabled(),true);
    await embed.locator('#active-verification').evaluate(node=>node.remove());
    await panel.getByText('Verification required',{exact:true}).waitFor({state:'hidden'});
    // An opened reCAPTCHA puzzle pauses filling; the "I'm not a robot" box inside the form never does.
    await embed.locator('#puzzle').evaluate(frame=>Object.assign(frame.parentElement.style,{visibility:'visible',top:'0px'}));
    await panel.getByText('Verification required',{exact:true}).waitFor();
    assert.equal(await autofill.isDisabled(),true);
    await embed.locator('#puzzle').evaluate(frame=>Object.assign(frame.parentElement.style,{visibility:'hidden',top:'-9999px'}));
    await panel.getByText('Verification required',{exact:true}).waitFor({state:'hidden'});
    await autofill.click();
    await panel.getByText('Preparing',{exact:true}).waitFor();
    await panel.getByText('3 filled',{exact:true}).waitFor();
    assert.equal(await embed.locator('#first').inputValue(),'Taylor');
    assert.equal(await embed.locator('#preferred').inputValue(),'Tay');
    assert.equal(await embed.locator('#email').inputValue(),defaultConfig.profile.email);
    assert.equal(await custom.locator('#site-search').inputValue(),'');
    assert.equal(await embed.locator('body').evaluate(()=>window.meshjobSubmits),0);
    await custom.locator('iframe').evaluate(frame=>{const next=new URL(frame.src);next.searchParams.set('revision','2');frame.src=next.href;});
    await panel.getByText(/2 required to fill$/).waitFor();
    await custom.close();
    const ungranted='https://new-employer.example/jobs/first';
    await context.route(ungranted,route=>route.fulfill({contentType:'text/html',body:'<h1>Job on an ungranted site</h1>'}));
    const otherSite=await context.newPage();
    await otherSite.goto(ungranted,{timeout:7000});
    await otherSite.bringToFront();
    await panel.getByText(/click the MeshJob toolbar icon/i).waitFor({timeout:3000});
    assert.equal(await autofill.count(),0);
    await listing.bringToFront();
    await panel.getByText('Blue Yonder',{exact:true}).waitFor({timeout:3000});
    await otherSite.close();
    // Viewing the posting leaves it untracked. Autofill creates the Preparing entry from the application form.
    await listing.getByRole('button',{name:'Apply now',exact:true}).click();
    await autofill.waitFor();
    assert.equal(await panel.getByText('Preparing',{exact:true}).count(),0);
    await autofill.click();
    await panel.getByText('Preparing',{exact:true}).waitFor();
    await until(async()=>await listing.locator('#first').inputValue()===defaultConfig.profile.givenName);
    assert.equal(await listing.evaluate(()=>window.meshjobSubmits),0);
    await listing.close();await panel.close();
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    const backend=dashboard.getByRole('button',{name:'Backend Engineer',exact:true});
    await backend.waitFor();
    const backendRow=dashboard.getByRole('row').filter({has:backend});
    assert.equal(await backendRow.getByText('Preparing',{exact:true}).innerText(),'Preparing');
    await backend.click();
    const backendDetails=dashboard.getByRole('complementary').filter({has:dashboard.getByRole('heading',{name:'Backend Engineer',exact:true})});
    await backendDetails.getByText('Job description',{exact:true}).click();
    assert.equal(await backendDetails.locator('.job-description').innerText(),'Design APIs and verify releases.');
    await backendDetails.getByRole('button',{name:'Close',exact:true}).click();

    await rpc(dashboard,'secret:claude',{key:testToken,agreed:true});
    const zipBytes=await dashboard.evaluate(async ()=>{
      document.querySelector('nav a[href="#settings"]').click();
      return chrome.storage.local.get('claudeKey').then(result=>result.claudeKey.length);
    });
    assert.equal(zipBytes,testToken.length);
    const page=await context.newPage();
    const address=urls.greenhouse.replace('111','391');
    await page.goto(address);
    const probe=await until(()=>tabId(dashboard,address));
    const isolated=await dashboard.evaluate(async tabId=>{
      const [{result}]=await chrome.scripting.executeScript({target:{tabId},func:async()=>{
        try{return !!(await chrome.storage.local.get('claudeKey')).claudeKey;}catch{return false;}
      }});
      return result;
    },probe);
    assert.equal(isolated,false);
    await page.close();

    await dashboard.evaluate(async()=>{
      await new Promise((resolve,reject)=>{
        const open=indexedDB.open('meshjob');open.onerror=()=>reject(open.error);open.onsuccess=()=>{
          const db=open.result;const tx=db.transaction('jobs','readwrite');const store=tx.objectStore('jobs');
          for(let i=0;i<3000;i++) store.put({id:'perf-'+i,keys:[],urls:[],sourceIds:[],members:{},active:true,official:false,
            company:'Example '+i%100,title:'Operations Coordinator '+i,location:'Remote',firstSeenAt:new Date(1_795_600_000_000+i).toISOString()});
          tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
        };
      });
    });
    for(let i=0;i<20;i++){
      await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();await dashboard.getByRole('heading',{name:'Tracker',exact:true}).waitFor();
      metrics.warm.push(await measureWarm(dashboard));
    }
    for(let i=0;i<6;i++){
      const page=await context.newPage();
      await page.goto('chrome-extension://'+id+'/dashboard.html');
      await page.getByRole('heading',{name:'Discover',exact:true}).waitFor();
      metrics.cold.push(await page.evaluate(()=>performance.getEntriesByName('meshjob-render')[0].startTime));
      await page.close();
    }
    await dashboard.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
    await dashboard.screenshot({path:join(run,'dashboard-light.png')});
    await dashboard.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await dashboard.screenshot({path:join(run,'dashboard-dark.png')});
    await dashboard.setViewportSize({width:480,height:780});
    await dashboard.screenshot({path:join(run,'dashboard-narrow.png')});
    assert.ok(await dashboard.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    const preferences=dashboard.getByRole('button',{name:'Preferences',exact:true});
    const dialog=dashboard.getByRole('dialog',{name:'Preferences'});
    await preferences.click();
    await dialog.waitFor();
    await dashboard.screenshot({path:join(run,'discover-preferences-narrow.png')});
    assert.ok(await dialog.locator('.dialog-body').evaluate(body=>body.scrollWidth<=body.clientWidth));
    await dashboard.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.ok(await preferences.evaluate(button=>document.activeElement===button));
    assert.equal(metrics.externalApplicationRequests,0);
    assert.equal(hits,0);
    assert.deepEqual(allErrors,[]);
  } finally {
    const values=values=>({n:values.length,p50:percentile(values,.5),p95:percentile(values,.95)});
    Object.assign(metrics,{run,environment:await dashboard.evaluate(()=>navigator.userAgent).catch(()=>null),
      warmSummary:values(metrics.warm),coldSummary:values(metrics.cold),fillSummary:values(metrics.forms.map(row=>row.duration)),flowSummary:values(metrics.forms.map(row=>row.flowMs)),pageErrors:allErrors});
    await writeFile(join(run,'browser-results.json'),JSON.stringify(metrics,null,2)+'\n');
    t.diagnostic('Browser evidence: '+join(run,'browser-results.json'));
    await close();
  }
});

test('Discover displays a list lead with its attribution and without a verification badge',async()=>{
  const {dashboard,close}=await contextFor(baseDist,'discover-list-lead');
  try {
    await rpc(dashboard,'settings:update',{config:{...defaultConfig,preferences:{titles:[],countries:['United States']}}});
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    const source=CATALOG.find(row=>row.name.startsWith('SimplifyJobs New Grad'));
    const at=new Date().toISOString();
    const url='https://www.tesla.com/careers/search/job/900116';
    const title='Firmware Software Development Engineer';
    await putInStore(dashboard,'jobs',{id:'tesla-list-lead',company:'Tesla',title,url,urls:[url],keys:[],sourceIds:[source.id],active:true,
      official:false,firstSeenAt:at,listedAt:at,attribution:'Simplify',location:'Palo Alto, CA',countries:['United States']});
    await dashboard.reload();
    const row=dashboard.locator('.job-row').filter({has:dashboard.getByRole('button',{name:title,exact:true})});
    await row.waitFor();
    assert.match(await row.locator('.meta').innerText(),/Tesla.*Simplify/);
    assert.equal(await row.getByText('Unverified lead',{exact:true}).count(),0);
    assert.equal(await row.getByRole('link',{name:'Apply',exact:true}).getAttribute('href'),url);
  } finally { await close(); }
});

test('Discover imports a verified official Amazon job and offers Tracker for a restricted employer',async()=>{
  const url='https://www.amazon.jobs/en/jobs/90000130/software-development-engineer';
  const html='<meta property="og:url" content="'+url+'"><h1>Official fixture engineer</h1>'+
    '<a href="/applicant/jobs/90000130/apply">Apply</a><div id="job-detail-body">'+
    '<div class="content"><p>Build software in Seattle.</p></div>'+
    '<div class="location-icon"><ul><li>USA, WA, Seattle</li></ul></div></div>';
  const folder=join(run,'official-import-dist');
  await cp(baseDist,folder,{recursive:true});
  const background=join(folder,'background.js');
  const fixture=`{
    const url=${JSON.stringify(url)},html=${JSON.stringify(html)};
    const real=globalThis.fetch;
    globalThis.fetch=(target,options)=>{
      if(String(target)===new URL('/robots.txt',url).href) return Promise.resolve(new Response('User-agent: *\\nAllow: /'));
      if(String(target)===url) return Promise.resolve(new Response(html));
      return real(target,options);
    };
  }\n`;
  await writeFile(background,fixture+await readFile(background,'utf8'));
  const {dashboard,close}=await contextFor(folder,'official-import');
  try {
    const openImport=async()=>{
      await dashboard.locator('summary[aria-label="More actions"],summary[title="More actions"]').first().click();
      await dashboard.getByRole('button',{name:'Import official job',exact:true}).click();
    };
    await openImport();
    await dashboard.getByLabel('Official job URL').fill(url+'?utm_source=test');
    await dashboard.getByRole('button',{name:'Verify and import'}).click();
    await until(()=>dashboard.url().includes('#discover/'),10000).catch(async error=>{
      throw new Error(error.message+' '+await dashboard.locator('dialog').allTextContents());
    });
    const target=dashboard.url();
    const apply=dashboard.getByRole('link',{name:'Apply',exact:true});
    await apply.first().waitFor();
    assert.equal(await apply.first().getAttribute('href'),url);
    const cursor='https://cursor.com/careers/fwd-deployed-engineer';
    await dashboard.goto(target.split('#')[0]+'#discover/import/'+encodeURIComponent(cursor));
    await dashboard.getByLabel('Official job URL').waitFor();
    assert.equal(await dashboard.getByLabel('Official job URL').inputValue(),cursor);
    await dashboard.getByRole('button',{name:'Verify and import'}).click();
    await dashboard.getByRole('button',{name:'Add manually in Tracker'}).click();
    assert.equal(await dashboard.getByLabel('Company',{exact:true}).inputValue(),'Cursor');
    await dashboard.getByLabel('Job title',{exact:true}).fill('Forward Deployed Engineer');
    await dashboard.getByRole('button',{name:'Save',exact:true}).click();
    await dashboard.getByRole('link',{name:'Tracker',exact:true}).click();
    await dashboard.getByRole('button',{name:'Forward Deployed Engineer',exact:true}).waitFor();
  } finally { await close(); }
});

test('saved application forms fill from the profile without submitting across eight ATSs',async t=>{
  const {atsFixture,atsVariants,fakeAnswers,fakeProfile,fakeResume,fixtureUrls,fixtureValue,clientRead,safetyScript,submitGuard,
    autofillRetryFixture,genericAttachmentCases,genericAttachmentFixture,workableSubmitFixture}=await import('./fixtures/ats-autofill.mjs');
  const dist=join(run,'ats-autofill-extension');
  await cp(baseDist,dist,{recursive:true});
  const manifestPath=join(dist,'manifest.json');
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  manifest.host_permissions=Object.values(fixtureUrls).map(url=>new URL(url).origin+'/*');
  manifest.permissions=[...new Set([...manifest.permissions,'webNavigation'])];
  manifest.optional_permissions=(manifest.optional_permissions??[]).filter(permission=>permission!=='webNavigation');
  await writeFile(manifestPath,JSON.stringify(manifest));
  const {context,dashboard,id,close}=await contextFor(dist,'ats-autofill');
  try {
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    await rpc(dashboard,'settings:update',{config:{profile:fakeProfile,onboarded:true,advance:false}});
    for(const [index,answer] of fakeAnswers.entries()) await putInStore(dashboard,'answers',{...answer,id:'fixture-answer-'+index});
    await dashboard.evaluate(resume=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('meshjob');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('materials','readwrite');
        const bytes=Uint8Array.from(atob(resume.data),character=>character.charCodeAt(0));
        tx.objectStore('materials').put({id:'fixture-resume',type:'resume',name:resume.name,revision:1,blob:new Blob([bytes],{type:resume.mime})});
        tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
      };
    }),fakeResume);
    const panel=await context.newPage();
    const panelUrl='chrome-extension://'+id+'/panel.html';
    await panel.goto(panelUrl);
    await t.test('Tailored resume is saved immediately and stays with its application',async()=>{
      const page=await context.newPage();
      try {
        const fixture=genericAttachmentFixture(genericAttachmentCases[0]);
        const url=fixture.url.replace('89111cc5','89111ccb');
        const second=url.replace('89111ccb','89111ccc');
        const body=fixture.body.replace('<form>','<script type="application/ld+json">'+JSON.stringify({
          '@type':'JobPosting',title:'Test Engineer',hiringOrganization:{name:'Fixture Employer'}
        })+'</script><form>');
        await page.route('**/*',route=>route.request().method()==='GET'&&[url,second].includes(route.request().url())?
          route.fulfill({contentType:'text/html',body}):route.abort());
        await page.goto(url);
        await page.bringToFront();
        const autofill=panel.getByRole('button',{name:'Autofill',exact:true});
        await autofill.waitFor();
        const resume=panel.getByRole('combobox',{name:'Resume',exact:true});
        await resume.selectOption({label:'Tailored resume'});
        const applications=()=>dashboard.evaluate(()=>new Promise(resolve=>{
          const open=indexedDB.open('meshjob');
          open.onsuccess=()=>{
            const db=open.result;
            const request=db.transaction('applications').objectStore('applications').getAll();
            request.onsuccess=()=>{db.close();resolve(request.result);};
          };
        }));
        const appFor=async address=>(await applications()).find(app=>app.url===address);
        await until(async()=>(await appFor(url))?.materials?.resume?.tailored===true);
        assert.deepEqual((await appFor(url)).materials.resume,{tailored:true});
        await autofill.click();
        await page.waitForFunction(()=>document.querySelector('#first').value==='Test');
        await autofill.waitFor();
        assert.equal(await page.locator('#resume').evaluate(node=>node.files.length),0);
        await page.goto(second);
        await autofill.waitFor();
        await until(async()=>(await resume.inputValue())==='fixture-resume');
        await page.goto(url);
        await autofill.waitFor();
        await until(async()=>(await resume.inputValue())==='tailored');
      } finally {await page.close();}
    });
    await t.test('generic attachment feedback controls whether Tracker records the resume',async()=>{
      for(const fixtureCase of genericAttachmentCases) {
        const page=await context.newPage();
        try {
          const {url,body}=genericAttachmentFixture(fixtureCase);
          await page.route('**/*',route=>route.request().method()==='GET'&&route.request().url()===url?
            route.fulfill({contentType:'text/html',body}):route.abort());
          await page.goto(url);
          const ref=await starter(dashboard,page,'lever');
          const row=ref.inspection.fields.find(row=>row.type==='file');
          assert.ok(row);
          const result=await rpc(dashboard,'form:fill',{...ref,plan:[{id:row.id,file:fakeResume,authority:'profile'}],
            materials:{resume:'fixture-resume'}});
          const uploaded=result.results.find(field=>field.id===row.id);
          assert.equal(uploaded?.state,fixtureCase.state,fixtureCase.mode);
          if(fixtureCase.state==='unconfirmed') {
            assert.equal(uploaded.error,'Uploaded; check the attachment on the page');
            assert.equal(await page.locator('#resume').evaluate(node=>node.files[0]?.name),fakeResume.name);
          }
          if(fixtureCase.state==='filled') assert.equal(await page.locator('#resume').evaluate(node=>node.files.length),0);
          const app=await getApp(dashboard,ref.applicationId);
          assert.equal(app.materials?.resume?.name,fixtureCase.state==='filled'?fakeResume.name:undefined,fixtureCase.mode);
        } finally {await page.close();}
      }
    });
    await t.test('sidebar retries a settled step once and preserves a manual edit',async()=>{
      const page=await context.newPage();
      try {
        const {url,body}=autofillRetryFixture;
        await page.route('**/*',route=>route.request().method()==='GET'&&route.request().url()===url?
          route.fulfill({contentType:'text/html',body}):route.abort());
        await page.goto(url);
        const stored=await until(()=>tabId(dashboard,url));
        await panel.goto(panelUrl+'#autofill-tab-'+stored);
        await panel.reload();
        const autofill=panel.getByRole('button',{name:'Autofill',exact:true});
        await autofill.waitFor();
        await page.locator('#manual').fill('Manual edit');
        await autofill.click();
        await until(()=>page.evaluate(()=>window.fillAttempts.last>=2&&window.fillAttempts.gender>=1),15000);
        await wait(1000);
        assert.deepEqual(await page.evaluate(()=>window.fillAttempts),{first:2,last:2,gender:1});
        assert.equal(await page.locator('#first').inputValue(),fakeProfile.givenName);
        assert.equal(await page.locator('#last').inputValue(),'');
        assert.equal(await page.locator('#gender').inputValue(),'decline');
        assert.equal(await page.locator('#manual').inputValue(),'Manual edit');
      } finally {
        await panel.goto(panelUrl);
        await panel.reload();
        await page.close();
      }
    });
    await t.test('a manual Submit application click asks Submitted? on each ATS, also after a redirect',async()=>{
      const cases=Object.keys(fixtureUrls).filter(provider=>!['workday','icims'].includes(provider)).flatMap(provider=>
        [false,true].map(redirect=>({provider,redirect,...atsFixture(provider,0)})));
      // Live Workable shape: no Autofill first and no page change after the click.
      cases.unshift({provider:'workable live shape',redirect:false,...workableSubmitFixture});
      for(const {provider,redirect,url,body} of cases) {
        const page=await context.newPage();
        try {
          // The employer page handles its own submit: it cancels navigation and shows a thank-you view,
          // optionally on a new address that no longer names the job.
          await page.addInitScript(redirect=>addEventListener('submit',event=>{
            event.preventDefault();
            setTimeout(()=>{
              if(redirect) history.pushState(null,'','/thank-you');
              document.querySelector('main').innerHTML='<h1>Thank you for applying</h1>';
            },50);
          }),redirect);
          await page.route('**/*',route=>route.request().method()==='GET'&&route.request().url()===url?
            route.fulfill({contentType:'text/html',body}):route.abort());
          await page.goto(url);
          await page.bringToFront();
          await panel.getByRole('button',{name:'Autofill',exact:true}).waitFor();
          await page.getByRole('button',{name:'Submit application'}).click();
          const label=provider+(redirect?' after a redirect':'');
          const prompt=panel.getByRole('region',{name:'Application submission'});
          await prompt.getByText('Submitted?',{exact:true}).waitFor({timeout:10000}).catch(()=>{
            throw new Error(label+': no Submitted? prompt after a manual submit');
          });
          if(url===workableSubmitFixture.url) {
            const app=await dashboard.evaluate(url=>new Promise(resolve=>{
              const request=indexedDB.open('meshjob');
              request.onsuccess=()=>{
                const read=request.result.transaction('applications').objectStore('applications').getAll();
                read.onsuccess=()=>resolve(read.result.find(app=>app.url===url));
              };
            }),url);
            assert.equal(app?.title,workableSubmitFixture.title);
            assert.equal(app?.company,workableSubmitFixture.company);
            // A tailored resume can be uploaded directly on the page.
            assert.ok(await panel.getByRole('combobox',{name:'Resume'}).evaluate(node=>
              [...node.options].some(option=>option.value==='tailored'&&option.text==='Tailored resume')));
          }
          await prompt.getByRole('button',{name:'No',exact:true}).click({timeout:10000}).catch(error=>{
            throw new Error(label+': '+error.message.split('\n')[0]);
          });
          await prompt.waitFor({state:'hidden'});
        } finally {await page.close();}
      }
    });
    for(const provider of Object.keys(fixtureUrls)) await t.test(provider,async()=>{
      for(const variant of atsVariants(provider)) {
        const {url,body,fields}=atsFixture(provider,variant);
        const newUpload=fields.find(field=>field.newGreenhouseUpload);
        const page=await context.newPage();
        try {
          await page.addInitScript(safetyScript,submitGuard.source);
          await page.route('**/*',route=>route.request().method()==='GET'&&route.request().url()===url?
            route.fulfill({contentType:'text/html',body}):route.abort());
          await page.goto(url);
          await page.bringToFront();
          if(newUpload) {
            const tabId=await dashboard.evaluate(async url=>(await chrome.tabs.query({})).find(tab=>tab.url===url).id,url);
            await panel.goto(panelUrl+'#autofill-tab-'+tabId);
            await panel.reload();
          }
          if(provider==='workday') {
            const inspection=await dashboard.evaluate(async url=>{
              const tab=(await chrome.tabs.query({})).find(tab=>tab.url===url);
              return chrome.runtime.sendMessage({type:'form:inspect',tabId:tab.id});
            },url);
            assert.equal(inspection.ok,true);
            assert.ok(!inspection.value.fields.some(row=>row.name==='languageSelectorButton'));
          }
          await panel.getByRole('button',{name:/^(?:Autofill|Fill this page)$/}).click();
          await until(()=>page.locator('#late input').inputValue({timeout:200}).then(value=>value==='6').catch(()=>false),15000);
          const values=await page.evaluate(clientRead,{rows:fields,fixture:true});
          for(const [index,field] of fields.entries()) {
            assert.equal(fixtureValue(field,values[index]),fixtureValue(field,field.fallback??field.expected),field.label);
          }
          if(newUpload) {
            const diagnostics=JSON.parse(await panel.locator('#app').getAttribute('data-autofill-results'));
            assert.ok(diagnostics.results.some(row=>row.label===newUpload.label&&row.state==='filled'&&row.file===fakeResume.name));
          }
          assert.equal(await page.locator('#manual').inputValue(),'Manual edit');
        } finally {
          if(newUpload) {await panel.goto(panelUrl);await panel.reload();}
          await page.close();
        }
      }
    });
  } finally {await close();}
});

test('Workday Submitted prompt stays available after a redirect and records No and a later Yes',async()=>{
  const {context,dashboard,id,close}=await contextFor(baseDist,'workday-submitted');
  try {
    await rpc(dashboard,'mode:set',{mode:'Paused'});
    await rpc(dashboard,'settings:update',{config:defaultConfig});
    const panel=await context.newPage();
    await panel.goto('chrome-extension://'+id+'/panel.html');
    const page=await context.newPage(), review=urls.workday.replace('R123','R909');
    const redirected=workday+'/Careers/candidateHome';
    await page.route('**/*',route=>route.request().method()==='GET'&&[review,redirected].includes(route.request().url())?
      route.fulfill({contentType:'text/html',body:route.request().url()===review?fixture('workday'):'<!doctype html><main><h1>Candidate Home</h1></main>'}):route.abort());
    await page.goto(review);
    await page.bringToFront();
    // Let the panel inspect the form before a separate tab prepares its application.
    const autofill=panel.getByRole('button',{name:/^(?:Autofill|Fill this page)$/});
    await autofill.waitFor();
    const {applicationId,tabId}=await starter(dashboard,page,'workday');
    const attempt=async redirect=>{
      if(redirect) await page.evaluate(path=>{
        history.pushState(null,'',path);
        document.querySelector('main').innerHTML='<h1 data-automation-id="applicationSubmitted">Application Submitted</h1>';
      },redirected);
      // Send the content-side tracker message directly. No employer submit control is involved.
      const response=await dashboard.evaluate(async ({tabId,review})=>{
        const [result]=await chrome.scripting.executeScript({target:{tabId},args:[review],func:page=>
          chrome.runtime.sendMessage({type:'page:intent',page})});
        return result.result;
      },{tabId,review});
      assert.equal(response?.ok,true,response?.error);
      await page.bringToFront();
    };
    const prompt=panel.getByRole('region',{name:'Application submission'});
    const looksRight=()=>prompt.evaluate(node=>{
      const label=node.querySelector('span'), yes=[...node.querySelectorAll('button')].find(item=>item.textContent==='Yes');
      return parseFloat(getComputedStyle(label).fontSize)>=18&&Number(getComputedStyle(label).fontWeight)>=700&&yes.getBoundingClientRect().height>=44;
    });
    // Still on the form: Submitted? sits directly under the Autofill button, not at the top of the panel.
    await attempt(false);
    await prompt.getByText('Submitted?',{exact:true}).waitFor();
    assert.equal(await prompt.evaluate(node=>{
      const previous=node.previousElementSibling;
      return previous?.tagName==='BUTTON'&&/^(?:Autofill|Fill this page)$/.test(previous.textContent.trim())&&
        !node.closest('.card')&&node.getBoundingClientRect().top>=previous.getBoundingClientRect().bottom;
    }),true,'The prompt sits immediately below Autofill on the active form.');
    assert.ok(await looksRight(),'The form prompt has a prominent label and a full-size Yes button.');
    await prompt.getByRole('button',{name:'No',exact:true}).click();
    await until(async()=>(await getApp(dashboard,applicationId)).submission==='unverified');
    await prompt.waitFor({state:'hidden'});
    // After a redirect away from the form there is no Autofill button; the prompt follows under the job title.
    await attempt(true);
    await autofill.waitFor({state:'hidden'});
    const redirectedPrompt=prompt.and(panel.locator('.card-head + .submission-prompt'));
    await redirectedPrompt.getByText('Submitted?',{exact:true}).waitFor();
    assert.equal(await prompt.evaluate(node=>node.previousElementSibling?.matches('.card-head')&&
      !!node.previousElementSibling.querySelector('h1')?.textContent),true,'The redirected prompt sits under the job title.');
    assert.ok(await looksRight(),'The redirected prompt retains the label and button sizes.');
    await prompt.getByRole('button',{name:'Yes',exact:true}).click();
    await until(async()=>(await getApp(dashboard,applicationId)).submission==='submitted');
    assert.ok((await getApp(dashboard,applicationId)).appliedAt);
  } finally {await close();}
});
