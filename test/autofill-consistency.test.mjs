import assert from 'node:assert/strict';
import {test} from 'node:test';
import {attachmentResult} from '../src/attachment-result.js';
import {autoFillFieldKey, canAutoFillField, recordAutoFillPass} from '../src/autofill-attempts.js';
import {createFillPlan} from '../src/form-rules.js';
import {fakeAnswers, fakeProfile, fakeResume, genericAttachmentCases, retryFields} from './fixtures/ats-autofill.mjs';

test('generic attachments require site confirmation before reporting a file as filled',()=>{
  for(const {mode,state,indicators,errors} of genericAttachmentCases) {
    const result=attachmentResult(fakeResume.name,{selected:fakeResume.name,indicators,errors});
    assert.equal(result.state,state,mode);
    assert.equal(result.file,state==='filled'?fakeResume.name:undefined,mode);
    if(state==='unconfirmed') assert.equal(result.error,'Uploaded; check the attachment on the page');
    if(errors.length) assert.equal(result.error,errors[0]);
  }
  assert.equal(attachmentResult(fakeResume.name,{indicators:[fakeResume.name],errors:[]}).state,'filled');
  assert.equal(attachmentResult(fakeResume.name,{selected:fakeResume.name,indicators:['different.pdf'],errors:[]}).state,'failed');
});

test('sidebar autofill retries no-plan and rejected fields once after the step settles',()=>{
  const {transient,persistent,noPlan,edited}=retryFields;
  const attempts=new Map(), initial=[transient,persistent,noPlan,edited];
  const available=(rows,at)=>rows.filter(row=>canAutoFillField(row,attempts,at));
  const considered=rows=>new Map(rows.map(row=>[row.id,autoFillFieldKey(row)]));
  assert.deepEqual(available(initial,0),[transient,persistent,noPlan]);
  assert.deepEqual(createFillPlan(initial,{profile:fakeProfile,answers:fakeAnswers}).map(row=>row.id),[transient.id,persistent.id]);
  const failed=[transient,persistent].map(row=>({id:row.id,state:'failed'}));
  const retryAt=recordAutoFillPass(attempts,considered(initial.slice(0,3)),failed,0);
  assert.deepEqual(available(initial,retryAt-1),[]);
  const ready={...noPlan,options:['Option A','Prefer not to answer']};
  const second=available([transient,persistent,ready,edited],retryAt);
  assert.deepEqual(second,[transient,persistent,ready]);
  assert.deepEqual(createFillPlan(second,{profile:fakeProfile,answers:fakeAnswers}).map(row=>row.id),second.map(row=>row.id));
  assert.equal(recordAutoFillPass(attempts,considered(second),[
    {id:transient.id,state:'filled'},{id:persistent.id,state:'failed'},{id:ready.id,state:'filled'}
  ],retryAt),null);
  assert.deepEqual(available([transient,persistent,ready,edited],retryAt+1000),[]);
  assert.equal(attempts.get(autoFillFieldKey(transient)).accepted,true);
  assert.equal(attempts.get(autoFillFieldKey(persistent)).accepted,false);
});
