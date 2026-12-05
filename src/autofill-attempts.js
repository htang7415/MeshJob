export const autoFillFieldKey=row=>JSON.stringify([row.name||row.id,row.label,row.type,row.group]);

export function canAutoFillField(row,attempts,at=Date.now()) {
  if(row.edited||row.disabled||row.attachmentPending||row.filled&&!row.preset&&!row.meshJobOwned&&row.type!=='skill-picker') return false;
  const attempt=attempts.get(autoFillFieldKey(row));
  return !attempt||row.type!=='skill-picker'&&!attempt.accepted&&attempt.count<2&&attempt.retryAt<=at;
}

export function recordAutoFillPass(attempts,considered,results,at=Date.now()) {
  const accepted=new Set(results.filter(row=>row.state==='filled').map(row=>considered.get(row.id)));
  const retryAt=at+350;
  let retry=false;
  for(const key of new Set(considered.values())) {
    const previous=attempts.get(key);
    if(previous?.accepted) continue;
    const count=(previous?.count??0)+1;
    const filled=accepted.has(key);
    attempts.set(key,{count,accepted:filled,retryAt});
    retry ||= !filled&&count===1;
  }
  return retry?retryAt:null;
}
