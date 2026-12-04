import { DomUtils,parseDocument } from 'htmlparser2';

// Store option labels and hierarchy only. Never store site responses or executable markup.
export function snapshotChoices(fields) {
  return fields.flatMap(({domId,type,promptTrace})=>{
    if(!domId||!promptTrace?.length) return [];
    const menus=new Map();
    let query;
    for(const step of promptTrace) {
      if(step.event==='opened') query=undefined;
      if(step.event==='search input and Enter'||step.event==='search results') query=step.query;
      if(!['options','search results','scrolled','paged','category'].includes(step.event)||!step.options?.length) continue;
      const path=step.path??[], key=JSON.stringify([path,query]);
      if(!menus.has(key)) menus.set(key,{path,query,options:new Map()});
      const {options}=menus.get(key);
      const counts=new Map();
      for(const option of step.options) {
        // Keep duplicate labels in the same window so replay still rejects ambiguous choices.
        const count=counts.get(option.label)??0;
        counts.set(option.label,count+1);
        options.set(JSON.stringify(option.position?['position',option.position]:['label',option.label,count]),option);
      }
    }
    return menus.size?[{id:domId,type,menus:[...menus.values()].map(menu=>({...menu,options:[...menu.options.values()]}))}]:[];
  });
}

export function appendSnapshotChoices(html,choices) {
  if(!choices.length) return html;
  const encoded=Buffer.from(JSON.stringify(choices)).toString('base64');
  return html.replace(/<head(?:\s[^>]*)?>/i,head=>head+'<meta name="meshjob-snapshot-choices" content="'+encoded+'">');
}

export function readSnapshotChoices(html) {
  const marker=DomUtils.findOne(node=>node.name==='meta'&&node.attribs.name==='meshjob-snapshot-choices',parseDocument(html).children);
  return marker?JSON.parse(Buffer.from(marker.attribs.content,'base64').toString('utf8')):[];
}

