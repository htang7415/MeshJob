import { db } from './db.js';
import { acceptedMilestones } from './tracker.js';
export function percentile(values,p) {
  if (!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.max(0,Math.ceil(p*sorted.length)-1)];
}
export const CLAUDE_SEARCH_WINDOW_MS=14*24*60*60*1000;
export function claudeSearchJobIds(now) {
  const key=at=>['Claude search',new Date(at).toISOString()];
  return db.jobs.where('[attribution+firstSeenAt]').between(key(now-CLAUDE_SEARCH_WINDOW_MS),key(now),true,true).primaryKeys();
}
export function claudeSearchYield(jobIds,applications) {
  // Maintenance can delete jobs, so this counts only rows still in the database.
  const applicationJobs=new Set(applications.map(app=>app.jobId));
  return {added:jobIds.length,engaged:jobIds.filter(id=>applicationJobs.has(id)).length};
}
export function statsPeriod(period,at=new Date()) {
  const year=at.getFullYear(),month=at.getMonth();
  const start={
    week:new Date(year,month,at.getDate()-(at.getDay()+6)%7),
    month:new Date(year,month,1),
    year:new Date(year,0,1)
  }[period];
  if(!start) return {label:'All time'};
  const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});
  return {start:start.getTime(),end:at.getTime(),label:date.format(start)+' – '+date.format(at)};
}
export function analyze({applications,events,range={}}) {
  const history=Map.groupBy(events,event=>event.applicationId);
  const submitted=applications.filter(app=>{
    if(!app.appliedAt)return false;
    const at=Date.parse(app.appliedAt);
    return Number.isFinite(at)&&(range.start==null||at>=range.start)&&(range.end==null||at<=range.end);
  });
  const reached=submitted.map(app=>{
    const stages=acceptedMilestones(app,history.get(app.id)??[]);
    if(!stages.size) stages.add(app.status); // Legacy snapshots may have no stage history.
    return stages;
  });
  const stageCount=stage=>reached.filter(stages=>stages.has(stage)).length;
  return {overall:{applications:submitted.length,OA:stageCount('OA'),interviews:stageCount('Interview'),
    offers:stageCount('Offer'),rejected:stageCount('Rejected'),withdrawn:stageCount('Withdrawn'),accepted:stageCount('Accepted')},
    drafts:applications.filter(app=>!app.appliedAt).length};
}
