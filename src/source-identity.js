import { amazonPosting, canonicalUrl, comeetPosting, publicUrl, trim, workdayEmployer } from './domain.js';
import { officialPosting } from './official-postings.js';
import { BUNDLED_JOB_SITEMAPS } from './career-sitemaps.js';

export const greenhouseBoardHost = hostname => /^(?:job-)?boards\.(?:eu\.)?greenhouse\.io$/.test(hostname);
export const pathToken = /^[\w.-]{1,100}$/;
const ORACLE_HOST = /^[\w-]+\.fa(?:\.[\w-]+)*\.oraclecloud\.com$/;
// Requisition numbers are usually digits; some sites (Texas Instruments) also use letters, e.g. 240003XV.
export const ORACLE_ID = /^[A-Za-z0-9]{1,30}$/;
const JIBE_HOSTS = new Map([['careers.sig.com','SIG'],['careers.costco.com','Costco'],['jobs.booking.com','Booking Holdings'],
  ['careers.rivian.com','Rivian'],['careers.se.com','Schneider Electric'],['careers.docusign.com','DocuSign'],['careers.amd.com','AMD']]);
export const JIBE_POSTING = /^\/(?:[^/]+\/)?jobs\/([\w-]{1,100})(?:\/[^/]+)?\/?$/;
export const ATLASSIAN_BOARD = 'https://www.atlassian.com/company/careers/all-jobs';
const ATLASSIAN_LISTINGS = 'https://www.atlassian.com/endpoint/careers/listings';
// The iCIMS portals Atlassian's listing links to (2026-12-01); the Americas portals carry no "atlassian" in the host.
const ATLASSIAN_PORTALS = new Set(['careers-australia-atlassian','careers-apac-atlassian','globalcareers-atlassian',
  'campus-globalcareers-atlassian','globalmobility-careers-atlassian','careers-americas','campus-americas'].map(name => name + '.icims.com'));
export const atlassianPostingId = url => ATLASSIAN_PORTALS.has(url?.hostname ?? '') ?
  /^\/jobs\/(\d+)(?:\/|$)/.exec(url.pathname)?.[1] : undefined;
const bundledSitemaps = new Map(BUNDLED_JOB_SITEMAPS.flatMap(({origin,sitemapPath,legacySitemapPath})=>{
  const endpoint=canonicalUrl(origin+sitemapPath);
  const tenant=legacySitemapPath ? canonicalUrl(origin+legacySitemapPath) : endpoint;
  const sitemap={tenant,endpoint};
  return tenant===endpoint?[[endpoint,sitemap]]:[[tenant,sitemap],[endpoint,sitemap]];
}));

