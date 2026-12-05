// Labels from the checked-in ATS fixtures and application captures, plus representative
// variants and negative controls. Employer names are replaced with Example Systems.
import { ANSWER_PRESETS, CITIZENSHIPS, authorizationQuestion, sponsorshipQuestion } from '../../src/form-rules.js';

export const providers=['greenhouse','lever','ashby','workday','smartrecruiters','workable','icims','oracle'];
export const choiceTypes=['radio','select','combobox'];
export const company='Example Systems';
export const country='United States';
export const usJob=provider=>({id:'fixture-role',company,provider,title:'Software Engineer',location:'Austin, TX',countries:[country]});
export const fakeProfile={experience:[{employer:'Previous Employer'}]};
export const questions={
  authorization:authorizationQuestion(country),
  now:sponsorshipQuestion(country,'now'),
  future:sponsorshipQuestion(country,'future'),
  combined:sponsorshipQuestion(country),
  visa:'United States: Work permit or visa type',
  basis:'United States: Authorization basis',
  age:'Are you at least 18 years of age?',
  legalAge:'Are you of legal age to work in the United States?',
  diploma:'Do you have a completed high school diploma or GED?',
  relatives:'Do you have relatives working at this company?',
  noncompete:'Are you bound by a non-compete agreement?',
  nonsolicit:'Are you bound by a non-solicitation agreement?',
  obligations:'Do you have a non-compete, non-solicitation, or other obligation that would limit your ability to perform this job?',
  government:'Are you or have you ever been a government employee?',
  governmentUS:'Are you a current or former employee of the United States government?',
  clearance:'Do you hold any current security clearance?',
  clearanceLevel:'What is your current security clearance level?',
  background:'Are you willing to undergo a background check?',
  drug:'Are you willing to take a drug test?',
  relocation:'Are you open to relocation?',
  office:'How many days a week can you work in the office?',
  start:'When are you available to start full-time work?',
  salary:'What are your salary expectations?',
  source:'How did you hear about us?',
  sms:'Text message updates about your applications',
  gender:'What is your gender?',
  race:'How would you identify your race?',
  hispanic:'Are you Hispanic or Latino?',
  veteran:'Are you a veteran?',
  disability:'Do you have a disability?',
  lgbtq:'Do you identify as LGBTQ+?',
  orientation:'How would you describe your sexual orientation? (Mark all that apply)',
  pronouns:'What are your pronouns?',
  citizenship:CITIZENSHIPS
};
const values={
  authorization:'Yes',now:'Yes',future:'Yes',visa:'F-1 OPT',basis:'Student visa (F-1 OPT or CPT)',
  age:'Yes',legalAge:'Yes',diploma:'Yes',relatives:'No',noncompete:'No',nonsolicit:'No',obligations:'No',
  government:'No',governmentUS:'No',clearance:'No',clearanceLevel:'None',background:'Yes',drug:'Yes',relocation:'Yes',
  office:'3 days',start:'2035-06-01',salary:'145000',source:'LinkedIn',sms:'No',gender:'Male',race:'Asian',
  hispanic:'No',veteran:'Not a veteran',disability:'No',lgbtq:'No',orientation:'Heterosexual',pronouns:'He/him',
  citizenship:'Canada'
};
export const fakeAnswers=Object.entries(values).map(([key,value])=>({
  id:'fixture-'+key,question:questions[key],questionKey:questions[key].toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),
  value,type:'any',scope:'global',context:'',verified:true,revision:1
}));
fakeAnswers.push({id:'fixture-role-answer',question:'Are you available for an evening shift?',
  questionKey:'are you available for an evening shift',value:'No',type:'any',scope:'role',context:'fixture-role',verified:true,revision:1});

const yesNo=['Yes','No'];
const presetOptions=key=>ANSWER_PRESETS.find(preset=>preset.question===questions[key])?.choices??yesNo;
const caseOf=(id,topic,provider,type,label,{key=topic,options=presetOptions(key),expected=values[key],derive,reason,providerOnly=false}={})=>({
  id,topic,provider,type,label,options,canonical:questions[key]??null,expected:expected??null,
  ...(derive?{derive}:{}),...(reason?{reason}:{}),...(providerOnly?{providerOnly}:{})
});
const blank=(id,topic,provider,type,label,reason,options=yesNo)=>caseOf(id,topic,provider,type,label,{options,expected:null,reason});

