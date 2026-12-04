import { detectSource } from './sources.js';
import { CAREER_INDEXES, careerIndex } from './career-indexes.js';
import { DISCOVERY_EMPLOYERS } from './default-job-boards.js';
import { officialEmployerMatches } from './official-postings.js';

export const PRIORITY_EMPLOYERS = [
  'Google','Microsoft','Amazon','Meta','Apple','NVIDIA','IBM','Oracle','Salesforce','Uber','LinkedIn','Stripe',
  'AMD','Red Hat','Cloudflare','Bloomberg','Snowflake','Databricks','Palantir','CoreWeave','Anthropic','OpenAI','xAI',
  'Together AI','Baseten','Fireworks AI','Parallel','LiteLLM','Novita AI','Anyscale','Hugging Face','Cerebras','Lambda',
  'Modal','Nebius','Crusoe','LangChain','Perplexity','Scale AI','Sierra','Glean','Harvey','Decagon','Cursor','Replit'
];

export const TARGET_EMPLOYERS = [
  ...PRIORITY_EMPLOYERS,
  'Qualcomm','Broadcom','Intel','Arm','Marvell','Micron','Synopsys','Cadence','Cisco','Hewlett Packard Enterprise','Dell',
  'Arista Networks','NetApp','Pure Storage','MongoDB','Elastic','Redis','Cockroach Labs','ClickHouse','Datadog',
  'Grafana Labs','DigitalOcean','Render','Vercel','Supabase','ServiceNow','Workday','Adobe','Intuit','Visa',
  'Mastercard','PayPal','Block','Coinbase','Robinhood','DoorDash','Airbnb','Pinterest','Reddit','Roblox','Snap',
  'ByteDance','Spotify','Waymo','Tesla','Cohere','Mistral AI','SambaNova Systems','Deepgram','Cognition','Writer','Cresta',
  'Applied Intuition','Zoox','RunPod'
];

// A day's rounds split all target employers between them, so each is searched at least once a day. Each round lists
// its share of employers without a full-board reader first, then its share of covered employers.
export function rotateTargetEmployers(covered,turn,rounds=3,companies=[]) {
  const count=Math.max(1,rounds), round=((turn%count)+count)%count;
  const gaps=TARGET_EMPLOYERS.filter(name=>!covered.has(name));
  const boards=TARGET_EMPLOYERS.filter(name=>covered.has(name));
  const share=(pool,index)=>{
    const size=Math.ceil(pool.length/count);
    return pool.slice(index*size,(index+1)*size);
  };
  const defaults=index=>[...share(gaps,index),...share(boards,index)];
  const builtIn=defaults(round);
  if(!companies.length) return builtIn;

  const preferred=[...new Map(companies.map(name=>[key(name),name])).values()];
  const slots=builtIn.length;
  const offset=Array.from({length:round},(_,index)=>defaults(index).length).reduce((sum,size)=>sum+size,0)%preferred.length;
  const targets=preferred.length<=slots?preferred:[...preferred.slice(offset),...preferred.slice(0,offset)].slice(0,slots);
  const preferredKeys=new Set(preferred.map(key));
  const fallback=[...builtIn,...gaps,...boards].filter(name=>!preferredKeys.has(key(name)));
  return [...targets,...new Set(fallback)].slice(0,slots);
}

const greenhouse = 'https://job-boards.greenhouse.io/';
const ashby = 'https://jobs.ashbyhq.com/';
export const PRIORITY_BOARDS = [
  ['Red Hat','https://redhat.wd5.myworkdayjobs.com/jobs'],['CoreWeave',greenhouse+'coreweave'],['Databricks',greenhouse+'databricks'],
  ['Snowflake',ashby+'snowflake'],['Together AI',greenhouse+'togetherai'],['Baseten',ashby+'baseten'],
  ['Fireworks AI',ashby+'fireworks'],['Parallel',ashby+'parallel'],['LiteLLM',ashby+'litellm'],
  ['Novita AI',ashby+'novita-ai'],['Anyscale',ashby+'anyscale'],['Hugging Face','https://apply.workable.com/huggingface'],
  ['Cerebras',ashby+'cerebras'],['Lambda',ashby+'Lambda'],['Modal',ashby+'modal'],['Nebius',greenhouse+'nebius'],
  ['Crusoe',ashby+'Crusoe'],['Anthropic',greenhouse+'anthropic'],['OpenAI',ashby+'openai'],
  ['xAI','https://www.spacex.com/careers/jobs?programs=SpaceXSI'],['LangChain',ashby+'langchain'],
  ['Perplexity',ashby+'perplexity'],['Palantir','https://jobs.lever.co/palantir'],['Cloudflare',greenhouse+'cloudflare'],
  ['Salesforce','https://salesforce.wd12.myworkdayjobs.com/External_Career_Site'],
  ['Stripe',greenhouse+'stripe'],['LinkedIn','https://jobs.smartrecruiters.com/LinkedIn3'],
  ['Scale AI',greenhouse+'scaleai'],['Sierra',ashby+'Sierra'],['Glean',greenhouse+'gleanwork'],
  ['Harvey',ashby+'harvey'],['Decagon',ashby+'decagon'],['Replit',ashby+'replit']
].map(([name,url])=>({...detectSource(url),name})).concat(
  [...CAREER_INDEXES,...DISCOVERY_EMPLOYERS].filter(source=>PRIORITY_EMPLOYERS.includes(source.name)));

