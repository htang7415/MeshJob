import { createHash } from 'node:crypto';
import Dexie from 'dexie';

// Frozen from the tagged src/db.js files. Dexie uses version * 10 in IndexedDB.
const stores = {
  settings:'id', sources:'id, provider, enabled, nextAt',
  jobs:'id, *keys, *urls, *sourceIds, active, firstSeenAt',
  materials:'id, type', answers:'id, questionKey',
  applications:'id, &jobId, status, appliedAt, updatedAt',
  events:'id, applicationId, &messageId, at, urgent, resolvedAt, threadId',
  runtime:'id, kind, expiresAt', usage:'id, month, day, kind, at'
};
const directoryStore = {directory:'id, nextAt'};
export const legacySchemas = {'v1.2.0':1, 'v1.4.0':2, 'v1.4.30':4, 'v1.5.5':10};
export const retiredFeedId = 'rss:https://weworkremotely.com/remote-jobs.rss:';

const at = hour => `2026-11-26T${hour}:00:00.000Z`;
const firstSeenAt = at('10');
const nextAt = Date.parse(firstSeenAt) + 120_000;
const location = 'Seattle, WA, United States';
const countries = ['United States'];
const dateKind = 'Greenhouse.first_published';

function sourceRow(version, {url, name, tenant = url, provider = 'rss', addedBy = 'You', enabled = true}) {
  const endpoint = provider === 'greenhouse' ? `https://boards-api.greenhouse.io/v1/boards/${tenant}/jobs` : url;
  return {id:`${provider}:${tenant}:`, url, name, provider, tenant, site:undefined, endpoint,
    origin:new URL(endpoint).origin, interval:10, enabled, permitted:false, addedAt:firstSeenAt, nextAt,
    ...(version > 1 ? {addedBy} : {}), ...(version === 10 ? {priority:tenant === 'stripe'} : {})};
}

function boardJob(source, externalId, title, version) {
  const key = source.id + ':' + externalId;
  const url = source.url + '/jobs/' + externalId;
  return {id:'job-' + externalId, externalId, key, keys:[key], url, urls:[url], company:source.name, title,
    seniority:'Senior', location, requisition:'REQ-' + externalId, provider:source.provider, official:true,
    updatedAt:firstSeenAt, firstSeenAt, postedAt:firstSeenAt, dateKind,
    dateEvidence:{date:firstSeenAt, kind:dateKind, url:source.endpoint}, ageFloor:firstSeenAt,
    lastAbsentAt:null, repost:false, active:true, sourceIds:[source.id],
    members:{[source.id]:{active:true, key, official:true, firstSeenAt}},
    ...(version > 1 ? {postedAfter:null} : {})};
}

function material(revision, updatedAt) {
  // These bytes pass the legacy PDF header check with supplied text, without invoking PDF.js.
  const bytes = Buffer.from(`%PDF-1.4\n% Fixture resume ${revision}\n%%EOF\n`);
  return {id:'resume', type:'resume', label:'Engineering resume', name:`resume-${revision}.pdf`, tags:['Go'],
    revision, updatedAt, hash:createHash('sha256').update(bytes).digest('hex'),
    blob:new Blob([bytes], {type:'application/pdf'}), text:`Resume revision ${revision}`};
}

function application(job, id, version, state) {
  // saveApplication followed by recordEvent in the tagged tracker.js.
  return {id, jobId:job.id, company:job.company, title:job.title, url:job.url, requisition:job.requisition,
    location:job.location, ...(version >= 4 ? {countries} : {}),
    source:job.manual ? 'Referral' : version >= 4 ? 'Company site' : 'MeshJob · Stripe',
    roleCategory:job.roleCategory || undefined, seniority:job.seniority, workMode:job.workMode || undefined,
    priority:job.priority || undefined, employmentType:job.employmentType || undefined, sponsorshipStatus:undefined,
    postedAt:job.postedAt, firstSeenAt:job.firstSeenAt, jobDescription:'Build distributed services.',
    createdAt:at('11'), notes:'Keep this note.', review:false, ...state};
}

function trackerRows(version, board, original) {
  const initial = version === 10 ? 'Preparing' : 'Saved';
  const tracked = boardJob(board, '123', 'Senior Software Engineer', version);
  const hidden = {...boardJob(board, '456', 'Senior Data Engineer', version), hidden:true};
  const url = 'https://northwind.example/careers/platform';
  const manual = {id:'job-manual', url, urls:[url], keys:[], company:'Northwind', title:'Senior Platform Engineer',
    requisition:'NW-42', location, ...(version >= 4 ? {countries} : {}), attribution:'Referral',
    roleCategory:'', seniority:'Senior', workMode:'', employmentType:'', priority:'',
    provider:'manual', externalId:'', active:false, official:false, firstSeenAt:at('11'), sourceIds:[], members:{}, manual:true};
  const resume = {id:original.id, name:original.name, label:original.label, revision:original.revision, hash:original.hash};
  const materials = {resume, cover:null};
  const applied = application(manual, 'app-applied', version, {
    status:'Applied', appliedAt:at('13'), updatedAt:at('13'), submission:'confirmed', materials
  });
  const saved = application(tracked, 'app-saved', version, {
    status:initial, appliedAt:null, updatedAt:at('11'), submission:'unverified', materials:{}
  });
  const events = [
    ...[applied, saved].map(app => ({id:'create:' + app.id, applicationId:app.id, kind:'stage', stage:initial, at:app.createdAt})),
    {id:'attached', applicationId:applied.id, kind:'materials', materials, at:at('12')},
    {id:'gmail:receipt', applicationId:applied.id, kind:'email-confirmation', stage:'Applied', category:'confirmation',
      messageId:'receipt', threadId:'application-thread', subject:'Application received', excerpt:'Thank you for applying.',
      url:'https://mail.google.com/mail/u/0/#all/receipt', urgent:false, review:false, deadline:null, at:at('13'),
      ...(version >= 4 ? {sender:'northwind.example', source:'rules'} : {})},
    {id:'incorrect-stage', applicationId:applied.id, kind:'correction', stage:'Rejected', note:'Wrong application', at:at('14')},
    {id:'undo:incorrect-stage', applicationId:applied.id, kind:'undo', reverses:'incorrect-stage', at:at('15')}
  ].map(event => ({...event, order:Date.parse(event.at)}));
  return {jobs:[tracked, hidden, manual], applications:[applied, saved], events};
}

