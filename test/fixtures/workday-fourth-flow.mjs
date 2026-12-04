export const contact = {
  before:{phone:'555-0100',email:'test.applicant@example.com',phoneCountry:'+1'},
  after:{phone:'312-555-0147',email:'test.applicant@example.net',phoneCountry:'+1'},
  dialing:'United States of America (+1)',
  rockwellReadback:'5550100',
  rows:[
    {id:'field-phone',domId:'phoneNumber--phoneNumber',name:'phoneNumber',label:'Phone Number',type:'text',workday:true},
    {id:'field-email',domId:'emailAddress',name:'emailAddress',label:'Email',type:'email',workday:true}
  ]
};

export const rejectedDraft = {
  application:'https://crowdstrike.wd5.myworkdayjobs.com/Careers/job/US/Engineer_R123/apply',
  endpoint:'/wday/calypso/cxs/jobapplication/crowdstrike/package/fixture-draft/validate',
  companion:'/wday/calypso/cxs/jobapplication/crowdstrike/jobapplication/fixture-draft/phonenumber',
  reference:'VPS|11111111-2222-4333-8444-555555555555'
};
