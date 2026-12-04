import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRIORITY_BOARDS, PRIORITY_EMPLOYERS, priorityCoverage, priorityEmployer, rotateTargetEmployers, supplementalEmployer, TARGET_EMPLOYERS } from '../src/priority-employers.js';
import { detectSource } from '../src/sources.js';

const coveredExcept=gaps=>new Set(TARGET_EMPLOYERS.filter(name=>!gaps.includes(name)));

test('a day of rounds searches every target employer, Dell and Tesla included, with gap employers first',()=>{
  assert.equal(TARGET_EMPLOYERS.length,100);
  assert.equal(new Set(TARGET_EMPLOYERS).size,100);
  assert.ok(TARGET_EMPLOYERS.includes('Dell')&&TARGET_EMPLOYERS.includes('Tesla'));
  const gaps=[...new Set(['Dell','Tesla',...TARGET_EMPLOYERS.filter((_,i)=>i%5===0)])].slice(0,21);
  for(const covered of [coveredExcept(gaps),new Set(),new Set(TARGET_EMPLOYERS)]) for(const rounds of [1,2,3,4,6]) for(const start of [0,3,7]) {
    const day=Array.from({length:rounds},(_,i)=>rotateTargetEmployers(covered,start+i,rounds));
    assert.deepEqual(day.flat().sort(),[...TARGET_EMPLOYERS].sort());
    for(const round of day) {
      const firstCovered=round.findIndex(name=>covered.has(name));
      if(firstCovered>=0) assert.ok(round.slice(firstCovered).every(name=>covered.has(name)));
    }
  }
  // Three rounds a day: seven gap employers, then about 27 covered ones, per round.
  const round=rotateTargetEmployers(coveredExcept(gaps),0,3);
  assert.equal(round.length,34);
  assert.ok(round.slice(0,7).every(name=>gaps.includes(name)));
  assert.ok(round.slice(7).every(name=>!gaps.includes(name)));
});

test('preferred companies lead a round and built-ins fill its remaining slots',()=>{
  assert.deepEqual(PRIORITY_EMPLOYERS.slice(0,5),['Google','Microsoft','Amazon','Meta','Apple']);
  const covered=new Set(['Microsoft']);
  for(let turn=0;turn<3;turn++) {
    const defaults=rotateTargetEmployers(covered,turn);
    const chosen=rotateTargetEmployers(covered,turn,3,['Example Robotics','microsoft']);
    assert.deepEqual(chosen.slice(0,2),['Example Robotics','microsoft']);
    assert.equal(chosen.length,defaults.length);
    assert.equal(new Set(chosen.map(name=>name.toLowerCase())).size,chosen.length);
    assert.ok(chosen.slice(2).every(name=>TARGET_EMPLOYERS.includes(name)));
  }
  const companies=Array.from({length:100},(_,i)=>'Employer '+i);
  const day=Array.from({length:3},(_,i)=>rotateTargetEmployers(covered,i,3,companies));
  assert.deepEqual(day.flat(),companies);
});

test('priority coverage counts candidate boards and employers relying on job lists',()=>{
  const amd=detectSource('https://careers.amd.com/careers-home/jobs');
  assert.equal(priorityEmployer(amd),'AMD');
  assert.deepEqual(PRIORITY_BOARDS.filter(board=>board.name==='AMD'),[amd]);
  assert.equal(supplementalEmployer('AMD'),undefined);
  assert.deepEqual(priorityCoverage(new Map(),new Map()),{healthy:0,boards:34,monitoring:0,viaLists:11});
});

for(const {state,enabled,dormant,boards,viaLists} of [
  {state:'disabled',enabled:false,dormant:false,boards:34,viaLists:11},
  {state:'dormant',enabled:true,dormant:true,boards:34,viaLists:11},
  {state:'enabled',enabled:true,dormant:false,boards:35,viaLists:10}
]) {
  test(`priority coverage when the Cursor board is ${state}`,()=>{
    const cursor={...detectSource('https://jobs.ashbyhq.com/cursor'),name:'Cursor',enabled,dormant};
    const groups=new Map([[priorityEmployer(cursor),[cursor]]]);
    assert.deepEqual(priorityCoverage(groups,new Map()),{healthy:0,boards,monitoring:0,viaLists});
  });
}

test('healthy boards, monitored indexes, job lists and unhealthy boards account for all priority employers',()=>{
  const openai=PRIORITY_BOARDS.find(board=>board.name==='OpenAI');
  const google=PRIORITY_BOARDS.find(board=>board.name==='Google');
  const current=new Map([['OpenAI',openai],['Google',google]]);
  const groups=new Map([['OpenAI',[openai]],['Google',[google]]]);
  const {healthy,boards,monitoring,viaLists}=priorityCoverage(groups,current);
  assert.deepEqual({healthy,boards,monitoring,viaLists},{healthy:1,boards:34,monitoring:1,viaLists:10});
  const unhealthyBoards=boards-healthy;
  assert.equal(healthy+monitoring+viaLists+unhealthyBoards,45);
});
