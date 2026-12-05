import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { countryName, httpUrl, normalized } from '../src/domain.js';
import { choiceTypes, company, country, fakeProfile, providers, questions, screeningCorpus, usJob } from '../test/fixtures/screening-corpus.mjs';
import {
  ANSWER_PRESETS, agreeOption, applicationOnlyAnswer, calendarDate, canonicalAnswerKey, citizenshipCountries,
  createFillPlan, fieldKey, fieldQuestion, oppositeBinary, pickAttestationOption, pickBinaryOption, pickMessagingOption, pickOption, pickRaceOption,
  pickSourceOption, pickStartDate, pickVeteranOption, pickWorkdaySourceFallback, radioOptionLabel, retiredWorkAnswer, sponsorshipStatus, veteranStatus, workQuestion
} from '../src/form-rules.js';

export function screeningField(row,provider,type) {
  return {id:row.id,label:row.label,options:row.options,type,required:true,workday:provider==='workday',oracle:provider==='oracle'};
}

export function plannedChoice(field,entry) {
  if(!entry) return null;
  const {value,authority,exact,binary,race,veteran,attestation,startDate,season,choices,fallback,agree,workdaySource,sourceFallback}=entry;
  const labels=field.type==='radio'?field.options.map(option=>radioOptionLabel(option,field.label)):field.options;
  const exactKey=label=>label.trim().toLowerCase();
  const exactMatches=exact?labels.flatMap((label,index)=>exactKey(label)===exactKey(value)?[index]:[]):[];
  let index=exact?(exactMatches.length===1?exactMatches[0]:-1):
    attestation?pickAttestationOption(labels,attestation):startDate?pickStartDate(labels,value,season):
    choices?pickSourceOption(labels,choices,fallback):veteran?pickVeteranOption(labels,veteran):agree?agreeOption(labels):
    (binary?pickBinaryOption:authority==='messaging'?pickMessagingOption:race?pickRaceOption:pickOption)(labels,value);
  if(index<0&&sourceFallback) index=pickWorkdaySourceFallback(labels,workdaySource);
  return field.options[index]??null;
}

const keyFor=question=>canonicalAnswerKey(question);
const ageAuthorizationKeys=[questions.age,questions.authorization].map(keyFor);
const canonical=row=>canonicalAnswerKey(row.question,row.questionKey);
const labelOf=row=>row.question||row.questionKey;
const presets=new Map(ANSWER_PRESETS.map(preset=>[keyFor(preset.question),preset]));
const timingKeys=[questions.now,questions.future,questions.combined].map(keyFor);
const relatedFamilies=[
  ['Minimum working age',questions.age,questions.legalAge],
  ['Restrictive agreements',questions.obligations,questions.noncompete,questions.nonsolicit]
];
const families=new Map(relatedFamilies.flatMap(([family,...labels])=>labels.map(label=>[keyFor(label),family])));
const relatedGroup=key=>families.get(key)??(
  /\blegal (?:working |minimum )?age (?:to work|required|requirement|in)\b/.test(key)?'Minimum working age':key);
const binary=['Yes','No'];
const sameValue=(a,b)=>a.trim().toLowerCase()===b.trim().toLowerCase();
const scopeKey=row=>JSON.stringify([row.scope,row.scope==='global'?'':row.scope==='company'?normalized(row.context):row.context]);
const scopeJob=(job,row)=>({...job,...(row.scope==='role'?{id:row.context}:row.scope==='company'?{company:row.context}:{})});
const inScope=(row,job)=>row.scope==='global'||row.scope==='company'&&normalized(row.context)===normalized(job.company)||
  row.scope==='role'&&row.context===job.id;

