import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { DomUtils,parseDocument } from 'htmlparser2';
import { autofillQueues,readOnlyGraphql } from '../scripts/live-autofill-policy.mjs';
import { auditForm,inspect,reportFields,reportSiteValidation,summarizeSiteValidation } from '../scripts/autofill-harness.mjs';
import { backgroundPage,emulateActivePage } from '../scripts/chrome-cdp.mjs';
import { createFillPlan,pickLocationOption } from '../src/form-rules.js';
import { clientRead,fakeProfile,fixtureUrls,installLeverLocation } from './fixtures/ats-autofill.mjs';

test('site validation reports retained DOM values rejected after blur, cleared values and native constraints',async()=>{
  const root=parseDocument(`
    <form>
      <div class="field"><input id="email" value="test@example.net" aria-describedby="hint linked described" aria-errormessage="linked">
        <span id="hint">Use your personal email address.</span><span id="linked" hidden>Email is required</span>
        <span id="described">Invalid email address.</span>
        <span class="error" hidden>Stale email error</span>
      </div>
      <div class="form-group"><input id="location" value="Chicago"><span class="error-message" hidden>Select a location</span></div>
      <div class="ashby-application-form-field-entry"><input id="phone" value="3125550147"><span class="_error_123">Use a different phone number</span></div>
      <div data-automation-id="formField-other"><input id="other" value="Test"><span data-automation-id="errorMessage">Other is required</span></div>
      <div><input id="name" value="Test"><span role="alert">Successfully saved</span></div>
      <div><input id="native" value="Test"></div>
      <div><input id="missing" aria-required="true"></div>
      <div><input id="unplanned" aria-required="true"></div>
      <div><input id="aria" value="Test" aria-invalid="true"></div>
    </form>`);
  const matches=(node,selector)=>selector.match(/(?:[^,()]|\([^)]*\))+/g).some(part=>{
    const [simple,excluded]=part.trim().split(':not(');
    if(excluded&&matches(node,excluded.slice(0,-1))) return false;
    if(simple===':disabled') return Object.hasOwn(node.attribs,'disabled');
    if(simple==='*') return true;
    if(simple.startsWith('.')) return node.attribs.class?.split(/\s+/).includes(simple.slice(1));
    const [,tag,attribute,operator,value,insensitive]=/^([\w-]*)(?:\[([\w-]+)(?:(\^=|\*=|\$=|=)"?([^"\] ]+)"?( i)?)?\])?$/.exec(simple)??[];
    if(tag===undefined||tag&&tag!==node.name) return false;
    if(!attribute) return true;
    const actual=node.attribs[attribute];
    if(actual===undefined) return false;
    if(operator==='*=') return (insensitive?actual.toLowerCase():actual).includes(value);
    if(operator==='^=') return actual.startsWith(value);
    if(operator==='$=') return actual.endsWith(value);
    return !operator||actual===value;
  });
  const elements=DomUtils.findAll(()=>true,root.children);
  const wrapped=new Map();
  const wrap=node=>wrapped.get(node);
  const document={
    querySelectorAll:selector=>elements.filter(node=>matches(node,selector)).map(wrap),
    getElementById:id=>wrap(elements.find(node=>node.attribs.id===id))
  };
  const events=[];
  for(const node of elements) {
    wrapped.set(node,{
      id:node.attribs.id,type:node.name==='input'?'text':undefined,dataset:{},value:node.attribs.value??'',
      tagName:node.name.toUpperCase(),get textContent(){return DomUtils.textContent(node);},
      get parentElement(){return wrap(node.parent);},
      matches:selector=>matches(node,selector),
      closest:selector=>matches(node,selector)?wrap(node):wrap(node.parent)?.closest(selector),
      contains:other=>other.parentElement===wrap(node)||Boolean(other.parentElement&&wrap(node).contains(other.parentElement)),
      querySelectorAll:selector=>DomUtils.findAll(child=>matches(child,selector),node.children).map(wrap),
      querySelector:selector=>wrap(node).querySelectorAll(selector)[0],
      getAttribute:name=>node.attribs[name]??null,getRootNode:()=>document,
      getClientRects:()=>Object.hasOwn(node.attribs,'hidden')?[]:[1],
      dispatchEvent(event) {
        events.push([node.attribs.id,event.type,event.bubbles]);
        if(event.type==='focusout'&&node.attribs.id==='email') setTimeout(()=>{
          node.attribs['aria-invalid']='true';
          delete elements.find(item=>item.attribs.id==='linked').attribs.hidden;
        },0);
        if(event.type==='blur'&&node.attribs.id==='location') {
          this.value='';
          delete node.next.attribs.hidden;
        }
      }
    });
  }
  wrap(elements[0]).checkValidity=()=>{
    events.push(['form','checkValidity']);
    Object.assign(document.getElementById('native'),{validity:{valid:false},validationMessage:'Please use the requested format.'});
    return false;
  };
  const rows=elements.filter(node=>node.name==='input').map(node=>({
    domId:node.attribs.id,type:'text',label:node.attribs.id,expected:node.attribs.id==='unplanned'?'':node.attribs.value??'Test'
  }));
  const values=rows.map(row=>document.getElementById(row.domId).value);
  const fields=reportFields(rows,values);
  const siteCheck=[0,1,2,3,4,5,8];
  const {formValidity,validation}=await runInNewContext('('+clientRead+')({rows,siteCheck})',{
    rows,siteCheck,document,location:{href:'https://example.test/apply'},getComputedStyle:()=>({visibility:'visible'}),setTimeout,
    FocusEvent:class {constructor(type,options){Object.assign(this,{type,...options});}}
  });
  assert.deepEqual([...formValidity],[false]);
  assert.deepEqual(events,[...siteCheck.flatMap(index=>[[rows[index].domId,'blur',false],[rows[index].domId,'focusout',true]]),
    ['form','checkValidity']]);
  fields.forEach((field,index)=>{field.siteValidation=reportSiteValidation(field,rows[index],validation[index]);});
  assert.equal(fields[0].siteValidation.valuePresent,true);
  assert.equal(fields[0].siteValidation.ariaInvalid,true);
  assert.equal(fields[7].siteValidation.requiredEmpty,false);
  assert.deepEqual(summarizeSiteValidation(fields),{accepted:1,planned:8,siteIssues:[
    'site rejected: email: Email is required Invalid email address.',
    'site rejected: location: Select a location','value lost: location',
    'site rejected: phone: Use a different phone number',
    'site rejected: other: Other is required',
    'site rejected: native: Please use the requested format.',
    'site rejected: missing: Required field is empty',
    'site rejected: aria: Invalid value'
  ]});
  assert.equal(reportSiteValidation(fields[4],rows[4],null).valueLost,true);
  assert.equal(reportSiteValidation(fields[4],rows[4],{value:'Different'}).accepted,false);
});

