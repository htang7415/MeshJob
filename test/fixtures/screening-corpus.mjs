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
  formerEmployee:'Have you previously worked for this employer?',
  businessInterest:'Do you have an ownership or financial interest in a business partner of this company?',
  conflict:'Do you have a conflict of interest with this company?',
  noncompete:'Are you bound by a non-compete agreement?',
  nonsolicit:'Are you bound by a non-solicitation agreement?',
  noncompeteOrNonsolicit:'Are you bound by a non-compete or non-solicitation agreement?',
  obligations:'Do you have a non-compete, non-solicitation, or other obligation that would limit your ability to perform this job?',
  government:'Are you or have you ever been a government employee?',
  governmentUS:'Are you a current or former employee of the United States government?',
  clearance:'Do you hold any current security clearance?',
  clearanceLevel:'What is your current security clearance level?',
  background:'Are you willing to undergo a background check?',
  drug:'Are you willing to take a drug test?',
  relocation:'Are you open to relocation?',
  travel:'Are you willing to travel for work?',
  hybrid:'Are you willing to work a hybrid schedule?',
  criminal:'Have you ever been convicted of a crime?',
  office:'How many days a week can you work in the office?',
  start:'When are you available to start full-time work?',
  notice:'What is your notice period?',
  salary:'What are your salary expectations?',
  source:'How did you hear about us?',
  referral:'Who referred you to this position?',
  education:'What is your highest completed level of education?',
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
  age:'Yes',legalAge:'Yes',diploma:'Yes',relatives:'No',noncompete:'No',nonsolicit:'No',noncompeteOrNonsolicit:'No',obligations:'No',
  formerEmployee:'No',businessInterest:'No',conflict:'No',travel:'Yes',criminal:'No',
  government:'No',governmentUS:'No',clearance:'No',clearanceLevel:'None',background:'Yes',drug:'Yes',relocation:'Yes',
  office:'3 days',start:'2035-06-01',salary:'145000',source:'LinkedIn',sms:'No',gender:'Male',race:'Asian',
  notice:'2 weeks',referral:'Sam Example',education:'Bachelor’s degree',
  hispanic:'No',veteran:'Not a veteran',disability:'No',lgbtq:'No',orientation:'Heterosexual',pronouns:'He/him',
  citizenship:'Canada'
};
const companyKeys=['formerEmployee','businessInterest','conflict'];
export const fakeAnswers=Object.entries(values).map(([key,value])=>({
  id:'fixture-'+key,question:questions[key],questionKey:questions[key].toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),
  value,type:'any',scope:companyKeys.includes(key)?'company':key==='referral'?'role':'global',
  context:companyKeys.includes(key)?company:key==='referral'?'fixture-role':'',verified:true,revision:1
}));
fakeAnswers.push({id:'fixture-role-answer',question:'Are you available for an evening shift?',
  questionKey:'are you available for an evening shift',value:'No',type:'any',scope:'role',context:'fixture-role',verified:true,revision:1});

const yesNo=['Yes','No'];
const presetOptions=key=>ANSWER_PRESETS.find(preset=>preset.question===questions[key])?.choices??yesNo;
const caseOf=(id,topic,provider,type,label,{key=topic,options=presetOptions(key),expected=values[key],derive,reason,providerOnly=false,negativeOnly=false}={})=>({
  id,topic,provider,type,label,options,canonical:questions[key]??null,expected:expected??null,
  ...(derive?{derive}:{}),...(reason?{reason}:{}),...(providerOnly?{providerOnly}:{}),...(negativeOnly?{negativeOnly}:{})
});
const blank=(id,topic,provider,type,label,reason,options=yesNo)=>caseOf(id,topic,provider,type,label,{options,expected:null,reason});

