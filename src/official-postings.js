import { amazonPosting, canonicalUrl, normalized, publicUrl } from './domain.js';
import { BUNDLED_JOB_SITEMAPS } from './career-sitemaps.js';

const eightfoldJob=/^\/careers\/job\/(\d+)-[^/]+$/i;
const eightfoldDomains=new Map(BUNDLED_JOB_SITEMAPS.filter(row=>row.domain).map(row=>[row.name,row.domain]));
const legacyDellHost='iawmqy.fa.ocs.oraclecloud.com';

// Exact employer hosts and detail routes. Search pages and third-party redirect links are never imported.
const routes = [
  ['Goldman Sachs',['higher.gs.com'],/^\/roles\/(\d+)(?:(?:-|\/)[^/]+)?$/],
  ['Dell Technologies',['enterpriseplatform.dell.com'],/^\/hcmUI\/CandidateExperience\/[a-z]{2}(?:[-_][a-z]{2})?\/(?:sites\/(?:careers|CX_1001)\/)?job\/(R?\d{5,12})$/i],
  ['Tesla',['www.tesla.com','tesla.com'],/^\/careers\/search\/(?:job|apply)\/(?:[^/]*-)?(\d{5,12})$/i],
  ['Qualcomm',['careers.qualcomm.com'],/^\/careers\/job\/(\d{8,20})(?:-[^/]+)?$/i],
  ['ByteDance',['joinbytedance.com'],/^\/search\/(\d{18,20})$/],
  ['Arm',['careers.arm.com'],/^\/(?:en\/)?job\/[^/]+\/[^/]+\/33099\/(\d+)$/i],
  ['Synopsys',['careers.synopsys.com'],/^\/(?:en\/)?job\/[^/]+\/[^/]+\/44408\/(\d+)$/i],
  ['NetApp',['careers.netapp.com'],/^\/(?:en\/)?job\/[^/]+\/[^/]+\/27600\/(\d+)$/i],
  ['Intuit',['jobs.intuit.com'],/^\/(?:en\/)?job\/[^/]+\/[^/]+\/27595\/(\d+)$/i],
  ['Netflix',['explore.jobs.netflix.net'],eightfoldJob],
  ['Eaton',['eaton.eightfold.ai'],eightfoldJob],
  ['Deere & Company',['careers.deere.com'],eightfoldJob],
  ['Ericsson',['jobs.ericsson.com'],eightfoldJob],
  ['Charles Schwab',['www.schwabjobs.com'],/^\/job\/[^/]+\/[^/]+\/33727\/(\d+)$/i],
  ['UnitedHealth Group',['careers.unitedhealthgroup.com'],/^\/job\/[^/]+\/[^/]+\/34088\/(\d+)$/i],
  ["Moody's",['careers.moodys.com'],/^\/(?:en\/)?job\/[^/]+\/[^/]+\/\d+\/(\d+)$/i],
  ['Chewy',['careers.chewy.com'],/^\/[a-z]{2}\/[a-z]{2}\/job\/(R?\d+)\/[^/]+$/i],
  ['Honda',['careers.honda.com'],/^\/[a-z]{2}\/[a-z]{2}\/job\/(\d+)\/[^/]+$/i],
  ['Eli Lilly',['careers.lilly.com'],/^\/[a-z]{2}\/[a-z]{2}\/job\/(R-\d+)\/[^/]+$/i],
  ['Truist',['careers.truist.com'],/^\/[a-z]{2}\/[a-z]{2}\/job\/(TBJTBFUSR\d+EXTERNALENUS)\/[^/]+$/i],
  ['Charter Communications',['jobs.spectrum.com'],/^\/job\/[^/]+\/[^/]+\/4673\/(\d+)$/i],
  ['Lam Research',['careers.lamresearch.com'],eightfoldJob],
  ['NTT DATA',['careers-inc.nttdata.com'],/^\/job\/[^/]+\/(\d+)$/i],
  ['Google',['www.google.com','google.com'],/^\/about\/careers\/applications(?:-a)?\/jobs\/results\/(\d{7,25})(?:-[^/]+)?$/i],
  ['IBM',['www.ibm.com','careers.ibm.com'],/^\/(?:[a-z]{2}[-_][a-z]{2}\/)?careers\/jobdetail\/(?:[^/]+\/)?(\d+)$/i],
  ['Microsoft',['apply.careers.microsoft.com','careers.microsoft.com','jobs.careers.microsoft.com'],/^\/(?:careers\/job|(?:[a-z-]+\/)?job)(?:\/(\d+)(?:-[^/]+)?)?$/i,'pid'],
  ['Meta',['www.metacareers.com','metacareers.com'],/^\/(?:jobs|profile\/job_details)\/(\d+)$/i],
  ['AMD',['careers.amd.com'],/^\/(?:careers-home\/)?jobs\/(\d+)$/i],
  ['Oracle',['careers.oracle.com','eeho.fa.us2.oraclecloud.com'],/^\/(?:hcmUI\/CandidateExperience\/)?(?:[a-z-]+\/)?sites\/(?:jobsearch|CX_45001)\/job\/(\d+)$/i],
  ['Uber',['jobs.uber.com','www.uber.com','uber.com'],/^\/(?:[a-z-]+\/jobs|(?:[^/]+\/){1,3}careers\/list)\/(\d+)$/i],
  ['Apple',['jobs.apple.com'],/^\/[a-z]{2}[-_][a-z]{2}\/details\/(\d+(?:-\d+)?)(?:\/[^/]+)?$/i],
  ['Bloomberg',['careers.bloomberg.com','bloomberg.com','www.bloomberg.com'],/^\/(?:company\/careers\/job|careers\/job|job)\/(?:detail\/)?(?:[^/]+\/)?(\d+)$/i],
  ['Cursor',['cursor.com','www.cursor.com'],/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?careers\/([a-z0-9]+(?:-[a-z0-9]+)+)$/i]
];
export const officialPostingOrigins=company=>(company==='Amazon'?['www.amazon.jobs','amazon.jobs']:
  routes.find(([name])=>name===company)?.[1]??[]).map(host=>'https://'+host);

