import assert from 'node:assert/strict';
import test from 'node:test';
import { createFillPlan, pickBinaryOption, screeningQuestion, sponsorshipQuestion, workQuestion } from '../src/form-rules.js';
import { atsFixture, greenhouseQuestions, smartRecruitersScreeningLabels, workableAuthorizationField } from './fixtures/ats-autofill.mjs';
import { employerSupportField, questionnaires } from './fixtures/workday-application-questions.mjs';

const saved=(questionKey,value)=>({questionKey,value,scope:'global',verified:true,type:'any'});
const answers=[
  saved('Do you currently require employer sponsorship in the United States?','Yes'),
  saved('Will you require employer sponsorship in the United States in the future?','Yes'),
  saved('Are you legally authorized to work in the United States?','Yes'),
  saved('United States: Authorization basis','Student visa (F-1 OPT or CPT)')
];
const job={countries:['United States']};
const yesNo=['No','Yes'];
const descriptions={
  authorization:['No, I am not authorized','Yes, I am authorized'],
  sponsorship:['No, I will not require sponsorship','Yes, I will require sponsorship']
};
const types=['radio','select','combobox'];

const authorization=[
  'Are you legally authorized to work in the United States?',
  "Are you authorized to work in the job's location?",
  'Are you legally eligible to work in the US without restriction?',
  'Are you currently authorized to work in the U.S.?',
  'Are you legally authorized to work in the country in which this job is located?',
  'Are you authorized to work in the United States? (i.e. do you have a valid work permit?)?',
  'Are you (for example through a valid work permit?) authorized to work in the United States?',
  'Are you authorized to work (including on a student visa) in the United States?',
  'Are you authorized to work in the United States (such as on a valid work permit)?'
];
const sponsorship=[
  'Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?',
  'Do you require visa sponsorship?',
  'Will you now, or in the future, require sponsorship for employment visa status?',
  'Do you now, or will you in the future, require immigration sponsorship to work in the US?',
  'Will you require sponsorship to continue or extend your current work authorization status?',
  'Would you need sponsorship (e.g., H-1B) to work for us?',
  'Do you require visa sponsorship? (for example an H-1B petition)',
  'Do you require sponsorship (e.g. H-1B?) to work for us?',
  'Will you require sponsorship? (including for an employment visa (such as H-1B))?'
];
const fixtureCases=[
  ['greenhouse','sponsorship',greenhouseQuestions.find(field=>field.key==='sponsorship').label],
  ['smartrecruiters','authorization',smartRecruitersScreeningLabels.authorization],
  ['smartrecruiters','sponsorship',smartRecruitersScreeningLabels.sponsorship],
  ['smartrecruiters','sponsorship','Will you now or in the future require sponsorship or help to work in the country in which you are applying? (e.g. Visa or work permit)?'],
  ['workable','authorization',workableAuthorizationField.label],
  ['workday','sponsorship',employerSupportField.label],
  ['oracle','authorization','WORK AUTHORIZATION - U.S. Part I: Are you legally authorized to work in the United States?'],
  ['oracle','sponsorship','WORK AUTHORIZATION - U.S. Part II: Will you now or in the future require sponsorship for employment visa status? (e.g., H-1B Visa Status?)'],
  ['oracle','sponsorship','Will you now or in the future require visa sponsorship (e.g., H-1B or another employer-sponsored work authorization) to work in the United States?'],
  ...questionnaires.flatMap(({fields})=>fields.flatMap(([label])=>{
    if(/^(?:10\) \* )?Are you (?:currently authorized|authorized|eligible) to work/.test(label)) return [['workday','authorization',label]];
    if(/^(?:11\) \* Do you now, or in the future, require|Will you now or in the future require (?:work authorization )?sponsorship)/.test(label)) return [['workday','sponsorship',label]];
    return [];
  }))
];
for(const [provider,variant] of [['ashby',0],['lever',1],['icims',2],['oracle',2]]) {
  const {fields}=atsFixture(provider,variant);
  for(const {key,label} of fields.filter(field=>field.key in descriptions)) fixtureCases.push([provider,key,label]);
}

for(const [provider,intent,label] of [
  ...authorization.map(label=>['common','authorization',label]),
  ...sponsorship.map(label=>['common','sponsorship',label]),
  ...fixtureCases
]) {
  test(provider+' '+intent+' '+label,()=>{
    const posting=provider==='common'?job:{...job,provider};
    for(const type of types) {
      for(const options of [yesNo,descriptions[intent]]) {
        const [entry]=createFillPlan([{id:'work',label,type,options,required:true,oracle:provider==='oracle',workday:provider==='workday'}],{job:posting,answers});
        assert.deepEqual(entry,{id:'work',value:'Yes',authority:'verified',binary:true},type);
        assert.equal(options[pickBinaryOption(options,entry.value)],options[1],type);
      }
    }
  });
}

