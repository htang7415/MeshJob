import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { db } from '../src/db.js';
import { analyze, claudeSearchJobIds, claudeSearchYield } from '../src/stats.js';

test('Claude search yield counts recent attributed jobs and distinct jobs tracked',async()=>{
  const now=Date.parse('2026-12-01T12:00:00.000Z');
  const recent='2026-11-17T12:00:00.000Z';
  const job=(id,firstSeenAt=recent,attribution='Claude search')=>({id,firstSeenAt,attribution});
  const jobs=[job('preparing'),job('applied'),job('new',new Date(now).toISOString()),
    job('old','2026-11-17T11:59:59.999Z'),job('future','2026-12-01T12:00:00.001Z'),
    job('invalid','unknown'),job('jobright',recent,'Jobright'),{id:'board-job',firstSeenAt:recent,sourceIds:['board']}];
  const applications=[{jobId:'preparing',status:'Preparing'},{jobId:'applied',status:'Interview',appliedAt:recent},
    {jobId:'applied',status:'Applied',appliedAt:recent},{jobId:'old'},{jobId:'jobright'},{jobId:'board-job'},{jobId:'deleted'}];
  await db.jobs.bulkAdd(jobs);
  const ids=await claudeSearchJobIds(now);
  assert.deepEqual(new Set(ids),new Set(['preparing','applied','new']));
  assert.deepEqual(claudeSearchYield(ids,applications),{added:3,engaged:2});
  assert.deepEqual(claudeSearchYield([],applications),{added:0,engaged:0});
  await db.delete();
});

test('milestones count distinct applications with surviving events after undo',()=>{
  const appliedAt='2026-11-20T00:00:00.000Z';
  const applications=[
    {id:'first',appliedAt,status:'Rejected'},
    {id:'second',appliedAt,status:'Applied'}
  ];
  const events=[
    {id:'undo:first-interview',applicationId:'first',kind:'undo',reverses:'first-interview'},
    {id:'second-interview',applicationId:'second',kind:'email',stage:'Interview'},
    {id:'first-interview',applicationId:'first',kind:'email',stage:'Interview'},
    {id:'second-interview-again',applicationId:'second',kind:'email',stage:'Interview'},
    {id:'first-rejection',applicationId:'first',kind:'email',stage:'Rejected'}
  ];
  assert.deepEqual(analyze({applications,events}).overall,
    {applications:2,OA:0,interviews:1,offers:0,rejected:1,withdrawn:0,accepted:0});
});
