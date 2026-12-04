import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import { addFillDiagnostics } from '../scripts/autofill-harness.mjs';
import { createFillPlan } from '../src/form-rules.js';
import { selectWorkdaySource } from '../src/workday-source.js';
import { groupedWorkdaySources } from './fixtures/ats-autofill.mjs';
import { workdayCityPostings, workdaySourcePrompts } from './fixtures/workday-source.mjs';
import { collect, detectSource, jobDetails } from '../src/sources.js';
import { usStatus } from '../src/domain.js';

for(const [name,fixture] of Object.entries(workdaySourcePrompts)) {
  test('fills Workday source fixture: '+name,async()=>{
    const [entry]=createFillPlan([{...groupedWorkdaySources.field,required:!fixture.optional}],{job:{source:fixture.answer}});
    const actions=[];
    let pages=fixture.pages, current=[], window=0, committed=[];
    const setPages=next=>{pages=next;window=0;current=pages[0];};
    setPages(pages);
    const prompt={
      open:()=>true,active:()=>true,searchable:()=>!!fixture.search,
      selection:()=>committed,
      search(query) {
        actions.push(['search',query]);
        if(fixture.searchCommit===query) committed=[{label:query}];
        setPages(fixture.search[query]??[[]]);
      },
      reopen(path) {
        actions.push(['reopen',...path]);
        setPages(fixture.pages);
        for(const label of path) {
          const category=pages.flat().find(option=>option.label===label);
          if(!category?.children) return false;
          setPages([category.children]);
        }
        return true;
      },
      options(path,found) {
        const options=[];
        do {
          options.push(...current);
          if(found?.(options)||window+1>=pages.length) break;
          actions.push([fixture.paging,...path]);
          current=pages[++window];
        } while(true);
        return options;
      },
      choose(path,label) {
        const option=pages.flat().find(option=>option.label===label);
        assert.ok(option);
        actions.push(['click',...path,label]);
        if(option.rejected) {setPages([[]]);return null;}
        if(!option.children) return 'selected';
        setPages([option.children]);
        return 'category';
      }
    };
    const result=await selectWorkdaySource(entry,prompt);
    assert.deepEqual(result,fixture.expected?{label:fixture.expected,fallback:!!fixture.fallback}:null);
    if(fixture.search) assert.deepEqual(actions[0],['search',fixture.answer]);
    if(fixture.paging) assert.deepEqual(actions[0],[fixture.paging]);
    if(fixture.expected) assert.equal(actions.at(-1).at(-1),fixture.expected);
    if(fixture.searchCommit) assert.deepEqual(actions,[['search',fixture.searchCommit]]);
    if(name==='rejected-source-branch') assert.equal(actions.filter(action=>action.includes('Social Media')).length,1);
  });
}

test('the report preserves Side Panel results by field ID, including shared failures and prompt DOM evidence',()=>{
  const fields=[{state:'wrong'},{state:'missed'},{state:'missed'},{state:'missed'},{state:'filled'},{state:'missed'}];
  const rows=['same-label-1','same-label-2','unplanned','skipped','filled-prompt'].map(id=>({id,label:'Same label'}));
  rows.push({id:'remounted',domId:'source--source',type:'prompt',label:'Source'});
  const trace=[{event:'options',path:['Job Board'],options:[{label:'LinkedIn',kind:'leaf'}]}];
  addFillDiagnostics(fields,rows,{
    attempted:['same-label-1','same-label-2','skipped','replacement'],
    fields:[{...rows.at(-1),id:'replacement'}],
    results:[
      {id:'same-label-1',state:'filled',promptTrace:trace},
      {id:'first-date-part',fieldIds:['same-label-2'],state:'failed',error:'Workday rejected the date.'},
      {id:'filled-prompt',state:'filled',promptTrace:trace},
      {id:'replacement',state:'failed',error:'No matching source.'}
    ]
  });
  assert.equal(fields[0].meshJob.state,'filled');
  assert.deepEqual(fields[0].promptTrace,trace);
  assert.equal(fields[1].meshJob.reason,'Workday rejected the date.');
  assert.match(fields[2].meshJob.reason,/did not plan/);
  assert.match(fields[3].meshJob.reason,/no result for this planned field/);
  assert.deepEqual(fields[4].promptTrace,trace);
  assert.equal(fields[5].meshJob.reason,'No matching source.');
});