const boardEmployers=new Set(PRIORITY_BOARDS.filter(board=>!careerIndex(board)).map(board=>board.name));
export function priorityCoverage(groups,currentSources) {
  let healthy=0, boards=0, monitoring=0, viaLists=0;
  for(const name of PRIORITY_EMPLOYERS) {
    const hasBoard=boardEmployers.has(name)||groups.get(name)?.some(source=>source.enabled&&!source.dormant&&!careerIndex(source));
    if(hasBoard) boards++;
    const current=currentSources.get(name);
    if(current&&careerIndex(current)) monitoring++;
    else if(current) healthy++;
    else if(!hasBoard) viaLists++;
  }
  return {healthy,boards,monitoring,viaLists};
}

// Official navigation for employers whose replacement source needs separate validation.
export const PRIORITY_CAREERS = {
  NVIDIA:'https://jobs.nvidia.com/careers',
  Google:'https://www.google.com/about/careers/applications/jobs/results/',
  IBM:'https://www.ibm.com/careers',
  Microsoft:'https://careers.microsoft.com/',
  Amazon:'https://www.amazon.jobs/',
  Meta:'https://www.metacareers.com/',
  AMD:'https://www.amd.com/en/corporate/careers.html',
  Oracle:'https://www.oracle.com/careers/',
  Uber:'https://www.uber.com/us/en/careers/',
  Apple:'https://jobs.apple.com/en-us/search',
  Bloomberg:'https://www.bloomberg.com/careers/',
  Cursor:'https://cursor.com/careers'
};

const key=value=>(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const names=new Map(PRIORITY_EMPLOYERS.map(name=>[key(name),name]));
names.set('parallelwebsystems','Parallel');
names.set('advancedmicrodevices','AMD');
names.set('perplexityai','Perplexity');
names.set('anysphere','Cursor');
names.set('spacexsuperintelligence','xAI');
const boards=new Map(PRIORITY_BOARDS.map(board=>[board.id,board.name]));
const providers=new Set(['greenhouse','ashby','lever','workday','smartrecruiters','workable','careers']);
export const priorityEmployer=source=>boards.get(source.id)??(providers.has(source.provider)?names.get(key(source.name)):undefined);
export const matchesTargetEmployer=(source,name)=>priorityEmployer(source)===name||key(source.name)===key(name)||
  officialEmployerMatches({company:name},source.name);
export const LEGACY_XAI_BOARD = detectSource(greenhouse+'xai').id;

export const BUNDLED_LEAD_ORIGINS=['https://joinbytedance.com/*'];
export { SUPPLEMENTAL_EMPLOYERS, supplementalEmployer } from './list-lead.js';
export const LEAD_HEALTH_PREFIX='health:priority-leads:';
export const PRIORITY_LEAD_SCAN='priority-lead-scan';
export const leadHealthId=company=>LEAD_HEALTH_PREFIX+company.toLowerCase();
// Offer only specific recruiting host grants. The Google index keeps its existing explicit consent flow.
export const LEAD_PERMISSION_ORIGINS={
  IBM:'https://careers.ibm.com',Microsoft:'https://apply.careers.microsoft.com',
  Oracle:'https://eeho.fa.us2.oraclecloud.com',Uber:'https://jobs.uber.com',Apple:'https://jobs.apple.com',
  Google:'https://www.google.com','Goldman Sachs':'https://higher.gs.com'
};
