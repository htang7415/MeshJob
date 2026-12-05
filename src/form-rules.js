import { comeetPosting, countriesIn, countryName, distinctValues, httpUrl, normalized, structuredValue, trim, usPlace, usStatus, workdayEmployer, workdayTenant } from './domain.js';
import { ownedPlanKey } from './fill-ownership.js';

export function greenhouseEmbed(value) {
  const url=httpUrl(value);
  if(url?.protocol!=='https:' || url.port || !['job-boards.greenhouse.io','boards.greenhouse.io'].includes(url.hostname) ||
     url.pathname!=='/embed/job_app') return null;
  const board=url.searchParams.get('for'), id=url.searchParams.get('token');
  return /^[a-z0-9_-]{1,100}$/i.test(board??'')&&/^\d{1,20}$/.test(id??'') ? {origin:url.origin,board:board.toLowerCase(),id} : null;
}

export function embeddedApplication(value, parent) {
  const greenhouse=greenhouseEmbed(value);
  if(greenhouse) return {...greenhouse,provider:'greenhouse'};
  const frame=comeetPosting(value), posting=comeetPosting(parent);
  if(frame?.application && posting?.application===false && frame.key===posting.key) {
    return {provider:'comeet',origin:frame.origin,board:frame.board,id:frame.id.toLowerCase()};
  }
  return null;
}

export const PROFILE_KEYS = {
  givenName:'First name',familyName:'Last name',fullName:'Full name',preferredName:'Preferred name',email:'Email',
  phone:'Phone',phoneType:'Phone type',phoneCountry:'Phone country code',address1:'Address line 1',address2:'Address line 2',
  city:'City',region:'State or region',postal:'Postal code',country:'Country',linkedin:'LinkedIn URL',
  website:'Website or portfolio',github:'GitHub URL',currentEmployer:'Current employer',currentTitle:'Current title',summary:'Professional summary'
};

export function criticalField(value) {
  const text=normalized(value);
  const sms=/\b(?:text messages?|sms|whatsapp)\b/.test(text)&&!/\b(?:f 1|stem) opt\b/.test(text);
  if(sms) value=text.replace(/\bopt (?:in|out)\b/g,'');
  if(/\b(?:non compet(?:e|ition)|non solicitation)\b/.test(text)||
    /\breasonable accommodations?\b/.test(text)&&!workplaceQuestion(value)) return true;
  return /\b(?:authori[sz](?:ation|ed)|right to work|work eligibility|permission to work|work legally|legally permitted|petition on your behalf|visa|sponsor(?:ship)?|citizen(?:ships?)?|nationalit(?:y|ies)|national of|permanent resident|h1b|h 1b|stem opt|opt|immigration|work permit|legal(?:ly)? eligible|eligible to work|employment eligibility|security clearance|government employee|debarred|military|criminal|convict|felony|drug test|background check|gender|sex(?:ual orientation)?|lgbtq(?:ia)?|race|racial|ethnic(?:ity)?|veterans?|disabilit(?:y|ies)|eeo|diversity|demographic|age|birth|native american|indigenous|hispanic|latino|pronouns?|government id|social security|ssn)\b/.test(normalized(value));
}
// A privacy policy or terms acknowledgement ("By creating an application, you are agreeing to our Applicant Privacy Policy")
// is checked; a signature, a certification of accuracy or a marketing or text message opt-in is not.
export function privacyAgreement(value) {
  const text=normalized(value);
  return /\bprivacy (?:policy|notice|statement)\b/.test(text) &&
    !/\b(?:do not (?:agree|consent|accept)|decline|refuse|terms|sign|signature|certif\w*|accura\w*|true and (?:correct|complete)|text messages?|sms|marketing|newsletter|background check|arbitration)\b/.test(text)&&
    !(/\bconsent\b/.test(text)&&/\b(?:personal (?:data|information)|my (?:data|information))\b/.test(text)&&
      /\b(?:process(?:es|ed|ing)?|collect(?:s|ed|ion|ing)?|stor(?:e|es|ed|age|ing)|shar(?:e|es|ed|ing)|transfer(?:s|red|ring)?)\b/.test(text));
}
// The one choice that agrees ("I hereby agree and accept", "Yes, I agree"); none or several leave it to the user.
const AGREES=/\b(?:agree|accept|acknowledge|consent|yes)\b/, REFUSES=/\b(?:disagree|decline|not|don t|do not|no|refuse|withdraw)\b/;
export function agreeOption(options) {
  const hits=options.flatMap((option,i)=>{const text=normalized(option);return AGREES.test(text)&&!REFUSES.test(text)?[i]:[];});
  return hits.length===1?hits[0]:-1;
}
export function consentField(value) {
  const text=normalized(value);
  return /\b(?:i agree|i accept|agree to|accept the|consent|certif(?:y|ication)|affirm|acknowledge|privacy policy|privacy notice|privacy statement|terms and conditions|terms of (?:use|service)|arbitration|signature|sign your|electronic sign|legally binding|accuracy of (?:the )?information)\b/.test(text)||
    /\b(?:opt out of receiving|acceptance of|do not wish to receive) (?:text messages?|sms)\b/.test(text);
}

const yesNo=['Yes','No'];
const AGE_18='Are you at least 18 years of age?';
const optionalDisclosure=['Yes','No','Prefer not to answer'];
const VETERAN_QUESTION='Are you a veteran?';
const VETERAN_CHOICES=['Protected veteran','Veteran, not a protected veteran','Not a veteran','Prefer not to answer'];
const TEXT_UPDATES='Text message updates about your applications';
export const CITIZENSHIPS='Citizenships and nationalities';
const THE_COUNTRIES=new Set(['United States','United Kingdom','Netherlands','Philippines','United Arab Emirates','Czechia','Bahamas','Gambia','Dominican Republic','Central African Republic']);
const inCountry=country=>(THE_COUNTRIES.has(country)?'the ':'')+country;
const SCREENING = {
  immigration:{question:'Will you now or in the future require support or sponsorship for an immigration-related employment benefit?',
    short:'Immigration-related employment support',scope:'company',companyOnly:true},
  diploma:{question:'Do you have a completed high school diploma or GED?',short:'High school diploma or GED',scope:'global'},
  prior:{question:'Have you previously applied to or worked for this employer or its affiliates?',
    short:'Previously applied to or worked for this employer or its affiliates',scope:'company',companyOnly:true},
  contractor:{question:'Are you currently a contractor or temporary worker with an active company account?',
    short:'Current contractor or temporary worker with an active company account',scope:'company'},
  relatives:{question:'Do you have relatives working at this company?',short:'Relatives or affiliates working for this employer',scope:'company',companyOnly:true},
  businessInterest:{question:'Do you have an ownership or financial interest in a business partner of this company?',
    short:'Financial interest in an employer’s business partner',scope:'company',companyOnly:true},
  conflict:{question:'Do you have a conflict of interest with this company?',short:'Conflict of interest with this employer',scope:'company',companyOnly:true},
  employmentHistory:{question:'Have you worked for this employer or a predecessor it includes?',short:'Employment with this employer or its predecessors',scope:'company',companyOnly:true},
  relationships:{question:'Do you have relatives or significant relationships with current employees of this employer?',short:'Relatives or significant relationships at this employer',scope:'company',companyOnly:true},
  roleObligations:{question:'Do any contractual or other obligations restrict you from performing this role?',short:'Obligations affecting this role',scope:'role'},
  futureAuthorization:{question:'Will you require work authorization in the future?',short:'Future work authorization',scope:'role'},
  governmentEmployment:{question:'Are you or have you ever been a government employee?',short:'Current or past government employment',scope:'global'},
  governmentUS:{question:'Are you a current or former employee of the United States government?',short:'Current or past U.S. government employment',scope:'global'},
  activeMilitary:{question:'Are you currently serving in the military in any country?',short:'Current military service',scope:'global'},
  debarment:{question:'Have you ever been debarred or suspended from government contracting, or received notice that either action is pending?',short:'Government contracting debarment, suspension or pending notice',scope:'global'},
  clearance:{question:'Do you hold any current security clearance?',short:'Current security clearance',scope:'global'},
  obligations:{question:'Do you have a non-compete, non-solicitation, or other obligation that would limit your ability to perform this job?',
    short:'Contractual or legal restrictions on performing this job',scope:'global'},
  priorRoles:{question:'In what roles have you worked for this employer?',short:'Previous roles with this employer',scope:'company',companyOnly:true},
  sponsorshipNow:{question:'Do you need sponsorship now under this employer’s definition?',short:'Employer-defined sponsorship now',scope:'company',companyOnly:true},
  sponsorshipFuture:{question:'Will you need sponsorship in the future under this employer’s definition?',short:'Employer-defined sponsorship in the future',scope:'company',companyOnly:true},
  essential:{question:'Can you perform the essential functions of this position with or without reasonable accommodations?',short:'Ability to perform this role’s essential functions',scope:'company',roleSpecific:true},
  qualifications:{question:'Do you meet the basic/essential qualifications required for this role?',short:'Qualifications for this role',scope:'company',roleSpecific:true},
  outside:{question:'Do you intend to continue an outside business or employment with another company?',short:'Continuing outside employment or business',scope:'global'},
  noncompete:{question:'Are you bound by a non-compete agreement?',short:'Non-compete agreement',scope:'global'},
  nonsolicit:{question:'Are you bound by a non-solicitation agreement?',short:'Non-solicitation agreement',scope:'global'},
  noncompeteOrNonsolicit:{question:'Are you bound by a non-compete or non-solicitation agreement?',short:'Non-compete or non-solicitation agreement',scope:'global'},
  board:{question:'Are you serving on the board or advisory board of a for-profit organization?',short:'For-profit board or advisory board service',scope:'global'}
};
// Standard choices (EEO-1 / OMB categories and common US work-authorization answers), so answers map to any form's options.
export const RACE_CHOICES=['East Asian','South Asian','Southeast Asian','Asian','Black or African American','Hispanic or Latino','White',
  'Middle Eastern or North African','American Indian or Alaska Native','Native Hawaiian or Other Pacific Islander','Two or More Races','Prefer not to answer'];
export const ANSWER_PRESETS=[
  {question:CITIZENSHIPS,countries:true},
  {question:'Are you legally authorized to work in the United States?',choices:yesNo,aliases:['Are you legally authorized to work in the US?','Are you legally authorized to work in the U.S.?','Are you authorized to work in the United States?','Are you authorized to work in the US?']},
  {question:'Will you now or in the future require employer sponsorship in the United States?',choices:yesNo,sponsorship:'United States',
    aliases:['Will you now or in the future require sponsorship to work in the US?','Will you now or in the future require sponsorship to work in the United States?',
      'Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?']},
  {question:'United States: Authorization basis',choices:['U.S. citizen','Permanent resident (green card)','Work visa','Student visa (F-1 OPT or CPT)','Other'],aliases:['Authorization basis (United States)']},
  {question:'United States: Work permit or visa type',choices:['None needed (citizen or permanent resident)','F-1 OPT','F-1 STEM OPT','F-1 CPT','H-1B','H-4 EAD','L-1','O-1','TN','E-3','Other'],
    aliases:['Work permit or visa type (United States)','What is your current visa status?','Current visa status']},
  // Workplace and contact.
  {question:'How many days a week can you work in the office?',choices:['Remote only','1 day','2 days','3 days','4 days','5 days']},
  {question:'Are you open to relocation?',choices:yesNo,aliases:['Are you open to relocation for this role?','Are you willing to relocate?','Are you willing to relocate for this role?']},
  {question:'Are you willing to travel for work?',choices:yesNo},
  {question:'Are you willing to work a hybrid schedule?',choices:yesNo},
  {question:TEXT_UPDATES,choices:yesNo},
  // Asked in many wordings; one saved answer serves every wording (see families below).
  {question:'What are your salary expectations?',text:true},
  {question:'How did you hear about us?',text:true},
  {question:'What is your notice period?',text:true},
  {question:'What is your highest completed level of education?',text:true},
  {question:'What is your preferred programming language for technical interviews?',text:true,
    aliases:['Preferred interview programming language','Preferred coding language for technical interviews']},
  {question:'When are you available to start full-time work?',date:true,
    aliases:['Earliest start date','Earliest full-time start date','When can you start working full-time?','When would you be available to start full-time?']},
  // Routine screening questions use saved answers.
  {question:AGE_18,choices:yesNo,aliases:['Are you 18 years of age or older?','Are you 18 years or older?','Are you at least 18 years old?','Are you over 18?']},
  {question:'Are you of legal age to work in the United States?',choices:yesNo,aliases:['Are you of legal working age in the United States?','Are you of legal age to work in the U.S.?']},
  {question:'Can you provide documentation of your identity and right to work in the United States?',choices:yesNo},
  {question:'Are you willing to undergo a background check?',choices:yesNo},
  {question:'Are you willing to take a drug test?',choices:yesNo},
  {question:'Have you ever been convicted of a crime?',choices:yesNo},
  {question:'What is your current security clearance level?',choices:[
    'None','Public Trust','Confidential','Secret','Top Secret','TS/SCI','TS/SCI with CI poly','TS/SCI with Full Scope Poly'
  ]},
  ...['diploma','contractor','obligations','noncompete','nonsolicit','noncompeteOrNonsolicit','outside','board','governmentEmployment','activeMilitary','debarment','clearance']
    .map(kind=>({...SCREENING[kind],choices:yesNo})),
  {question:'Do you have a disability?',choices:optionalDisclosure,aliases:['Disability status','Disability','I have a disability','Do you have a disability or chronic condition?']},
  {question:'Do you identify as LGBTQ+?',choices:optionalDisclosure,aliases:['Do you identify as LGBTQ?','LGBTQ+','I consider myself a member of the LGBTQ+ community']},
  {question:'What is your gender?',choices:['Male','Female','Non-binary','Prefer not to answer'],aliases:['Gender','Gender identity','I identify my gender as','What is your gender identity?']},
  {question:VETERAN_QUESTION,choices:VETERAN_CHOICES,aliases:['Veteran status','Protected veteran status','Are you a protected veteran?','Please confirm your veteran status']},
  {question:'How would you identify your race?',choices:RACE_CHOICES,multiple:true,aliases:['Race','Race/Ethnicity','Race and Ethnicity','Race or Ethnicity','Ethnicity','What is your race?','Please identify your race']},
  {question:'Are you Hispanic or Latino?',choices:optionalDisclosure,aliases:['Are you Hispanic/Latino?','Hispanic/Latino','Hispanic or Latino']},
  {question:'How would you describe your sexual orientation? (Mark all that apply)',choices:['Heterosexual','Gay','Lesbian','Bisexual','Asexual','Queer','Prefer not to answer'],
    aliases:['How would you describe your sexual orientation?','Sexual orientation']},
  {question:'What are your pronouns?',choices:['He/him','She/her','They/them','Prefer not to answer'],aliases:['Pronouns']}
];
const unnumbered=value=>String(value??'').trim().replace(/^\d+\s*(?:\)\s*|\.\s+)[*✱]?\s*/,'');
const questionText=value=>normalized(unnumbered(value)).replace(/\b(?:required|optional)$/, '').trim();
// Strip common instructions while retaining the subject and any qualifications.
const shortPrompt=text=>text.replace(/^please (?:enter|provide|share|list|select|indicate|specify) (?:your )?/,'')
  .replace(/^(?:what|who) (?:is|are) your /,'');
