const leaf=label=>({label,kind:'leaf'});
export const workdayCityPostings=[
  ['Sundsvall',{jobRequisitionLocation:{country:{alpha2Code:'SE'}}},'Sweden'],
  ['Aalborg',{country:{name:'Denmark'}},'Denmark'],
  ['Tampere',{country:'FI'},'Finland'],
  ['Liberec',{location:'Liberec, Czechia'},'Czechia'],
  ['Redmond',{country:{alpha2Code:'US'}},'United States'],
  ['Brooklyn Park',{jobRequisitionLocation:{country:'USA'}},'United States']
];
const category=(label,...children)=>({label,kind:'category',children});
export const workdaySourcePrompts={
  social:{pages:[[category('Social Media',leaf('Facebook'),leaf('LinkedIn'))]],answer:'LinkedIn',expected:'LinkedIn'},
  board:{pages:[[category('Job Board',leaf('Indeed'),leaf('LinkedIn'))]],answer:'LinkedIn',expected:'LinkedIn'},
  online:{pages:[[leaf('Online Job Board')]],answer:'LinkedIn',expected:'Online Job Board',fallback:true},
  website:{pages:[[category('Website',leaf('Company website'))]],answer:'Company website',expected:'Company website'},
  search:{pages:[[]],search:{LinkedIn:[[leaf('LinkedIn')]]},answer:'LinkedIn',expected:'LinkedIn'},
  'search-commits-selection':{pages:[[]],search:{},searchCommit:'LinkedIn',answer:'LinkedIn',expected:'LinkedIn'},
  'search-alias':{pages:[[]],search:{'Linked In':[[leaf('Linked In')]]},answer:'LinkedIn',expected:'Linked In'},
  'search-first':{pages:[[leaf('Online Job Board')]],search:{LinkedIn:[[leaf('LinkedIn')]]},answer:'LinkedIn',expected:'LinkedIn'},
  'search-fallback':{pages:[[category('Job Board',leaf('LinkedIn'))]],search:{},answer:'LinkedIn',expected:'LinkedIn'},
  'category-first':{pages:[[leaf('Online Job Board'),category('Job Board',leaf('LinkedIn'))]],answer:'LinkedIn',expected:'LinkedIn'},
  paged:{pages:[[leaf('Online Job Board')],[leaf('LinkedIn')]],paging:'button',answer:'LinkedIn',expected:'LinkedIn'},
  virtual:{pages:[[leaf('Online Job Board')],[leaf('LinkedIn')]],paging:'scroll',answer:'LinkedIn',expected:'LinkedIn'},
  'required-website':{pages:[['Advertisement','Government Job Portal','Partnership','Website','Workday']
    .map(label=>({label,kind:'unknown'}))],search:{},answer:'LinkedIn',expected:'Website',fallback:true},
  'workday-socially':{pages:[[leaf('Advertisement'),leaf('Government Job Portal'),leaf('Partnership'),
    {...category('Socially',leaf('LinkedIn')),kind:'unknown'},
    {...category('Website',leaf('Company website')),kind:'unknown',rejected:true},leaf('Workday')]],
    search:{},answer:'LinkedIn',expected:'LinkedIn'},
  'rejected-source-branch':{pages:[[{...category('Social Media',leaf('LinkedIn')),rejected:true},leaf('Online Job Board')]],
    search:{},answer:'LinkedIn',expected:'Online Job Board',fallback:true},
  'required-generic-order':{pages:[[leaf('Other'),leaf('Company Website'),leaf('Online Job Board')]],answer:'Unlisted Publisher',
    expected:'Online Job Board',fallback:true},
  'optional-no-fallback':{pages:[[leaf('Online Job Board'),leaf('Company Website'),leaf('Other')]],answer:'LinkedIn',optional:true,expected:null},
  unmatched:{pages:[[leaf('Employee Referral')]],search:{},answer:'LinkedIn',expected:null}
};

export function mountWorkdaySourcePrompt(fixture) {
  const input=document.getElementById('source--source'), pills=document.getElementById('source-pills');
  if(fixture.optional) {
    input.removeAttribute('aria-required');
    document.querySelector('label[for="source--source"] abbr')?.remove();
  }
  if(!fixture.search) {
    input.removeAttribute('data-automation-id');
    input.dataset.uxiWidgetType='selectinput';
  }
  let popup, page=0, pages=fixture.pages;
  const close=()=>{
    popup?.remove();
    popup=null;
    input.removeAttribute('aria-controls');
  };
  function commit(label) {
    close();
    input.value='';
    const token=document.createElement('div');
    token.dataset.automationId='selectedItem';
    token.textContent=label;
    pills.replaceChildren(token);
  }
  function render() {
    popup.replaceChildren();
    const options=pages[page]??[];
    if(fixture.paging==='scroll') {
      const spacer=document.createElement('div');
      spacer.style.height='180px';
      popup.append(spacer);
    }
    for(const option of options) {
      const item=document.createElement('div');
      item.setAttribute('role','option');
      item.dataset.automationId='menuItem';
      if(option.kind==='category') item.setAttribute('aria-haspopup','listbox');
      else if(option.kind==='leaf') item.setAttribute('aria-checked','false');
      const label=document.createElement('span');
      label.dataset.automationId='promptOption';
      label.textContent=option.label;
      label.onclick=()=>{
        if(option.rejected) {close();return;}
        if(option.children) {show([option.children]);return;}
        commit(option.label);
      };
      item.append(label);
      if(fixture.paging==='scroll') {
        item.style.position='absolute';
        item.style.top=page*70+5+'px';
      }
      popup.append(item);
    }
    if(fixture.paging==='button'&&page+1<pages.length) {
      const next=document.createElement('button');
      next.type='button';
      next.setAttribute('aria-label','Next page');
      next.textContent='Next page';
      next.onclick=()=>{page++;render();};
      popup.append(next);
    }
  }
  function show(next) {
    if(!popup) {
      popup=document.createElement('div');
      popup.id='source-results';
      popup.dataset.automationId='activeListContainer';
      popup.setAttribute('role','listbox');
      document.body.append(popup);
      input.setAttribute('aria-controls',popup.id);
      if(fixture.paging==='scroll') {
        popup.style.cssText='height:75px;overflow:auto;position:relative';
        popup.onscroll=()=>{
          const next=Math.min(pages.length-1,Math.floor(popup.scrollTop/50));
          if(next!==page) {page=next;render();}
        };
      }
    }
    pages=next;
    page=0;
    popup.scrollTop=0;
    render();
  }
  input.onclick=()=>show(fixture.pages);
  input.onkeyup=event=>{
    if(event.key==='Escape') close();
    if(event.key==='Enter'&&fixture.search) {
      const query=input.value;
      setTimeout(()=>{
        if(!popup||input.value!==query) return;
        if(fixture.searchCommit===query) commit(query);
        else show(fixture.search[query]??[[]]);
      },35);
    }
  };
}