function suspicious(row,key) {
  const label=labelOf(row), text=normalized(label), value=row.value.trim();
  const result=[];
  const preset=presets.get(key);
  const add=(reason,wrong=true)=>result.push({reason,wrong});
  if(!value) add('Empty answer');
  if(/(?:\+\s*1[\s().-]*){2}/.test(value)) add('Repeated +1 phone country code');
  if((/\b(?:url|website|portfolio link)\b/.test(text)||['linkedin','github','website'].includes(fieldKey({label,type:'text'})))&&!httpUrl(value))
    add('Expected an HTTP(S) URL');
  if(preset?.date&&!calendarDate(value)) add('Expected a calendar date in YYYY-MM-DD format',false);
  if(preset?.countries&&!value.split(/\s*,\s*/).every(countryName)) add('Expected a list of citizenship countries');
  if(preset?.choices) {
    const items=preset.multiple?value.split(/\s*;\s*/):[value];
    const picker=preset.question===questions.race?pickRaceOption:preset.question===questions.veteran?
      null:preset.choices.every(choice=>binary.includes(choice))?pickBinaryOption:pickOption;
    if(picker?items.some(item=>picker(preset.choices,item)<0):!veteranStatus(value)) add('Value does not match the preset answer choices');
  }
  if((timingKeys.includes(key)||key===keyFor(questions.relatives)||key===keyFor(questions.governmentUS))&&pickBinaryOption(binary,value)<0)
    add('Expected a Yes or No answer');
  // Require an employer-like target in the prompt. Generic motivation essays are contextual as well,
  // but their employer is unknown and the audit cannot propose a destination.
  const employer=/^(?:why (?:do you want|would you like) to (?:work (?:for|at)|join)|why (?:are you interested in|are you excited (?:about|to work (?:at|for))) (?:working (?:for|at) |joining )?|what (?:interests|excites) you about)\s+(.+?)[?.!]*$/i.exec(label)?.[1]?.trim();
  const target=employer&&normalized(employer);
  if(row.scope==='global'&&target&&!/^(?:(?:this|the|our|your|a|an|us)\b|working\b)/.test(target)&&
    /[a-z]/.test(target)&&!target.includes(' you ')) add('Company-specific essay is stored globally',false);
  return result;
}

function priority(row,key) {
  return (row.scope==='global'?4:0)+(normalized(labelOf(row))===key?2:0)+(row.verified?1:0);
}

function duplicateGroups(inventory,cleanup) {
  return [...Map.groupBy(inventory,item=>relatedGroup(item.key))].flatMap(([group,items])=>{
    if(items.length<2) return [];
    const equivalents=Map.groupBy(items,item=>item.key);
    const rows=[...equivalents.values()].flatMap(matches=>{
      const [kept,...rest]=matches.sort((a,b)=>Number(a.findings.some(f=>f.wrong))-Number(b.findings.some(f=>f.wrong))||
        priority(b.row,b.key)-priority(a.row,a.key));
      return [kept,...rest].map(item=>{
        const {row,key,findings}=item;
        const equal=sameValue(row.value,kept.row.value);
        const sameScope=scopeKey(row)===scopeKey(kept.row);
        const covered=sameScope||kept.row.scope==='global'&&!applicationOnlyAnswer(labelOf(kept.row))&&
          matches.filter(match=>match.row.scope==='global').every(match=>sameValue(match.row.value,kept.row.value));
        const interchangeable=kept.row.verified&&!kept.findings.some(f=>f.wrong)&&(kept.row.type==='any'||kept.row.type===row.type);
        const remove=item!==kept&&equal&&covered&&interchangeable;
        const recommendation=remove?'delete':item===kept?'keep':'review';
        if(remove&&!cleanup.has(row.id)) cleanup.set(row.id,{id:row.id,action:'delete',reason:'Equivalent to saved answer '+kept.row.id+' with the same value'});
        return {id:row.id,question:labelOf(row),canonicalKey:key,scope:row.scope,context:row.context,value:row.value,
          recommendation:cleanup.has(row.id)?'delete':recommendation,
          ...(item!==kept&&!equal?{disagreement:true}:{}),...(findings.length?{findings}: {})};
      });
    });
    return [{group,relatedButDistinct:equivalents.size>1,disagreement:rows.some(row=>row.disagreement),
      relatedValuesDiffer:equivalents.size>1&&items.some(({row})=>!sameValue(row.value,items[0].row.value)),rows}];
  });
}

