const liveDefaults=['greenhouse','ashby','lever','workable'];
const wallProviders=new Set(['workday','smartrecruiters','icims','oracle']);

export function autofillQueues(ats,{fixturesOnly,liveWalls},known) {
  const defaults=fixturesOnly?known:liveWalls?[...liveDefaults,...wallProviders]:liveDefaults;
  const providers=[...new Set(ats===undefined?defaults:ats.split(',').map(name=>name.trim().toLowerCase()))];
  if(providers.some(name=>!known.includes(name))) throw new Error('Supply valid ATS names.');
  const fixtures=providers.filter(name=>fixturesOnly||!liveWalls&&wallProviders.has(name));
  return {providers,fixtures,live:providers.filter(name=>!fixtures.includes(name)&&name!=='workday'),
    workday:providers.filter(name=>!fixtures.includes(name)&&name==='workday')};
}

export const isWorkdayHost=host=>/(^|\.)(?:myworkdayjobs|myworkdaysite)\.com$/i.test(host);
const writeWords=/submit|apply|create|upload|mutation|candidate|file/i;
const graphEndpoint=/(?:^|\/)(?:non-user-)?graphql\/?$/i;
const ashbyReads=new Map([
  ['ApiJobPosting','jobPosting'],
  ['ApiOrganizationFromHostedJobsPageName','organizationFromHostedJobsPageName'],
  ['ApiAutocompleteGeoLocation','autocompleteGeoLocation']
]);

function queryDocument(query,name,root) {
  // Ignore braces in strings and comments, then accept one named query with optional fragments.
  const tokens=query.match(/"""(?:\\"""|(?!""")[\s\S])*"""|"(?:\\[^\r\n]|[^"\\\r\n])*"|#[^\r\n]*|[_A-Za-z][_0-9A-Za-z]*|\.{3}|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|[^\s,]/g)
    ?.filter(token=>!token.startsWith('#'))??[];
  let i=0;
  const identifier=token=>/^[_A-Za-z][_0-9A-Za-z]*$/.test(token??'');
  const delimiters={'(':')','[':']','{':'}'};
  const group=opening=>{
    if(tokens[i++]!==opening) return false;
    const stack=[delimiters[opening]];
    while(i<tokens.length&&stack.length) {
      const token=tokens[i++];
      if(Object.hasOwn(delimiters,token)) stack.push(delimiters[token]);
      else if([')',']','}'].includes(token)) {
        if(token!==stack.pop()) return false;
      } else if(!identifier(token)&&!['...','$',':','!','=','@'].includes(token)&&
        !/^-?\d/.test(token)&&!(token.startsWith('"')&&token.length>1)) return false;
    }
    return !stack.length;
  };
  const directives=()=>{
    while(tokens[i]==='@') {
      i++;
      if(!identifier(tokens[i++])||tokens[i]==='('&&!group('(')) return false;
    }
    return true;
  };
  if(tokens[i++]!=='query'||tokens[i++]!==name) return false;
  if(tokens[i]==='('&&!group('(')||!directives()) return false;
  if(root) {
    // The known public resolver is the only root field. Nested schema fields can describe
    // candidate forms, uploads and Submit button copy without executing those actions.
    if(tokens[i++]!=='{') return false;
    if(identifier(tokens[i])&&tokens[i+1]===':') i+=2;
    if(tokens[i++]!==root||tokens[i]==='('&&!group('(')||
      !directives()||!group('{')||tokens[i++]!=='}') return false;
  } else if(!group('{')) return false;
  while(i<tokens.length) {
    if(tokens[i++]!=='fragment'||!identifier(tokens[i++])||tokens[i++]!=='on'||
      !identifier(tokens[i++])||!directives()||!group('{')) return false;
  }
  return true;
}