// Representative ATS-style paraphrases supplement the captured prompts below.
const variants={
  authorization:[
    'Do you have the legal right to work in the United States?',
    'Can you work legally in the U.S.? Please select.',
    'Are you authorized to work in this country (e.g., on a valid work permit)?',
    'I am legally authorized to work in the United States.'
  ],
  now:[
    'Do you need a company to sponsor your work visa at present?',
    'Do you currently need employer sponsorship to work in the United States? Please select one.',
    'Will you need visa sponsorship now (e.g., H-1B)?',
    `Do you currently require ${company} to sponsor your employment visa?`
  ],
  future:[
    'Would you need visa sponsorship in the future?',
    `Will you require employer sponsorship from ${company} in the future?`,
    'Will you need a work visa sponsorship in the future (such as an H-1B)?',
    'Will you need employer sponsorship in the future? Please select.',
    'I require employer sponsorship in the future.'
  ],
  combined:[
    'Do you now, or will you in the future, require immigration sponsorship to work in the U.S.?',
    `Will you require ${company} to sponsor your employment visa, now or in the future?`
  ],
  visa:['Which visa type do you currently hold?', 'Visa classification', 'Type of work visa held'],
  basis:[
    'U.S. work authorization basis', 'What is the basis of your work authorization?',
    'What is the basis of your U.S. work authorization? Please select.', 'Authorization basis (United States)'
  ],
  age:[
    'Are you 18 or older?', 'Are you over the age of 18?', 'Are you at least 18 years old? Please select.',
    'At the time of this application, are you at least 18 years of age?'
  ],
  legalAge:[
    'Are you of legal working age in the United States?', 'Are you of legal age to work in the U.S.?',
    'Are you of legal age to work in the United States? Please select.'
  ],
  diploma:[
    'Do you have a completed high school diploma or GED?', 'Do you have a GED or a high school diploma?',
    'Have you earned a high school diploma or GED? (For example, a GED certificate.)',
    'Do you have a high school diploma or equivalent GED? Please select.'
  ],
  relatives:[
    'Are you related to a current employee of this organization?',
    `Are you related to an employee currently working for ${company}?`,
    'Do you have any relatives employed by this company?',
    `Do any of your family members currently work at ${company}? Please select one.`
  ],
  formerEmployee:[
    'Have you previously worked for this employer?',
    `Did you ever work for ${company}?`, 'Were you previously employed by this company?',
    `Have you ever been an employee of ${company}? Please select one.`
  ],
  noncompete:[
    'Are you bound by a non-compete agreement?', 'Are you currently bound by any non-competition agreements?',
    'Are you subject to an agreement with your current or former employer that contains non-compete provisions?',
    'Are you bound by a non-compete agreement (e.g., with a former employer)?'
  ],
  nonsolicit:[
    'Are you bound by a non-solicitation agreement?', 'Are you currently subject to any non-solicitation agreements?',
    'Do you have a non-solicitation agreement?', 'Are you bound by any non-solicitation agreements? Please select.'
  ],
  noncompeteOrNonsolicit:[
    'Are you bound by a non-compete or non-solicitation agreement?',
    'Are you currently subject to a non-solicitation or non-competition agreement?',
    'Do you have any non-compete or non-solicitation agreements?',
    'I am bound by a non-compete or non-solicitation agreement.',
    'Are you subject to any non-solicitation or non-compete agreements? Please select.'
  ],
  obligations:[
    'Do you have a non-compete, non-solicitation, or other obligation that would limit your ability to perform this job?',
    'Do you have any non-competition, non-solicitation, or other obligations that could limit your ability to accept this position?'
  ],
  businessInterest:[
    `Are you an owner or investor in a company that does business with ${company}?`,
    'Do you have an ownership interest in a business partner of this company?',
    `Do you hold a financial stake in an organization doing business with ${company}?`,
    'I have an ownership or financial interest in a business partner of this employer.',
    `Are you an investor in any business that does business with ${company}? Please select.`
  ],
  conflict:[
    'Do you have a conflict of interest with this company?',
    `Are you aware of any conflicts of interest with ${company}?`,
    'Do you have any actual or potential conflicts of interest with this employer? Please select.',
    `I have a conflict of interest with ${company}.`,
    'Are you aware of a conflict of interest with this organization?'
  ],
  government:[
    'Are you a current or former government employee?', 'Have you ever worked for the government?',
    'Have you previously been employed by a government?', 'Have you ever been a government employee? Please select.'
  ],
  governmentUS:[
    'Are you currently or have you ever been a U.S. government employee?',
    'Have you ever worked for the United States government?', 'Have you ever been employed by the U.S. government?',
    'Are you a current or former employee of the U.S. government? Please select one.'
  ],
  clearance:[
    'Do you currently hold a security clearance?', 'Do you possess an active security clearance?',
    'Do you have a security clearance (e.g., Secret or Top Secret)?', 'Do you hold any current security clearance? Please select.'
  ],
  clearanceLevel:[
    'Current security clearance level', 'What level of security clearance do you currently hold?',
    'Please indicate your current clearance level.', 'What is your current level of security clearance?'
  ],
  background:[
    'Do you authorize a background check?', 'Are you able to pass a background check?',
    'Will you complete a pre-employment background screening?', 'Can you undergo a background investigation? Please select.'
  ],
  drug:[
    'Will you submit to a drug screen?', 'Are you able to take a pre-employment drug test?',
    'Can you complete a drug screening?', 'Are you willing to undergo a drug test? Please select one.'
  ],
  criminal:[
    'Have you ever been convicted of a crime?', 'Have you been convicted of any criminal offense?',
    'Do you have any criminal convictions?', 'Have you ever received a criminal conviction?',
    'I have a criminal conviction. Please select.'
  ],
  relocation:[
    'Are you willing to relocate? Please select.', 'If offered the job, are you open to relocation?',
    'Can you relocate for this position?'
  ],
  travel:[
    'Are you willing to travel for work?', 'Would you be open to travel for business?', 'Can you travel as required?',
    'I am willing to travel for this role.', 'Willingness to travel (e.g., for client meetings). Please select.'
  ],
  hybrid:[
    'Are you open to working a hybrid schedule?', 'Can you work a hybrid work arrangement?',
    'I am willing to work a hybrid schedule for this role.', 'Would you be comfortable with a hybrid work model?',
    'Are you willing to work a hybrid schedule? Please select.'
  ],
  office:[
    'Are you able to work on-site 3 days per week?', 'Would you be comfortable coming into the office three days per week?',
    'Can you meet the requirement to work in person 3 days a week? Please select.'
  ],
  start:[
    'When can you start working full-time?', 'When would you be available to start full-time?',
    'Earliest available start date', 'When could you start this job? Please select.'
  ],
  notice:[
    'What is your notice period?', 'What is your current notice period with your current employer?',
    'How much notice do you need to give your current employer?', 'Please indicate your required notice period.',
    'Notice period (e.g., 2 weeks). Please select.'
  ],
  salary:[
    'Desired annual compensation', 'What salary range are you looking for?', 'What annual base pay do you expect?',
    'What is your salary requirement? Please select.'
  ],
  source:[
    `How did you hear about ${company}?`, 'Tell us how you first learned about this opening.',
    'How did you find this position? Please select one.'
  ],
  referral:[
    'If you were referred, who referred you?', 'Please provide the name of the employee who referred you.',
    'Employee referral name', 'Name of the person who referred you',
    'Who referred you to this position? Please select one.'
  ],
  sms:[
    'Do you consent to receive text messages about your application?',
    'Would you like to receive SMS updates regarding this application?',
    'May we send you text messages about this application?',
    'I opt in to receive recruiting text messages for this application. Please select.'
  ],
  gender:['Gender identity', 'I identify my gender as', 'What is your gender identity?', 'What is your gender? Please select.'],
  race:['Race/Ethnicity', 'I identify my race as', 'Which ethnicity best describes you?'],
  hispanic:['Are you Hispanic/Latino?', 'Hispanic or Latino', 'Are you of Hispanic or Latino origin?', 'Are you Hispanic or Latino? Please select.'],
  veteran:['Veteran status', 'Are you a veteran?', 'Do you identify as a protected veteran?', 'Please confirm your veteran status.'],
  disability:['Disability status', 'Do you have a disability?', 'I have a disability', 'Please select your disability status.'],
  lgbtq:['LGBTQ+ self-identification', 'Do you identify as LGBTQ+?', 'I consider myself a member of the LGBTQ+ community', 'LGBTQ+ status. Please select.'],
  orientation:['Sexual orientation', 'I identify my sexual orientation as', 'How would you describe your sexual orientation?', 'Please indicate your sexual orientation.'],
  pronouns:['Pronouns', 'What are your pronouns?', 'Preferred gender pronouns', 'What are your preferred pronouns? Please select.'],
  citizenship:['Do you hold U.S. citizenship?', 'Are you a U.S. citizen? Please select.', 'Are you a citizen of Canada? (For example, by birth or naturalization.)'],
  education:[
    'What is your highest completed level of education?', 'Highest education level attained',
    'What is the highest degree you have earned?', 'Level of education completed',
    'Please select your highest level of education completed.'
  ]
};
const menus={
  salary:['125000','145000','165000'], source:['Company website','LinkedIn','Employee referral'],
  start:['2035-05-01','2035-06-01','2035-07-01'], notice:['None','2 weeks','4 weeks'],
  referral:['Sam Example','Someone else'], education:['High school','Bachelor’s degree','Master’s degree'],
  clearanceLevel:['None','Secret','Top Secret']
};