function conflicts(inventory) {
  const groups=Map.groupBy(inventory,item=>JSON.stringify([normalized(item.row.questionKey||labelOf(item.row)),scopeKey(item.row)]));
  const exact=[...groups.values()].filter(items=>items.some(({row})=>!sameValue(row.value,items[0].row.value)))
    .map(items=>items.map(({row})=>row.id));
  const semantic=[...Map.groupBy(inventory,item=>JSON.stringify([item.key,scopeKey(item.row)])).values()]
    .filter(items=>items.some(({row})=>!sameValue(row.value,items[0].row.value))).map(items=>items.map(({row})=>row.id));
  const sponsorship=[...Map.groupBy(inventory.filter(item=>timingKeys.includes(item.key)),item=>scopeKey(item.row)).values()]
    .flatMap(items=>{
      const rows=items.map(({row})=>row);
      const job=scopeJob(usJob('workday'),rows[0]);
      return sponsorshipStatus(country,rows,job).conflict?[rows.map(row=>row.id)]:[];
    });
  return {exact,semantic,sponsorship};
}

function optionSets(label,key,inventory) {
  const preset=presets.get(key);
  const inputs=inventory.filter(item=>item.key===key&&!item.findings.some(finding=>finding.wrong)).map(item=>item.row.value);
  if(preset?.choices) return preset.choices;
  if(preset?.countries) return [...new Set([country,'Canada','Mexico',...inputs.filter(value=>countryName(value))])];
  if(timingKeys.includes(key)||/^(?:are|do|does|is|can|have|will|would)\b/i.test(label)) return binary;
  const standard=screeningCorpus.find(row=>row.expected!==null&&row.canonical&&keyFor(row.canonical)===key&&!row.derive)?.options??[];
  return [...new Set([...standard,...inputs,'No response'])];
}

function expectedFor(probe,field,job,inventory) {
  if(probe.reason||probe.providerOnly&&job.provider!==probe.provider) return null;
  const key=probe.canonical&&keyFor(probe.canonical);
  const derive=probe.derive??(normalized(probe.label)===normalized(questions.relatives)?'relatives':'');
  const timing=timingKeys.indexOf(key);
  const nationality=derive.startsWith('citizen:')?derive.slice(8):null;
  const citizenshipKeys=nationality?[keyFor('Are you a citizen of '+nationality+'?')]:[];
  const candidates=inventory.filter(item=>[key,...citizenshipKeys,...(timing>=0?timingKeys:[]),
    ...(derive==='ageAuthorization'?ageAuthorizationKeys:[])].includes(item.key)&&
    item.row.verified&&!item.retired&&inScope(item.row,job)&&(item.row.type==='any'||item.row.type===field.type)&&
    (item.row.scope!=='global'||!applicationOnlyAnswer(labelOf(item.row))||
      derive==='relatives'&&normalized(labelOf(item.row))===normalized(questions.relatives)));
  const usable=candidates.filter(item=>!item.findings.some(finding=>finding.wrong));
  const rank={global:0,company:1,role:2};
  const bestRow=(question,items=usable)=>{
    const ranked=items.filter(item=>item.key===question).sort((a,b)=>rank[b.row.scope]-rank[a.row.scope]);
    const top=ranked.filter(item=>item.row.scope===ranked[0]?.row.scope);
    return top.length&&top.every(item=>sameValue(item.row.value,top[0].row.value))?top[0].row:null;
  };
  const best=(question,items)=>bestRow(question,items)?.value??null;
  let value=best(key);
  let flags={};
  if(derive==='employment'&&!candidates.length) value=probe.expected;
  if(derive==='relatives') {
    const scoped=candidates.filter(item=>item.row.scope!=='global');
    value=scoped.length?best(key,scoped.filter(item=>usable.includes(item))):pickBinaryOption(binary,value)===1?'No':null;
    flags={binary:true};
  }
  if(derive==='ageAuthorization') {
    value=ageAuthorizationKeys.every(question=>pickBinaryOption(binary,best(question))===0)?'Yes':null;
    flags={binary:true};
  }
  if(probe.negativeOnly) {
    value=pickBinaryOption(binary,value)===1?'No':null;
    flags={binary:true};
  }
  if(timing>=0) {
    const status=sponsorshipStatus(country,usable.map(item=>item.row),job,field);
    value=status[['now','future','combined'][timing]];
    if(workQuestion(field.label,job)?.negative) value=oppositeBinary(value);
    flags={binary:true};
  }
  if(nationality) {
    const scoped=best(citizenshipKeys[0],usable.filter(item=>item.row.scope!=='global'));
    const countries=citizenshipCountries(usable.map(item=>item.row));
    value=scoped??(countries?(countries.includes(nationality)?'Yes':'No'):best(citizenshipKeys[0]));
    flags={binary:true};
  }
  if(derive.startsWith('office:')) {
    const days=/^remote\b/i.test(value??'')?0:parseInt(value,10);
    value=Number.isInteger(days)?(days>=Number(derive.slice(7))?'Yes':'No'):null;
    flags={binary:true};
  }
  if(key===keyFor(questions.authorization)||key===keyFor(questions.legalAge)) flags={binary:true};
  if(key===keyFor(questions.race)) flags={race:true};
  if(key===keyFor(questions.start)&&calendarDate(value)) flags={startDate:true,season:true};
  if(derive==='messaging') flags={authority:'messaging'};
  if(key===keyFor(questions.veteran)) {
    const saved=bestRow(key);
    const savedProtected=/\bprotected veterans?\b/i.test(labelOf(saved??{})??'');
    let status=veteranStatus(value);
    if(status==='no') status=savedProtected?'not-protected':'not-veteran';
    if(status==='yes'&&savedProtected) status='protected';
    flags={veteran:{status,protectedOnly:/\bprotected veterans?\b/i.test(field.label)}};
  }
  return value?plannedChoice(field,{value,...flags}):null;
}

