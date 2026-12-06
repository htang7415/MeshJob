import assert from 'node:assert/strict';
import {test} from 'node:test';
import {autoFillFieldKey,canAutoFillField,recordAutoFillPass} from '../src/autofill-attempts.js';
import {DEGREE_NAMES,pickOption,pickWorkdayDegree,pickWorkdaySkill,sameWorkdaySkill,skillNames,workdaySkillQueries} from '../src/form-rules.js';
import {workdayMatcherCases} from './fixtures/ats-autofill.mjs';

const {skills,pluralSkills,distinctSkills,masterOptions}=workdayMatcherCases;
const skillInputs=[...skillNames.flat(),...skills.flat(),...pluralSkills];
const baseName=name=>name.replace(/\s*\([^()]*\)\s*$/,'');

test('P1: Workday skill aliases match parenthetical labels and preserve ambiguity',()=>{
  for(const names of skillNames) {
    const bases=new Set(names.map(baseName));
    for(const fullName of bases) {
      for(const alias of bases) {
        const label=`${fullName} (${alias})`;
        for(const skill of names) {
          assert.equal(sameWorkdaySkill(skill,label),true,`${skill} vs ${label}`);
          assert.equal(pickWorkdaySkill(['Unrelated',label],skill),1,`${skill} vs ${label}`);
        }
      }
    }
  }
  for(const [skill,label] of [...skills,
    ['QA','Quality Assurance (qa)'],['QA','Quality Assurance (QAs)'],['DAGs','Directed Acyclic Graph (DAGs)']
  ]) {
    assert.equal(sameWorkdaySkill(skill,label),true,skill);
    assert.equal(pickWorkdaySkill([label],skill),0,skill);
    assert.equal(pickWorkdaySkill([label,label],skill),-1,skill);
  }
  for(const [skill,label] of distinctSkills) {
    assert.equal(sameWorkdaySkill(skill,label),false,skill);
    assert.equal(pickWorkdaySkill([label],skill),-1,skill);
  }
  assert.equal(pickWorkdaySkill(['Amazon Web Services (AWS)','Amazon S3 (AWS)'],'AWS'),0);
  assert.equal(pickWorkdaySkill(['Excel (Beginner)','Microsoft Excel (Advanced)'],'Excel'),-1);
  assert.equal(pickWorkdaySkill(['Large Language Models (LLMs)','LLM (LLMs)'],'LLM'),1);
  assert.equal(pickWorkdaySkill(['Testing (QA)','Testing (Unit)'],'Testing'),-1);
  assert.equal(pickWorkdaySkill(['Spring (Framework)','Spring Boot'],'Spring'),0);
  assert.equal(pickWorkdaySkill(['Salesforce (Administration)','Salesforce (Development)'],'Salesforce (Development)'),1);
});

test('P2: Workday skill queries are unique regardless of input casing',()=>{
  for(const input of skillInputs) {
    for(const skill of [input,input.toLowerCase(),input.toUpperCase()]) {
      const queries=workdaySkillQueries(skill).map(query=>query.toLowerCase());
      assert.equal(new Set(queries).size,queries.length,skill);
    }
  }
  assert.deepEqual(workdaySkillQueries('machine learning'),['ML','machine learning']);
});

test('P3: Workday skill queries use whole profile names or aliases without plural stripping',()=>{
  for(const input of skillInputs) {
    const key=name=>baseName(name).toLowerCase();
    const aliases=skillNames.find(names=>names.some(name=>key(input)===key(name)))??[];
    const allowed=[input,...aliases].map(key);
    const queries=workdaySkillQueries(input);
    assert.ok(queries.length,input);
    for(const query of queries) assert.ok(allowed.includes(query.toLowerCase()),`${input} produced ${query}`);
  }
  for(const skill of pluralSkills) assert.ok(workdaySkillQueries(skill).includes(skill),skill);
});

