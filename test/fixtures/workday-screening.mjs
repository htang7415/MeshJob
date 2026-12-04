export const screeningEmployer='Blue Cross and Blue Shield of Massachusetts, Inc.';
export const employerHistoryFields=[
  {id:'rockwell',type:'radio',company:'Rockwell Automation (USA)',label:'Have you previously worked for our organization?'},
  {id:'intel',type:'combobox',company:'Intel',label:'Are you currently or have you previously been directly employed, accepted an offer, or contracted with Intel or an Intel subsidiary?'},
  {id:'contract',type:'prompt',company:'Example Industries',label:'Have you previously contracted with Example Industries or its subsidiaries?'},
  {id:'current',type:'select',company:'Example Industries',label:'Are you a current employee of Example Industries?'},
  {id:'crowdstrike',type:'radio',company:'CrowdStrike',label:'Do you now or have you previously worked for CrowdStrike, Inc. or any of its subsidiaries?'}
];
export const screeningLabels={
  immigration:'Will you now or in the future require support or sponsorship for an immigration-related employment benefit? F or purposes of the above question, support or sponsorship includes but is not limited to an H-1B visa petition, an F-1 [STEM] OPT or I-140 portability.',
  diploma:'Do you have a completed high school diploma or GED?',
  prior:'Have you ever applied for work or been employed by Blue Cross Blue Shield of Massachusetts of any other Blue Cross Blue Shield entity before?',
  contractor:'Are you an ACTIVE contractor or Temp currently working for BCBSMA with an active LANID? (i.e. JSmith01)',
  relatives:'Do you have any Relatives or Affiliates working for Blue Cross Blue Shield of Massachusetts? A Relative/Affiliate is defined as an associate’s spouse, roommate, landlord-tenant or creditor-debtor.',
  obligations:'Are you subject to any non-competition or other contractual or legal obligation that would prevent you from performing, or limit your ability to perform, the duties of this position (e.g., a non-competition or non-solicitation agreement)?',
  salary:'What is your desired base salary?'
};

export const nationwideScreening={
  prior:'If you worked for Nationwide, was it as an associate, an intern, or a contractor/temporary?',
  essential:'Can you perform the essential functions of this position with or without reasonable accommodations?',
  office:"Some jobs require you to work in the office. If the job to which you're applying requires you to come into the office, are you able to meet the requirements with or without reasonable accommodations?",
  authorized:'Are you authorized to work in the U.S.?',
  now:'Employer sponsored work authorization includes, but is not limited to: H-1B, Form I-983 Training Plan for STEM OPT Students, Form I-485 Supplement J for job portability, Employer offer letter for TN status, and completing any other forms or contacting USCIS, any other U.S. governmental agency, or Designated School Officials on your behalf for employment authorization or immigration processing purposes. Do you require employer sponsorship for work authorization now?',
  future:'If Nationwide has determined this position is not eligible for employer sponsored work authorization that decision will not change. If you are hired and Nationwide is unable to reverify your work authorization by its expiration date, you will not be able to continue employment with Nationwide. Understanding that, will you require Nationwide to provide sponsorship for work authorization in the future as listed in the previous question?',
  relatives:'Do any of your family/household members currently work as a Nationwide Agent or as an associate of Nationwide or one of its affiliate companies? Click here for more information.',
  outside:'Do you currently have an outside business, or are you employed with another company, that you intend to continue?',
  noncompete:'Are you currently subject to any agreement(s) with your current or former employer(s) that contain any non-competition provisions?',
  nonsolicit:'Are you currently subject to any agreement(s) with your current or former employer(s) that contain any non-solicitation provisions?',
  board:'Are you serving on the board, or advisory board, of any private or public-for-profit company, organization, or institution - paid or unpaid?',
  sms:'Our recruiters may need to contact you about your application and the next steps in the process. If you do not wish to receive text messages about this application from a recruiter, you may choose to opt out of receiving text messages. Acceptance of text messages is not required to be considered for this role. Message and data rates may apply.'
};
export const nationwideRoles=['Associate','Contractor','Intern','I have never worked for/at Nationwide in any capacity.'];
export const nationwideSms=['I accept text messages regarding this role from the recruiter.','I do not want to be contacted by text message.'];

export const veteranLabel='If you believe you belong to any of the categories of protected veterans listed above, please indicate by checking the appropriate box.';
export const veteranOptions=[
  'I IDENTIFY AS ONE OR MORE OF THE CLASSIFICATIONS OF PROTECTED VETERANS LISTED ABOVE',
  'I IDENTIFY AS A VETERAN, JUST NOT A PROTECTED VETERAN',
  'I AM NOT A VETERAN',
  'I DO NOT WISH TO SELF-IDENTIFY'
];
export const verifiedScreeningLabels=company=>({
  employer:`Have you ever been an ${company} employee? Employment by any company or business that ultimately became a part of ${company} by virtue of mergers, acquisitions, joint ventures, or other corporate transactions would be applicable.`,
  relationships:`To help us avoid conflicts of interest in administering our employment policies regarding work assignments, please indicate if you have relatives or significant relationships with someone currently working at ${company}?`,
  authorized:'Are you currently authorized to work in the location to which you are applying?',
  future:'Will you require work authorization in the future?',
  us:'Are you a U.S. Citizen?',uk:'Are you a UK Citizen?',au:'Are you an Australian Citizen?',
  multi:'Do you hold citizenship or nationality in more than one country?',
  government:'Are you currently serving or have you ever served as a government employee?',
  military:'Are you actively serving as a member of the military (in any country)?',
  debarment:'Have you, at any time, been debarred or suspended from participation in government contracting or have you been notified that such action is pending?',
  obligations:`Do you have any contractual or other obligations that will restrict or impair you from performing this role at ${company}?`,
  clearance:'Do you have a current Security Clearance?',
  relocate:'Are you willing to relocate?'
});