export const hybridAnswer={id:'fixture-hybrid',question:questions.hybrid,questionKey:'are you willing to work a hybrid schedule',
  value:'Yes',type:'any',scope:'global',context:'',verified:true,revision:1};

export const screeningCorpus=[
  caseOf('auth-us','authorization','greenhouse','radio','Are you currently authorized to work in the U.S.?',{options:['No, I am not authorized','Yes, I am authorized']}),
  caseOf('auth-job-country','authorization','workable','radio','Are you authorized to work in the country where this job is located?'),
  caseOf('auth-oracle','authorization','oracle','select','WORK AUTHORIZATION - U.S. Part I: Are you legally authorized to work in the United States?'),
  caseOf('sponsor-now','now','ashby','radio','Do you currently require visa sponsorship?'),
  caseOf('sponsor-future','future','workday','combobox','Will you require sponsorship for employment visa status in the future?'),
  caseOf('sponsor-combined','combined','greenhouse','radio','Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?',{expected:'Yes',derive:'sponsorship'}),
  caseOf('sponsor-workable-authorization','combined','workable','radio','Will you require work authorization of any kind?',{options:['YES','NO'],expected:'Yes',derive:'sponsorship'}),
  caseOf('sponsor-workable-require','combined','workable','select','Do you require work authorization of any kind?',{expected:'Yes',derive:'sponsorship'}),
  caseOf('sponsor-workable-need','combined','workable','combobox','Will you need work authorization?',{expected:'Yes',derive:'sponsorship'}),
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
  caseOf('government-us','governmentUS','workday','combobox',questions.governmentUS),
  caseOf('clearance-active','clearance','workday','combobox','Do you hold a valid security clearance?'),
  caseOf('clearance-level','clearanceLevel','icims','select',questions.clearanceLevel),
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
  ...Object.entries(variants).flatMap(([key,labels],group)=>labels.map((label,index)=>caseOf(
    `${key}-wording-${index+1}`,key,providers[(group+index)%providers.length],choiceTypes[(group+index)%choiceTypes.length],label,{
      ...(menus[key]?{options:menus[key]}:{}),
      ...(key==='combined'?{expected:'Yes',derive:'sponsorship'}:{}),
      ...(key==='office'?{options:yesNo,expected:'Yes',derive:'office:3'}:{}),
      ...(key==='relatives'?{derive:'relatives'}:{}),
      ...(key==='hybrid'?{expected:'Yes',derive:'hybrid'}:{}),
      ...(key==='citizenship'?{options:yesNo,expected:index===2?'Yes':'No',derive:index===2?'citizen:Canada':'citizen:United States'}:{})
    }
  ))),
  caseOf('sponsor-negative','future','smartrecruiters','combobox','Will you NOT require visa sponsorship in the future? Please select one.',{expected:'No'}),
  blank('auth-sponsor-compound','authorization','greenhouse','radio','Are you authorized to work in the US and will you require sponsorship?','Two distinct work eligibility questions'),
  blank('foreign-work-auth','authorization','workable','radio','Are you legally authorized to work in Canada?','US authorization does not answer foreign authorization'),
  caseOf('age-compound','age','greenhouse','radio','Are you at least 18 years old and legally authorized to work in the US?',{derive:'ageAuthorization'}),
  blank('immigration-filing','combined','workday','combobox','Do you now or in the future require any immigration filing or visa sponsorship to maintain work authorization?','Immigration filings are broader than sponsorship'),
  blank('visa-ambiguous','visa','oracle','select','What is your work authorization?','Could ask for visa type, basis, or eligibility',['Yes','No','F-1 OPT','Work visa']),
  blank('owner-investor','relatives','smartrecruiters','radio',`Are you an owner, or investor, or are otherwise affiliated with a company that does business with ${company}?`,'No equivalent answer for business interests'),
  blank('customer-relative','relatives','workday','combobox',`To the best of your knowledge, are you related to an employee of a customer, or a government official, who has direct business interactions with ${company}?`,'Customer and government relationships are distinct'),
  caseOf('noncompete-explain','noncompete','smartrecruiters','radio','Are you bound by a non-compete agreement? If yes, please explain.',{negativeOnly:true}),
  caseOf('relatives-list','relatives','workday','combobox',`Do you have any relatives employed by ${company}? If yes, please list.`,{derive:'relatives',negativeOnly:true}),
  blank('government-recent','government','workday','combobox','In the last five years, have you been an employee of the United States federal, state or local government or a member of the United States armed forces?','Includes military service and a time limit'),
  blank('drug-consent','drug','lever','radio','Do you consent to a drug screening?','Consent requires a separate confirmation'),
  blank('past-drug-result','drug','icims','select','Have you ever failed a drug test?','Willingness says nothing about past results'),
  blank('past-background-result','background','icims','select','Have you ever failed a background check?','Willingness says nothing about past results'),
  blank('criminal-felony','criminal','icims','select','Have you ever been convicted of a felony?','Felony convictions are narrower than all criminal convictions'),
  blank('travel-threshold','travel','workday','combobox','Can you travel 75% of the time?','General travel willingness does not establish availability for a percentage'),
  blank('different-partner','businessInterest','lever','radio','Do you have an ownership interest in a business partner of Unrelated Employer?','Company-scoped answer refers to a different employer'),
  blank('referral-binary','referral','ashby','radio','Were you referred by a current employee?','Employee referral status differs from the referrer’s name'),
  blank('notice-vs-start','notice','greenhouse','radio','Are you available to start within the next 14 days?','Notice period does not establish availability by a deadline'),
  blank('hybrid-weekends','hybrid','ashby','radio','Are you willing to work a hybrid schedule with rotating weekends?','General hybrid willingness does not establish weekend availability'),
  blank('salary-range-acceptance','salary','ashby','radio','Are you comfortable interviewing for the salary outlined in the job description?','Acceptance of an unspecified range'),
  blank('sms-bundled','sms','smartrecruiters','radio','Do you consent to text messages and marketing?','Mixed application and marketing consent',['Yes, send text messages and marketing','No, do not send text messages and marketing'])
];
