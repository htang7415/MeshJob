import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { db, updateSettings } from '../src/db.js';
import { syncMail } from '../src/mail.js';
import { notifyUrgent } from '../src/service.js';

const DAY = 86_400_000;
const now = Date.now();
const daysAgo = days => new Date(now - days * DAY).toISOString();
globalThis.fetch = async () => assert.fail('The benchmark must stay offline');
globalThis.chrome = {
  action:{async setBadgeBackgroundColor() {}, async setBadgeText() {}},
  notifications:{async create() {}, async clear() {}}
};
const config = await updateSettings({gmail:true, gmailSince:daysAgo(14)});

function history(eventCount, appCount) {
  const applications = Array.from({length:appCount}, (_, i) => ({
    id:'app-'+i, company:'Employer '+i, title:'Software Engineer', requisition:'REQ-'+(1000+i),
    status:i===0?'Preparing':'Applied', submission:i===0?'needs_check':'submitted',
    createdAt:daysAgo(8), appliedAt:i===0?null:daysAgo(7)
  }));
  const events = Array.from({length:eventCount-3}, (_, i) => ({
    id:'history-'+i, kind:i%3===0?'email-confirmation':'stage', stage:'Applied', at:daysAgo(6),
    applicationId:applications[i%appCount].id,
    ...(i%3===0 ? {messageId:'old-'+i, threadId:'thread-'+i, category:'confirmation',
      subject:'Application received', excerpt:'Thank you for applying for the Software Engineer position.'} : {})
  }));
  events.push(
    {id:'gmail:waiting', kind:'email', review:true, sender:'greenhouse.io', category:'confirmation', threadId:'waiting',
      messageId:'waiting', at:daysAgo(1), subject:'Application received', excerpt:'Thank you for applying for a role at Unknown Employer.'},
    {id:'gmail:action', kind:'email', urgent:true, category:'interview', threadId:'reply', at:daysAgo(1),
      messageId:'action', applicationId:'app-2', action:'Share your availability'},
    {id:'undo-old', kind:'undo', reverses:'history-0', at:daysAgo(2), applicationId:'app-0'}
  );
  return {applications,events};
}

function provider(withMail) {
  const rows = new Map([
    ['receipt',{from:'Recruiting <recruiting@greenhouse.io>', subject:'Employer 0 application received',
      body:'Thank you for applying for the Software Engineer position at Employer 0 (REQ-1000).'}],
    ['interview',{from:'Recruiting <recruiting@greenhouse.io>', subject:'Employer 1 interview invitation',
      body:'We would like to invite you to interview for the Software Engineer role (REQ-1001). Please share your availability.'}],
    ['reply',{from:'Applicant <person@example.invalid>', subject:'Re: Interview', body:'Tuesday works for me.', sent:true}]
  ]);
  return async path => {
    if (path==='/history') return {historyId:'101', history:withMail?
      [{messagesAdded:[...rows.keys()].map(id => ({message:{id}}))}] : []};
    const id = path.slice('/messages/'.length);
    const row = rows.get(id);
    assert.ok(withMail && path.startsWith('/messages/') && row, 'Unexpected Gmail request: '+path);
    return {id, threadId:id, internalDate:String(now), snippet:row.body, labelIds:[row.sent?'SENT':'UNREAD'],
      payload:{mimeType:'text/plain', headers:[{name:'From',value:row.from},{name:'Subject',value:row.subject}],
        body:{data:Buffer.from(row.body).toString('base64url')}}};
  };
}

async function sample({applications,events}, withMail) {
  await db.transaction('rw', db.applications, db.events, db.runtime, async () => {
    await db.applications.clear();
    await db.events.clear();
    await db.runtime.clear();
    await db.applications.bulkAdd(applications);
    await db.events.bulkAdd(events);
    await db.runtime.put({id:'gmail-cursor', kind:'gmail', base:'100', account:'person@example.invalid'});
  });
  let batches = 0;
  // Exercise local matching and its transaction with an empty AI response.
  const ai = {
    async readEmail() { return null; },
    async matchEmails(_batch, beforeSend) {
      if (await beforeSend()) batches++;
      return [];
    }
  };
  const api = provider(withMail);
  const start = performance.now();
  const result = await syncMail({config,generation:config.generation,api,ai,notify:notifyUrgent});
  const elapsed = performance.now()-start;
  assert.deepEqual(result,{accepted:withMail?2:0,urgent:withMail?1:0,hasMore:false});
  assert.equal(batches,1);
  assert.equal((await db.events.get('gmail:action')).resolvedBy,withMail?'reply':undefined);
  if (withMail) assert.equal((await db.events.get('gmail:receipt')).applicationId,'app-0');
  return elapsed;
}

try {
  // Established mailbox with the one-time confirmation repair already applied.
  await db.settings.put({id:'repair:confirmation-invite'});
  console.log('Local Gmail sync wall time, including notification and relinking (one warmup and five measured runs)');
  for (const [events,apps] of [[655,78],[6550,780]]) {
    const fixture = history(events,apps);
    for (const withMail of [false,true]) {
      await sample(fixture,withMail);
      const values = [];
      for (let i=0; i<5; i++) values.push(await sample(fixture,withMail));
      values.sort((a,b) => a-b);
      console.log(events+' events / '+apps+' apps, '+(withMail?'3 new messages':'empty inbox delta')+
        ': median '+values[2].toFixed(1)+' ms, range '+values[0].toFixed(1)+'–'+values[4].toFixed(1)+' ms');
    }
  }
} finally {
  db.close();
}