export function detectSource(value, hint = '') {
  const raw = trim(value);
  const url = raw.length<=460 ? (/^https:\/\/news\.ycombinator\.com\/whoishiring\/?$/.test(raw) ? new URL(raw) : publicUrl(raw)) : null;
  if (!url) throw new Error('Enter a supported public HTTPS URL.');
  const {hostname,origin} = url;
  if(hostname==='higher.gs.com'&&!officialPosting(raw)) throw new Error('Enter an individual Goldman Sachs role URL.');
  const parts = url.pathname.split('/').filter(Boolean);
  let sourceUrl = canonicalUrl(url.href);
  let provider, tenant, endpoint, site;
  if (hostname === 'www.spacex.com' && url.pathname === '/careers/jobs' && url.searchParams.get('programs') === 'SpaceXSI') {
    provider = 'greenhouse'; tenant = 'spacex'; site = 'spacexsi';
    endpoint = 'https://boards-api.greenhouse.io/v1/boards/spacex/jobs';
  } else if (['boards.greenhouse.io','job-boards.greenhouse.io','boards-api.greenhouse.io'].includes(hostname)) {
    provider = 'greenhouse'; tenant = hostname === 'boards-api.greenhouse.io' ? parts[2] : parts[0];
    endpoint = 'https://boards-api.greenhouse.io/v1/boards/' + tenant + '/jobs';
  } else if (['jobs.ashbyhq.com','api.ashbyhq.com'].includes(hostname)) {
    provider = 'ashby'; tenant = hostname === 'api.ashbyhq.com' ? parts[2] : parts[0];
    endpoint = 'https://api.ashbyhq.com/posting-api/job-board/' + tenant + '?includeCompensation=true';
  } else if (/^(jobs|api)\.(eu\.)?lever\.co$/.test(hostname)) {
    provider = 'lever'; tenant = hostname.startsWith('api.') ? parts[2] : parts[0];
    site = hostname.includes('.eu.') ? 'eu' : 'us';
    endpoint = 'https://api.' + (site === 'eu' ? 'eu.' : '') + 'lever.co/v0/postings/' + tenant + '?mode=json';
  } else if (/^[\w-]+\.wd\d+\.myworkdayjobs\.com$/.test(hostname)) {
    provider = 'workday'; tenant = hostname.split('.')[0];
    const localized = parts[1] && !['job','details'].includes(parts[1]) && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0]);
    site = localized ? parts[1] : parts[0];
    endpoint = origin + '/wday/cxs/' + tenant + '/' + site + '/jobs';
  } else if (['jobs.smartrecruiters.com','careers.smartrecruiters.com','api.smartrecruiters.com'].includes(hostname)) {
    provider = 'smartrecruiters'; tenant = hostname === 'api.smartrecruiters.com' ? parts[2] :
      parts[0]==='oneclick-ui'&&parts[1]==='company' ? parts[2] : parts[0];
    endpoint = 'https://api.smartrecruiters.com/v1/companies/' + tenant + '/postings';
  } else if (ORACLE_HOST.test(hostname) && /^\/hcmUI\/CandidateExperience\/[a-z]{2}(?:-[a-z]{2})?\/sites\/[^/]+/i.test(url.pathname) && !officialPosting(url.href)) {
    // Oracle Recruiting Cloud: the candidate site's own public REST listing, by site number (CX_1) or site code. Postings
    // with a known official identity keep that identity.
    provider = 'oracle'; tenant = hostname.split('.')[0]; site = parts[4];
    endpoint = origin + '/hcmRestApi/resources/latest/recruitingCEJobRequisitions';
  } else if (JIBE_HOSTS.has(hostname) && (/^\/(?:(?:careers-home\/)?jobs\/?)?$/.test(url.pathname) ||
    hostname === 'jobs.booking.com' && /^\/booking\/jobs\/?$/.test(url.pathname) || JIBE_POSTING.test(url.pathname))) {
    provider = 'jibe'; tenant = hostname;
    endpoint = origin + '/api/jobs';
  } else if ([ATLASSIAN_BOARD,ATLASSIAN_LISTINGS].includes(origin + url.pathname.replace(/\/$/,''))) {
    return {id:'atlassian:atlassian',url:sourceUrl,provider:'atlassian',tenant:'atlassian',endpoint:ATLASSIAN_LISTINGS,
      name:'Atlassian',interval:10,enabled:true,origin};
  } else if (hostname === 'apply.workable.com') {
    provider = 'workable'; tenant = parts[0] === 'api' ? parts[3] : parts[0];
    endpoint = 'https://apply.workable.com/api/v1/widget/accounts/' + tenant;
  } else if (hostname === 'hn.algolia.com' || hostname === 'news.ycombinator.com' && parts[0] === 'whoishiring') {
    provider = 'hn'; tenant = 'whoishiring';
    endpoint = 'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6';
  } else if (hostname === 'github.com' || hostname === 'raw.githubusercontent.com') {
    if (parts.length < 2 || !parts.slice(0,2).every(part => pathToken.test(part))) throw new Error('Enter a GitHub repository or Markdown file.');
    provider = 'github'; tenant = parts.slice(0,2).join('/');
    const branch = hostname.startsWith('raw.') ? parts[2] : parts[2] === 'blob' ? parts[3] : 'HEAD';
    const file = (hostname.startsWith('raw.') ? parts.slice(3) : parts.slice(4)).join('/') || 'README.md';
    if (!branch || !pathToken.test(branch) || !/^[\w./% -]+\.(?:md|json)$/i.test(file) || file.split('/').includes('..')) throw new Error('Select a Markdown or JSON job list on a branch without slash characters.');
    site = branch + '/' + file;
    endpoint = 'https://raw.githubusercontent.com/' + tenant + '/' + site;
  } else {
    const sitemap=bundledSitemaps.get(sourceUrl);
    // Keep the existing source ID when a bundled sitemap moves to a new path.
    tenant = sitemap?.tenant ?? sourceUrl;
    const feed = hint === 'rss' || /\.(rss|xml|atom)$/i.test(url.pathname) || /\/(rss|feed|atom)\/?$/.test(url.pathname);
    provider = hostname!=='higher.gs.com' && feed && !sitemap ? 'rss' : 'careers';
    endpoint = sitemap?.endpoint ?? tenant;
    sourceUrl = endpoint;
  }
  if (!tenant || (['greenhouse','ashby','lever','workday','smartrecruiters','workable','oracle'].includes(provider) && !pathToken.test(tenant)) || (['workday','oracle'].includes(provider) && !pathToken.test(site))) throw new Error('Could not identify the board. Paste its public Careers URL.');
  const id = provider === 'jibe' ? 'jibe:' + tenant : [provider, tenant, site ?? ''].join(':').toLowerCase();
  return { id, url:sourceUrl, provider, tenant, site, endpoint, name:(provider === 'jibe' ? JIBE_HOSTS.get(hostname) : workdayEmployer(hostname))||tenant,
    interval:10, enabled:true, origin:new URL(endpoint).origin };
}