const questionPrompt=value=>unnumbered(value)
  .replace(/\s+please select(?: (?:one|an option|a response))?[.!?\s]*$/i,'')
  .replace(/\s*\(mark all that apply\)\s*$/i,'')
  .replace(/(\bpronouns\?)\s*\((?:she\/her\/hers;\s*he\/him\/his;\s*they\/them\/theirs(?:,\s*etc\.?)?)\)\s*$/i,'$1')
  .replace(/^as of today['’]s date,\s*/i,'')
  .replace(/^(?:(?:we ask all applicants this question|(?:for purposes of employment eligibility|to help [^.?]{1,160}),? please confirm)[.:]\s*)/i,'')
  .replace(/^(?:(?:for voluntary (?:reporting|self identification)|if (?:offered|selected for) (?:this|the) (?:role|position|job)|to help [^.?]{1,160}),\s*)/i,'');

const VETERAN_KEY=questionText(VETERAN_QUESTION);
const PROTECTED_VETERAN_QUESTION=/^(?:protected veteran status$|are you (?:a )?protected veteran\b|do you identify as (?:one of the following |a )?protected veterans?\b|(?:please )?(?:select|indicate|specify) your protected veteran status\b|if you believe you belong to any of the categories of protected veterans?\b.*\bplease indicate\b)/;
const screeningTitles=new Map(Object.entries(SCREENING).map(([kind,rule])=>[questionText(rule.question),kind]));
const relatedEmployee=/^(?:to avoid a conflict of interest we d like to know if you are|are you) related to an? (?:current (.+) employee|(?:current )?employee (?:of|currently working for) (.+))$/;
const relativeEmployer=/^(?:do you (?:currently )?have (?:any )?(?:relatives?(?: or affiliates?)?|family members?) (?:that (?:are )?|who (?:are )?)?(?:working for|working at|employed by|employed at|employed with)|do any of your (?:family|family or household|family household|household) members (?:currently )?work (?:at|for)) (.+)$/;
const relativeAffiliates=/^do any of your (?:family household|family or household|family|household) members (?:currently )?work as an? (.+) agent or as an? associate of \1 or one of its affiliate companies$/;
function relativesTarget(wording) {
  const related=relatedEmployee.exec(wording);
  return related?.[1]??related?.[2]??relativeEmployer.exec(wording)?.[1]??relativeAffiliates.exec(wording)?.[1];
}
const businessPartner=/\b(?:business partner of|(?:company|business|organization) (?:that does business|doing business) with) (.+)$/;
const conflictEmployer=/\bconflicts? of interest with (.+)$/;
const screeningPatterns={
  immigration:/^will you now or in the future require support or sponsorship for an immigration related employment benefit$/,
  diploma:/^(?:do you have|have you earned) (?:a )?(?:completed )?(?:high school diploma or (?:a |equivalent )?ged|ged or (?:a )?high school diploma)$/,
  prior:/^have you (?:ever |previously )?applied (?:for work |for (?:a|any) (?:job|position) )?(?:or (?:been )?employed (?:by|at) |(?:to|at|with) .+ or (?:worked for|been employed by) ).+$/,
  contractor:/^are you (?:an? )?(?:active |current |currently )?(?:contractor|temporary worker)(?: or (?:temp|temporary worker|contractor))? (?:currently working for .+ )?with an? active (?:lanid|company account)\b/,
  relatives:/^(?:do you (?:currently )?have (?:any )?(?:relatives?(?: or affiliates?)?|family members?) (?:that (?:are )?|who (?:are )?)?(?:working for|working at|employed by|employed at|employed with) .+|do any of your (?:family household|family or household|family|household) members (?:currently )?work\b.+)$/,
  businessInterest:/^(?:are you (?:an? )?(?:owner|investor)(?: or (?:an? )?investor)? (?:in|of)|(?:do you (?:have|hold)|i (?:have|hold)) (?:an? |any )?(?:ownership|financial|ownership or financial) (?:interest|stake) in) (?:an? |any )?(?:business partner of|(?:company|business|organization) (?:that does business|doing business) with) (?!.*\b(?:and do you|or are you|if yes|explain)\b).+$/,
  conflict:/^(?:(?:do you|i) have|are you aware of) (?:an? |any )?(?:actual or potential )?conflicts? of interest with (?!.*\b(?:and do you|or are you|if yes|explain)\b).+$/,
  relationships:/^(?:(?:to help us avoid conflicts? of interest\b.*\b)?please indicate if you have|do you have) (?:any )?relatives or significant relationships with (?:someone|anyone) currently (?:working at|employed by) (.+)$/,
  roleObligations:/^do you have any contractual or other obligations? that (?:will|would|could) (?:restrict or impair|prevent|limit) you from performing (?:this|the) (?:role|job|position)(?: at .+)?$/,
  futureAuthorization:/^(?:do|will|would) you (?:need|require) (?:work|employment) authori[sz]ation in the future$/,
  governmentEmployment:/^(?:are you (?:currently )?(?:serving or have you ever served as a|or have you ever been a|a current or former) government employee|have you (?:ever|previously) (?:worked for (?:the|a) government|been (?:a government employee|employed by (?:the|a) government)))$/,
  governmentUS:/^(?:are you (?:currently or have you ever been a|a current or former) (?:employee of the )?(?:u s|us|united states) government(?: employee)?|have you (?:ever|previously) (?:worked for|been employed by) the (?:u s|us|united states) government)$/,
  activeMilitary:/^are you (?:actively serving as a member of the|(?:currently|actively) serving in the) military (?:in )?(?:any country|worldwide)$/,
  debarment:/^have you (?:at any time|ever) been debarred or suspended from (?:participation in )?government contracting or (?:have you been notified that such action is pending|received notice that either action is pending)$/,
  clearance:/^(?:do you (?:currently )?(?:have|hold|possess) (?:an? |any )?(?:current |active |valid )?security clearance|is your security clearance (?:current|active|valid))$/,
  obligations:/^are you subject to any non competition or other contractual or legal obligation\b.*\b(?:perform|performing)\b|^are you (?:currently )?bound by a non compet(?:e|ition) agreement or any other agreement or clause that would restrict your ability to accept an employment offer from .+$|^do you have (?:a|any) non compet(?:e|ition) non solicitation or other obligations? that (?:would|could) limit your ability to (?:perform|accept) (?:this|the) (?:job|role|position)$/,
  priorRoles:/^if you (?:previously )?worked (?:for|at) .+ was it as (?:an? )?associate\b.*\bintern\b.*\bcontractor\b|^have you ever worked (?:for|at) .+ in the following capacity$/,
  essential:/^can you perform the essential (?:functions|duties) (?:of (?:this|the) (?:position|role|job)|outlined in (?:this|the) job description) with or without reasonable accommodations?$/,
  outside:/^do you (?:currently )?have an outside business or are you employed (?:with|by) another company that you intend to continue$/,
  noncompete:/^are you (?:currently )?subject to (?:an? |any )?agreements?(?: s)? with your (?:current or former )?employers?(?: s)? that contains? (?:any )?non compet(?:e|ition) provisions?$/,
  nonsolicit:/^(?:are you (?:currently )?subject to (?:any )?agreements?(?: s)? with your (?:current or former )?employers?(?: s)? that contain (?:any )?non solicitation provisions?|are you (?:currently )?(?:bound by|subject to) (?:an? |any )?non solicitation agreements?|do you have (?:an? |any )?non solicitation agreements?)$/,
  noncompeteOrNonsolicit:/^(?:are you (?:currently )?(?:bound by|subject to)|do you have|i am bound by) (?:an? |any )?(?:non compet(?:e|ition) or non solicitation|non solicitation or non compet(?:e|ition)) agreements?$/,
  board:/^are you (?:currently )?serving on the board or advisory board of any (?:private or public )?for profit (?:company|organization|institution)(?: organization or institution)?(?: paid or unpaid)?$/
};
const SPONSORSHIP_ASK=/(?:^|[.!?:]\s+)(?:understanding that,\s*)?((?:do|will) you (?:currently )?(?:require|need) [^?]*\bsponsor\w*\b[^?]*\?)(?=\s*(?:[*✱]|$))/gi;
function employerSponsorship(label) {
  const raw=String(label??'');
  const match=[...raw.matchAll(SPONSORSHIP_ASK)].at(-1);
  if(!match) return null;
  const title=questionText(match[1]);
  if(!/\b(?:work|employment) authori[sz]ation\b/.test(title)||
    /\b(?:(?:and|or) (?:are|can|do|will|would) you|explain|describe|without)\b/.test(title)) return null;
  const now=/\b(?:now|currently|at present)\b/.test(title), future=/\bin the future\b/.test(title);
  if(now===future) return null;
  const previous=raw.slice(0,match.index);
  return /\bas listed (?:above|in the (?:previous|prior) question)\b/.test(title)||
    /\b(?:stem opt|i 983|i 485|portability)\b/.test(normalized(previous))?(now?'sponsorshipNow':'sponsorshipFuture'):null;
}
const QUESTION_EXAMPLE=String.raw`\(\s*(?:e\.g\.|i\.e\.|for example\b|such as\b|including\b)(?:[^()]|\([^()]*\))*\)`;
const INLINE_EXAMPLES=new RegExp(QUESTION_EXAMPLE,'gi');
const TRAILING_EXAMPLES=new RegExp('\\?((?:\\s*'+QUESTION_EXAMPLE+'\\s*\\??)+)(?=\\s*(?:[*✱]*|\\(required\\))\\s*$)','i');
const multipleQuestions=title=>title.indexOf('?')!==title.lastIndexOf('?');
function questionParts(label) {
  const raw=String(label??'');
  // Keep the question mark that ends the prompt and discard punctuation belonging to its examples.
  const example=TRAILING_EXAMPLES.exec(raw);
  const text=example?raw.slice(0,example.index+1):raw;
  const end=text.indexOf('?');
  const details=text.slice(end+1).trim();
  if(end>=0&&(/^(?:f\s?or purposes of (?:the |this )|a relative\s*\/\s*affiliate is defined\b)/i.test(details)||
      /^click\s+(?:here|the link)\s+for (?:more information|details)\.?\s*[*✱]?$/i.test(details))) {
    return {title:text.slice(0,end+1).replace(INLINE_EXAMPLES,' '),details};
  }
  return {title:text.replace(INLINE_EXAMPLES,' '),details:example?.[1].trim()??'',example:!!example};
}
export function screeningQuestion(label) {
  const {title,details,example}=questionParts(questionPrompt(label));
  if(multipleQuestions(title)) return null;
  const compound=questionText(label);
  if(/^have you (?:ever|previously) (?:been an? (?:.+ employee|employee of .+)|worked for .+)\b/.test(compound)&&
    /\b(?:mergers? acquisitions?|predecessor(?:s| companies)?|joint ventures?)\b/.test(compound)&&!/\b(?:if yes|explain)\b/.test(compound))
    return {kind:'employmentHistory',...SCREENING.employmentHistory,details};
  if (title.includes('?')&&!/\?\s*(?:[*✱]|\(required\))?\s*$/i.test(title)) return null;
  const text=questionText(title);
  const kind=employerSponsorship(label)??employerSponsorship(title)??screeningTitles.get(text)??
    (relatedEmployee.test(text)?'relatives':Object.keys(screeningPatterns).find(key=>screeningPatterns[key].test(text)));
  if (kind==='relatives'&&/\b(?:if yes|if so|please|partner or company|competitors?)\b/.test(text)) return null;
  if (kind) return {kind,...SCREENING[kind],details};
  if (/\bsponsor\w*\b/.test(text)&&(!example||/^\(i\.e\.[^?]{1,100}\)$/i.test(details))&&
    /\b(?:opt|i 140|portability)\b/.test(normalized(details))) return {kind:'immigration',...SCREENING.immigration,details};
  return null;
}
const aliases=new Map(ANSWER_PRESETS.flatMap(preset=>(preset.aliases??[]).map(alias=>[questionText(alias),questionText(preset.question)])));
// Questions whose wording varies too much for aliases. "How did you hear about this position?", "Where did you
// first learn about us?"; "Please indicate your target salary range for this position.", "Desired compensation".
// A yes/no question about a stated range ("Is the salary range of $X–$Y OK?") or a salary history question is not one.
const HEARD=/^(?:please )?tell us (?:how|where) you (?:first )?(?:heard|learned) (?:about|of)(?: \S+){1,12}$|^(?:how|where) did you (?:(?:first|originally) )?(?:hear|learn|find out) (?:about|of)(?: \S+){1,6}$|^how did you find (?:us|this (?:job|role|position|opportunity))$|^(?:referral |application )?source$|^how did you hear$/;
const SALARY=/\b(?:salary|compensation|pay)\b/, SALARY_ASK=/\b(?:expect\w*|target|desired|requirements?|range|looking for|requested)\b/,
  SALARY_NOT=/^(?:are|do|does|is|will|would|can|have|has)\b|\b(?:current|currently|previous|prior|last|history|hourly|commission|equity|bonus|explain|why|if)\b/;
const EEO_ASK=/^(?:voluntary )?self identification of\b|^(?:please )?(?:select|indicate|choose|identify|specify|what|are|do|tell|how (?:would|do) you (?:describe|identify))\b/;
const QUALIFIED_DISABILITY=/^do you have a disability or chronic condition\b.*\bsubstantially limits?\b.*\bmajor life activities\b/;
const INTERVIEW_LANGUAGE=/^(?:if you (?:were to )?join us for a technical interview )?(?:what is your preferred (?:coding|programming) language (?:for (?:a |your )?(?:technical |coding )?interviews?|when answering (?:general )?coding questions)|which (?:coding|programming) language (?:would you prefer|do you prefer) (?:to use )?(?:for|in) (?:a |your )?(?:technical |coding )?interviews?)(?: you may interview in any of the \d+ (?:coding|programming) language options listed below)?$/;
const FULL_TIME_START=/^when (?:are you|(?:will|would) you be) available to (?:start|begin|work as) (?:working )?(?:a )?full time(?: permanent)?(?: work| employment| employee| position)?(?: full time means working \d+ hours per week while being based in .+ headquarters)?$/;
const LANGUAGE_KEY=questionText('What is your preferred programming language for technical interviews?');
const START_KEY=questionText('When are you available to start full-time work?');
const RACE_KEY=questionText('How would you identify your race?');
const GENDER_KEY=questionText('What is your gender?');
const EDUCATION_KEY=questionText('What is your highest completed level of education?');
const REFERRAL_NAME='Who referred you to this position?';
const EMPLOYMENT_HISTORY='Have you previously worked for this employer?';
const families=[
  [text=>HEARD.test(text),questionText('How did you hear about us?')],
  [text=>INTERVIEW_LANGUAGE.test(text),LANGUAGE_KEY],
  [text=>FULL_TIME_START.test(text),START_KEY],
  [text=>/^(?:what is your (?:earliest )?(?:available )?start date|when (?:can|could) you start (?:a new role|this (?:job|role|position))|when (?:are|would) you (?:be )?available to (?:start|begin))$/.test(text),START_KEY],
  [text=>/^(?:earliest (?:available )?start date|available start date|start date availability)$/.test(text),START_KEY],
  [text=>/^(?:open to relocation|willing(?:ness)? to relocat(?:e|ion)|relocation willingness)$/.test(text),questionText('Are you open to relocation?')],
  [text=>/^(?:(?:(?:are you|would you be) (?:open|willing) to|can you) relocate|would you consider relocating)(?: for this (?:role|job|position)| to the location where the (?:role|job|position) is based)?$/.test(text),questionText('Are you open to relocation?')],
  [text=>/^(?:(?:what is your )?current (?:work permit or visa|work visa|visa)(?: type| classification)|which (?:work visa|visa type) do you (?:currently )?hold|visa classification|type of (?:work visa|work permit) held)$/.test(text),questionText('United States: Work permit or visa type')],
  [text=>/^(?:what is the basis of your (?:current )?(?:u s |us )?work authori[sz]ation|(?:u s |us )work authorization basis)$/.test(text),questionText('United States: Authorization basis')],
  [text=>/^(?:please (?:select|indicate) your )?(?:lgbtq(?:ia)? status|lgbtq(?:ia)? self identification)$/.test(text),questionText('Do you identify as LGBTQ+?')],
  [text=>/^(?:how many )?years of (?:professional |work )?experience(?: do you have)?$/.test(text),questionText('Years of professional experience')],
  [text=>/^(?:what are your )?(?:preferred )?(?:gender )?pronouns(?: (?:she her hers|he him his|they them theirs|etc))*$/.test(text),questionText('What are your pronouns?')],
  [text=>/^(?:i identify my )?sexual orientation(?: as)?$/.test(text),questionText('How would you describe your sexual orientation? (Mark all that apply)')],
  [text=>/^(?:what is your )?(?:current )?(?:notice period|required notice period)(?: with your current employer)?$|^how much notice (?:do you need to give|is required)(?: (?:your|by your) current employer)?$/.test(text),questionText('What is your notice period?')],
  [text=>APP_TEXT_PROMPT.test(text),questionText(TEXT_UPDATES)],
  [text=>/^if you do not wish to receive text messages about this application select decline$/.test(text),questionText(TEXT_UPDATES)],
  [text=>/^(?:(?:if (?:you were )?referred )?who referred you(?: to .+)?|(?:if (?:you were )?referred )?(?:please )?(?:provide|enter|list) (?:the name of (?:the person|the employee|employee) who referred you|your referrer s name)|(?:employee )?referr(?:er|al) name|(?:the )?name of (?:the person|the employee|employee) who referred you)$/.test(text),questionText(REFERRAL_NAME)],
  [text=>/^(?:(?:are you (?:open|willing) to|would you be (?:open|willing) to|can you|i am willing to) travel(?: (?:for (?:work|business|this (?:role|job|position))|as needed))?|willingness to travel)$/.test(text),questionText('Are you willing to travel for work?')],
  [text=>/^(?:(?:are you|would you be) (?:open|willing|comfortable) (?:to|with) (?:work(?:ing)? )?|can you work |i am willing to work )a hybrid (?:schedule|work arrangement|work model)(?: for this (?:role|job|position))?$/.test(text),questionText('Are you willing to work a hybrid schedule?')],
  [text=>/^(?:have you (?:ever )?been convicted of (?:a|any) (?:crime|criminal offense)|do you have any criminal convictions|have you ever received a criminal conviction|i have (?:a|one or more) criminal convictions?)$/.test(text),questionText('Have you ever been convicted of a crime?')],
  [text=>/^(?:(?:what is your )?highest (?:completed )?(?:level of education|education level|degree)(?: (?:you have )?(?:completed|earned|attained))?|(?:what is )?the highest (?:level of education|degree) you have (?:completed|earned|attained)|level of education completed)$/.test(text),EDUCATION_KEY],
  [text=>/^(?:current (?:security )?clearance level|(?:what )?level of security clearance do you (?:currently )?hold|(?:what is your )?current level of security clearance)$/.test(text),questionText('What is your current security clearance level?')],
  [text=>SALARY.test(text)&&SALARY_ASK.test(text)&&!SALARY_NOT.test(text)&&text.split(' ').length<=24,questionText('What are your salary expectations?')],
  // Screening questions in the company's words ("Are you at least 18 years of age?", "Do you have any relatives employed by Brambles?").
  ...[[/^are you (?:(?:at least )?(?:18|eighteen)(?: years(?: of age| old)?)?(?: or older)?|over (?:the age of )?18)$/,AGE_18],
    [/^(?:(?:are you (?:willing|able) to|would you be willing to|will you|can you) (?:undergo|submit(?: to)?|complete|take|pass)|(?:do|will) you (?:authorize|consent to)) (?:an? )?(?:pre employment )?background (?:check|screening|investigation)(?: during the hiring process)?$/,'Are you willing to undergo a background check?'],
    [/^(?:(?:are you (?:willing|able) to|would you be willing to|will you|can you) (?:undergo|submit(?: to)?|complete|take)|will you consent to) (?:an? )?(?:pre employment )?drug (?:test|screen|screening)(?: during the hiring process)?$/,'Are you willing to take a drug test?'],
    [/^are you (?:currently )?bound by (?:a |any )?non compet(?:e|ition) agreements?$/,'Are you bound by a non-compete agreement?']]
    .map(([pattern,question])=>[text=>/^(?:are|do|have|will|would|can|is)\b/.test(text)&&pattern.test(text)&&text.split(' ').length<=24,questionText(question)]),
  [text=>/^(?:at (?:the )?time of (?:this |your )?application|when you apply) are you (?:at least )?(?:18|eighteen) years (?:of age|old)(?: or older)?$/.test(text),questionText(AGE_18)],
  [text=>/^i identify my (?:race ethnicity|race or ethnicity|race|ethnicity) as(?: please mark all that apply)?$/.test(text),RACE_KEY],
  [text=>/^(?:how (?:do|would) you (?:identify|describe) your (?:race|ethnicity|racial background)|which (?:race|ethnicity) (?:best|most closely) describes you)$/.test(text),RACE_KEY],
  [text=>/^please select the corresponding sex with which you identify government reporting uses terminology that references sex however what we re capturing relates to gender$/.test(text),GENDER_KEY],
  // Equal employment questions in a sentence ("Please select your veteran status.", "Please indicate if you are of Hispanic
  // or Latino descent.", "Please select the ethnicity which most accurately describes how you identify yourself.").
  ...[[/\bveterans?\b/,VETERAN_QUESTION],[/\bdisabilit(?:y|ies)\b/,'Do you have a disability?'],[/\b(?:hispanic|latin[oax])\b/,'Are you Hispanic or Latino?'],
    [/\b(?:race|racial|ethnicity|ethnic)\b/,RACE_KEY],[/\bgender\b/,'What is your gender?']]
    .map(([pattern,question])=>[text=>pattern.test(text)&&EEO_ASK.test(text)&&!QUALIFIED_DISABILITY.test(text)&&(text.split(' ').length<=16||/\bwith which you most closely identify$/.test(text))&&!/\b(?:if yes|if so|explain|why)\b/.test(text),questionText(question)])
];
const employerScreening=kind=>kind==='relatives'||kind==='relationships';
export const fieldQuestion = (value,job) => {
  const prompt=questionPrompt(value);
  const text=questionText(prompt);
  if (PROTECTED_VETERAN_QUESTION.test(text)) return VETERAN_KEY;
  const country=citizenshipCountry(text);
  if(country) return questionText(citizenQuestion(country));
  const screening=screeningQuestion(value);
  if(employerScreening(screening?.kind)) {
    const wording=questionText(questionParts(prompt).title);
    const target=screening.kind==='relatives'?relativesTarget(wording):screeningPatterns.relationships.exec(wording)?.[1];
    if(wording!==questionText(screening.question)&&!hiringEmployer(target,job)) return text;
  }
  if(screening) return questionText(screening.question);
  const {title}=questionParts(prompt);
  if(multipleQuestions(title)||title.includes('?')&&!/\?\s*[*✱]*$/.test(title)) return text;
  const wording=/\bas required\s*[?.!]*$/i.test(title)?questionText(title.replace(/\bas required\s*[?.!]*$/i,'as needed')):questionText(title);
  const employment=employmentQuestion(value);
  if(employment?.pastOnly) return hiringEmployer(employment.target,job)?questionText(EMPLOYMENT_HISTORY):text;
  return aliases.get(wording)??families.find(([test])=>test(wording)||test(shortPrompt(wording)))?.[1]??text;
};
export const HEARD_QUESTION=questionText('How did you hear about us?');
export const preferenceQuestion=label=>[LANGUAGE_KEY,START_KEY].includes(fieldQuestion(label));
export const startDateQuestion=label=>fieldQuestion(label)===START_KEY;
const transforms = {
  'given-name':'givenName','family-name':'familyName',name:'fullName',nickname:'preferredName',email:'email',tel:'phone',
  'tel-country-code':'phoneCountry','address-line1':'address1','street-address':'address1','address-line2':'address2',
  'address-level2':'city','address-level1':'region',country:'country','country-name':'country','postal-code':'postal',
  organization:'currentEmployer','organization-title':'currentTitle'
};
const profileLinkRules = [
  ['linkedin',/^(?:public )?linkedin(?: profile)?(?: url| link)?$/],
  ['github',/^github(?: profile)?(?: url| link)?$/],
  ['website',/^(?:personal )?(?:website|portfolio)(?: link| url)?$|^(?:a )?link (?:we should look at|you d like to share) (?:github|portfolio|papers|linkedin)\b.*\bportfolio\b/]
];
const rules = [
  ['givenName',/^(?:legal )?(?:first|given|forename) name$|^(?:first|firstname|forename)$/],
  ['familyName',/^(?:legal )?(?:last|family|sur) name$|^surname$|^last$|^lastname$/],
  ['preferredName',/^(?:preferred|chosen|display) (?:(?:first|given) )?name$|^name you go by$|^what name should we call you$/],
  ['fullName',/^(?:legal (?:full )?|full (?:legal )?|applicant |your )?name$|^fullname$|^(?:your )?first and last name$/],
  ['email',/^(?:(?:primary|contact|personal|login|confirm(?: your)?|re enter) )?e ?mail(?: address)?(?: personal)?$|^where can we email you$/],
  ['phoneCountry',/^(?:phone |telephone |mobile )?country(?: region| territory)? (?:diall?ing |calling |phone )?code$|^(?:international )?(?:diall?ing|calling) code$/],
  ['phoneType',/^(?:phone )?(?:device |number )?type$|^phone device type$|^type of phone(?: number)?$/],
  ['phone',/^(?:(?:primary|contact|mobile|home|cell|daytime) )?(?:phone|telephone|mobile|cell)(?: number)?$|^(?:best )?contact number$|^(?:what is )?(?:the |your )?best (?:phone|telephone|contact) number(?: to reach you(?: at)?)?$/],
  ['address2',/^(?:(?:street |home |mailing )?address (?:line )?2|apt(?: suite)?|apartment(?: or suite)?|suite)(?: number)?$/],
  ['address1',/^(?:(?:street |home |mailing )?address(?: (?:line )?1)?|street)$/],
  ['city',/^(?:home |current )?(?:city|town|municipality|town (?:or )?city|city (?:or )?town)$/],
  ['region',/^(?:home |current )?(?:state|province|region|state (?:or )?(?:province(?: region)?|region)|territory)(?: (?:abbreviation|code|2 letter|two letter)(?: code| abbreviation)?)?$/],
  ['postal',/^(?:zip|zip postal|postal zip|postal|post) code$|^(?:zip|postal|postcode|zip postal|postal zip)$/],
  ['country',/^(?:current |home )?country(?: (?:of )?residence| region| territory)?$/],
  ...profileLinkRules,
  ['currentEmployer',/^(?:current employer|current company|company name|employer name)$/],
  ['currentLocation',/^(?:your )?(?:current )?location(?: city)?$|^where are you (?:currently )?(?:located|based)(?: city state)?$|^where do you (?:currently )?live$|^where do you plan on working from(?: for payroll tax purposes)?$|^from where do you intend to work$|^current city and state of residence$/],
  ['summary',/^(?:professional (?:summary|bio)|career summary|summary of qualifications)$/],
  ['currentTitle',/^(?:current title|current job title|current position|job title)$/]
];
const profileLinkHint=/\(\s*(?:(?:e\.g\.\s*)?https?:\/\/[^\s()]+|url|optional)\s*\)/gi;
const profileFieldPrompt=text=>shortPrompt(text).replace(/^(?:(?:a|the) )?(?:link|url) (?:to|for) (?:your )?/,'');
const requestedAddress=label=>/^(?:what is your )?full street address street city state zip$/.test(questionText(label));
const legalAddress=label=>questionText(label)==='legal address';
const cityAndRegion=label=>/^current city and state of residence$/.test(questionText(label));
const cityAndStateCode=label=>/^where are you (?:currently )?(?:located|based) city state$/.test(questionText(label));
export function fieldKey(field) {
  const name = fieldQuestion(field.label);
  const identifiers = normalized(String(field.name ?? '').replace(/([a-z])([A-Z])/g,'$1 $2'));
  if(field.oracleAddress) {
    if(field.name==='addressLine1') return 'address1';
    if(field.name==='addressLine2') return 'address2';
    if(name==='county') return 'county';
  }
  // The internal name speaks only when the page shows no words ("resumator-eeoc_disability_signature-value" is a Name box).
  const said=name && field.type!=='checkbox' ? name : name+' '+identifiers;
  if (criticalField(said) || consentField(said) || field.type==='password') return null;
  if (field.type === 'file') {
    if (field.oracleResume||!field.oracleResumeSlot&&/\b(?:resume|curriculum vitae|cv)\b/.test((name+' '+identifiers).normalize('NFD').replace(/\p{M}/gu,''))) return 'resume';
    if (/\bcover letter\b/.test(name+' '+identifiers)) return 'cover';
    if (field.workdayResumeAttachment) return 'resume';
    return null;
  }
  if (field.type==='textarea' && /^cover letter(?: text)?$/.test(name)) return 'coverText';
  if (field.group) return null;
  if (['text','textarea'].includes(field.type) && (requestedAddress(field.label)||legalAddress(field.label))) return 'address1';
  if (field.type==='textarea' && /^(?:do you have an active github profile link it below|please provide your github profile url if available)$/.test(name)) return 'github';
  if (['text','url','textarea'].includes(field.type) && /^please provide your linkedin profile url if available$/.test(name)) return 'linkedin';
  if (field.phoneCountry) return 'phoneCountry';
  if (['text','textarea','select','skill-picker'].includes(field.type) && /^(?:add |search for )?skills$/.test(shortPrompt(name))) return 'skills';
  const direct=profileFieldPrompt(name);
  const exact=rules.find(([,r])=>r.test(name)||r.test(direct))?.[0];
  if (exact) return exact;
  if (['text','url','textarea'].includes(field.type)) {
    const label=String(field.label??'');
    const withoutHint=label.replace(profileLinkHint,' ');
    if (label!==withoutHint) {
      const link=profileFieldPrompt(questionText(withoutHint));
      const key=profileLinkRules.find(([,pattern])=>pattern.test(link))?.[0];
      if (key) return key;
    }
  }
  if(field.workday&&identifiers==='country region'&&/^(?:state|province|region|territory)(?: (?:state|province|region|territory))*$/.test(name)) return 'region';
  const hasLabel=name && name!==identifiers && field.labelSource!=='identifier';
  const inferred=field.autocomplete && transforms[field.autocomplete];
  if (inferred && (!hasLabel || /^(?:your identity|your information|email|phone)$/.test(name))) return inferred;
  if (hasLabel) return null;
  if (field.type==='email') return 'email';
  if (field.type==='tel') return 'phone';
  return rules.find(([,r])=>r.test(identifiers))?.[0] ?? null;
}

export const registrationEmailField=field=>['text','email'].includes(field.type)&&fieldKey(field)==='email';

// Older learned answers lacked application provenance. Keep clearly contextual records readable in Tracker.
export function applicationOnlyAnswer(label) {
  const key=questionText(label);
  return /^why\b/.test(key)||/^excited to work (?:in person|on ?site)\b/.test(key)||
    !!employmentQuestion(label)||
    fieldQuestion(label)===questionText(REFERRAL_NAME)||
    ['relatives','relationships','employmentHistory','roleObligations','futureAuthorization','businessInterest','conflict'].includes(screeningQuestion(label)?.kind)||
    /\bsecurity clearance\b.*\bpolygraph\b/.test(key)||
    !/[?]/.test(String(label))&&/^(?:[\p{L}\p{N}]+ ){1,6}(?:inc|incorporated|corp|corporation|llc|ltd|limited|gmbh|plc)$/u.test(key);
}

export function learnedAnswerTarget(row,job,answers) {
  const label=row.question;
  const field={...row,label,type:row.type??'select'};
  if(workdayConsent(field,job)&&!notificationPreference(field)) {
    if(field.type!=='checkbox'&&!binaryField(field)) return null;
    return field.type!=='checkbox'&&job.company?{question:label,scope:'company',context:job.company}:
      job.id?{question:label,scope:'role',context:job.id}:null;
  }
  if(retiredWorkAnswer(label)||fieldKey(field)||consentField(label)&&!notificationPreference(field)&&!messagingField(field)) return null;
  if(employmentQuestion(label)?.pastOnly&&job.company) return {question:label,scope:'company',context:job.company};
  if(employmentQuestion(label)) return null;
  const preset=screeningPreset(field,job,answers);
  if(preset) return {question:preset.question,scope:preset.scope,context:preset.scope==='company'?job.company:preset.scope==='role'?job.id:''};
  const work=workQuestion(label,job);
  const key=fieldQuestion(label);
  if(work?.intent==='citizen'&&citizenshipCountries(answers)) return job.id?{question:label,scope:'role',context:job.id}:null;
  if(work?.question||key!==HEARD_QUESTION&&!preferenceQuestion(label)&&ANSWER_PRESETS.some(preset=>fieldQuestion(preset.question)===key)) {
    return {question:work?.question??label,scope:'global',context:''};
  }
  if(workdayAnswerChoice(field,job)&&job.company&&!applicationOnlyAnswer(label)&&!preferenceQuestion(label)&&key!==HEARD_QUESTION) {
    if(row.scope==='global') return {question:label,scope:'global',context:''};
    if(row.scope==='role'&&job.id) return {question:label,scope:'role',context:job.id};
    return {question:label,scope:'company',context:job.company};
  }
  return job.id?{question:label,scope:'role',context:job.id}:null;
}

const SCHOOL=/^(?:school|university|college|institution|school or university|college (?:or )?university)(?: name)?$/;
const DEGREE=/^(?:degree|degree earned|type of degree|degree type|highest degree|level of education|education level|what is your highest completed level of education)$/;
const SCHOOL_QUESTION=/^what (?:college(?: university| or university)?|university|school) did you attend$/;
const HIGHEST_DEGREE=/^(?:what is (?:your|the) )?highest (?:level of education|education level|degree)(?: (?:you have )?(?:completed|earned|attained))?(?: do not include degrees that are in progress or with a future graduation date)?$/;
const STUDY=/^(?:field of study|major|discipline|area of study|concentration|major field of study)$/;
// A follow-up asked after choosing "Other" for a school that is not in the form's list.
const OTHER_SCHOOL=/^(?:other school|other university|other institution|school name if other|if other.*|please specify.*|school not listed|name of (?:your )?(?:school|university)|enter (?:your )?school(?: name)?)$/;
const EDUCATION_LABEL=/^(?:school|university|college|institution|school or university|college university|school name|university name|other school|other university|school name if other|school not listed|name of (?:your )?(?:school|university)|degree|degree type|highest degree|level of education|major|field of study|discipline|area of study|concentration|gpa|cumulative gpa|(?:expected )?graduation(?: date| month| day| year)?)$/;
// Forms without repeated rows (e.g. Greenhouse) ask about one school: use the first education entry.
export const educationField = (field,otherSchool=false) => !field.group && (profileEducation(field) ||
  otherSchool && ['text','textarea'].includes(field.type) && /^(?:if other.*|please specify.*|other|specify)$/.test(fieldQuestion(field.label))) ? {...field,group:{kind:'education',index:0}} : field;
const profileEducation = field => {
  const label=shortPrompt(fieldQuestion(field.label));
  return field.type!=='file'&&(EDUCATION_LABEL.test(label)||SCHOOL.test(label)||DEGREE.test(label)||STUDY.test(label)||SCHOOL_QUESTION.test(label));
};
const highestCompletedDegree=education=>(education??[]).reduce((best,row)=>{
  if(row.current||row.end&&Date.parse(row.end)>Date.now()) return best;
  const key=degreeChoice(row.degree);
  const rank=/^(?:doctor|juris doctor)\b/.test(key)?5:/^master\b/.test(key)?4:/^bachelor\b/.test(key)?3:
    /^associate\b/.test(key)?2:/^(?:high school|ged|secondary school)\b/.test(key)?1:0;
  return rank>(best?.rank??0)?{rank,degree:row.degree}:best;
},null)?.degree;
export function workdayLinkKey(field) {
  if (!['text','url'].includes(field.type)) return null;
  const label=fieldQuestion(field.label);
  if (/^linkedin(?: profile)?(?: url| link)?$/.test(label)) return 'linkedin';
  if (/^(?:url|website(?: url)?|link)$/.test(label)) return field.group?.kind==='linkedin'?'linkedin':'website';
  return null;
}
export const workdayDegreeField=field=>field.group?.kind==='education'&&DEGREE.test(fieldQuestion(field.label));
export const workdayStudyField=field=>field.group?.kind==='education'&&STUDY.test(fieldQuestion(field.label));
export const workdaySchoolField=field=>[SCHOOL,SCHOOL_QUESTION].some(pattern=>pattern.test(shortPrompt(fieldQuestion(field.label))));
export function workdaySchoolQueries(value) {
  const spaced=trim(value.replace(/[\p{Pd}−,]/gu,' '));
  const distinctive=spaced.split(' ').filter(word=>!/^(?:the|of|at|university|college|school|institution|institute)$/i.test(word)).join(' ');
  return distinctValues([value,spaced,distinctive]);
}
function rowValue(field, profile) {
  if (!field.group) return null;
  const rows = field.group.kind === 'education' ? profile.education : profile.experience;
  const row = rows?.[field.group.position??field.group.index];
  if (!row) return null;
  const label = shortPrompt(fieldQuestion(field.label));
  const raw = fieldQuestion(String(field.name ?? '').replace(/([a-z])([A-Z])/g,'$1 $2'));
  const keys = {
    education:[['school',SCHOOL],['school',SCHOOL_QUESTION],['school',OTHER_SCHOOL],['degree',DEGREE],
      ['field',STUDY],['gpa',/^(?:gpa|cumulative gpa|overall gpa|overall result gpa)$/]],
    experience:[['employer',/^(?:employer|company|organization)(?: name)?$/],['title',/^(?:job title|position|role|title)$/],['location',/^(?:(?:job|work) )?location$/],['description',/^(?:description|responsibilities|role description)$/]]
  };
  const currentLabel=field.group.kind==='education'
    ? /^(?:i )?(?:currently study here|am currently studying here|am currently enrolled)(?: at this (?:school|university|college))?$/
    : /^(?:i )?(?:am )?currently (?:work|working) (?:here|in this role|at this company)$|^current (?:job|role|position)$/;
  if(field.type==='checkbox') return row.current===true&&currentLabel.test(label)?'true':null;
  const time = experienceDateKey(label) ?? experienceDateKey(raw);
  if(time==='end' && row.current===true) return null;
  if (time && row[time]) {
    if (field.type==='month') return row[time].slice(0,7);
    if (field.type==='date' && /^\d{4,}-\d{2}$/.test(row[time])) return null;
    if (label.includes('month')) return row[time].slice(5,7);
    if (/\bday\b/.test(label)) return row[time].slice(8,10);
    if (label.includes('year')) return row[time].slice(0,4);
    return row[time];
  }
  const key = keys[field.group.kind]?.find(([,pattern])=>pattern.test(label)||pattern.test(raw))?.[0];
  return key ? row[key] : null;
}
export function experienceDateKey(label) {
  label=label.replace(/^(?:employment|job|education) /,'');
  if (/^(?:start (?:date(?: (?:month|day|year))?|month|day|year)|from(?: date| month| day| year)?)$/.test(label)) return 'start';
  if (/^(?:end (?:date(?: (?:month|day|year))?|month|day|year)|to(?: actual or expected)?(?: date| month| day| year)?|(?:expected )?graduation(?: date| month| day| year)?)$/.test(label)) return 'end';
  return null;
}
// Normalize work eligibility questions so each wording can use the saved US answer.
const US='United States';
export const authorizationQuestion=country=>'Are you legally authorized to work in '+inCountry(country)+'?';
export function sponsorshipQuestion(country,timing) {
  const place=inCountry(country);
  if(timing==='now') return 'Do you currently require employer sponsorship in '+place+'?';
  if(timing==='future') return 'Will you require employer sponsorship in '+place+' in the future?';
  return 'Will you now or in the future require employer sponsorship in '+place+'?';
}
export const citizenQuestion=country=>'Are you a citizen of '+inCountry(country)+'?';
const CITIZENSHIPS_KEY=questionText(CITIZENSHIPS);
const NATIONALITIES=new Map(Object.entries({american:'United States',british:'United Kingdom',australian:'Australia',
  canadian:'Canada',singaporean:'Singapore',indian:'India',chinese:'China',french:'France',german:'Germany',
  japanese:'Japan',mexican:'Mexico',dutch:'Netherlands',irish:'Ireland',spanish:'Spain',brazilian:'Brazil',
  'new zealander':'New Zealand','south african':'South Africa','south korean':'South Korea'}));
const MULTIPLE_CITIZENSHIPS=/^(?:do you (?:have|hold) (?:citizenship|nationality)(?: or (?:nationality|citizenship))? (?:in|of) more than one country|do you (?:have|hold) (?:dual|multiple) (?:citizenships?|nationalities)|are you a dual citizen)$/;
function citizenshipCountry(text) {
  const part=/^are you (?:an? )?(?:(.+) citizen|(?:citizen|national) of (?:the )?(.+))$/.exec(text);
  const country=/^do you (?:hold|have) (.+) citizenship$/.exec(text)?.[1];
  const name=part?.[1]??part?.[2]??country;
  return name?(countryName(name)??NATIONALITIES.get(name)??null):null;
}
export function citizenshipCountries(answers) {
  const answer=answerFor({},CITIZENSHIPS_KEY,answers,{});
  if(!answer||answer.scope!=='global') return null;
  const parts=String(answer.value).split(/\s*,\s*/).map(countryName);
  return parts.every(Boolean)?[...new Set(parts)]:null;
}
export function legacyCitizenshipCountry(answer) {
  return answer.verified&&answer.scope==='global'?citizenshipCountry(questionText(answer.questionKey)):null;
}
const RETIRED_WORK_COUNTRIES=/^(?:countries where you want to work|in which countries would you like to work|which countries do you want to work in)$/;
const SPONSORSHIP_INTENT=/\bsponsor|\b(?:employment|work) visa\b|\bimmigration (?:case|support|petition)\b/;
const AUTHORIZATION_INTENT=/\b(?:authori[sz]ed|authori[sz]ation|eligible|permitted|right|permission) to work\b|\b(?:work|employment) (?:authori[sz]ation|eligibility)\b|\bwork legally\b|\blegally (?:authori[sz]ed|permitted|eligible)\b/;
const INTENTS=[
  ['sponsorship',SPONSORSHIP_INTENT],['authorization',AUTHORIZATION_INTENT],
  ['citizen',/\b(?:citizens?|citizenship|national of)\b/],
  ['located',/^(?:are|do) you (?:currently )?(?:located|based|living|live|reside|residing) in\b/]
];
const ASKS_YES_NO=/^(?:are|do|will|would|have|can|is|does)\b/;
const ORACLE_SPONSORSHIP_SECTION=/^work authorization u s part ii will you now or in the future require sponsorship for employment visa status\b/;
const REQUIRES_WORK_AUTHORIZATION=/^(?:will|do) you (?:require|need) (?:any kind of )?work authori[sz]ation(?: of any kind)?(?: (?:to work )?in (?:the )?(.+))?$/;
// "sponsorship from Odyssey for work authorization": the work authorization is what the sponsorship is for.
const SPONSORED_STATUS=/\bsponsor\w*\b[^?.]{0,60}?\b(?:for|of|to (?:obtain|maintain|continue(?: or extend)?|extend))\s+(?:(?:your|a)\s+)?(?:current\s+)?(?:work|employment)\s+(?:authori[sz]ation|status|visa)\b|\b(?:work|employment) authori[sz]ation sponsorship\b/;
const COMPOUND=/\b(?:not|without|explain|describe|if yes|if so|other than|relocat\w*|willing)\b/;
// Keep legacy answers in backups while removing them from profile display and form filling.
export function retiredWorkAnswer(label) {
  const text=questionText(label);
  return RETIRED_WORK_COUNTRIES.test(text)||
    (SPONSORSHIP_INTENT.test(text)||AUTHORIZATION_INTENT.test(text)||/\b(?:authorization basis|work permit|visa (?:status|type))\b/.test(text))&&
    countriesIn(text).some(country=>country!==US);
}
export function workQuestion(label,job) {
  if(retiredWorkAnswer(label)) return null;
  if(['immigration','sponsorshipNow','sponsorshipFuture'].includes(screeningQuestion(label)?.kind)) return null;
  const prompt=questionPrompt(label).replace(/\?\s*note:\s*(?:respond yes only if your work authorization is effective as of the date you complete this questionnaire|individuals with work authorization issued pursuant to their student visa)\b[\s\S]*$/i,'?');
  const {title}=questionParts(prompt);
  if(multipleQuestions(title)) return null;
  if(ORACLE_SPONSORSHIP_SECTION.test(questionText(title))) return null;
  const wording=questionText(title.replace(/^[^:?]{1,40}:\s*/,''));
  const negative=/^(?:(?:will|would|do) you (?:currently )?)not (?=(?:require|need)\b)/.test(wording);
  const text=negative?wording.replace(' not ',' '):wording;
  const unqualified=text.replace(/ without restrictions?$/,'');
  const statement=/^i (?:am (?:currently |legally )?authori[sz]ed to work|(?:currently )?(?:need|require) (?:employer |visa )?sponsorship)\b/.test(text);
  if(!ASKS_YES_NO.test(text)&&!statement||COMPOUND.test(unqualified)||
    /\b(?:(?:18|eighteen) (?:years?|or older)|legal (?:working |minimum )?age)\b/.test(text)) return null;
  // Documentation is a separate confirmation, and immigration filings include more than employer sponsorship.
  if(/\b(?:provide documentation|(?:any )?immigration filing)\b/.test(text)) return null;
  const employerSupport=/^will you require employer support to obtain or maintain authori[sz]ation to work in that country(?: e g work permit)?$/.test(text);
  const requiresAuthorization=REQUIRES_WORK_AUTHORIZATION.exec(questionText(prompt));
  const requiresSponsorship=requiresAuthorization&&(!requiresAuthorization[1]||countryName(requiresAuthorization[1])===US);
  let intents=employerSupport||requiresSponsorship?['sponsorship']:INTENTS.filter(([,pattern])=>pattern.test(text)).map(([intent])=>intent);
  if(intents.includes('sponsorship')&&SPONSORED_STATUS.test(text)&&!AUTHORIZATION_INTENT.test(text.replace(SPONSORED_STATUS,'')))
    intents=intents.filter(intent=>intent!=='authorization');
  if(intents.length!==1||intents[0]!=='authorization'&&text!==unqualified) return null;
  if(negative&&intents[0]!=='sponsorship') return null;
  if(intents[0]==='citizen') {
    const country=citizenshipCountry(text);
    return country?{intent:'citizen',country,question:citizenQuestion(country)}:null;
  }
  if(intents[0]==='authorization'&&/\b(?:in the future|will you (?:need|require)|do you (?:need|require))\b/.test(text)) return null;
  const named=countriesIn(text);
  if(named.length>1) return null;
  if(!named.length&&job?.provider==='workday') {
    const status=usStatus(job);
    if(status==='non-us'||job.countries?.some(country=>country!==US)||
      status==='unknown'&&/\b(?:the country (?:in which|where)|this country)\b/.test(text)) return null;
  }
  // The profile knows the user's country, not how near they are to a city or region: "Are you located in London?" or
  // "in the Bay Area" is left to the user, never answered from the country.
  if(intents[0]==='located') {
    const place=/ in (?:the )?(.+)$/.exec(text)?.[1]??'';
    if(!countryName(place)&&!/^(?:(?:this|that|same) )?country\b/.test(place)) return null;
  }
  const country=named[0] ?? (intents[0]==='located'&&usStatus(job)!=='us'?null:US);
  if(!country) return null;
  if(intents[0]==='sponsorship') {
    const now=/\b(?:now|currently|at present)\b/.test(text)||/\bdo you (?:need|require) or will you\b/.test(text);
    const future=/\bin the future\b/.test(text);
    const timing=now===future?undefined:now?'now':'future';
    return {intent:'sponsorship',country,question:sponsorshipQuestion(country,timing),timing,...(negative?{negative}: {})};
  }
  const question=intents[0]==='authorization'?authorizationQuestion(country):undefined;
  return {intent:intents[0],country,question};
}
// A question about working without sponsorship combines both saved US answers.
export function unsponsoredRight(label,job,answers=[]) {
  const {title}=questionParts(label);
  if(multipleQuestions(title)||retiredWorkAnswer(label)) return null;
  const text=questionText(title);
  if(!ASKS_YES_NO.test(text)||!/\b(?:right|authori[sz]ed|eligible|permitted|entitled) to work\b/.test(text)||!/\bwithout\b.*\bsponsor/.test(text)) return null;
  const authorized=savedAnswer(answers,authorizationQuestion(US));
  const sponsorship=sponsorshipStatus(US,answers,job).now;
  return /^no$/i.test(authorized??'')||/^yes$/i.test(sponsorship??'')?'No':/^yes$/i.test(authorized??'')&&/^no$/i.test(sponsorship??'')?'Yes':null;
}
// The saved question a form question stands for on this job.
export function jobQuestion(label,job) {
  const work=workQuestion(label,job);
  return work?.question?questionText(work.question):fieldQuestion(label,job);
}
export const canonicalAnswerKey=(question,questionKey)=>jobQuestion(question||questionKey);
const KNOWN_ANSWER_KEYS=new Set([
  ...ANSWER_PRESETS.map(preset=>questionText(preset.question)),
  ...Object.values(SCREENING).map(rule=>questionText(rule.question)),
  ...[REFERRAL_NAME,EMPLOYMENT_HISTORY].map(questionText)
]);
export function knownAnswerKey(question,job) {
  const work=workQuestion(question);
  if(work?.question) return questionText(work.question);
  const key=fieldQuestion(question,job);
  return KNOWN_ANSWER_KEYS.has(key)?key:null;
}
const employerAnswerKeys=new Set([EMPLOYMENT_HISTORY,SCREENING.relatives.question,SCREENING.relationships.question].map(questionText));
export function savedFieldQuestion(answer,job) {
  const key=fieldQuestion(answer.questionKey,job);
  // Older answers may have stored the generic key even when their question names another company.
  return employerAnswerKeys.has(key)&&answer.question?fieldQuestion(answer.question,job):key;
}
const US_WORK_KEYS=new Set([authorizationQuestion(US),...[undefined,'now','future'].map(timing=>sponsorshipQuestion(US,timing))]
  .map(questionText));
// Pick a preferred city first, then narrow to US offices when a single city did not decide it.
const OFFICE_WORDS=/\b(?:office|location|hub|site|city)\b/;
const OFFICE_ASK=/\b(?:applying (?:for|to)|apply (?:for|to)|which|select|choose|preferred|prefer|interested in|like to work|work (?:from|out of|in))\b/;
const NOT_A_PLACE=/^(?:remote|other|any|no preference|flexible|open to any|anywhere)$/;
export function officeChoice(field,{preferences={}}={}) {
  if(!['radio','select'].includes(field.type)||(field.options?.length??0)<2) return null;
  const text=questionText(field.label);
  if(!OFFICE_WORDS.test(text)||!OFFICE_ASK.test(text)||/\b(?:current(?:ly)?|live|reside|where are you)\b/.test(text)) return null;
  const options=field.options.filter(option=>!NOT_A_PLACE.test(normalized(option)));
  const places=options.map(option=>({option,status:usPlace(option)}));
  if(places.length<2||places.some(place=>place.status==='unknown')) return null;
  const cities=(preferences.locations??[]).map(value=>normalized(String(value).split(',')[0])).filter(Boolean);
  const byCity=places.filter(place=>cities.some(city=>(' '+normalized(place.option)+' ').includes(' '+city+' ')));
  const pool=byCity.length===1?byCity:(byCity.length?byCity:places).filter(place=>place.status==='us');
  return pool.length===1?{value:pool[0].option,countries:pool[0].status==='us'?[US]:[]}:{matches:pool.map(place=>place.option)};
}
// Office attendance and relocation: "a minimum 3 days per week in the office. Are you able to ...?", "in-person 25% of
// the time", "fully on-site". The days a question asks for are compared with the days the user can come in.
const ASKS_ABLE=/\b(?:are you (?:able|open|willing|comfortable|ok|okay)|can you|will you be able|would you (?:be (?:able|open|willing|comfortable)|consider)|do you agree|does this work|is this ok)\b/;
// "Are you currently located near or willing to relocate near the stated office location?": either one is enough.
const NEARBY=/^(?:are|do) you (?:currently )?(?:located|based|living|live|reside|residing) (?:in|near|close to|within)\b.*\bor (?:are you )?(?:willing|open|able) to relocat/;
const WORD_NUMBERS={one:1,two:2,three:3,four:4,five:5};
function officeDaysAsked(raw) {
  const text=String(raw??'').toLowerCase();
  const days=/\b([1-5]|one|two|three|four|five)\s*(?:\+\s*)?(?:days?|x)\s*(?:(?:per|a|each|every|\/)\s*week|weekly)/.exec(text);
  if(days) return WORD_NUMBERS[days[1]]??Number(days[1]);
  const share=/\b(\d{1,3})\s*(?:%|percent)/.exec(text);
  if(share&&Number(share[1])<=100) return Math.max(1,Math.ceil(Number(share[1])*5/100));
  if(/\bfully (?:on[- ]?site|in (?:the )?office|in[- ]person)\b|\bfull[ -]time (?:on[- ]?site|in (?:the )?office)\b/.test(text)) return 5;
  const weekdays=text.match(/\b(?:mon|tues|wednes|thurs|fri)days?\b/g);
  return weekdays?.length?new Set(weekdays).size:null;
}
export function workplaceQuestion(label) {
  const raw=questionPrompt(label), text=questionText(raw);
  if(fieldQuestion(label)===questionText('Are you open to relocation?')) return {intent:'relocation'};
  if(NEARBY.test(text)) return {intent:'nearby'};
  if(!ASKS_ABLE.test(text)&&!/^are you excited to work (?:in (?:the )?office|on ?site|in person)\b/.test(text)) return null;
  if(/\b(?:office|on ?site|onsite|in person|hybrid)\b/.test(text)) {
    // "This role is not remote. Are you comfortable with this role being onsite?" names no days: every day.
    const days=officeDaysAsked(raw) ?? (/\bhybrid\b/.test(text)?null:5);
    return days?{intent:'office',days}:null;
  }
  if(/\brelocat/.test(text)&&!/\b(?:currently|based in|located in|live in|at your own expense)\b/.test(text)) return {intent:'relocation'};
  return null;
}
const savedAnswer=(answers,question)=>{
  const key=questionText(question);
  return answers.find(row=>row.verified&&row.scope==='global'&&(fieldQuestion(row.questionKey)===key||
    US_WORK_KEYS.has(key)&&canonicalAnswerKey(row.question,row.questionKey)===key))?.value;
};
// Days a week the user can be in the office: their answer, else none when they only want remote work.
export function officeDaysAllowed(answers=[],preferences={}) {
  const value=savedAnswer(answers,'How many days a week can you work in the office?');
  if(value) return /^remote/i.test(value)?0:parseInt(value,10);
  // Explicit on-site and remote-only preferences can answer the endpoints. Hybrid does not specify a day count.
  const modes=(preferences.workMode??[]).map(mode=>normalized(mode).replace(/\s/g,''));
  return modes.includes('onsite')?5:modes.length===1&&modes[0]==='remote'?0:null;
}
// Text message (SMS, WhatsApp) opt-ins are the one consent the user may preset: the choices themselves must be about
// text messages, and a lone checkbox must not also accept terms or policies.
const MESSAGING=/\b(?:sms|text messages?|texting|whatsapp)\b/;
const OTHER_CONSENT=/\b(?:terms|privacy|arbitration|agreement|certif\w*|policy|marketing|promotions?|newsletter)\b/;
const APP_TEXT_PROMPT=/^(?:(?:do you (?:agree|consent|opt in)|would you like) to receive|may we send you|(?:please )?(?:indicate|select) (?:your )?preference (?:for|to receive)|i (?:agree|consent|opt in) to receive) (?:recruiting )?(?:sms(?: updates)?|text messages?|text updates) (?:about|regarding|for) (?:your|this) applications?$/;
export function messagingField(field) {
  const label=normalized(field.label);
  if(field.type==='checkbox') return MESSAGING.test(label)&&!OTHER_CONSENT.test(label);
  if(!['radio','select','combobox'].includes(field.type)) return false;
  if(field.options?.length) return ['Yes','No'].every(value=>pickMessagingOption(field.options,value)>=0)||
    APP_TEXT_PROMPT.test(questionText(questionPrompt(field.label)))&&['Yes','No'].every(value=>pickBinaryOption(field.options,value)>=0);
  return MESSAGING.test(label)&&/\b(?:application|recruiter|recruiting|role)\b/.test(label)&&!OTHER_CONSENT.test(label);
}
export function pickMessagingOption(options,value) {
  const wanted=normalized(value);
  if(!['yes','no'].includes(wanted)) return -1;
  const choices=options.map(normalized);
  const optionKind=text=>{
    if(!MESSAGING.test(text)||OTHER_CONSENT.test(text)) return null;
    if(/^(?:no)\b|\b(?:do not|don t|decline|opt out)\b/.test(text)) return 'no';
    return /^(?:yes)\b|\b(?:accept|allow|agree|consent|opt in|would like|wish to receive)\b/.test(text)?'yes':null;
  };
  const available=choices.flatMap((text,index)=>/^(?:select|choose|please select|pick)(?: one| an option)?$/.test(text)?[]:[{index,kind:optionKind(text)}]);
  if(available.length!==2||!available.some(option=>option.kind==='yes')||!available.some(option=>option.kind==='no')) return -1;
  return available.find(option=>option.kind===wanted).index;
}
// The application's Source as an answer to "How did you hear about us?": the channel's own option ("LinkedIn"), else the
// kind of channel it is ("Job Board", "Company Website", "Employee Referral", "Search Engine"). Any other site the job was
// found on (a list's publisher such as SpeedyApply or a GitHub list owner) is a job board. Email, Other, a bare referring
// host and an empty Source are left.
const SOURCE_KINDS={referral:['Employee referral','Referral'],site:['Company website','Careers website','Careers page','Careers site','Company site','Website'],
  search:['Search engine','Internet search','Google'],
  board:['Job board','Online job board','Job boards','Job site','Job sites','Job posting site']};
const WORKDAY_SOURCE_CATEGORIES={
  ...SOURCE_KINDS,
  board:[...SOURCE_KINDS.board,'Job search website','Job search sites','Job portal','Job portals','External job boards'],
  site:[...SOURCE_KINDS.site,'Corporate website','Career site','Career portal'],
  social:['Social media','Social network','Social networks','Social networking','Social media sites','Social channels','Socially']
};

const WORKDAY_SOURCE_NAMES=[
  ['LinkedIn','Linked In','LinkedIn Jobs'],
  ['Indeed','Indeed.com','Indeed Jobs'],
  ['Glassdoor','Glass Door','Glassdoor Jobs'],
  ['Twitter','Twitter/X','X']
];
export const workdaySourceFallbacks=[
  ...WORKDAY_SOURCE_CATEGORIES.board,...WORKDAY_SOURCE_CATEGORIES.site,'Other'
];
export function workdaySourceFallbackRank(label) {
  const key=normalized(label);
  return workdaySourceFallbacks.findIndex(choice=>normalized(choice)===key);
}
export function pickWorkdaySourceFallback(labels,source) {
  return workdaySourceOptions(labels,source).categories[0]??
    labels.map((label,index)=>({index,rank:workdaySourceFallbackRank(label)}))
      .filter(option=>option.rank>=0).sort((a,b)=>a.rank-b.rank)[0]?.index??-1;
}
// Words that mark a choice of each kind when no choice is named alike ("Brambles/CHEP Careers Website", "Internet").
const SOURCE_WORDS={site:['\\bcareers?\\b','\\bweb ?site\\b','\\bcompany (?:site|page)\\b'],
  board:['\\bjob (?:sites?|boards?|postings?)\\b','^(?:internet|online)$'],
  referral:['\\breferr(?:al|ed)\\b','\\bemployee\\b'],search:['\\bsearch\\b','\\bgoogle\\b','\\b(?:internet|online)\\b']};
const sourceKeywords=kinds=>[...new Set(kinds.flatMap(kind=>[...(SOURCE_WORDS[kind]??[]),...(kind==='search'?SOURCE_WORDS.board:[])]))];
function sourceKind(key) {
  // Nothing recorded: the job was opened on the employer's own site.
  if(key==='') return 'site';
  if(!key||['email','other','unknown','none','recruiter'].includes(key)) return null;
  if(/^(?:employee )?referral$/.test(key)) return 'referral';
  if(/^(?:company|careers?) (?:site|website|page)$/.test(key)) return 'site';
  if(['google','bing','search engine'].includes(key)) return 'search';
  // A bare referring host ("news.example.com") may be any page; a named site or list publisher is where jobs are listed.
  return /^[a-z0-9-]+(?: [a-z0-9-]+)+$/.test(key)&&/\b(?:com|org|net|io|ai|co|dev|app)$/.test(key)?null:'board';
}
function workdaySource(value) {
  const key=normalized(value);
  const names=WORKDAY_SOURCE_NAMES.find(group=>group.some(name=>normalized(name)===key));
  const category=Object.keys(WORKDAY_SOURCE_CATEGORIES).find(kind=>
    WORKDAY_SOURCE_CATEGORIES[kind].some(name=>normalized(name)===key));
  const aliases=category&&key!=='google'?WORKDAY_SOURCE_CATEGORIES[category].filter(name=>name!=='Google'):[];
  const choices=names??[...new Set([value,...aliases])];
  const kinds=names?.[0]==='LinkedIn'?['social','board']:
    names?.[0]==='Twitter'||['facebook','instagram','tiktok'].includes(key)?['social']:
    names?['board']:
    category?[category]:[sourceKind(key)].filter(Boolean);
  if(kinds.includes('search')) kinds.push('board');
  return {choices,kinds};
}
export function workdaySourceOptions(labels,source) {
  const ranked=choices=>[...new Set(choices.map(choice=>pickOption(labels,choice)).filter(index=>index>=0))];
  // Rank a named source before a broader label that happens to mention it.
  const specific=[...new Set([...source.choices.flatMap(choice=>{
    const index=labels.findIndex(label=>normalized(label)===normalized(choice));
    return index<0?[]:[index];
  }),...ranked(source.choices)])];
  const categories=source.kinds.flatMap(kind=>{
    // Prefer category names to keyword matches such as a tenant-branded careers portal.
    const names=WORKDAY_SOURCE_CATEGORIES[kind];
    const exact=labels.flatMap((label,index)=>names.some(name=>normalized(label)===normalized(name))?[index]:[]);
    const words=sourceKeywords([kind]).map(pattern=>new RegExp(pattern));
    const similar=labels.flatMap((label,index)=>{
      const key=normalized(label);
      const named=WORKDAY_SOURCE_NAMES.some(([name])=>key.split(' ').includes(normalized(name)));
      return !named&&words.some(word=>word.test(key))?[index]:[];
    });
    return [...exact,...similar];
  });
  return {specific,categories:[...new Set(categories)].filter(index=>!specific.includes(index))};
}
function sourceAnswer(field,source) {
  const kind=sourceKind(normalized(source));
  if(!kind&&(field.type==='prompt'||field.workday)&&trim(source)) {
    const value=trim(source), prompt=workdaySource(value);
    if(prompt.kinds.length) return {value,choices:prompt.choices,kind:prompt.kinds[0],workdaySource:prompt};
  }
  if(!kind) return null;
  const own=['board','search'].includes(kind)?[trim(source)]:[];
  const candidates=[...new Set([...own,...SOURCE_KINDS[kind],...(kind==='search'?SOURCE_KINDS.board:[])])];
  if(['text','textarea'].includes(field.type)) return candidates[0];
  // Workday loads the possible sources and their categories when the list opens.
  if(field.type==='prompt') return {value:candidates[0],choices:candidates,kind,workdaySource:workdaySource(candidates[0])};
  if(!['radio','select','combobox','checkboxes'].includes(field.type)) return null;
  if(field.workday) {
    const prompt=workdaySource(candidates[0]);
    return {value:candidates[0],choices:prompt.choices,workdaySource:prompt};
  }
  // A list that loads its options on open is searched for the channel itself.
  const fallback=trim(source) && normalized(source)!=='other'?'Other':undefined;
  if(!field.options?.length) return field.type==='combobox'?{value:candidates[0],choices:candidates,fallback}:null;
  const index=pickSourceOption(field.options,candidates,fallback);
  return field.options[index]??null;
}
export function pickSourceOption(options,choices,fallback) {
  for(const choice of choices) {
    const key=normalized(choice);
    const platform=WORKDAY_SOURCE_NAMES.find(names=>names.some(name=>normalized(name)===key));
    if(!platform) {
      const index=pickOption(options,choice);
      if(index>=0) return index;
      continue;
    }
    const exact=options.flatMap((label,index)=>normalized(label)===key?[index]:[]);
    if(exact.length===1) return exact[0];
    if(exact.length) continue;
    const aliases=platform.map(normalized);
    const matches=options.flatMap((label,index)=>{
      if(aliases.includes(normalized(label))) return [index];
      const named=/^(?:social media|social networks?|job boards?|job sites?)\s*\(([^()]*)\)\s*$/i.exec(trim(label))?.[1];
      return named&&aliases.some(name=>(' '+normalized(named)+' ').includes(' '+name+' '))?[index]:[];
    });
    if(matches.length===1) return matches[0];
  }
  if(!fallback) return -1;
  const other=options.flatMap((option,index)=>normalized(option)==='other'?[index]:[]);
  return other.length===1?other[0]:-1;
}
const LEGAL=/\b(?:inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|sa|group|holdings?|usa|us|america|international|global|technologies|the)\b/g;
const employerCore=value=>normalized(value).replace(LEGAL,' ').replace(/\s+/g,' ').trim();
const employmentName=value=>normalized(value).replace(/^the /,'')
  .replace(/(?:^| )(?:(?:inc|incorporated|llc|llp|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|sa|usa|united states)(?: |$))+$/,'');
const companyContains=(a,b)=>!!a&&!!b&&(a===b||words(a).includes(words(b))||words(b).includes(words(a)));
const thisEmployer=/^(?:us|(?:this|our|the) (?:company|organi[sz]ation|employer|firm|business))$/;
const employerName=value=>employmentName(value).split(' ').filter(word=>word!=='and').join(' ');
const affiliateSuffix=/ or (?:(?:any|one) of )?its (?:subsidiaries|affiliates|affiliate companies)$/;
function hiringEmployer(target,job) {
  const primary=target?.replace(affiliateSuffix,'');
  if(thisEmployer.test(primary)) return true;
  const name=employerName(primary);
  if(!name) return false;
  const host=httpUrl(job?.url)?.hostname;
  const tenant=workdayTenant(host);
  return [job?.company,workdayEmployer(host)].some(value=>{
    const company=employerName(value);
    // Overlapping names ("Amazon" vs "Amazon.com Services") are the hiring employer; only an unrelated name is a third party.
    return !!company&&companyContains(name,company);
  })||!!tenant&&name.replaceAll(' ','')===employerName(tenant).replaceAll(' ','');
}
function employmentQuestion(label) {
  const {title}=questionParts(questionPrompt(label));
  const question=questionText(String(label??'').split('?')[0]);
  if(/\b(?:if yes|explain|under (?:a|another) name|or (?:a|any) competitor|or were you an employee)\b/.test(question)||
    screeningPatterns.governmentEmployment.test(question)||screeningPatterns.governmentUS.test(question)) return null;
  const current=/^are you (?:currently (?:an? )?|an? (?:current )?)(?:employee (?:of|at|with)|(?:directly )?employed (?:by|at|with)|working (?:for|at)|contracted with) (.+)$/.exec(question)||
    /^are you (?:currently an? |an? current )(.+) employee$/.exec(question);
  const history=/^(?:have you (?:ever |previously |formerly )?|are you (?:currently|now) or have you (?:ever |previously )?)(?:been )?(?:(?:worked|contracted) (?:for|at|by|with)|(?:directly )?employed (?:by|at|with)|(?:directly )?employed (?:by )?(?:accepted an offer )?or contracted (?:by|with)|an? employee (?:of|at|with)) (.+)$/.exec(question)||
    /^do you (?:now|currently) or have you (?:ever |previously )?worked (?:for|at|with) (.+)$/.exec(question)||
    /^are you (?:an? )?(?:current or )?former employee (?:of|at|with) (.+)$/.exec(question)||
    /^are you an? former (.+) employee$/.exec(question)||
    /^have you (?:ever |previously )?been an? (.+) employee$/.exec(question)||
    /^(?:did you (?:ever |previously )?(?:work|contract) (?:for|at|with)|were you (?:ever |previously )?(?:directly )?employed (?:by|at|with)) (.+)$/.exec(question);
  const target=(current??history)?.[1]?.replace(/ (?:before|previously|in the past)$/,'');
  const pastOnly=!!history&&!multipleQuestions(title)&&(!title.includes('?')||/\?\s*[*✱]*$/.test(title))&&
    !/\b(?:contract\w*|accepted an offer|subsidiar\w*|affiliat\w*|predecessor\w*|joint venture)\b/.test(question)&&
    !/\b(?:government|military)\b/.test(target??'');
  return target?{target,current:!!current,pastOnly}:null;
}
function employmentAnswer({target,current},job,profile) {
  const company=employmentName(job.company);
  if(!company||thisEmployer.test(normalized(job.company))||/^(?:unknown|undisclosed|confidential|not (?:specified|available))(?:\s|$)|^n a$/i.test(company)||
    /^(?:[\w-]+\.)+[a-z]{2,}$/i.test(trim(job.company))) return null;
  const primary=target.replace(/ or (?:any |an? |one of )?(?:our |its )?(?:.*? )?(?:subsidiar\w*|affiliat\w*|predecessor\w*|related entit\w*|associated organi[sz]ation\w*)(?: .*)?$/,'');
  const contextual=thisEmployer.test(primary);
  const named=employmentName(primary);
  if(!contextual&&!words(named).includes(words(company))&&!companyContains(company,named)) return null;
  const employers=[profile.currentEmployer,...(profile.experience??[]).filter(row=>!current||row.current===true).map(row=>row.employer)];
  return employers.some(employer=>{
    const name=employmentName(employer);
    return companyContains(company,name)||!contextual&&primary!==target&&name&&words(named).includes(words(name));
  })?'Yes':'No';
}
export function formerEmployee(label,job={},profile={}) {
  const question=employmentQuestion(label);
  return question?employmentAnswer(question,job,profile):null;
}
export function reusableAnswer(field,answers,job) {
  if(retiredWorkAnswer(field.label)) return null;
  const work=binaryField(field)&&workQuestion(field.label,job);
  const exact=fieldQuestion(field.label);
  if(binaryField(field)&&(work?.intent==='citizen'||MULTIPLE_CITIZENSHIPS.test(questionText(field.label)))) {
    const canonical=work?.question?fieldQuestion(work.question):exact;
    const saved=[...new Set([exact,canonical])].map(key=>matchingAnswers(field,key,answers,job));
    for(const matches of saved) {
      const scoped=matches.filter(answer=>answer.scope!=='global');
      if(scoped.length) return bestAnswer(scoped);
    }
    const countries=citizenshipCountries(answers);
    if(countries) return {value:(work?.country?countries.includes(work.country):countries.length>1)?'Yes':'No'};
    for(const matches of saved) if(matches.length) return bestAnswer(matches);
    return null;
  }
  if(work?.intent==='sponsorship') {
    const key=questionText(work.question);
    if(!work.negative&&exact!==key && matchingAnswers(field,exact,answers,job).some(answer=>answer.scope!=='global')) {
      return answerFor(field,exact,answers,job);
    }
    const status=sponsorshipStatus(work.country,answers,job,field);
    if(status.conflict) return null;
    const value=status[work.timing??'combined'];
    return value?{value:work.negative?oppositeBinary(value):value}:!work.negative&&exact!==key?answerFor(field,exact,answers,job):null;
  }
  // The exact wording first; then the question it stands for on this job.
  for(const question of new Set([fieldQuestion(field.label),jobQuestion(field.label,job)])) {
    const answer=answerFor(field,question,answers,job);
    if(answer) return answer;
  }
  if(QUALIFIED_DISABILITY.test(questionText(field.label))) {
    const answer=answerFor(field,questionText('Do you have a disability?'),answers,job);
    if(answer&&pickOption(['Prefer not to answer'],answer.value)===0) return answer;
  }
  return null;
}
export function sponsorshipStatus(country,answers,job={},field={}) {
  if(country!==US) return {now:'',future:'',combined:''};
  const choices=[undefined,'now','future'].map(timing=>matchingAnswers(field,questionText(sponsorshipQuestion(country,timing)),answers,job));
  const scoped=choices.some(rows=>rows.some(row=>row.scope!=='global'));
  const applicable=scoped?choices.map(rows=>rows.filter(row=>row.scope!=='global')):choices;
  const selected=applicable.map(rows=>bestAnswer(rows));
  const values=selected.map(answer=>screeningValue(answer?.value));
  const [legacy,now,future]=values;
  const either=now==='yes'||future==='yes'?'yes':now==='no'&&future==='no'?'no':null;
  const conflict=applicable.some((rows,index)=>rows.length&&!values[index])||!!(legacy&&either&&legacy!==either);
  if(conflict) return {conflict:true};
  const display=value=>value==='yes'?'Yes':value==='no'?'No':'';
  return {now:display(now??(legacy==='no'?'no':null)),future:display(future??(legacy==='no'?'no':null)),combined:display(either??legacy)};
}
function answerFor(field,question,answers,job) {
  return bestAnswer(matchingAnswers(field,question,answers,job));
}
function matchingAnswers(field,question,answers,job) {
  const company=workdayAnswerChoice(field,job)&&employmentName(job.company);
  const companyReference=company&&new RegExp('\\b(?:this|the|our) (?:company|employer)\\b|\\b'+company+
    '(?: (?:incorporated|inc|llc|llp|limited|ltd|corp|corporation|co|company))?\\b','g');
  const companyQuestion=key=>key.replace(companyReference,'this employer');
  const matchesQuestion=answer=>{
    const key=savedFieldQuestion(answer,job);
    return key===question||knownAnswerKey(answer.question||answer.questionKey,job)===question||
      company&&answer.scope==='company'&&companyQuestion(key)===companyQuestion(question);
  };
  return answers.filter(answer=>answer.verified && !retiredWorkAnswer(answer.question??answer.questionKey) && matchesQuestion(answer) &&
    (!field.type||answer.type==='any'||answer.type===field.type) &&
    (answer.scope==='global'&&!applicationOnlyAnswer(answer.question??answer.questionKey) ||
     answer.scope==='company'&&(normalized(answer.context)===normalized(job.company)||company&&employmentName(answer.context)===company) ||
     answer.scope==='role'&&!!job.id&&answer.context===job.id))
    .map(answer=>US_WORK_KEYS.has(question)&&workQuestion(answer.question||answer.questionKey)?.negative?
      {...answer,value:oppositeBinary(answer.value)}:answer);
}
function bestAnswer(matches) {
  const specificity = {global:0,company:1,role:2};
  matches.sort((a,b)=>specificity[b.scope]-specificity[a.scope]);
  if (!matches.length || matches.slice(1).some(answer=>specificity[answer.scope]===specificity[matches[0].scope]&&answer.value!==matches[0].value)) return null;
  return matches[0];
}
function screeningValue(value) {
  const label=normalized(value);
  return /^(yes|no)(?:$| (?:i|we) )/.exec(label)?.[1]??null;
}
export const oppositeBinary=value=>({yes:'No',no:'Yes'})[screeningValue(value)]??'';
export function pickBinaryOption(options,value) {
  const word=screeningValue(value);
  if (!word) return -1;
  const indexes=options.flatMap((option,index)=>screeningValue(option)===word?[index]:[]);
  return indexes.length===1?indexes[0]:-1;
}
export function radioOptionLabel(label,question) {
  const option=trim(label), prompt=cleanLabel(question);
  if(!prompt) return option;
  const key=normalized(unnumbered(prompt)), choice=normalized(unnumbered(option));
  if(!key||!choice.startsWith(key+' ')) return option;
  const suffix=choice.slice(key.length+1);
  if(key.split(' ').length<5&&!/^(?:yes|no|(?:i )?agree)\b/.test(suffix)) return option;
  return option.toLowerCase().startsWith(prompt.toLowerCase())&&normalized(option.slice(prompt.length))===suffix?
    option.slice(prompt.length).replace(/^[\s\p{P}\p{S}]+/u,''):suffix;
}
const binaryField = field => ['radio','select','combobox'].includes(field.type)&&!field.multiple;
export function applicationAttestation(field) {
  const label=normalized(unnumbered(cleanLabel(field.label)));
  if (/\b(?:sms|text messages?|marketing|newsletters?|signature)\b/.test(label)) return null;
  if (field.type==='checkbox'&&/^by selecting (?:this|the) checkbox you agree to (?:our|the) terms and conditions and (?:our|the)?\s*applicant privacy policy$/.test(label)) return 'terms';
  if (!binaryField(field)) return null;
  if (/^regarding future positions at .+ please select one of the following options$/.test(label)) return 'future';
  if (/^i understand that upon employment proof of legal right to work in (?:the )?(?:us|u s|united states) and completion of an i 9 form will be required$/.test(label) ||
      /^i (?:attest confirm|attest|confirm) that i have no post government employment restrictions currently applicable to me\b/.test(label) ||
      /^i acknowledge that i have read reviewed and answered the above questions truthfully and accurately\b.*\bplease select yes if you acknowledge$/.test(label)) return 'affirm';
  return null;
}
export function pickAttestationOption(options,kind) {
  if (kind==='affirm') return agreeOption(options.map(option=>
    /^(?:i )?(?:understand|confirm|attest)$/.test(normalized(option))?'I agree':option));
  const matches=options.flatMap((option,index)=>{
    const label=normalized(option);
    return !REFUSES.test(label)&&!/\b(?:only|sms|text messages?|marketing|newsletters?)\b/.test(label)&&
      (/^(?:yes|i agree)$/.test(label)||/\b(?:consider(?:ed|ation)?|contact(?:ed)?|interested|receive communications)\b.*\bfuture (?:positions|opportunities|openings|roles)\b/.test(label)||/^yes\b.*\bfuture (?:positions|opportunities|openings|roles)\b/.test(label))?[index]:[];
  });
  return matches.length===1?matches[0]:-1;
}
const workdayAnswerChoice=(field,job)=>(binaryField(field)||field.type==='checkboxes')&&
  (field.workday||job.provider==='workday'||/(^|\.)(?:myworkdayjobs|myworkdaysite)\.com$/.test(httpUrl(job.url)?.hostname));
export const notificationPreference=field=>binaryField(field)&&
  /^select your preference to receive notification updates regarding the application journey for the position you are currently applying for your consent is not a condition of your application or your employment message and data rates may apply$/.test(questionText(field.label));
export function workdayConsent(field,job={}) {
  return !!(field.workday||job.provider==='workday')&&
    !(binaryField(field)&&!notificationPreference(field)&&messagingField(field)&&
      !criticalField(field.label)&&!OTHER_CONSENT.test(normalized(field.label)))&&
    (field.consent||field.agreement||consentField(field.label)||
      field.type==='checkbox'&&/\bconfirm (?:the|this) statement\b/.test(questionText(field.label)));
}
function workdayConsentPlan(field,answers,job) {
  if(field.type!=='checkbox'&&!binaryField(field)) return [];
  const question=questionText(field.label), notifications=notificationPreference(field);
  const matching=answers.filter(answer=>(notifications||answer.scope!=='global')&&
    questionText(answer.question??answer.questionKey)===question);
  const saved=answerFor(field,fieldQuestion(field.label),matching,job);
  if(!trim(saved?.value)||structuredValue(saved.value)) return [];
  if(field.type==='checkbox'&&!/^(?:yes|true|checked)$/i.test(trim(saved.value))) return [];
  const value=notifications&&normalized(saved.value)==='email'?'Email only':saved.value;
  return [{id:field.id,value,authority:'verified',...(binaryField(field)?savedConsentChoice(value):{})}];
}
function savedConsentChoice(value) {
  if (screeningValue(value)) return {binary:true};
  return /^(?:i )?(?:agree|acknowledge|confirm|attest|understand)$/.test(normalized(value))?{attestation:'affirm'}:{exact:true};
}
export function veteranStatus(value) {
  const label=normalized(value);
  const text=label.replace(/^(?:yes|no) (?=i )/,'');
  if (/^(?:i )?(?:prefer not to (?:answer|say|disclose)|(?:do not|don t) (?:wish|want) to (?:answer|self identify|disclose)|decline to (?:answer|self identify|disclose))$/.test(text)) return 'decline';
  if (/^(?:(?:i am )?not (?:a )?veteran|non veteran)$/.test(text)) return 'not-veteran';
  if (/^(?:(?:i (?:am|identify as) a )?veteran(?: (?:but|just))?(?: i am)? not (?:a )?protected(?: veteran)?|(?:i am a )?non protected veteran)$/.test(text)) return 'non-protected';
  if (/^(?:i am )?not (?:a )?protected veteran$/.test(text)) return 'not-protected';
  if (/^(?:(?:i (?:am|identify as) a )?protected veteran|i identify as one or more of the (?:classifications|categories) of protected veterans?(?: listed above)?)$/.test(text)) return 'protected';
  if (/^(?:i (?:am|identify as) a )?veteran$/.test(text)) return 'yes';
  return screeningValue(label);
}
export function pickVeteranOption(options,{status,protectedOnly}) {
  const categories=options.map(veteranStatus);
  const detailed=categories.some(category=>['protected','non-protected','not-protected'].includes(category));
  const binary=value=>detailed?[]:[value];
  const preference={
    'not-veteran':['not-veteran','not-protected',...binary('no')],
    'non-protected':['non-protected','not-protected',...binary(protectedOnly?'no':'yes')],
    'not-protected':protectedOnly?['not-protected',...binary('no')]:['not-protected'],
    protected:['protected',...binary('yes')],
    yes:protectedOnly?[]:binary('yes'),
    decline:['decline']
  };
  for(const category of preference[status]??[]) {
    const matches=categories.flatMap((value,i)=>value===category?[i]:[]);
    if(matches.length) return matches.length===1?matches[0]:-1;
  }
  return -1;
}
function veteranPlan(field,saved) {
  if (!saved || field.consent || consentField(field.label)) return [];
  let status=veteranStatus(saved.value);
  if(!status) return [];
  const protectedAnswer=PROTECTED_VETERAN_QUESTION.test(questionText(saved.question??saved.questionKey));
  if(status==='no') status=protectedAnswer?'not-protected':'not-veteran';
  if(status==='yes'&&protectedAnswer) status='protected';
  const veteran={status,protectedOnly:PROTECTED_VETERAN_QUESTION.test(questionText(field.label))};
  const options=field.options??[];
  if(options.length) {
    const index=pickVeteranOption(options,veteran);
    if(index<0||field.preset===options[index]) return [];
  }
  return [{id:field.id,value:saved.value,authority:'verified',veteran}];
}
const RECENT_GOVERNMENT_EMPLOYMENT=/^(?:government employment )?in the (?:last|past) (?:5|five) years have you been an employee of (?:a |the )?(?:us|u s|united states) federal state or local government\b.*\bor a member of (?:the )?(?:us|u s|united states) armed (?:services|forces)\b/;
const GOVERNMENT_EMPLOYER=/^(?:the )?(?:(?:u s|us|united states) (?:government|department of|army|navy|air force|marine corps|coast guard|space force|armed (?:forces|services))\b|(?:federal|state|local) government\b|(?:state|city|county|town(?:ship)?|village) of\b|department of (?:defense|veterans affairs|homeland security)\b|(?:nasa|fbi|cia|usps|dod|usaf|usmc)$)/;
const MILITARY_EMPLOYER=/^(?:(?:(?:army|air) )?national guard|(?:army|navy|air force|marine corps|coast guard|space force)(?: reserve)?)$/;
const governmentEmployer=value=>[GOVERNMENT_EMPLOYER,MILITARY_EMPLOYER].some(pattern=>pattern.test(normalized(value)));
const DEBARMENT=/^are you currently or have you in the past been debarred suspended proposed for debarment or declared ineligible for award of a contract by any federal agency$/;
const EXPORT_COUNTRIES=['IR','CU','KP','SY'].map(countryName);
const EXPORT_STATUS=/\bare you a citizen national or permanent resident of iran cuba north korea or syria$/;
function applicationFactKind(label) {
  const question=questionText(label);
  if(RECENT_GOVERNMENT_EMPLOYMENT.test(question)) return 'government';
  if(DEBARMENT.test(question)) return 'debarment';
  if(EXPORT_STATUS.test(question)) return 'export';
  return null;
}
function applicationFact(kind,profile,answers) {
  if (kind==='government') {
    const since=new Date();
    since.setFullYear(since.getFullYear()-5);
    const history=(profile.experience??[]).some(row=>governmentEmployer(row.employer)&&
      (row.current||!row.end||Date.parse(row.end)>=+since));
    return history||governmentEmployer(profile.currentEmployer)?'Yes':null;
  }
  if (kind==='debarment') return savedAnswer(answers,SCREENING.debarment.question);
  if (kind==='export') {
    const countries=citizenshipCountries(answers);
    if(countries) return countries.some(country=>EXPORT_COUNTRIES.includes(country))?'Yes':'No';
    // A legacy Yes identifies one citizenship, but cannot rule out additional citizenships.
    if(answers.some(answer=>screeningValue(answer.value)==='yes'&&EXPORT_COUNTRIES.includes(legacyCitizenshipCountry(answer)))) return 'Yes';
  }
  return null;
}
function standardApplicationPlan(field,profile,answers,job) {
  const attestation=applicationAttestation(field);
  const kind=!attestation&&binaryField(field)&&applicationFactKind(field.label);
  if (!attestation&&!kind) return null;
  if (attestation&&profile.autoConfirmAttestations!==true) return [];
  if (attestation==='terms') return [{id:field.id,value:'true',authority:'agreement'}];
  const options=(field.options??[]).map(option=>radioOptionLabel(option,field.label));
  if (attestation) {
    const saved=reusableAnswer(field,answers,job);
    if (saved) return [{id:field.id,value:saved.value,authority:'verified',...savedConsentChoice(saved.value)}];
    if (options.length&&pickAttestationOption(options,attestation)<0) return [];
    return [{id:field.id,value:attestation==='future'?'Consider me for future positions':'Yes',authority:'agreement',attestation}];
  }
  const value=answerFor(field,fieldQuestion(field.label),answers,job)?.value??applicationFact(kind,profile,answers);
  return screeningValue(value)&&(!options.length||pickBinaryOption(options,value)>=0)?[{id:field.id,value,authority:'verified',binary:true}]:[];
}
export function screeningPreset(field,job,answers) {
  if(employmentQuestion(field.label)) return null;
  if(messagingField(field)&&!criticalField(field.label)) return {question:TEXT_UPDATES,short:'Recruiter text messages',scope:'global',choices:yesNo};
  const rule=screeningRule(field,job);
  if(rule?.kind==='priorRoles'&&field.type==='checkboxes'&&job.company&&field.options?.length) {
    return {...rule,choices:field.options,multiple:true};
  }
  if (!binaryField(field)||field.consent||consentField(field.label)) return null;
  const fact=applicationFactKind(field.label);
  if(fact) return fact==='debarment'?SCREENING.debarment:{question:field.label,short:fact==='government'?'Recent government service':'Export-control status',scope:'global'};
  if (fieldQuestion(field.label)===VETERAN_KEY) return {question:VETERAN_QUESTION,short:'Veteran status',scope:'global',choices:VETERAN_CHOICES};
  if (rule) return rule.kind!=='priorRoles'&&(rule.scope!=='company'||job.company)?rule:null;
  const work=workQuestion(field.label,job);
  return work?.intent==='sponsorship'?{question:work.negative?field.label:work.question,short:'Employer sponsorship in '+work.country+({now:' now',future:' in the future'}[work.timing]??''),scope:'global'}:null;
}
function screeningRule(field,job) {
  if(retiredWorkAnswer(field.label)) return null;
  const rule=screeningQuestion(field.label);
  if(rule?.scope==='role'&&!job.id) return null;
  if(rule?.companyOnly&&!job.company) return null;
  if(employerScreening(rule?.kind)&&fieldQuestion(field.label,job)!==questionText(rule.question)) return {...rule,question:field.label};
  if(!rule?.roleSpecific) return rule;
  if(!job.company||!job.title) return null;
  return {...rule,question:rule.question+' Role: '+trim(job.requisition||job.url||job.title).slice(0,280),companyOnly:true};
}
const neverWorked=value=>/^i have (?:never|not) worked\b/.test(normalized(value));
export function validPriorRoles(values) {
  return values.length===1||values.length>1&&!values.some(neverWorked);
}
function priorRolesPlan(field,rule,answers,job,profile) {
  const matches=matchingAnswers(field,questionText(rule.question),answers,job).filter(answer=>answer.scope==='company');
  const saved=bestAnswer(matches);
  const options=field.options??[];
  const workHistory=options.filter(neverWorked);
  const previous=bestAnswer(matchingAnswers({...field,type:'combobox'},questionText(SCREENING.prior.question),answers,job).filter(answer=>answer.scope==='company'));
  const named=/^have you ever worked (?:for|at) (.+) in the following capacity$/.exec(questionText(field.label))?.[1];
  const fromHistory=named&&employmentName(named)===employmentName(job.company)&&profile.experience?.some(row=>row.employer)&&
    employmentAnswer({target:named,current:false},job,profile)==='No';
  const value=saved?.value??(!matches.length&&workHistory.length===1&&
    (screeningValue(previous?.value)==='no'||!previous&&fromHistory)?workHistory[0]:null);
  const values=String(value??'').split(/\s*;\s*/).filter(Boolean);
  if(!validPriorRoles(values)) return [];
  const choices=values.map(value=>options.filter(option=>normalized(option)===normalized(value)));
  if(choices.some(options=>options.length!==1)) return [];
  if(values.some(neverWorked)&&screeningFact('prior',profile,job,[])) return [];
  return [{id:field.id,value:choices.flat().join('; '),authority:'verified'}];
}
const US_STATUS_QUESTION=/^are you a u s citizen or national u s lawful permanent resident refugee(?: as defined under 8 u s c 1157)? or asylee(?: as defined under 8 u s c 1158)?$/;
const US_STATUS_FOLLOWUP='if no please identify your most recent country of citizenship or permanent residency if yes select n a';
function usCitizenOrPermanentResident(answers) {
  const basis=normalized(answerFor({},questionText('United States: Authorization basis'),answers,{})?.value);
  return !!citizenshipCountries(answers)?.includes(US)||['u s citizen','permanent resident green card'].includes(basis);
}
function workdayQuestionAnswer(field,answers,job) {
  const label=questionText(field.label);
  const usJob=usStatus(job)==='us'&&!job.countries?.some(country=>country!==US);
  if(usJob&&/^if you are offered employment by .+ can you provide documentation establishing your identity and right to work in the country where this position will be based$/.test(label))
    return savedAnswer(answers,'Can you provide documentation of your identity and right to work in the United States?');
  if(/^export control are you a u s citizen or national lawful permanent resident or have been approved for refugee or asylee status by the u s government\b/.test(label)) {
    if(usCitizenOrPermanentResident(answers)) return 'Yes';
  }
  return null;
}
const contextualLegalAge=/^are you of legal age to work in the country (?:in which|where) (?:this|the) (?:position|job) (?:is|will be) based$/;
const legalAgeAnswer=(field,answers,job)=>answerFor(field,questionText('Are you of legal age to work in the United States?'),answers,job)?.value;
function screeningFact(kind,profile,job,applications) {
  if (kind==='diploma') return (profile.education??[]).some(({degree,current,end})=>!current&&
    (!end||Date.parse(end)<=Date.now())&&/^(?:high school diploma|ged|general educational development(?: credential| diploma)?)$/.test(normalized(degree)));
  if (kind!=='prior') return false;
  const core=name=>employerCore(name).replace(/\band\b/g,' ').replace(/\s+/g,' ').trim();
  const company=core(job.company);
  return !!company&&[profile.currentEmployer,...(profile.experience??[]).map(row=>row.employer),
    ...applications.filter(row=>row.id!==job.id&&row.appliedAt).map(row=>row.company)].some(name=>core(name)===company);
}
function screeningPlan(field,rule,{profile,answers,job,applications}) {
  if(rule.kind==='priorRoles'&&field.type==='checkboxes') return priorRolesPlan(field,rule,answers,job,profile);
  const wording=questionText(questionParts(questionPrompt(field.label)).title);
  const related=rule.kind==='relatives'&&relatedEmployee.exec(wording);
  const relative=rule.kind==='relatives'&&relativeEmployer.exec(wording);
  const employer=rule.kind==='businessInterest'?businessPartner.exec(wording)?.[1]:
    rule.kind==='conflict'?conflictEmployer.exec(wording)?.[1]:null;
  if(employer&&!thisEmployer.test(employer)&&employmentName(employer)!==employmentName(job.company)) return [];
  const key=employerScreening(rule.kind)?fieldQuestion(rule.question,job):questionText(rule.question);
  const matching=matchingAnswers(field,key,answers,job).filter(answer=>
    rule.scope==='role'?answer.scope==='role':!rule.companyOnly||answer.scope==='company');
  const scoped=matching.filter(answer=>answer.scope!=='global');
  const fact=screeningFact(rule.kind,profile,job,applications);
  const saved=bestAnswer(scoped.length?scoped:matching);
  // An explicit global No can answer the plain current-employee question. Broader definitions and
  // positive answers still require employer-specific evidence.
  const legacy=rule.question===SCREENING.relatives.question&&(related||relative&&!/\bhousehold\b/.test(wording))&&answers.filter(answer=>
    answer.verified&&answer.scope==='global'&&(!answer.type||answer.type==='any'||answer.type===field.type)&&
    questionText(answer.question??answer.questionKey)===questionText(SCREENING.relatives.question));
  const legacyNo=!matching.length&&legacy?.length&&legacy.every(answer=>screeningValue(answer.value)==='no');
  const confirmed=legacyNo?'no':screeningValue(saved?.value);
  if (matching.length&&!confirmed || fact&&confirmed==='no') return [];
  const value=confirmed?(confirmed==='yes'?'Yes':'No'):(fact?'Yes':null);
  if (!value||field.options?.length&&pickBinaryOption(field.options,value)<0) return [];
  return [{id:field.id,value,authority:saved||legacyNo?'verified':'profile',binary:true}];
}
const age18Clause=/^(?:at least (?:18|eighteen)(?: years(?: old| of age)?)?|(?:18|eighteen)(?: years(?: old| of age)?)? or (?:older|over))$/;
const ageThreshold=/\b(?:18|eighteen|(?:at least|over|under) \d+|\d+ (?:years (?:old|of age)|or (?:older|over))|legal (?:minimum |working )?age)\b/;
const usAuthorizationClause=/^(?:(?:currently )?(?:legally )?(?:authori[sz]ed|eligible|permitted) to work|can you (?:legally work|work legally)|do you have (?:the )?(?:legal right|(?:legal |work )?authori[sz]ation) to work) in (?:the )?(?:u s(?: a)?|usa?|united states(?: of america)?)$/;
function ageAuthorizationAnswer(field,prompt,answers,job) {
  if(!/^(?:are|can|do) you /i.test(prompt)||multipleQuestions(prompt)||prompt.includes('?')&&!/\?\s*(?:[*✱]|\(required\))?\s*$/i.test(prompt)) return null;
  const clauses=questionText(prompt.replace(/\b18\s*\+/g,'18 or older')).split(' and ').map(clause=>clause.replace(/^are you /,''));
  if(clauses.length!==2||!clauses.some(clause=>age18Clause.test(clause))||!clauses.some(clause=>usAuthorizationClause.test(clause))) return null;
  return [AGE_18,authorizationQuestion(US)].every(question=>
    screeningValue(answerFor(field,questionText(question),answers,job)?.value)==='yes')?'Yes':null;
}
const positiveFollowup=/^([^?]+?)(?:\?\s*|[.,;:]?\s+)if (?:yes|so)\b[\s,:-]*(?:please\s+)?((?:explain|describe|provide|list)\b.*)$/is;
const explanationRequest=/^(?:explain|describe|provide (?:more |additional )?details|list(?: (?:their |the )?names?)?)(?: (?:briefly|below))?$/;
function conditionalScreeningAnswer(field,base,followup,context) {
  if(!explanationRequest.test(questionText(followup))||!ASKS_YES_NO.test(questionText(base))||consentField(base)) return null;
  const question={...field,label:base};
  const {answers,job}=context;
  const rule=screeningQuestion(base);
  if(rule) {
    const applicable=screeningRule(question,job);
    const [entry]=applicable?screeningPlan(question,applicable,context):[];
    return entry?.authority==='verified'&&entry.value==='No'?'No':null;
  }
  const employment=employmentQuestion(base);
  if(employment&&!employment.pastOnly) return null;
  const key=employment?fieldQuestion(base,job):knownAnswerKey(base,job);
  return key&&screeningValue(answerFor(question,key,answers,job)?.value)==='no'?'No':null;
}
// Use the local date in the format expected by the signature field.
export function todayValue(field) {
  const part=/^(?:(?:please )?(?:enter|provide|select) )?(?:today s date|date signed|signature date|date)(?: (month|day|year))?$/.exec(questionText(field.label));
  if (!part || field.group || !['text','date','tel',undefined].includes(field.type)) return null;
  const now=new Date(), pad=value=>String(value).padStart(2,'0');
  const [year,month,day]=[String(now.getFullYear()),pad(now.getMonth()+1),pad(now.getDate())];
  if (part[1]) return {month,day,year}[part[1]];
  return field.type==='date'?year+'-'+month+'-'+day:month+'/'+day+'/'+year;
}
export function oracleEvaluationConsent(field) {
  return field.oracle&&field.type==='radio'&&/\bautomated evaluation support technologies\b/i.test(field.label);
}
export function pickOracleCounty(options,value) {
  const county=label=>normalized(label).replace(/ county$/,'');
  const matches=options.flatMap((option,index)=>{
    const label=county(option);
    return label&&(value?label===county(value):!/^(?:select|choose|none|other|not applicable|no results)\b/.test(label))?[index]:[];
  });
  return matches.length===1?matches[0]:-1;
}
export function pickOraclePostal(options,postal,city) {
  const code=trim(postal).toLowerCase();
  const name=trim(city).toLowerCase();
  return code&&name?options.findIndex(option=>{
    const [zip,locality]=option.split(',').map(part=>trim(part).toLowerCase());
    return zip===code&&locality===name;
  }):-1;
}
const oracleRaceGroup=field=>field.oracle&&field.type==='checkboxes'&&questionText(field.label)==='select the races you identify with';
function oraclePlan(field,answers,job,profile,usApplication) {
  const label=questionText(field.label), options=field.options??[];
  const plan=(value,flags={})=>value?[{id:field.id,value,authority:'verified',...flags}]:[];
  const saved=(question,type)=>answerFor({...field,type},fieldQuestion(question),answers,job)?.value;
  const binary=value=>plan(pickBinaryOption(options,value)>=0?value:'',{binary:true});
  const choice=value=>plan(options.length?options[pickOption(options,value)]:value);
  if(oracleEvaluationConsent(field)) return binary(saved(field.label,field.type));
  if(field.type==='file'&&/^import your profile\b/.test(label)) return [];
  if(field.type==='checkbox') {
    if(label==='i am hispanic or latino') return plan(/^yes$/i.test(saved('Are you Hispanic or Latino?')??'')?'true':'');
    if(/\b(?:receive (?:marketing|updates about new job opportunities)|delivered to your inbox)\b/.test(label)) return [];
  }
  if(oracleRaceGroup(field)) {
    const value=saved(RACE_KEY);
    const races=String(value??'').split(/\s*;\s*/).map(race=>options[pickRaceOption(options,race)]);
    if(!races.every(Boolean)) return [];
    const selected=field.checkedOptions??[];
    if(field.filled&&(selected.length!==races.length||!races.every(race=>selected.includes(race)))) return [];
    return plan(races.join('; '),{race:true});
  }
  if(!binaryField(field)) return null;
  if(label==='title') return choice(saved(field.label));
  if(label==='please enter ethnicity') {
    const value=saved(field.label)??saved('Are you Hispanic or Latino?');
    return choice(/^yes$/i.test(value??'')?'Hispanic or Latino':/^no$/i.test(value??'')?'Not Hispanic or Latino':value??'Prefer not to answer');
  }
  if(label==='what is your work authorization') return choice(saved(field.label));
  if(fieldQuestion(field.label)===GENDER_KEY) return choice(saved(GENDER_KEY)??'Prefer not to answer');
  if(label==='which job board') {
    const source=trim(saved(HEARD_QUESTION)).toLowerCase();
    return plan(source&&options.find(option=>trim(option).toLowerCase()===source));
  }
  if(fieldQuestion(field.label)===HEARD_QUESTION&&options.length) {
    const value=saved(HEARD_QUESTION)??job.source??job.attribution;
    const kind=sourceKind(normalized(value));
    return plan(value&&options[pickSourceOption(options,[value,...(SOURCE_KINDS[kind]??[])],'Other')]);
  }
  if(label==='do you meet the legal minimum age requirement for the location of the position in which you are applying')
    return binary(saved(field.label)??(usApplication?legalAgeAnswer(field,answers,job):null));
  if(label==='how many years of related work experience do you have that is applicable to this position') {
    const value=saved(field.label)??saved('Years of professional experience');
    if(options.includes(value)) return plan(value);
    if(!/^\d+(?:\.\d+)?$/.test(value??'')) return [];
    const thresholds=options.flatMap(option=>{
      const years=/^(\d+)\+ years?$/.exec(option)?.[1];
      return years!==undefined?[[Number(years),option]]:/^less than 1 year$/i.test(option)?[[0,option]]:[];
    }).sort((a,b)=>b[0]-a[0]);
    return plan(thresholds.find(([min])=>Number(value)>=min&&(min>0||Number(value)<1))?.[1]);
  }
  const current=/^do you currently work at (.+?)\s*\(including contingent worker\b/i.exec(field.label);
  const prior=/^do you now or have you ever worked for (.+?) in any working relationship\b/i.exec(field.label)||
    /^have you previously worked at (.+?), received a .+? id badge or account login as a\b/i.exec(field.label);
  if(current||prior) {
    const company=trim(job.company).replace(/\s+(?:(?:global )?career site|global|talent acquisition)$/i,'');
    const question=current?'Are you currently working at '+current[1]:'Have you ever worked for '+prior[1];
    return binary(saved(field.label)??formerEmployee(question,{...job,company},profile));
  }
  const sponsorship=/^will you now or in the future require visa sponsorship e g h 1b or another employer sponsored work authorization to work in the united states$/;
  const contextual=/^please take note that candidates who intentionally falsify information\b.*\bwill you now or in the future require any form of visa sponsorship to work in the country of the position in which you are applying$/;
  if(sponsorship.test(label)||ORACLE_SPONSORSHIP_SECTION.test(label)||contextual.test(label)&&usApplication) {
    if(multipleQuestions(questionParts(field.label).title)) return [];
    const value=sponsorshipStatus(US,answers,job,field);
    return binary(saved(field.label)??(!value.conflict?value.combined:null));
  }
  if(field.oracleAddress&&fieldKey(field)==='county') {
    return profile.city&&profile.postal?[{id:field.id,value:trim(profile.county),countyAddress:{city:profile.city,postal:profile.postal},authority:'profile'}]:[];
  }
  if(field.oracleAddress&&fieldKey(field)==='postal'&&profile.postal) {
    return [{id:field.id,value:trim(profile.postal),oracleCity:trim(profile.city),authority:'profile'}];
  }
  return null;
}
export function createFillPlan(fields,{profile={},answers=[],job={},applications=[],preferences={},materials={},maps=[],drafts=[],otherSchool=false}) {
  // The office chosen on this form is where the job is, for every other question on it.
  const office=fields.map(field=>!field.filled&&!field.disabled&&{field,pick:officeChoice(field,{preferences})}).find(row=>row?.pick?.value);
  if (office) job={...job,location:office.pick.value,countries:office.pick.countries};
  const locationStatus=usStatus(job);
  const oracleUS=locationStatus==='us'&&!job.countries?.some(country=>country!==US)||locationStatus==='unknown'&&
    fields.some(field=>field.oracle&&/^are you legally authorized to work in (?:the )?(?:us|u s|united states)$/.test(questionText(field.label)));
  const texts=savedAnswer(answers,TEXT_UPDATES);
  // A disability form whose boxes were read one by one: the box the saved answer names is checked, the others left.
  const statements=fields.filter(field=>field.type==='checkbox'&&!field.group&&/\bdisability\b|^i (?:do not|don t) (?:want|wish) to answer$/.test(normalized(field.label)));
  const disability=statements.filter(field=>/\bdisability\b/.test(normalized(field.label))).length>=2 ?
    reusableAnswer({label:'Do you have a disability?',type:'checkbox'},answers,job) : null;
  const disabilityBox=disability?statements[pickOption(statements.map(field=>field.label),disability.value)]:null;
  const previous=new Map(fields.filter(field=>field.filled&&field.meshJobPlan).map(field=>[field.id,field.meshJobPlan]));
  return fields.flatMap((field,index)=>{
    if(field.edited||retiredWorkAnswer(field.label)) return [];
    if(field.meshJobOwned) field={...field,filled:false,preset:undefined};
    const today=todayValue(field);
    if(today) return field.filled||field.disabled?[]:[{id:field.id,value:today,authority:'profile'}];
    if(field.workableProfileSummary) {
      const summary=trim(profile.summary);
      return field.filled||field.disabled||!summary?[]:[{id:field.id,value:summary,authority:'profile'}];
    }
    if(!field.filled&&!field.disabled) {
      const application=standardApplicationPlan(field,profile,answers,job);
      if(application) return application;
    }
    // Other binding Workday agreements, such as NDAs and arbitration, use the applicant's saved answer.
    if(workdayConsent(field,job)&&!privacyAgreement(field.label)) return field.filled||field.disabled?[]:workdayConsentPlan(field,answers,job);
    if (disability && statements.includes(field)) return field===disabilityBox&&!field.filled ? [{id:field.id,value:'true',authority:'verified'}] : [];
    if (binaryField(field)&&fieldQuestion(field.label)===VETERAN_KEY) {
      return field.disabled||field.filled&&!field.preset?[]:veteranPlan(field,reusableAnswer(field,answers,job));
    }
    // A self-identification list still on the page's own default ("Decline to answer") takes the saved answer.
    if (field.filled && field.preset && !field.disabled && (field.critical || criticalField(field.label))) {
      const pick=fieldQuestion(field.label)===RACE_KEY?pickRaceOption:pickOption;
      const saved=reusableAnswer(field,answers,job), index=saved?pick(field.options??[],saved.value):-1;
      return index>=0 && field.options[index]!==field.preset ? [{id:field.id,value:field.options[index],authority:'verified'}] : [];
    }
    if (field.filled && field.type!=='skill-picker'&&!oracleRaceGroup(field) || field.disabled || field.type==='password') return [];
    if(binaryField(field)&&!field.consent&&!consentField(field.label)) {
      const prompt=questionPrompt(field.label), wording=questionText(prompt);
      const ageAndAuthorization=ageThreshold.test(wording)&&(AUTHORIZATION_INTENT.test(wording)||/\blegally work\b/.test(wording));
      const followup=positiveFollowup.exec(prompt);
      if(ageAndAuthorization||followup) {
        const value=ageAndAuthorization?ageAuthorizationAnswer(field,prompt,answers,job):
          conditionalScreeningAnswer(field,followup[1],followup[2],{profile,answers,job,applications});
        return value&&(!field.options?.length||pickBinaryOption(field.options,value)>=0)?
          [{id:field.id,value,authority:'verified',binary:true}]:[];
      }
    }
    if(field.oracle) {
      const plan=oraclePlan(field,answers,job,profile,oracleUS);
      if(plan) return plan;
    }
    if (['website','linkedin'].includes(field.group?.kind)) {
      const key=workdayLinkKey(field);
      return field.group.index===0&&key&&httpUrl(profile[key])?[{id:field.id,value:trim(profile[key]),authority:'profile'}]:[];
    }
    // The disability form asks "Please check one of the boxes below"; its choices say what it is.
    if (!QUALIFIED_DISABILITY.test(questionText(field.label))&&field.options?.some(option=>/\bhave a disability\b/i.test(option)))
      field={...field,label:'Do you have a disability?',critical:true};
    const messaging=messagingField(field)&&!criticalField(field.label);
    if (notificationPreference(field)) {
      const saved=reusableAnswer(field,answers,job);
      return saved?[{id:field.id,value:normalized(saved.value)==='email'?'Email only':saved.value,exact:true,authority:'verified'}]:[];
    }
    if (field.consent || consentField(field.label) || messaging) {
      if (field.type==='checkbox' && (field.agreement || privacyAgreement(field.label)))
        return profile.autoConfirmAttestations!==true?[]:[{id:field.id,value:'true',authority:'agreement'}];
      // A privacy statement asked as a list ("DEPT® Privacy Statement" › "I hereby agree and accept") takes its one agreeing
      // choice, read when the list opens if the page had not shown it.
      if (['radio','select','combobox'].includes(field.type) && privacyAgreement(field.label) && (!field.options?.length || agreeOption(field.options)>=0))
        return [{id:field.id,value:field.options?.length?field.options[agreeOption(field.options)]:'I agree',agree:true,authority:'agreement'}];
      if (!texts || !messaging) return [];
      if (field.type==='checkbox') return /^yes$/i.test(texts) ? [{id:field.id,value:'true',authority:'messaging'}] : [];
      const binary=APP_TEXT_PROMPT.test(questionText(questionPrompt(field.label)))&&field.options?.length&&
        pickMessagingOption(field.options,texts)<0;
      return [{id:field.id,value:texts,authority:'messaging',...(binary?{binary:true}:{})}];
    }
    if (office?.field===field) return [{id:field.id,value:office.pick.value,countries:office.pick.countries,office:true,authority:'profile'}];
    const question=questionText(field.label);
    if(binaryField(field)) {
      if(/^are you open to working \d+ days from one of our office hubs in\b/.test(question)||
        question==='are you comfortable interviewing for the salary outlined in the job description') return [];
      if(US_STATUS_QUESTION.test(question)) {
        return usCitizenOrPermanentResident(answers)&&(!field.options?.length||pickBinaryOption(field.options,'Yes')>=0)?
          [{id:field.id,value:'Yes',authority:'verified',binary:true}]:[];
      }
      if(question===US_STATUS_FOLLOWUP) {
        const prior=fields.slice(0,index).findLast(row=>binaryField(row)&&US_STATUS_QUESTION.test(questionText(row.label)));
        return prior&&!prior.edited&&!prior.disabled&&(!prior.filled||prior.meshJobOwned)&&usCitizenOrPermanentResident(answers)&&
          (!prior.options?.length||pickBinaryOption(prior.options,'Yes')>=0)&&(!field.options?.length||pickOption(field.options,'N/A')>=0)?
          [{id:field.id,value:'N/A',authority:'verified',requiresYes:prior.id}]:[];
      }
    }
    if(binaryField(field)&&/\b(?:willing|agree|able)\b/.test(question)&&
      /\bbackground (?:and drug screen\w*|(?:check|screen\w*) and (?:a )?drug (?:test|screen)\w*)\b/.test(question)&&
      !/\b(?:not willing|not able|explain|if yes|why)\b/.test(question)) {
      const background=savedAnswer(answers,'Are you willing to undergo a background check?');
      const drug=savedAnswer(answers,'Are you willing to take a drug test?');
      if([background,drug].every(value=>/^yes$/i.test(value))) return [{id:field.id,value:'Yes',authority:'verified',binary:true}];
      if([background,drug].some(value=>/^no$/i.test(value))) return [{id:field.id,value:'No',authority:'verified',binary:true}];
      return [];
    }
    const screening=screeningRule(field,job);
    const employment=(binaryField(field)||field.type==='prompt'&&!field.multiple)&&employmentQuestion(field.label);
    if(employment) {
      const target=employmentName(employment.target);
      const auditor=(field.workday||job.provider==='workday')&&['ernst young','ernst and young'].includes(target);
      const value=auditor&&profile.experience?.some(row=>row.employer)?
        employmentAnswer(employment,{...job,company:employment.target},profile):employmentAnswer(employment,job,profile);
      if(employment.pastOnly&&(value||!hiringEmployer(employment.target,job))) {
        const saved=matchingAnswers(field,fieldQuestion(field.label,job),answers,job).filter(row=>row.scope!=='global');
        if(saved.length) {
          const answer=bestAnswer(saved);
          return answer&&(!field.options?.length||pickBinaryOption(field.options,answer.value)>=0)?
            [{id:field.id,value:answer.value,authority:'verified',binary:true}]:[];
        }
      }
      return value&&(!field.options?.length||pickBinaryOption(field.options,value)>=0)?[{id:field.id,value,authority:'profile',binary:true}]:[];
    }
    if (screening&&(binaryField(field)||screening.kind==='priorRoles'&&field.type==='checkboxes')) return screeningPlan(field,screening,{profile,answers,job,applications});
    const critical = field.critical || criticalField(field.label);
    const profileKey=fieldKey(field);
    const hasProfileValue=profileKey==='fullName'?profile.fullName||profile.givenName&&profile.familyName:profile[profileKey];
    const verified = !hasProfileValue&&!(field.group?.kind==='education'&&fieldQuestion(field.label)===EDUCATION_KEY)&&
      reusableAnswer(field,answers,job);
    // Inspect Workday's available source choices against the saved answer before considering a fallback.
    if (verified && (field.type==='prompt'||field.workday&&['radio','select','combobox','checkboxes'].includes(field.type)) &&
      fieldQuestion(field.label)===HEARD_QUESTION) {
      const source=workdaySource(verified.value);
      const entry={id:field.id,value:verified.value,choices:source.choices,workdaySource:source,sourceFallback:!!field.required,authority:'verified'};
      if(field.type==='prompt') {
        const attributed=sourceAnswer(field,job.source??job.attribution);
        const named=normalized(verified.value);
        entry.choices=[...new Set([verified.value,...(attributed?.choices??[])])];
        entry.keywords=[...sourceKeywords([...source.kinds,attributed?.kind]),...(['linkedin','indeed'].includes(named)?['^'+named+'$']:[])];
      }
      return [entry];
    }
    if (verified && field.type !== 'file' && !structuredValue(verified.value)) {
      const question=fieldQuestion(field.label);
      if(question===GENDER_KEY&&field.options?.length&&pickOption(field.options,verified.value)<0) return [];
      if(question===HEARD_QUESTION&&['radio','select','combobox'].includes(field.type)) {
        const kind=sourceKind(normalized(verified.value));
        const choices=[verified.value,...(SOURCE_KINDS[kind]??[])];
        if(field.options?.length) {
          const option=field.options[pickSourceOption(field.options,choices)];
          if(option) return [{id:field.id,value:option,authority:'verified'}];
          return [];
        } else if(field.type==='combobox') return [{id:field.id,value:verified.value,choices,authority:'verified'}];
      }
      const date=question===START_KEY&&calendarDate(verified.value);
      return [{id:field.id,value:verified.value,authority:'verified',...(question===LANGUAGE_KEY?{exact:true}:question===RACE_KEY?{race:true}:{}),
        ...(binaryField(field)&&screeningValue(verified.value)&&(field.workday||workQuestion(field.label,job))?{binary:true}:{}),
        ...(date?{startDate:true,season:usStatus(job)==='us'}:{})}];
    }
    if(binaryField(field)) {
      const value=contextualLegalAge.test(question)&&locationStatus==='us'&&!job.countries?.some(country=>country!==US)?
        legalAgeAnswer(field,answers,job):(field.workday||job.provider==='workday')?workdayQuestionAnswer(field,answers,job):null;
      if(value&&(!field.options?.length||pickBinaryOption(field.options,value)>=0))
        return [{id:field.id,value,authority:'verified',binary:true}];
    }
    const unsponsored=['radio','select','combobox'].includes(field.type)?unsponsoredRight(field.label,job,answers):null;
    if (unsponsored && (!field.options?.length || pickOption(field.options,unsponsored)>=0)) return [{id:field.id,value:unsponsored,authority:'verified'}];
    if (critical) return [];
    if(!field.group&&(HIGHEST_DEGREE.test(question)||fieldQuestion(field.label)===EDUCATION_KEY)) {
      const value=highestCompletedDegree(profile.education);
      if(value) return [{id:field.id,value,degree:true,authority:'profile'}];
    }
    if(['text','textarea'].includes(field.type)) {
      if(/^(?:(?:what is )?(?:the |your )?(?:best |current )?phone number and email(?: address)?(?: to reach you)?|phone and email)$/.test(question)&&profile.phone&&profile.email)
        return [{id:field.id,value:[profile.phone,profile.email].join(', '),authority:'profile'}];
      const fullStreet=requestedAddress(field.label), legal=legalAddress(field.label);
      if(legal||fullStreet||/^(?:what is your )?current (?:mailing )?address$/.test(question)) {
        if(profile.address1&&profile.city&&profile.country&&(!legal||profile.region&&profile.postal))
          return [{id:field.id,value:[profile.address1,profile.address2,[profile.city,profile.region,profile.postal].filter(Boolean).join(' '),!fullStreet&&profile.country].filter(Boolean).join(', '),authority:'profile'}];
        if(legal) return [];
      }
    }
    field = educationField(field,otherSchool);
    const workValue=rowValue(field,profile);
    const work=['radio','select','combobox'].includes(field.type)?workQuestion(field.label,job):null;
    const home=countryName(profile.country);
    if (work?.intent==='located' && home && (!field.options?.length || pickOption(field.options,'Yes')>=0))
      return [{id:field.id,value:home===work.country?'Yes':'No',authority:'profile'}];
    const workplace=['radio','select','combobox'].includes(field.type)?workplaceQuestion(field.label):null;
    if (workplace?.intent==='office') {
      const allowed=officeDaysAllowed(answers,preferences);
      if (allowed!==null) return [{id:field.id,value:workplace.days<=allowed?'Yes':'No',authority:'profile'}];
    }
    if (workplace?.intent==='relocation') {
      const open=savedAnswer(answers,'Are you open to relocation?');
      if (open) return [{id:field.id,value:open,authority:'verified'}];
    }
    // Near the office or willing to relocate: Yes when the user is open to relocation or lives in the job's city.
    // Otherwise "near" is unknown and the question is left.
    if (workplace?.intent==='nearby' && (!field.options?.length || pickOption(field.options,'Yes')>=0)) {
      const city=normalized(profile.city);
      if (/^yes$/i.test(savedAnswer(answers,'Are you open to relocation?')??'')) return [{id:field.id,value:'Yes',authority:'verified'}];
      if (city && words(normalized(job.location)).includes(words(city))) return [{id:field.id,value:'Yes',authority:'profile'}];
    }
    // "How did you hear about this position?" without a saved answer: the application's Source.
    if (fieldQuestion(field.label)===HEARD_QUESTION) {
      const value=sourceAnswer(field,job.source??job.attribution);
      if (value?.choices) return [{id:field.id,value:value.value,choices:value.choices,
        ...(value.kind?{keywords:sourceKeywords([value.kind])}:{}),
        ...(value.workdaySource?{workdaySource:value.workdaySource,sourceFallback:!!field.required}:{}),
        ...(value.fallback?{fallback:value.fallback}:{}),authority:'profile'}];
      if (value) return [{id:field.id,value,authority:'profile'}];
    }
    if (field.type==='checkboxes') return [];
    if (field.type==='checkbox' || field.type==='radio') return workValue==='true' && field.type==='checkbox'
      ? [{id:field.id,value:workValue,authority:'profile'}]:[];
    if(field.workday&&/^(?:phone )?extension$/.test(questionText(field.label))&&/^(?:phone[ _-]?)?extension$/i.test(field.name??'')) {
      const extension=workdayPhoneParts(profile.phone).extension;
      return extension?[{id:field.id,value:extension,authority:'profile'}]:[];
    }
    const key = fieldKey(field);
    if (key==='phoneCountry') {
      const country=trim(profile.country);
      const value=trim(profile.phoneCountry)||country;
      return value?[{id:field.id,value,country,authority:'profile'}]:[];
    }
    if(key==='city'&&field.smartCity&&profile.city) {
      return [{id:field.id,value:profile.city,place:{region:profile.region},authority:'profile'}];
    }
    if(key==='skills') {
      const skills=distinctValues(profile.skills);
      if(!skills.length||field.partial) return [];
      return [{id:field.id,value:skills.join(', '),...(field.type==='skill-picker'||field.multiple?{skills}:{}),authority:'profile'}];
    }
    if (field.type === 'file') return materials[key] ? [{id:field.id,file:materials[key],authority:'selected'}] : [];
    if (key==='coverText') return materials.coverText ? [{id:field.id,value:materials.coverText,authority:'reviewed'}] : [];
    const mapKey = maps.find(map=>map.id===field.id)?.key;
    const draft = drafts.find(item=>item.id===field.id)?.answer;
    const ordinary = Object.hasOwn(PROFILE_KEYS,mapKey) ? profile[mapKey] : undefined;
    const fullName=profile.givenName&&profile.familyName?[profile.givenName,profile.familyName].join(' '):profile.fullName;
    let value = field.group ? workValue : (key==='fullName'?fullName:key&&profile[key]) ?? ordinary ?? draft;
    if (key==='phoneType') value = profile.phoneType || 'Mobile';
    if (key==='currentLocation') {
      // A location box is searched by city; a suggestion naming the city and its state or region is chosen.
      if (!profile.city) return [];
      const code=regionCode(trim(profile.region));
      const stateCode=cityAndStateCode(field.label);
      if(stateCode&&!/^[a-z]{2}$/i.test(code)) return [];
      const place=[profile.city,stateCode?code.toUpperCase():profile.region,...(stateCode||cityAndRegion(field.label)?[]:[profile.country])].map(trim).filter(Boolean);
      const region=US_STATES[code.toUpperCase()]??trim(profile.region);
      const location={city:profile.city,region,regionCode:code,country:profile.country};
      if(field.type==='select') {
        const index=pickLocationOption(field.options??[],location);
        return index<0?[]:[{id:field.id,value:field.options[index],authority:'profile'}];
      }
      return [{id:field.id,value:place.join(', '),...(field.type==='combobox'?{search:profile.city,place:location}:
        field.type==='text'?{place:location}:{}),authority:'profile'}];
    }
    if (key==='region' && typeof value==='string' && wantsRegionCode(field)) {
      value = regionCode(value);
      if (field.maxLength>0 && value.length>field.maxLength) return [];
    }
    // A school missing from the form's list is entered as "Other"; the follow-up text field then gets the name.
    const fallback = field.group?.kind==='education' && SCHOOL.test(fieldQuestion(field.label)) && ['select','combobox'].includes(field.type) ? 'Other' : undefined;
    const month=field.group&&['select','combobox'].includes(field.type)&&/\bmonth$/.test(question)&&/^(?:0[1-9]|1[0-2])$/.test(value??'')?
      new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'}).format(new Date('2000-'+value+'-01T00:00:00Z')):null;
    return value !== undefined && value !== null && value !== '' && typeof value==='string' && !structuredValue(value) ? [{id:field.id,value:String(value),authority:'profile',...(fallback?{fallback}:{}),...(month?{month}:{})}] : [];
  }).filter(entry=>!previous.has(entry.id)||previous.get(entry.id)!==ownedPlanKey(entry));
}

export const RECEIPT_SELECTORS = {
  greenhouse:['#application_confirmation','.application-confirmation','[data-testid="application-confirmation"]'],
  ashby:['[data-testid="application-submitted"]','[data-testid="application-confirmation"]','[class*="applicationSuccess"]'],
  lever:['.application-confirmation','.application-success','.posting-confirmation','[data-qa="thank-you"]'],
  workday:['[data-automation-id="applicationConfirmation"]','[data-automation-id="applicationSubmitted"]','[data-automation-id="jobApplicationConfirmation"]'],
  comeet:['[ng-if^="state.isSubmitted"] > [role="alert"]']
};
export function receiptSignature({provider,marker,text,finalVisible}) {
  if (!RECEIPT_SELECTORS[provider]?.includes(marker) || finalVisible) return null;
  const copy=String(text??'').slice(0,1000);
  if (/\b(?:not submitted|not received|submission failed|error submitting|unable to submit|has not been submitted|application was saved|draft application|if you submit|unable to receive|will appear|expected application)\b/i.test(copy)) return null;
  if(provider==='comeet') return copy.match(/\byour application has been submitted\b/i)?.[0]??null;
  return copy.match(/\b(?:application (?:has been |was |is |successfully )?(?:submitted|received|complete)|(?:received|submitted) your application|thank you for (?:submitting your application|applying))\b/i)?.[0]??null;
}

// Layered option matching (spec 5): exact → synonyms → Yes/No prefix → unique containment. Ambiguity fills nothing.
const regionName=new Intl.DisplayNames(['en'],{type:'region'});
const SYNONYMS=[
  ['united states','united states of america','usa','us','u s','u s a','america'],['united kingdom','uk','u k','great britain','gb','england'],
  ['south korea','korea','republic of korea','korea republic of'],['bachelor s degree','bachelor s','bachelors','bachelor','bs','ba','b s','b a','bsc','b sc','bachelor of science','bachelor of arts'],
  ['master s degree','master s','masters','master','ms','ma','m s','m a','msc','m sc','master of science','master of arts'],
  ['doctorate','phd','ph d','doctor of philosophy','doctoral degree'],['associate s degree','associate degree','associates','associate s'],
  ['high school','high school diploma','ged','secondary school'],
  ['hispanic or latino','hispanic latino','hispanic latinx','latino','latina','latinx','hispanic latinx or of spanish origin'],['black or african american','black','african american','black or of african descent'],
  ['white','white or european'],['asian','asian american','asian or asian american','asian asian american'],
  ['two or more races','two or more','multiracial','mixed race'],['native hawaiian or other pacific islander','native hawaiian or pacific islander','pacific islander'],
  ['american indian or alaska native','native american','american indian','indigenous american indian or alaska native'],['middle eastern or north african','middle eastern','north african','mena'],
  ['male','man','cisgender man'],['female','woman','cisgender woman'],['non binary','nonbinary','non binary genderqueer','non binary or third gender','non binary third gender'],
  ['heterosexual','straight','heterosexual straight'],['gay','gay man'],['he him','he him his'],['she her','she her hers'],['they them','they them theirs']
];
const declineLabels=new Set([
  'prefer not to answer','decline','declined to state','not declared','not specified','decline to identify',
  'decline to answer','i don t wish to answer','i do not wish to answer','i do not want to answer','prefer not to say','i prefer not to say',
  'decline to self identify','i decline to self identify','i do not wish to self identify','i don t wish to self identify',
  'i choose not to self identify','i choose not to disclose','choose not to disclose','i prefer not to answer','decline to state',
  'prefer not to disclose','decline to disclose','prefer not to self identify','i prefer not to self identify','i do not wish to disclose','i don t wish to disclose'
]);
const unspecifiedDisclosure=new Set(['not declared','not specified']);
function pickDecline(labels,key) {
  const exact=labels.flatMap((label,index)=>label===key?[index]:[]);
  if(exact.length) return exact.length===1?exact[0]:-1;
  const options=labels.flatMap((label,index)=>declineLabels.has(label)?[index]:[]);
  const explicit=options.filter(index=>!unspecifiedDisclosure.has(labels[index]));
  const matches=explicit.length?explicit:options;
  return matches.length===1?matches[0]:-1;
}
// When a form lists only the broader group (e.g. Asian), a more specific saved answer (e.g. East Asian) maps to it.
const PARENT={'east asian':'Asian','south asian':'Asian','southeast asian':'Asian','middle eastern or north african':'White'};
// EEO statements phrased without Yes/No.
const STATEMENTS=[
  [/^(?:no|i am not a (?:protected )?veteran)$/,/\b(?:i am not a protected veteran|not a (?:protected )?veteran|no,? i (?:do not|don t) have a disability|i do not have a disability)\b/],
  [/^yes$/,/\b(?:i identify as one or more of the classifications of protected veteran|i am a protected veteran|yes,? i have a disability)\b/]
];
const US_STATES={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',
  HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',
  MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',
  OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',
  WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',PR:'Puerto Rico',AB:'Alberta',BC:'British Columbia',MB:'Manitoba',NB:'New Brunswick',NL:'Newfoundland and Labrador',
  NS:'Nova Scotia',ON:'Ontario',PE:'Prince Edward Island',QC:'Quebec',SK:'Saskatchewan'};
SYNONYMS.push(['mobile','mobile phone','cell','cell phone','cellular','cellphone'],['home','home phone','landline','telephone']);
for(const [code,name] of Object.entries(US_STATES)) SYNONYMS.push([normalized(name),code.toLowerCase()]);
// A typed state box that asks for a code (label, or maxlength of 2–3) gets "WI" for a saved "Wisconsin". Lists match either way.
const wantsRegionCode=field=>['text','search',undefined].includes(field.type) &&
  (field.maxLength>0&&field.maxLength<=3 || /\b(?:abbreviation|code|2 letter|two letter)\b/.test(fieldQuestion(field.label)));
export const regionCode=value=>Object.entries(US_STATES).find(([,name])=>normalized(name)===normalized(value))?.[0]??value.trim();
export const skillNames=[
  ['Python','Python Programming'],['SQL','Structured Query Language','Structured Query Language (SQL)','ANSI SQL','Standard SQL'],
  ['JavaScript','JS'],['TypeScript','TS'],['Kubernetes','K8s'],['Machine Learning','ML'],
  ['Artificial Intelligence','AI'],['Natural Language Processing','NLP'],['Computer Vision','CV'],
  ['Amazon Web Services','AWS'],['Google Cloud','Google Cloud Platform','GCP'],
  ['C#','C sharp','C-sharp'],['C++','cpp','C++ Programming'],['Node.js','Node','NodeJS'],
  ['React.js','React','ReactJS'],['PostgreSQL','Postgres'],['Go','Golang','Go Programming Language','Go (Golang)'],
  ['LLM','Large Language Model','Large Language Models'],['LLM agent','LLM agents','Large Language Model Agent','Large Language Model Agents'],
  ['LLM Inference','Large Language Model Inference'],['FastAPI','Fast API'],
  ['Multi-GPU Training','Multi-GPU Model Training'],['KV Cache','Key-Value Cache'],
  ['DynamoDB','Amazon DynamoDB','AWS DynamoDB']
];
const skillSuffix=/\s*\(([^()]*)\)\s*$/;
const skillBase=text=>trim(String(text).replace(skillSuffix,''));
const skillName=text=>String(text).normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}+#]+/gu,'');
const singularSkill=text=>String(text).replace(/\bAPIs\b/gi,'API').replace(/\b([a-z]{3,}?)(?:ies|s)\b/gi,(word,stem)=>
  /(?:ss|us|is|as|js|ks)$/i.test(word)?word:/ies$/i.test(word)?stem+'y':stem);
const skillAliases=new Map(skillNames.flatMap(names=>names.map(name=>[skillName(name),names])));
export const workdaySkillAliases=skill=>skillAliases.get(skillName(skill))??skillAliases.get(skillName(singularSkill(skill)))??[skill];
const canonicalSkill=skill=>skillName(singularSkill(workdaySkillAliases(skill)[0]));
function skillComparisonNames(value) {
  const text=String(value).normalize('NFKC');
  const suffix=trim(skillSuffix.exec(text)?.[1]).toLowerCase();
  if(!suffix) return [canonicalSkill(text)];
  const base=skillBase(text), name=canonicalSkill(base), alias=canonicalSkill(suffix);
  // A descriptor naming what kind of thing the skill is ("Deep Learning Framework", "Python Package") is not part of its
  // name; a level or area ("Beginner", "Development") is.
  if(/^(?:[\p{L}\p{N}.+#-]+ ){0,3}(?:language|software|framework|library|package|database|tool|platform|cloud|system|service|engine|toolkit|sdk)$/u.test(suffix)||
    alias===name) return [name];
  const initials=(base.match(/[\p{L}\p{N}]+/gu)??[]).map(word=>word[0]).join('').toLowerCase();
  if(initials.length<2||suffix!==initials&&suffix!==initials+'s') return [canonicalSkill(text)];
  // An abbreviation already used by a different known skill cannot link the two skills.
  return workdaySkillAliases(initials).length>1||workdaySkillAliases(suffix).length>1?
    [name]:[name,canonicalSkill(initials),alias];
}
export function sameWorkdaySkill(skill,label) {
  const expected=skillComparisonNames(skill);
  return skillComparisonNames(label).some(name=>name&&expected.includes(name));
}
export function pickWorkdaySkill(labels,skill) {
  const exact=labels.flatMap((label,index)=>skillName(label)===skillName(skill)?[index]:[]);
  if(exact.length) return exact.length===1?exact[0]:-1;
  const matches=labels.flatMap((label,index)=>sameWorkdaySkill(skill,label)?[index]:[]);
  if(matches.length===1) return matches[0];
  // Several labels for one skill ("LLM (LLMs)", "Large Language Models (LLMs)"): the one named exactly as saved.
  const named=matches.filter(index=>skillName(skillBase(labels[index]))===skillName(skill));
  return named.length===1?named[0]:-1;
}
export function workdaySkillQueries(skill) {
  const base=skillBase(skill);
  // One search per distinct name: case and a plural ending do not make a new query, and queries keep their spelling.
  const seen=new Set();
  return distinctValues([base,...workdaySkillAliases(base).map(skillBase)]).sort((a,b)=>a.length-b.length)
    .filter(query=>{const key=skillName(singularSkill(query)); return !seen.has(key)&&seen.add(key);});
}
export function pickRegionOption(options,value) {
  const code=regionCode(value).toUpperCase(), name=US_STATES[code];
  if(!name) return pickOption(options,value);
  for(const forms of [[name,code],[name+' '+code,code+' '+name]]) {
    const labels=forms.map(normalized);
    const indexes=options.flatMap((label,index)=>labels.includes(normalized(label))?[index]:[]);
    if(indexes.length) return indexes.length===1?indexes[0]:-1;
  }
  return -1;
}
export function pickLocationOption(options,{city,region,regionCode:code,country},{typeahead=false,preferCountry=false}={}) {
  const labels=options.map(normalized);
  const names=(...values)=>new Set(values.map(normalized).filter(Boolean));
  const regions=names(region,code);
  const countries=names(country,...(countryName(country)==='United States'?['US','USA','U.S.','United States of America']:[]));
  const cities=names(city);
  const composed=(first,second)=>[...first].flatMap(a=>[...second].map(b=>a+' '+b));
  const cityRegion=composed(cities,regions);
  const full=composed(cityRegion,countries);
  const local=[...cityRegion,...full];
  const cityCountry=composed(cities,countries);
  const typeaheadLevels=!regions.size?[cityCountry,cities]:preferCountry?[full,cityRegion]:[local];
  const levels=typeahead?typeaheadLevels:[local,cityCountry,cities,regions,countries];
  for(const level of levels) {
    const accepted=new Set(level);
    const matches=labels.flatMap((label,index)=>accepted.has(label)?[index]:[]);
    if(matches.length) return matches.length===1?matches[0]:-1;
  }
  return -1;
}
function variants(value) {
  const key=normalized(value);
  const out=new Set([key]);
  for(const group of SYNONYMS) if(group.includes(key)) group.forEach(item=>out.add(item));
  if(/^[a-z]{2}$/.test(key)) {
    try { const name=regionName.of(key.toUpperCase()); if(name&&normalized(name)!==key) out.add(normalized(name)); } catch { /* Not a region code. */ }
  }
  return out;
}
const words=value=>' '+value+' ';
export function workdayPhoneParts(value,dialingSelection='') {
  const text=trim(value);
  const match=/^(?<number>(?:\+|00)?[\d().\s-]+?)(?:\s*(?:ext(?:ension)?\.?|x|#|;ext=)\s*(?<extension>\d+))?$/i.exec(text);
  if(!match) return {number:text};
  const {number,extension}=match.groups;
  const code=/\+(\d{1,3})(?!\d)/.exec(dialingSelection)?.[1]||
    (/^\d{1,3}$/.test(dialingSelection)?dialingSelection:null);
  if(!code) return {number:trim(number),extension};
  const international=/^(?:\+|00)/.test(number);
  let digits=number.replace(/\D/g,'');
  if(international) {
    digits=digits.slice(number.startsWith('+')?0:2);
    if(!digits.startsWith(code)||digits.length===code.length) return {number:trim(number),extension,mismatch:true};
    // Some international displays include an optional domestic trunk prefix, e.g. +44 (0)20.
    digits=number.replace(/\(0\)/,'').replace(/\D/g,'').slice((number.startsWith('+')?0:2)+code.length);
  } else if(code==='1'&&/^1\d{10}$/.test(digits)) digits=digits.slice(1);
  return {number:digits,extension,...(code==='1'&&digits.length!==10?{invalidLength:true}:{})};
}
export function pickPhoneCountry(options,value,country,regions=[]) {
  const parts=value=>{
    const text=trim(value);
    const dial=/^(?:(.*?)\s*\(?\+)?([1-9]\d{0,3})\)?$/.exec(text);
    return {name:dial?trim(dial[1]):text,code:dial?.[2]};
  };
  const key=value=>normalized(countryName(value)||value);
  const wanted=parts(value);
  const choices=options.map((label,index)=>({index,...parts(label),region:regions[index]}));
  const named=(choice,name)=>[choice.name,choice.region].some(text=>key(text)===key(name));
  const matches=choices.filter(choice=>(!wanted.code||choice.code===wanted.code)&&(!wanted.name||named(choice,wanted.name)));
  if(matches.length===1) return matches[0].index;
  // A country name in the menu distinguishes applicants whose countries share a dial code.
  const home=country?matches.filter(choice=>named(choice,country)):[];
  return home.length===1?home[0].index:-1;
}
const rawOption=value=>trim(value).toLowerCase();
export const pickOption=(options,value)=>pickMatchingOption(options,value,rawOption);
export const pickWorkdaySchool=(options,value)=>pickMatchingOption(options,value,normalized);
function pickMatchingOption(options,value,duplicateKey) {
  const labels=options.map(normalized);
  const unique=indexes=>indexes.length===1?indexes[0]:-1;
  const key=normalized(value);
  if(declineLabels.has(key)) return pickDecline(options.map(option=>normalized(String(option)
    .replace(/\s*(?:Region specific:\s*)?\(United States(?: of America)?\)\s*$/i,''))),key);
  const want=variants(value);
  const exact=labels.flatMap((label,i)=>want.has(label)?[i]:[]);
  const same=indexes=>indexes.length&&new Set(indexes.map(i=>duplicateKey(options[i]))).size===1?indexes[0]:-1;
  if(exact.length) {
    const literal=exact.every(i=>labels[i]===key)?exact.filter(i=>duplicateKey(options[i])===duplicateKey(value)):[];
    return same(literal.length?literal:exact);
  }
  if(['yes','no'].includes(key)) {
    const found=unique(labels.flatMap((label,i)=>label.startsWith(key+' ')?[i]:[]));
    if(found>=0) return found;
  }
  // "White (Not Hispanic or Latino)" does not name Hispanic or Latino.
  const named=options.map(option=>normalized(String(option).replace(/\(not [^)]*\)/gi,' ')));
  const contained=named.flatMap((label,i)=>[...want].some(item=>item.length>=3&&words(label).includes(words(item)))?[i]:[]);
  if(contained.length) return same(contained);
  for(const [answer,statement] of STATEMENTS) if(answer.test(key)) {
    const found=unique(labels.flatMap((label,i)=>statement.test(label)?[i]:[]));
    if(found>=0) return found;
  }
  return PARENT[key]?pickMatchingOption(options,PARENT[key],duplicateKey):-1;
}
const RACE_ALIASES=[
  ['white','caucasian','european','white caucasian','white caucasian european','white or caucasian'],
  ['black or african american','black african american','black or african american descent'],
  ['hispanic or latino','hispanic latino a x','hispanic or latino a x','hispanic latino a','hispanic latino x','hispanic latina',
    'hispanic or latina','hispanic or latinx','latino a x']
];
const ASIAN_ORIGINS=new Set(['chinese','indian','japanese','korean','vietnamese','filipino']);
export function pickRaceOption(options,value) {
  const text=trim(value).toLowerCase();
  const exact=options.flatMap((option,index)=>trim(option).toLowerCase()===text?[index]:[]);
  if(exact.length) return exact.length===1?exact[0]:-1;
  // Some radio labels append the reporting definition to the category name.
  const clean=option=>normalized(String(option).split(/\s+(?:a person (?:having|with) origins?\b|all persons who identify\b)/i)[0]
    .replace(/\s*(?:Region specific:\s*)?\(United States(?: of America)?\)\s*$/i,'').replace(/\(not hispanic(?: or latino)?\)/gi,' '));
  const key=clean(value), labels=options.map(clean);
  if(declineLabels.has(key)) return pickDecline(labels,key);
  const literal=labels.flatMap((label,index)=>label===key?[index]:[]);
  if(literal.length) return literal.length===1?literal[0]:-1;
  const equivalent=variants(key);
  const group=RACE_ALIASES.find(aliases=>aliases.some(alias=>equivalent.has(alias)));
  if(group) for(const alias of group) for(const variant of variants(alias)) equivalent.add(variant);
  const matches=labels.flatMap((label,index)=>equivalent.has(label)?[index]:[]);
  if(matches.length) return matches.length===1?matches[0]:-1;
  const parent=Object.hasOwn(PARENT,key)?PARENT[key]:ASIAN_ORIGINS.has(key)?'Asian':null;
  return parent?pickRaceOption(options,parent):-1;
}
export function calendarDate(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return '';
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value?value:'';
}
export function pickStartDate(options,value,season=false,today=new Date()) {
  if(!calendarDate(value)) return -1;
  const [year,month,day]=value.split('-').map(Number);
  const localToday=[today.getFullYear(),today.getMonth()+1,today.getDate()].map(part=>String(part).padStart(2,'0')).join('-');
  const long=new Intl.DateTimeFormat('en',{month:'long',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'));
  const named=long.toLowerCase();
  const labels=options.map(normalized);
  const exact=[normalized(value),`${named} ${day} ${year}`,`${day} ${named} ${year}`];
  const period=(month<=2||month===12?'winter':month<=5?'spring':month<=8?'summer':'fall');
  const matches=[label=>exact.includes(label),
    label=>value<=localToday&&/^(?:available to start |can start |start )?(?:immediately|now|asap)$/.test(label),
    label=>[`${named} ${year}`,`${named.slice(0,3)} ${year}`].includes(label),
    label=>season&&(label===`${period} ${year}`||period==='fall'&&label===`autumn ${year}`)];
  for(const test of matches) {
    const hits=labels.flatMap((label,index)=>test(label)?[index]:[]);
    if(hits.length) return hits.length===1?hits[0]:-1;
  }
  return -1;
}

export const DEGREE_NAMES=new Map([
  ['associate','associate s','associates','associate degree','associate s degree'],
  ['associate of arts','aa','a a'],['associate of science','as','a s'],
  ['bachelor','bachelor s','bachelors','bachelor degree','bachelor s degree','bachelors degree','baccalaureate'],
  ['bachelor of arts','ba','b a'],['bachelor of science','bs','b s','bsc','b sc'],
  ['bachelor of engineering','be','b e','beng','b eng'],['bachelor of business administration','bba','b b a'],
  ['master','master s','masters','master degree','master s degree','masters degree'],
  ['master of arts','ma','m a'],['master of science','ms','m s','msc','m sc'],
  ['master of engineering','me','m e','meng','m eng'],['master of business administration','mba','m b a'],
  ['doctor','doctorate','doctoral degree'],['doctor of philosophy','phd','ph d'],
  ['juris doctor','jd','j d'],['doctor of medicine','md','m d'],['doctor of education','edd','ed d']
].flatMap(([name,...aliases])=>aliases.map(alias=>[alias,name])));
const degreeName=value=>{
  const key=normalized(value);
  return DEGREE_NAMES.get(key)??key;
};
const degreeLevel=name=>/^(?:juris )?(associate|bachelor|master|doctor)\b/.exec(name)?.[1];
export function degreeChoice(value) {
  const text=trim(value).replace(/\s*\(or equivalent\)$/i,'').replace(/\s+in\s+.+$/i,'');
  const suffix=/^(.+?)\s*\(([^()]+)\)?$/.exec(text);
  if(!suffix) return degreeName(text);
  const base=degreeName(suffix[1]), abbreviation=degreeName(suffix[2]);
  // Some Workday catalogs append the years associated with a degree level.
  const years=/^(?:associate|bachelor|master)$/.test(base)&&
    /^\+?\d+(?:\s+(?:to|or)\s+\+?\d+)?\s+(?:yrs?\.?|years?)$/i.test(suffix[2]);
  if(years||base===abbreviation) return base;
  if(base===degreeLevel(abbreviation)&&DEGREE_NAMES.has(normalized(suffix[2]))) return abbreviation;
  return degreeName(text);
}
export function pickWorkdayDegree(options,value,allowOther=true,complete=true) {
  const indexes=(labels,name)=>labels.flatMap((label,index)=>label===name?[index]:[]);
  const unique=matches=>matches.length===1?matches[0]:-1;
  const labels=options.map(degreeChoice), key=degreeChoice(value), level=degreeLevel(key);
  const exact=indexes(options.map(normalized),normalized(value));
  if(exact.length) return unique(exact);
  const named=indexes(labels,key);
  if(named.length) return unique(named);
  // A generic level ("Master") takes the only option at that level (BS/MS/PhD -> MS) when the whole list is shown.
  if(level&&key===level) return complete?unique(indexes(labels.map(degreeLevel),level)):-1;
  if(!level) return -1;
  const broad=indexes(labels,level);
  return broad.length?unique(broad):allowOther?unique(indexes(labels,'other')):-1;
}
export function pickDegree(options,value) {
  const found=pickWorkdayDegree(options,value,false);
  if(found>=0) return found;
  const key=degreeChoice(value), level=/^(associate|bachelor|master)\b/.exec(key)?.[1];
  if(!level||options.some(option=>degreeChoice(option)===key&&key!==level)) return -1;
  const standard=options.flatMap((option,index)=>normalized(option)===level+' s degree'?[index]:[]);
  const broad=options.filter(option=>degreeChoice(option)===level);
  return standard.length===1&&broad.length>1&&new Set(broad.map(normalized)).size===broad.length?standard[0]:-1;
}
export const degreeSearch=value=>/^(associate|bachelor|master|doctor)\b/.exec(degreeChoice(value))?.[1]??value;

export function pickWorkdayStudy(options,value) {
  const key=text=>normalized(String(text).replace(/&/g,' and '));
  const names=text=>[key(text),key(String(text).replace(/^([^,]+),\s*([^,]+)$/,'$2 $1'))];
  const expected=names(value);
  const match=options.flatMap((name,index)=>names(name).some(label=>expected.includes(label))?[index]:[]);
  return match.length===1?match[0]:-1;
}
export const requiredLabel=label=>/(?:[*✱]|\(required\))\s*$/i.test(String(label??'').trim());
export const cleanLabel=label=>String(label??'').replace(/\s*(?:[*✱]|\(required\))\s*$/i,'').trim();
export const ANSWER_QUESTION_LIMIT=2400;

// Offer short answers separately from profile data.
export function learnable(row) {
  if(!row.label||!row.value||row.byMeshJob||['password','file','skill-picker'].includes(row.type)||todayValue(row)) return false;
  if(workdayConsent(row)?row.type!=='checkbox'&&!binaryField(row):row.consent&&!notificationPreference(row)) return false;
  if(fieldKey(row)||String(row.value).length>400||cleanLabel(row.label).length>(row.workday?ANSWER_QUESTION_LIMIT:300)) return false;
  return !structuredValue(row.value);
}