export function readOnlyGraphql(request,atsOrigin,documentOrigin) {
  const target=new URL(request.url());
  const ashby=target.origin==='https://jobs.ashbyhq.com'&&target.pathname==='/api/non-user-graphql';
  const op=ashby?target.searchParams.get('op'):null;
  if(request.method()!=='POST'||target.protocol!=='https:'||target.origin!==atsOrigin||target.origin!==documentOrigin||
    target.search&&(!ashbyReads.has(op)||[...target.searchParams].length!==1)||
    !graphEndpoint.test(target.pathname)||!['xhr','fetch'].includes(request.resourceType())||
    request.isNavigationRequest()) return null;
  const headers=request.headers(), raw=request.postData();
  if(!/^application\/json\s*(?:;|$)/i.test(headers['content-type']??'')||
    Object.keys(headers).some(key=>/method-override|override-method|^x-http-method$/i.test(key))||!raw||raw.length>100_000) return null;
  let body;
  try {body=JSON.parse(raw);} catch {return null;}
  if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).some(key=>!['operationName','query','variables'].includes(key))) return null;
  const {operationName=op,query,variables}=body;
  if(typeof operationName!=='string'||!/^[_A-Za-z][_0-9A-Za-z]*$/.test(operationName)||
    ashby&&!ashbyReads.has(operationName)||op!==null&&op!==operationName||
    typeof query!=='string'||writeWords.test(operationName)||!ashby&&writeWords.test(query)||
    variables!=null&&(typeof variables!=='object'||Array.isArray(variables))||
    !queryDocument(query,operationName,ashby?ashbyReads.get(operationName):null)) return null;
  return {operationName,query,...(Object.hasOwn(body,'variables')?{variables}:{})};
}

export function isWorkdayApplication(address,hasForm) {
  const url=URL.parse(address);
  return Boolean(hasForm&&url?.protocol==='https:'&&!url.port&&!url.username&&!url.password&&isWorkdayHost(url.hostname)&&
    (/\/apply\/[^/]+/i.test(url.pathname)||/\/job\/.+\/apply\/?$/i.test(url.pathname)));
}

const workdayWrite=/(?:^|[^a-z])(?:save|(?:re)?submit|commit|finali[sz]e)(?:[\s_-]*(?:and[\s_-]*continue|(?:job)?application|draft|candidate|step|page|form|changes?))?(?=$|[^a-z])|\b(?:complete|finish)[\s_-]*(?:job[\s_-]*)?application\b/i;
const decoded=value=>{
  try {return decodeURIComponent(value);} catch {return value;}
};
const writeAction=value=>workdayWrite.test(decoded(value).replace(/([a-z])([A-Z])/g,'$1 $2'));
export function blockWorkdayRequest({method,url,body,active,navigation,headers={}}) {
  const target=new URL(url);
  const operation=target.pathname.replace(/\/job\/.+?(?=\/apply(?:\/|$))/i,'');
  if(writeAction(operation+target.search)||
    Object.keys(headers).some(key=>/method-override|override-method|^x-http-method$/i.test(key))) return true;
  if(method==='GET') return active&&navigation;
  if(navigation||writeAction(body??'')) return true;
  if(['HEAD','OPTIONS'].includes(method)) return false;
  if(target.protocol!=='https:'||!isWorkdayHost(target.hostname)) return true;
  // The application resource itself can be written without an action in its URL.
  return /\/jobapplication\/[^/]+\/jobapplication(?:\/[^/]+)?\/?$|\/apply(?:\/[^/]+)?\/?$/i.test(decoded(target.pathname));
}

export function workdayBodyHint(body,contentType='') {
  if(!body) return '';
  // Record the payload shape and size without logging applicant details or session tokens.
  const known=/^(?:action|operation|operationName|intent|query|variables|source|sourceId|country|countryId|search|searchTerm|prompt|value|save|submit|finalize)$/i;
  let keys=[];
  if(/json/i.test(contentType)) {
    try {keys=Object.keys(JSON.parse(body)??{});} catch { /* Record size when the body cannot be parsed. */ }
  } else if(/urlencoded/i.test(contentType)) keys=[...new URLSearchParams(body).keys()];
  const hint=keys.filter(key=>known.test(key)).slice(0,6).join(', ');
  return Buffer.byteLength(body)+' bytes'+(hint?' ('+hint+')':'');
}

// Match visible labels and camelCase automation IDs. Calendar controls edit fields within the step.
export const workdayNavigation=/\b(?:save|submit|commit|finalize|next|continue|back|previous|finish|cancel|review|apply|send|confirm)\b/i;
export const finalApplicationAction=/\b(?:submit\w*|send|finish|confirm|commit|finali[sz]e)\b|^apply(?: now| for (?:this|the) (?:job|position))?$|\b(?:apply now|complete (?:job )?application)\b/i;
export const intermediateAction=/^(?:save (?:and|&) continue|next|continue)$/i;