const localePrefix=/^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/){1,2}(?=[^/])/i;

export function officialPosting(value) {
  if(typeof value!=='string'||value.length>1000) return null;
  const url=publicUrl(canonicalUrl(value));
  if(!url) return null;
  if(url.hostname===legacyDellHost) url.hostname='enterpriseplatform.dell.com';
  // Keep locale segments required by the employer's detail route and try stripping optional prefixes.
  const detailPath=url.pathname.replace(/^(.*\/(?:job|jobs|details|roles))\/apply\//i,'$1/').replace(/\/apply$/i,'');
  const unlocalized=detailPath.replace(localePrefix,'/');
  if(url.hostname==='jobs.bytedance.com') {
    const id=/^\/position\/(\d{18,20})\/detail$/.exec(unlocalized)?.[1];
    return id?officialPosting('https://joinbytedance.com/search/'+id):null;
  }
  const amazon=amazonPosting(url.href);
  if(amazon) {
    url.search='';
    return amazon.application||url.pathname.endsWith('/apply')?null:{...amazon,company:'Amazon',url:url.href};
  }
  for(const [company,hosts,path,queryId] of routes) {
    if(!hosts.includes(url.hostname)) continue;
    const match=path.exec(detailPath)??path.exec(unlocalized)??path.exec(url.pathname);
    if(!match) return null;
    const query=queryId?url.searchParams.getAll(queryId):[];
    const id=match[1]??query[0];
    if(!id||query.length>1||query.length&&(!/^\d+$/.test(query[0])||query[0]!==id)) return null;
    const defaultDomain=eightfoldDomains.get(company);
    const domain=defaultDomain&&(url.searchParams.get('domain')||defaultDomain);
    const microsite=defaultDomain&&url.searchParams.get('microsite');
    url.pathname=match[0];
    url.search='';
    if(!match[1]&&queryId) url.searchParams.set(queryId,id);
    if(domain) url.searchParams.set('domain',domain);
    if(microsite) url.searchParams.set('microsite',microsite);
    if(company==='AMD') url.pathname='/careers-home/jobs/'+id;
    if(company==='Qualcomm') url.pathname='/careers/job/'+id;
    if(company==='Dell Technologies') url.pathname='/hcmUI/CandidateExperience/en/sites/careers/job/'+id.toUpperCase();
    if(company==='Tesla') {
      url.hostname='www.tesla.com';
      url.pathname='/careers/search/job/'+id;
    }
    return {company,id,key:'official-career:'+company.toLowerCase()+':'+id.toLowerCase(),url:url.href};
  }
  return null;
}

const listLeadAliases={
  Meta:/^meta(?: platforms(?: inc)?)?$/,
  Apple:/^apple(?: inc)?$/,
  Bloomberg:/^bloomberg(?: l p| lp)?$/,
  Cursor:/^(?:cursor|anysphere(?: inc)?)$/,
  Tesla:/^tesla(?: inc| motors)?$/,
  'Dell Technologies':/^dell(?: (?:technologies(?: inc)?|inc))?$/,
  'Goldman Sachs':/^(?:goldman sachs|the goldman sachs group)$/,
  'D. E. Shaw':/^(?:d e shaw|de shaw|the d e shaw group)$/,
  'Two Sigma':/^two sigma(?: investments)?$/,
  Siemens:/^siemens(?: ag)?$/,
  'Interactive Brokers':/^(?:interactive brokers|ibkr)$/,
  'Wells Fargo':/^wells fargo(?: company)?$/,
  Citadel:/^citadel(?: llc)?$/,
  'Citadel Securities':/^citadel securities$/,
  SAP:/^sap(?: se| america)?$/,
  Nutanix:/^nutanix$/,
  'Best Buy':/^best buy$/,
  'American Express':/^(?:american express|amex)$/,
  UBS:/^ubs(?: group)?$/,
  Akamai:/^akamai(?: technologies)?$/,
  Confluent:/^confluent$/,
  'American Airlines':/^american airlines(?: group| inc)?$/,
  Wipro:/^wipro(?: limited| technologies)?$/,
  ElastixAI:/^elastix ?ai(?: inc)?$/,
  Featherless:/^featherless(?: ai| inc)?$/,
  Portkey:/^portkey(?: ai)?$/,
  Qdrant:/^qdrant(?: solutions| inc| gmbh)?$/,
  'Augment Code':/^(?:augment ?code|augment computing)$/,
  Positron:/^positron(?: ai| inc)?$/,
  'Rocket Companies':/^rocket (?:companies(?: inc)?|mortgage(?: llc)?|central)$/,
  TSMC:/^(?:tsmc(?: arizona| north america)?|taiwan semiconductor manufacturing (?:company|co)(?: ltd| limited)?)$/,
  Verizon:/^verizon(?: communications(?: inc)?| wireless)?$/,
  Cognizant:/^cognizant(?: technology solutions(?: corporation| corp)?)?$/,
  UST:/^ust(?: global(?: inc)?)?$/,
  Stellantis:/^(?:stellantis(?: n ?v)?|fca us(?: llc)?)$/,
  Wayfair:/^wayfair(?: llc| inc)?$/,
  FedEx:/^(?:fedex(?: corporation| corp| ground| express| freight| services)?|federal express(?: corporation)?)$/,
  Capgemini:/^capgemini(?: america(?: inc)?| engineering| se)?$/,
  Infosys:/^infosys(?: limited| ltd| technologies| bpm)?$/,
  TCS:/^(?:tcs|tata consultancy services(?: limited| ltd)?)$/,
  HCLTech:/^hcl(?: ?tech| technologies(?: limited| ltd| corp)?| america(?: inc)?)$/,
  CGI:/^cgi(?: inc| group(?: inc)?| technologies and solutions(?: inc)?| federal)?$/,
  Virtusa:/^virtusa(?: corporation| corp)?$/,
  GlobalLogic:/^global ?logic(?: inc)?$/
};
export const LIST_LEAD_EMPLOYERS=Object.keys(listLeadAliases);
export function listLeadEmployer(company) {
  const name=normalized(company);
  return LIST_LEAD_EMPLOYERS.find(employer=>listLeadAliases[employer].test(name));
}

const aliases={
  ...listLeadAliases,
  ByteDance:/^byte ?dance(?: inc| ltd| limited)?$/,
  Qualcomm:/^qualcomm(?: (?:inc|incorporated|technologies(?: inc| incorporated)?))?$/,
  Arm:/^arm(?: limited| ltd| holdings)?$/,
  Synopsys:/^synopsys(?: inc)?$/,
  NetApp:/^netapp(?: inc)?$/,
  Intuit:/^intuit(?: inc)?$/,
  Netflix:/^netflix(?: inc)?$/,
  Eaton:/^eaton(?: corporation(?: plc)?| plc)?$/,
  'Deere & Company':/^(?:deere (?:(?:and )?company|co)|john deere)$/,
  Ericsson:/^ericsson(?: inc| ab)?$/,
  'Charles Schwab':/^(?:(?:the )?charles schwab|schwab)(?: (?:co|corporation|inc)(?: inc)?)?$/,
  'UnitedHealth Group':/^(?:united ?health group|united ?healthcare|optum)(?: (?:inc|incorporated))?$/,
  "Moody's":/^moody ?s(?: corporation)?$/,
  Chewy:/^chewy(?: inc)?$/,
  Honda:/^(?:american )?honda(?: motor(?: co(?: ltd)?| company)?)?(?: inc)?$/,
  'Eli Lilly':/^(?:eli )?lilly(?: and company)?$/,
  Truist:/^truist(?: bank)?$/,
  'Charter Communications':/^(?:spectrum|charter communications)$/,
  'Lam Research':/^lam research(?: corporation)?$/,
  'NTT DATA':/^ntt data(?: inc)?$/,
  Google:/^(google|google llc)$/,
  IBM:/^(ibm(?: corporation)?|international business machines(?: corporation)?)$/,
  Microsoft:/^microsoft(?: corporation)?$/,
  Amazon:/^amazon(?: .+)?$|^audible(?: inc)?$/,
  AMD:/^(amd|advanced micro devices(?: inc)?)$/,
  Oracle:/^oracle(?: corporation| america(?: inc)?)?$/,
  Uber:/^uber(?: technologies(?: inc)?)?$/
};
export const officialEmployerMatches=(identity,company)=>aliases[identity.company]?.test(normalized(company))??false;

// These employers' posting pages cannot be verified directly.
export const manualOfficialPosting=identity=>['Cursor','Meta','Apple','Bloomberg','NTT DATA','Tesla','Dell Technologies'].includes(identity?.company);

const manualListHosts=new Set(routes.filter(([company])=>listLeadAliases[company]&&manualOfficialPosting({company}))
  .flatMap(([,hosts])=>hosts.map(host=>host.replace(/^www\./,''))));
manualListHosts.add(legacyDellHost);
export const manualListHost=hostname=>manualListHosts.has(hostname.replace(/^www\./,''));
