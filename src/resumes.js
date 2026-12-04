import { normalized } from './domain.js';

export const MIN_RESUME_TEXT=200;
const ROLE_STOP=new Set(['and','of','the','for','with','to','in','at']);
const ROLE_ALIASES = [
  ['fde',/\b(?:fde|forward[ -]deployed(?: (?:software )?engineer)?)\b/g],
  ['mle',/\b(?:mle|(?:machine learning|ml) engineer)\b/g],
  ['ml',/\b(?:machine learning|ml)\b/g],['ai',/\b(?:artificial intelligence|ai)\b/g],
  ['sre',/\b(?:sre|site reliability)\b/g],['tpm',/\b(?:tpm|technical program manager)\b/g],
  ['pm',/\b(?:pm|product manager|product management)\b/g],
  ['ds',/\b(?:ds|data scien(?:tist|ce))\b/g],['de',/\b(?:de|data engineer(?:ing)?)\b/g],
  ['solutions',/\b(?:se|solutions? engineer(?:ing)?)\b/g],
  ['qa',/\b(?:qa|sdet|quality assurance|software development engineer in test)\b/g],
  ['frontend',/\bfront[ -]?end\b/g],['backend',/\bback[ -]?end\b/g],['fullstack',/\bfull[ -]?stack\b/g],
  ['devops',/\bdev[ -]?ops\b/g],['security',/\b(?:cyber[ -]?)?security\b/g],
  ['swe',/\b(?:swe|software (?:development )?(?:engineer|developer))\b/g]
];
function roleTerms(text) {
  let title=normalized(text).replace(/\b(?:senior|staff|lead|principal|sr|jr|junior|intern|entry|mid|i|ii|iii|iv|v)\b/g,' ').replace(/\s+/g,' ');
  for (const [role,pattern] of ROLE_ALIASES) title=title.replace(pattern,role);
  const terms=new Set(title.split(' ').filter(word=>word.length>1&&!ROLE_STOP.has(word)&&
    !/^(?:engineer(?:ing)?|developer|software|role|position|team|resume|remote|hybrid|onsite|level|\d+)$/.test(word)));
  if (terms.has('mle')) terms.add('ml');
  if (terms.has('backend')||terms.has('frontend')||terms.has('fullstack')) terms.delete('swe');
  return terms;
}
const roleFit=(title,terms)=>[...title].reduce((sum,term)=>sum+(terms.has(term)?term==='swe'?.25:1:0),0)/Math.max(1,title.size);
const EXPERIENCE_HEADING=/^(?:(?:professional|relevant|work|employment|technical) )?(?:experience|employment|work history|career history)$/i;
const OTHER_HEADING=/^(?:(?:technical |core )?skills|education|certifications|projects|publications|awards|summary)$/i;
function experienceFit(title,text) {
  const lines=text.split(/\r?\n/);
  const start=lines.findIndex(line=>EXPERIENCE_HEADING.test(normalized(line)));
  const experience=start<0?lines:lines.slice(start+1);
  const end=experience.findIndex(line=>OTHER_HEADING.test(normalized(line)));
  const fitting=(start<0||end<0?experience:experience.slice(0,end)).map(line=>{
    const size=normalized(line).split(' ').length;
    return size<=16?roleFit(title,roleTerms(line))*(size<=9?1:.65):0;
  });
  return Math.max(0,...fitting);
}
const SKILLS=/\b(?:python|java|javascript|typescript|go|golang|rust|kotlin|swift|ruby|scala|bash|sql|cplusplus|csharp|dotnet|react|angular|vue|nodejs|django|flask|fastapi|spring|rails|graphql|rest|grpc|aws|azure|gcp|terraform|ansible|docker|kubernetes|linux|postgres(?:ql)?|mysql|redis|mongodb|dynamodb|elasticsearch|kafka|spark|flink|airflow|dbt|snowflake|databricks|bigquery|pytorch|tensorflow|keras|scikit learn|numpy|pandas|hugging face|langchain|llms?|rag|mlops|etl|ci cd|microservices|distributed systems|model training|model serving|customer facing|customer|deploy|integrat(?:e|ion)|solutions?|stakeholders?|onboarding|implementations?)\b/g;
const skillTerms=text=>new Set(normalized(String(text??'').toLowerCase().replace(/\bc\+\+/g,'cplusplus').replace(/\bc#/g,'csharp')
  .replace(/\.net\b/g,'dotnet').replace(/\bnode[. ]js\b/g,'nodejs')).replace(/\b(?:amazon web services|google cloud platform|google cloud|k8s|golang|postgresql|deployment[s]?|deployed|deploying|customers|integrations|integrating|integrated|integrate|solutions|llms)\b/g,
    term=>({'amazon web services':'aws','google cloud platform':'gcp','google cloud':'gcp',k8s:'kubernetes',golang:'go',postgresql:'postgres',customers:'customer',
      solutions:'solution',llms:'llm'})[term]??(term.startsWith('deploy')?'deploy':'integration')).match(SKILLS)??[]);
// Common skills add no evidence. A label can break a close match, while text decides stronger matches.
export const RESUME_WEIGHTS=Object.freeze({skills:.5,experience:.3,label:.2});
export function pickResume(job,rows,defaultId) {
  const title=roleTerms(job?.title), jd=skillTerms(String(job?.title??'')+' '+String(job?.jd??'').slice(0,8000));
  const resumes=rows.filter(row=>row.type==='resume'&&!row.archived);
  const readable=resumes.filter(row=>normalized(row.text).length>=MIN_RESUME_TEXT);
  const ranked=(readable.length?readable:resumes).map(row=>{
    const text=String(row.text??'').slice(0,20000);
    return {row,skills:skillTerms(text),experience:experienceFit(title,text),
      label:Math.max(...[row.label,...(row.tags??[])].map(value=>roleFit(title,roleTerms(value))))};
  });
  const weights=new Map([...jd].map(term=>[term,Math.log(ranked.length/Math.max(1,ranked.filter(entry=>entry.skills.has(term)).length))]));
  const distinct=[...weights.values()].reduce((sum,weight)=>sum+weight,0);
  // Each part is 0–1: skills 50%, experience titles 30%, labels and tags 20%.
  const skills=entry=>distinct?[...jd].reduce((sum,term)=>sum+(entry.skills.has(term)?weights.get(term):0),0)/distinct:0;
  const score=entry=>RESUME_WEIGHTS.skills*skills(entry)+RESUME_WEIGHTS.experience*entry.experience+RESUME_WEIGHTS.label*entry.label;
  for (const entry of ranked) entry.score=score(entry);
  ranked.sort((a,b)=>b.score-a.score||(b.row.id===defaultId)-(a.row.id===defaultId)||(a.row.id<b.row.id?-1:1));
  return ranked[0]?.row??null;
}
