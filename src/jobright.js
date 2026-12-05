import { httpUrl, normalized, trim } from './domain.js';
import { listLeadEmployer } from './official-postings.js';

export const JOBRIGHT_REPOSITORY = 'jobright-ai/2026-Software-Engineer-New-Grad';
export const JOBRIGHT_LIST = 'https://github.com/'+JOBRIGHT_REPOSITORY+'/blob/master/README.md';
export const isJobrightList = source => source?.provider==='github' &&
  source.tenant?.toLowerCase()===JOBRIGHT_REPOSITORY.toLowerCase() && /^(?:HEAD|master)\/README\.md$/.test(source.site);

// Identify a lead without making its aggregator URL eligible for fetching or application links.
export function jobrightPosting(value) {
  const url=httpUrl(value);
  return url?.origin==='https://jobright.ai'
    ? /^\/jobs\/info\/([a-f0-9]{24})\/?$/i.exec(url.pathname)?.[1]?.toLowerCase()
    : undefined;
}

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function listedDate(label, now) {
  const match=/^([A-Za-z]{3})\s+(\d{1,2})$/.exec(label);
  if(!match) return null;
  const month=MONTHS.indexOf(match[1].toLowerCase()), day=Number(match[2]);
  if(month<0||day<1||day>31) return null;
  const year=now.getUTCFullYear();
  let date=new Date(Date.UTC(year,month,day));
  if(date>now) date=new Date(Date.UTC(year-1,month,day));
  return date.getUTCMonth()===month ? date.toISOString() : null;
}

export function jobrightRows(data, now = new Date()) {
  const rows=[];
  let table=false, company='';
  for(const line of data.split('\n')) {
    if(!line.trimStart().startsWith('|')) continue;
    const columns=line.trim().split(/(?<!\\)\|/).slice(1,-1).map(value=>trim(value));
    if(columns.join('|')==='Company|Job Title|Location|Work Model|Date Posted') { table=true; company=''; continue; }
    if(!table||columns.length!==5) continue;
    const [employer,job,location,model,date]=columns;
    const label=value=>trim(value.replace(/^\*\*|\*\*$/g,'').replace(/\\\|/g,'|'));
    const role=/^\*{0,2}\[(.+)\]\((https:\/\/[^\s)]+)\)\*{0,2}$/.exec(job);
    const first=label(employer).replace(/^\[([^\]]+)\]\([^)]+\)$/,'$1');
    const id=jobrightPosting(role?.[2]);
    if(!id) continue;
    if(first&&!/^[↳↪⤷\-–—]+$/u.test(first)) company=first;
    const title=label(role[1]),listedAt=listedDate(date,now);
    if(!company||!title||!listedAt) continue;
    const workMode=({'Remote':'Remote','Hybrid':'Hybrid','On Site':'On-site'})[model];
    rows.push({externalId:id,url:'https://jobright.ai/jobs/info/'+id,title,company,location,workMode,
      listedAt,ageFloor:listedAt,seniority:'Entry',attribution:'Jobright',official:false});
  }
  return rows;
}

// Lists and employer pages name one employer differently ("Wayfair" and "Wayfair LLC"): compare by the employer.
const employerKey=name=>{
  const label=normalized(name);
  return label==='anysphere'?'cursor':normalized(listLeadEmployer(label)??label);
};
export function jobrightMatchKey(job) {
  const company=employerKey(job.company);
  const title=normalized(job.title);
  const location=normalized(job.location).replace(/ (?:united states|usa)$/,'');
  return company&&title&&location ? [company,title,location].join('|') : '';
}
// A key stored by an earlier version may name the employer another way.
export const sameJobrightJob=(stored,key)=>{
  const [company,...rest]=String(stored).split('|');
  return [employerKey(company),...rest].join('|')===key;
};

