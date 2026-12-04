const eightfoldUs=/^[^?#]*(?:-united-states(?:[?#]|$)|-usa-|-remote-usa(?:[-?#]|$))/i;
const phenomUs=/^https:\/\/[^/]+\/us\/en\//i;
const phenomChild=/^\/us\/en\/sitemap\d+\.xml$/i;

function eightfoldSitemap(name,origin,domain,microsite) {
  return {name,origin,domain,sitemapPath:'/careers/sitemap.xml?domain='+domain+(microsite?'&microsite='+microsite:''),usHint:eightfoldUs};
}

export const BUNDLED_JOB_SITEMAPS=[
  eightfoldSitemap('Netflix','https://explore.jobs.netflix.net','netflix.com','netflix.com'),
  eightfoldSitemap('Eaton','https://eaton.eightfold.ai','eaton.com'),
  eightfoldSitemap('Deere & Company','https://careers.deere.com','johndeere.com'),
  eightfoldSitemap('Ericsson','https://jobs.ericsson.com','ericsson.com'),
  {name:'Charles Schwab',origin:'https://www.schwabjobs.com',sitemapPath:'/sitemap-jobs.xml'},
  {name:'UnitedHealth Group',origin:'https://careers.unitedhealthgroup.com',sitemapPath:'/sitemap.xml',maxBytes:8_000_000,
    nonUsHint:/^https:\/\/careers\.unitedhealthgroup\.com\/job\/(?:bengaluru|gurgaon|hyderabad|makati-city|metro-manila|noida)\//i},
  {name:"Moody's",origin:'https://careers.moodys.com',sitemapPath:'/en/sitemap.xml',legacySitemapPath:'/sitemap.xml'},
  {name:'Chewy',origin:'https://careers.chewy.com',sitemapPath:'/sitemap.xml',usHint:phenomUs},
  {name:'Honda',origin:'https://careers.honda.com',sitemapPath:'/sitemap.xml',usHint:phenomUs},
  {name:'Eli Lilly',origin:'https://careers.lilly.com',sitemapPath:'/us/en/sitemap_index.xml',sitemapChild:phenomChild},
  {name:'Truist',origin:'https://careers.truist.com',sitemapPath:'/us/en/sitemap_index.xml',sitemapChild:phenomChild,usHint:phenomUs},
  {name:'Charter Communications',origin:'https://jobs.spectrum.com',sitemapPath:'/sitemap.xml',usHint:/^https:\/\/jobs\.spectrum\.com\/job\//i},
  {...eightfoldSitemap('Lam Research','https://careers.lamresearch.com','lamresearch.com'),usHint:/^[^?#]*-us-[a-z]{2}-/i}
];