function runAudit(rows) {
  const inventory=rows.map(row=>{
    const key=canonical(row);
    return {row,key,findings:suspicious(row,key),retired:retiredWorkAnswer(labelOf(row)),matched:new Set(),affected:new Set(),probes:new Set()};
  });
  const byKey=Map.groupBy(inventory,item=>item.key);
  const probes=[
    ...screeningCorpus.map(row=>({...row,origin:'corpus'})),
    ...ANSWER_PRESETS.map((preset,index)=>({id:'preset-'+(index+1),label:preset.question,canonical:preset.question,
      options:optionSets(preset.question,keyFor(preset.question),inventory),origin:'preset'})),
    ...inventory.map(({row,key},index)=>({id:'saved-'+(index+1),label:row.questionKey||labelOf(row),canonical:labelOf(row),
      options:optionSets(labelOf(row),key,inventory),origin:'saved key',scopeRow:row,forceAbstain:retiredWorkAnswer(labelOf(row))}))
  ];
  const results=[];
  for(const probe of probes) {
    const exact=fieldQuestion(probe.label);
    const candidates=[...new Set([probe.canonical&&keyFor(probe.canonical),keyFor(probe.label),exact,
      ...(probe.derive==='ageAuthorization'?ageAuthorizationKeys:[]),
      ...(probe.topic==='combined'||timingKeys.includes(keyFor(probe.label))?timingKeys:[])].flatMap(key=>byKey.get(key)??[]))];
    const scoped=probe.scopeRow?[probe.scopeRow]:[null,...new Map(candidates.filter(({row})=>row.scope!=='global')
      .map(({row})=>[scopeKey(row),row])).values()];
    for(const scope of scoped) for(const provider of providers) {
      const job=scope?scopeJob(usJob(provider),scope):usJob(provider);
      const visible=candidates.filter(({row})=>inScope(row,job));
      for(const type of choiceTypes) {
        const field=screeningField(probe,provider,type);
        if(probe.origin==='corpus') field.label=field.label.replaceAll(company,()=>job.company);
        const profile=probe.derive==='employment'?fakeProfile:{};
        const plan=answers=>createFillPlan([field],{answers,job,profile})[0];
        const entry=plan(rows);
        const selected=plannedChoice(field,entry);
        const expected=probe.forceAbstain?null:expectedFor(probe,field,job,inventory);
        const status=selected===null?'abstained':selected===expected?'planned value':'wrong pick';
        const hit=(probe.provider===provider&&probe.type===type?'fixture control':'matrix')+
          (scope&&scope.scope!=='global'?' · '+scope.scope+' '+scope.context:'');
        results.push({case:probe.id,origin:probe.origin,topic:probe.topic,label:field.label,canonical:probe.canonical,
          options:probe.options,provider,type,scenario:hit,status,planned:entry?.value??null,selected,expected,
          ...(probe.reason?{reason:probe.reason}:{}),...(selected===null&&expected!==null?{missed:true}:{})});
        if(selected===null||!['verified','messaging','profile'].includes(entry?.authority)) continue;
        const choice=answers=>plannedChoice(field,plan(answers));
        for(const item of visible) {
          if(!item.row.verified||item.retired||item.row.type!=='any'&&item.row.type!==type) continue;
          if(choice(rows.filter(row=>row!==item.row))!==selected) {
            (probe.origin==='corpus'?item.affected:item.probes).add(probe.id);
            if(probe.origin==='corpus') item.matched.add(probe.id);
          } else if(choice([item.row])===selected&&choice([])!==selected) {
            (probe.origin==='corpus'?item.matched:item.probes).add(probe.id);
          }
        }
      }
    }
  }
  const cleanup=new Map(inventory.filter(({row,findings})=>row.scope==='role'&&findings.some(finding=>finding.wrong))
    .map(({row,findings})=>[row.id,{id:row.id,action:'delete',reason:findings.filter(finding=>finding.wrong).map(finding=>finding.reason).join('. ')}]));
  const duplicates=duplicateGroups(inventory,cleanup);
  const answerRows=inventory.map(({row,key,findings,retired,matched,affected,probes})=>({
    id:row.id,question:row.question,questionKey:row.questionKey,canonicalKey:key,scope:row.scope,context:row.context,value:row.value,
    type:row.type,verified:row.verified,retired,suspicious:findings,matchedCases:[...matched],affectedCases:[...affected],
    matchedProbes:[...probes],neverMatched:matched.size===0
  }));
  return {records:rows.length,corpusByTopic:Object.fromEntries([...Map.groupBy(screeningCorpus,row=>row.topic)].map(([topic,cases])=>[topic,cases.length])),
    conflicts:conflicts(inventory),duplicates,answers:answerRows,cases:results,cleanupPlan:[...cleanup.values()]};
}