const abstaining=[
  ['common','Are you authorized to work in the United States? Will you need sponsorship?'],
  ['common','Are you authorized to work in the US and will you require sponsorship?'],
  ['common','Are you authorized to work in the US and do you require sponsorship for work authorization?'],
  ['common','Do you require visa sponsorship (e.g., H-1B)? Are you willing to relocate?'],
  ['common','Do you require visa sponsorship? (e.g. H-1B)? Do you require visa sponsorship?'],
  ['common','Do you require visa sponsorship? (Are you authorized to work in the US?)'],
  ['common','Are you authorized to work in the United States without sponsorship? Are you willing to relocate?'],
  ['common','Are you authorized to work in the US without restriction for any employer?'],
  ['common','Are you authorized to work in the US? (i.e. this includes Canada)?'],
  ['common','Are you legally authorized to work in Canada?'],
  ['common','Do you require visa sponsorship to work in Singapore?'],
  ['common','Will you require visa sponsorship to work in the United States or the United Kingdom?'],
  ['oracle','WORK AUTHORIZATION - U.S. Part II: Will you now or in the future require sponsorship for employment visa status? (e.g., H-1B Visa Status?) Are you authorized to work in the US?'],
  ['common','Do you require employer sponsorship? (i.e. support for STEM OPT or I-140 portability)'],
  ['workday',questionnaires.find(row=>row.company==='Workday').fields.find(([label])=>label.includes('any immigration filing'))[0]]
];
for(const [provider,label] of abstaining) {
  test('leave blank '+label,()=>{
    const posting=provider==='common'?job:{...job,provider};
    for(const type of types) {
      assert.deepEqual(createFillPlan([{id:'work',label,type,options:yesNo,oracle:provider==='oracle',workday:provider==='workday'}],{job:posting,answers}),[],type);
    }
  });
}

test('work question details preserve timing and the separate right to work without sponsorship rule',()=>{
  const timing=[
    ['Do you require sponsorship now? (e.g., H-1B)?','now'],
    ['Will you require sponsorship in the future? (such as an H-1B petition)?','future'],
    ['Do you require sponsorship (including a visa petition in the future)?',undefined]
  ];
  for(const [label,expected] of timing) assert.equal(workQuestion(label,job)?.timing,expected,label);
  const field={id:'work',label:'Are you authorized to work in the US without sponsorship? (e.g. an employer petition)?',type:'radio',options:yesNo};
  assert.deepEqual(createFillPlan([field],{job,answers}),[{id:'work',value:'No',authority:'verified'}]);
});

test('requiring work authorization uses the combined US sponsorship answer',()=>{
  const posting={...job,provider:'workable'};
  const country='United States';
  const authorizationOnly=answers.filter(row=>row.questionKey.startsWith('Are you'));
  const noSponsorship=answers.slice(0,2).map(row=>({...row,value:'No'}));
  const labels=[
    'Will you require work authorization of any kind?',
    'Do you require work authorization of any kind?',
    'Will you require any kind of work authorization?',
    'Will you need work authorization?',
    'Will you need work authorization to work in the United States?'
  ];
  for(const label of labels) {
    assert.deepEqual(workQuestion(label,posting),{
      intent:'sponsorship',country,question:sponsorshipQuestion(country),timing:undefined
    },label);
    for(const type of types) {
      const options=type==='radio'?['YES','NO']:yesNo;
      const field={id:'work',label,type,options,required:true};
      const plan=rows=>createFillPlan([field],{job:posting,answers:rows});
      for(const [rows,value] of [[answers,'Yes'],[[...noSponsorship,...authorizationOnly],'No']]) {
        const [entry]=plan(rows);
        assert.deepEqual(entry,{id:'work',value,authority:'verified',binary:true},label);
        assert.equal(options[pickBinaryOption(options,entry.value)].toLowerCase(),value.toLowerCase(),type);
      }
      assert.deepEqual(plan(authorizationOnly),[],label);
      assert.deepEqual(plan([noSponsorship[0],...authorizationOnly]),[],label);
    }
  }
  const authorization='Are you authorized to work in the United States?';
  assert.equal(workQuestion(authorization,posting)?.intent,'authorization');
  assert.deepEqual(createFillPlan([{id:'work',label:authorization,type:'radio',options:yesNo}],
    {job:posting,answers:noSponsorship}),[]);
  for(const label of [
    'Will you need work authorization to work in Canada?',
    'Do you require any kind of work authorization in the United Kingdom?',
    'Will you require work authorization of any kind (Canada)?'
  ]) {
    assert.equal(workQuestion(label,posting),null,label);
    assert.deepEqual(createFillPlan([{id:'work',label,type:'radio',options:yesNo}],{job:posting,answers}),[],label);
  }
});

test('screening tolerates marked examples and abstains on a second question',()=>{
  assert.equal(screeningQuestion('Do you have a high school diploma or GED? (for example, a GED certificate?)?')?.kind,'diploma');
  assert.equal(screeningQuestion('Do you have (including an active clearance?) a valid security clearance?')?.kind,'clearance');
  assert.equal(screeningQuestion('Do you require employer sponsorship? (i.e. support for STEM OPT or I-140 portability)')?.kind,'immigration');
  assert.equal(screeningQuestion('Do you have a valid security clearance? Do you need visa sponsorship?'),null);
  assert.equal(screeningQuestion('Are you currently a contractor with an active company account? Do you have a diploma?'),null);
});