test('Lever location waits for keydown results and verifies the visible and hidden selection after blur',async()=>{
  const content=readFileSync(new URL('../src/content.js',import.meta.url),'utf8');
  const makeTarget=()=>({
    events:new Map(),value:'',
    addEventListener(type,listener) {this.events.set(type,listener);},
    dispatchEvent(event) {this.events.get(event.type)?.(event);}
  });
  const input=makeTarget(), selected={value:''}, dropdown={hidden:true};
  const results={options:[],replaceChildren(...options) {this.options=options;}};
  const nodes={'#location-input':input,'#selected-location':selected,'.dropdown-container':dropdown,'.dropdown-results':results};
  const doc=Object.assign(makeTarget(),{
    querySelector:selector=>nodes[selector],createElement:()=>({}),activeElement:null
  });
  const field={querySelector:selector=>selector==='.dropdown-container'?dropdown:selected};
  dropdown.querySelectorAll=()=>results.options;
  input.closest=()=>field;
  input.focus=()=>{doc.activeElement=input;};
  input.blur=()=>{doc.activeElement=null;input.dispatchEvent({type:'blur'});};
  let pending;
  installLeverLocation(doc,callback=>{pending=callback;});
  const fill=runInNewContext('('+content.slice(content.indexOf('async function fillLeverLocation('),content.indexOf('async function setField('))+')',{
    doc, pickLocationOption, trim:value=>String(value??'').trim(), liveControl:node=>node,
    KeyboardEvent:class {constructor(type,options){Object.assign(this,{type,...options});}},
    setNative(node,value,_property,complete) {
      assert.equal(complete,false);
      node.value=value;
      node.dispatchEvent({type:'input'});
    },
    async waitingFor(read) {
      if(pending) {
        assert.equal(read(),null,'wait until the site renders options');
        const respond=pending;
        pending=null;
        respond();
      }
      return read();
    },
    visible:()=>!dropdown.hidden,
    safeClick(option,pointer) {
      assert.equal(pointer,true);
      option.matches=selector=>selector==='.dropdown-location';
      doc.dispatchEvent({type:'mousedown',target:option});
      return true;
    }
  });
  const row={id:'location',type:'text',label:'Current location'};
  const [entry]=createFillPlan([row],{profile:fakeProfile});
  const verify=await fill(input,entry.value,entry.place,()=>true);
  assert.equal(input.value,'Chicago, IL, USA');
  assert.equal(JSON.parse(selected.value).id,'correct');
  assert.equal(verify(),true);
  selected.value='';
  assert.equal(verify(),false);
  await assert.rejects(fill(input,'Unknown City',entry.place,()=>true),/No matching location suggestion/);
  assert.equal(input.value,'');
  assert.equal(selected.value,'');
});

