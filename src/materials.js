import { db } from './db.js';
import { hash, list, normalized, nowISO, trim, uid } from './domain.js';
import { ANSWER_QUESTION_LIMIT, canonicalAnswerKey, fieldQuestion, knownAnswerKey, oppositeBinary, savedFieldQuestion, sponsorshipQuestion, workQuestion } from './form-rules.js';

async function readPdf(bytes,signal) {
  const pdf=await import(chrome.runtime.getURL('pdf-runtime.mjs'));
  pdf.GlobalWorkerOptions.workerSrc=chrome.runtime.getURL('pdf-worker.mjs');
  const task=pdf.getDocument({data:bytes.slice(),isEvalSupported:false,useWasm:false,disableFontFace:true,enableXfa:false,stopAtErrors:true});
  const stop=()=>void task.destroy().catch(()=>{});
  const timer=setTimeout(stop,15_000);
  signal?.addEventListener('abort',stop,{once:true});
  try {
    const document=await task.promise;
    let text='';
    for(let page=1;page<=document.numPages&&page<=100&&text.length<150000;page++) {
      signal?.throwIfAborted();
      const view=await document.getPage(page);
      const content=await view.getTextContent();
      text+=content.items.map(word=>word.str+(word.hasEOL?'\n':' ')).join('')+'\n';
      view.cleanup();
    }
    return text.trim().slice(0,150000);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',stop);
    await task.destroy().catch(()=>{});
  }
}
export async function storeMaterial({file,type,label,tags,text,id,signal}) {
  if (!['resume','cover'].includes(type)) throw new Error('Select a material type.');
  if (!file&&!id) throw new Error('Choose a PDF.');
  let replacement;
  let warning;
  if (file) {
    if (!/\.pdf$/i.test(file.name)||file.type&&!['application/pdf','application/octet-stream'].includes(file.type)) throw new Error('Choose an original PDF file.');
    if (file.size>60_000_000) throw new Error('Choose a PDF smaller than 60 MB.');
    const bytes=new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-') throw new Error('File does not have a PDF header.');
    replacement={name:file.name.replace(/[\/\\\0]/g,'_').slice(-254),hash:await hash(bytes),blob:new Blob([bytes],{type:'application/pdf'})};
    if (!text) {
      try { text=await readPdf(bytes,signal); } catch { warning='Could not extract text. The original PDF is available for upload.'; }
      if (!text) warning ||= 'No extractable text. Add tags or text if you want matching assistance.';
    }
  }
  signal?.throwIfAborted();
  const item=await db.transaction('rw',db.materials,db.applications,db.events,db.runtime,async()=>{
    const old=id?await db.materials.get(id):null;
    if(id&&(!old||old.archived||old.type!==type)) throw new Error('This material is no longer available.');
    const saved={...old,...replacement,id:old?.id??uid(),type,
      label:trim(label).slice(0,200)||(replacement??old).name,tags:list(tags).slice(0,100).map(value=>value.slice(0,240)),
      revision:replacement?(old?.revision??0)+1:old.revision,text:String(text??old?.text??'').slice(0,150000),updatedAt:nowISO()};
    if(replacement&&old?.blob) {
      // Older metadata edits could advance the revision while keeping the same PDF.
      const references=materials=>[materials?.resume,materials?.cover].some(ref=>
        ref?.id===old.id&&(ref.revision===old.revision||old.hash&&ref.hash===old.hash));
      // A previous selection can become current again after undo.
      const used=await db.applications.filter(app=>references(app.materials)||references(app.originalMaterials)).first()
        ?? await db.events.filter(event=>event.kind==='materials'&&references(event.materials)).first();
      if(used) await db.materials.put({...old,id:old.id+'@'+old.revision,archived:true,parentId:old.id});
    }
    await db.materials.put(saved);
    // Old scores stay visible; the next check rescores shown jobs, and Claude is asked only where the chosen resume text changed.
    await db.runtime.delete('run:backfill');
    return saved;
  });
  return {item,warning};
}
export async function saveAnswer(raw,application) {
  return db.transaction('rw',db.answers,async()=>{
    let old=raw.id?await db.answers.get(raw.id):null;
    const scope=['company','global','role'].includes(raw.scope)?raw.scope:old?.scope??'global';
    const context=scope==='global'?'':trim(raw.context??old?.context).slice(0,240);
    const prompt=trim(raw.question).slice(0,ANSWER_QUESTION_LIMIT), work=workQuestion(prompt);
    const job=scope==='company'?{company:context,url:application?.url}:undefined;
    const question=work?.negative?work.question:prompt, questionKey=fieldQuestion(question,job);
    const response=String(raw.value??'').trim().slice(0,6000);
    const value=work?.negative?oppositeBinary(response):response;
    if (!questionKey||!value) throw new Error('Enter a question and answer.');
    if (scope==='company'&&!context) throw new Error('Enter the employer name.');
    if (scope==='role'&&!context) throw new Error('Open a tracked application to save this answer.');
    const canonical=knownAnswerKey(question,job);
    const inScope=row=>row.scope===scope&&(scope==='global'||(scope==='company'?
      normalized(row.context)===normalized(context):row.context===context));
    const equivalent=row=>savedFieldQuestion(row,job)===questionKey||
      !!canonical&&knownAnswerKey(row.question||row.questionKey,job)===canonical;
    const matches=await db.answers.filter(row=>inScope(row)&&equivalent(row)).toArray();
    if(old&&(!inScope(old)||!equivalent(old))&&matches.length)
      throw new Error('An answer for this question already exists in this scope. Edit that answer directly.');
    old??=matches.find(row=>normalized(row.question||row.questionKey)===canonical)??matches[0];
    const keepQuestion=!raw.id&&!workQuestion(old?.question||old?.questionKey)?.negative;
    const answer={...old,id:old?.id??uid(),question:keepQuestion&&old?.question||question,
      questionKey:keepQuestion&&old?.questionKey||questionKey,scope,context,type:old?.type??'any',value,verified:true,
      revision:(old?.revision??0)+1,updatedAt:nowISO()};
    await db.answers.put(answer);
    await db.answers.bulkDelete(matches.filter(row=>row.id!==answer.id).map(row=>row.id));
    return answer;
  });
}