const cell=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/\|/g,'\\|').replace(/\r?\n/g,' ↵ ');
const table=(headers,rows)=>[headers,headers.map(()=>'---'),...rows].map(row=>'| '+row.map(cell).join(' | ')+' |').join('\n');

function markdown(report) {
  const {answers,cases,conflicts,duplicates,cleanupPlan,corpusByTopic}=report;
  return [
    '# Saved Answers audit',
    `The input contains ${answers.length} rows. The audit ran ${cases.length} field plans. All jobs were simulated US postings. No site was contacted and no answers were changed.`,
    'Each corpus label and option set is tested with every provider and choice control. The saved-key and preset probes are synthetic. An abstention marked “missed” had a usable expected option. A plan value with no selected option could never select from the supplied list. The former-employee fixture uses synthetic employment history because the export contains only Answers.',
    'A matched case selected the same option from a row alone or changed when that row was removed. Exact-key probes are reported separately. Related questions with distinct canonical keys are grouped for review and never treated as interchangeable.',
    '## Corpus topics',table(['Topic','Cases'],Object.entries(corpusByTopic)),
    '## Saved answers',table(['ID','Question key','Scope','Context','Value','Matched corpus cases','Affected by removing row','Synthetic probes','Findings'],
      answers.map(row=>[row.id,row.questionKey,row.scope,row.context,row.value,row.matchedCases.join(', ')||'Never matched',
        row.affectedCases.join(', '),row.matchedProbes.join(', '),[...(row.retired?['Retired']:[]),...row.suspicious.map(f=>f.reason)].join('. ')])),
    '## Conflicts',table(['Kind','IDs'],Object.entries(conflicts).flatMap(([kind,groups])=>groups.map(ids=>[kind,ids.join(', ')]))),
    '## Semantic duplicate groups',
    ...duplicates.map(({group,relatedButDistinct,disagreement,relatedValuesDiffer,rows})=>[
      '### '+cell(group),
      relatedButDistinct?'Related questions with distinct meanings. Keep one row for each canonical question.':'Rows map to the same canonical question.',
      disagreement?'Saved values disagree. Review the differing rows.':relatedValuesDiffer?'The distinct questions have different saved values.':'',
      table(['ID','Canonical key','Scope','Context','Value','Recommendation'],rows.map(row=>[
        row.id,row.canonicalKey,row.scope,row.context,row.value,row.recommendation+(row.disagreement?' · values disagree':'')]))
    ].filter(Boolean).join('\n\n')),
    '## Proposed cleanup',table(['ID','Action','Reason'],cleanupPlan.map(row=>[row.id,row.action,row.reason])),
    '## Case results',table(['Case','Origin','Provider','Control','Scenario','Label','Options','Result','Plan value','Selected','Expected','Reason'],
      cases.map(row=>[row.case,row.origin,row.provider,row.type,row.scenario,row.label,row.options.join(' / '),
        row.status+(row.missed?' · missed':''),row.planned,row.selected,row.expected,row.reason]))
  ].join('\n\n')+'\n';
}