export const screeningCorpus=[
  caseOf('auth-us','authorization','greenhouse','radio','Are you currently authorized to work in the U.S.?',{options:['No, I am not authorized','Yes, I am authorized']}),
  caseOf('auth-job-country','authorization','workable','radio','Are you authorized to work in the country where this job is located?'),
  caseOf('auth-oracle','authorization','oracle','select','WORK AUTHORIZATION - U.S. Part I: Are you legally authorized to work in the United States?'),
  caseOf('sponsor-now','now','ashby','radio','Do you currently require visa sponsorship?'),
  caseOf('sponsor-future','future','workday','combobox','Will you require sponsorship for employment visa status in the future?'),
  caseOf('sponsor-combined','combined','greenhouse','radio','Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?',{expected:'Yes',derive:'sponsorship'}),
  caseOf('sponsor-example','combined','smartrecruiters','select','Will you now or in the future require sponsorship or help to work in the country in which you are applying? (e.g. Visa or work permit)?',{expected:'Yes',derive:'sponsorship'}),
  caseOf('sponsor-section','combined','oracle','select','WORK AUTHORIZATION - U.S. Part II: Will you now or in the future require sponsorship for employment visa status? (e.g., H-1B Visa Status?)',{expected:'Yes',derive:'sponsorship',providerOnly:true}),
  caseOf('visa-status','visa','lever','select','What is your current visa status?'),
  caseOf('visa-type','visa','icims','select','What is your current work visa type?'),
  caseOf('authorization-basis','basis','ashby','combobox','What is the basis of your current U.S. work authorization?'),
  caseOf('age-numbered','age','workday','combobox',"1) * As of today's date, are you 18 years of age or older?"),
  caseOf('age-words','age','workable','radio','When you apply are you at least eighteen years old?'),
  caseOf('age-country','legalAge','workday','combobox','Are you of legal age to work in the country in which this position will be based?',{}),
  caseOf('age-oracle','legalAge','oracle','select','Do you meet the legal minimum age requirement for the location of the position in which you are applying?',{providerOnly:true}),
  caseOf('school-ged','diploma','workday','combobox','Have you earned a high school diploma or GED?'),
  caseOf('relatives-conflict','relatives','smartrecruiters','radio',`To avoid a conflict of interest, we'd like to know if you are related to a current ${company} employee?`,{derive:'relatives'}),
  caseOf('related-employee','relatives','workday','combobox',`Are you related to a current ${company} employee?`,{derive:'relatives'}),
  caseOf('restrictions-offer','obligations','smartrecruiters','radio',`Are you currently bound by a non-competition agreement, or any other agreement or clause, that would restrict your ability to accept an employment offer from ${company}?`),
  caseOf('restrictions-duty','obligations','workday','combobox','Are you subject to any non-competition or other contractual or legal obligation that would prevent you from performing the duties of this position?'),
  caseOf('restrictions-alias','obligations','workday','combobox','Do you have any non-compete, non-solicitation or other obligations that would limit your ability to perform this role?'),
  caseOf('restrictions-narrow','noncompete','smartrecruiters','radio','Are you currently bound by a non-compete agreement?'),
  caseOf('restrictions-solicit','nonsolicit','workday','combobox','Are you currently subject to any agreement(s) with your current or former employer(s) that contain any non-solicitation provisions?'),
  caseOf('former-employer','formerEmployee','workday','combobox',`Are you a current or former employee of ${company}?`,{expected:'No',derive:'employment'}),
  caseOf('government-ever','government','workday','combobox','Are you currently serving or have you ever served as a government employee?'),
  caseOf('government-us','government','workday','combobox',questions.governmentUS,{key:'governmentUS'}),
  caseOf('clearance-active','clearance','workday','combobox','Do you hold a valid security clearance?'),
  caseOf('clearance-level','clearance','icims','select',questions.clearanceLevel,{key:'clearanceLevel'}),
  caseOf('background-process','background','workday','combobox','Are you willing to submit a background check during the hiring process?'),
  caseOf('drug-screen','drug','lever','radio','Would you be willing to take a pre-employment drug test?'),
  caseOf('relocate-role','relocation','ashby','radio','If selected for this position, would you be willing to relocate to the location where the role is based?'),
  caseOf('relocate-consider','relocation','workday','combobox','Would you consider relocating for this role?'),
  caseOf('office-days','office','ashby','radio','Can you work in the office three days per week?',{options:yesNo,expected:'Yes',derive:'office:3'}),
  caseOf('office-full','office','workable','radio','Are you comfortable with this role being fully on-site?',{options:yesNo,expected:'No',derive:'office:5'}),
  caseOf('start-earliest','start','ashby','combobox','If offered this position, what is your earliest available start date?',{options:['May 2035','June 2035','July 2035']}),
  caseOf('salary-target','salary','greenhouse','select','Please provide your target annual base salary in USD',{options:['125000','145000','165000']}),
  caseOf('source-learned','source','lever','combobox','Where did you first learn about this job?',{options:['Company website','LinkedIn','Employee referral']}),
  caseOf('source-application','source','workday','select','Application source',{options:['LinkedIn','Company website']}),
  caseOf('sms-recruiter','sms','workday','combobox','If you do not wish to receive text messages about this application, select decline.',
    {derive:'messaging',options:['I accept text messages regarding this role from the recruiter.','I do not want to be contacted by text message.']}),
  caseOf('gender-select','gender','lever','select','Please select your gender identity',{options:['Woman','Man','Non-binary','Prefer not to answer']}),
  caseOf('race-description','race','lever','radio','Please select your race',{options:['White (Not Hispanic or Latino) A person having origins in Europe','Asian (Not Hispanic or Latino) A person having origins in East Asia','Prefer not to answer']}),
  caseOf('race-voluntary','race','icims','select','For voluntary reporting, please indicate the race or ethnicity with which you most closely identify'),
  caseOf('hispanic-descent','hispanic','greenhouse','radio','Please indicate if you are of Hispanic or Latino descent'),
  caseOf('veteran-protected','veteran','workable','select','Please indicate your protected veteran status',{options:['I am a protected veteran','I am not a protected veteran','I decline to self-identify']}),
  caseOf('disability-status','disability','ashby','select','Voluntary self-identification of disability status',{options:['Yes, I have a disability','No, I do not have a disability','Prefer not to answer']}),
  caseOf('lgbtq-self-id','lgbtq','ashby','select','LGBTQIA+ status'),
  caseOf('orientation-select','orientation','workable','select','Please select your sexual orientation'),
  caseOf('pronouns-preferred','pronouns','lever','select','Please indicate your preferred pronouns'),
  caseOf('citizen-us','citizenship','oracle','select','Are you a citizen of the United States?',{options:yesNo,expected:'No',derive:'citizen:United States'}),
  caseOf('citizen-canada','citizenship','icims','select','Are you a citizen of Canada?',{options:yesNo,expected:'Yes',derive:'citizen:Canada'}),
  blank('auth-sponsor-compound','authorization','greenhouse','radio','Are you authorized to work in the US and will you require sponsorship?','Two distinct work eligibility questions'),
  blank('foreign-work-auth','authorization','workable','radio','Are you legally authorized to work in Canada?','US authorization does not answer foreign authorization'),
  blank('age-compound','age','greenhouse','radio','Are you at least 18 years old and legally authorized to work in the US?','Age and authorization are distinct'),
  blank('immigration-filing','combined','workday','combobox','Do you now or in the future require any immigration filing or visa sponsorship to maintain work authorization?','Immigration filings are broader than sponsorship'),
  blank('visa-ambiguous','visa','oracle','select','What is your work authorization?','Could ask for visa type, basis, or eligibility',['Yes','No','F-1 OPT','Work visa']),
  blank('owner-investor','relatives','smartrecruiters','radio',`Are you an owner, or investor, or are otherwise affiliated with a company that does business with ${company}?`,'No equivalent answer for business interests'),
  blank('customer-relative','relatives','workday','combobox',`To the best of your knowledge, are you related to an employee of a customer, or a government official, who has direct business interactions with ${company}?`,'Customer and government relationships are distinct'),
  blank('noncompete-explain','noncompete','smartrecruiters','radio','Are you bound by a non-compete agreement? If yes, please explain.','Requests a separate explanation'),
  blank('government-recent','government','workday','combobox','In the last five years, have you been an employee of the United States federal, state or local government or a member of the United States armed forces?','Includes military service and a time limit'),
  blank('drug-consent','drug','lever','radio','Do you consent to a drug screening?','Consent requires a separate confirmation'),
  blank('past-drug-result','drug','icims','select','Have you ever failed a drug test?','Willingness says nothing about past results'),
  blank('past-background-result','background','icims','select','Have you ever failed a background check?','Willingness says nothing about past results'),
  blank('hybrid-unspecified','office','ashby','radio','Are you willing to work a hybrid schedule?','No office day count'),
  blank('salary-range-acceptance','salary','ashby','radio','Are you comfortable interviewing for the salary outlined in the job description?','Acceptance of an unspecified range'),
  blank('sms-bundled','sms','smartrecruiters','radio','Do you consent to text messages and marketing?','Mixed application and marketing consent',['Yes, send text messages and marketing','No, do not send text messages and marketing'])
];
