import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { seededRandom } from '../scripts/discover-bench.mjs';
import { db, updateSettings } from '../src/db.js';
import { localSlot } from '../src/domain.js';
import { newClaude } from '../src/intelligence.js';

test('Claude admits a reservation only when both caps cover recorded and reserved spend',async t=>{
  t.after(()=>db.delete());
  const random=seededRandom(15708);
  for(let i=0;i<36;i++) {
    const day=localSlot(new Date(),[]).day, month=day.slice(0,7);
    const search=i%2===0, searchesPerRound=1+Math.floor(random()*2);
    const budget=.05+Math.floor(random()*15)/100, dailyBudget=.05+Math.floor(random()*15)/100;
    const dailySpend=Math.floor(random()*5)/100, previousSpend=Math.floor(random()*6)/100;
    // Haiku rates for high-tier search and standard aliases, including their output ceilings.
    const expected=search ? (100001*.5+4096*2.5)/1_000_000+.01*searchesPerRound : (24000*.1+4096*.5)/1_000_000;
    const config=await updateSettings({model:'claude-haiku-5-5',dailyBudget,budget,searchesPerRound});
    await db.usage.clear();
    await db.usage.bulkPut([{id:'today',day,month,cost:dailySpend,kind:'match',state:'reserved'},
      {id:'earlier',day:'earlier',month,cost:previousSpend,kind:'match',state:'estimated'}]);
    const example=JSON.stringify({search,searchesPerRound,budget,dailyBudget,dailySpend,previousSpend,expected});
    let sent=0;
    const claude=newClaude({config,key:'fixture',fetcher:async()=>{
      sent++;
      const [row]=await db.usage.where('kind').equals(search?'search':'aliases').toArray();
      assert.equal(row.cost,expected,example);
      const content=[{type:'text',text:search?'{"jobs":[]}':'{"titles":[]}'}];
      if(search) content.unshift({type:'server_tool_use',name:'web_search'});
      return Response.json({usage:{input_tokens:0,output_tokens:0},content});
    }});
    const request=search?claude.searchJobs({titles:['Software Engineer']}):claude.suggestTitles(['Software Engineer']);
    const admitted=dailySpend+expected<=dailyBudget&&dailySpend+previousSpend+expected<=budget;
    if(admitted) await request;
    else await assert.rejects(request,/Claude budget reached/,example);
    assert.equal(sent,Number(admitted),example);
  }
});
