import assert from 'node:assert/strict';
import test from 'node:test';
import { createFillPlan, jobQuestion, pickRaceOption } from '../src/form-rules.js';
import { smartRecruitersRaceEntries } from './fixtures/ats-autofill.mjs';
import { choiceTypes, fakeAnswers, fakeProfile, hybridAnswer, providers, screeningCorpus, usJob } from './fixtures/screening-corpus.mjs';
import { plannedChoice, screeningField } from '../scripts/answers-audit.mjs';

test('a saved East Asian race fills the best available category across ATS choice controls',()=>{
  const description='Asian - A person having origins in any of the original peoples of the Far East, Southeast Asia, or the Indian subcontinent';
  const answers=fakeAnswers.filter(answer=>answer.id==='fixture-race').map(answer=>({...answer,value:'East Asian'}));
  const other=['White','Native Hawaiian or Other Pacific Islander','Two or More Races'];
  for(const type of choiceTypes) {
    for(const [options,expected] of [
      ...['Asian','Asian (Not Hispanic or Latino)',description,'Asian American'].map(label=>[[...other,label],label]),
      [['Asian','South Asian','East Asian',...other],'East Asian'],
      [smartRecruitersRaceEntries.map(([,label])=>label),'Asian'],
      [other,null]
    ]) {
      const field={id:'race',type,label:'Select Race/Ethnicity',options};
      const [entry]=createFillPlan([field],{answers,job:usJob('smartrecruiters')});
      assert.equal(plannedChoice(field,entry),expected,type+' '+options.join(', '));
    }
  }
  const field={id:'race',type:'combobox',label:'Select Race/Ethnicity',options:[]};
  const [entry]=createFillPlan([field],{answers,job:usJob('smartrecruiters')});
  assert.equal(entry.race,true);
  assert.equal(plannedChoice({...field,options:smartRecruitersRaceEntries.map(([,label])=>label)},entry),'Asian');
});

test('race answers use safe category equivalents and keep exact labels first',()=>{
  for(const subgroup of ['East Asian','South Asian','Southeast Asian','Chinese','Indian','Japanese','Korean','Vietnamese','Filipino']) {
    assert.equal(pickRaceOption(['Asian','White'],subgroup),0,subgroup);
    assert.equal(pickRaceOption(['Asian',subgroup],subgroup),1,subgroup);
    assert.equal(pickRaceOption(['Two or More Races','Native Hawaiian or Other Pacific Islander'],subgroup),-1,subgroup);
  }
  for(const [value,option] of [['Caucasian','White'],['White/Caucasian/European','White'],['White','European'],
    ['Black/African American','Black or African American'],['Hispanic/Latino(a/x)','Hispanic or Latino']]) {
    assert.equal(pickRaceOption([option,'Two or More Races'],value),0,value);
  }
  assert.equal(pickRaceOption(['Asian American','Asian (Not Hispanic or Latino)','Asian'],'Asian'),2);
  assert.equal(pickRaceOption(['Two or More Races','Native Hawaiian or Other Pacific Islander'],'Asian'),-1);
});

const optionLabels={
  'auth-us':'Yes, I am authorized',
  'sponsor-workable-authorization':'YES',
  'start-earliest':'June 2035',
  'sms-recruiter':'I do not want to be contacted by text message.',
  'gender-select':'Man',
  'race-description':'Asian (Not Hispanic or Latino) A person having origins in East Asia',
  'veteran-protected':'I am not a protected veteran',
  'disability-status':'No, I do not have a disability'
};

test('screening topics have at least five distinct labels with a verified or derived pick',()=>{
  for(const [topic,rows] of Map.groupBy(screeningCorpus,row=>row.topic)) {
    assert.ok(new Set(rows.filter(row=>row.expected!==null).map(row=>row.label.toLowerCase())).size>=5,topic);
  }
});

for(const row of screeningCorpus) {
  test(`${row.provider} screening: ${row.id}`,()=>{
    for(const provider of providers) for(const type of choiceTypes) {
      const field=screeningField(row,provider,type);
      const answers=row.topic==='hybrid'?[...fakeAnswers,hybridAnswer]:fakeAnswers;
      const job=usJob(provider);
      const plan=createFillPlan([field],{answers,job,profile:fakeProfile});
      const control=provider+' '+type;
      if(row.expected===null||row.providerOnly&&provider!==row.provider) assert.deepEqual(plan,[],control);
      else {
        assert.equal(plan.length,1,control);
        assert.equal(plannedChoice(field,plan[0]),optionLabels[row.id]??row.expected,control);
        // Location-dependent legal age, office thresholds and individual citizenship use contextual rules.
        if(row.canonical&&!row.providerOnly&&!row.negativeOnly&&row.derive!=='ageAuthorization'&&!['legalAge','office','citizenship'].includes(row.topic)) {
          assert.equal(jobQuestion(field.label,job),jobQuestion(row.canonical,job),control);
        }
      }
    }
  });
}