test('P4: Workday degree aliases and unique levels select the same catalog option',()=>{
  for(const name of new Set(DEGREE_NAMES.values())) {
    const aliases=[name,...[...DEGREE_NAMES].filter(([,degree])=>degree===name).map(([alias])=>alias)];
    for(const value of aliases) {
      for(const label of aliases) assert.equal(pickWorkdayDegree(['Other',label],value),1,`${value} vs ${label}`);
    }
  }
  for(const value of ['Master','Masters',"Master's"]) {
    for(const options of masterOptions) assert.equal(pickWorkdayDegree(options,value),options.length===1?0:1);
    // An exact label still wins over the level rule.
    assert.equal(pickWorkdayDegree(['Master','MS'],value),0);
    for(const options of [['MS','MA'],['Master of Science','Master of Arts']]) {
      assert.equal(pickWorkdayDegree(options,value),-1,`${value} vs ${options}`);
    }
    assert.equal(pickWorkdayDegree(['MS'],value,false,false),-1);
  }
  for(const value of ['MS','M.S.','MSc','Master of Science']) {
    for(const label of ["Master's Degree","Master's Degree (or equivalent)",'Master of Science','MS','Master (M.S.)']) {
      assert.equal(pickWorkdayDegree(['Other',label],value),1,`${value} vs ${label}`);
    }
    assert.equal(pickWorkdayDegree(['Master of Arts','Master (M.S.)'],value),1);
  }
});

test('P7: the Workday skills picker gets one search pass per step',()=>{
  const skills={id:'skills',label:'Skills',type:'skill-picker',filled:true};
  const text={id:'name',label:'Name',type:'text'};
  const fields=[skills,text];
  const attempts=new Map(), considered=new Map(fields.map(row=>[row.id,autoFillFieldKey(row)]));
  const available=(state,at)=>fields.filter(row=>canAutoFillField(row,state,at));
  assert.deepEqual(available(attempts,0),fields);
  const retryAt=recordAutoFillPass(attempts,considered,fields.map(({id})=>({id,state:'failed'})),0);
  assert.deepEqual(available(attempts,retryAt-1),[]);
  assert.deepEqual(available(attempts,retryAt),[text]);
  assert.deepEqual(available(new Map(),retryAt),fields);
});

test('Workday degrees recognize a named degree with a field of study',()=>{
  assert.equal(pickWorkdayDegree(['BS','MS','PhD'],'Master of Science in Computer Science',false,false),1);
  assert.equal(pickWorkdayDegree(['MS','MA','MBA'],'Master'),-1);
  // An existing education row shows one saved value, not a partial list: "MS" is the profile's "Master".
  assert.equal(pickWorkdayDegree(['MS'],'Master',false),0);
  assert.equal(pickWorkdayDegree(['MS'],'Master',false,false),-1);
});

test('Workday allows one automatic skills retry only after a confirmed no-search attempt',()=>{
  const row={id:'skills',label:'Skills',type:'skill-picker'};
  const key=autoFillFieldKey(row), considered=new Map([[row.id,key]]);
  const attempts=new Map();
  const failed={id:row.id,state:'failed',searched:false};
  assert.equal(canAutoFillField(row,attempts,0),true);
  const retryAt=recordAutoFillPass(attempts,considered,[failed],0);
  assert.equal(canAutoFillField(row,attempts,retryAt-1),false);
  assert.equal(canAutoFillField(row,attempts,retryAt),true);
  assert.equal(recordAutoFillPass(attempts,considered,[failed],retryAt),null);
  assert.equal(canAutoFillField(row,attempts,1000),false);

  attempts.clear();
  assert.equal(recordAutoFillPass(attempts,considered,[{...failed,searched:true}],0),null);
  assert.equal(canAutoFillField(row,attempts,1000),false);
});

test('P6: a school listed several times with the same text is one choice; different schools still abstain',()=>{
  const school='University of Wisconsin - Madison';
  assert.equal(pickOption([school,school,school.toUpperCase().replaceAll(' ','  ')],school),0);
  assert.equal(pickOption(['University of Wisconsin-Madison','University of Wisconsin-Milwaukee'],'University of Wisconsin'),-1);
});

test('Generic options prefer exact punctuation and collapse only identical raw labels',()=>{
  for(const [labels,value,index] of [
    [['C','C++','C#'],'C++',1],[['C++','C#'],'C#',1],[['C','C++','C#'],'C#',2],
    [['.NET','NET'],'.NET',0],[['F#','F'],'F#',0],
    [['Springfield, Illinois','Springfield, Missouri'],'Springfield',-1],
    [['Springfield, St. Louis','Springfield, St Louis'],'Springfield',-1],
    [['Springfield, St. Louis','Springfield, St Louis'],'Springfield, St Louis',1],
    [['Springfield, Illinois','Springfield, Illinois'],'Springfield',0],
    [['Mobile','Cell'],'Mobile',-1]
  ]) assert.equal(pickOption(labels,value),index,value);
});
