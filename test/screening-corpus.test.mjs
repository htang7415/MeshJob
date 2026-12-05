import assert from 'node:assert/strict';
import test from 'node:test';
import { createFillPlan } from '../src/form-rules.js';
import { choiceTypes, fakeAnswers, fakeProfile, providers, screeningCorpus, usJob } from './fixtures/screening-corpus.mjs';
import { plannedChoice, screeningField } from '../scripts/answers-audit.mjs';

const optionLabels={
  'auth-us':'Yes, I am authorized',
  'start-earliest':'June 2035',
  'sms-recruiter':'I do not want to be contacted by text message.',
  'gender-select':'Man',
  'race-description':'Asian (Not Hispanic or Latino) A person having origins in East Asia',
  'veteran-protected':'I am not a protected veteran',
  'disability-status':'No, I do not have a disability'
};

for(const row of screeningCorpus) {
  test(`${row.provider} screening: ${row.id}`,()=>{
    for(const provider of providers) for(const type of choiceTypes) {
      const field=screeningField(row,provider,type);
      const plan=createFillPlan([field],{answers:fakeAnswers,job:usJob(provider),profile:fakeProfile});
      const control=provider+' '+type;
      if(row.expected===null||row.providerOnly&&provider!==row.provider) assert.deepEqual(plan,[],control);
      else {
        assert.equal(plan.length,1,control);
        assert.equal(plannedChoice(field,plan[0]),optionLabels[row.id]??row.expected,control);
      }
    }
  });
}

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

test('a narrow non-compete answer does not answer a broader restriction',()=>{
  const row=screeningCorpus.find(row=>row.id==='restrictions-offer');
  assert.deepEqual(createFillPlan([screeningField(row,row.provider,row.type)],{
    answers:fakeAnswers.filter(answer=>answer.id==='fixture-noncompete'),job:usJob(row.provider)
  }),[]);
});
