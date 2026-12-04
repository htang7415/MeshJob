import { detectSource } from './sources.js';
import { JOBRIGHT_LIST } from './jobright.js';
import { EARLY_CAREER_LISTS } from './list-lead.js';
export { hasListLead, isLeadList, unverifiedListJob } from './list-lead.js';

export const CATALOG_VERSION = '2026-12-01.2';
export const ADDITIONAL_COMPANY_BOARDS = [
  ['https://job-boards.greenhouse.io/coreweave','CoreWeave'],
  ['https://jobs.ashbyhq.com/anyscale','Anyscale'],
  ['https://jobs.ashbyhq.com/langchain','LangChain'],
  ['https://apply.workable.com/huggingface','Hugging Face'],
  ['https://job-boards.greenhouse.io/chime','Chime',['Software Engineer','Data Scientist']],
  ['https://job-boards.greenhouse.io/toast','Toast',['Software Engineer','Product Manager']]
].map(([url,name,titles])=>({...detectSource(url),name,titles,method:'Public company board',optional:true,catalog:CATALOG_VERSION}));
const publicBoards = [
  ['https://job-boards.greenhouse.io/','Greenhouse',[
    ['anthropic','Anthropic'],['brex','Brex'],['cloudflare','Cloudflare'],['coinbase','Coinbase'],['databricks','Databricks'],
    ['discord','Discord'],['figma','Figma'],['mongodb','MongoDB'],['reddit','Reddit'],['roblox','Roblox'],['scaleai','Scale AI'],['stripe','Stripe'],['waymo','Waymo']
  ]],
  ['https://jobs.ashbyhq.com/','Ashby',[
    ['clickhouse','ClickHouse'],['deel','Deel'],['elevenlabs','ElevenLabs'],['linear','Linear'],['mercury','Mercury'],
    ['notion','Notion'],['openai','OpenAI'],['perplexity','Perplexity'],['ramp','Ramp'],['supabase','Supabase'],['vanta','Vanta'],['vercel','Vercel']
  ]],
  ['https://jobs.lever.co/','Lever',[['hive','Hive'],['palantir','Palantir'],['shieldai','Shield AI'],['spotify','Spotify'],['zoox','Zoox']]]
];
export const CATALOG = [
  ...ADDITIONAL_COMPANY_BOARDS,
  ...publicBoards.flatMap(([prefix, method, teams]) => teams.map(([token,name]) => ({
    ...detectSource(prefix+token), name, method:'Public '+method+' posting API', catalog:CATALOG_VERSION, verifiedAt:'2026-11-25'
  }))),
  {...detectSource('https://news.ycombinator.com/whoishiring'),name:'Hacker News: Who is hiring (startups)',interval:60,method:'Public monthly hiring thread',catalog:CATALOG_VERSION},
  {...detectSource(JOBRIGHT_LIST),name:'Jobright SWE New Grad',interval:60,method:'Public GitHub job leads',catalog:CATALOG_VERSION,optional:true},
  // Early-career lists: added automatically when the preferred levels include theirs (spec 3.2).
  ...EARLY_CAREER_LISTS.map(([url,name,levels])=>({...detectSource(url),name,levels,interval:url.endsWith('.json')?30:10,method:url.endsWith('.json')?'Public aggregated JSON list':'Public Markdown list',catalog:CATALOG_VERSION,optional:true}))
];
