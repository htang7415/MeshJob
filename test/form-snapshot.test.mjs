import test from 'node:test';
import assert from 'node:assert/strict';
import { DomUtils,parseDocument } from 'htmlparser2';
import { serializeFormSnapshot } from '../scripts/form-snapshot.mjs';

const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');

function element(localName,attrs={},children=[]) {
  const attributes=new Map(Object.entries(attrs));
  return {
    localName,nodeType:1,namespaceURI:'http://www.w3.org/1999/xhtml',childNodes:children,
    get attributes() {return [...attributes].map(([name,value])=>({name,value}));},
    get content() {return this;},
    get id() {return attributes.get('id');},
    set content(value) {attributes.set('content',value);},
    set name(value) {attributes.set('name',value);},
    getAttribute:name=>attributes.get(name),
    hasAttribute:name=>attributes.has(name),
    setAttribute:(name,value)=>attributes.set(name,value),
    removeAttribute:name=>attributes.delete(name),
    toggleAttribute:(name,set)=>set?attributes.set(name,''):attributes.delete(name),
    style:{setProperty:(name,value)=>attributes.set('style',name+':'+value)},
    append:child=>children.push(child),
    prepend:child=>children.unshift(child),
    get outerHTML() {
      const body=this.textContent!=null?escape(this.textContent):children.map(child=>child.outerHTML).join('');
      const attrs=[...attributes].map(([name,value])=>' '+name+'="'+escape(value)+'"').join('');
      return '<'+localName+attrs+'>'+body+'</'+localName+'>';
    }
  };
}
function document(...children) {
  const doc={
    URL:'https://example.com/job/apply',
    documentElement:element('html',{},[element('head'),element('body',{},children)]),
    get head() {return this.documentElement.childNodes[0];},
    implementation:{createHTMLDocument:()=>document()},
    defaultView:{getComputedStyle:node=>({display:node.display??'block',visibility:'visible'})},
    createElement:element,
    importNode:node=>element(node.localName,Object.fromEntries(node.attributes.map(({name,value})=>[name,value]))),
    replaceChild(node) {this.documentElement=node;}
  };
  return doc;
}
const withState=(node,state)=>Object.assign(node,state);
const find=(doc,id)=>DomUtils.findOne(node=>node.attribs.id===id,doc.children);

test('snapshot preserves live native state, open shadow DOM and inline frames while removing site handlers',()=>{
  const text=withState(element('input',{id:'name',value:'initial',onchange:'send()'}),{type:'text',value:'Updated'});
  const check=withState(element('input',{id:'check',type:'checkbox',checked:''}),{type:'checkbox',value:'on',checked:false});
  const area=withState(element('textarea',{id:'notes'}),{value:'current & <text>'});
  const select=element('select',{},[
    withState(element('option',{id:'previous',selected:''}),{selected:false}),
    withState(element('option',{id:'current'}),{selected:true})
  ]);
  const box=element('div',{id:'suggestions',role:'listbox'},[element('div',{id:'option',role:'option'})]);
  const host=withState(element('x-widget'),{shadowRoot:{childNodes:[text,box],delegatesFocus:true}});
  const iframe=withState(element('iframe',{id:'frame',src:'/frame'}),{contentDocument:document(area)});
  const foreign=element('iframe',{id:'foreign',src:'https://external.example/frame'});
  const original=document(host,check,select,iframe,foreign,element('script',{id:'script',src:'/app.js'}));
  const html=serializeFormSnapshot({ats:'workday',owned:[{domId:'name'}],formUrl:original.URL},original);
  const parsed=parseDocument(html);
  assert.match(html,/<!doctype html>/i);
  assert.match(html,/<template shadowrootmode="open" shadowrootdelegatesfocus="">/);
  assert.equal(find(parsed,'name').attribs.value,'Updated');
  assert.equal(find(parsed,'name').attribs['data-meshjob-snapshot-owned'],'');
  assert.equal(find(parsed,'name').attribs.onchange,undefined);
  assert.equal(find(parsed,'option').attribs.role,'option');
  assert.equal(find(parsed,'check').attribs.checked,undefined);
  assert.equal(find(parsed,'previous').attribs.selected,undefined);
  assert.equal(find(parsed,'current').attribs.selected,'');
  assert.equal(find(parsed,'frame').attribs.src,undefined);
  assert.match(find(parsed,'frame').attribs.srcdoc,/<textarea id="notes">current &amp; &lt;text><\/textarea>/);
  assert.equal(find(parsed,'foreign').attribs.src,undefined);
  assert.equal(find(parsed,'foreign').attribs.srcdoc,undefined);
  assert.equal(find(parsed,'script'),null);
  assert.equal(text.getAttribute('value'),'initial');
});

test('Workday snapshots preserve prompt branches, duplicate choices and query-specific skill results',async()=>{
  const {appendSnapshotChoices,readSnapshotChoices,snapshotChoices}=await import('../scripts/workday-snapshot.mjs');
  const choices=snapshotChoices([
    {domId:'source--source',type:'prompt',promptTrace:[
      {event:'options',path:[],options:[{label:'Social Media',kind:'category'}]},
      {event:'category',path:['Social Media'],options:[{label:'Linked In',kind:'leaf'}]}
    ]},
    {domId:'skills--skills',type:'skill-picker',promptTrace:[
      {event:'search results',query:'Python',options:[{label:'Python Programming'},{label:'Python Programming'}]},
      {event:'search results',query:'SQL',options:[{label:'Structured Query Language'}]}
    ]}
  ]);
  const html=serializeFormSnapshot({ats:'workday'},document());
  assert.deepEqual(readSnapshotChoices(html),[]);
  const saved=readSnapshotChoices(appendSnapshotChoices(html,choices));
  assert.deepEqual(saved.map(({id,menus})=>[id,menus.map(menu=>[menu.path,menu.query,menu.options.map(option=>option.label)])]),[
    ['source--source',[[[],undefined,['Social Media']],[['Social Media'],undefined,['Linked In']]]],
    ['skills--skills',[[[],'Python',['Python Programming','Python Programming']],[[],'SQL',['Structured Query Language']]]]
  ]);
});

test('offline replay reports missing Workday data independently of failures against captured choices',async()=>{
  const {classifySnapshotFields}=await import('../scripts/workday-snapshot.mjs');
  const field=(type,reason,extra={})=>({state:'missed',type,options:[],meshJob:{state:'failed',reason},...extra});
  const fields=[
    field('combobox','No accessible options are tied to this control.',{name:'countryRegion'}),
    field('prompt','No option matches “LinkedIn”. Choose it on the page.'),
    field('skill-picker','Selected 0 of 2 skills. No confirmed match: Python, SQL.'),
    field('text','Select the date from the Workday calendar.',{name:'dateSectionYear-input'}),
    field('combobox','No exact accessible option.',{promptTrace:[{options:[{label:'Other'}]}]}),
    field('text','Workday did not accept the complete date.',{name:'dateSectionYear-input'}),
    field('file','Workday did not list the uploaded file.',{state:'filled',filled:true}),
    field('text','MeshJob fill diagnostics were unavailable.',{meshJob:{state:'no result'}})
  ];
  classifySnapshotFields(fields,fields.map(({type})=>({type,workday:true})),
    {ats:'workday',feedback:'locator.waitFor: Timeout 90000ms exceeded.'});
  assert.deepEqual(fields.map(({state})=>state),[
    'needs live data','needs live data','needs live data','needs live data','missed','missed','needs live data','unmeasured'
  ]);
  assert.equal(fields[6].filled,false);
});