test('age and US authorization require two verified Yes answers',()=>{
  const answers=fakeAnswers.filter(answer=>['fixture-age','fixture-authorization'].includes(answer.id));
  const job=usJob('greenhouse');
  const plan=(label,rows)=>createFillPlan([{id:'age-and-authorization',type:'radio',label,options:['Yes','No']}],{answers:rows,job});
  const label='Are you at least 18 years old and legally authorized to work in the US?';
  assert.equal(plan(label,answers)[0]?.value,'Yes');
  assert.equal(plan('Are you legally authorised to work in the U.S. and are you 18 or older?',answers)[0]?.value,'Yes');
  assert.equal(plan('Are you 18+ and eligible to work in the United States?',answers)[0]?.value,'Yes');
  assert.equal(plan('Are you at least 18 and do you have the legal right to work in the US?',answers)[0]?.value,'Yes');
  for(const answer of answers) {
    const other=answers.filter(row=>row!==answer);
    assert.deepEqual(plan(label,other),[]);
    assert.deepEqual(plan(label,[...other,{...answer,value:'No'}]),[]);
    assert.deepEqual(plan(label,[...other,{...answer,verified:false}]),[]);
  }
  assert.deepEqual(plan(label.replace(' and ',' or '),answers),[]);
  assert.deepEqual(plan(label.replace('18','21'),answers),[]);
  assert.deepEqual(plan(label.replace('US?','US and willing to relocate?'),answers),[]);
  assert.deepEqual(plan(label.replace('US?','US without sponsorship?'),answers),[]);
});

test('screening follow-ups use a verified No for the applicable question',()=>{
  const cases=[
    ['noncompete','Are you bound by a non-compete agreement? If yes, please explain.'],
    ['nonsolicit','Are you bound by a non-solicitation agreement? If so, please describe.'],
    ['formerEmployee','Have you previously worked for this employer? If yes, please provide details.'],
    ['government','Are you or have you ever been a government employee? If yes, provide additional details.'],
    ['relatives','Do you have relatives working at Example Systems? If yes, please list their names.']
  ];
  const job=usJob('workday');
  for(const [key,label] of cases) {
    const answer=fakeAnswers.find(row=>row.id==='fixture-'+key);
    const plan=(question,answers,company=job.company)=>createFillPlan([
      {id:key,type:'combobox',label:question,options:['Yes','No'],workday:true}
    ],{answers,job:{...job,company},profile:fakeProfile});
    assert.equal(plan(label,[answer])[0]?.value,'No',key);
    assert.deepEqual(plan(label,[{...answer,value:'Yes'}]),[],key);
    assert.deepEqual(plan(label,[]),[],key);
    assert.deepEqual(plan(label+' Can you provide a reference?',[answer]),[],key);
    if(key==='relatives'||key==='formerEmployee') assert.deepEqual(plan(label,[answer],'Unrelated Employer'),[],key);
  }
});

test('plain current-employee question respects company scope and requires a confirmed negative for global reuse',()=>{
  const row=screeningCorpus.find(row=>row.id==='relatives-conflict');
  const field=screeningField(row,row.provider,row.type), job=usJob(row.provider);
  const global=fakeAnswers.find(answer=>answer.id==='fixture-relatives');
  const plan=(answers,company=job.company)=>createFillPlan([field],{answers,job:{...job,company}}).map(entry=>entry.value);
  assert.deepEqual(plan([global]),['No']);
  assert.deepEqual(plan([{...global,value:'Yes'}]),[]);
  assert.deepEqual(plan([global],'Unrelated Employer'),[]);
  const scoped={...global,scope:'company',context:job.company,value:'Yes'};
  assert.deepEqual(plan([global,scoped]),['Yes']);
  assert.deepEqual(plan([global,scoped,{...scoped,value:'No'}]),[]);
});

test('an office day count alone leaves a general hybrid question blank',()=>{
  const field={id:'hybrid',type:'combobox',label:'Are you willing to work a hybrid schedule?',options:['Yes','No']};
  assert.deepEqual(createFillPlan([field],{answers:fakeAnswers,job:usJob('ashby')}),[]);
});

test('a narrow non-compete answer does not answer a broader restriction',()=>{
  for(const id of ['restrictions-offer','noncompeteOrNonsolicit-wording-1']) {
    const row=screeningCorpus.find(row=>row.id===id);
    assert.deepEqual(createFillPlan([screeningField(row,row.provider,row.type)],{
      answers:fakeAnswers.filter(answer=>answer.id==='fixture-noncompete'),job:usJob(row.provider)
    }),[]);
  }
});
