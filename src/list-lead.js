import { LIST_LEAD_EMPLOYERS, officialEmployerMatches, officialPostingOrigins } from './official-postings.js';
import { JOBRIGHT_LIST } from './jobright.js';
import { detectSource } from './source-identity.js';

export const EARLY_CAREER_LISTS = [
  ['https://github.com/SimplifyJobs/New-Grad-Positions/blob/dev/.github/scripts/listings.json','SimplifyJobs New Grad (1,000+ companies)',['Entry']],
  ['https://github.com/SimplifyJobs/Summer2027-Internships/blob/dev/.github/scripts/listings.json','SimplifyJobs Internships (1,000+ companies)',['Intern']],
  ['https://github.com/speedyapply/2027-SWE-College-Jobs/blob/main/NEW_GRAD_USA.md','SpeedyApply SWE New Grad USA',['Entry']],
  ['https://github.com/speedyapply/2027-AI-College-Jobs/blob/main/NEW_GRAD_USA.md','SpeedyApply AI New Grad USA',['Entry']]
];
const leadLists = new Set([JOBRIGHT_LIST,...EARLY_CAREER_LISTS.map(([url])=>url)].map(url=>detectSource(url).id));
export const isLeadList = id => leadLists.has(id);
export const hasListLead = job => (job.sourceIds??Object.keys(job.members??{})).some(isLeadList);
export const unverifiedListJob = job => !job.official && hasListLead(job);

export const SUPPLEMENTAL_EMPLOYERS=[...new Set(['IBM','Microsoft','Meta','Oracle','Uber','Apple','Bloomberg','Cursor','Google','Amazon','ByteDance',...LIST_LEAD_EMPLOYERS])];
export const supplementalEmployer = company=>SUPPLEMENTAL_EMPLOYERS.find(name=>officialEmployerMatches({company:name},company));
// Employers whose leads are trusted only on their known official hosts. A list-lead employer without known hosts is
// resolved like any other employer: Claude finds and reads its official posting.
export const routedEmployer = company=>{
  const name=supplementalEmployer(company);
  return name&&officialPostingOrigins(name).length?name:undefined;
};