function settingsRow(version) {
  // v1.5.5 can still carry these retired preferences from an older installation that never rewrote settings.
  return {id:'settings', mode:'Paused', generation:2, onboarded:true, budget:7, dailyBudget:2,
    autoMatch:false, dailySearch:true, searchesPerRound:4, model:'claude-haiku-5-5', draftModel:'claude-haiku-5-5',
    directAlerts:true, gmail:false, mailProvider:'gmail', markRead:false, gmailDays:14, jdDays:30, defaultResume:'resume',
    ...(version === 1 ? {slots:['09:00'], roundsPerDay:2, runBudget:.15} : {slots:['08:30','16:45'], slotsSet:true}),
    preferences:{titles:['Software Engineer'], aliases:[], seniority:['Senior'], employmentType:[],
      locations:[], countries:['United States','Canada'], workMode:['Remote'], freshnessHours:24,
      sponsorship:'Unspecified', minimumPay:120000, currency:'USD', period:'year', industries:[], companies:[],
      skills:[], excludeCompanies:['Contoso'], excludeTitles:[], maxYears:null, strictUnknown:false},
    profile:{givenName:'Ada', familyName:'Example', fullName:'Ada Example', email:'ada@example.com', skills:['Go','SQL'],
      experience:[{employer:'Northwind', title:'Software Engineer', location, start:'2022-03', end:'', description:'Build services.'}],
      ...(version === 10 ? {autoConfirmAttestations:false} : {})}
  };
}

export async function seedLegacyDb(version, {userAddedRetiredFeed = false, reenabledCatalogFeed = false, legacyAttestations = version < 10} = {}) {
  const old = new Dexie('meshjob');
  if (version === 10) {
    old.version(8).stores({...stores, ...directoryStore});
    old.version(9).stores({});
    old.version(10).stores({});
  } else {
    old.version(1).stores(stores);
    if (version >= 2) old.version(2).stores(directoryStore);
    if (version === 4) {
      old.version(3).stores({});
      old.version(4).stores({});
    }
  }
  const board = sourceRow(version, {url:'https://job-boards.greenhouse.io/stripe', tenant:'stripe',
    name:'Stripe', provider:'greenhouse', addedBy:'Catalog'});
  const original = material(1, at('10'));
  const rows = {
    ...trackerRows(version, board, original),
    sources:[board,
      sourceRow(version, {url:'https://northwind.example/jobs.rss', name:'https://northwind.example/jobs.rss'}),
      sourceRow(version, {url:'https://contoso.example/jobs.rss', name:'https://contoso.example/jobs.rss', enabled:false}),
      // v1.5.5 could inherit the catalog row already disabled by the historical v7 migration.
      sourceRow(version === 10 ? 4 : version, {url:'https://weworkremotely.com/remote-jobs.rss',
        name:version === 1 && userAddedRetiredFeed ? 'https://weworkremotely.com/remote-jobs.rss' : 'We Work Remotely',
        addedBy:userAddedRetiredFeed ? 'You' : 'Catalog', enabled:version < 10 || reenabledCatalogFeed})],
    materials:[{...original, id:original.id + '@1', parentId:original.id, archived:true}, material(2, at('16'))],
    answers:[{id:'answer', question:'Which editor do you use?', questionKey:'which editor do you use',
      scope:version >= 4 ? 'company' : 'global', context:version >= 4 ? 'Northwind' : '', type:'any', value:'Vim',
      verified:true, revision:2, updatedAt:at('15')}],
    settings:[settingsRow(version),{id:'repair:existing-fixture',completedAt:at('15')}],
    runtime:[{id:'removed:greenhouse:former-employer:',kind:'removed',expiresAt:8.64e15}],
    usage:[{id:'usage',day:'2026-11-26',month:'2026-11',kind:'search',at:at('15'),cost:.05,state:'estimated'}]
  };
  if (legacyAttestations) delete rows.settings[0].profile.autoConfirmAttestations;
  if (version > 1) {
    rows.directory = [{id:'greenhouse:northwind:', url:'https://job-boards.greenhouse.io/northwind', provider:'greenhouse',
      name:'Northwind', titles:['Senior Platform Engineer'], listedAt:firstSeenAt, from:'List',
      state:'waiting', addedAt:firstSeenAt, lastSeenAt:firstSeenAt, failures:0, nextAt}];
  }
  try {
    await old.open();
    for (const [table, records] of Object.entries(rows)) await old.table(table).bulkAdd(records);
    return {rows, indexedDbVersion:old.backendDB().version};
  } finally {
    old.close();
  }
}