// Resolve existing ancestors before creating anything so symlinked output paths cannot land in a checkout.
async function resolvedPath(path) {
  try { return await realpath(path); }
  catch(error) {
    if(error.code!=='ENOENT'||dirname(path)===path) throw error;
    return join(await resolvedPath(dirname(path)),basename(path));
  }
}

async function outputDirectory(out) {
  const root=await realpath(fileURLToPath(new URL('..',import.meta.url)));
  const requested=resolve(out), destination=await resolvedPath(requested);
  const inside=path=>{
    const segment=relative(root,path);
    return segment===''||!segment.startsWith('..'+sep)&&segment!=='..'&&!isAbsolute(segment);
  };
  if(inside(requested)||inside(destination)) throw new Error('The output directory must be outside the repository.');
  for(let ancestor=destination;;ancestor=dirname(ancestor)) {
    if(await stat(join(ancestor,'.git')).then(()=>true,error=>{if(error.code==='ENOENT') return false; throw error;}))
      throw new Error('The output directory must be outside Git checkouts.');
    if(dirname(ancestor)===ancestor) break;
  }
  return destination;
}

async function main() {
  const {values}=parseArgs({options:{answers:{type:'string'},out:{type:'string'}}});
  if(!values.answers||!values.out) throw new Error('Usage: node scripts/answers-audit.mjs --answers <file> --out <dir>');
  const out=await outputDirectory(values.out);
  const input=await realpath(values.answers);
  const files=['report.md','report.json','cleanup-plan.json'];
  if(await Promise.all(files.map(name=>resolvedPath(join(out,name)))).then(paths=>paths.includes(input)))
    throw new Error('The input file and report paths must be different.');
  await mkdir(out,{recursive:true,mode:0o700});
  const temp=await mkdtemp(join(out,'.answers-audit-'));
  try {
    let answers;
    try { answers=JSON.parse(await readFile(input,'utf8')); }
    catch(error) { if(error instanceof SyntaxError) throw new Error('The answer export is invalid JSON.'); throw error; }
    if(!Array.isArray(answers)||answers.some(row=>!row||typeof row.id!=='string'||typeof row.questionKey!=='string'||
      !['global','role','company'].includes(row.scope)||typeof row.value!=='string'))
      throw new Error('Expected an array of saved answer rows.');
    const report=runAudit(answers);
    const outputs=[markdown(report),JSON.stringify(report,null,2)+'\n',JSON.stringify(report.cleanupPlan,null,2)+'\n'];
    for(const [index,name] of files.entries()) {
      await writeFile(join(temp,name),outputs[index],{mode:0o600,flag:'wx'});
      await rename(join(temp,name),join(out,name));
    }
    const summary={savedRows:report.records,corpusCases:screeningCorpus.length,plans:report.cases.length,
      matchedRows:report.answers.filter(row=>!row.neverMatched).length,duplicateGroups:report.duplicates.length,
      suspiciousRows:report.answers.filter(row=>row.suspicious.length).length,retiredRows:report.answers.filter(row=>row.retired).length,
      wrongPicks:report.cases.filter(row=>row.status==='wrong pick').length,missed:report.cases.filter(row=>row.missed).length,
      proposedChanges:report.cleanupPlan.length};
    console.log(JSON.stringify(summary));
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
