import { amazonPosting, amazonSubmitted, canonicalUrl, comeetPosting, companyFromLogo, companyFromPageTitle, countryName, distinctValues, httpUrl, JOB_DESCRIPTION_LIMIT, normalized, trim, workableApplication, workdayEmployer, workdayPageCompany, workdayTenant, pageChromeText, siteCompany } from './domain.js';
import { ANSWER_QUESTION_LIMIT, agreeOption, applicationAttestation, cleanLabel, consentField, privacyAgreement, criticalField, degreeChoice, degreeSearch, educationField, experienceDateKey, fieldKey, fieldQuestion, embeddedApplication, learnable, notificationPreference, oracleEvaluationConsent, pickAttestationOption, pickBinaryOption, pickDegree, pickLocationOption, pickMessagingOption, pickOption, pickOracleCounty, pickOraclePostal, pickPhoneCountry, pickRaceOption, pickRegionOption, pickSourceOption, pickStartDate, pickVeteranOption, pickWorkdayDegree, pickWorkdaySchool, pickWorkdaySkill, pickWorkdaySourceFallback, pickWorkdayStudy, radioOptionLabel, receiptSignature, RECEIPT_SELECTORS, registrationEmailField, requiredLabel, sameWorkdaySkill, screeningQuestion, todayValue, workdayConsent, workdayDegreeField, workdayLinkKey, workdayPhoneParts, workdaySchoolField, workdaySchoolQueries, workdaySkillQueries, workdayStudyField } from './form-rules.js';
import { selectWorkdaySource } from './workday-source.js';
import { fillOwnership, refreshOwnedFill } from './fill-ownership.js';
import { attachmentResult } from './attachment-result.js';