export function smartApplicationKey(value) {
  const url=publicUrl(value);
  if(url?.hostname!=='jobs.smartrecruiters.com') return null;
  const match=/^\/oneclick-ui\/company\/([\w-]+)\/publication\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})(?:\/|$)/i.exec(url.pathname);
  return match?'smartrecruiters:'+match[1].toLowerCase()+':publication:'+match[2].toLowerCase():null;
}

export const applicationJobKey = value => amazonPosting(value)?.key ?? comeetPosting(value)?.key ?? postingIdentity(value)?.key ?? smartApplicationKey(value) ?? officialPosting(value)?.key;

export function postingIdentity(value) {
  const url = publicUrl(value);
  if (!url) return null;
  // DigitalOcean's official Greenhouse board returns branded apply links with the same posting ID.
  if (url.hostname === 'www.digitalocean.com' && /^\/careers\/position\/apply\/?$/.test(url.pathname)) {
    const [id,duplicate] = url.searchParams.getAll('gh_jid');
    if (duplicate!==undefined || !/^\d+$/.test(id??'')) return null;
    const source = detectSource('https://job-boards.greenhouse.io/digitalocean98');
    return {key:source.id+':'+id,source,externalId:id};
  }
  const atlassianId = atlassianPostingId(url);
  if (atlassianId) {
    const source = detectSource(ATLASSIAN_BOARD);
    return {key:source.id+':'+atlassianId,source,externalId:atlassianId};
  }
  const parts = url.pathname.split('/').filter(Boolean);
  try {
    if (greenhouseBoardHost(url.hostname)) url.hostname=url.hostname.replace('.eu.greenhouse.io','.greenhouse.io');
    const source = detectSource(url.href);
    let id;
    if (/^(greenhouse|ashby|lever)$/.test(source.provider)) {
      if (source.provider === 'greenhouse') id = url.searchParams.get('token') ?? parts[parts.indexOf('jobs') + 1];
      else id = parts[1];
      if (source.provider === 'greenhouse' && !/^\d+$/.test(id ?? '')) return null;
      if (['ashby','lever'].includes(source.provider) && !/^[a-f\d-]{32,36}$/i.test(id ?? '')) return null;
      if (['ashby','lever'].includes(source.provider)) id = id.toLowerCase();
    } else if (source.provider === 'workday') {
      const route = parts[0] === source.site ? 1 : 2;
      if (['job','details'].includes(parts[route])) id = workdayId('/'+parts.slice(route).join('/'));
    } else if (source.provider === 'smartrecruiters') {
      id = /^(\d{6,20})(?:-|$)/.exec(parts[1] ?? '')?.[1];
    } else if (source.provider === 'oracle') {
      const index = parts.findIndex(part => ['job','preview'].includes(part));
      id = index > 4 && ORACLE_ID.test(parts[index+1] ?? '') ? parts[index+1] : undefined;
    } else if (source.provider === 'jibe') {
      id = JIBE_POSTING.exec(url.pathname)?.[1];
    } else if (source.provider === 'workable') {
      id = parts[1] === 'j' && /^[A-Z\d]{6,16}$/i.test(parts[2] ?? '') ? parts[2].toUpperCase() : undefined;
    }
    return id ? { key:source.id + ':' + id, source, externalId:id } : null;
  } catch { return null; }
}
export const workdayId = path => {
  const parts = path.split('/');
  const index = parts.findIndex(part => part === 'job' || part === 'details');
  return index < 0 ? undefined : parts.slice(index+1).findLast(part=>/^.+_[\w-]+$/.test(part))?.split('_').at(-1);
};