test('live autofill defaults to public forms and queues Workday separately when opted in',()=>{
  const known=Object.keys(fixtureUrls), live=['greenhouse','ashby','lever','workable'];
  assert.deepEqual(autofillQueues(undefined,{},known),{providers:live,fixtures:[],live,workday:[]});
  const opts='workday,smartrecruiters,icims,oracle,ashby';
  const fixtures=opts.split(',').slice(0,4);
  assert.deepEqual(autofillQueues(opts,{},known).fixtures,fixtures);
  assert.deepEqual(autofillQueues(opts,{liveWalls:true},known),{
    providers:opts.split(','),fixtures:[],live:['smartrecruiters','icims','oracle','ashby'],workday:['workday']
  });
  assert.deepEqual(autofillQueues(undefined,{fixturesOnly:true,liveWalls:true},known).fixtures,known);
});

test('the headless sampler keeps the posting active in its own background window for inspection',async()=>{
  const url=fixtureUrls.lever, view={fields:[{domId:'email',type:'email'}]};
  const frame={};
  const page={url:()=>url,mainFrame:()=>frame,waitForURL:async target=>assert.match(target,/^about:blank#meshjob-/)};
  let tab, notify;
  const browser={
    contexts:()=>[{waitForEvent:(_,options)=>new Promise(resolve=>{
      notify=async()=>{if(await options.predicate(page)) resolve(page);};
    })}],
    newBrowserCDPSession:async()=>({
      send:async (method,params)=>{
        assert.equal(method,'Target.createTarget');
        assert.equal(params.background,true);
        // A background tab in the dashboard's existing window would be inactive.
        tab??={id:1,url,active:!!params.newWindow};
        await notify();
      },
      detach:async()=>{}
    })
  };
  await backgroundPage(browser,{headless:true});
  await emulateActivePage({send:async()=>{}});
  await backgroundPage(browser,{headless:true});
  const dashboard={evaluate:(fn,arg)=>runInNewContext('('+fn+')(arg)',{
    arg,chrome:{tabs:{query:async()=>[tab]},runtime:{sendMessage:async ({tabId})=>{
      assert.equal(tabId,tab.id);
      return tab.active?{ok:true,value:view}:{ok:false,error:'Open the intended job tab and scan it again.'};
    }}}
  })};
  assert.deepEqual(await inspect(dashboard,page),{view,frame,tabId:1});
  tab.active=false;
  await assert.rejects(inspect(dashboard,page),/sampling tab is inactive/);
});

test('only same-origin JSON GraphQL requests with a single safe named query pass the POST barrier',()=>{
  const origin='https://jobs.example.com';
  const body={operationName:'JobDetails',query:'query JobDetails($id: ID!) { job(id: $id) { ...Details } } fragment Details on Job { title }',variables:{id:'1'}};
  const json=JSON.stringify(body);
  const check=({url=origin+'/api/non-user-graphql',method='POST',raw=json,contentType='application/json; charset=utf-8',
    resource='fetch',from=origin,headers={}}={})=>readOnlyGraphql({
    url:()=>url,method:()=>method,postData:()=>raw,resourceType:()=>resource,isNavigationRequest:()=>resource==='document',
    headers:()=>({'content-type':contentType,...headers})
  },origin,from);
  assert.deepEqual(check(),body);
  assert.deepEqual(check({url:origin+'/graphql'}),body);
  for(const params of [
    {url:'https://other.example.com/graphql'},{url:origin+'/graphql?query=anything'},{url:origin+'/uploads'},
    {method:'PUT'},{resource:'document'},{contentType:'multipart/form-data'},{raw:'{bad'},{from:'https://other.example.com'},
    {headers:{'x-http-method-override':'PATCH'}},{raw:JSON.stringify([body])},
    {raw:JSON.stringify({operationName:body.operationName,extensions:{persistedQuery:{sha256Hash:'abc'}}})},
    ...[
      'mutation JobDetails { job { title } }','subscription JobDetails { job { title } }','{ job { title } }',
      'query Other { job { title } }','query JobDetails { title } query Other { title }',
      'query JobDetails { title } mutation Other { write }','query JobDetails { job { title }',
      ...['submit','APPLY','create','upload','mutation','candidate','profile'].map(word=>'query JobDetails { '+word+' }')
    ].map(query=>({raw:JSON.stringify({...body,query})}))
  ]) assert.equal(check(params),null,JSON.stringify(params));
});

test('Ashby allows its public form schema reads and rejects writes or extra root fields',()=>{
  const origin='https://jobs.ashbyhq.com', endpoint=origin+'/api/non-user-graphql';
  const name='ApiJobPosting', query=`query ApiJobPosting($id: ID!) {
    jobPosting(id: $id) { applicationForm { ...ApplicationForm } }
  }
  fragment ApplicationForm on ApplicationFormDefinition { candidateFields { name } submitButtonText fileUploadLabel }`;
  const body={query,variables:{id:'synthetic-posting'}};
  const check=(url,payload)=>readOnlyGraphql({url:()=>url,method:()=> 'POST',postData:()=>JSON.stringify(payload),
    resourceType:()=> 'fetch',isNavigationRequest:()=>false,headers:()=>({'content-type':'application/json'})},origin,origin);
  assert.deepEqual(check(endpoint+'?op='+name,body),{operationName:name,...body});
  assert.deepEqual(check(endpoint,{operationName:name,...body}),{operationName:name,...body});
  const org='ApiOrganizationFromHostedJobsPageName';
  const branding={query:`query ${org} { organizationFromHostedJobsPageName { candidatePrivacyPolicyUrl } }`};
  assert.deepEqual(check(endpoint+'?op='+org,branding),{operationName:org,...branding});
  assert.equal(check(endpoint+'?op='+name,{...body,query:query.replace('jobPosting','posting: jobPosting')})?.operationName,name);
  for(const [url,payload] of [
    [endpoint+'?op='+name+'&extra=1',body],[endpoint+'?op='+name+'&op='+name,body],
    [endpoint+'?op='+name,{...body,operationName:'Other'}],[endpoint+'?op=Other',{query:'query Other { title }'}],
    [endpoint+'?op='+name,{...body,query:query.replace('query','mutation')}],
    [endpoint+'?op='+name,{...body,query:query+' mutation Submit { title }'}],
    [endpoint+'?op='+name,{...body,query:query.replace('jobPosting','submitJobApplication')}],
    [endpoint+'?op='+name,{...body,query:query.replace('jobPosting','jobPosting: submitJobApplication')}],
    [endpoint+'?op='+name,{...body,query:query.replace('applicationForm { ...ApplicationForm } }','applicationForm { ...ApplicationForm } } submitJobApplication { id }')}],
    [endpoint+'?op='+name,{operationName:name,extensions:{persistedQuery:{sha256Hash:'abc'}}}]
  ]) assert.equal(check(url,payload),null);
});

test('readback retains values captured in the inspected document before the SPA removes the form',()=>{
  const listeners=new Map();
  class Input {
    constructor(id) { this.id=id;this.type='text';this.value=''; }
    getAttribute() { return null; }
    getClientRects() { return [1]; }
    matches() { return true; }
  }
  const first=new Input('first'),email=new Input('email');
  let nodes=[first,email];
  const browser={
    document:{querySelectorAll:()=>nodes},location:{href:'https://example.com/apply'},
    addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:type=>listeners.delete(type),
    Element:Input,HTMLInputElement:Input,getComputedStyle:()=>({visibility:'visible'}),clearTimeout,
    MutationObserver:class {observe() {} disconnect() {}},
    rows:[{domId:'first',type:'text',key:'givenName'},{domId:'email',type:'text',key:'email'}]
  };
  const start=()=>runInNewContext('('+clientRead+')({rows,watch:true})',browser);
  start();
  first.value='Test';email.value='test.applicant@example.com';
  listeners.get('input')({type:'input',composedPath:()=>[email]});
  nodes=[];
  const snapshot=browser.meshJobAutofillReadback();
  assert.equal(snapshot.source,'before form loss');
  assert.deepEqual([...snapshot.values],['Test','test.applicant@example.com']);
  assert.equal(listeners.size,0);
  nodes=[first,email];
  start();
  nodes=[];
  assert.equal(browser.meshJobAutofillReadback().source,'unavailable');
});

test('coverage keeps lazy and shadow controls from frames outside the Side Panel scan',async()=>{
  const contact={id:'email',label:'Email',type:'email'};
  const question={name:'screening',label:'Screening question',type:'textarea',shadow:true,lazy:true};
  const frame=(url,controls)=>({url:()=>url,evaluate:async()=>({controls})});
  const top=frame('https://example.test/job?token=private',[contact]);
  const embedded=frame('https://form.example.test/apply',[question]);
  const coverage=await auditForm({mainFrame:()=>top,frames:()=>[top,embedded]},
    {scanned:{frame:top},rows:[{domId:'email'},{name:'screening'}]});
  assert.equal(coverage[0].frame,'https://example.test/job');
  assert.deepEqual(coverage[0].unscanned,[]);
  assert.equal(coverage[1].embedded,true);
  assert.deepEqual(coverage[1].unscanned,[question]);
});
