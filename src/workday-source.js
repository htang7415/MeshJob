import { normalized } from './domain.js';
import { workdaySourceFallbackRank, workdaySourceOptions } from './form-rules.js';

export async function selectWorkdaySource(entry, prompt) {
  const source=entry.workdaySource;
  const rank=options=>workdaySourceOptions(options.map(option=>option.label),source);
  if(!await prompt.open()) return null;

  const query=source.choices[0];
  if(query&&prompt.searchable()) {
    const compact=value=>normalized(value).replaceAll(' ','');
    const alternate=source.choices.find(choice=>choice!==query&&compact(choice)===compact(query));
    for(const text of [query,alternate].filter(Boolean)) {
      if(!prompt.active()) return null;
      await prompt.search(text,options=>rank(options).specific.length>0);
      if(!prompt.active()) return null;
      const committed=prompt.selection();
      const [match]=rank(committed).specific;
      if(match!==undefined) return {label:committed[match].label,fallback:false};
      const options=await prompt.options([],options=>rank(options).specific.length>0);
      for(const index of rank(options).specific) {
        const option=options[index];
        if(option.kind==='category') continue;
        const result=await prompt.choose([],option.label);
        if(result==='selected') return {label:option.label,fallback:false};
        if(result==='category') break;
      }
      if(options.length) break;
    }
    if(!await prompt.reopen([])) return null;
  }

  let explored=false;
  const failed=new Set();
  const pathKey=(path,label)=>JSON.stringify([...path,label]);
  async function visit(path) {
    if(!prompt.active()||path.length>=4) return null;
    const options=await prompt.options(path);
    const {specific,categories}=rank(options);
    const branches=[...new Set([...specific,...categories.filter(index=>options[index].kind==='category'||
      options[index].kind==='unknown'&&entry.sourceFallback)])];
    for(const [index,optionIndex] of branches.entries()) {
      if(index&&!await prompt.reopen(path)) return null;
      const option=options[optionIndex];
      explored=true;
      const result=await prompt.choose(path,option.label);
      if(result==='selected') return {label:option.label,fallback:!specific.includes(optionIndex)};
      if(!result) failed.add(pathKey(path,option.label));
      if(result==='category') {
        const selected=await visit([...path,option.label]);
        if(selected) return selected;
      }
    }
    return null;
  }

  const selected=await visit([]);
  if(selected||!entry.sourceFallback||explored&&!await prompt.reopen([])) return selected;

  async function fallback(path) {
    if(!prompt.active()||path.length>=4) return null;
    const options=await prompt.options(path);
    const channel=rank(options).categories;
    const candidates=options.map((option,index)=>({option,rank:workdaySourceFallbackRank(option.label),channel:channel.indexOf(index)}))
      .filter(({option,rank,channel})=>!failed.has(pathKey(path,option.label))&&(rank>=0||channel>=0))
      .sort((a,b)=>(a.channel<0?100+a.rank:a.channel)-(b.channel<0?100+b.rank:b.channel));
    for(const [index,{option}] of candidates.entries()) {
      if(index&&!await prompt.reopen(path)) return null;
      const result=await prompt.choose(path,option.label);
      if(result==='selected') return {label:option.label,fallback:true};
      if(result==='category') {
        const selected=await fallback([...path,option.label]);
        if(selected) return selected;
      }
    }
    return null;
  }
  return fallback([]);
}
