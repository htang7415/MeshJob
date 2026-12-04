import { DomUtils, parseDocument } from 'htmlparser2';
import { PUBLIC_CAREER_INDEXES } from './default-job-boards.js';
import { publicUrl, usPlace } from './domain.js';
import { officialPosting } from './official-postings.js';
import { detectSource, limited, respectCareerRobots, SourceError } from './sources.js';

const indexes = [
  ['Google','https://www.google.com/about/careers/applications/jobs/results?location=United+States&sort_by=date'],
  ['Amazon','https://www.amazon.jobs/en/search?country=USA&result_limit=40&sort=recent']
];
export const CAREER_INDEXES = indexes.map(([name,url])=>({...detectSource(url),name,interval:30})).concat(PUBLIC_CAREER_INDEXES);
export const careerIndex = source=>CAREER_INDEXES.find(index=>index.id===source.id &&
  (index.endpoint===source.endpoint || index.legacySitemapPath && index.origin+index.legacySitemapPath===source.endpoint));

// One robots response per origin and scan. Check each distinct path against that response.
export function careerIndexFetch(source,fetcher) {
  const robotsUrl=source.origin+'/robots.txt';
  let robots;
  return async (url,options)=>url===robotsUrl ? (await (robots??=fetcher(url,options))).clone() : fetcher(url,options);
}

const sitemapField=(entry,name)=>DomUtils.textContent(entry.children.find(node=>node.name===name)??[]).trim();
const jobSitemap=/(?:^|[/_.-])jobs?(?:[-_]?(?:postings?|sitemaps?))?\d*(?=[/_.-]|$)/i;

async function readSitemap(url,robots,fetcher,signal,maxBytes) {
  const response=await fetcher(url,{signal,redirect:'follow'});
  const target=publicUrl(response.url||url);
  if(target?.origin!==new URL(url).origin) throw new SourceError('The sitemap redirected outside the career site.');
  robots?.check(target.pathname+target.search);
  return {data:await limited(response,maxBytes),url:target.href};
}

async function sitemapRows(data,source,indexUrl,robots,fetcher,signal,maxBytes) {
  const root=parseDocument(data,{xmlMode:true}).children.find(node=>node.name==='urlset'||node.name==='sitemapindex');
  const urlsets=[];
  if(root?.name==='urlset') urlsets.push(root);
  if(root?.name==='sitemapindex') {
    const seen=new Set([indexUrl]);
    let fetched=0;
    for(const entry of root.children.filter(node=>node.name==='sitemap')) {
      const child=publicUrl(sitemapField(entry,'loc'));
      if(child?.origin!==source.origin || !(source.sitemapChild?.test(child.pathname) || jobSitemap.test(child.pathname)) ||
        !/(?:sitemap|\.xml(?:\.gz)?$)/i.test(child.pathname)) continue;
      child.hash='';
      if(seen.has(child.href)) continue;
      seen.add(child.href);
      try {robots?.check(child.pathname+child.search);} catch(error) {
        if(error.robots) continue;
        throw error;
      }
      const sitemap=await readSitemap(child.href,robots,fetcher,signal,maxBytes);
      seen.add(sitemap.url);
      const urlset=parseDocument(sitemap.data,{xmlMode:true}).children.find(node=>node.name==='urlset');
      if(urlset) urlsets.push(urlset);
      if(++fetched===3) break;
    }
  }
  return urlsets.flatMap(urlset=>urlset.children.filter(node=>node.name==='url').map(entry=>{
    const url=sitemapField(entry,'loc');
    const region=source.usHint?.test(url)?1:source.nonUsHint?.test(url)?-1:0;
    return {url,region,modified:Date.parse(sitemapField(entry,'lastmod'))||0};
  })).sort((a,b)=>b.region-a.region||b.modified-a.modified);
}

export async function readCareerIndex(source,fetcher,signal) {
  const indexUrl=source.sitemapPath?source.origin+source.sitemapPath:source.endpoint;
  const robots=await respectCareerRobots({...source,endpoint:indexUrl},fetcher,signal);
  const maxBytes=source.maxBytes??2_500_000;
  const {data,url}=source.sitemapPath?await readSitemap(indexUrl,robots,fetcher,signal,maxBytes):
    {data:await limited(await fetcher(indexUrl,{signal}),maxBytes)};
  let rows;
  if(source.sitemapPath) {
    rows=await sitemapRows(data,source,url,robots,fetcher,signal,maxBytes);
  } else if(source.name==='Google') {
    const doc=parseDocument(data);
    const base='https://www.google.com/about/careers/applications/';
    rows=DomUtils.findAll(node=>node.name==='a',doc.children).flatMap(node=>{
      const href=node.attribs.href;
      if(!/^(?:jobs\/results\/\d|\/about\/careers\/applications\/jobs\/results\/\d|https:\/\/www\.google\.com\/about\/careers\/applications\/jobs\/results\/\d)/i.test(href??'')) return [];
      try {return [{url:new URL(href,base).href}];} catch {return [];}
    });
  } else if(source.name==='Amazon') {
    let result;
    try {result=JSON.parse(data);} catch {throw new SourceError('Amazon Careers returned an unreadable search result.');}
    if(!Array.isArray(result?.jobs)||result.jobs.length>40) throw new SourceError('Amazon Careers returned an invalid search result.');
    rows=result.jobs.filter(job=>job?.country_code==='USA' && /^\/en\/jobs\/\d+\//.test(job.job_path??''))
      .map(job=>({url:source.origin+job.job_path,publishedDay:job.posted_date}));
  } else {
    rows=DomUtils.findAll(node=>node.name==='a'&&/^\/(?:en\/)?job\//.test(node.attribs.href??''),parseDocument(data).children)
      .map(node=>{
        const location=DomUtils.findOne(child=>child.attribs?.class?.split(/\s+/).includes('location'),node.parent.children);
        return {url:source.origin+node.attribs.href,us:usPlace(location?DomUtils.textContent(location):'')==='us'};
      }).sort((a,b)=>Number(b.us)-Number(a.us));
  }
  const leads=new Map();
  for(const row of rows) {
    const posting=officialPosting(row.url);
    if(posting?.company===source.name && new URL(posting.url).origin===source.origin && (!source.sitemapPath||!leads.has(posting.key)))
      leads.set(posting.key,{...posting,publishedDay:row.publishedDay});
  }
  if(!leads.size) throw new SourceError('No supported job links were found in the published index.');
  return [...leads.values()];
}