(() => {
  if (globalThis.meshJobContentInstalled) return;
  globalThis.meshJobContentInstalled = true;
  const win = window;
  const doc = document;
  let fields = new Map();
  let revision;
  let inspectedStep;
  let formContext;
  let busy = false;
  let cancelled = false;
  let intent = false;
  let pendingIntent;
  let receiptTimer;
  let lastReceipt;
  const expectedUrl = () => location.href;
  const names = new WeakMap();
  const ownership=fillOwnership(), edited=new WeakSet(), genericUploads=new WeakMap();
  const fillScope=()=>JSON.stringify([expectedUrl(),getStep()]);
  let counter = 0;
  const YES_NO = '.ashby-application-form-input-yesno';
  const COMPONENT_REQUIRED='[required]:not([required=false]),[aria-required=true]';
  const COMPONENT_DISABLED='[disabled]:not([disabled=false]),[aria-disabled=true],[readonly]';
  // Workday's dropdowns are buttons that open a listbox ("State", "Phone Device Type").
  const LIST_BUTTON = 'button[aria-haspopup="listbox"]';
  const WORKDAY_LIST = '[data-automation-id^="formField-"] button[aria-haspopup="listbox"]';
  const WORKDAY_POPUP = '[data-automation-id="activeListContainer"],[data-automation-id="promptOptions"]';
  const WORKDAY_PROMPT_PAGER = '[data-automation-id="promptNextPage"],[data-automation-id="loadMore"],button[aria-label="Next page" i],button[aria-label="Load more" i]';
  const WORKDAY_OPTION_LABEL = '[data-automation-id="promptOption"]';
  const WORKDAY_FILE = 'input[type=file]';
  const WORKDAY_UPLOAD = 'input[type=file][data-automation-id="file-upload-input-ref"],[data-automation-id*="drop-zone" i] input[type=file],[data-automation-id="fileUpload"] input[type=file]';
  const WORKDAY_SELECT_FILES = 'button,[role="button"]';
  const resumeHeading=title=>/^(?:resume(?: (?:or )?cv)?|cv|curriculum vitae)$/.test(fieldQuestion(title));

  const ORACLE_IMPORT='.apply-flow-block--profile-import';
  const ORACLE_UPLOAD='.apply-flow-block--file-upload .file-upload-wrapper__section';
  const ORACLE_RESUME=ORACLE_UPLOAD+' resume-upload-button input[type="file"].upload-button';
  function oracleResumeInput(root) {
    const inputs=[...root.querySelectorAll(ORACLE_RESUME)].filter(input=>!input.closest(ORACLE_IMPORT)&&
      (visible(input)||[...input.labels??[]].some(visible)));
    return inputs.length===1?inputs[0]:null;
  }
  const ORACLE_ATTACHMENT='attachment-preuploaded,.attachment-upload-button--saved,.attachment-upload-button--filled';
  const ORACLE_PILLS='ul[role="radiogroup"].cx-select-pills-container';
  const ORACLE_PILL=':scope > li > button[role="radio"][aria-checked]';
  const oraclePills=node=>providerOf()==='oracle'&&node.matches('button[role="radio"]')&&node.closest(ORACLE_PILLS);
  const pillLabel=node=>trim(node.querySelector('.cx-select-pill-name')?.textContent?.replace(/\u200b/g,''));
  const selectedPill=group=>group?.querySelector(ORACLE_PILL+'[aria-checked="true"]');
  function findOraclePills(root,label) {
    const groups=[...root.querySelectorAll(ORACLE_PILLS)].filter(group=>visible(group)&&
      cleanLabel(trim(group.getAttribute('aria-label')))===label);
    return groups.length===1?groups[0]:null;
  }
  function oracleAttachment(section,name) {
    const expected=trim(name);
    return [...section?.querySelectorAll(ORACLE_ATTACHMENT)??[]].some(item=>visible(item)&&
      item.innerText.split('\n').map(trim).some(text=>text&&(!expected||text===expected)));
  }
  const oracleCombo=node=>node.matches('input[role="combobox"]:is(.cx-select-input,[aria-haspopup="grid"],[name="addressLine1"])');
  const WORKDAY_DATE = '[data-automation-id="dateInputWrapper"]';
  const WORKDAY_DATE_INPUT = 'input:is([data-automation-id="dateSectionMonth-input"],[data-automation-id="dateSectionDay-input"],[data-automation-id="dateSectionYear-input"])';
  const WORKDAY_ERROR_TEXT = '[data-automation-id="inputAlert"],[data-automation-id="errorMessage"],.field-error';
  const WORKDAY_DATE_ERROR = WORKDAY_ERROR_TEXT+', [aria-invalid="true"]';
  const WORKDAY_CALENDAR = '[data-automation-id="datePicker"]';
  const WORKDAY_MONTH_PICKER = '[data-automation-id="monthPicker"]';
  const WORKDAY_EXPERIENCE = '[data-automation-id="applyFlowMyExpPage"]';
  const WORKDAY_SECTIONS = {
    experience:{label:'Work Experience',headings:['Work-Experience','Work-History'],automation:'workExperienceSection',identity:[
      ['employer',/^(?:employer|company|organization)(?: name)?$/],['title',/^(?:job title|title|position|role)$/]]},
    education:{label:'Education',headings:['Education'],automation:'educationSection',identity:[
      ['school',/^(?:school(?: name| or university)?|university|college|institution)$/]]},
    website:{label:'Websites',headings:['Websites'],automation:'websitesSection',link:true},
    linkedin:{label:'LinkedIn',headings:['LinkedIn'],automation:'linkedinSection',link:true}
  };
  const WORKDAY_SECTION_TITLE='h2,h3,h4,h5,h6,legend,[role="heading"]';
  const WORKDAY_LINK_SECTIONS='[role="group"][aria-labelledby],[data-automation-id="websitesSection" i],[data-automation-id="linkedinSection" i]';
  const LEGACY_ROWS = '[data-automation-id^="workExperience-"],[data-automation-id^="education-"],[data-meshjob-row]';
  const WORKDAY_ROWS = LEGACY_ROWS+', [data-automation-id^="websites-" i],[data-automation-id^="linkedin-" i],'+Object.values(WORKDAY_SECTIONS)
    .flatMap(({headings})=>headings.map(heading=>`[role="group"][aria-labelledby^="${heading}-" i][aria-labelledby$="-panel" i]`)).join(',');
  const selector = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]),textarea,select,[role="combobox"]:not(input),[role="checkbox"],[role="radio"],[contenteditable="true"],'+YES_NO+' > button,'+LIST_BUTTON;
  // Ashby asks Yes/No questions with two pressable buttons beside a hidden checkbox; they are read as one radio group.
  const choiceButton = node => node.tagName==='BUTTON' && !!node.parentElement?.matches(YES_NO);
  const picked = node => !!node.checked || node.getAttribute('aria-checked')==='true' || node.getAttribute('aria-pressed')==='true';
  // Visible text of a label or heading, without the controls, option lists and hidden status messages inside it.
  const SKIP_TEXT = 'input,select,textarea,button,option,svg,script,style,[role="listbox"],[role="option"],[aria-hidden="true"]';
  function textOf(root,composed=false) {
    let out = '';
    const content=composed?root?.shadowRoot??root:root;
    const children=composed&&content instanceof HTMLSlotElement?content.assignedNodes({flatten:true}):content?.childNodes;
    for (const child of children ?? []) {
      if (child.nodeType === Node.TEXT_NODE) out += child.textContent;
      else if (child.nodeType === Node.ELEMENT_NODE && !child.matches(SKIP_TEXT)) {
        const style = getComputedStyle(child);
        if (style.display !== 'none' && style.visibility !== 'hidden') out += ' ' + textOf(child,composed) + ' ';
      }
    }
    return trim(out);
  }
  // The block that holds one question and its controls (Ashby field entries, Lever questions, fieldsets, groups).
  const QUESTION = '.ashby-application-form-field-entry,:has(> .application-label),.application-question,fieldset,[role="group"],[role="radiogroup"],[data-automation-id^="formField-"]';
  // The question block of a control, unless the block also holds controls of another question (Ashby puts SMS
  // consent radios inside the phone field); belongs() says which controls are part of this one.
  function blockOf(node, belongs) {
    const block = node.closest(QUESTION);
    if (!block) return null;
    for (const control of block.querySelectorAll(selector)) if (visible(control) && !belongs(control)) return null;
    return block;
  }
  const optionControl = control => control.type==='radio' || control.getAttribute('role')==='radio' || choiceButton(control);
  const referencedText=(node,attribute='aria-labelledby')=>(node.getAttribute(attribute)??'').trim().split(/\s+/).filter(Boolean)
    .map(id=>textOf(node.getRootNode().getElementById?.(id)??doc.getElementById(id))).join(' ');
  function questionTitle(container) {
    if (!container) return '';
    const by = referencedText(container);
    const heading = container.querySelector(':scope > legend,:scope > label,:scope > .ashby-application-form-question-title,:scope > .application-label,:scope > label > .application-label,[data-automation-id="formLabel"]');
    return trim(by || (heading && textOf(heading)) || container.getAttribute('aria-label'));
  }
  // An option's own label (a radio, a checkbox in a group, an Ashby Yes/No button).
  const optionLabel = node => oraclePills(node) ? pillLabel(node) : choiceButton(node) ? trim(node.textContent) :
    trim((smartOneClick()&&node.matches('spl-radio')&&node.getAttribute('label')) || node.getAttribute('aria-label') ||
      [...(node.labels ?? [])].map(label=>textOf(label)).join(' ') || referencedText(node) || node.value);
  // Checkboxes that answer one question together ("How did you hear about us? Select all that apply").
  // Workday may wrap each box in a group of its own; then the field around them is the question, titled by its first label
  // that is not a box's own ("Please check one of the boxes below:").
  function checkboxNodes(node) {
    if (!node.matches('input[type=checkbox]')) return null;
    const isBox=control=>control.type==='checkbox';
    const field=node.parentElement?.closest('[data-automation-id^="formField-"],fieldset');
    // Workday's checkbox grid has an inner fieldset. The outer one holds the question's legend.
    const grid=node.closest('fieldset[data-automation-id$="-CheckboxGroup"]');
    const outer=grid?.parentElement?.closest('fieldset');
    for (const container of [blockOf(node,isBox),field,outer]) {
      if (!container) continue;
      if ([...container.querySelectorAll(selector)].some(control=>visible(control)&&!isBox(control))) continue;
      const boxes = [...container.querySelectorAll('input[type=checkbox]')].filter(visible);
      const title = questionTitle(container) || textOf([...container.querySelectorAll('label,legend')].find(item=>visible(item)&&!item.querySelector('input')&&!(item.control instanceof HTMLInputElement)));
      if (boxes.length < 2 || !trim(title)) continue;
      // Consents stay separate, one decision each.
      if (consentField(title+' '+boxes.map(optionLabel).join(' '))) return null;
      return Object.assign(boxes,{title:trim(title)});
    }
    return null;
  }
  const first = (...selectors) => selectors.map(s=>doc.querySelector(s)).find(Boolean);
  const shadowHost=node=>node.getRootNode()?.host;
  const smartOneClick=()=>providerOf()==='smartrecruiters'&&/^\/oneclick-ui\/company\/[^/]+\/publication\/[^/]+/i.test(location.pathname);
  const smartHistoryEditors='oc-experience-edit-form,oc-education-edit-form';
  const workableHistorySections='form[data-ui="application-form"] :is([data-ui="education"],[data-ui="experience"])';
  const workableHistoryEditors=workableHistorySections+' [data-ui="editor"]';
  const workableSections=()=>workableApplication(expectedUrl())?[...doc.querySelectorAll(workableHistorySections)]
    .filter(section=>visible(section.querySelector('button[data-ui="add-section"]'))):[];
  const smartAutocompleteValue=host=>trim(host?.value)||trim(host?.getAttribute('value'));
  function composedClosest(node,selector) {
    for(let part=node;part;part=shadowHost(part)) {
      const found=part.closest(selector);
      if(found) return found;
    }
    return null;
  }
  const smartAutocomplete=node=>smartOneClick()&&composedClosest(node,'spl-autocomplete');
  const smartRadioGroup=node=>smartOneClick()&&composedClosest(node,'spl-radio-group');
  const smartResumeDropzone=node=>smartOneClick()&&composedClosest(node,'spl-dropzone[data-test="resume-upload"]');
  const smartResumeFiles=dropzone=>[...dropzone?.shadowRoot?.querySelectorAll('ul.c-spl-file-list li')??[]]
    .filter(visible).map(item=>textOf(item)).filter(Boolean);
  const smartPhoneSelect=node=>{
    // The country select sits in the phone field's shadow root, so a descendant selector cannot match it.
    const select=composedClosest(node,'spl-select');
    return select&&composedClosest(select,'spl-phone-field')?select:null;
  };
  function smartFieldNodes(node) {
    const hosts=[];
    for(let part=node;part;part=shadowHost(part)) {
      for(let component=part;component;component=component.parentElement) {
        if(component.localName.startsWith('spl-')) hosts.push(component);
      }
    }
    return hosts;
  }
  function smartComponentLabel(host,group=false) {
    const shadow=host.shadowRoot;
    const label=id=>textOf(shadow?.getElementById(id),true)||textOf(host.querySelector('#'+CSS.escape(id)),true);
    if(group) {
      const selector='fieldset[role="radiogroup"][aria-labelledby]';
      const fieldset=shadow?.querySelector(selector)??host.querySelector(selector);
      const title=(fieldset?.getAttribute('aria-labelledby')??'').split(/\s+/).filter(Boolean).map(label).filter(Boolean).join(' ');
      if(title) return title;
    }
    return host.id&&label(host.id+'-label');
  }
  const visible = node => {
    if (!node || node.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const style = getComputedStyle(node);
    const host=shadowHost(node);
    return style.visibility!=='hidden' && style.display!=='none' &&
      (style.display==='contents'||!!node.getClientRects().length) && (!host||visible(host));
  };
  function applicationRoots() {
    const roots=[doc];
    if(providerOf()==='smartrecruiters') {
      for(const root of roots) for(const element of root.querySelectorAll('*')) if(element.shadowRoot) roots.push(element.shadowRoot);
    }
    return roots;
  }
  const visibleFields = () => amazonPosting(expectedUrl())?.application===false ? [] : applicationRoots().flatMap(root=>[...root.querySelectorAll(selector)]).filter(node=>visible(node) ||
    node.type==='file' && ([...(node.labels??[])].some(visible) || providerOf()==='workday'&&visible(uploadSection(node)?.box)));
  function fieldId(node) {
    if(!names.has(node)) names.set(node,'field-'+(++counter));
    return names.get(node);
  }
  const providerOf = () => {
    const host = location.hostname;
    if (amazonPosting(expectedUrl())) return 'amazon';
    if (comeetPosting(expectedUrl())) return 'comeet';
    if (/(^|\.)greenhouse\.io$/.test(host)) return 'greenhouse';
    if (/(^|\.)ashbyhq\.com$/.test(host)) return 'ashby';
    if (/(^|\.)lever\.co$/.test(host)) return 'lever';
    if (/(^|\.)(?:myworkdayjobs|myworkdaysite)\.com$/.test(host)) return 'workday';
    if (/(^|\.)oraclecloud\.com$/.test(host)&&/^\/hcmUI\/CandidateExperience\/.*\/apply(?:\/|$)/i.test(location.pathname)) return 'oracle';
    if (/(^|\.)smartrecruiters\.com$/.test(host)) return 'smartrecruiters';
    if (host==='apply.workable.com') return 'workable';
    return 'generic';
  };
  function embeddedForm() {
    const matches=[...doc.querySelectorAll('iframe[src]')].filter(visible)
      .map(node=>embeddedApplication(node.src,expectedUrl())).filter(Boolean);
    return matches.length===1?matches[0]:null;
  }
  function databricksJob() {
    if(!['databricks.com','www.databricks.com'].includes(location.hostname) ||
       !/^\/company\/careers\/[^/]+\/[^/]+-\d+\/?$/.test(location.pathname)) return {};
    const locationLine=first('main h1','h1')?.nextElementSibling;
    const description=first('.rich-text-body');
    const requisition=[...description?.querySelectorAll(':scope > p')??[]].slice(0,4)
      .map(node=>trim(node.textContent)).find(value=>/^[A-Z]{2,6}\d{2,}R\d{2,}$/.test(value));
    return {company:'Databricks',location:trim([...locationLine?.childNodes??[]].find(node=>node.nodeType===Node.TEXT_NODE&&trim(node.textContent))?.textContent),
      requisition,jd:visible(description)?description.innerText.trim().slice(0,JOB_DESCRIPTION_LIMIT):''};
  }
  // Where a job is: the posting's structured places (Ashby and others publish locality, region and country), its
  // remote countries, else the page's location line or a "Location" heading with its value (as in Ashby's sidebar).
  function jobPlace(posting) {
    const addresses = [posting?.jobLocation].flat().filter(Boolean).map(place=>place.address ?? place).filter(address=>address && typeof address==='object');
    const countryText = value => trim(typeof value==='string' ? value : value?.name);
    const places = addresses.map(address=>[...new Set([address.addressLocality,address.addressRegion,countryText(address.addressCountry)].map(trim).filter(Boolean))].join(', ')).filter(Boolean);
    const remote = [posting?.applicantLocationRequirements].flat().filter(Boolean).map(countryText).filter(Boolean);
    let location = [...new Set(places)].join(' · ') || (remote.length ? 'Remote · ' + remote.join(' · ') : '');
    let countries = [...new Set(addresses.map(address=>countryName(address.addressCountry)).filter(Boolean))];
    if (!countries.length && !places.length) countries = [...new Set(remote.map(countryName).filter(Boolean))];
    if (!location) {
      const line = first('.posting-categories .location','.job__location','[data-automation-id="locations"]','.location');
      const heading = !line && [...doc.querySelectorAll('h2,h3,h4,dt,label,p,span,div')].find(node=>!node.childElementCount && /^location$/i.test(trim(node.textContent)) &&
        node.nextElementSibling && !node.nextElementSibling.querySelector('input,select,textarea,button'));
      location = trim(textOf(line ?? heading?.nextElementSibling)).slice(0,240);
    }
    return {location:trim(location).slice(0,240),countries:countries.slice(0,10)};
  }
  // The page's own heading for the job, never a heading in the site's banner or menu.
  function heading(company) {
    const brand=normalized(company);
    const postingSelectors=['[data-automation-id="jobPostingHeader"]','h1.app-title','.posting-headline h2','.section-wrapper h2','[data-ui="job-title"]'];
    const pageSelectors=['main h1,[role="main"] h1','main h2,[role="main"] h2','h1','h2'];
    // A posting's own title element counts even inside the banner (Workable's [data-ui="job-title"]).
    const isTitle=(node,posting)=>!node.closest(posting?'nav,[role="navigation"],[hidden],[inert],[aria-hidden="true"]':
      'nav,[role="navigation"],[role="banner"],[hidden],[inert],[aria-hidden="true"]') &&
      !pageChromeText(node.textContent) && (!brand || normalized(siteCompany(node.textContent))!==brand);
    for (const selector of [...postingSelectors,...pageSelectors]) {
      const node=[...doc.querySelectorAll(selector)].find(node=>isTitle(node,postingSelectors.includes(selector)) &&
        (postingSelectors.includes(selector) || !node.closest('header') || node.closest('main,[role="main"],article')));
      if (node) return node.textContent;
    }
  }
  function readJob(rows=[]) {
    let posting;
    function find(value) {
      if (Array.isArray(value)) return value.map(find).find(Boolean);
      if (!value || typeof value!=='object') return null;
      if ([value['@type']].flat().includes('JobPosting')) return value;
      return find(value['@graph']);
    }
    for (const tag of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try { posting ||= find(JSON.parse(tag.textContent)); } catch { /* External markup. */ }
    }
    const provider = providerOf();
    const amazon=amazonPosting(expectedUrl());
    const custom=amazon?{
      company:'Amazon',requisition:amazon.id,
      location:trim(first('#job-detail-body .location-icon .association-content')?.textContent),
      jd:amazon.application?'':first('#job-detail-body .content')?.innerText.trim().slice(0,JOB_DESCRIPTION_LIMIT)
    }:databricksJob();
    const host = location.hostname;
    const segments = location.pathname.split('/').filter(Boolean);
    const metaTitle=first('meta[property="og:title"]')?.content;
    const mongoListing=['mongodb.com','www.mongodb.com'].includes(host)&&/^\/careers\/jobs\/\d+\/?$/.test(location.pathname);
    const comeet=comeetPosting(expectedUrl());
    const comeetTitle=comeet&&!comeet.application?/^Job opportunity:\s*(.+) at (.+)$/i.exec(metaTitle??''):null;
    const siteName = first('meta[property="og:site_name"]')?.content;
    const board=segments[0]?.match(/^[a-z]{2}-[a-z]{2}$/i)?segments[1]:segments[0];
    const smartApply=provider==='smartrecruiters'&&segments[0]==='oneclick-ui'&&segments[1]==='company'&&segments[2];
    const logo=provider==='workday'?first('[data-automation-id="logoLink"]'):null;
    const named = provider==='workday' ? workdayPageCompany({
      organization:posting?.hiringOrganization?.name,siteName,catalogName:workdayEmployer(host),board,tenant:workdayTenant(host),
      headerTitle:first('header [data-automation-id="headerTitle"] h1')?.textContent,
      logoLabels:[logo?.getAttribute('aria-label'),logo?.querySelector('img[alt]')?.alt,textOf(logo)],
      employerQuestion:rows.find(row=>row.name==='candidateIsPreviousWorker')?.label
    }) :
      comeetTitle?.[2] || posting?.hiringOrganization?.name || custom.company || siteCompany(siteName) || smartApply ||
      // Workable's apply page names the employer only in its logo ("Weekday AI" for /weekday-1/).
      (provider==='workable'&&trim(first('[data-ui="company-logo"] img[alt]')?.alt)) || '';
    // The board's URL name ("fantom-corporation") is the last resort: the tab title and the logo name the employer.
    const slug=!['generic','comeet','workday'].includes(provider)&&segments[0]!=='embed'?segments[0]??'':'';
    const logoCompany=['greenhouse','lever','ashby','workable'].includes(provider)?companyFromLogo([...doc.querySelectorAll('img[alt]')].slice(0,6).map(img=>img.alt)):'';
    let company = named || logoCompany || slug;
    const title = comeetTitle?.[1] || posting?.title || (mongoListing&&metaTitle) ||
      (provider==='workday'&&first('[data-automation-id="applyFlowJobTitle"]','[data-automation-id="jobTitle"]')?.textContent) ||
      heading(company) || [metaTitle,doc.title].find(value=>!pageChromeText(value) &&
        (!company || normalized(siteCompany(value))!==normalized(company))) || '';
    if(!named&&['greenhouse','lever','ashby','workable'].includes(provider)) company=companyFromPageTitle(doc.title,title)||company;
    const descriptionHtml = typeof posting?.description==='string' ? posting.description.slice(0,300_000) : '';
    const description = provider==='greenhouse'?first('.job__description'):first('[data-automation-id="jobPostingDescription"]');
    const smartSections=provider==='smartrecruiters'?[...doc.querySelectorAll('.st-jobDescription,.st-qualifications,.st-additionalInformation')].filter(visible):[];
    const comeetSections=comeet&&!comeet.application?[...doc.querySelectorAll('[data-qa=positionDescription],[data-qa=positionRequirements]')].filter(visible):[];
    const visibleDescription=['workday','greenhouse'].includes(provider)&&visible(description);
    const jd = visibleDescription ? description.innerText.trim().slice(0,JOB_DESCRIPTION_LIMIT) :
      smartSections.length||comeetSections.length ? [...smartSections,...comeetSections].map(section=>section.innerText.trim()).join('\n').slice(0,JOB_DESCRIPTION_LIMIT) : custom.jd??'';
    return {
      url:canonicalUrl(expectedUrl()),provider,title:trim(title).slice(0,240),company:trim(company).slice(0,160),
      requisition:amazon?.id ?? comeet?.id ?? trim(posting?.identifier?.value || first('[data-automation-id="jobReqId"]')?.textContent || custom.requisition).slice(0,120),
      ...(()=>{
        const place = jobPlace(posting);
        const location = (comeet&&trim(first('[data-qa=headerLocation]','[data-qa=positionDetailLocation]')?.textContent)) ||
          place.location || trim(custom.location || (mongoListing ? first('h1 h3')?.textContent : '')).slice(0,240);
        return {location,countries:place.countries};
      })(),
      referrer:doc.referrer,jd,descriptionHtml:smartSections.length||provider==='greenhouse'&&visibleDescription?'':descriptionHtml,
      applyUrl:provider==='smartrecruiters'?first('a#st-apply[href*="/oneclick-ui/"]')?.href:undefined
    };
  }
  function groupOf(node,workday) {
    if(providerOf()==='greenhouse') {
      const row=node.closest('.education--form');
      const index=row&&/--(\d+)$/.exec(node.id)?.[1];
      if(index!=null) return {kind:'education',index:Number(index)};
    }
    const group = node.closest(workday?WORKDAY_ROWS:LEGACY_ROWS+',fieldset[aria-labelledby]');
    if (!group) return null;
    const markers=[group.dataset.automationId,group.dataset.meshjobRow,...(group.getAttribute('aria-labelledby')??'').split(/\s+/)];
    const match=markers.map(marker=>/^(work-?(?:experience|history)|experience|education|websites?|linkedin)(?:-\(optional\))?[-_]?(\d+)(?:-panel)?$/i.exec(marker)).find(Boolean);
    if(!match) return null;
    const kind=match[1].toLowerCase();
    const index=Number(match[2])-(group.dataset.meshjobRow?0:1);
    if(/^(?:websites?|linkedin)$/.test(kind)) {
      if(!workday) return null;
      for(let parent=group.parentElement;parent;parent=parent.parentElement) {
        const link=parent.matches(WORKDAY_LINK_SECTIONS)&&linkSectionKind(parent);
        if(link) return {kind:link,index};
      }
      return {kind:kind==='linkedin'?'linkedin':'website',index};
    }
    return {kind:kind==='education'?'education':'experience',index};
  }
  function linkSectionKind(section) {
    const title=(section?.getAttribute('aria-labelledby')??'').split(/\s+/).map(id=>doc.getElementById(id)).find(visible) ??
      section?.querySelector(WORKDAY_SECTION_TITLE);
    const named=fieldQuestion(textOf(title));
    if(/^linkedin(?: profile)?$/.test(named)) return 'linkedin';
    if(/^websites?$/.test(named)) return 'website';
    const automation=section?.dataset.automationId?.toLowerCase();
    return automation==='linkedinsection'?'linkedin':automation==='websitessection'?'website':null;
  }
  function workdayHistorySection(root,{headings,automation}) {
    return [...root.querySelectorAll(`[data-automation-id="${automation}"],[role="group"][aria-labelledby]`)].find(section=>
      visible(section)&&(section.dataset.automationId===automation||
        (section.getAttribute('aria-labelledby')??'').split(/\s+/).some(id=>
          headings.some(heading=>id.replace(/-\(Optional\)(?=-section$)/i,'')===heading+'-section'))));
  }
  const linkSections=root=>[...root.querySelectorAll(WORKDAY_LINK_SECTIONS)].filter(section=>visible(section)&&linkSectionKind(section));
  // Words a control's own label uses for the action, not the question ("Attach", "Start typing...").
  const ACTION_LABEL = /^(?:attach|upload|browse|choose(?: a)? file|select(?: a)? file|enter manually|start typing|pick (?:a )?date|select|search)\b/i;
  const workdayDate = node => node.matches(WORKDAY_DATE_INPUT)?node.closest(WORKDAY_DATE):null;
  const liveWorkdayDate=date=>date.isConnected?date:
    ([date,...date.querySelectorAll(WORKDAY_DATE_INPUT)].map(node=>node.id&&doc.getElementById(node.id)?.closest(WORKDAY_DATE)).find(Boolean)??null);
  const workdayDateSegment=(date,id)=>date?.querySelector(`input[data-automation-id="${id}"]`);
  const workdayDateField = date => date.closest('[data-automation-id^="formField-"]')??date.closest('fieldset')??date;
  function workdayValidation(node) {
    const field=workdayDateField(node);
    const linked=[node,...node.querySelectorAll(WORKDAY_DATE_INPUT)].flatMap(control=>
      (control.getAttribute('aria-errormessage')??'').split(/\s+/).filter(Boolean).map(id=>doc.getElementById(id))).filter(Boolean);
    const targets=[field,...field.querySelectorAll(WORKDAY_DATE_ERROR+', [role="alert"]'),...linked];
    const ariaInvalid=targets.some(element=>element.getAttribute('aria-invalid')==='true');
    const errors=targets.filter(element=>visible(element)&&(element.matches(WORKDAY_ERROR_TEXT)||linked.includes(element)||
      element.matches('[role="alert"]')&&/^error\s*:/i.test(trim(element.textContent))));
    const errorText=[...new Set(errors.map(element=>trim(element.textContent)).filter(Boolean))].join(' ');
    return {ariaInvalid,errorText,invalid:ariaInvalid||!!errorText||errors.some(element=>element.matches('[data-automation-id="errorMessage"]'))};
  }

  const workdayDateError = date=>workdayValidation(date).invalid;
  function nativeLabel(node) {
    const smartResume=node.type==='file'&&smartResumeDropzone(node);
    if(smartResume) {
      const section=composedClosest(smartResume,'oc-resume-upload');
      const title=textOf(section?.querySelector('[data-test="section-title"]'));
      if(title) return title;
    }
    // Workday dates are Month and Year boxes under one label ("From"): "From Month", "From Year".
    const part=/^dateSection(Month|Day|Year)-input$/.exec(node.getAttribute('data-automation-id')??'')?.[1];
    const dateTitle=part&&textOf(node.closest('[data-automation-id^="formField-"],fieldset')?.querySelector('label,legend'));
    if(dateTitle) return trim(cleanLabel(dateTitle)+' '+part+(requiredLabel(dateTitle)?' *':''));
    if(node.matches(WORKDAY_LIST)&&providerOf()==='workday') {
      // The button's accessible name changes from "Select One Required" to "Yes Required".
      const title=questionTitle(node.closest('fieldset'));
      if(title) return title.slice(0,2400);
    }
    const aria = referencedText(node);
    const labels = [...(node.labels ?? [])].map(label=>textOf(label)).join(' ');
    const ariaLabel = node.getAttribute('aria-label');
    const echoed = labels && ariaLabel && normalized(ariaLabel).startsWith(normalized(labels)+' ');
    const own = trim(aria || (echoed ? labels : ariaLabel) || labels);
    const parent = node.closest('[data-automation-id^="formField-"],[role="group"]');
    const nearby = textOf(parent?.querySelector('label,[data-automation-id="formLabel"]'));
    const question = own && !ACTION_LABEL.test(own) ? '' : questionTitle(blockOf(node,control=>control===node||control.contains(node)||node.contains(control)));
    const hostLabel=smartOneClick()&&smartFieldNodes(node).map(component=>
      trim(component.getAttribute('label'))||smartComponentLabel(component)||referencedText(component)||component.getAttribute('aria-label')||
      textOf(component.querySelector(':scope > [slot="label"],:scope > label'),true)).find(Boolean);
    return trim((ACTION_LABEL.test(own) ? '' : own) || question || nearby || hostLabel || own || node.getAttribute('placeholder') || node.getAttribute('title') || node.name || node.id).slice(0,2400);
  }
  function regionForRadio(node) {
    const groupHost=smartRadioGroup(node);
    if(groupHost) return groupHost;
    const block = blockOf(node,control=>optionControl(control)&&
      (!node.name||node.type!=='radio'||control.name===node.name));
    if (block) return block;
    // Otherwise the smallest element holding the whole group.
    let region = node.parentElement;
    const group = node.name && node.type==='radio' ? [...(node.form??node.getRootNode()).querySelectorAll('input[type=radio][name="'+CSS.escape(node.name)+'"]')] : [node];
    while (region && region!==doc.body && !group.every(radio=>region.contains(radio))) region = region.parentElement;
    return region ?? node.parentElement;
  }
  function optionsOf(node,type,label) {
    if (type==='select') return [...node.options].filter(option=>!option.disabled && option.value).map(option=>trim(option.textContent));
    if (type==='radio') return radioNodes(node).map(option=>radioOptionLabel(optionLabel(option),label));
    if (type==='checkboxes') return checkboxNodes(node)?.map(optionLabel) ?? [];
    return [];
  }
  function radioNodes(node) {
    const pills=oraclePills(node);
    if (pills) return [...pills.querySelectorAll(ORACLE_PILL)].filter(visible);
    if (choiceButton(node)) return [...node.parentElement.querySelectorAll(':scope > button')].filter(visible);
    if (node.getAttribute('role')==='radio') {
      const region=regionForRadio(node);
      const shadow=smartRadioGroup(node)?.shadowRoot;
      return [...region.querySelectorAll('[role="radio"]'),...(shadow?.querySelectorAll('spl-radio[role="radio"]')??[])].filter(visible);
    }
    const name = node.name;
    if (!name) return [node];
    return [...(node.form??node.getRootNode()).querySelectorAll('input[type=radio][name="'+CSS.escape(name)+'"]')].filter(visible);
  }
  function skillPicker(node) {
    if(providerOf()!=='workday'||!(node instanceof HTMLInputElement)||!['text','search'].includes(node.type)) return null;
    const section=node.closest('[data-automation-id="skillsSection"],[data-automation-id="formField-skills"],[data-automation-id="skills"]');
    if(!section) return null;
    return node.closest('[data-automation-id="multiSelectContainer"]')??section;
  }
  // A resume uploader can be mounted independently of its input.
  function uploadSection(node) {
    for(let box=node.parentElement;box&&box!==doc.body;box=box.parentElement) {
      const headings=[...box.querySelectorAll(WORKDAY_SECTION_TITLE)].filter(visible);
      if(headings.length>1) break;
      const title=textOf(headings[0]);
      if(title&&(node.matches(WORKDAY_UPLOAD)||resumeHeading(title)||
        node.closest('[data-automation-id*="drop-zone" i]')&&/^(?:attachments?|supporting documents?)$/.test(fieldQuestion(title))))
        return {box,title};
    }
    return null;
  }
  const selectFiles=node=>visible(node)&&/^(?:select|choose|browse)(?: (?:a|for))? files?$/i.test(trim(node.getAttribute('aria-label')||node.textContent));
  const workdayUploadInputs=box=>[...box.querySelectorAll(WORKDAY_FILE)].filter(input=>!input.disabled);
  // Workday clears the input after upload and lists the attachment separately.
  const workdayFiles=box=>[...box?.querySelectorAll('[data-automation-id="file-upload-item"],[data-automation-id="fileUploadItem"],[data-automation-id="fileName"]')??[]]
    .filter(visible).map(item=>trim(item.textContent));
  const uploaded=(box,name)=>workdayFiles(box).some(text=>name?text.includes(name):/\.(?:pdf|docx?)\b/i.test(text));
  function greenhouseResumeSection(node) {
    if(providerOf()!=='greenhouse'||!node.matches('input[type=file]#resume')||
      !node.closest('.file-upload')&&![...node.labels??[]].some(label=>/^attach$/i.test(textOf(label)))) return null;
    // Keep the uploader's surrounding section when Attach is replaced by progress and then the attachment.
    let section=node.parentElement;
    for(let parent=section?.parentElement;parent&&parent!==node.form&&parent!==doc.body;parent=parent.parentElement) {
      if([...parent.querySelectorAll(selector)].some(control=>control!==node)) break;
      section=parent;
    }
    return section;
  }
  function greenhouseResumeAttached(section,name) {
    if(!section?.isConnected||[...section.querySelectorAll('progress,[role="progressbar"]')].some(visible)) return false;
    return [section,...section.querySelectorAll('*')].some(item=>{
      const text=textOf(item);
      return (name?text===name:/^.+\.(?:pdf|docx?|txt|rtf)$/i.test(text))&&visible(item);
    });
  }
  // A Workday prompt: a search box that opens a list of choices, some grouping more choices ("How Did You Hear About Us?").
  function workdayPrompt(node) {
    if(providerOf()!=='workday'||!(node instanceof HTMLInputElement)||skillPicker(node)) return null;
    return node.closest('[data-automation-id="multiSelectContainer"]') ? node.closest('[data-automation-id^="formField-"]') ?? node.closest('[data-automation-id="multiSelectContainer"]') : null;
  }
  const promptSelections = widget => [...widget?.querySelectorAll('[data-automation-id="selectedItem"]')??[]]
    .map(item=>trim(item.querySelector('[data-automation-id="promptOption"]')?.getAttribute('data-automation-label')||item.textContent)).filter(Boolean);
  const promptSelected=node=>promptSelections(workdayPrompt(node));
  function selectedSkills(widget) {
    const tokens=widget?.querySelectorAll('[data-selected-skill],[data-automation-id="selectedItem"],[data-automation-id="selectedItemLabel"],[data-automation-id="selectedItemText"],[data-automation-id="multiSelectValue"]')??[];
    return [...tokens].map(item=>trim(item.getAttribute('data-selected-skill')||item.querySelector(WORKDAY_OPTION_LABEL)?.getAttribute('data-automation-label')||
      item.querySelector('[data-automation-id="selectedItemLabel"]')?.textContent||item.textContent));
  }
  // "-- No answer --" (JazzHR, value "resumator_no_selection"), "Select…", "None selected": a first option that only asks.
  const PLACEHOLDER_TEXT=/^(?:-+\s*)?(?:select|choose(?!\s+not\s+to\b)|please select|pick|no answer|no selection|none selected|not selected|--)(?:\b|…|\s*-*$)/i;
  function placeholderOption(node) {
    const option=node.selectedOptions?.[0];
    if (!option) return true;
    return /^(?:\s*|-1)$|no_?selection|placeholder/i.test(option.value) && node.selectedIndex===0 || node.selectedIndex===0 && PLACEHOLDER_TEXT.test(trim(option.textContent));
  }
  // A select still on the choice the page loaded with (JazzHR's "Decline to answer"): a saved answer may replace it.
  const pagePreset=node=>node.tagName==='SELECT' && node.selectedIndex===Math.max(0,[...node.options].findIndex(option=>option.defaultSelected));
  const reactSelectControl=node=>node.matches('input.select__input[role="combobox"]')?node.closest('.select__control'):null;
  const reactSelectValue=node=>reactSelectControl(node)?.querySelector('.select__single-value');
  const reactMultiSelect=node=>!!reactSelectControl(node)?.querySelector('.select__value-container--is-multi');
  const reactMultiValues=node=>[...reactSelectControl(node)?.querySelectorAll('.select__multi-value__label')??[]].map(item=>trim(item.textContent));
  const existingCombobox=node=>node.matches('[role="combobox"],'+WORKDAY_LIST);
  const comboPopup=node=>{
    const root=node.getRootNode();
    const label=node.id&&'[role="listbox"][aria-labelledby~="'+CSS.escape(node.id)+'"]';
    if(existingCombobox(node)) {
      const controls=node.getAttribute('aria-controls')||node.getAttribute('aria-owns');
      return (controls&&(root.getElementById?.(controls)||doc.getElementById(controls)))||
        (label&&(root.querySelector(label)||doc.querySelector(label)));
    }
    const ids=[node.getAttribute('aria-controls'),node.getAttribute('aria-owns')].filter(Boolean).join(' ').split(/\s+/);
    const targets=ids.filter(Boolean).map(id=>root.getElementById?.(id)||doc.getElementById(id)).filter(Boolean);
    if(label) targets.push(root.querySelector(label)??doc.querySelector(label));
    return targets.find(target=>[...target?.querySelectorAll('[role="option"]')??[]].some(visible))||
      targets.find(target=>visible(target)&&target.matches('[role="listbox"]'))||
      targets.find(target=>target?.matches('[role="listbox"]'))||
      targets.find(visible)||targets.find(Boolean);
  };
  const comboOptions=node=>{
    const popup=comboPopup(node);
    const enabled=selector=>[...popup?.querySelectorAll(selector)??[]]
      .filter(item=>visible(item)&&!item.matches('[aria-disabled="true"],:disabled'));
    const options=enabled('[role="option"]');
    return options.length||!oracleCombo(node)||providerOf()!=='oracle'?options:enabled('[role="gridcell"]:not([role="row"][aria-disabled="true"] *)');
  };
  // A location search can be a plain input with a linked list, without a combobox role on the input.
  const locationSearch=node=>node.matches('input:is([aria-autocomplete="list"],[aria-autocomplete="both"])')||
    node instanceof HTMLInputElement&&!!comboPopup(node)?.matches('[role="listbox"]');
  const liveControl=node=>{
    if(node.isConnected) return node;
    const live=node.id&&(node.getRootNode().getElementById?.(node.id)||doc.getElementById(node.id));
    return live&&live.tagName===node.tagName&&live.name===node.name?live:null;
  };
  const workdayLists='[role="listbox"],'+WORKDAY_POPUP;
  function workdayButtonPopup(node,previous) {
    const linked=comboPopup(node);
    if(visible(linked)) return linked;
    const unique=lists=>{
      const outer=lists.filter(list=>!lists.some(parent=>parent!==list&&parent.contains(list)));
      return outer.length===1?outer[0]:null;
    };
    const local=[...node.closest('[data-automation-id^="formField-"]')?.querySelectorAll(workdayLists)??[]].filter(visible);
    return unique(local)??unique([...doc.querySelectorAll(workdayLists)].filter(list=>visible(list)&&!previous.has(list)));
  }
  async function openWorkdayButton(node,popup,active,steps) {
    const opened=()=>!active()||visible(popup());
    if(opened()) return active();
    node.focus({preventScroll:true});
    node=liveControl(node);
    if(!active()||!node||(!visible(popup())&&!safeClick(node,true))) return false;
    if(await waitingFor(opened,1100)) return active();
    // A Workday button can open its list from ArrowDown when the pointer click leaves it closed.
    node=liveControl(node);
    if(!node||doc.activeElement!==node||node.getAttribute('aria-expanded')==='true') return false;
    steps?.push({event:'menu open retry',key:'ArrowDown'});
    for(const type of ['keydown','keyup']) {
      node.dispatchEvent(new KeyboardEvent(type,{key:'ArrowDown',code:'ArrowDown',keyCode:40,which:40,bubbles:true,cancelable:true}));
    }
    return !!await waitingFor(opened,1750)&&active();
  }
  function comboValue(node) {
    const selected=node.getAttribute('data-selected-value')||node.getAttribute('aria-valuetext')||
      comboPopup(node)?.querySelector('[role="option"][aria-selected="true"]')?.textContent;
    const value=trim(selected||node.value||node.textContent);
    return PLACEHOLDER_TEXT.test(value)?'':value;
  }
  function valueExists(node,type) {
    const autocomplete=type==='combobox'&&smartAutocomplete(node);
    if(autocomplete) return !!smartAutocompleteValue(autocomplete);
    if (type==='skill-picker') return selectedSkills(skillPicker(node)).length>0;
    if (type==='prompt') return promptSelected(node).length>0;
    if (type==='radio') {
      const pills=oraclePills(node);
      return pills?!!selectedPill(pills):radioNodes(node).some(picked);
    }
    if (type==='checkboxes') return !!checkboxNodes(node)?.some(box=>box.checked);
    if (type==='checkbox') return node.checked || node.getAttribute('aria-checked')==='true';
    if (type==='file') {
      const greenhouse=providerOf()==='greenhouse'&&greenhouseResumeSection(node);
      if(greenhouse) return greenhouseResumeAttached(greenhouse);
      const section=providerOf()==='oracle'&&node.closest(ORACLE_UPLOAD);
      return !!node.files?.length||(section?oracleAttachment(section):providerOf()==='workday'&&uploaded(uploadSection(node)?.box))||
        providerOf()==='smartrecruiters'&&smartResumeFiles(smartResumeDropzone(node)).length>0;
    }
    if (node.isContentEditable) return !!trim(node.textContent);
    if (type==='combobox'&&!existingCombobox(node)) return !!comboValue(node);
    if (node.tagName==='BUTTON') return !!node.getAttribute('data-selected-value') ||
      !!trim(node.textContent) && !/^(?:select|choose(?!\s+not\s+to\b)|please select|pick|search)(?:\b|…)/i.test(trim(node.textContent));
    if (type==='select') return !!node.value && !placeholderOption(node);
    if (type==='combobox' && reactSelectControl(node)) return reactMultiSelect(node)?reactMultiValues(node).length>0:!!trim(reactSelectValue(node)?.textContent);
    if (type==='combobox'&&oracleCombo(node)&&providerOf()==='oracle')
      return node.getAttribute('aria-invalid')!=='true'&&!!trim(node.value);
    return !!trim(node.value);
  }
  function scan() {
    fields = new Map();
    const scope=fillScope();
    const result = [];
    const grouped = new Set();
    const workday = providerOf()==='workday';
    const oracle = providerOf()==='oracle';
    const workableHistory=workableSections().length>0;
    const oracleResume=oracle?oracleResumeInput(doc):null;
    const positions=new Map();
    const resumeAttachments=[];
    const controls=visibleFields();
    if(workday) {
      const triggers=[...doc.querySelectorAll(WORKDAY_SELECT_FILES)].filter(selectFiles);
      for(const node of triggers) {
        const upload=uploadSection(node);
        if(upload&&!workdayUploadInputs(upload.box).length&&triggers.filter(item=>upload.box.contains(item)).length===1) controls.push(node);
      }
    }
    for (const node of controls) {
      if(smartOneClick()&&composedClosest(node,smartHistoryEditors+',spl-dropdown-search,spl-dropzone[data-test="apply-with-resume-container"]')) continue;
      if(workableHistory&&(node.closest(workableHistoryEditors)||node.matches('input[type="file"][data-ui="avatar"]'))) continue;
      if(oracle&&node.type==='file'&&node.closest(ORACLE_IMPORT)) continue;
      // Account and language selectors remain mounted while the Workday form loads or fails.
      if(workday&&node.matches(LIST_BUTTON)&&node.closest('header,nav,[role=banner],[role=navigation],[data-automation-id="header"]')) continue;
      const date=workday?workdayDate(node):null;
      const invalidWorkday=workday&&workdayValidation(date??node).invalid;
      const role = node.getAttribute('role');
      const boxes = node.type==='checkbox' ? checkboxNodes(node) : null;
      const upload = workday&&(node.type==='file'||selectFiles(node))?uploadSection(node):null;
      let type = upload?'file':skillPicker(node)?'skill-picker':workdayPrompt(node)?'prompt':choiceButton(node)?'radio':boxes?'checkboxes':['radio','checkbox','combobox'].includes(role)?role:
        node.matches(LIST_BUTTON)?'combobox':
        node.tagName==='SELECT'?'select':node.tagName==='TEXTAREA'||node.isContentEditable?'textarea':node.type || 'text';
      if (boxes) {
        if (grouped.has(boxes[0])) continue;
        grouped.add(boxes[0]);
      }
      let label = type==='skill-picker'?'Skills':nativeLabel(node);
      if(type==='text'&&locationSearch(node)&&fieldKey({label,type})==='currentLocation') type='combobox';
      if (upload) label = upload.title+(upload.box.querySelector('abbr')?.textContent.includes('*')?' *':'');
      let radioOptions = [], heading = null;
      let block = type==='radio' ? null : blockOf(boxes?.[0] ?? node, boxes ? control=>control.type==='checkbox' : control=>control===node||control.contains(node)||node.contains(control));
      if (type==='radio') {
        radioOptions = radioNodes(node);
        const first = radioOptions[0] ?? node;
        if (grouped.has(first)) continue;
        grouped.add(first);
        const region = oraclePills(node)||regionForRadio(node);
        // A group without a question block of its own is named by the line just before it ("SMS"), not by its first option.
        if (smartRadioGroup(node)) {
          label=smartComponentLabel(region,true)||textOf(region.querySelector(':scope > [slot="label"]'),true)||trim(region.getAttribute('label'))||label;
        } else if (region.matches(QUESTION)) {
          block = region;
          heading = region.querySelector(':scope > legend,:scope > label,[data-automation-id="formLabel"]');
          label = trim(questionTitle(region) || heading && textOf(heading) || node.name || label);
        } else label = trim(textOf(region.previousElementSibling).slice(0,200) || node.name || label);
      }
      if (boxes) label = boxes.title;
      const options = optionsOf(node,type,label).slice(0,180);
      const id = node===oracleResume?'oracle-resume':fieldId(node);
      const name = node.name || node.getAttribute('data-automation-id') || node.id;
      // The internal name ("resumator-eeoc_disability_signature-value") only speaks when the page shows no words of its own,
      // or for a checkbox whose label may be just "Yes".
      const phrase = label+' '+(trim(cleanLabel(label)) && type!=='checkbox' ? '' : name)+' '+(type==='checkbox' ? trim(node.parentElement?.textContent).slice(0,250) : '');
      // The star marks a required question; check it before the label is cleaned of it.
      const starred = requiredLabel(label);
      label = cleanLabel(label);
      const components=smartOneClick()?smartFieldNodes(node):[];
      const smartPhone=components.length>0&&node.tagName==='BUTTON'&&!!smartPhoneSelect(node);
      const group=groupOf(node,workday);
      if(workday&&group) {
        if(!positions.has(group.kind)) positions.set(group.kind,new Map());
        const rows=positions.get(group.kind);
        if(!rows.has(group.index)) rows.set(group.index,rows.size);
        // Workday's row numbers can have gaps after a row is removed.
        if(rows.get(group.index)!==group.index) group.position=rows.get(group.index);
      }
      const attachment=type==='file'&&genericUploads.get(node);
      const attachmentState=attachment&&genericAttachment(node,attachment).state;
      const row = {
        id,label,name,type,workday:workday||undefined,workdayUpload:!!upload||undefined,oracle:oracle||undefined,oracleAddress:oracle&&!!node.closest('address-form-v2')||undefined,
        workableProfileSummary:workableHistory&&node.matches('textarea#summary[data-ui="summary"]')||undefined,
        oraclePills:oracle&&type==='radio'&&!!oraclePills(node)||undefined,
        oracleResume:node===oracleResume||undefined,
        oracleResumeSlot:oracle&&type==='file'&&!!oracleResume||undefined,
        checkedOptions:oracle&&boxes?boxes.filter(box=>box.checked).map(optionLabel):undefined,
        domId:node.id||undefined,multiple:node.multiple===true||type==='combobox'&&reactMultiSelect(node),partial:type==='skill-picker'&&!!trim(node.value),group,autocomplete:node.getAttribute('autocomplete')?.split(/\s+/).at(-1),
        required:node.required || node.getAttribute('aria-required')==='true' || node.closest('[data-required="true"]')!==null ||
          radioOptions.some(current=>current.required) || type==='radio'&&!!radioOptions[0]?.closest('[aria-required="true"]') ||
          /\brequired$/i.test(node.getAttribute('aria-label')??'') || !!boxes?.some(box=>box.required||box.getAttribute('aria-required')==='true') || !!block?.querySelector(':scope > .ashby-application-form-question-title[class*="required"]') || starred || invalidWorkday || node.getAttribute('aria-invalid')==='true'||
          components.some(component=>component.matches(COMPONENT_REQUIRED)),
        critical:criticalField(phrase),consent:!!applicationAttestation({label,type})||consentField(phrase+' '+options.join(' ')),
        agreement:type==='checkbox'&&privacyAgreement(phrase+' '+trim(node.closest('[data-automation-id^="formField-"],fieldset')?.textContent).slice(0,400)),
        disabled:node.matches(':disabled,[aria-disabled="true"],[readonly]')||
          components.some(component=>component.matches(COMPONENT_DISABLED)),edited:edited.has(node)||undefined,filled:!invalidWorkday&&(upload?uploaded(upload.box):attachment?attachmentState==='filled':valueExists(node,type)),
        attachmentPending:!!(attachment&&node.files?.length&&attachmentState!=='filled')||undefined,
        preset:type==='select'&&pagePreset(node)?trim(node.selectedOptions[0]?.textContent):undefined,
        options,maxLength:node.maxLength>0?node.maxLength:undefined,
        phoneCountry:smartPhone||node.matches('.phone-input__country input.select__input[role="combobox"]')||undefined,
        smartPhone:smartPhone||undefined,
        smartCity:components.some(component=>component.matches('spl-autocomplete[data-test="location-autocomplete"]'))||undefined
      };
      if(oracleEvaluationConsent(row)) row.consent=true;
      const owned=ownedFill(node,row,scope);
      if(smartPhone) row.filled=!!(owned||row.edited)&&!!readValue(node,type)&&!rejected(node,row);
      if(owned) {
        row.meshJobOwned=true;
        if(!rejected(node,row)) row.meshJobPlan=owned.plan;
      }
      fields.set(id,{row,node,date});
      result.push(row);
      if(upload&&/^(?:attachments?|supporting documents?)$/.test(fieldQuestion(upload.title))&&
        workdayUploadInputs(upload.box).length<=1&&/\b(?:r[eé]sum[eé]|curriculum vitae|cv)\b/i.test(textOf(upload.box))) resumeAttachments.push(row);
    }
    if(resumeAttachments.length===1&&!result.some(row=>row.type==='file'&&fieldKey(row)==='resume')) resumeAttachments[0].workdayResumeAttachment=true;
    return workday&&normalized(getStep())==='my experience'?result:result.slice(0,200);
  }
  const waitingFor = (read,ms=1100,poll=0) => new Promise(resolve=>{
    const immediate = read();
    if (immediate) {resolve(immediate);return;}
    const check=()=>{const value=read();if(value) stop(value);};
    const observer = new MutationObserver(check);
    const timer = setTimeout(()=>stop(read()),ms);
    const interval = poll?setInterval(check,poll):null;
    function stop(value){observer.disconnect();clearTimeout(timer);clearInterval(interval);resolve(value);}
    for(const root of applicationRoots()) observer.observe(root===doc?doc.documentElement:root,
      {childList:true,characterData:true,subtree:true,attributes:true});
  });
  // Wait until the page stops changing so newly revealed follow-up questions are scanned.
  const settle = (quiet=300,limit=1500) => new Promise(resolve=>{
    let timer;
    const observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(done,quiet);});
    const cap=setTimeout(done,limit);
    function done(){observer.disconnect();clearTimeout(timer);clearTimeout(cap);resolve();}
    for(const root of applicationRoots()) observer.observe(root===doc?doc.documentElement:root,
      {childList:true,subtree:true,attributes:true});
    timer=setTimeout(done,quiet);
  });
  function focusField(id) {
    const node=fields.get(id)?.node;
    if(!node?.isConnected) throw new Error('Scan again to find this field.');
    node.scrollIntoView({block:'center',behavior:'smooth'});
    node.focus({preventScroll:true});
    const previous=node.style.outline;
    node.style.outline='3px solid #0a84ff';
    setTimeout(()=>{node.style.outline=previous;},1600);
    return true;
  }
  function readValue(node,type) {
    const autocomplete=type==='combobox'&&smartAutocomplete(node);
    if(autocomplete) return smartAutocompleteValue(autocomplete);
    if(smartOneClick()&&type==='combobox'&&node.tagName==='BUTTON') {
      const select=smartPhoneSelect(node);
      if(select) return select.value??select.getAttribute('value')??'';
    }
    if (type==='radio') {
      const pills=oraclePills(node);
      const arm=pills?selectedPill(pills):radioNodes(node).find(picked);
      return arm?optionLabel(arm):'';
    }
    if (type==='checkboxes') return (checkboxNodes(node)??[]).filter(box=>box.checked).map(optionLabel).join('; ');
    if (type==='checkbox') return valueExists(node,type)?'Yes':'';
    if (type==='select'&&node.multiple) return [...node.selectedOptions].map(option=>trim(option.textContent)).join('; ');
    if (type==='select') return trim(node.selectedOptions?.[0]?.textContent);
    if (type==='prompt') return promptSelected(node).join('; ');
    if (type==='skill-picker') return [...new Set(selectedSkills(skillPicker(node)))].join('; ');
    if (type==='combobox'&&!existingCombobox(node)) return comboValue(node);
    if (node.tagName==='BUTTON') return trim(node.textContent);
    if (type==='combobox') return reactMultiSelect(node)?reactMultiValues(node).join('; '):trim(reactSelectControl(node)?reactSelectValue(node)?.textContent:node.value||node.textContent);
    if (node.isContentEditable) return trim(node.textContent);
    return String(node.value??'').trim();
  }
  function ownedValue(node,row) {
    if(row.type==='select') return JSON.stringify([...node.selectedOptions].map(option=>option.value));
    if(row.type==='skill-picker') return JSON.stringify(selectedSkills(skillPicker(node)));
    if(['text','email','tel','url','number','search','textarea','date'].includes(row.type)&&!node.isContentEditable) return node.value;
    return readValue(node,row.type);
  }
  const ownedFill=(node,row,scope=fillScope())=>ownership.current(node.getRootNode(),scope,row,ownedValue(node,row));
  const rejected=(node,row)=>node.validity?.valid===false||node.getAttribute('aria-invalid')==='true'||
    row.workday&&workdayValidation(node).invalid;
  const attachmentField='[data-automation-id^="formField-"],.field,.application-question,[data-field],[data-upload],.ashby-application-form-question';
  const attachmentIndicator='[data-file-name],[data-filename],[data-uploaded-file],[data-testid*="uploaded-file"],[data-testid*="file-list"],[data-testid*="file-name"],.file-list,.attachment-list,.filename-chip,.file-name,.filename,.uploaded-file,.attachment-name';
  function genericAttachmentScope(node) {
    const parent=node.parentElement;
    // Include a nearby confirmation or error beside the control, but avoid feedback from another field.
    const wrapper=node.closest(attachmentField)??parent?.parentElement;
    return wrapper&&!wrapper.matches('form,main,body')&&wrapper.querySelectorAll('input').length===1?wrapper:parent;
  }
  function genericAttachment(node,name,scope=genericAttachmentScope(node)) {
    const nearby=selector=>[...scope?.querySelectorAll(selector)??[]].filter(visible);
    const indicators=nearby(attachmentIndicator).map(item=>textOf(item)||item.dataset.fileName||item.dataset.filename||'');
    for(const item of nearby('span,li')) {
      if(textOf(item)===name) {indicators.push(name);break;}
    }
    const feedback=nearby('output,[role="alert"],[role="status"],[aria-live],.error,.field-error,[data-error]');
    for(const id of [node.getAttribute('aria-errormessage'),node.getAttribute('aria-describedby')].filter(Boolean).join(' ').split(/\s+/)) {
      const hint=node.getRootNode().getElementById?.(id);
      if(visible(hint)&&!feedback.includes(hint)) feedback.push(hint);
    }
    const errors=[];
    for(const item of feedback) {
      const message=textOf(item);
      if(!message) continue;
      if(item.matches('.error,.field-error,[data-error]')||item.id&&node.getAttribute('aria-errormessage')===item.id||
        /\b(?:failed|error|rejected|invalid|too large|unsupported|not (?:uploaded|accepted|supported)|unable to upload)\b/i.test(message)) errors.push(message);
      else if(message.includes(name)) indicators.push(message);
    }
    if(!errors.length&&node.isConnected&&(node.getAttribute('aria-invalid')==='true'||node.validity?.customError))
      errors.push(node.validationMessage||'The page did not accept the attachment.');
    const selected=node.isConnected?node.files?.[0]?.name:undefined;
    const smartResume=smartResumeDropzone(node);
    if(smartResume) {
      indicators.push(...smartResumeFiles(smartResume));
      if(selected===name) indicators.push(name);
    }
    return attachmentResult(name,{selected,indicators,errors});
  }
  // At submit: what the user typed by hand and which files were attached, for tracking and answer reuse.
  function submissionSnapshot() {
    const rows=scan();
    const answers=[];
    const files=[];
    for(const row of rows) {
      const node=fields.get(row.id)?.node;
      if(!node) continue;
      if(row.type==='file') {
        for(const file of node.files??[]) {
          if(genericUploads.get(node)===file.name&&genericAttachment(node,file.name).state!=='filled') continue;
          files.push({label:row.label.slice(0,120),name:file.name.slice(0,254),size:file.size});
        }
        continue;
      }
      const screening=screeningQuestion(row.label);
      const label=['relatives','relationships'].includes(screening?.kind)?row.label:screening?.question??row.label;
      const entry={...row,label,value:readValue(node,row.type),byMeshJob:row.meshJobOwned};
      if(learnable(entry)) answers.push({question:entry.label.slice(0,ANSWER_QUESTION_LIMIT),value:entry.value.slice(0,400),type:row.type,consent:!!row.consent,critical:!!row.critical||workdayConsent(row)});
    }
    return {answers:answers.slice(0,40),files:files.slice(0,6)};
  }
  const safeClick = (node,pointer=false) => {
    if (!node || !visible(node) || node.closest('a') || node.matches(':disabled,[aria-disabled="true"],[type="submit"],[formaction]')) return false;
    if (node.tagName==='BUTTON' && node.form && node.type!=='button') return false;
    if(node.matches('button,[role="button"]')) {
      const label=trim(node.getAttribute('aria-label')||node.textContent);
      const promptPaging=node.matches(WORKDAY_PROMPT_PAGER)&&node.closest(WORKDAY_POPUP)&&/^next page$/i.test(label);
      const calendarNavigation=(/^next month$/i.test(label)&&node.matches(`${WORKDAY_CALENDAR} [data-automation-id="nextControl"]`))||
        (/^next year$/i.test(label)&&node.matches(`${WORKDAY_MONTH_PICKER} [data-automation-id="monthPickerRightSpinner"]`));
      if(!calendarNavigation&&!promptPaging&&/^(?:submit|apply|next|continue|send|sign|create|verify)\b/i.test(label)) return false;
    }
    if(pointer) for(const type of ['mousedown','mouseup']) {
      if(!node.isConnected||!visible(node)) return true;
      node.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,button:0}));
    }
    if(!pointer||node.isConnected&&visible(node)) node.click();
    return true;
  };
  async function openCombo(node) {
    if(existingCombobox(node)) {
      if(visible(comboPopup(node))) return true;
      if(!safeClick(node)) return false;
      if(!await waitingFor(()=>visible(comboPopup(node)),350)&&node.isConnected) {
        for(const type of ['mousedown','mouseup']) node.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,button:0}));
      }
      return true;
    }
    const opened=()=>visible(comboPopup(node))||node.getAttribute('aria-expanded')==='true'&&!!comboPopup(node);
    if(opened()) return true;
    if(!safeClick(node)) return false;
    if(!await waitingFor(opened,350)&&node.isConnected) {
      node.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true,button:0}));
      if(node.isConnected&&!opened()) node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,cancelable:true,button:0}));
    }
    return true;
  }
  function dispatch(node) {
    node.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
    node.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    if(!existingCombobox(node)) node.dispatchEvent(new FocusEvent('blur',{composed:true}));
    node.dispatchEvent(new FocusEvent('focusout',{bubbles:true,composed:true}));
  }
  function setProperty(node,value,property) {
    let parent = Object.getPrototypeOf(node);
    while (parent) {
      const propertySet = Object.getOwnPropertyDescriptor(parent,property)?.set;
      if (propertySet) {
        propertySet.call(node,value);
        return;
      }
      parent = Object.getPrototypeOf(parent);
    }
    throw new Error('Unsupported form control.');
  }
  function setNative(node,value,property='value',complete=true) {
    setProperty(node,value,property);
    if(complete) dispatch(node);
    else node.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
  }
  function textInput(node,value,data,inputType='insertText') {
    if(node.isContentEditable) node.textContent=value;
    else setProperty(node,value,'value');
    node.dispatchEvent(new InputEvent('input',{data,inputType,bubbles:true,composed:true}));
  }
  function commitTextInput(node) {
    node.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    // React and Workday commit text on focusout. When the page lacks window focus (Side Panel, background
    // window) blur() fires no events, so send them ourselves unless the real blur already did.
    let blurred=false;
    const seen=()=>{blurred=true;};
    node.addEventListener('focusout',seen,{once:true});
    if(doc.activeElement===node) node.blur();
    node.removeEventListener('focusout',seen);
    if(!blurred) {
      node.dispatchEvent(new FocusEvent('blur',{composed:true}));
      node.dispatchEvent(new FocusEvent('focusout',{bubbles:true,composed:true}));
    }
  }
  function typeWorkdayInput(control,value,active) {
    const focus=()=>{
      const node=control();
      if(!active()||!visible(node)||node.readOnly||node.disabled) throw new Error('The form changed before Workday accepted the value.');
      if(doc.activeElement!==node) node.focus({preventScroll:true});
      return node;
    };
    textInput(focus(),'',null,'deleteContentBackward');
    let typed='';
    for(const key of String(value)) {
      const node=focus();
      const options={key,bubbles:true,cancelable:true,composed:true};
      node.dispatchEvent(new KeyboardEvent('keydown',options));
      const insert=new InputEvent('beforeinput',{data:key,inputType:'insertText',bubbles:true,cancelable:true,composed:true});
      if(node.dispatchEvent(insert)) {
        typed+=key;
        textInput(control()??node,typed,key);
      }
      (control()??node).dispatchEvent(new KeyboardEvent('keyup',options));
    }
  }
  async function commitWorkdayText(control,value,active,keyboard) {
    const node=control();
    if(!node||!active()) throw new Error('Filling stopped.');
    if(keyboard) typeWorkdayInput(control,value,active);
    else {
      node.focus({preventScroll:true});
      const live=control();
      if(!live||!active()) throw new Error('The form changed before Workday accepted the value.');
      textInput(live,value,String(value));
    }
    await nextTask();
    const live=control();
    if(active()&&live) commitTextInput(live);
    await nextTask();
  }
  async function withWorkdayCalendar(calendar,selector,active,select) {
    const openPickers=()=>[...doc.querySelectorAll(`${WORKDAY_CALENDAR},${WORKDAY_MONTH_PICKER}`)].filter(visible);
    if(openPickers().length||!safeClick(calendar)) return false;
    const picker=await waitingFor(()=>!active()||openPickers().find(picker=>picker.matches(selector)),1800);
    if(!(picker instanceof Element)) return false;
    try {
      return active()&&await select(picker);
    } finally {
      if(active()&&visible(picker)) safeClick(calendar);
    }
  }
  async function selectWorkdayDate(calendar,{month,day,year},active) {
    const date=new Date(year,month-1,day);
    if(date.getFullYear()!==year||date.getMonth()!==month-1||date.getDate()!==day) return false;
    const mmdd=[month,day].map(value=>String(value).padStart(2,'0')).join('');
    const target=`button[data-uxi-datepicker-year="${year}"][data-uxi-datepicker-mmdd="${mmdd}"]`;
    return withWorkdayCalendar(calendar,WORKDAY_CALENDAR,active,async picker=>{
      const heading=()=>trim(picker.querySelector('[data-automation-id="datePickerMonth"]')?.textContent);
      for(let step=0;step<=12&&active()&&visible(picker);step++) {
        const button=picker.querySelector(target);
        if(button) {
          return safeClick(button)&&!!await waitingFor(()=>!active()||!visible(picker))&&active();
        }
        // The middle of the displayed month is distinct from the adjacent months in the calendar grid.
        const middle=picker.querySelector('button[data-uxi-datepicker-mmdd$="15"]');
        if(!middle||step===12) return false;
        const current=Number(middle.dataset.uxiDatepickerYear)*12+Number(middle.dataset.uxiDatepickerMonth);
        const delta=year*12+month-current;
        if(!delta||Math.abs(delta)>12-step) return false;
        const previous=heading();
        const arrow=picker.querySelector(delta<0?'[data-automation-id="previousControl"]':'[data-automation-id="nextControl"]');
        if(!previous||!safeClick(arrow)||!await waitingFor(()=>!active()||heading()!==previous)) return false;
      }
      return false;
    });
  }
  async function selectWorkdayMonth(calendar,{month,year},active) {
    const tile='[data-automation-id="monthPickerTile"]';
    const target=`${tile}[data-uxi-monthpicker-year="${year}"][data-uxi-monthpicker-month="${month}"] [data-automation-id="monthPickerTileLabel"]`;
    return withWorkdayCalendar(calendar,WORKDAY_MONTH_PICKER,active,async picker=>{
      const shownYear=()=>Number(picker.querySelector(tile)?.getAttribute('data-uxi-monthpicker-year'));
      const deadline=performance.now()+12000;
      const ready=()=>active()&&visible(picker)&&performance.now()<deadline;
      if(!await waitingFor(()=>!ready()||shownYear())||!ready()) return false;
      while(ready()) {
        const current=shownYear();
        if(current===year) {
          return safeClick(picker.querySelector(target))&&!!await waitingFor(()=>!active()||!visible(picker))&&active();
        }
        const delta=year-current;
        if(!current||Math.abs(delta)>70) return false;
        const arrow=picker.querySelector(delta<0?'[data-automation-id="monthPickerLeftSpinner"]':'[data-automation-id="monthPickerRightSpinner"]');
        if(!safeClick(arrow)||!await waitingFor(()=>!ready()||shownYear()===current+Math.sign(delta))) return false;
      }
      return false;
    });
  }
  async function fillWorkdayDate(date,parts,active) {
    const segments=parts.map(({node,entry,keep})=>({node,id:node.dataset.automationId,
      value:keep?trim(node.value):trim(entry?.value)||trim(node.value),entry}));
    const values=Object.fromEntries(segments.map(({id,value})=>[id,Number(value)]));
    const {'dateSectionMonth-input':month,'dateSectionDay-input':day,'dateSectionYear-input':year}=values;
    if(segments.some(({value})=>!/^\d{1,4}$/.test(value))||year<1000||month<1||month>12||day<1||day>31) {
      throw new Error('Complete all parts of the date on the page.');
    }
    const currentDate=()=>liveWorkdayDate(date);
    const verify=()=>{
      const wrapper=currentDate();
      return wrapper?.matches(WORKDAY_DATE)&&!workdayDateError(wrapper)&&segments.every(({id,value})=>{
        const node=workdayDateSegment(wrapper,id);
        return node&&/^\d{1,4}$/.test(trim(node.value))&&Number(node.value)===Number(value)&&node.validity.valid;
      });
    };
    const signedDate=date.closest('[data-automation-id="formField-dateSignedOn"]');
    const calendar=()=>workdayDateField(currentDate()??date).querySelector('[data-automation-id="dateIcon"]');
    const monthOnly=segments.length===2&&month&&year;
    const segmentedMonth=monthOnly&&segments.every(({node})=>node.matches('input[role=spinbutton][aria-valuetext]')&&!node.readOnly);
    const calendarFirst=(monthOnly&&!segmentedMonth)||(signedDate&&segments.length===3);
    const selectCalendar=async()=>monthOnly?selectWorkdayMonth(calendar(),{month,year},active):
      selectWorkdayDate(calendar(),{month,day,year},active);
    const accepted=async()=>{
      await nextTask();
      return !!await waitingFor(()=>!active()||verify(),550)&&active()&&verify();
    };
    const writable=segments.filter(({node,entry})=>entry&&!node.readOnly);
    const target=writable[0];
    const control=id=>workdayDateSegment(currentDate(),id);
    const commit=()=>{
      if(active()&&control(target.id)) commitTextInput(currentDate()?.contains(doc.activeElement)?doc.activeElement:control(target.id));
    };
    let retried=false;
    verify.retry=async()=>{
      if(retried||!active()||!target||writable.some(({id})=>edited.has(control(id)))) return;
      retried=true;
      for(const {id,value} of writable) typeWorkdayInput(()=>control(id),value,active);
      commit();
      if(await accepted()) return;
      if(!calendarFirst&&calendar()&&(monthOnly||segments.length===3)&&active()&&await selectCalendar()) await accepted();
    };
    if(calendarFirst&&calendar()&&await selectCalendar()&&await accepted()) return verify;

    // Commit the whole date before moving focus out of the wrapper.
    if(target&&active()) {
      control(target.id)?.focus({preventScroll:true});
      for(const {id,value} of writable) {
        const node=control(id);
        if(!active()||!visible(node)||node.readOnly||node.disabled) throw new Error('The form changed before Workday saved the date.');
        textInput(node,value,value);
      }
      await nextTask();
      commit();
      if(await accepted()) return verify;
    }
    await verify.retry();
    if(active()&&verify()) return verify;
    throw new Error('Workday did not accept the complete date.');
  }
  // Frameworks (React on Ashby) learn of a radio or checkbox only from its click: setting `checked` alone is undone
  // on the next render.
  function check(box,desired=true) {
    if (box.checked===desired) return;
    if (!box.disabled) box.click();
    if (box.checked!==desired) setNative(box,desired,'checked');
  }
  function choose(nodes,value,label,{agree,binary,veteran,authority,choices,fallback,exact,race,startDate,season,degree,month,workdaySource,sourceFallback,attestation},question) {
    const labels=nodes.map(node=>question?radioOptionLabel(label(node),question):trim(label(node)));
    if(question) value=radioOptionLabel(value,question);
    if(exact) {
      const key=question&&consentField(question)?normalized:text=>trim(text).toLowerCase();
      const matches=nodes.filter((node,index)=>key(labels[index])===key(value));
      return matches.length===1?matches[0]:null;
    }
    const index=attestation?pickAttestationOption(labels,attestation):month?pickSourceOption(labels,[value,String(Number(value)),month,month.slice(0,3)]):
      degree?pickOption(labels,degreeSearch(value)):startDate?pickStartDate(labels,value,season):choices?pickSourceOption(labels,choices,fallback):veteran?pickVeteranOption(labels,veteran):agree?agreeOption(labels):
      (binary?pickBinaryOption:authority==='messaging'?pickMessagingOption:race?pickRaceOption:pickOption)(labels,value);
    return index>=0?nodes[index]:sourceFallback?nodes[pickWorkdaySourceFallback(labels,workdaySource)]:null;
  }
  const phoneFlag=node=>node?.querySelector('.iti__flag')?.getAttribute('class')?.match(/\biti__([a-z]{2})\b/)?.[1];
  const choosePhoneCountry=(options,value,country,label=node=>node.textContent)=>
    options[pickPhoneCountry(options.map(label),value,country,options.map(phoneFlag))];
  function decode(encoded) {
    return Uint8Array.from(atob(encoded),part=>part.charCodeAt(0));
  }
  // Workday searches a prompt on the Enter key's release, not its press.
  const pressEnter=node=>{for(const type of ['keydown','keyup']) node.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));};
  const nextTask=()=>new Promise(resolve=>setTimeout(resolve,0));
  const workdayOptionLabel=option=>{
    const label=option.matches(WORKDAY_OPTION_LABEL)?option:option.querySelector(WORKDAY_OPTION_LABEL);
    return trim(label?.getAttribute('data-automation-label')||label?.textContent||option.getAttribute('data-automation-label')||
      option.textContent||option.getAttribute('aria-label')?.replace(/\s+(?:not )?checked$/i,''));
  };
  function workdayPopup(input,widget) {
    const linked=[input.getAttribute('aria-controls'),input.getAttribute('aria-owns')].filter(Boolean).join(' ').split(/\s+/)
      .map(id=>doc.getElementById(id)).find(list=>visible(list)&&!list.matches('[data-automation-id="selectedItemList"]'));
    if(linked) return linked;
    const containing=input.closest(WORKDAY_POPUP);
    if(containing&&visible(containing)) return containing;
    const local=[...widget.querySelectorAll(WORKDAY_POPUP)].find(visible);
    if(local) return local;
    const visibleLists=[...doc.querySelectorAll(workdayLists)].filter(list=>visible(list)&&
      !list.closest('[data-automation-id="selectedItemList"]'));
    const lists=visibleLists.filter(list=>!visibleLists.some(outer=>outer!==list&&outer.contains(list)));
    const owner=input.getAttribute('data-uxi-multiselect-id');
    // Workday renders the menu outside its field. Result leaves carry the input's multiselect ID.
    if(owner) {
      const selector='[data-uxi-multiselect-id="'+CSS.escape(owner)+'"]';
      const owned=lists.find(list=>list.matches(selector)||list.querySelector(selector));
      if(owned) return owned;
    }
    const unowned=lists.filter(list=>list.matches(WORKDAY_POPUP)&&!list.matches('[data-uxi-multiselect-id]')&&!list.querySelector('[data-uxi-multiselect-id]'));
    return unowned.length===1&&doc.activeElement===input?unowned[0]:null;
  }
  const workdayOptionDisabled=option=>!!option.closest('[aria-disabled="true"],[disabled]');
  function workdayOptions(list,includeDisabled=false) {
    const selector='[role="option"],[role="treeitem"],[role="checkbox"],[data-automation-id="menuItem"],'+WORKDAY_OPTION_LABEL;
    const eligible=option=>visible(option)&&!option.closest('[data-automation-id="selectedItemList"],'+WORKDAY_PROMPT_PAGER)&&
      (includeDisabled||!workdayOptionDisabled(option))&&!!workdayOptionLabel(option);
    const options=[...list?.querySelectorAll(selector)??[]].filter(eligible);
    const available=new Set(options);
    return options.filter(option=>!available.has(option.parentElement?.closest(selector)));
  }
  function workdayDegreeListComplete(list) {
    const options=workdayOptions(list,true);
    const size=Number(options[0]?.getAttribute('aria-setsize'));
    return size>0&&size<=options.length;
  }
  function workdaySearchInput(node,widget) {
    const local=[...widget.querySelectorAll('input[data-automation-id="searchBox"]')].find(visible);
    if(local) return local;
    const control=(node.id?[...widget.querySelectorAll('input')].find(input=>input.id===node.id&&visible(input)):null)??(visible(node)?node:null);
    const list=control&&workdayPopup(control,widget);
    const owned=list&&(doc.activeElement===control||list.contains(doc.activeElement)||control.getAttribute('aria-expanded')==='true');
    return [...(owned?list:null)?.querySelectorAll('input:is([data-automation-id="searchBox"],[type="search"],[role="searchbox"])')??[]].find(visible)??control;
  }
  async function openWorkdaySearch(node,widget) {
    let input=workdaySearchInput(node,widget);
    if(!input) return null;
    input.focus();
    input=workdaySearchInput(node,widget)??input;
    const idle=input.matches('[data-uxi-widget-type="selectinput"]:not([data-automation-id="searchBox"])');
    if(idle||!workdayPopup(input,widget)) safeClick(input);
    await nextTask();
    if(idle) await waitingFor(()=>{
      const search=workdaySearchInput(node,widget);
      return search&&!search.matches('[data-uxi-widget-type="selectinput"]:not([data-automation-id="searchBox"])')||!!workdayPopup(input,widget);
    },700);
    return workdaySearchInput(node,widget);
  }
  async function searchWorkday(input,query,active,current=()=>input,hasResult=()=>false,resultDelay=0,onSearch) {
    if(!active()||!input) return false;
    input.focus({preventScroll:true});
    onSearch?.();
    setNative(input,query,'value',false);
    await nextTask();
    const search=current();
    if(!active()||!search?.isConnected) return false;
    if(search!==input&&search.value==='') {
      search.focus({preventScroll:true});
      setNative(search,query,'value',false);
      await nextTask();
    }
    if(!active()||!search.isConnected||search.value!==query) return false;
    const ready=()=>!active()||!search.isConnected||search.value!==query||hasResult(search);
    if(!(resultDelay?await waitingFor(ready,resultDelay):ready())) pressEnter(search);
    return true;
  }
  function closeWorkdaySearch(input,widget,query) {
    if(!input?.isConnected||input.value&&input.value!==query) return;
    if(query&&input.value===query) setNative(input,'','value',false);
    const focused=doc.activeElement;
    const target=workdayPopup(input,widget)?.contains(focused)?focused:input;
    for(const type of ['keydown','keyup']) target.dispatchEvent(new KeyboardEvent(type,{key:'Escape',code:'Escape',keyCode:27,bubbles:true,cancelable:true}));
  }
  async function fillSkills(node,skills,active,steps,attempt={}) {
    const widget=skillPicker(node);
    if(!widget||node.value||!skills?.length) throw new Error('Finish editing this skills field manually.');
    const observe=workdayPromptTrace(node,widget,steps);
    const isSelected=skill=>selectedSkills(widget).some(value=>sameWorkdaySkill(skill,value));
    const match=(options,skill)=>options[pickWorkdaySkill(options.map(workdayOptionLabel),skill)];
    const attempted=new Set();
    for(const skill of skills) {
      if(!active()) break;
      if(isSelected(skill)) continue;
      for(const query of workdaySkillQueries(skill)) {
        if(!active()||isSelected(skill)) break;
        const input=await openWorkdaySearch(node,widget);
        if(!input||input.value) break;
        const current=()=>workdaySearchInput(node,widget);
        const started=()=>{attempt.searched=true;};
        if(!await searchWorkday(input,query,active,current,search=>!!match(workdayOptions(workdayPopup(search,widget)),skill),0,started)) {
          closeWorkdaySearch(workdaySearchInput(node,widget)??input,widget,query);
          continue;
        }
        attempted.add(skill);
        let count=-1, changedAt=0;
        const choice=await waitingFor(()=>{
          const search=current()??input;
          if(!active()||search.value&&search.value!==query) return true;
          const list=workdayPopup(search,widget);
          if(!list||list.getAttribute('aria-busy')==='true'||search.getAttribute('aria-busy')==='true') {
            count=-1;
            return false;
          }
          const options=workdayOptions(list);
          const found=match(options,skill);
          if(found) return found;
          if(!options.length&&/^\s*(?:no items|no results(?: found)?)[.!]?\s*$/i.test(list.textContent)) return true;
          const now=performance.now();
          if(options.length!==count) {count=options.length;changedAt=now;}
          // An empty list without a no-results message may still be loading.
          return options.length>0&&now-changedAt>=300;
        },3500,50);
        observe('search results',[],{query});
        if(choice instanceof Element) {
          const box=[...choice.querySelectorAll('input[type="checkbox"],[role="checkbox"]')].find(visible);
          const target=box??choice.querySelector(WORKDAY_OPTION_LABEL)??choice;
          if(!picked(target)&&safeClick(target)) await waitingFor(()=>!active()||isSelected(skill),1500);
        }
        // Try the next alias even when this query has no match.
        closeWorkdaySearch(workdaySearchInput(node,widget)??input,widget,query);
      }
    }
    const left=skills.filter(skill=>!isSelected(skill));
    if(left.length) {
      const unmatched=left.filter(skill=>attempted.has(skill)), pending=left.filter(skill=>!attempted.has(skill));
      throw new Error(['Selected '+(skills.length-left.length)+' of '+skills.length+' skills.',
        unmatched.length&&'No confirmed match: '+unmatched.join(', ')+'.',pending.length&&'Not searched: '+pending.join(', ')+'.'].filter(Boolean).join(' '));
    }
    return Object.assign(()=>skills.every(isSelected),{live:true});
  }
  function workdayPromptTrace(node,widget,steps) {
    if(!steps) return ()=>{};
    return (event,path=[],detail={})=>{
      if(steps.length>=150) return;
      const input=workdaySearchInput(node,widget);
      const list=input&&workdayPopup(input,widget);
      const search=input?{
        automationId:input.getAttribute('data-automation-id'),placeholder:input.placeholder,
        readOnly:input.readOnly,disabled:input.disabled,value:input.value.slice(0,160),
        expanded:input.getAttribute('aria-expanded'),busy:input.getAttribute('aria-busy'),focused:doc.activeElement===input
      }:null;
      steps.push({event,path,search,popup:!!list,busy:list?.getAttribute('aria-busy'),
        options:workdayOptions(list,true).slice(0,100).map(option=>({...workdaySourceItem(option),
          disabled:workdayOptionDisabled(option)||undefined})),
        selected:promptSelections(widget),...detail});
    };
  }
  function workdaySourceItem(option) {
    const category=option.matches('[aria-haspopup]:not([aria-haspopup="false"]),[aria-expanded]')||
      option.querySelector('[aria-haspopup]:not([aria-haspopup="false"]),[data-automation-id="promptBranchNode"],[data-automation-id="promptGroupNode"]')||
      option.closest('[data-automation-id="promptBranchNode"],[data-automation-id="promptGroupNode"]');
    // Workday can mark both categories and leaves as promptLeafNode.
    const leaf=option.matches('[role="checkbox"],[aria-checked]')||option.querySelector('input[type="checkbox"],[role="checkbox"]');
    return {label:workdayOptionLabel(option),kind:category?'category':leaf?'leaf':'unknown'};
  }
  async function fillWorkdaySource(node,widget,entry,active,observe) {
    const input=()=>workdaySearchInput(node,widget);
    const popup=()=>{const search=input();return search&&workdayPopup(search,widget);};
    const items=()=>workdayOptions(popup());
    const signature=()=>JSON.stringify(items().map(workdaySourceItem));
    const selected=label=>promptSelections(widget).some(value=>normalized(value)===normalized(label));
    const ready=()=>waitingFor(()=>!active()||items().length>0,3500);
    let query, page=0;
    const scrollbox=list=>{
      for(let option=items()[0];option&&list?.contains(option);option=option.parentElement) {
        if(option.clientHeight>0&&option.scrollHeight>option.clientHeight+1&&/auto|scroll/.test(getComputedStyle(option).overflowY)) return option;
      }
      return null;
    };
    async function open() {
      if(!active()) return false;
      const search=await openWorkdaySearch(node,widget);
      page=0;
      observe('opened');
      return !!search&&active();
    }
    async function more(path) {
      if(!active()||page>=12) return false;
      const list=popup(), scroll=scrollbox(list);
      const before=signature();
      let event;
      if(scroll&&scroll.scrollTop+scroll.clientHeight<scroll.scrollHeight-1) {
        scroll.scrollTop+=Math.max(1,Math.floor(scroll.clientHeight*.8));
        event='scrolled';
      } else {
        const pager=[...list?.querySelectorAll(WORKDAY_PROMPT_PAGER)??[]].find(visible);
        if(!safeClick(pager)) return false;
        event='paged';
      }
      page++;
      await waitingFor(()=>!active()||items().length&&signature()!==before,event==='scrolled'?300:900);
      observe(event,path);
      return active();
    }
    async function choose(path,label,rewind=true) {
      const find=()=>items().find(item=>workdayOptionLabel(item)===label);
      if(!find()&&page&&rewind) {
        // An earlier window may have been unmounted by virtualization or paging.
        if(!await reopen(path)) return null;
      }
      while(!find()&&await more(path)) {}
      const option=find(), target=option?.querySelector(WORKDAY_OPTION_LABEL)??option;
      const before=signature();
      if(!active()) return null;
      if(!safeClick(target)) {
        observe('option unavailable',path,{label});
        return null;
      }
      observe('clicked',path,{label});
      const changed=await waitingFor(()=>{
        if(!active()||selected(label)) return true;
        const next=items();
        return next.length>0&&(signature()!==before||!next.includes(option));
      },3500);
      if(!active()) return null;
      if(selected(label)) {
        observe('selected',path,{label});
        return 'selected';
      }
      if(changed) {
        page=0;
        const scroll=scrollbox(popup());
        if(scroll?.scrollTop) scroll.scrollTop=0;
        observe('category',[...path,label]);
        return 'category';
      }
      observe('click had no effect',path,{label});
      return null;
    }
    async function reopen(path) {
      if(!active()) return false;
      closeWorkdaySearch(input(),widget,query);
      query=undefined;
      if(popup()) input()?.blur();
      if(popup()&&!await waitingFor(()=>!active()||!popup(),600)) {
        // Some prompts leave their popup mounted and reset it when their opener is clicked again.
        if(!active()||!safeClick(input())) return false;
        await nextTask();
      }
      if(!await open()) return false;
      for(const [index,label] of path.entries()) {
        await ready();
        if(await choose(path.slice(0,index),label,false)!=='category') return false;
      }
      return true;
    }
    const searchable=()=>{const search=input();return !!search&&!search.readOnly&&!search.disabled;};
    const prompt={
      active,open,reopen,choose,searchable,
      selection:()=>promptSelections(widget).map(label=>({label})),
      async search(text,matched) {
        query=text;
        const search=input();
        observe('before search',[],{query});
        const entered=await searchWorkday(search,text,active,input);
        observe('search input and Enter',[],{query,entered});
        if(entered) await waitingFor(()=>!active()||matched(prompt.selection())||matched(items().map(workdaySourceItem)),2400);
        observe('search results',[],{query});
      },
      async options(path,found) {
        if(!query) await ready();
        const all=new Map();
        do {
          for(const option of items().map(workdaySourceItem)) all.set(option.label,option);
          observe('options',path);
          if(found?.([...all.values()])) break;
        } while(await more(path));
        return [...all.values()];
      }
    };
    const result=await selectWorkdaySource(entry,prompt);
    if(result) return Object.assign(()=>selected(result.label),{live:true,sourceFallback:result.fallback?result.label:undefined});
    observe('before cleanup');
    if(active()) closeWorkdaySearch(input(),widget,query);
    observe('after cleanup');
    throw new Error('No option matches “'+entry.value+'”. Choose it on the page.');
  }

  // Opens the prompt and picks the first choice that matches, going into a group ("Job Sites") when only a group matches;
  // inside a group nothing else names, its own entry ("Careers Website" › "Careers Website"), its only entry or "Other" is
  // taken. School prompts can retry with alternate search text for the same saved choice.
  async function fillPrompt(node,row,entry,active,steps) {
    const choices=(entry.choices??[entry.value]).map(String).filter(Boolean);
    const words=(entry.keywords??[]).slice(0,12).flatMap(source=>{try{return [new RegExp(source)];}catch{return [];}});
    const widget=workdayPrompt(node), study=workdayStudyField(row), school=workdaySchoolField(row);
    if(!widget||!choices.length||node.value||promptSelected(node).length) throw new Error('Review this field on the page.');
    const observe=workdayPromptTrace(node,widget,steps);
    observe('before opening');
    if(entry.workdaySource) return fillWorkdaySource(node,widget,entry,active,observe);
    const input=await openWorkdaySearch(node,widget);
    observe('opened');
    if(!input) throw new Error('No accessible search is tied to this control.');
    const list=()=>workdayPopup(workdaySearchInput(node,widget)??input,widget);
    const items=()=>workdayOptions(list());
    const phoneCountry=fieldKey(row)==='phoneCountry';
    const degree=workdayDegreeField(row), region=fieldKey(row)==='region';
    const match=phoneCountry?(labels,value)=>pickPhoneCountry(labels,value,entry.country):
      degree?(labels,value,complete=false)=>pickWorkdayDegree(labels,value,false,complete):region?pickRegionOption:
      study?pickWorkdayStudy:school?pickWorkdaySchool:entry.startDate?(labels,value)=>pickStartDate(labels,value,entry.season):entry.binary?pickBinaryOption:pickOption;
    let group=null, selectedLabel='';
    const pick=()=>{
      const popup=list(), options=workdayOptions(popup), labels=options.map(workdayOptionLabel);
      const complete=degree&&workdayDegreeListComplete(popup);
      for(const choice of choices) { const index=match(labels,choice,complete); if(index>=0) return options[index]; }
      if(school||study||degree||region||phoneCountry||entry.binary) return null;
      // No choice named alike: the first word list that marks exactly one choice ("careers", "job sites").
      for(const word of words) {
        const hits=options.filter((item,index)=>word.test(normalized(labels[index])));
        if(hits.length===1) return hits[0];
      }
      if(!options.length) return null;
      if(!group) return options[pickSourceOption(labels,[],entry.fallback)];
      const own=labels.findIndex(label=>normalized(label)===normalized(group));
      if(own>=0) return options[own];
      if(options.length===1) return options[0];
      const other=pickOption(labels,'Other');
      return other>=0?options[other]:null;
    };
    const chosen=()=>promptSelections(widget).some(label=>
      selectedLabel&&normalized(label)===normalized(selectedLabel)||choices.some(choice=>match([label],choice)>=0));
    // The first open loads the choices from Workday, which can take a few seconds.
    if(!await waitingFor(()=>!active()||items().length>0,study||school?0:degree||region?350:4000)&&!study&&!school&&!degree&&!region) {
      observe('no options');
      closeWorkdaySearch(input,widget);
      throw new Error('No accessible options are tied to this control.');
    }
    const queries=school?workdaySchoolQueries(choices[0]):[choices[0]];
    let searched=0;
    const path=[];
    for(let level=0;level<3&&active();level++) {
      observe('options',path.slice());
      let option=pick();
      while(!option&&searched<queries.length&&active()) {
        const query=queries[searched++];
        const search=workdaySearchInput(node,widget)??input;
        // The initial A-Z page can arrive or expand while typing. Only a matching
        // result or a highlighted option should suppress Enter.
        const ready=study?current=>pick()||current.getAttribute('aria-activedescendant'):undefined;
        const entered=await searchWorkday(search,query,active,()=>workdaySearchInput(node,widget),ready,study?1000:0);
        observe('search input',path.slice(),{query,entered});
        if(!entered) break;
        // Field of Study first shows the unfiltered A-Z list; the filtered results can take several seconds.
        await waitingFor(()=>!active()||chosen()||pick(),study?9000:2500);
        if(chosen()) break;
        // Workday can replace the rows between the mutation and the next task.
        option=pick();
      }
      observe(searched?'search results':'options',path.slice(),searched?{query:queries[searched-1]}:{});
      if(!active()||!(option instanceof Element)) break;
      const before=items().map(item=>item.textContent).join('|');
      group=workdayOptionLabel(option);
      selectedLabel=group;
      const label=option.querySelector(WORKDAY_OPTION_LABEL);
      if(!(label&&safeClick(label))&&!safeClick(option)) {
        observe('option could not be clicked',path.slice(),{label:group});
        break;
      }
      observe('clicked',path.slice(),{label:group});
      // A choice is selected (the list closes) or opens its group (the list changes).
      const done=await waitingFor(()=>!active()||chosen()||(!study&&items().length>0&&items().map(item=>item.textContent).join('|')!==before),3000);
      if(!done||chosen()) break;
      path.push(group);
    }
    observe('result',path);
    if(!chosen()) {
      closeWorkdaySearch(workdaySearchInput(node,widget)??input,widget,queries[searched-1]);
      if(study) throw new Error('Workday offered no verified Field of Study match for “'+choices[0]+'”.');
      throw new Error('No option matches “'+choices[0]+'”. Choose it on the page.');
    }
    return Object.assign(chosen,{live:true});
  }
  // JazzHR keeps its file box hidden behind "Attach resume or Paste resume"; the page reads the upload only after that
  // choice, so the in-page link (never a navigation) is clicked first. A file chooser needs a person's click, so none opens.
  async function revealUpload(node) {
    if (visible(node) || node.matches(WORKDAY_UPLOAD)) return;
    const group=node.closest('.form-group,.field,fieldset,[class*="question"]');
    const link=[...group?.querySelectorAll('a[href="#"],a[href^="#"],button[type=button]')??[]].find(control=>visible(control) &&
      /^(?:attach|upload|choose)(?: (?:a |your )?(?:resume|cv|file|document))?(?: file)?$/i.test(trim(control.textContent)));
    if (!link) return;
    link.click();
    await waitingFor(()=>visible(node),1500);
  }
  function inputFormat(node,row,value) {
    if(!(node instanceof HTMLInputElement)||typeof value!=='string') return value;
    const hint=(node.placeholder||node.title||'').toLowerCase();
    const date=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if(date&&node.type==='text') {
      const [,year,month,day]=date;
      const format=/(mm|dd|yyyy)([/.-])(mm|dd|yyyy)\2(mm|dd|yyyy)/.exec(hint);
      if(format&&new Set([format[1],format[3],format[4]]).size===3) {
        const parts={yyyy:year,mm:month,dd:day};
        return [format[1],format[3],format[4]].map(part=>parts[part]).join(format[2]);
      }
      if(node.matches('.ashby-application-form-input-date')) return [month,day,year].join('/');
    }
    if((node.type==='tel'||fieldKey(row)==='phone')&&node.pattern&&/^[+\d(). -]+$/.test(value)) {
      const probe=node.cloneNode(false);
      probe.value=value;
      if(!probe.validity.patternMismatch) return value;
      const digits=value.replace(/\D/g,'');
      const local=digits.length===11&&digits.startsWith('1')?digits.slice(1):digits;
      const formatted=local.length===10?['('+local.slice(0,3)+') '+local.slice(3,6)+'-'+local.slice(6),local.slice(0,3)+'-'+local.slice(3,6)+'-'+local.slice(6)]:[];
      for(const candidate of [digits,local,...formatted]) {
        probe.value=candidate;
        if(!probe.validity.patternMismatch) return candidate;
      }
    }
    return value;
  }
  function workdayPhone(value) {
    const dialing=[...fields.values()].find(({row})=>fieldKey(row)==='phoneCountry');
    const control=dialing&&liveControl(dialing.node);
    const code=control&&valueExists(control,dialing.row.type)&&
      (dialing.row.type==='prompt'?promptSelected(control)[0]:dialing.row.type==='select'?
        trim(control.selectedOptions[0]?.textContent):comboValue(control));
    return workdayPhoneParts(value,code||'');
  }
  const phoneDigits=text=>String(text??'').replace(/\D/g,'');
  function sameWorkdayText(node,row,value) {
    if(fieldKey(row)==='phone') {
      const phone=workdayPhone(value);
      return !phone.mismatch&&!phone.invalidLength&&!!phoneDigits(phone.number)&&phoneDigits(node.value)===phoneDigits(phone.number);
    }
    return String(node.value)===String(inputFormat(node,row,value));
  }
  async function fillOracleStreet(node,row,value,active) {
    node.focus({preventScroll:true});
    let typed='';
    for(const key of value) {
      if(!active()) throw new Error('Filling stopped.');
      const input=liveControl(node);
      if(!input) throw new Error('The street field changed. Scan again.');
      const options={key,bubbles:true,cancelable:true};
      input.dispatchEvent(new KeyboardEvent('keydown',options));
      typed+=key;
      setNative(input,typed,'value',false);
      input.dispatchEvent(new KeyboardEvent('keyup',options));
      await nextTask();
    }
    await waitingFor(()=>{
      const input=liveControl(node);
      return !active()||!input||comboOptions(input).length>0;
    },2500);
    if(!active()) throw new Error('Filling stopped.');
    const input=liveControl(node)??node;
    input.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
    input.blur();
    await settle(200,800);
    return Object.assign(()=>{
      const live=liveControl(node);
      return !!live&&trim(live.value)===trim(value)&&!rejected(live,row);
    },{live:true});
  }
  async function fillLeverLocation(node,query,place,active) {
    const field=node.closest('.application-field');
    const dropdown=field?.querySelector('.dropdown-container');
    const hiddenSelector='input#selected-location[type="hidden"][name="selectedLocation"]';
    if(!dropdown||!field.querySelector(hiddenSelector)) throw new Error('Choose your location on the page.');
    node.focus({preventScroll:true});
    if(!active()||doc.activeElement!==node) throw new Error('Choose your location on the page.');
    const previous=new Set(dropdown.querySelectorAll('.dropdown-location'));
    setNative(node,query,'value',false);
    // Lever opens the dropdown on input and starts the debounced lookup on keydown.
    node.dispatchEvent(new KeyboardEvent('keydown',{key:query.at(-1),bubbles:true,cancelable:true}));
    const searching=()=>active()&&doc.activeElement===node&&node.value===query;
    const options=await waitingFor(()=>{
      if(!searching()) return [];
      const fresh=[...dropdown.querySelectorAll('.dropdown-results .dropdown-location')].filter(option=>!previous.has(option)&&visible(option));
      return fresh.length?fresh:null;
    },5000);
    const option=options?.[pickLocationOption(options.map(item=>item.textContent),place,{typeahead:true,preferCountry:true})];
    if(!searching()||!option) {
      if(searching()) {
        node.blur();
        if(node.value===query) node.value='';
      }
      throw new Error('No matching location suggestion. Choose your location on the page.');
    }
    const chosen=trim(option.textContent);
    // Lever commits the choice on mousedown before blur can clear the input.
    if(!safeClick(option,true)) throw new Error('Choose your location on the page.');
    node.blur();
    const selected=()=>{
      const live=liveControl(node);
      const data=live?.closest('.application-field')?.querySelector(hiddenSelector)?.value;
      if(!data||trim(live.value)!==chosen) return false;
      try {return trim(JSON.parse(data)?.name)===chosen;} catch {return false;}
    };
    await waitingFor(()=>!active()||selected());
    return Object.assign(selected,{live:true});
  }
  async function setField(node,row,entry,active,steps,skillAttempt) {
    const existingCombo=row.type==='combobox'&&existingCombobox(node);
    const cxCombo=existingCombo&&row.oracle&&oracleCombo(node);
    let raw=entry.value;
    const contact=row.workday&&node instanceof HTMLInputElement&&fieldKey(row);
    if(contact==='email') raw=trim(raw);
    if(contact==='phone') {
      const phone=workdayPhone(raw);
      if(phone.mismatch) throw new Error('The phone number and selected country code differ. Review both on the page.');
      if(phone.invalidLength) throw new Error('Enter a 10-digit phone number in Profile for the selected +1 dialing code.');
      raw=phone.number;
    }
    const value = existingCombo?raw:inputFormat(node,row,raw);
    const verifySource=(verify,label)=>Object.assign(verify,{sourceFallback:entry.sourceFallback&&
      pickSourceOption([label],entry.choices)<0?trim(label):undefined});
    if (row.type==='skill-picker') return fillSkills(node,entry.skills,active,steps,skillAttempt);
    if (row.type==='prompt') {
      const widget=workdayPrompt(node);
      const tokens=[...widget?.querySelectorAll('[data-automation-id="selectedItem"]')??[]];
      if(tokens.length) {
        const remove=tokens.map(token=>[...token.querySelectorAll('button,[role="button"]')].find(button=>
          /^(?:remove|delete)(?:\b|[A-Z])/.test(button.getAttribute('data-automation-id')??'')||
          /^(?:remove|delete)\b/i.test(button.getAttribute('aria-label')??'')));
        if(remove.some(button=>!visible(button))) throw new Error('Review the selected option on the page.');
        for(const button of remove) if(!active()||!safeClick(button)) throw new Error('Review the selected option on the page.');
        if(!await waitingFor(()=>!active()||!promptSelections(widget).length)||!active()) throw new Error('The page kept the previous choice.');
        node=liveControl(node)??node;
      }
      return fillPrompt(node,row,entry,active,steps);
    }
    const degree=workdayDegreeField(educationField(row));
    const workdayDegree=degree&&providerOf()==='workday';
    if (row.type==='file') {
      if(row.oracle&&node.closest(ORACLE_IMPORT)) throw new Error('Use the supporting documents upload.');
      if(row.oracleResume&&node!==oracleResumeInput(doc)) throw new Error('The supporting documents resume input changed.');
      const {name,data} = entry.file ?? {};
      if (!name || !data || !/\.pdf$/i.test(name)) throw new Error('Choose a PDF in the side panel.');
      const file=new File([decode(data)],name,{type:'application/pdf'});
      const upload=row.workdayUpload?uploadSection(node):null;
      const oracleUpload=row.oracle&&node.closest(ORACLE_UPLOAD);
      const greenhouseUpload=greenhouseResumeSection(node);
      const limit=/\b(\d+)\s*MB\s*max(?:imum)?\b/i.exec(textOf(upload?.box))?.[1];
      if(limit&&file.size>Number(limit)*1_000_000) throw new Error('The selected PDF exceeds Workday’s '+limit+' MB upload limit.');
      const source=node;
      if(upload&&node.type!=='file') {
        if(!active()||!safeClick(node)) throw new Error('Open the Workday resume uploader on the page.');
        node=await waitingFor(()=>{
          const inputs=workdayUploadInputs(upload.box);
          return !active()||inputs.length===1&&inputs[0];
        },1800);
        if(!active()||!node?.matches(WORKDAY_FILE)) throw new Error('Workday did not open a resume file input.');
      } else if(!row.oracleResume&&!upload&&!greenhouseUpload) await revealUpload(node);
      if(node.accept&&!node.accept.split(',').some(value=>['.pdf','application/pdf','application/*','*/*'].includes(value.trim().toLowerCase()))) throw new Error('This control does not list PDF support.');
      const transfer = new DataTransfer();
      transfer.items.add(file);
      const genericScope=!greenhouseUpload&&!oracleUpload&&!upload?genericAttachmentScope(node):null;
      setNative(node,transfer.files,'files');
      if(greenhouseUpload) {
        const retained=()=>greenhouseResumeAttached(greenhouseUpload,name);
        if(!await waitingFor(()=>!active()||retained(),10000)||!active())
          throw new Error('Greenhouse did not list the uploaded file. Check the resume attachment on the page.');
        return Object.assign(retained,{greenhouseAttachment:true});
      }
      if(oracleUpload) {
        const retained=()=>{
          const section=oracleUpload.isConnected?oracleUpload:liveControl(node)?.closest(ORACLE_UPLOAD);
          if(section) return oracleAttachment(section,name);
          const sections=fieldKey(row)==='resume'?[...doc.querySelectorAll(ORACLE_UPLOAD)]
            .filter(item=>visible(item)&&item.querySelector('resume-upload-button')):[];
          return sections.length===1&&oracleAttachment(sections[0],name);
        };
        await waitingFor(()=>!active()||retained(),5000);
        return Object.assign(retained,{live:true});
      }
      if (upload) {
        const retained=()=>uploaded(upload.box.isConnected?upload.box:uploadSection(liveControl(node)??liveControl(source)??source)?.box,name);
        if(!await waitingFor(()=>!active()||retained(),10000)||!active()) throw new Error('Workday did not list the uploaded file. Upload it on the page.');
        return Object.assign(retained,{live:true,
          control:()=>liveControl(node)??(upload.box.isConnected?upload.box:null),
          fileList:()=>workdayFiles(upload.box).join('; ')});
      }
      genericUploads.set(node,name);
      const outcome=()=>{
        const current=liveControl(node);
        if(current) genericUploads.set(current,name);
        return genericAttachment(current??node,name,genericScope?.isConnected?genericScope:undefined);
      };
      await waitingFor(()=>!active()||outcome().state==='filled',1500);
      return Object.assign(()=>outcome().state==='filled',{attachmentOutcome:outcome});
    }
    if (row.type==='checkbox') {
      const desired = /^(true|yes|checked)$/i.test(value);
      if (!/^(true|yes|checked|false|no|unchecked)$/i.test(value)) throw new Error('Saved answer does not match the checkbox.');
      if (node.matches('input[type=checkbox]')) check(node,desired);
      else if (valueExists(node,row.type)!==desired && !safeClick(node)) throw new Error('Choose this checkbox manually.');
      return () => valueExists(node,row.type)===desired;
    }
    if (row.type==='checkboxes') {
      const boxes = checkboxNodes(node) ?? [];
      const wanted = String(value).split(/\s*;\s*/).filter(Boolean).map(part=>choose(boxes,part,optionLabel,entry));
      if (!wanted.length || wanted.some(box=>!box)) throw new Error('Saved answer does not match the available options.');
      if (node.closest('fieldset[data-automation-id$="-CheckboxGroup"]')) {
        const labels=wanted.map(optionLabel);
        const liveBoxes=()=>checkboxNodes(liveControl(node)??node)??[];
        const checked=box=>box.checked&&box.getAttribute('aria-checked')!=='false';
        for (const label of labels) {
          const box=liveBoxes().find(box=>optionLabel(box)===label);
          const visibleLabel=[...box?.labels??[]].find(visible);
          if(!active()||!box||box.disabled||(!checked(box)&&!safeClick(visibleLabel??box,true))||
            !await waitingFor(()=>!active()||liveBoxes().some(box=>optionLabel(box)===label&&checked(box)),1500))
            throw new Error('Workday did not retain the checkbox choice.');
        }
        return Object.assign(()=>{
          const selected=liveBoxes().filter(checked).map(optionLabel);
          return selected.length===labels.length&&labels.every(label=>selected.includes(label));
        },{live:true});
      }
      for (const box of boxes) check(box,wanted.includes(box));
      return verifySource(()=>wanted.every(box=>box.checked),optionLabel(wanted[0]));
    }
    if (row.type==='radio') {
      const arm = choose(radioNodes(node),value,optionLabel,entry,row.label);
      if (!arm) throw new Error('Saved answer does not match an available option.');
      const group=oraclePills(arm);
      if(group) {
        const root=group.getRootNode(), label=pillLabel(arm);
        const control=()=>selectedPill(group.isConnected&&visible(group)?group:findOraclePills(root,row.label));
        const retained=()=>{
          const selected=control();
          return !!selected&&pillLabel(selected)===label;
        };
        if(!safeClick(arm)) throw new Error('Select this option manually.');
        await waitingFor(()=>!active()||retained());
        return verifySource(Object.assign(retained,{live:true,control}),label);
      }
      // Workable wraps an aria-hidden native radio in a [role=radio] div that ignores clicks on itself.
      const inner=arm.matches('[role="radio"]')&&arm.querySelector('input[type=radio]');
      if (arm.matches('input[type=radio]')) check(arm);
      else if (inner&&!inner.disabled) inner.click();
      else if (!safeClick(arm)) throw new Error('Select this option manually.');
      if(smartRadioGroup(arm)) await waitingFor(()=>!active()||picked(arm),600);
      return verifySource(()=>picked(arm),optionLabel(arm));
    }
    if (row.type==='select' && row.multiple) {
      const options=[...node.options].filter(item=>!item.disabled&&item.value);
      const matches=choose(options,value,item=>item.textContent,entry);
      const requested=matches?[matches]:(entry.skills??distinctValues(value.split(/\s*;\s*/))).map(word=>choose(options,word,item=>item.textContent,entry));
      if(!requested.length||requested.some(option=>!option)) throw new Error('One or more saved choices are unavailable.');
      for(const option of options) option.selected=requested.includes(option);
      dispatch(node);
      const selected=()=>requested.every(option=>[...liveControl(node)?.selectedOptions??[]].some(live=>live.value===option.value));
      return Object.assign(selected,{live:true});
    }
    if (row.type==='select') {
      const read = () => {
        const options=[...node.options].filter(item=>!item.disabled&&item.value);
        if(fieldKey(row)==='phoneCountry') return choosePhoneCountry(options,value,entry.country);
        return degree?options[(workdayDegree?pickWorkdayDegree:pickDegree)(options.map(item=>item.textContent),value)]:choose(options,value,item=>item.textContent,entry,row.label);
      };
      const option = read() ?? (['region','city'].includes(fieldKey(row)) ? await waitingFor(read,500) : null);
      if (!option && entry.fallback && !cancelled) return Object.assign(await setField(node,row,{...entry,value:entry.fallback,fallback:null},active),{fallback:true});
      if (!option || cancelled) throw new Error('No exact matching option.');
      setNative(node,option.value);
      return verifySource(Object.assign(()=>liveControl(node)?.value===option.value,{live:true}),option.textContent);
    }
    const newLocation=entry.place&&!existingCombo&&node instanceof HTMLInputElement;
    if(newLocation&&providerOf()==='lever'&&node.matches('input#location-input.location-input[name="location"]')) {
      return fillLeverLocation(node,value,entry.place,active);
    }
    if(newLocation&&(node.matches('input.pac-target-input')||locationSearch(node))) {
      node.focus({preventScroll:true});
      if(!active()) throw new Error('Filling stopped.');
    }
    const legacyPlace=newLocation&&node.matches('input.pac-target-input');
    const linkedLocation=newLocation&&locationSearch(node);
    if(legacyPlace) {
      // Legacy Places inputs expose a popup outside the form and commit only a selected suggestion.
      setNative(node,entry.place.city,'value',false);
      const option=await waitingFor(()=>{
        if(!active()) return null;
        const lists=[...doc.querySelectorAll('.pac-container')].filter(visible);
        if(lists.length!==1) return null;
        const options=[...lists[0].querySelectorAll('.pac-item')].filter(visible);
        const labels=options.map(item=>[...item.childNodes].map(child=>trim(child.textContent)).filter(Boolean).join(' '));
        return options[pickLocationOption(labels,entry.place,{typeahead:true})];
      },2500);
      if(!option||!active()||!safeClick(option,true)) {
        if(active()&&node.value===entry.place.city) setNative(node,'');
        throw new Error('No matching location suggestion. Choose your location on the page.');
      }
      const retained=()=>trim(liveControl(node)?.value);
      const selected=()=>pickLocationOption([retained()],entry.place,{typeahead:true})===0;
      await waitingFor(selected);
      return Object.assign(selected,{live:true});
    }
    if(row.type==='text'&&linkedLocation) {
      return setField(node,{...row,type:'combobox'},{...entry,search:entry.place.city},active);
    }
    if (row.type==='combobox') {
      if(row.multiple&&!entry.singleChoice) {
        const choices=distinctValues(value.split(/\s*;\s*/));
        if(!choices.length) throw new Error('No confirmed choices to fill.');
        if(!await openCombo(node)) throw new Error('Select these choices manually.');
        const options=await waitingFor(()=>comboOptions(node).length?comboOptions(node):null,1500);
        const wanted=choices.map(choice=>choose(options??[],choice,item=>item.textContent,entry));
        if(wanted.some(option=>!option)||new Set(wanted).size!==choices.length) throw new Error('One or more saved choices are unavailable.');
        const checks=[];
        for(const choice of choices) {
          if(!active()) throw new Error('Filling stopped.');
          const live=liveControl(node);
          if(!live) throw new Error('The choice control changed. Scan again.');
          checks.push(await setField(live,row,{...entry,value:choice,singleChoice:true},active));
          if(!checks.at(-1)()) throw new Error('The page did not retain a selected choice.');
        }
        return Object.assign(()=>checks.every(check=>check()),{live:true});
      }
      const reactSelect=reactSelectControl(node);
      const workdayList=node.matches(WORKDAY_LIST)&&providerOf()==='workday';
      const previous=workdayList?new Set([...doc.querySelectorAll(workdayLists)].filter(visible)):null;
      const control=()=>liveControl(node)??node;
      const popup=()=>workdayList?workdayButtonPopup(control(),previous):comboPopup(existingCombo&&!cxCombo?node:control());
      const key=fieldKey(row);
      if(cxCombo&&row.oracleAddress&&key==='address1') return fillOracleStreet(node,row,value,active);
      const county=entry.countyAddress;
      if(cxCombo&&county) {
        const address=node.closest('address-form-v2');
        if(!address||!Object.entries({city:county.city,postalCode:county.postal}).every(([name,wanted])=>{
          const input=address.querySelector('input[name="'+name+'"]');
          return input&&input.getAttribute('aria-invalid')!=='true'&&normalized(input.value)===normalized(wanted);
        })) throw new Error('Fill the matching ZIP and city before selecting a county.');
      }
      if(workdayList) {
        if(!await openWorkdayButton(node,popup,active,steps)) {
          steps?.push({event:'menu unavailable'});
          throw new Error('No accessible options are tied to this control.');
        }
      } else if(cxCombo) {
        const toggle=node.closest('.cx-select-container')?.querySelector('button[aria-controls="'+CSS.escape(node.getAttribute('aria-controls'))+'"]:not(.icon-clear)');
        node.focus({preventScroll:true});
        if(!active()||(!visible(popup())&&!safeClick(toggle??node))) throw new Error('Select this option manually.');
      } else if(!await openCombo(node)) throw new Error('Select this option manually.');
      // A typeahead (Ashby's location box) opens its list only once something is typed, with results from the network.
      const typable = !entry.veteran&&!row.phoneCountry&&node.tagName==='INPUT'&&!node.readOnly&&
        (cxCombo?row.oracleAddress&&!county:!node.value);
      const query=entry.search??(linkedLocation?entry.place?.city:undefined)??entry.month??(degree&&!workdayDegree?degreeSearch(value):value);
      let typed = false;
      const completeSearch=existingCombo&&!reactSelect&&!cxCombo;
      const search=()=>{
        // React Select closes its menu on focusout. Send only input while its suggestions load.
        const input=cxCombo?control():node;
        if(cxCombo) input.focus({preventScroll:true});
        setNative(input,query,'value',completeSearch);
        typed=true;
      };
      const clearSearch=()=>{
        const input=cxCombo?control():node;
        if (typed && (existingCombo||active()) && input.isConnected && input.value===String(query)) setNative(input,'','value',completeSearch);
      };
      // Once opened, an empty linked popup is enough to start the search.
      if (existingCombo&&!workdayList&&!cxCombo&&!await waitingFor(popup,350)) {
        if (typable) search();
        if (!typed || !await waitingFor(popup,2500)) {
          clearSearch();
          throw new Error('No accessible options are tied to this control.');
        }
      }
      const items = () => workdayList?workdayOptions(popup()):comboOptions(existingCombo&&!cxCombo?node:control());
      // A place is searched by its city and matched by city and state or region ("Madison, WI, United States").
      const placeOption = () => {
        const options=items();
        if(!existingCombo) return options[pickLocationOption(options.map(item=>item.textContent),entry.place,{typeahead:true})];
        const {city,region,regionCode} = entry.place;
        return options.find(item=>{
          const text = ' '+normalized(item.textContent)+' ';
          return text.startsWith(' '+normalized(city)+' ') && (!region || [region,regionCode].some(part=>part && text.includes(' '+normalized(part)+' ')));
        }) ?? null;
      };
      const traceOptions=()=>{
        if(workdayList&&steps) steps.push({event:'options',path:[],options:workdayOptions(popup(),true)
          .slice(0,200).map(item=>({label:workdayOptionLabel(item),kind:'leaf',disabled:workdayOptionDisabled(item)||undefined,
            setSize:Number(item.getAttribute('aria-setsize'))||undefined,position:Number(item.getAttribute('aria-posinset'))||undefined}))});
      };
      const region=(workdayList||cxCombo)&&key==='region';
      const findOption=(allowFallback=false)=>{
        if (entry.place) return placeOption();
        if (workdayDegree) {
          const list=popup(), options=workdayOptions(list);
          const complete=workdayDegreeListComplete(list);
          return options[pickWorkdayDegree(options.map(workdayOptionLabel),value,allowFallback&&complete,complete)];
        }
        const options=items();
        if(degree) return options[pickDegree(options.map(item=>item.textContent),value)];
        const label=workdayList?workdayOptionLabel:item=>item.textContent;
        if(cxCombo&&county) return options[pickOracleCounty(options.map(label),value)];
        if(cxCombo&&row.oracleAddress&&['country','postal','city'].includes(key)) {
          const labels=options.map(label);
          const composite=labels.some(text=>text.includes(','));
          if(key==='postal'&&composite) {
            return options[pickOraclePostal(labels,value,entry.oracleCity)];
          }
          const match=key==='country'?text=>countryName(text)||normalized(text):normalized;
          const matching=options.filter(item=>match(label(item))===match(value));
          if(!matching.length&&key==='city'&&composite) {
            const postal=node.closest('address-form-v2')?.querySelector('input[name="postalCode"]')?.value;
            return options[pickOraclePostal(labels,postal,value)]??
              options.find(item=>normalized(label(item).split(',')[0])===normalized(value));
          }
          return matching.length===1?matching[0]:undefined;
        }
        return region?options[pickRegionOption(options.map(label),value)]:
          fieldKey(row)==='phoneCountry'?choosePhoneCountry(options,value,entry.country,label):
          choose(options,value,label,allowFallback||!entry.sourceFallback?entry:{...entry,sourceFallback:false},row.label);
      };
      let option;
      if(cxCombo) {
        option=await waitingFor(()=>!active()||findOption(),typable&&!typed?450:2500);
        if(!option&&typable&&!typed&&active()) {
          search();
          option=await waitingFor(()=>!active()||findOption(),2500);
        }
        if(!active()) throw new Error('Filling stopped.');
      } else if(existingCombo) {
        if((entry.choices||entry.startDate)&&!typed) await waitingFor(()=>items().length>0,750);
        option = entry.place||typed ? null : findOption();
        if (!option && !typed && typable) search();
        option ??= await waitingFor(findOption,typed||workdayList?2500:750);
      } else {
        const lookup=()=>!active()||findOption();
        option = entry.place&&typable ? null : await waitingFor(lookup,typable?350:850);
        if (!option && typable && active()) {
          search();
          option=await waitingFor(lookup,2500);
        }
        if(!active()) throw new Error('Filling stopped.');
      }
      traceOptions();
      if(workdayList&&!option&&(region||workdayDegree)) {
        const list=popup();
        let scroll=items()[0];
        while(scroll&&list?.contains(scroll)&&!(scroll.scrollHeight>scroll.clientHeight+1&&/auto|scroll/.test(getComputedStyle(scroll).overflowY))) {
          scroll=scroll.parentElement;
        }
        if(scroll&&list?.contains(scroll)) {
          for(let page=0;page<12&&!option&&active()&&scroll.scrollTop+scroll.clientHeight<scroll.scrollHeight-1;page++) {
            const before=items().map(workdayOptionLabel).join('|');
            scroll.scrollTop+=Math.max(1,Math.floor(scroll.clientHeight*.8));
            await waitingFor(()=>!active()||items().map(workdayOptionLabel).join('|')!==before,250);
            traceOptions();
            option=findOption();
          }
        }
      }
      if(!option&&(entry.sourceFallback||workdayDegree)) option=findOption(true);
      const target=workdayList?option?.querySelector(WORKDAY_OPTION_LABEL)??option:option;
      const workdayLabel=workdayList&&option?normalized(workdayOptionLabel(option)):'';
      if (!option || !active() || !safeClick(target,!!cxCombo)) {
        clearSearch();
        if(cxCombo) control().blur();
        if (entry.fallback && !cancelled) {
          node.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          return Object.assign(await setField(node,row,{...entry,value:entry.fallback,fallback:null,choices:null},active),{fallback:true});
        }
        if (entry.veteran) {
          node.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
          throw new Error('Choose your veteran status in Set screening answers or on the page.');
        }
        throw new Error('No exact accessible option.');
      }
      const chosen = workdayList?workdayOptionLabel(option):trim(option.textContent);
      if(cxCombo) {
        const retained=()=>control().isConnected&&control().getAttribute('aria-expanded')!=='true'&&
          !rejected(control(),row)&&[chosen,value].some(text=>!!text&&normalized(control().value)===normalized(text));
        await waitingFor(()=>!active()||retained(),1500);
        return Object.assign(retained,{live:true});
      }
      if(workdayList) {
        const selected=()=>{
          const control=liveControl(node);
          return !!control?.matches(WORKDAY_LIST)&&control.getAttribute('aria-expanded')!=='true'&&
            !visible(popup())&&normalized(control.textContent)===workdayLabel;
        };
        await waitingFor(()=>!active()||selected(),1500);
        if(steps) steps.push({event:'selection readback',label:chosen,selected:selected()});
        return verifySource(Object.assign(selected,{live:true}),chosen);
      }
      if (reactSelect) {
        const flag=row.phoneCountry?phoneFlag(option):null;
        const selected=()=>{
          const live=liveControl(node);
          if(!live) return false;
          if(row.multiple) return reactMultiValues(live).some(label=>label===chosen);
          const current=reactSelectValue(live);
          return flag?phoneFlag(current)===flag:trim(current?.textContent)===chosen;
        };
        await waitingFor(()=>cancelled||selected(),2500);
        return Object.assign(selected,{live:true});
      }
      if(existingCombo) return ()=>[value,chosen].some(text=>normalized(node.tagName==='BUTTON' ? node.textContent : node.value || node.textContent)===normalized(text)) || option.getAttribute('aria-selected')==='true' ||
        normalized(node.parentElement?.querySelector('[data-selected-value], [class*="singleValue"]')?.textContent)===normalized(value);
      const selected=()=>{
        const live=liveControl(node);
        if(!live) return false;
        const current=comboValue(live)||trim(live.parentElement?.querySelector('[data-selected-value], [class*="singleValue"]')?.textContent);
        return !!current&&[value,chosen].some(text=>normalized(current)===normalized(text));
      };
      await waitingFor(()=>!active()||selected());
      return Object.assign(selected,{live:true});
    }
    if(row.workday) {
      const control=()=>liveControl(node);
      const retained=()=>{
        const live=control();
        if(!live||rejected(live,row)) return false;
        const actual=live.isContentEditable?live.textContent:live.value;
        return contact==='phone'&&phoneDigits(value)?phoneDigits(actual)===phoneDigits(value):String(actual)===String(value);
      };
      let retried=false;
      const retry=async()=>{
        if(retried||!active()||edited.has(control())) return;
        retried=true;
        await commitWorkdayText(control,value,active,true);
      };
      await commitWorkdayText(control,value,active,false);
      if(!retained()) await retry();
      return Object.assign(retained,{live:true,control,retry,expected:value});
    }
    if (node.isContentEditable) {node.textContent=value;dispatch(node);}
    else setNative(node,value);
    if (row.type==='tel' && node.closest('.phone-input__phone')) {
      const digits=number=>String(number).replace(/[\s()+.-]/g,'');
      const expected=digits(value);
      if (/^\d+$/.test(expected)) return ()=>digits(node.value)===expected;
    }
    return Object.assign(()=>{
      const live=liveControl(node);
      return !!live&&String(live.isContentEditable?live.textContent:live.value)===String(value);
    },{live:true});
  }
  function getStep() {
    if(smartOneClick()) return 'Application';
    if(providerOf()==='workday'&&visible(first(WORKDAY_EXPERIENCE))) return 'My Experience';
    const progress=providerOf()==='workday'&&trim(first('[data-automation-id="progressBarActiveStep"]')?.textContent);
    const questions=progress&&/\bapplication questions\s+\d+ of \d+$/i.exec(progress);
    if(questions) return questions[0];
    // Workday names the step in its progress bar ("current step 2 of 6 My Experience") when the page has no step title.
    return trim(first('[data-automation-id="pageHeaderTitle"]','[data-automation-id="progressBarActiveStep"]','[data-automation-id="adventureTitle"]','main h1')?.textContent)
      .replace(/^current step \d+ of \d+\s*/i,'');
  }
  const currentForm = message => message.url===expectedUrl() && message.revision===revision &&
    (providerOf()!=='workday'||getStep()===inspectedStep);
  // Only a verification that stands in front of the page pauses MeshJob: a Cloudflare check, or a reCAPTCHA or hCaptcha
  // puzzle that has opened. The "I'm not a robot" box inside a form (JazzHR, Greenhouse and others) is answered at
  // submit, like the submit button, so the form still fills around it.
  const CAPTCHA_HOSTS = ['www.google.com','www.recaptcha.net','recaptcha.net','hcaptcha.com','newassets.hcaptcha.com','assets.hcaptcha.com','js.hcaptcha.com'];
  function captchaFrame(node) {
    const url=httpUrl(node.src);
    if(!url || !CAPTCHA_HOSTS.includes(url.hostname)) return 'other';
    if(/\/recaptcha\/(?:api2|enterprise)\/bframe$/.test(url.pathname) || /(?:^|[#&])frame=challenge\b/.test(url.hash.slice(1)+'&'+url.search.slice(1))) return 'puzzle';
    return 'box';
  }
  function smartAccessRestricted() {
    return smartOneClick()&&[...doc.querySelectorAll('h1,h2,h3,[role=heading],p,div,span')].some(node=>
      !node.children.length&&/^access is temporarily restricted[.!]?$/i.test(trim(node.textContent))&&visible(node));
  }
  function hasChallenge(accessRestricted=smartAccessRestricted()) {
    return accessRestricted||[...doc.querySelectorAll('iframe[src*="captcha"],[data-captcha-challenge],#cf-challenge-running')].some(node=>{
      if(!visible(node)) return false;
      if(!(node instanceof HTMLIFrameElement)) return true;
      const kind=captchaFrame(node), box=node.getBoundingClientRect();
      return kind==='puzzle' ? box.bottom>0 && box.right>0 && box.width>0 && box.height>0 : kind==='other';
    });
  }
  function blockers() {
    const provider = providerOf();
    const page = normalized(getStep());
    const accessRestricted=smartAccessRestricted();
    const challenge = hasChallenge(accessRestricted);
    const passwords = visibleFields().filter(node=>node.type==='password');
    const registration = passwords.length>0 && provider!=='generic' && provider!=='amazon' && provider!=='comeet' && signUp(passwords,page);
    return {challenge,accessRestricted,login:passwords.length>0&&!registration,registration};
  }
  // A sign-up form, not a sign-in or password reset: a password with its confirmation, or a page or form titled for
  // creating an account. Workday titles its Create Account form with a plain heading, not its step title.
  function signUp(passwords,page) {
    const labels=passwords.map(node=>normalized(nativeLabel(node)));
    if (passwords.length>2 || labels.some(label=>/\b(?:current|old|existing) password\b/.test(label))) return false;
    const root=passwords[0].form ?? passwords[0].closest('main,[role=main],[role=dialog]') ?? doc.body;
    const headings=[...root.querySelectorAll('h1,h2,h3,legend,[role=heading]')].filter(visible).map(node=>normalized(node.textContent));
    const titles=[page,...headings];
    if (titles.some(text=>/\b(?:reset|change|forgot)(?: your)? password\b/.test(text))) return false;
    const confirmed=passwords.length===2 && passwords[0].form===passwords[1].form && /\b(?:verify|confirm|re ?enter|repeat|retype)\b/.test(labels[1]);
    const titled=titles.some(text=>/\b(?:create (?:an |your )?account|registration|register|sign up)\b/.test(text) && !/\b(?:login|sign in to|log in)\b/.test(text));
    return confirmed || titled;
  }
  function receipt() {
    const provider = providerOf();
    const marker = RECEIPT_SELECTORS[provider]?.find(selector=>visible(doc.querySelector(selector)));
    if (!marker) return null;
    const root=doc.querySelector(marker);
    const finalVisible=[...doc.querySelectorAll('button[type=submit],input[type=submit],button[ng-click="apply()"]')].some(node=>visible(node)&&/submit application/i.test(node.innerText || node.value));
    const signature=receiptSignature({provider,marker,text:trim(provider==='comeet'?root.innerText:root.textContent),finalVisible});
    return signature ? {provider,signature} : null;
  }
  function validationErrors() {
    return [...doc.querySelectorAll('[aria-invalid="true"],[data-automation-id="errorMessage"],.field-error')].filter(visible);
  }
  function blurSmartInput(node) {
    let blurred=false;
    const onBlur=()=>{blurred=true;};
    node.addEventListener('blur',onBlur,{once:true});
    node.blur();
    node.removeEventListener('blur',onBlur);
    if(!blurred) {
      node.dispatchEvent(new FocusEvent('blur',{composed:true}));
      node.dispatchEvent(new FocusEvent('focusout',{bubbles:true,composed:true}));
    }
  }
  async function fillSmartAutocomplete(node,host,entry,active) {
    const {value,place}=entry;
    const custom=host.hasAttribute('allowcustomvalues');
    const location=host.dataset.test==='location-autocomplete'||['label','aria-label','placeholder'].some(attribute=>
      /^(?:select )?(?:city|(?:(?:office|current|job|work) )?location)$/.test(normalized(host.getAttribute(attribute))));
    const customValue='#spl-custom-option';
    const query=!custom&&location?value.split(',')[0].trim():value;
    const sameText=(left,right)=>trim(left).toLowerCase()===trim(right).toLowerCase();
    const menu=()=>host.shadowRoot?.getElementById(node.getAttribute('aria-controls'));
    const match=()=>{
      const list=menu();
      if(!visible(list)||list.getAttribute('role')!=='listbox') return null;
      const options=[...list.querySelectorAll(':scope > spl-select-option')].flatMap(option=>{
        const target=option.shadowRoot?.querySelector('spl-dropdown-item')?.shadowRoot?.querySelector('[role="option"]')??option;
        if(!visible(target)||option.matches(COMPONENT_DISABLED)||target.matches(COMPONENT_DISABLED)) return [];
        return [{target,value:option.getAttribute('value'),label:trim((option.querySelector('spl-truncate')??option).textContent)}];
      });
      const real=options.filter(option=>option.value&&option.value!==customValue);
      if(custom) return real.find(option=>sameText(option.label,value))??options.find(option=>option.value===customValue);
      if(!location) return choose(real,value,option=>option.label,entry);
      const city=normalized(query);
      const region=normalized(place?.region||value.split(',')[1]);
      const local=real.filter(({label})=>{
        const [name,...parts]=label.split(',').map(normalized);
        return name===city&&(!region||parts.some(part=>part===region||pickRegionOption([part],region)===0));
      });
      return local.find(option=>sameText(option.label,value))??(local.length===1?local[0]:null);
    };
    node.focus();
    const opened=!custom&&!location&&host.getAttribute('minquerylength')==='0'&&
      await waitingFor(()=>!active()||visible(menu()),300);
    if(!active()||!node.isConnected) return ()=>false;
    if(!opened) setNative(node,query,'value',false);
    const found=await waitingFor(()=>!active()||match(),1800);
    if(!active()||!node.isConnected) return ()=>false;
    if(!found) {
      if(!custom) setNative(node,'','value',false);
      blurSmartInput(node);
      throw new Error(custom?'No matching or custom suggestion.':location?'No matching location suggestion.':'No matching suggestion.');
    }
    if(!safeClick(found.target,true)) throw new Error('The suggestion could not be selected.');
    const expected=found.value===customValue?query:found.value;
    const verify=()=>{
      const committed=smartAutocompleteValue(host);
      return node.isConnected&&!!committed&&sameText(committed,expected)&&!rejected(node,{});
    };
    await waitingFor(()=>!active()||verify(),600);
    if(active()&&node.isConnected) blurSmartInput(node);
    return verify;
  }
  async function fillSmartPhoneCountry(node,select,entry,active) {
    const options=[...select.querySelectorAll('spl-select-option:not([disabled])')];
    const labels=options.map(option=>trim(option.textContent).replace(/\+\s+/,'+'));
    const option=options[pickPhoneCountry(labels,entry.value,entry.country,options.map(item=>item.getAttribute('label')))];
    if(!option) throw new Error('No matching phone country code.');
    const selected=()=>readValue(node,'combobox')===option.getAttribute('value');
    if(!selected()) {
      if(node.getAttribute('aria-expanded')!=='true'&&!safeClick(node)) throw new Error('Could not open the country codes.');
      const target=()=>option.shadowRoot?.querySelector('spl-dropdown-item')?.shadowRoot?.querySelector('[role="option"]')??option;
      await waitingFor(()=>!active()||visible(target()));
      if(!active()||!safeClick(target(),true)) throw new Error('Could not select the phone country code.');
      await waitingFor(()=>!active()||selected());
    }
    return selected;
  }
  const historyMonth=value=>/^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value);
  async function fillSmartMonth(node,value,active) {
    const date=historyMonth(value);
    const calendar=node.getRootNode().getElementById(node.getAttribute('aria-controls'));
    const year=calendar?.querySelector('input[aria-label="Year"]');
    if(!date||!year) return false;
    const targetYear=Number(date[1]);
    if(!visible(calendar)&&!safeClick(node)) return false;
    await waitingFor(()=>!active()||visible(calendar));
    if(!active()||!visible(calendar)) return false;
    for(let step=0;Number(year.value)!==targetYear&&step<150;step++) {
      const previous=year.value;
      const arrow=calendar.querySelector(Number(previous)>targetYear?'.flatpickr-prev-month':'.flatpickr-next-month');
      // These are Flatpickr year arrows inside the date dialog linked by this input.
      if(!active()||!visible(arrow)||arrow.getAttribute('aria-disabled')==='true') return false;
      arrow.click();
      if(year.value===previous) return false;
    }
    if(!active()||Number(year.value)!==targetYear) return false;
    const month=new Date(Date.UTC(targetYear,Number(date[2])-1,1)).toLocaleString('en-US',{month:'short',timeZone:'UTC'});
    const cell=[...calendar.querySelectorAll('[role="gridcell"]')].find(item=>trim(item.textContent)===month);
    if(!cell||cell.matches('.flatpickr-disabled')||!safeClick(cell)) return false;
    return !!await waitingFor(()=>active()&&!visible(calendar)&&!!node.value&&!rejected(node,{}),600);
  }
  const smartSections=()=>applicationRoots().flatMap(root=>[...root.querySelectorAll('oc-experience,oc-education')]).filter(visible);
  async function fillSmartHistory(history,active,results) {
    const issues=[];
    for(const kind of ['experience','education']) {
      const records=history[kind]??[];
      if(!records.length||!active()) continue;
      const experience=kind==='experience';
      const label=experience?'Experience':'Education';
      const section=smartSections().find(node=>node.localName==='oc-'+kind);
      if(!section) {issues.push({label,error:'SmartRecruiters did not show this section.'});continue;}
      const editor=()=>[...section.querySelectorAll('oc-'+kind+'-edit-form')].find(visible);
      const identity=experience?{title:'job-title-autocomplete',employer:'company-autocomplete'}:{school:'institution-autocomplete'};
      const input=test=>editor()?.querySelector('[data-test="'+test+'"]');
      const inside=(host,path)=>path.reduce((part,selector)=>part?.shadowRoot?.querySelector(selector),host);
      const combo=test=>inside(input(test),['spl-input','input']);
      const find=(suffix,host,tag='input')=>inside(input(kind+'-'+suffix)?.querySelector(host),[tag]);
      const button=(root,test,name)=>inside(root?.querySelector('[data-test="'+test+'"] spl-button[aria-label="'+name+'"]'),['button[type="button"]']);
      const saved=record=>[...section.querySelectorAll('oc-'+kind+'-entry,[data-test="'+kind+'-entry"]')].some(card=>
        ![...card.querySelectorAll(smartHistoryEditors)].some(visible)&&visible(card)&&Object.keys(identity).every(key=>
          !trim(record[key])||[card,...card.querySelectorAll('*')].some(node=>normalized(node.textContent)===normalized(record[key]))));
      const compatible=record=>Object.entries(identity).every(([key,test])=>{
        const value=trim(combo(test)?.value);
        return !value||normalized(value)===normalized(record[key]);
      });
      const requiredKey=experience?'title':'school';
      const pending=records.filter(record=>trim(record[requiredKey])&&!saved(record));
      // An already-open form can belong to a record later in the profile.
      const opened=editor()&&pending.find(compatible);
      if(opened) {
        pending.splice(pending.indexOf(opened),1);
        pending.unshift(opened);
      }
      for(const record of pending) {
        if(!active()) break;
        if(saved(record)) continue;
        try {
          if(!editor()) {
            if(!safeClick(button(section,'add-'+kind,'Add '+kind+' entry'))) throw new Error('Could not open the entry editor.');
          }
          await waitingFor(()=>!active()||!!combo(identity[requiredKey]),2000);
          if(!active()) break;
          if(!combo(identity[requiredKey])||!compatible(record)) throw new Error('Review the open entry before filling this section.');
          const retained=[];
          for(const [key,test] of Object.entries(identity)) {
            const node=combo(test), host=input(test), value=trim(record[key]);
            if(node&&value&&!smartAutocompleteValue(host)&&active()) retained.push(await fillSmartAutocomplete(node,host,{value},active));
          }
          const location=combo('location-autocomplete'), locationHost=input('location-autocomplete');
          if(experience&&record.location&&active()&&location&&!trim(location.value)&&!smartAutocompleteValue(locationHost)) {
            try {retained.push(await fillSmartAutocomplete(location,locationHost,{value:record.location},active));}
            catch(error) {if(error.message!=='No matching location suggestion.') throw error;}
          }
          const textFields=experience?[[find('description','spl-textarea','textarea'),record.description?.replace(/;/g,',')]]:
            [[find('major','spl-input'),record.field],[find('degree','spl-input'),record.degree]];
          for(const [node,value] of textFields) {
            if(!active()||!node||!trim(value)||trim(node.value)) continue;
            setNative(node,value);
            retained.push(()=>node.value===value&&!rejected(node,{}));
          }
          const current=find('current','spl-checkbox','input[type="checkbox"]');
          if(current&&record.current&&!current.checked&&active()) {
            if(!safeClick(current)) throw new Error('Could not mark the entry as current.');
            retained.push(()=>current.checked);
          }
          for(const [suffix,value] of [['from',record.start],['to',record.current||current?.checked?null:record.end]]) {
            const node=inside(input(kind+'-date-'+suffix)?.querySelector('spl-date-field'),['spl-date-picker','input[data-input]']);
            if(active()&&node&&value&&!trim(node.value)&&!await fillSmartMonth(node,value,active))
              throw new Error('The date picker did not accept the '+suffix+' date.');
          }
          if(!active()) break;
          if(retained.some(verify=>!verify())) throw new Error('The page did not retain an entry field.');
          const form=editor();
          if(!safeClick(button(form,kind+'-save','Save '+kind+' entry'))) throw new Error('Could not save the entry.');
          if(!await waitingFor(()=>!active()||!editor(),3000)) throw new Error('SmartRecruiters kept the entry editor open. Review its validation messages.');
          if([...section.querySelectorAll('ul[data-test="validation-summary"] > li')].some(visible))
            throw new Error('Review the section’s validation messages.');
          if(active()) results.push({id:fieldId(form),label:record[requiredKey],state:'filled'});
        } catch(error) {
          if(active()) issues.push({label:label+' · '+record[requiredKey],error:error.message});
          break;
        }
      }
    }
    return issues;
  }
  async function typeWorkableDate(node,value,active) {
    // React uses focusin to enter editing mode, including when the side panel owns window focus.
    let focused=false;
    const seen=()=>{focused=true;};
    node.addEventListener('focusin',seen,{once:true});
    node.focus({preventScroll:true});
    node.removeEventListener('focusin',seen);
    if(!focused) node.dispatchEvent(new FocusEvent('focusin',{bubbles:true,composed:true}));
    node.click();
    await nextTask();
    for(const digit of value.replace('/','')) {
      if(!active()) return;
      const keyCode=digit.charCodeAt(0);
      const keys={key:digit,code:'Digit'+digit,keyCode,which:keyCode,bubbles:true,cancelable:true,composed:true};
      node.dispatchEvent(new KeyboardEvent('keydown',keys));
      const input={data:digit,inputType:'insertText',bubbles:true,composed:true};
      if(node.dispatchEvent(new InputEvent('beforeinput',{...input,cancelable:true}))) {
        const start=node.selectionStart,end=node.selectionEnd;
        setProperty(node,node.value.slice(0,start)+digit+node.value.slice(end),'value');
        // The mask uses the selection at input time and moves it past the slash it inserts.
        node.setSelectionRange(start+1,start+1);
        node.dispatchEvent(new InputEvent('input',input));
      }
      node.dispatchEvent(new KeyboardEvent('keyup',keys));
    }
  }
  const workableDateField=id=>id==='start_date'||id==='end_date';
  const workableDateValue=value=>trim(value).replace(/^([1-9])\/(\d{4})$/,'0$1/$2');
  async function fillWorkableHistory(history,active,results) {
    const issues=[];
    for(const kind of ['experience','education']) {
      const experience=kind==='experience';
      const label=experience?'Experience':'Education';
      const required=experience?'title':'school';
      const section=()=>workableSections().find(node=>node.dataset.ui===kind);
      const editor=()=>section()?.querySelector('[data-ui="editor"]');
      // A saved card shows dt/dd pairs; its action buttons differ by layout (an options menu, or edit and delete icons).
      const saved=record=>[...section()?.querySelectorAll('[data-ui="group"]')??[]].some(card=>{
        if(!visible(card)||card.closest('[data-ui="editor"]')) return false;
        const value=key=>normalized(card.querySelector('dd[data-ui="'+key+'"]')?.textContent);
        if(value(required)!==normalized(record[required])) return false;
        return experience?!trim(record.employer)||value('company')===normalized(record.employer):
          !trim(record.degree)||value('degree')===normalized(record.degree);
      });
      for(const record of history[kind]??[]) {
        if(!active()) return issues;
        const name=trim(record[required]);
        if(!name) {
          issues.push({label,error:'Add a '+required+' to this profile entry.'});
          continue;
        }
        if(saved(record)) continue;
        if(!section()) {
          issues.push({label,error:'Workable did not show this section.'});
          break;
        }
        if([...doc.querySelectorAll(workableHistoryEditors)].some(visible)) {
          issues.push({label,error:'Finish the open Workable entry before using Autofill.'});
          return issues;
        }
        let form;
        try {
          if(!safeClick(section().querySelector('button[data-ui="add-section"]'))) throw new Error('Could not open the entry editor.');
          await waitingFor(()=>!active()||visible(editor()),2000);
          if(!active()) return issues;
          form=editor();
          if(!visible(form)) throw new Error('Could not open the entry editor.');
          const field=id=>form.querySelector('#'+id);
          const isCurrent=()=>field('current')?.getAttribute('aria-checked')==='true';
          const didNotKeep=id=>new Error('Workable did not keep the '+id.replaceAll('_',' ')+'.');
          if(experience&&record.current&&!isCurrent()&&!safeClick(field('current')))
            throw didNotKeep('current role setting');
          await nextTask();
          if(!active()) return issues;
          if(experience&&isCurrent()!==!!record.current) throw didNotKeep('current role setting');

          const values=experience?{title:name,company:trim(record.employer),summary:record.description}:
            {school:name,field_of_study:trim(record.field),degree:trim(record.degree)};
          for(const [id,value] of [['start_date',record.start],['end_date',record.current?'':record.end]]) {
            if(!value) continue;
            const date=historyMonth(value);
            if(!date) throw new Error('Enter a valid '+(id==='start_date'?'start':'end')+' month in your profile.');
            values[id]=date[2]+'/'+date[1];
          }
          const entries=Object.entries(values).filter(([,value])=>value);
          for(const [id,value] of entries) {
            if(!active()) return issues;
            const node=field(id);
            if(!visible(node)||node.disabled||node.readOnly) throw new Error('Workable did not show the '+id.replaceAll('_',' ')+' field.');
            if(workableDateField(id)) await typeWorkableDate(node,value,active);
            else {
              node.focus({preventScroll:true});
              setNative(node,value,'value',false);
            }
            if(!active()) return issues;
            commitTextInput(node);
            await nextTask();
          }
          if(!active()) return issues;
          for(const [id,value] of entries) {
            const actual=field(id)?.value;
            if((workableDateField(id)?workableDateValue(actual):trim(actual))!==trim(value)) throw didNotKeep(id);
          }
          if(experience&&isCurrent()!==!!record.current) throw didNotKeep('current role setting');
          if(record.current&&trim(field('end_date')?.value)) throw didNotKeep('end_date');
          if(!safeClick(form.querySelector('button[data-ui="save-section"]'))) throw new Error('Could not save the entry.');
          const validation=()=>{
            const alert=[...form.querySelectorAll('[role="alert"],[data-ui="error"],.field-error')].find(node=>visible(node)&&trim(node.textContent));
            const invalid=form.querySelector('[aria-invalid="true"],input:invalid,textarea:invalid');
            const detail=invalid?.getAttribute('aria-describedby')?.split(/\s+/).map(id=>doc.getElementById(id)).find(node=>visible(node)&&trim(node.textContent));
            const message=trim(alert?.textContent||detail?.textContent);
            if(message||!invalid) return message;
            const name=(invalid.id||invalid.name||nativeLabel(invalid)).replaceAll('_',' ');
            return trim((name?'Workable rejected the '+name+'.':'Workable rejected the entry.')+' '+(invalid.validationMessage||''));
          };
          await waitingFor(()=>!active()||!visible(editor())&&saved(record)||validation(),2500);
          if(!active()) return issues;
          if(visible(editor())||!saved(record)) throw new Error(validation()||'Workable did not save the entry.');
          results.push({id:fieldId(form),label:name,state:'filled'});
        } catch(error) {
          if(!active()) return issues;
          issues.push({label:label+' · '+name,error:error.message});
          if(form?.isConnected&&visible(form)) {
            safeClick(form.querySelector('button[data-ui="cancel-section"]'));
            await waitingFor(()=>!active()||!form.isConnected||!visible(form));
          }
        }
      }
    }
    return issues;
  }
  function setSmartField(node,row,entry,active) {
    if(row.type==='combobox') {
      const autocomplete=composedClosest(node,'spl-autocomplete');
      if(autocomplete) return fillSmartAutocomplete(node,autocomplete,entry,active);
      const country=smartPhoneSelect(node);
      if(country&&node.tagName==='BUTTON') return fillSmartPhoneCountry(node,country,entry,active);
    }
    if(row.type==='tel'&&composedClosest(node,'spl-phone-field')) {
      setNative(node,inputFormat(node,row,entry.value));
      return ()=>!!phoneDigits(entry.value)&&phoneDigits(node.value)===phoneDigits(entry.value);
    }
  }
  async function fill(message) {
    if (busy) throw new Error('Another fill operation is in progress.');
    const state = blockers();
    if (state.challenge || state.login || state.registration) throw new Error('Open the application form before filling.');
    if (!currentForm(message)) throw new Error('The form changed. Scan the page again.');
    busy=true;
    cancelled=false;
    const start = performance.now();
    const results=[], kept=new Map(), handledDates=new Set();
    const scope=fillScope();
    const active=()=>!cancelled&&currentForm(message)&&!hasChallenge()&&
      ![...doc.querySelectorAll('input[type="password"],input[autocomplete="one-time-code"]')].some(visible);
    const canWrite=(handle,entry)=>{
      if(!entry||!handle?.node?.isConnected) return false;
      const {node,row}=handle, {authority}=entry;
      if(node.matches(':disabled,[aria-disabled=true],[readonly]')||row.disabled||edited.has(node)||row.type==='password') return false;
      if(['agreement','verified'].includes(authority)&&applicationAttestation(row)) return true;
      if(row.critical&&authority!=='verified') return false;
      if(authority==='profile'&&todayValue(row)===entry.value) return true;
      if(oracleEvaluationConsent(row)) return authority==='verified';
      if(workdayConsent(row)) return authority==='verified'||authority==='agreement'&&privacyAgreement(row.label);
      return !row.consent||['messaging','agreement'].includes(authority)||authority==='verified'&&notificationPreference(row);
    };
    try {
      const lever=providerOf()==='lever';
      const addressOrder=['country','address1','postal','city','region','county'];
      const priority=entry=>{
        const row=fields.get(entry.id)?.row??{};
        const key=fieldKey(row);
        if(row.oracleAddress&&addressOrder.includes(key)) return addressOrder.indexOf(key)-addressOrder.length-1;
        // Lever parses a selected resume and may populate the location after the upload starts.
        return lever&&key==='currentLocation'?2:entry.file?1:['country','phoneCountry','phoneType'].includes(key)?-1:0;
      };
      const historyStep=providerOf()==='workday'&&normalized(getStep())==='my experience';
      const plan=(historyStep?[...message.plan]:message.plan.slice(0,200)).sort((a,b)=>priority(a)-priority(b));
      const byId=new Map(plan.map(entry=>[entry.id,entry]));
      const liveField=(node,date)=>date?workdayDateSegment(liveWorkdayDate(date),node.dataset.automationId):liveControl(node);
      const remember=(node,row,entry,verify,date=null)=>{
        const live=verify.control?.()??liveField(node,date);
        if(entry&&live&&fillScope()===scope&&!edited.has(live)&&row.type!=='file'&&row.type!=='skill-picker') {
          ownership.remember(live.getRootNode(),scope,row,ownedValue(live,row),entry);
        }
        kept.set(row.id,{verify,node,date,row,entry});
      };
      const dateParts=new Map();
      for(const {id} of plan) {
        const part=fields.get(id);
        if(!part?.date) continue;
        if(!dateParts.has(part.date)) dateParts.set(part.date,new Map());
        dateParts.get(part.date).set(part.node.dataset.automationId,part);
      }
      for (const entry of plan) {
        if (!active()) break;
        let handle = fields.get(entry.id);
        const originalDate=handle?.date;
        if(originalDate) {
          const date=liveWorkdayDate(originalDate);
          const node=workdayDateSegment(date,handle.node.dataset.automationId);
          if(node) handle={...handle,date,node};
        } else if(handle?.row.oracleResume) {
          handle={...handle,node:oracleResumeInput(doc)};
        } else if(handle&&!handle.node.isConnected) {
          const {row}=handle;
          const node=row.oraclePills?findOraclePills(doc,row.label)?.querySelector(ORACLE_PILL):liveControl(handle.node);
          if(node&&visible(node)&&!handle.date&&(row.oraclePills||cleanLabel(nativeLabel(node))===row.label)) handle={...handle,node};
        }
        if (!canWrite(handle,entry)) continue;
        const {node,row,date} = handle;
        if(entry.requiresYes) {
          const prior=fields.get(entry.requiresYes), control=prior&&liveControl(prior.node);
          if(!control||!kept.has(prior.row.id)&&!prior.row.meshJobOwned||rejected(control,prior.row)||
            pickBinaryOption([readValue(control,prior.row.type)],'Yes')<0) continue;
        }
        if(lever&&entry.place&&plan.some(item=>item.file)) {
          await settle();
          if(!active()||!canWrite(handle,entry)) continue;
        }
        if(date) {
          if(handledDates.has(originalDate)) continue;
          handledDates.add(originalDate);
          const invalid=workdayDateError(date);
          const parts=[...date.querySelectorAll(WORKDAY_DATE_INPUT)].filter(visible).map(node=>{
            const part=dateParts.get(originalDate)?.get(node.dataset.automationId);
            const proposed=part&&byId.get(part.row.id);
            const owned=part&&ownedFill(node,part.row);
            return {node,row:part?.row,entry:part&&canWrite({...part,node},proposed)&&(!trim(node.value)||invalid||
              refreshOwnedFill(owned,proposed,false))?proposed:null,keep:invalid&&!owned&&/^\d{1,4}$/.test(trim(node.value))};
          });
          try {
            const verify=await fillWorkdayDate(date,parts,active);
            for(const part of parts.filter(part=>part.entry)) {
              remember(part.node,part.row,part.keep?null:part.entry,verify,date);
              results.push({id:part.row.id,label:part.row.label,state:'filled'});
            }
          } catch(error) {
            results.push({id:row.id,fieldIds:parts.filter(part=>part.entry).map(part=>part.row.id),
              label:row.label.replace(/\s+(?:Month|Day|Year)$/,''),state:'failed',error:error.message});
          }
          continue;
        }
        const existing=(row.workdayUpload?uploaded(uploadSection(node)?.box):valueExists(node,row.type))||
          row.type==='file'&&(providerOf()==='greenhouse'||genericUploads.has(node))&&node.files?.length||reactSelectControl(node)&&trim(node.value);
        const owned=ownedFill(node,row);
        if (row.type!=='skill-picker'&&existing&&(!row.smartPhone||owned)&&!refreshOwnedFill(owned,entry,rejected(node,row))&&
          !(row.preset&&pagePreset(node)&&!owned)&&
          !(row.workday&&rejected(node,row)&&sameWorkdayText(node,row,entry.value))) {
          results.push({id:row.id,label:row.label,state:row.workday&&rejected(node,row)?'failed':'preserved',
            error:row.workday&&rejected(node,row)?'Review the existing value on the page.':undefined});continue;
        }
        const promptTrace=message.tracePrompts&&(row.type==='prompt'||row.type==='skill-picker'||row.workday&&node.matches(WORKDAY_LIST))?[]:undefined;
        const skillAttempt=row.type==='skill-picker'?{searched:false}:undefined;
        try {
          const smart=smartOneClick()&&setSmartField(node,row,entry,active);
          const verify = await (smart||setField(node,row,entry,active,promptTrace,skillAttempt));
          if(verify.attachmentOutcome) {
            remember(node,row,entry,verify);
            results.push({id:row.id,label:row.label});
            continue;
          }
          if(row.oracleAddress&&row.type==='combobox'&&verify()) await settle(150,800);
          await Promise.resolve();
          const retained=verify();
          const live=verify.control?.()??liveControl(node)??node;
          const passing=retained&&(verify.greenhouseAttachment||row.oracle&&row.type==='file'&&verify.live||!rejected(live,row));
          if(retained||verify.retry) remember(node,row,entry,verify);
          results.push({id:row.id,label:row.label,state:passing?'filled':'failed',file:passing?entry.file?.name:undefined,fallback:passing&&!!(verify.fallback||verify.sourceFallback)||undefined,
            sourceFallback:passing&&verify.sourceFallback||undefined,
            promptTrace,...skillAttempt,materialText:passing&&entry.authority==='reviewed'&&row.type==='textarea',error:passing?undefined:'The page did not retain or accept the value.'});
        } catch(error) {results.push({id:row.id,label:row.label,state:'failed',error:error.message,promptTrace,...skillAttempt});}
      }
      // A value the page's framework rejects is undone on its next render, so every fill is read again after one.
      await new Promise(resolve=>setTimeout(resolve,30));
      await settle();
      for (const row of results) {
        const fill=kept.get(row.id);
        if (!fill) continue;
        if(fill.verify.attachmentOutcome) {
          Object.assign(row,fill.verify.attachmentOutcome());
          continue;
        }
        if(fill.verify.retry&&!fill.verify()) await fill.verify.retry().catch(()=>{});
        const live=fill.verify.control?.()??liveField(fill.node,fill.date);
        if(fill.verify.greenhouseAttachment&&fill.verify()) continue;
        if((fill.row.oracle||fill.row.workdayUpload)&&fill.row.type==='file'&&fill.verify.live&&fill.verify()) continue;
        if(live&&(fill.date||fill.verify.live||live===fill.node)&&fill.verify()) {
          remember(live,fill.row,fill.entry,fill.verify,fill.date);
          if(!rejected(live,fill.row)) {
            if(fill.verify.retry) Object.assign(row,{state:'filled',error:undefined});
            continue;
          }
        }
        Object.assign(row,{state:'failed',file:undefined,fallback:undefined,sourceFallback:undefined,materialText:false,error:'The page did not retain or accept the value.'});
      }
      const entered=message.tracePrompts&&new Map(plan.map(entry=>[entry.id,entry.file?.name??kept.get(entry.id)?.verify.expected??entry.value]));
      let historyIssues;
      if(message.history&&active()) {
        if(smartOneClick()) historyIssues=await fillSmartHistory(message.history,active,results);
        else if(workableApplication(expectedUrl())) historyIssues=await fillWorkableHistory(message.history,active,results);
      }
      const parsed = scan();
      const checks=entered&&providerOf()==='workday'?parsed.map(row=>{
        const {node,date}=fields.get(row.id);
        const validation=workdayValidation(date??node);
        const planned=entered.has(row.id)?row.id:plan.find(({id})=>{
          const previous=kept.get(id);
          return previous?.verify.control?.()===node||previous?.date&&liveField(previous.node,previous.date)===node;
        })?.id;
        const upload=row.workdayUpload&&uploadSection(node);
        const value=upload?workdayFiles(upload.box).join('; '):
          readValue(node,row.type);
        return {id:row.id,label:row.label,ourValue:entered.get(planned),value,errorText:validation.errorText,ariaInvalid:validation.ariaInvalid};
      }):undefined;
      if(checks) for(const result of results) {
        const completed=kept.get(result.id);
        if(!completed?.verify.fileList||checks.some(check=>check.ourValue===result.file)) continue;
        checks.push({id:result.id,label:result.label,ourValue:result.file,value:completed.verify.fileList(),
          ...workdayValidation(completed.verify.control()??completed.node)});
      }
      if(providerOf()==='workday') {
        const failed=new Set(results.filter(row=>row.state==='failed').flatMap(row=>row.fieldIds??[row.id]));
        for(const row of parsed) if(failed.has(row.id)) row.filled=false;
      }
      const unresolved = parsed.filter(row=>row.required&&!row.disabled&&!row.filled);
      return {results,fields:parsed,unresolved,checks,historyIssues,errors:validationErrors().length,duration:performance.now()-start,cancelled:cancelled||!currentForm(message),challenge:hasChallenge()};
    } finally {busy=false;}
  }
  async function suggestionOptions(message) {
    if(busy||!currentForm(message)||blockers().challenge||blockers().login) throw new Error('Scan the current application again.');
    busy=true;
    cancelled=false;
    try {
      const rows=[];
      for(const id of (message.ids??[]).slice(0,25)) {
        if(cancelled||!currentForm(message)||hasChallenge()) break;
        const handle=fields.get(id);
        if(!handle?.node.isConnected) continue;
        const {node,row}=handle;
        if(row.critical||row.consent||row.disabled||row.multiple||valueExists(node,row.type)||
          !['text','textarea','search','url','number','select','radio','combobox'].includes(row.type)) continue;
        let options=row.options;
        if(row.type==='combobox'&&!options.length&&!trim(node.value)) {
          const opened=visible(comboPopup(node));
          if(!opened&&!await openCombo(node)) continue;
          const choices=await waitingFor(()=>comboOptions(node).length?comboOptions(node):null,1100);
          options=(choices??[]).map(option=>trim(option.textContent)).filter(Boolean);
          if(!opened&&visible(comboPopup(node))) {
            node.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
            node.blur();
          }
        }
        if(['select','radio','combobox'].includes(row.type)&&!options.length) continue;
        rows.push({id,label:row.label,type:row.type,options});
      }
      return rows;
    } finally {busy=false;}
  }
  function sameSchoolProgram(controls,records,candidates) {
    const degree=controls.find(({row})=>workdayDegreeField(row));
    const shown=degreeChoice(degree?readValue(degree.node,degree.row.type):'');
    const broad=/^(?:associate|bachelor|master|doctor)$/;
    const years=controls.flatMap(({row,node})=>{
      const key=experienceDateKey(fieldQuestion(row.label));
      const year=/^(\d{4})(?:-\d{2}(?:-\d{2})?)?$/.exec(readValue(node,row.type))?.[1];
      return key&&year?[[key,year]]:[];
    });
    return candidates.filter(index=>{
      const saved=degreeChoice(records[index].degree);
      const comparable=shown&&shown!=='other'&&saved&&saved!=='other'&&
        !(degreeSearch(shown)===degreeSearch(saved)&&(broad.test(shown)||broad.test(saved)));
      const dates=years.filter(([key])=>/^\d{4}/.test(records[index][key]??''));
      if(comparable&&shown!==saved || dates.some(([key,year])=>records[index][key].slice(0,4)!==year)) return false;
      return !!(comparable||dates.length);
    });
  }
  async function prepareRows(message) {
    if (busy || !currentForm(message) || providerOf()!=='workday' || normalized(getStep())!=='my experience' || blockers().challenge) throw new Error('Experience rows must be edited on the current Workday experience step.');
    busy=true;
    cancelled=false;
    try {
      const issues=[], assignments={};
      const active=()=>!cancelled&&currentForm(message)&&!hasChallenge();
      for (const [kind,definition] of Object.entries(WORKDAY_SECTIONS)) {
        const {label,identity,link}=definition;
        const records=message.history[kind]??[];
        if (!records.length||!active()) continue;
        const root=()=>{const screen=first(WORKDAY_EXPERIENCE);return visible(screen)?screen:doc;};
        const section=()=>link?linkSections(root()).find(section=>linkSectionKind(section)===kind):
          workdayHistorySection(root(),definition);
        const report=error=>issues.push({label,error});
        // Workday renders the experience sections after the step heading; Autofill can start in between.
        if (!section()&&!link) await waitingFor(()=>!active()||section(),5000);
        if (!active()) break;
        if (!section()) {
          if(!link) report('Workday did not show this section.');
          continue;
        }
        const rows=()=>{
          const found=new Map();
          const container=section();
          for (const row of scan()) {
            if(row.group?.kind!==kind || link&&workdayLinkKey(row)!==kind) continue;
            const node=fields.get(row.id).node;
            if(!container?.contains(node)) continue;
            const index=row.group.index;
            if(!found.has(index)) found.set(index,[]);
            found.get(index).push({row,node});
          }
          return found;
        };
        let visibleRows=rows();
        const available=new Set(records.keys());
        const matched=assignments[kind]={};
        const blanks=[];
        let ambiguous=false;
        for (const [index,controls] of visibleRows) {
          const populated=controls.filter(({row})=>row.filled);
          if (!populated.length) {blanks.push(index);continue;}
          // Match populated entries before assigning blank rows. Workday may have imported them in another order.
          const values=identity?.map(([key,pattern])=>{
            const field=populated.find(({row})=>pattern.test(fieldQuestion(row.label)));
            return [key,field?normalized(readValue(field.node,field.row.type)):''];
          });
          const website=link?httpUrl(populated[0].node.value)?.href:null;
          let candidates=[...available].filter(i=>values
            ? values.some(([,value])=>value)&&values.every(([key,value])=>!value||value===normalized(records[i][key]))
            : website===records[i]);
          if(kind==='education'&&candidates.length>1) candidates=sameSchoolProgram(populated,records,candidates);
          // Workday may keep the degree or study when a required school lookup fails.
          if(kind==='education'&&records.length===1&&visibleRows.size===1&&!values[0][1]&&records[0].school&&
            controls.some(({row})=>identity[0][1].test(fieldQuestion(row.label))&&!row.edited)&&
            populated.every(({row,node})=>{
              const shown=[readValue(node,row.type)];
              return workdayStudyField(row)?!!records[0].field&&pickWorkdayStudy(shown,records[0].field)===0:
                workdayDegreeField(row)&&!!records[0].degree&&pickWorkdayDegree(shown,records[0].degree,false)===0;
            })) candidates=[0];
          if (candidates.length===1&&available.has(candidates[0])) {
            matched[index]=candidates[0];
            available.delete(candidates[0]);
          } else if (!link) ambiguous=true;
        }
        if (ambiguous&&available.size) {report('Check the existing rows before adding or filling more entries.');continue;}
        for (const index of blanks) {
          if (!available.size) break;
          const profileIndex=available.values().next().value;
          matched[index]=profileIndex;
          available.delete(profileIndex);
        }
        for (const profileIndex of available) {
          if (!active()) break;
          const buttons=[...section()?.querySelectorAll('button,[role="button"]')??[]].filter(button=>visible(button)&&
            /^add(?: another)?(?: (?:work (?:experience|history)|experience|education|job|website|linkedin(?: profile)?))?$/i.test(trim(button.getAttribute('aria-label')||button.textContent)));
          const another=buttons.filter(button=>/^add another\b/i.test(trim(button.getAttribute('aria-label')||button.textContent)));
          const button=another.length===1?another[0]:buttons.length===1?buttons[0]:null;
          if (!button||!safeClick(button)) {
            report('Workday did not show an available Add button.');break;
          }
          const next=await waitingFor(()=>{
            if(!active()) return true;
            const updated=rows();
            return updated.size>visibleRows.size?updated:null;
          },1800);
          if (!active()) break;
          const newRows=[...next?.keys()??[]].filter(index=>!visibleRows.has(index));
          if (newRows.length!==1) {report('Workday did not open a fillable row.');break;}
          matched[newRows[0]]=profileIndex;
          visibleRows=next;
        }
      }
      return {fields:scan(),assignments,issues,cancelled:cancelled||!currentForm(message),challenge:hasChallenge()};
    } finally {busy=false;}
  }
  function fillRegistration(message) {
    if (busy || message.url!==expectedUrl() || message.revision!==revision || !blockers().registration || blockers().challenge ||
      location.protocol!=='https:' || !/^(?:ashby|greenhouse|lever|workday|smartrecruiters|workable)$/.test(providerOf())) throw new Error('Open a verified registration form before filling sign-up details.');
    const passwords=[...doc.querySelectorAll('input[type=password]')].filter(visible);
    const form=passwords[0]?.form;
    if(passwords.length>2||passwords.some(node=>node.form!==form)) throw new Error('Fill this registration form manually.');
    const emails=visibleFields().filter(node=>node instanceof HTMLInputElement&&(!form||node.form===form)&&
      registrationEmailField({type:node.type,label:nativeLabel(node),name:node.name,autocomplete:node.autocomplete}));
    if(emails.length>2) throw new Error('Fill this registration form manually.');
    const {email,value}=message;
    if(email&&value&&emails.some(node=>node.value&&node.value.toLowerCase()!==email.toLowerCase())) {
      throw new Error('The registration form has a different email. Review it before filling the saved password.');
    }
    const writable=node=>!node.value&&!node.matches(':disabled,[aria-disabled="true"],[readonly]');
    let count=0;
    for(const node of emails) {
      if(email&&writable(node)) {setNative(node,email);if(node.value===email) count++;}
    }
    // New-password and confirmation fields only; never a login field.
    if(value&&passwords.every(node=>/^(?:new-password)?$/.test(node.autocomplete)&&/\bpassword\b/i.test(nativeLabel(node)))) {
      for(const node of passwords) {
        if(!writable(node)) continue;
        setNative(node,value);
        if(node.value===value) count++;
      }
    }
    return {count};
  }
  function send(payload,page=expectedUrl()) {
    if(window!==window.top&&!comeetPosting(page)?.application) return;
    return chrome.runtime.sendMessage({...payload,page}).catch(()=>{});
  }
  function inspectReceipt() {
    const page=expectedUrl(), proof=receipt();
    // Amazon's portal names the submitted job on its own success page, with or without a tracked submit click.
    if (amazonSubmitted(page) && lastReceipt!==page && /\bthank you for your application\b/i.test(doc.title+' '+(doc.body?.innerText??'').slice(0,4000))) {
      lastReceipt=page;
      void send({type:'page:amazon-submitted'},page);
    }
    if (proof && lastReceipt!==page+' '+proof.signature) {
      lastReceipt=page+' '+proof.signature;
      void Promise.resolve(pendingIntent).then(()=>send({type:'page:receipt',proof},page));
    }
  }
  function afterChange() {
    clearTimeout(receiptTimer);
    receiptTimer=setTimeout(inspectReceipt,240);
  }
  let lastIntentAt=0;
  function recordIntent(node) {
    if(amazonPosting(expectedUrl())?.application===false) return;
    const label = normalized(node?.innerText || node?.value);
    if (!/^(?:submit(?: my| your| the)? application|submit|apply)$/.test(label) || Date.now()-lastIntentAt<150) return;
    lastIntentAt=Date.now();
    intent=true;
    const job=readJob();
    pendingIntent=send({type:'page:intent',job:{url:job.url,provider:job.provider,title:job.title,company:job.company,requisition:job.requisition,location:job.location,referrer:job.referrer},
      ...submissionSnapshot()});
    afterChange();
  }
  doc.addEventListener('submit',event=>{if(event.isTrusted)recordIntent(event.submitter);},true);
  doc.addEventListener('click',event=>{
    if (!event.isTrusted || providerOf()==='generic') return;
    const button=event.target.closest?.('button,[role="button"],input[type="submit"]');
    if (button&&(/^submit(?: my| your| the)? application$/.test(normalized(button.innerText||button.value))||
      providerOf()==='workday'&&(/^(?:bottom-navigation-next-button|submitButton)$/.test(button.dataset.automationId??'')||
        /^review(?: (?:and|&) submit)?$/i.test(getStep()))&&normalized(button.innerText||button.value)==='submit')) recordIntent(button);
  },true);
  const observer = new MutationObserver(afterChange);
  observer.observe(doc.documentElement,{subtree:true,childList:true,attributes:true,
    attributeFilter:['data-automation-id','data-testid','aria-hidden',...(providerOf()==='comeet'?['class','hidden']:[])]});
  afterChange();

  const views=new Set();
  let viewTimer, lastView, shadowTimer;
  const observedRoots=new Set();
  function viewStamp() {
    const heading=first('[data-automation-id="jobPostingHeader"]','main h1','h1','h2');
    const workday=providerOf()==='workday';
    const controls=visibleFields().slice(0,200).map(node=>{
      const date=workday?workdayDate(node):null;
      const components=smartOneClick()?smartFieldNodes(node):[];
      return [fieldId(node),nativeLabel(node),node.required,components.map(node=>[node.matches(COMPONENT_REQUIRED),node.matches(COMPONENT_DISABLED)]),
      node.matches(':disabled,[aria-disabled=true],[readonly]'),node.checked,node.getAttribute('aria-checked'),node.getAttribute('aria-pressed'),
      workday&&node.matches(WORKDAY_LIST)?trim(node.textContent):reactMultiSelect(node)?reactMultiValues(node):
        trim(reactSelectValue(node)?.textContent)||(node.value?true:!!node.files?.length)||
        smartOneClick()&&node.type==='file'&&smartResumeFiles(smartResumeDropzone(node)).join('\n'),
      node.isContentEditable&&!!trim(node.textContent),
      node.type,node.getAttribute('aria-required'),node.getAttribute('autocomplete'),
      node.tagName==='SELECT'&&optionsOf(node,'select').slice(0,180),workday&&workdayValidation(date??node).invalid];
    });
    return JSON.stringify([expectedUrl(),doc.title,trim(heading?.textContent),getStep(),blockers(),receipt(),embeddedForm(),
      !!first('script[type="application/ld+json"],[data-automation-id="jobPostingDescription"]'),workableSections().length,controls]);
  }
  function scheduleView() {
    if(busy&&providerOf()==='workday'&&getStep()!==inspectedStep) cancelled=true;
    if(!views.size||viewTimer) return;
    viewTimer=setTimeout(()=>{
      viewTimer=null;
      if(!views.size) return;
      if(providerOf()==='smartrecruiters') observeForm();
      const next=viewStamp();
      if(next===lastView) return;
      lastView=next;
      for(const port of views) port.postMessage({type:'page:changed'});
    },90);
  }
  const viewObserver=new MutationObserver(scheduleView);
  function observeForm() {
    let added=false;
    for(const root of applicationRoots()) {
      if(observedRoots.has(root)) continue;
      observedRoots.add(root);
      added=true;
      viewObserver.observe(root===doc?doc.documentElement:root,{subtree:true,childList:true,characterData:true,attributes:true,
        attributeFilter:['class','style','hidden','inert','aria-hidden','aria-required','aria-disabled','aria-invalid','aria-label','aria-checked','aria-pressed',
          'required','disabled','readonly','data-automation-id','data-testid','value','src','aria-labelledby','name','type','label']});
    }
    return added;
  }
  chrome.runtime.onConnect.addListener(port=>{
    if(port.name!=='meshjob:watch' || port.sender?.id!==chrome.runtime.id ||
      port.sender?.url?.split(/[?#]/,1)[0]!==chrome.runtime.getURL('panel.html')) return;
    views.add(port);
    observeForm();
    // A component can attach its shadow root after discovery without a DOM mutation on its host.
    if(providerOf()==='smartrecruiters'&&!shadowTimer) {
      shadowTimer=setInterval(()=>{if(smartOneClick()&&observeForm()) scheduleView();},500);
    }
    scheduleView();
    port.onDisconnect.addListener(()=>{
      views.delete(port);
      if(!views.size) {
        viewObserver.disconnect();
        observedRoots.clear();
        clearInterval(shadowTimer);
        shadowTimer=null;
      }
    });
  });
  doc.addEventListener('load',event=>{
    if(event.target instanceof HTMLIFrameElement && embeddedApplication(event.target.src,expectedUrl())) {
      lastView=null;
      scheduleView();
    }
  },true);
  function onEdit(event) {
    if(event.isTrusted&&(!busy||event instanceof InputEvent||event.type==='click')) {
      const target=event.composedPath()[0];
      const phone=event.type==='click'&&smartOneClick()&&target instanceof Element&&
        composedClosest(target,'spl-select-option')&&smartPhoneSelect(target)?.shadowRoot?.querySelector('button[role="combobox"]');
      const node=phone||(event.type==='click'?target.closest?.('input[type=radio],input[type=checkbox],[role=radio],[role=checkbox],'+YES_NO+' > button'):target);
      if(node instanceof Element&&node.matches(selector)) {
        edited.add(node);
        if(node.type==='file') genericUploads.delete(node);
        for(const {node:control,row} of fields.values()) {
          const live=liveControl(control);
          if(live&&(live===node||row.type==='radio'&&radioNodes(live).includes(node)||
            row.type==='checkboxes'&&checkboxNodes(live)?.includes(node))) {
            edited.add(live);
            ownership.forget(live.getRootNode(),fillScope(),row);
          }
        }
        if(busy) cancelled=true;
      }
    }
    scheduleView();
  }
  doc.addEventListener('input',onEdit,true);
  doc.addEventListener('change',onEdit,true);
  doc.addEventListener('click',onEdit,true);
  win.addEventListener('pageshow',scheduleView);
  win.addEventListener('popstate',scheduleView);
  win.addEventListener('hashchange',scheduleView);
  win.navigation?.addEventListener('currententrychange',scheduleView);
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if (sender.id!==chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('')) || !message?.type?.startsWith('form:')) return false;
    const handle = async ()=>{
      if (message.type==='form:embedded') {
        const embedded=embeddedForm();
        return {embedded,challenge:hasChallenge(),job:window===window.top&&embedded?.provider==='comeet'?readJob():null};
      }
      if (message.type==='form:inspect') {
        const rows=scan();
        const page=expectedUrl(), step=getStep();
        inspectedStep=step;
        const context=JSON.stringify([page,step,rows.map(row=>[row.id,row.label,row.type,row.required,row.disabled,row.critical,row.consent])]);
        if(context!==formContext) {formContext=context;revision=crypto.randomUUID();}
        if(message.watch) lastView=viewStamp();
        return {job:window===window.top?readJob(rows):null,page,revision,fields:rows,step,
          inlineHistory:(smartOneClick()?smartSections():workableSections()).length>0||undefined,
          ...blockers(),intent,receipt:receipt(),embedded:embeddedForm()};
      }
      if (message.type==='form:fill') return fill(message);
      if (message.type==='form:suggestion-options') return suggestionOptions(message);
      if (message.type==='form:focus') return focusField(message.id);
      if (message.type==='form:rows') return prepareRows(message);
      if (message.type==='form:registration') return fillRegistration(message);
      if (message.type==='form:cancel') {cancelled=true;return true;}
      throw new Error('Unknown form operation.');
    };
    void handle().then(value=>respond({ok:true,value}),error=>respond({ok:false,error:error.message}));
    return true;
  });
})();
