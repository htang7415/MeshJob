import assert from 'node:assert/strict';
import test from 'node:test';
import { BENCH_TIME, seededRandom } from '../scripts/discover-bench.mjs';
import { STAGES } from '../src/domain.js';
import { analyze } from '../src/stats.js';
import { deriveApplication } from '../src/tracker.js';

const application={id:'app',createdAt:new Date(BENCH_TIME).toISOString()};
const event=(id,hour,kind,stage,extra={})=>({
  id,applicationId:application.id,at:new Date(BENCH_TIME+hour*3_600_000).toISOString(),kind,stage,...extra
});
const submit=event('submit',1,'ats-receipt','Applied');
const stats=events=>analyze({applications:[deriveApplication(application,events)],events}).overall;

test('Stats counts the stages accepted by Tracker for seeded histories with corrections, mail and Undo',()=>{
  const random=seededRandom(15704);
  const kinds=['email','correction','user-confirmed'];
  for(let i=0;i<100;i++) {
    const history=[submit];
    const undone=new Set();
    for(let step=2;step<=25;step++) {
      if(random()<.25) {
        const target=history.filter(row=>row.kind!=='undo')[Math.floor(random()*history.filter(row=>row.kind!=='undo').length)];
        undone.add(target.id);
        history.push(event('event-'+step,step,'undo',undefined,{reverses:target.id}));
      } else {
        const kind=kinds[Math.floor(random()*kinds.length)];
        const stage=kind==='user-confirmed'?'Applied':STAGES[Math.floor(random()*STAGES.length)];
        history.push(event('event-'+step,step,kind,stage,{forceStage:kind==='user-confirmed'}));
      }
    }
    const live=history.filter(row=>row.kind!=='undo'&&!undone.has(row.id));
    const accepted=new Set();
    for(const [index,row] of live.entries()) {
      // Every generated timestamp is unique. A stage accepted by the fold owns the prefix's update timestamp.
      const prefix=deriveApplication(application,live.slice(0,index+1));
      if(prefix.updatedAt===row.at&&prefix.status===row.stage) accepted.add(row.stage);
    }
    const current=deriveApplication(application,live);
    const submitted=Number(!!current.appliedAt);
    const count=stage=>submitted*Number(accepted.has(stage));
    assert.deepEqual(stats(history.toReversed()),{
      applications:submitted,OA:count('OA'),interviews:count('Interview'),offers:count('Offer'),
      rejected:count('Rejected'),withdrawn:count('Withdrawn'),accepted:count('Accepted')
    },JSON.stringify(history));
  }
});

test('manual OA, Interview and Offer remain milestones after Accept',()=>{
  const progression=[submit,...['OA','Interview','Offer'].map((stage,index)=>event(stage,index+2,'correction',stage))];
  const expected={applications:1,OA:1,interviews:1,offers:1,rejected:0,withdrawn:0,accepted:0};
  assert.deepEqual(stats(progression),expected);
  assert.deepEqual(stats([...progression,event('accept',5,'correction','Accepted')]),{...expected,accepted:1});
});

test('a downgrade keeps Interview until Undo removes it from history',()=>{
  const history=[submit,event('interview',2,'email','Interview'),event('downgrade',3,'correction','OA')];
  assert.equal(deriveApplication(application,history).status,'OA');
  assert.equal(stats(history).interviews,1);
  const undone=[...history,event('undo',4,'undo',undefined,{reverses:'interview'})];
  assert.deepEqual(deriveApplication(application,undone),deriveApplication(application,[history[0],history[2]]));
  assert.equal(stats(undone).interviews,0);
  assert.equal(stats(undone).OA,1);
});

test('manual rejection keeps an earlier mail Interview and excludes a later conflicting Offer',()=>{
  const history=[submit,event('interview',2,'email','Interview'),event('rejection',3,'correction','Rejected'),event('conflict',4,'email','Offer')];
  const current=deriveApplication(application,history);
  assert.equal(current.status,'Rejected');
  assert.equal(current.review,true);
  assert.deepEqual(stats(history),{applications:1,OA:0,interviews:1,offers:0,rejected:1,withdrawn:0,accepted:0});
});