export function guardWorkdayForm(options) {
  if(globalThis.meshJobRemoveWorkdayGuard) throw new Error('A Workday fill is already guarding this document.');
  const navigation=new RegExp(typeof options==='string'?options:options.navigation,'i');
  const final=new RegExp(options.final??'^$', 'i'), intermediate=new RegExp(options.intermediate??'^$', 'i');
  const words=value=>String(value??'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]/g,' ');
  const tidy=value=>String(value??'').trim().replace(/\s+/g,' ');
  const labelled=node=>tidy(node.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>node.getRootNode().getElementById(id)?.textContent).join(' '));
  const label=node=>tidy(node.innerText)||tidy(node.value)||tidy(node.getAttribute('aria-label'))||labelled(node);
  const actions=node=>[label(node),labelled(node),node.getAttribute('aria-label'),node.getAttribute('data-automation-id'),
    node.getAttribute('data-testid'),node.title,node.id].filter(Boolean).map(words);
  const isFinal=node=>actions(node).some(value=>final.test(value)||/^apply (?:button|application)$/i.test(value));
  let armed, consumed=false;
  const stop=event=>{event.preventDefault();event.stopImmediatePropagation();};
  const block=event=>{
    if(event.type.startsWith('key')&&!['Enter',' '].includes(event.key)) return;
    for(const node of event.composedPath()) {
      if(!(node instanceof Element)) continue;
      if(options.final&&node.matches('button,a,[role=button],[role=link],input[type=button],input[type=submit]')&&isFinal(node)) return stop(event);
      if(event.type==='click'&&node===armed&&!consumed&&intermediate.test(label(node))) {
        consumed=true;
        return;
      }
      if(node.matches('[type=submit],[formaction],[data-automation-id^="bottom-navigation"]')) return stop(event);
      if(node.matches('button,a,[role=button],[role=link],input[type=button]')) {
        if(node.closest('[data-automation-id="datePicker"],[data-automation-id="monthPicker"]')) continue;
        if(node.closest('[data-automation-id="activeListContainer"],[data-automation-id="promptOptions"]')&&
          node.matches('[data-automation-id="promptNextPage"],[data-automation-id="loadMore"],button[aria-label="Next page" i]')&&
          /^next page$/i.test((node.getAttribute('aria-label')||node.innerText||'').trim())) continue;
        if(actions(node).some(value=>navigation.test(value))) return stop(event);
      }
    }
  };
  const events=['click','pointerdown','pointerup','mousedown','mouseup','keydown','keyup'];
  for(const type of events) addEventListener(type,block,true);
  const submit=event=>{if(!armed||event.submitter!==armed||!consumed||!intermediate.test(label(armed))||isFinal(armed)) stop(event);};
  addEventListener('submit',submit,true);
  const errors=new Map();
  const invalid=event=>{
    const node=event.target;
    const title=node.getAttribute('aria-label')||[...node.labels??[]].map(label=>label.textContent.trim()).join(' ')||node.name||node.id;
    errors.set(node,title?title+': '+node.validationMessage:node.validationMessage);
  };
  const proto=HTMLFormElement.prototype;
  const methods=['submit','requestSubmit'].map(name=>[name,Object.getOwnPropertyDescriptor(proto,name)]);
  for(const [name,descriptor] of methods) Object.defineProperty(proto,name,{...descriptor,value:()=>{}});
  if(options.intermediate) globalThis.meshJobAdvance=button=>{
    if(armed||!button?.isConnected||button.matches(':disabled,[aria-disabled=true],[formaction],[aria-haspopup]')||
      button.closest('[inert],[aria-disabled=true]')||
      !intermediate.test(label(button))||isFinal(button)) return false;
    errors.clear();
    armed=button;
    consumed=false;
    try {button.click();return consumed;}
    finally {armed=undefined;}
  };
  if(options.intermediate) {
    addEventListener('invalid',invalid,true);
    globalThis.meshJobValidation=()=>[...errors].filter(([node])=>node.isConnected&&!node.validity.valid).map(([,message])=>message);
  }
  globalThis.meshJobRemoveWorkdayGuard=()=>{
    for(const type of events) removeEventListener(type,block,true);
    removeEventListener('submit',submit,true);
    if(options.intermediate) removeEventListener('invalid',invalid,true);
    for(const [name,descriptor] of methods) Object.defineProperty(proto,name,descriptor);
    delete globalThis.meshJobRemoveWorkdayGuard;
    delete globalThis.meshJobAdvance;
    delete globalThis.meshJobValidation;
  };
}
