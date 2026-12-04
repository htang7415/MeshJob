import Dexie from 'dexie';
import { DEFAULTS, distinctValues, matchScore, nowISO, searchTimes, structuredValue } from './domain.js';

export const db = new Dexie('meshjob');
// Direct upgrades from earlier releases (1.x) support Dexie schema 1 and later.
db.version(7).stores({
  settings: 'id', sources: 'id, provider, enabled, nextAt',
  jobs: 'id, *keys, *urls, *sourceIds, active, firstSeenAt',
  materials: 'id, type', answers:'id, questionKey',
  applications: 'id, &jobId, status, appliedAt, updatedAt',
  events: 'id, applicationId, &messageId, at, urgent, resolvedAt, threadId',
  runtime: 'id, kind, expiresAt', usage: 'id, month, day, kind, at', directory: 'id, nextAt'
}).upgrade(tx => tx.table('sources').where('id').equals('rss:https://weworkremotely.com/remote-jobs.rss:')
  // The Dexie schema 1 release stored the catalog display name without an addedBy field.
  .filter(source=>source.enabled&&(source.addedBy==='Catalog'||!source.addedBy&&source.name==='We Work Remotely'))
  .modify({enabled:false}));
db.version(8).stores({});

// Save already created a Tracker entry. Keep its identity and history as a pre-submission application.
db.version(9).stores({}).upgrade(async tx=>{
  await tx.table('applications').where('status').equals('Saved').modify({status:'Preparing'});
  await tx.table('events').filter(event=>event.stage==='Saved').modify({stage:'Preparing'});
});

// Match scores are weighted in code (skills 50%, experience 30%, seniority 15%, domain 5%). Recompute stored
// scores from their subscores so no Claude call is repeated; everything else in a match is kept.
const rescored=row=>{if(row.match&&Number.isFinite(row.match.skills)) row.match.score=matchScore(row.match);};
db.version(10).stores({}).upgrade(async tx=>{
  await tx.table('jobs').filter(job=>!!job.match).modify(rescored);
  await tx.table('runtime').where('kind').equals('score').modify(rescored);
});

db.version(11).stores({
  jobs: 'id, *keys, *urls, *sourceIds, active, firstSeenAt, [attribution+firstSeenAt]'
}).upgrade(tx => tx.table('settings').where('id').equals('settings').modify(row=>{
  if(row.profile?.autoConfirmAttestations===undefined) {
    row.profile={...row.profile,autoConfirmAttestations:true};
  }
}));

export const keptJob=job=>!!(job?.hidden||job?.manual);
export const keptJobIds=async()=>new Set((await db.applications.toArray()).map(app=>app.jobId));
export const isKeptJob=async job=>!!job&&(keptJob(job)||job.id!=null&&!!await db.applications.where('jobId').equals(job.id).first());

// When an updated MeshJob upgrades the database while an older page is still open (the Side Panel during an update),
// that page's connection steps aside instead of logging Dexie's warning: queries open it again, and a page reloads so
// it runs the updated code. The service worker only closes; its next query reopens the database.
db.on('versionchange', event => {
  db.close({ disableAutoOpen: false });
  if (event.newVersion > 0 && typeof document !== 'undefined') setTimeout(() => location.reload(), 250);
  return false;
});
// US-only discovery retired the Countries and Currency settings. Older records can still contain both.
function currentPreferences(raw) {
  const {countries,currency,...preferences}=raw??{};
  return preferences;
}
export async function settings() {
  const saved = await db.settings.get('settings');
  const preferences={...DEFAULTS.preferences,...currentPreferences(saved?.preferences)};
  for(const [key,value] of Object.entries(DEFAULTS.preferences)) {
    if(Array.isArray(value)) preferences[key]=distinctValues(preferences[key]);
  }
  const profile={...saved?.profile};
  for(const [key,value] of Object.entries(profile)) {
    if(key==='skills') profile.skills=distinctValues(value);
    else if(key!=='summary'&&structuredValue(value)) profile[key]='';
  }
  // Use default search times unless the user explicitly set them.
  const slots=saved?.slotsSet?searchTimes(saved.slots):[];
  // Replace the former default of three searches per round with the current default.
  const searchesPerRound=saved?.searchesPerRound&&saved.searchesPerRound!==3?saved.searchesPerRound:DEFAULTS.searchesPerRound;
  return { ...DEFAULTS, ...saved, searchesPerRound, slots:slots.length?slots:DEFAULTS.slots, preferences, profile, id:'settings' };
}
export async function updateSettings(update) {
  return db.transaction('rw', db.settings, async () => {
    const current = await settings();
    const changed = typeof update === 'function' ? update(current) : { ...current, ...update };
    const next = {...changed,preferences:currentPreferences(changed.preferences)};
    await db.settings.put({ ...next, id:'settings' });
    return next;
  });
}
// Credentials are stored outside IndexedDB. Normalize only integrations present in this installation.
export async function normalizeIntegrationConsent({claudeKey,mailAccount}) {
  const config=await settings();
  if(!(claudeKey&&!config.claudeConsentAt || config.gmail&&mailAccount&&!config.mailConsentAt)) return config;
  return updateSettings(current=>{
    const at=nowISO();
    if(claudeKey&&!current.claudeConsentAt) current.claudeConsentAt=at;
    if(current.gmail&&mailAccount&&!current.mailConsentAt) current.mailConsentAt=at;
    return current;
  });
}
export async function requireIntegrationConsent(field, agreed) {
  const config=await settings();
  if(config[field]) return;
  if(agreed!==true) throw new Error('Agree to the data disclosure in Settings to continue.');
  await updateSettings(current=>({...current,[field]:current[field]||nowISO()}));
}
export async function guarded(expected, tables, update) {
  return db.transaction('rw', db.settings, ...tables, async () => {
    if (expected != null) {
      const config = await settings();
      if (config.generation !== expected || config.mode !== 'Active') return null;
    }
    return update();
  });
}
export async function claim(id, kind, duration, generation = null) {
  const token = crypto.randomUUID();
  const acquired = await guarded(generation, [db.runtime], async () => {
    if ((await db.runtime.get(id))?.expiresAt > Date.now()) return false;
    await db.runtime.put({ id, kind, token, expiresAt:Date.now()+duration });
    return true;
  });
  return acquired ? token : null;
}
export async function release(id, token) {
  await db.transaction('rw', db.runtime, async () => {
    if ((await db.runtime.get(id))?.token === token) await db.runtime.delete(id);
  });
}