test('Workday calendar labels and rolling windows use the same bounds in Chicago, including DST',()=>{
  const moduleUrl=new URL('../src/sources.js',import.meta.url).href;
  const domainUrl=new URL('../src/domain.js',import.meta.url).href;
  execFileSync(process.execPath,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {workdayAge,workdayAgeLabel} from ${JSON.stringify(moduleUrl)};
    import {freshness} from ${JSON.stringify(domainUrl)};
    const read=(postingLabel,readAt)=>({
      active:true,official:true,provider:'workday',postingLabel,
      postingLabelDay:workdayAge('Posted Today',Date.parse(readAt)).postedAfter,
      ...workdayAge(postingLabel,Date.parse(readAt)),
      firstSeenAt:readAt
    });
    const check=(job,time,label,day,threeDays)=>{
      const at=Date.parse(time);
      assert.equal(workdayAgeLabel(job,at),label);
      assert.equal(freshness(job,24,at),day);
      assert.equal(freshness(job,72,at),threeDays);
    };
    const evening='2026-12-04T03:37:00Z', morning='2026-12-04T14:00:00Z';
    const today=read('Posted Today',evening);
    assert.equal(today.postedAfter,'2026-12-03T06:00:00.000Z');
    check({...today,postedAt:'2026-12-03T00:00:00Z',dateEvidence:{kind:'Workday.startDate'}},evening,'Today','detected','detected');
    check(today,'2026-12-04T05:30:00Z','Today','detected','detected');
    check(today,morning,'Yesterday','older','detected');
    check(read('Posted Yesterday',morning),morning,'Yesterday','older','detected');
    const legacy={...today,postingLabelDay:undefined,firstSeenAt:'2026-12-03T03:00:00Z',postedAfter:'2026-12-03T03:37:00Z'};
    check(legacy,morning,null,'older','detected');
    check({...legacy,postingLabel:'Posted Yesterday'},morning,null,'older','detected');
    const fallBack=read('Posted Today','2026-11-02T05:30:00Z');
    assert.equal(fallBack.postedAfter,'2026-11-01T05:00:00.000Z');
    check(fallBack,'2026-11-02T05:30:00Z','Nov 1','older','detected');
    check(fallBack,'2026-11-02T11:00:00Z','Yesterday','older','detected');
    const springForward=read('Posted Today','2026-03-09T04:30:00Z');
    assert.equal(springForward.postedAfter,'2026-03-08T06:00:00.000Z');
    check(springForward,'2026-03-09T05:30:00Z','Yesterday','detected','detected');
  `],{env:{...process.env,TZ:'America/Chicago'}});
});

for (const [city,detail,country] of workdayCityPostings) {
  test('Workday detail resolves the country for a city-only listing in '+city,async()=>{
    const source={...detectSource('https://briar.wd5.myworkdayjobs.com/Careers'),permitted:true};
    const {items:[item]}=await collect(source,{fetcher:async()=>Response.json({total:1,jobPostings:[
      {externalPath:'/job/City/Engineer_R42',title:'Platform Engineer',locationsText:city,postedOn:'Posted Today'}
    ]})});
    const result=await jobDetails(item,source,async url=>{
      assert.equal(url,source.origin+'/wday/cxs/briar/Careers/job/City/Engineer_R42');
      return Response.json({jobPostingInfo:{location:city,...detail}});
    });
    assert.equal(item.location,city);
    assert.equal(usStatus(result),country==='United States'?'us':'non-us');
    if(detail.country||detail.jobRequisitionLocation) assert.deepEqual(result.countries,[country]);
    else assert.equal(result.locationDetails,detail.location);
  });
}