export async function saveSponsorshipAnswers(country,{now,future,legacy}) {
  const combined=legacy&&now!=='Yes'&&future!=='Yes'&&!(now==='No'&&future==='No')?'Yes':'';
  await db.transaction('rw',db.answers,async()=>{
    for(const [timing,value] of [['now',now],['future',future],[undefined,combined]]) {
      const question=sponsorshipQuestion(country,timing);
      if(value) await saveAnswer({question,value,scope:'global'});
      else {
        const key=canonicalAnswerKey(question);
        await db.answers.filter(row=>row.verified&&row.scope==='global'&&canonicalAnswerKey(row.question,row.questionKey)===key).delete();
      }
    }
  });
}

export async function removeMaterial(id) {
  await db.transaction('rw',db.materials,db.settings,db.runtime,async()=>{
    await db.materials.delete(id);
    const config=await db.settings.get('settings');
    if(config?.defaultResume===id) config.defaultResume='';
    if(config?.defaultCover===id) config.defaultCover='';
    if(config) await db.settings.put(config);
    await db.runtime.delete('run:backfill');
  });
}

export const currentMaterials=rows=>rows.filter(row=>!row.archived);
export const TAILORED_RESUME='Tailored resume';
export const versionLabel=ref=>ref?.tailored?TAILORED_RESUME:ref?(ref.label||ref.name)+(ref.revision?' · v'+ref.revision:'')+(ref.external?' · External':''):'';
// Prefer the recorded revision, with a hash match for references affected by past metadata-only revision changes.
export async function materialFor(ref) {
  if(!ref?.id) return null;
  const current=await db.materials.get(ref.id);
  if(current?.blob&&(!ref.revision||current.revision===ref.revision)) return current;
  if(ref.revision) {
    const archived=await db.materials.get(ref.id+'@'+ref.revision);
    if(archived?.blob) return archived;
  }
  if(!ref.hash) return null;
  if(current?.blob&&current.hash===ref.hash) return current;
  return (await db.materials.where('id').startsWith(ref.id+'@')
    .filter(row=>row.parentId===ref.id&&row.hash===ref.hash&&row.blob).first())??null;
}