// Executed by the harness in the intercepted document, with the site's scripts and network disabled.
export function mountSnapshotChoices(captured) {
  const visible=node=>node?.getClientRects().length&&getComputedStyle(node).visibility==='visible'&&
    !node.closest('[hidden],[aria-hidden=true]');
  const tidy=text=>text?.trim().replace(/\s+/g,' ');
  const roots=[document];
  for(const root of roots) for(const node of root.querySelectorAll('*')) if(node.shadowRoot) roots.push(node.shadowRoot);
  for(const root of roots) {
    const controls=root.querySelectorAll('button[aria-haspopup=listbox],input[data-uxi-multiselect-id],input[data-automation-id=searchBox]');
    for(const control of controls) {
      const entry=captured.find(row=>row.id===control.id);
      const button=control.tagName==='BUTTON';
      const widget=control.closest('[data-automation-id=multiSelectContainer],[data-automation-id^=formField-]')??control.parentElement;
      const listSelector='[role=listbox],[data-automation-id=activeListContainer],[data-automation-id=promptOptions]';
      const ids=['aria-controls','aria-owns'].flatMap(name=>(control.getAttribute(name)??'').split(/\s+/)).filter(Boolean);
      const owner=control.getAttribute('data-uxi-multiselect-id');
      const owned=owner&&'[data-uxi-multiselect-id="'+CSS.escape(owner)+'"]';
      const local=[...widget.querySelectorAll(listSelector)].filter(list=>visible(list)&&!list.closest('[data-automation-id=selectedItemList]'));
      const outer=local.filter(list=>!local.some(parent=>parent!==list&&parent.contains(list)));
      const original=ids.map(id=>root.getElementById(id)).find(list=>visible(list)&&list.matches(listSelector))??[...root.querySelectorAll(listSelector)].find(list=>
        visible(list)&&!list.closest('[data-automation-id=selectedItemList]')&&
        (control.id&&list.getAttribute('aria-labelledby')?.split(/\s+/).includes(control.id)||owned&&(list.matches(owned)||list.querySelector(owned))))??
        (outer.length===1?outer[0]:null);
      const menus=entry?.menus.slice()??[];
      if(original) {
        const optionNodes=[...original.querySelectorAll('[role=option],[role=treeitem],[role=checkbox],[data-automation-id=menuItem],[data-automation-id=promptOption]')]
          .filter(node=>visible(node)&&!node.parentElement.closest('[role=option],[role=treeitem],[role=checkbox],[data-automation-id=menuItem]'));
        const options=optionNodes.map(node=>{
            const label=node.matches('[data-automation-id=promptOption]')?node:node.querySelector('[data-automation-id=promptOption]')??node;
            return {label:tidy(label.getAttribute('data-automation-label')??label.textContent),
              kind:node.matches('[aria-haspopup]:not([aria-haspopup=false]),[aria-expanded]')?'category':
                node.matches('[role=checkbox],[aria-checked]')?'leaf':'unknown',
              disabled:!!node.closest('[disabled],[aria-disabled=true]'),
              setSize:Number(node.getAttribute('aria-setsize'))||undefined};
          }).filter(option=>option.label);
        if(options.length) {
          const query=button?undefined:control.value||undefined;
          if(!menus.some(menu=>!menu.path.length&&menu.query===query)) menus.push({path:[],query,options});
          if(original.contains(control)) optionNodes.forEach(node=>node.remove());
          else original.remove();
        }
      }
      if(!menus.length) continue;
      let list;
      const close=()=>{
        list?.remove();
        list=null;
        control.removeAttribute('aria-controls');
      };
      const open=(path=[],query)=>{
        close();
        const menu=menus.find(menu=>JSON.stringify(menu.path)===JSON.stringify(path)&&menu.query===query);
        list=document.createElement('div');
        list.id='meshjob-snapshot-options-'+control.id;
        list.setAttribute('role','listbox');
        list.dataset.automationId='activeListContainer';
        if(owner) list.dataset.uxiMultiselectId=owner;
        control.setAttribute('aria-controls',list.id);
        if(path.length||query||button) {
          if(!menu) control.dataset.meshjobSnapshotMissingOptions='';
        }
        for(const {label,kind,disabled,setSize} of menu?.options??[]) {
          const option=document.createElement('div');
          option.setAttribute('role','option');
          option.textContent=label;
          if(disabled) option.setAttribute('aria-disabled','true');
          if(setSize) option.setAttribute('aria-setsize',String(setSize));
          const branch=[...path,label];
          if(kind==='category'||menus.some(menu=>menu.query===query&&JSON.stringify(menu.path)===JSON.stringify(branch))) {
            option.setAttribute('aria-haspopup','listbox');
            if(!disabled) option.onclick=()=>open(branch,query);
          } else {
            if(kind==='leaf') option.setAttribute('aria-checked','false');
            if(!disabled) option.onclick=()=>{
              close();
              if(button) control.textContent=label;
              else {
                control.value='';
                const token=document.createElement('span');
                token.dataset.automationId='selectedItem';
                token.textContent=label;
                widget.append(token);
              }
            };
          }
          list.append(option);
        }
        widget.append(list);
      };
      control.addEventListener('click',()=>{if(!list) open([],button?undefined:control.value||undefined);});
      control.addEventListener('keydown',event=>{
        if(event.key==='Escape') close();
        if(event.key==='Enter') event.preventDefault();
      });
      if(!button) control.addEventListener('keyup',event=>{
        if(event.key==='Enter'&&control.value) open([],control.value);
      });
    }
  }
}

export function classifySnapshotFields(fields,rows,{ats,feedback}={}) {
  fields.forEach((field,index)=>{
    const reason=field.meshJob?.reason??'';
    if(ats==='workday'&&field.type==='file'&&/Workday did not list the uploaded file/.test(reason)) {
      Object.assign(field,{state:'needs live data',filled:false,replayReason:'Workday upload confirmation requires the live form.'});
      return;
    }
    if(field.state!=='missed') return;
    if(/^(?:Add the company and job title\b|locator\.waitFor: Timeout)/i.test(feedback??'')&&field.meshJob?.state==='no result') {
      field.state='unmeasured';
      field.replayReason='Replay did not finish the autofill attempt for this field.';
      return;
    }
    if(ats!=='workday') return;
    const {workday,type}=rows[index];
    const usable=step=>step.options?.some(option=>!option.disabled);
    const options=field.promptTrace?.some(usable);
    const picker=/^dateSection(?:Month|Year|Day)-input$/.test(field.name)&&
      /Select the date from the Workday calendar/.test(reason);
    const missingChoices=type==='prompt'||type==='skill-picker'||type==='combobox'&&workday;
    const missingData=field.control?.snapshotMissingOptions||
      !field.options?.length&&!options&&(/No accessible options|No option matches|no verified Field of Study/i.test(reason)||
        type==='skill-picker'&&/No confirmed match/.test(reason));
    if(!picker&&!(missingChoices&&missingData)) return;
    field.state='needs live data';
    field.replayReason=picker?'Workday calendar was absent from the snapshot.':'No usable Workday choices were captured for this field.';
  });
}
