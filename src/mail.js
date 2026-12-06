import { claim, db, guarded, release, settings } from './db.js';
import { junkTitle, recoverApplicationDetails, withoutMailLinks } from './application-details.js';
import { hash, httpUrl, normalized, nowISO, trim } from './domain.js';
import { appendEvent, isAtsHost, platformPosting, recordEvent, saveApplication } from './tracker.js';

// Read-only: MeshJob never changes the mailbox (spec 7).
export const MAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const MAIL_CHECK_MINUTES = 5;
const MAIL_ID = /^[a-z\d_-]{1,150}$/i;
const INVITES = ['assessment','interview','offer'];
const allowed = {
  assessment:[/\b(?:online|technical|coding|skills|take home|pre employment|timed|(?:numerical|verbal|logical) reasoning) (?:assessment|test|challenge|exercise)\b/,/\b(?:hackerrank|codesignal|codility|testgorilla|criteria corp)\b/,/\bassessment (?:invitation|invite|due|deadline|link)\b/,/\b(?:assessment exercise|technical screen.{0,90}complete the exercise)\b/],
  interview:[/\b(?:invitation to interview|interview slots|speak with the hiring manager)\b/,/\b(?:schedule|book|arrange|confirm|reschedule) (?:your |an? |the )?(?:interview|screen|call|meeting)\b/,/\b(?:interview|phone screen|panel interview) (?:invite|invitation|availability|scheduling|confirmation|request)\b/,
    // A bare "interview with" can describe coaching. Headings, named rounds and scheduling are stronger evidence.
    /^interview (?:with|for)\b/,/\b(?:(?:phone|video|technical|virtual|onsite|final|first|initial|panel) interview|phone screen) (?:with|for)\b/,
    /\bset up an? interview\b/,
    /\b(?:invite|invited|like|love|pleased) (?:you |to )*(?:to |for )?(?:an? )?(?:(?:phone|video|technical|virtual|onsite|final|first|initial|30 minute) )?interview\b/,
    /\b(?:availability for (?:your )?(?:upcoming )?interviews?|available for (?:an? )?(?:phone |video )?interview|requested your availability|book (?:your )?(?:onsite|interview) (?:slot|time)|choose (?:your )?interview times)\b/,
    /\b(?:meet|speak with) .{1,75} for (?:an? )?(?:first round |next round |phone |video )?interview\b|\b(?:pick|choose|select) (?:an? |your )?(?:time|slot) for (?:an? |your |the )?interview\b/],
  offer:[/\b(?:the role is yours|approved your appointment)\b/,/\b(?:offer letter|job offer|offer of employment|employment offer|extend (?:an |you an )?offer|your offer from|offer you (?:the|a) (?:role|position)(?: of| as| at))\b/],
  rejection:[/\b(?:chose|selected|hired|appointed) (?:another|a different) (?:applicant|candidate)\b/,/\b(?:not (?:be )?(?:moving|move) forward|(?:unable to|cannot|can t) (?:move forward|proceed)|not selected|(?:position|opening|role) (?:has been|was) filled)\b/,
    /\b(?:selected|chosen|chose|(?:go|going|gone) with|decided on|hired|mov(?:e|ing) forward with|proceed(?:ing)? with|pursu(?:e|ing)|offered the role to)(?: (?:several|some|multiple|many|more|a few))? other (?:candidates|applicants)\b/,
    // "won't move forward", "will not be progressing", "decided not to proceed", "no longer under consideration".
    /\b(?:won t|wont|will not|decided (?:not to|against)|not be) (?:be )?(?:(?:mov(?:e|ing) (?:forward|ahead)|progress(?:ing)?|proceed(?:ing)?)\b|continu(?:e|ing) with (?:your|the) (?:application|candidacy)\b)/,
    /\b(?:no longer (?:be |being )?(?:considered|under consideration|considering your (?:application|candidacy))|not be able to (?:move forward|proceed))\b/,
    /\b(?:not (?:be )?able to|unable to|cannot|can t|will not|won t) offer (?:you )?(?:(?:an?|the|this) )?(?:position|role|interview)\b/,
    /\b(?:not (?:be )?advanc(?:e|ing) your (?:application|candidacy)|decided (?:to go in|on) a different direction|decided to (?:proceed|move forward) with (?:candidates|applicants) whose)\b/,
    /\b(?:(?:has been|was) (?:closed|cancelled|canceled) and is no longer accepting|requisition (?:has been|was) (?:cancelled|canceled|closed))\b/,
    /\bposition (?:for which you applied|you applied for)\b.{0,80}\bhas been filled\b/,
    /\bapplication (?:(?:for|to) .{1,120} )?(?:was |has been |is )?unsuccessful\b/],
  confirmation:[/\b(?:application receipt|application is in our system)\b/,/\bthank(?:s| you) for (?:taking the time to )?(?:submit(?:ting)?|send(?:ing)?|complet(?:e|ing)) (?:your|an|the) application\b/,/\b(?:application received|application (?:has been |was )?(?:successfully )?submitted|received your application|thank you for (?:your application|applying)|thanks for applying|application confirmation)\b/,
    /\bapplication (?:has been|was|is) received\b/,/\bapplication (?:for|to) .{1,200} (?:has been|was|is) received\b/,
    /\bconfirm (?:that )?(?:we (?:have )?received )?your application\b/,
    /\b(?:receipt of your application|(?:application|submission) acknowledg(?:e)?ment|your application is (?:now )?in our system)\b/],
  update:[/\b(?:review in progress|moved to (?:departmental|initial|committee) review|moved to the next round of review)\b/,/\b(?:application status|status of your application|under review|recruiting update|application update|recruitment update|still considering|your application (?:for .{1,200} )?(?:is being reviewed|has been withdrawn)|(?:search|hiring) (?:is |has been )?(?:put )?on hold)\b/]
};
// The step an earlier action asked for is done: it closes that action instead of opening another (spec 7).
const completed = /\b(?:thanks? (?:you )?for completing|you (?:have )?(?:completed|submitted) (?:the|your)|(?:assessment|test|challenge|exercise) (?:has been |was )?(?:completed|submitted|received)|received your (?:assessment|submission|test)|interview (?:is |has been )?confirmed|confirmed your interview|your (?:interview|call|meeting) (?:has been |is )?(?:scheduled|booked|confirmed))\b/;
const recruitingContext = /\b(?:applications?|candidate|candidacy|position|hiring|recruit(?:er|ing|ment)?|interview|assessment|talent|offer|role|job|calendar invitation|applicant|people team|scheduling desk|candidate portal|hiring manager|background check|i 9|onboarding documents|drug screen|reference check)\b/;
const marketing = /\b(?:career fair|talent community|new jobs for you|jobs that match|job alerts?|recommended jobs|apply with one click|hiring is heating up|upgrade|premium|coaching|webinar|register now|save your spot|unsubscribe|how to (?:handle|negotiate|prepare for))\b/;
const sentenceBreak = /[.!?\r\n]+/;
const sentenceEnd = /[.!?:]["'’”)\]]*$/;
const listItem = /^(?:[-*•]|\d+[.)])(?:\s|$)/;
const mailBoundary = /^(?:>|--|_{3,}$|on\s.+\bwrote:$|(?:from|sent|to|subject|date|mime-version|content-type|content-transfer-encoding|content-disposition|content-id):)/i;
const salutation = /^(?:(?:hi|hello|dear|hey)(?:\s+[^,!.]+)?,|(?:hi|hello|hello there|thanks|many thanks|thank you|best|best regards|kind regards|regards|sincerely|cheers)[,!]?)$/i;
const heading = /^(?:[A-Z\d][A-Z\d &/-]*|[A-Z][a-z]+(?: (?:[A-Z][a-z]+|and|for|of|the|to))+|Next steps|Action required|What happens next|Interview details):?$/;
const standaloneLine = line => mailBoundary.test(line) || salutation.test(line) ||
  line.length <= 40 && heading.test(line);
function joinWrappedLines(text) {
  const [first, ...rest] = text.split(/\r\n?|\n/);
  let previous = first.trim(), joined = previous;
  for (const part of rest) {
    const line = part.trim();
    // Some templates start a new sentence on its own line without ending the previous one with punctuation.
    const freshSentence = /[\p{L}\d]$/u.test(previous) && /^(?:I|We|You) (?:am|are|have|would|will|can)\b/.test(line);
    const join = previous && line && !sentenceEnd.test(previous) && !listItem.test(line) &&
      !standaloneLine(previous) && !standaloneLine(line) && !freshSentence;
    joined += (join ? ' ' : '\n') + line;
    previous = line;
  }
  return joined;
}
function withoutPromotions(text) {
  return text.split(/([.!?\r\n]+)/).map((part,index)=>
    index%2 || !marketing.test(normalized(part)) ? part : '').join('');
}
const requested = /\b(?:action required|deadline|due (?:date|by|on)|(?:is|are) due|please (?:reply|respond|complete|confirm|send|provide|submit|select|book|choose|share)|your availability|availability for|respond by|awaiting your|by end of day|time.sensitive|would you be available|would (?:you |\w+ at \w+ )?(?:share|send|be possible)|can you (?:email|send|share)|new task|your response by|waiting for (?:your|the corrected))\b/;
// The text a decision is read from: the message body when it was read, else the provider's short preview.
// Words an ask uses, but which every "we received your application" email also says ("we will be in touch about next
// steps", "please let us know if you have questions", "please review our privacy notice"): they ask something only
// when the email is not a confirmation (spec 7).
const hinted = /\b(?:next steps?|please (?:review|let us know))\b/;
const conditional = /\b(?:if|once|whether|in the event|should (?:you|we|your|there)|selected for|shortlisted|candidates (?:who|selected)|(?:may|might) (?:contact|invite|ask|reach)|you will receive (?:an? |the )?invitation|will (?:contact|reach out|be in touch)\b.{0,100}\bto)\b/;
const hypothetical = /\b(?:if|unless|whether|in the event|in case|should (?:you|we|your|the|there|it)|(?:may|might|could) (?:be|mean|not))\b/;
const statusDefinition = /\b(?:status|state)\b.{0,60}\b(?:means?|indicates?|refers? to)\b/;
const generalApplicants = /\b(?:candidates|applicants|applications) (?:(?:who|that) (?:(?:are|were) )?)?(?:not selected|no longer (?:considered|under consideration))\b/;
function decided(line) {
  // Contrast clauses and concessive openings can introduce a decision of their own.
  const clauses = line.replace(/^\s*even if [^,]+,\s*/i,'').split(/;\s*|,\s*(?:but|however|nevertheless)\b/i);
  return clauses.map(normalized).some(clause=>{
    const boilerplate = [statusDefinition,generalApplicants].map(pattern=>clause.search(pattern));
    return allowed.rejection.some(pattern=>{
      const found = pattern.exec(clause);
      return found && !boilerplate.some(index=>index>=0&&index<=found.index) && !hypothetical.test(clause.slice(0,found.index));
    });
  });
}
const copyOf = mail => String(mail.text ?? '').trim() || String(mail.snippet ?? '').trim();
const brandedReceipt = subject => /\b(?:we ve|we have|we) received your (?:[\p{L}\d]+ ){1,5}application$/u.test(normalized(subject));

export function classifyMail(mail) {
  const rawSubject = String(mail.subject ?? '').replaceAll('\u00a0',' ');
  const rawBody = withoutMailLinks(joinWrappedLines(copyOf(mail).replaceAll('\u00a0',' ')));
  // Employer mail can carry a promotional footer after an application update or invitation.
  const cleanSubject = withoutPromotions(rawSubject), body = withoutPromotions(rawBody);
  const filteredPromotions = cleanSubject !== rawSubject || body !== rawBody;
  const subject = normalized(cleanSubject);
  const copy = normalized(body);
  const subjectAndCopy = subject+' '+copy;
  const hits = (name,text = subjectAndCopy) => allowed[name].some(pattern=>pattern.test(text));
  const confirmation = hits('confirmation') || brandedReceipt(subject);
  // Keep paragraph context for explanations of what a rejection status would mean.
  const rejection = [cleanSubject,...body.split(/[.!?]+|\r?\n[^\S\r\n]*\r?\n/)].some(decided);
  if (/\bif you have completed the application\b/.test(copy) && /\bif you are still working on the application\b/.test(copy)) {
    return {category:'update',urgent:false,confidence:'High',conditionalStatus:true};
  }
  const contextual = recruitingContext.test(subjectAndCopy) || /recruit|talent|hiring|assessment|scheduling/i.test(mail.from ?? '');
  // A confirmation can mention possible next steps. An invitation or request must stand on its own (spec 7).
  const sentences = confirmation || rejection ? (cleanSubject+'\n'+body).split(sentenceBreak).map(normalized) : [subjectAndCopy];
  const steps = confirmation || rejection
    ? sentences.filter(line=>!conditional.test(line))
    : sentences;
  const action = steps.some(line=>requested.test(line)) || !confirmation && hinted.test(subjectAndCopy);
  const scheduling = steps.some(line=>/\b(?:select|choose) (?:a|an) (?:time|slot)|\b(?:schedule (?:changed|updated)|questionnaire is ready|calendar invitation|response by)\b/.test(line));
  const activeInvite = INVITES.filter(name=>steps.some(line=>hits(name,line)));
  const done = steps.some(line=>completed.test(line)) && !action;
  if (done && !rejection) return {category:activeInvite.length === 1 ? activeInvite[0] : 'update',urgent:false,confidence:'High',closes:true};
  if (activeInvite.length && (!rejection || action)) {
    return {category:activeInvite.length === 1 ? activeInvite[0] : 'unknown',urgent:true,confidence:activeInvite.length === 1 ? 'High' : 'Low'};
  }
  if (rejection) return {category:'rejection',urgent:false,confidence:'High'};
  if (contextual && (action || scheduling) || /\b(?:need details on your profile|next step from the coordinator)\b/.test(subject) && action) return {category:'follow-up',urgent:true,confidence:'Medium'};
  if (confirmation) {
    // Hold possible requests for Claude to distinguish from receipt boilerplate (spec 7).
    const held = sentences.some(line=>conditional.test(line) && (requested.test(line) || INVITES.some(name=>hits(name,line))));
    return {category:'confirmation',urgent:false,confidence:'High',...(held ? {held} : {})};
  }
  if (hits('update')) return {category:'update',urgent:false,confidence:'High'};
  if (!filteredPromotions && contextual && /\b(?:interview|assessment|offer|invitation|follow up|followup|applicant kit|scheduling)\b/.test(subject)) return {category:'unknown',urgent:true,confidence:'Low'};
  return {category:'unknown',urgent:false,confidence:'Low'};
}

// Message text: replies quoted below "On … wrote:" and ">" lines are someone else's earlier words, not this message.
const TEXT_LIMIT = 2000;
export function mailText(raw) {
  const kept = [];
  let previous = '';
  for (const line of String(raw ?? '').replace(/\r\n?/g,'\n').split('\n')) {
    const text = line.trim();
    if (/^-{2,}\s*original message/i.test(text) || /wrote:$/.test(text) && (/^on\s/i.test(text) || /^on\s/i.test(previous))) break;
    if (!text.startsWith('>')) kept.push(text);
    previous = text;
    if (kept.join(' ').length > TEXT_LIMIT*2) break;
  }
  // Keep paragraph breaks as well as line breaks for reading conditions and their surrounding text.
  return kept.join('\n').trim().replace(/\n{3,}/g,'\n\n').replace(/[^\S\n]+/g,' ').slice(0,TEXT_LIMIT);
}
const ENTITIES = {nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",'#39':"'"};
export function htmlText(html) {
  return String(html ?? '').slice(0,400_000)
    .replace(/<(?:style|script|head)[\s\S]*?<\/(?:style|script|head)>/gi,' ').replace(/<blockquote[\s\S]*?<\/blockquote>/gi,' ')
    .replace(/<div[^>]*class="[^"]*(?:gmail_quote|OutlookMessageHeader)[\s\S]*$/i,' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h\d)[^>]*>/gi,'\n').replace(/<[^>]+>/g,' ')
    .replace(/&(#39|[a-z]+);/gi,(entity,name)=>ENTITIES[name.toLowerCase()] ?? entity).replace(/&#(\d+);/g,(_,code)=>String.fromCodePoint(Number(code)));
}
const base64Text = data => {
  try { return new TextDecoder().decode(Uint8Array.from(atob(String(data).slice(0,400_000).replace(/-/g,'+').replace(/_/g,'/').replace(/\s+/g,'')),c=>c.charCodeAt(0))); }
  catch { return ''; }
};
// Gmail's message body: the plain part when there is one, else the HTML part as text. Used to decide, never stored.
export function gmailText(payload) {
  const parts = [];
  const walk = (part,depth) => {
    if (!part || depth>6) return;
    if (part.body?.data && /^text\/(?:plain|html)/i.test(part.mimeType ?? '')) parts.push(part);
    for (const child of part.parts ?? []) walk(child,depth+1);
  };
  walk(payload,0);
  const plain = parts.find(part=>/^text\/plain/i.test(part.mimeType)), html = parts.find(part=>/^text\/html/i.test(part.mimeType));
  return plain ? mailText(base64Text(plain.body.data)) : html ? mailText(htmlText(base64Text(html.body.data))) : '';
}

function hasPhrase(haystack, needle) {
  const fragment = normalized(needle);
  return fragment.length >= 3 && (' '+haystack+' ').includes(' '+fragment+' ');
}

// Words a title is recognised by; "Software Engineer, Media Services" may be written "Software Engineer – Media Services"
// or "Media Services Software Engineer" in a confirmation.
const TITLE_FILLER = new Set(['and','the','for','of','in','at','to','a','an','with','on','or','role','position','team','remote','hybrid','onsite']);
const titleWords = title => [...new Set(normalized(title).split(' ').filter(word=>word.length>1&&!TITLE_FILLER.has(word)))];
function titleCovered(haystack,title) {
  const words = titleWords(title), present = new Set(haystack.split(' '));
  return words.length>=2 && words.filter(word=>present.has(word)).length/words.length>=.8;
}
// A confirmation arrives within hours of submitting: an application at the same company submitted (or started)
// in the two days before it, and not yet confirmed, is the one it answers.
const CONFIRM_WINDOW = 48*3_600_000;
const PENDING_WINDOW = 30*24*3_600_000;
const SUBMISSION_MAIL = new Set(['confirmation','rejection','update',...INVITES]);
const submittedNear = (app,at) => {
  const when = Date.parse(app.appliedAt || app.createdAt);
  return Number.isFinite(when) && when>=at-CONFIRM_WINDOW && when<=at+3_600_000;
};
// Sender domains: "connect-lumora.example" names Lumora; free mailboxes, applicant tracking systems and job sites name nobody.
const FREE_MAIL = new Set(['gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','msn.com','yahoo.com','icloud.com','me.com','mac.com','aol.com',
  'proton.me','protonmail.com','qq.com','163.com','126.com','gmx.com','zoho.com','mail.com']);
const GENERIC_LABELS = new Set(['mail','email','connect','careers','career','jobs','job','talent','recruiting','recruit','recruiter','hire','hiring','team','notifications',
  'notification','notify','noreply','reply','info','people','apply','www','join','work','app','send','news','updates','hello','contact','candidates','candidate','smtp','bounce']);
export const senderDomain = from => String(from ?? '').toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})/)?.[1] ?? '';
const shared = domain => !domain || FREE_MAIL.has(domain) || [...SENDERS,...ALERT_DOMAINS].some(known=>domain===known||domain.endsWith('.'+known));
const domainWords = domain => shared(domain) ? [] : domain.split('.').slice(0,-1).flatMap(label=>label.split('-')).filter(word=>word.length>=3&&!GENERIC_LABELS.has(word));
const compact = value => normalized(value).replaceAll(' ','');
// Applications an email is about, best first. Company alone never decides between several (spec 7): it needs the
// requisition, the title (in any order), the thread, or one recent pending submission.
// senders maps a domain the user linked by hand to that company.
export function mailCandidates(mail,apps,threads = [],category = '',senders = new Map()) {
  const haystack = normalized(mail.subject+' '+withoutMailLinks(copyOf(mail)));
  const before = Date.parse(mail.at);
  const alias = senderDomain(mail.from), words = domainWords(alias);
  const tied = new Set(threads.filter(event=>mail.threadId && event.threadId===mail.threadId && event.applicationId).map(event=>event.applicationId));
  const scored = apps.filter(app=>Date.parse(app.createdAt) <= before + 5*86400000).map(app=>{
    const req = normalized(app.requisition);
    const byReq = req.length >= 4 && /\d/.test(req) && hasPhrase(haystack,req);
    const byTitle = hasPhrase(haystack,app.title);
    const nearTitle = !byTitle && titleCovered(haystack,app.title);
    const company = normalized(app.company), name = compact(app.company);
    const appHost = httpUrl(app.url)?.hostname ?? '';
    const byDomain = !!appHost && !isAtsHost(appHost) && !shared(alias) &&
      (appHost === alias || appHost.endsWith('.'+alias) || alias.endsWith('.'+appHost));
    const byEmployer = byDomain || name.length>=3 && (words.includes(name) || words.join('')===name) ||
      !!alias && senders.get(alias) === company;
    const byCompany = hasPhrase(haystack,company) || byEmployer;
    const byThread = tied.has(app.id);
    const score = byReq ? (byCompany || byTitle || byThread ? 4 : 2) : byTitle&&byCompany ? 3 : byThread ? 3 : nearTitle&&byCompany ? 2.5 : byCompany ? 1 : 0;
    return {app,score,byCompany,byTitle,nearTitle,byReq,byThread,byEmployer};
  }).filter(entry=>entry.score>0);
  if (!scored.some(entry=>entry.score>=2.5) && SUBMISSION_MAIL.has(category)) {
    const pending = scored.filter(({app,byEmployer})=>byEmployer&&app.status==='Preparing'&&app.submission==='needs_check'&&
      !app.appliedAt&&Date.parse(app.createdAt)<=before&&Date.parse(app.createdAt)>=before-PENDING_WINDOW);
    for(const entry of pending) entry.pending=true;
    if (pending.length===1) pending[0].score = 2.5;
    if (!pending.length && category==='confirmation') {
      const fresh = scored.filter(({app,byCompany,byEmployer})=>byCompany && app.submission!=='confirmed' &&
        !(byEmployer&&app.status==='Preparing'&&app.submission==='needs_check') && submittedNear(app,before));
      if (fresh.length===1) fresh[0].score = 2.5;
    }
  }
  return scored.sort((a,b)=>b.score-a.score || newer(a.app,b.app));
}
const newer = (a,b) => (b.appliedAt||b.createdAt||'').localeCompare(a.appliedAt||a.createdAt||'');
// Every application an email decides. One email may answer several applications at a company ("the Automation Engineer
// role won't move forward … the Media Services role won't either"): each must be named by its title (with the company) or
// requisition. Two applications with the same title stay undecided, and a title inside another named one is that one.
function mailMatches(mail,apps,threads = [],category = '',senders = new Map()) {
  const candidates = mailCandidates(mail,apps,threads,category,senders).filter(entry=>entry.score>=2.5);
  if (!candidates.length) return [];
  const named = candidates.filter(entry=>entry.byReq || (entry.byTitle||entry.nearTitle) && entry.byCompany);
  const distinct = named.filter(entry=>!named.some(other=>{
    const mine = normalized(entry.app.title), theirs = normalized(other.app.title);
    return theirs!==mine && (' '+theirs+' ').includes(' '+mine+' ');
  })).filter((entry,_,list)=>entry.byReq || list.filter(other=>normalized(other.app.title)===normalized(entry.app.title)).length===1);
  if (distinct.length>1) return distinct;
  if (candidates[0].score === candidates[1]?.score) return [];
  return [candidates[0]];
}
export function linkMailAll(mail,apps,threads = [],category = '',senders = new Map()) {
  return mailMatches(mail,apps,threads,category,senders).map(entry=>entry.app);
}
export function linkMail(mail,apps,threads = [],category = '',senders = new Map()) {
  return linkMailAll(mail,apps,threads,category,senders)[0] ?? null;
}
// A requisition the email itself names ("Job ID: 2999999", "Req 999", "Role Number: 200512345").
// A bare "ID" counts only in parentheses after the title, as in Amazon's "(ID: 90000140)": a candidate ID is no requisition.
const MAIL_REQUISITION = /(?:\b(?:req(?:uisition)?(?:\s*(?:id|number|no\.?))?|(?:job|role|position|posting)\s*(?:id|number|no\.?|#))|\(\s*id)\s*[:#]?\s*[a-z]{0,4}[-_]?\d[\w-]{2,}/i;
// A receipt for a job MeshJob lists but no application tracks: the employer's own application system (Amazon, Google,
// Apple) submits where the Side Panel cannot follow. The requisition, or the full title with the company, must name
// exactly one listed job; a title inside another named one is that one, and a receipt naming another requisition links none (spec 7).
export function listedJob(mail,jobs,senders = new Map()) {
  const haystack = normalized(mail.subject+' '+withoutMailLinks(copyOf(mail))), words = domainWords(senderDomain(mail.from));
  const named = new Map();
  for (const job of jobs) {
    const company = normalized(job.company);
    if (!company || !named.has(company)) named.set(company,!!company && (hasPhrase(haystack,company) || words.includes(compact(job.company)) ||
      senders.get(senderDomain(mail.from))===company));
  }
  const listed = jobs.filter(job=>named.get(normalized(job.company))).map(job=>({id:job.id,company:job.company,title:job.title,url:job.url,
    requisition:platformPosting(job.url)?.id || job.requisition || job.externalId,createdAt:job.firstSeenAt || job.postedAt || mail.at}));
  const found = mailCandidates(mail,listed,[],'',senders).filter(entry=>entry.byCompany && (entry.byReq || entry.byTitle));
  const byReq = found.filter(entry=>entry.byReq);
  // A receipt that names a requisition no listed job has is for another posting with the same title.
  if (!byReq.length && MAIL_REQUISITION.test(mail.subject+' '+withoutMailLinks(copyOf(mail)))) return null;
  const picked = (byReq.length ? byReq : found).filter((entry,_,list)=>!list.some(other=>{
    const mine = normalized(entry.app.title), theirs = normalized(other.app.title);
    return theirs!==mine && (' '+theirs+' ').includes(' '+mine+' ');
  }));
  return picked.length===1 ? jobs.find(job=>job.id===picked[0].app.id) : null;
}
// The application a receipt for an untracked listed job creates. A conditional receipt ("if you have completed the
// application") only says the user started: the application waits as Needs check. A pass shares one read of the
// untracked jobs through pool.
async function listedJobApplication(mail,conditional,senders,generation,pool = {}) {
  return guarded(generation,[db.jobs,db.applications,db.events,db.sources],async()=>{
    if (!pool.jobs) {
      const tracked = new Set((await db.applications.toArray()).map(app=>app.jobId));
      pool.jobs = (await db.jobs.toArray()).filter(job=>!tracked.has(job.id));
    }
    const job = listedJob(mail,pool.jobs,senders);
    if (!job) return null;
    pool.jobs = pool.jobs.filter(row=>row.id!==job.id);
    const {application} = await saveApplication(null,{jobId:job.id,stage:'Preparing'});
    if (conditional) await appendEvent({id:'submit-attempt:'+application.id+':'+mail.at,applicationId:application.id,kind:'needs-check',at:mail.at,url:job.url});
    return db.applications.get(application.id);
  });
}
// A confirmation that cannot be told apart between applications that are all already submitted changes nothing:
// it is kept with them, out of Email review.
const settledConfirmation = (mail,apps,category,senders) => {
  if (category!=='confirmation') return false;
  const company = mailCandidates(mail,apps,[],category,senders).filter(entry=>entry.byCompany).map(entry=>entry.app);
  return company.length>0 && company.every(app=>app.status!=='Preparing');
};

function deadlineOf(copy) {
  const match = /\b(?:by|before|due|deadline(?: is|:)?)\s+(\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d|\s+(?:UTC|GMT|PST|PDT|MST|MDT|CST|CDT|EST|EDT))?)?|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? \d{1,2}(?:,? \d{4})?(?:\s+(?:at )?\d{1,2}(?::\d\d)?\s*(?:am|pm)?\s*(?:UTC|GMT|PST|PDT|MST|MDT|CST|CDT|EST|EDT))?)/i.exec(copy);
  if (!match) return null;
  return { text:match[1],timezone:match[1].match(/(?:Z|[+-]\d\d:\d\d|UTC|GMT|[PMCE][SD]T)$/)?.[0] ?? null };
}
// When a stated deadline falls, as best it can be read; a date without a year is the next one after the email.
export function dueTime(deadline,at) {
  const text = trim(deadline?.text).replace(/\s+at\s+/i,' ').replace(/(\d)(am|pm)\b/i,'$1 $2');
  if (!text) return null;
  const sent = Date.parse(at) || Date.now();
  const withYear = /\d{4}/.test(text) ? text : text.replace(/^([a-z]+\.? \d{1,2})/i,'$1, '+new Date(sent).getFullYear());
  let time = Date.parse(withYear);
  if (!Number.isFinite(time)) time = Date.parse(withYear.replace(/\s+(?:[A-Z]{2,4}|Z)$/,''));
  if (!Number.isFinite(time)) return null;
  if (!/\d{4}/.test(text) && time < sent-86400000) time = new Date(new Date(time).setFullYear(new Date(time).getFullYear()+1)).getTime();
  return time;
}
// One reminder after the first alert: a day before a stated deadline (or a few hours when it is closer), else a day later.
const HOUR = 3_600_000;
export function reminderTime(deadline,at) {
  const sent = Date.parse(at) || Date.now(), due = dueTime(deadline,at);
  if (!due) return new Date(sent+24*HOUR).toISOString();
  const when = [due-24*HOUR,due-3*HOUR].find(time=>time>sent+HOUR);
  return when ? new Date(when).toISOString() : null;
}
export const mailLink=(id,account)=>'https://mail.google.com/mail/'+(account?'?authuser='+encodeURIComponent(account):'u/0/')+'#all/'+encodeURIComponent(id);
// News that asks nothing: a confirmation, update or rejection is never an open action, whatever else read it.
const SETTLED = new Set(['confirmation','update','rejection']);
export function mailEvent(mail,classification,app,account,settled = false,extra = {}) {
  if (classification.urgent && SETTLED.has(classification.category)) classification = {...classification,urgent:false};
  const provider = mail.provider ?? 'gmail';
  const stages = {confirmation:'Applied',rejection:'Rejected',assessment:'OA',interview:'Interview',offer:'Offer'};
  const trusted = !!app && classification.confidence === 'High';
  const deadline = classification.urgent ? extra.deadline ?? deadlineOf(mail.subject+' '+copyOf(mail)) : null;
  const sender = senderDomain(mail.from);
  return {
    id:provider+':'+mail.id,messageId:mail.id,threadId:mail.threadId,applicationId:trusted ? app.id : undefined,at:mail.at,
    kind:trusted && classification.category === 'confirmation' ? 'email-confirmation' : 'email',
    stage:trusted ? stages[classification.category] : undefined,category:classification.category,
    subject:mail.subject,excerpt:withoutMailLinks(copyOf(mail)).slice(0,360),url:mail.link ?? (provider==='gmail' ? mailLink(mail.id,account) : undefined),
    urgent:classification.urgent,review:!trusted && !settled && (classification.urgent || classification.category !== 'unknown' || provider==='manual' || !!extra.keep),
    deadline,
    ...(sender ? {sender} : {}),
    ...(classification.urgent ? {remindAt:reminderTime(deadline,mail.at)} : {}),
    ...(classification.urgent && mail.conversation ? {conversation:String(mail.conversation).slice(0,300)} : {}),
    ...(extra.action ? {action:trim(extra.action).slice(0,160)} : {}),
    ...(extra.suggest?.length ? {suggest:extra.suggest.slice(0,2)} : {}),
    ...(extra.source ? {source:extra.source} : {}),
    ...(extra.mailMatchExcluded ? {mailMatchExcluded:true} : {})
  };
}

// Each user connects a mailbox with their own OAuth app (spec 7): no shared client, no user cap, any account.
// chrome.identity.launchWebAuthFlow returns an access token to https://<extension id>.chromiumapp.org/.
export const MAIL_PROVIDERS = {
  gmail:{label:'Gmail',authorize:'https://accounts.google.com/o/oauth2/v2/auth',scope:MAIL_SCOPE,required:[MAIL_SCOPE],
    origins:['https://gmail.googleapis.com/*','https://oauth2.googleapis.com/*'],client:/^[\w-]{6,120}\.apps\.googleusercontent\.com$/,extra:{include_granted_scopes:'true'}},
  outlook:{label:'Outlook',authorize:'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    scope:'https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/User.Read',required:['Mail.Read'],
    origins:['https://graph.microsoft.com/*'],client:/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i,extra:{response_mode:'fragment'}}
};
export const CLIENT_ID = MAIL_PROVIDERS.gmail.client;
const providerOf = name => MAIL_PROVIDERS[name] ?? MAIL_PROVIDERS.gmail;
export async function mailClient(provider) {
  const key = provider+'ClientId';
  const value = (await chrome.storage.local.get(key))[key];
  return providerOf(provider).client.test(value ?? '') ? value : '';
}
export const redirectUri = (id = chrome.runtime.id) => 'https://' + id + '.chromiumapp.org/';
export function authUrl({provider='gmail',clientId,redirect,interactive,account,state}) {
  const spec = providerOf(provider);
  const url = new URL(spec.authorize);
  for (const [key,value] of Object.entries({client_id:clientId,redirect_uri:redirect,response_type:'token',scope:spec.scope,
    state,prompt:interactive?'select_account':'none',...spec.extra,...(account?{login_hint:account}:{})})) url.searchParams.set(key,value);
  return url.href;
}
export function parseRedirect(responseUrl,state,redirect,provider='gmail') {
  if (typeof responseUrl !== 'string' || !responseUrl.startsWith(redirect)) throw new Error('The sign-in returned an unexpected response.');
  const values = new URLSearchParams(new URL(responseUrl).hash.slice(1));
  if (values.get('error')) throw new Error(signInError(values.get('error'),values.get('error_description'),provider));
  if (values.get('state') !== state) throw new Error('Mail sign-in state did not match.');
  const token = values.get('access_token'), seconds = Number(values.get('expires_in'));
  const scopes = String(values.get('scope') ?? '').split(' ');
  const granted = providerOf(provider).required.every(need=>scopes.some(scope=>scope===need||scope.endsWith('/'+need)));
  if (!token || !Number.isFinite(seconds) || !granted) throw new Error('Mail read access was not granted. Try again and allow MeshJob to read your email'+(provider==='gmail'?' (tick “View your email messages”).':'.'));
  return {token,expiresAt:Date.now()+seconds*1000};
}
export async function getMailToken({provider='gmail',interactive=false}={}) {
  const clientId = await mailClient(provider);
  if (!clientId) throw new Error('Set up your '+providerOf(provider).label+' app in Settings first.');
  const granted = await chrome.permissions.contains({permissions:['identity'],origins:providerOf(provider).origins});
  if (!granted) throw new Error('Mail permissions are missing. Connect your email again in Settings.');
  const {mailToken} = await chrome.storage.session.get('mailToken');
  if (!interactive && mailToken?.clientId === clientId && mailToken.expiresAt > Date.now()+60_000) return mailToken.token;
  const {mailAccount} = await chrome.storage.local.get('mailAccount');
  if (!interactive && !mailAccount) throw new Error('Reconnect your email in Settings.');
  // Chrome allows one sign-in window at a time: a second Connect waits for the window already open.
  if (authFlow) {
    if (!interactive) throw new Error('Mail sign-in is in progress.');
    if (authFlow.provider === provider && authFlow.clientId === clientId) return authFlow.promise;
  }
  if (!interactive) return runAuthFlow({provider,clientId,mailAccount,interactive});
  const promise = runAuthFlow({provider,clientId,mailAccount,interactive}).finally(()=>{ if (authFlow?.promise === promise) authFlow = null; });
  authFlow = {provider,clientId,promise};
  return promise;
}
let authFlow = null;
async function runAuthFlow({provider,clientId,mailAccount,interactive}) {
  const redirect = redirectUri(), state = crypto.randomUUID();
  let response;
  const started = Date.now();
  try {
    if (!chrome.identity?.launchWebAuthFlow) throw new Error('chrome.identity is unavailable');
    response = await chrome.identity.launchWebAuthFlow({url:authUrl({provider,clientId,redirect,interactive,account:interactive?'':mailAccount,state}),interactive,
      ...(interactive ? {} : {abortOnLoadForNonInteractive:false,timeoutMsForNonInteractive:10_000})});
  } catch (error) {
    if (!interactive) throw new Error('Your mail provider needs you to sign in again. Reconnect in Settings.');
    // Chrome's own reason and the time to failure tell a closed window apart from a flow that never opened.
    const reason = String(error?.message ?? error).slice(0,160), seconds = Math.round((Date.now()-started)/1000);
    console.warn('MeshJob sign-in failed', {provider, reason, seconds});
    if (/only one web auth flow/i.test(reason)) throw new Error('A '+providerOf(provider).label+' sign-in window from an earlier try is still open. Find it (it may be behind this window or minimized; press Cmd+` or Alt+Tab) and finish or close it, then click Try again. Can’t find it? Quit and reopen Chrome.');
    if (/identity is unavailable|undefined/i.test(reason)) throw new Error('Chrome has not enabled sign-in for MeshJob yet. Reload MeshJob in chrome://extensions, then try again. (Chrome: '+reason+')');
    throw new Error((/could not be loaded/i.test(reason) ? 'The '+providerOf(provider).label+' sign-in page could not load. Check your internet connection and try again.' :
      provider==='outlook' ? 'Sign-in did not finish. If Microsoft showed an error, check the redirect URI (step 1) and Access tokens (step 2), then try again.' :
      'The Google window closed before sign-in finished. “Access blocked”: publish the app (step 4) and wait a few minutes. “Google hasn’t verified this app”: click Advanced → Go to MeshJob. “redirect_uri_mismatch”: add the redirect URI (step 5). Then try again.')+' (Chrome: '+reason+', after '+seconds+'s)');
  }
  const result = parseRedirect(response,state,redirect,provider);
  await chrome.storage.session.set({mailToken:{...result,clientId}});
  return result.token;
}
export async function disconnectMail(revoke=false,provider='gmail') {
  const {mailToken} = await chrome.storage.session.get('mailToken');
  if (revoke && provider==='gmail' && mailToken?.token) {
    const response = await fetch('https://oauth2.googleapis.com/revoke',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({token:mailToken.token}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Google rejected token revocation. Remove access in your Google Account.');
  }
  await chrome.storage.session.remove('mailToken');
  await chrome.storage.local.remove('mailAccount');
}

// Failures name the likely cause and the fix; the raw code stays at the end for troubleshooting.
const AZURE_ERRORS=[[/AADSTS50011/,'The redirect URI is missing from your app. Add it as a Web redirect URI (step 1).'],
  [/AADSTS700054|response_type 'token' is not enabled/i,'Access tokens are not enabled. In Authentication, tick Access tokens (step 2).'],
  [/AADSTS700016|AADSTS90002/,'This Application (client) ID was not found. Check the ID you pasted.'],
  [/AADSTS50020|AADSTS50194/,'This account type is not allowed. Register the app for any organization and personal Microsoft accounts (step 1).'],
  [/AADSTS65004|AADSTS65001/,'Mail access was not approved. Try again and accept the permissions.'],
  [/AADSTS90094|AADSTS90095/,'Your organization requires an administrator to approve this app.']];
export function signInError(code,description,provider='gmail') {
  const detail=String(description??'').replace(/\s+/g,' ').trim().slice(0,160);
  const raw=' ('+[code,detail].filter(Boolean).join(': ')+')';
  if (code==='access_denied' && !/AADSTS/.test(detail)) return 'Mail access was not allowed. Try again and allow MeshJob to read your email.';
  if (['login_required','interaction_required','consent_required','account_selection_required'].includes(code)) return 'Your mail provider needs you to sign in again. Reconnect in Settings.';
  const known=AZURE_ERRORS.find(([pattern])=>pattern.test(detail))?.[1];
  if (known) return known+raw;
  if (['invalid_client','unauthorized_client','invalid_request','redirect_uri_mismatch'].includes(code))
    return 'Your '+providerOf(provider).label+' app did not accept this sign-in. Check the Client ID and redirect URI in the setup steps.'+raw;
  return 'Sign-in failed. Try again.'+raw;
}
export function mailStatusMessage(status,provider='gmail') {
  const name=providerOf(provider).label;
  const text = status===401 ? 'Your '+name+' sign-in expired. Reconnect in Settings.' :
    status===403 ? (provider==='gmail' ? 'Gmail API is not enabled for your app, or access was removed. Enable the Gmail API (step 1), wait a minute, then reconnect.' :
      'Microsoft denied mail access. Reconnect and allow MeshJob to read your mail.') :
    status===429 ? name+' is limiting requests. MeshJob will try again later.' :
    status>=500 ? name+' is having trouble right now. MeshJob will try again later.' : name+' returned an unexpected error.';
  return text+' (HTTP '+status+')';
}
class MailError extends Error {
  constructor(status,provider) { super(mailStatusMessage(status,provider)); this.status=status; }
}
const reach=async (request,provider)=>{
  try { return await request(); }
  catch (error) {
    if (error?.name==='TimeoutError' || error instanceof TypeError) throw new Error('Could not reach '+providerOf(provider).label+'. Check your internet connection; MeshJob will try again.');
    throw error;
  }
};
export function gmailHttp(token,signal,fetcher=fetch) {
  return async (path,{query={},body}={}) => {
    const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me'+path);
    for (const [key,value] of Object.entries(query)) for (const item of [value].flat()) if (item != null) url.searchParams.append(key,item);
    const timeout = AbortSignal.timeout(12000);
    const response = await reach(()=>fetcher(url.href,{
      headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
      method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:signal?AbortSignal.any([signal,timeout]):timeout
    }),'gmail');
    if (!response.ok) throw new MailError(response.status,'gmail');
    return response.json();
  };
}

const SENDERS = ['greenhouse.io','greenhouse-mail.io','ashbyhq.com','lever.co','hire.lever.co','myworkday.com','workday.com','smartrecruiters.com','workablemail.com',
  'icims.com','jobvite.com','hackerrank.com','codesignal.com','codility.com','karat.io','goodtime.io','calendly.com','gem.com','modernloop.io'];
const ALERTS = ['jobalerts-noreply@linkedin.com','jobs-listings@linkedin.com','alert@indeed.com','noreply@glassdoor.com','jobs@ziprecruiter.com'];
// Job sites whose mail speaks for many employers, so their domain never names one.
const ALERT_DOMAINS = ['linkedin.com','indeed.com','glassdoor.com','ziprecruiter.com','monster.com','dice.com','wellfound.com','joinhandshake.com','simplify.jobs','jobright.ai'];
// Built from ATS senders, tracked employers and recruiting words; job-alert newsletters and promotions are excluded,
// except mail from a sender the user linked by hand, which is read wherever Gmail filed it.
export function recruitingQuery(companies=[],known=[]) {
  const names=[...new Set(companies.map(name=>trim(name).replace(/["{}()]/g,'')).filter(name=>name.length>=3))].slice(0,25).map(name=>'"'+name+'"');
  const words=['application','applicant','interview','assessment','"offer letter"','"next steps"','recruiter','recruiting'];
  const wanted='{'+[...SENDERS.map(domain=>'from:'+domain),...names,...words].join(' ')+'} -category:promotions';
  const trusted=[...new Set(known)].filter(domain=>/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)).slice(0,20).map(domain=>'from:'+domain);
  return (trusted.length ? '(('+wanted+') OR {'+trusted.join(' ')+'})' : wanted)+' '+ALERTS.map(from=>'-from:'+from).join(' ')+' -in:spam -in:trash';
}
const PAGE = 20;
const MAX_PAGES = 3;
function normalizeMail(message) {
  if (!MAIL_ID.test(message.id ?? '') || !MAIL_ID.test(message.threadId ?? '')) throw new Error('Invalid Gmail message identity.');
  const header = key => trim(message.payload?.headers?.find(entry=>entry.name.toLowerCase()===key)?.value);
  return {id:message.id,threadId:message.threadId,at:new Date(Number(message.internalDate)).toISOString(),
    from:header('from'),subject:header('subject').slice(0,250),snippet:trim(message.snippet).slice(0,800),text:gmailText(message.payload),
    unread:message.labelIds?.includes('UNREAD'),promotion:!!message.labelIds?.includes('CATEGORY_PROMOTIONS'),sent:!!message.labelIds?.includes('SENT'),
    excluded:message.labelIds?.some(label=>['SPAM','TRASH','DRAFT','SENT'].includes(label))};
}
async function saveCursor(checkpoint,generation) {
  return guarded(generation,[db.runtime],()=>db.runtime.put({id:'gmail-cursor',kind:'gmail',...checkpoint}));
}

// Domains the user linked to a company by hand: later mail from them matches that company (spec 7).
export async function mailSenders() {
  return new Map((await db.runtime.where('kind').equals('mail-sender').toArray()).map(row=>[row.domain,row.company]));
}
async function rememberSender(domain,company,generation) {
  if (shared(domain) || !normalized(company)) return;
  await guarded(generation,[db.runtime],()=>db.runtime.put({id:'mail-sender:'+domain,kind:'mail-sender',domain,company:normalized(company),at:nowISO()}));
}

// Give acknowledged actions time to be handled and keep any deadline that may still be pending (spec 7).
function staleAction(event,now) {
  if (!(Date.parse(event.acknowledgedAt) <= now-21*24*HOUR)) return false;
  const due = dueTime(event.deadline,event.at);
  return !event.deadline || due !== null && due <= now;
}
// Each closure records why and withdraws its notification.
export async function resolveAction(id,by,generation = null) {
  const done = await guarded(generation,[db.events],async()=>{
    const event = await db.events.get(id);
    if (!event?.urgent || event.resolvedAt) return false;
    if (by === 'stale' && !staleAction(event,Date.now())) return false;
    const at = nowISO();
    await db.events.update(id,{resolvedAt:at,acknowledgedAt:event.acknowledgedAt || at,resolvedBy:by});
    return true;
  });
  if (done) try { await globalThis.chrome?.notifications?.clear('meshjob:mail:'+id); } catch { /* Notifications are best effort. */ }
  return !!done;
}
const openActions = async () => {
  const events = await db.events.toArray();
  const reversed = new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  return events.filter(event=>event.urgent && !event.resolvedAt && !reversed.has(event.id));
};
const PIPELINE = ['Applied','OA','Interview','Offer','Accepted'];
const ENDED = new Set(['Rejected','Withdrawn','Accepted']);
export async function closeSettledActions(generation = null) {
  const apps = new Map((await db.applications.toArray()).map(app=>[app.id,app]));
  const now = Date.now();
  let closed = 0;
  for (const event of await openActions()) {
    const status = apps.get(event.applicationId)?.status;
    const moved = ENDED.has(status) || event.stage && PIPELINE.indexOf(event.stage)>=0 && PIPELINE.indexOf(status)>PIPELINE.indexOf(event.stage);
    const by = moved ? 'stage' : staleAction(event,now) ? 'stale' : null;
    if (by && await resolveAction(event.id,by,generation)) closed++;
  }
  return closed;
}
// A reply to the thread answers an interview, follow-up, offer or unclear request; an assessment needs doing, not a reply.
const REPLY_CLOSES = new Set(['interview','follow-up','offer','unknown']);
async function closeReplied(threadId,at,generation) {
  for (const event of (await openActions()).filter(event=>event.threadId===threadId && REPLY_CLOSES.has(event.category) && event.at<=at))
    await resolveAction(event.id,'reply',generation);
}
async function closeAnsweredOutlook(request,generation) {
  for (const event of (await openActions()).filter(event=>event.conversation && REPLY_CLOSES.has(event.category)).slice(0,10)) {
    try {
      const sent = await request('/me/mailFolders/sentitems/messages?$filter='+encodeURIComponent("conversationId eq '"+event.conversation.replace(/'/g,"''")+"'")+'&$select=sentDateTime&$top=5');
      if ((sent.value ?? []).some(row=>Date.parse(row.sentDateTime)>Date.parse(event.at))) await resolveAction(event.id,'reply',generation);
    } catch { /* Checked again next time. */ }
  }
}

// Claude reads disputed or urgent mail once per message and may only pick applications from the
// candidates it is given. Its reading changes an application only when the sentence it quotes is in the email and the
// email names that application's title or requisition; otherwise its pick is offered as a one-click link (spec 7).
const CATEGORIES = ['confirmation','rejection','update','assessment','interview','follow-up','offer','unknown'];
const URGENT = new Set(['assessment','interview','follow-up','offer']);
function aiCandidates(message,apps,thread,senders) {
  const haystack = normalized(message.subject+' '+copyOf(message));
  const listed = mailCandidates(message,apps,thread,'',senders).map(entry=>entry.app);
  const titled = apps.filter(app=>!listed.includes(app) && (hasPhrase(haystack,app.title) || titleCovered(haystack,app.title)));
  return [...listed,...titled].slice(0,10);
}
function namedIn(message,app,thread) {
  const haystack = normalized(message.subject+' '+copyOf(message)), req = normalized(app.requisition);
  return hasPhrase(haystack,app.title) || titleCovered(haystack,app.title) || req.length>=4 && /\d/.test(req) && hasPhrase(haystack,req) ||
    thread.some(event=>event.applicationId===app.id);
}
const quoted = (message,quote) => {
  const sentence = normalized(quote);
  return sentence.length>=12 && (' '+normalized(message.subject+' '+copyOf(message))+' ').includes(' '+sentence+' ');
};
async function readMail(ai,message,candidates) {
  try {
    return await ai.readEmail({subject:message.subject,from:trim(message.from).slice(0,200),text:copyOf(message).slice(0,TEXT_LIMIT),
      candidates:candidates.map(app=>({id:app.id,company:app.company,title:app.title,...(app.requisition?{requisition:app.requisition}:{})}))});
  } catch { return null; /* The rules' decision stands. */ }
}

// Shared by every mailbox and by manually added mail: classify, link conservatively, record minimal evidence.
async function recordMail(message,{apps,ai,account,generation,senders}) {
  senders ??= await mailSenders();
  const thread = await db.events.where('threadId').equals(message.threadId).toArray();
  const sender = senderDomain(message.from), address = String(message.from ?? '').toLowerCase().match(/[\w.+-]+@[\w.-]+/)?.[0];
  const tracked = thread.some(event=>event.applicationId);
  // Spare Claude promotions and alerts from strangers, even when the provider didn't label them (spec 7).
  const quiet = (message.promotion || ALERTS.includes(address) || ALERT_DOMAINS.some(domain=>sender===domain || sender.endsWith('.'+domain))) && !senders.has(sender) && !tracked;
  const classification = classifyMail(message);
  let {category,urgent,confidence} = classification;
  const linkRoles = () => category==='unknown' ? [] : mailMatches(message,apps,thread,
    classification.conditionalStatus || quiet ? '' : category,senders).map(({app,pending})=>({app,category,confidence,pending}));
  let roles = linkRoles();
  const company = mailCandidates(message,apps,thread,'',senders).some(entry=>entry.byCompany||entry.byThread);
  const related = (company || tracked || senders.has(sender)) && recruitingContext.test(normalized(message.subject+' '+copyOf(message)));
  const extra = {source:'rules'};
  const candidates = ai && !quiet ? aiCandidates(message,apps,thread,senders) : [];
  // Verify an interruption or a held request against the email before changing what the rules read (spec 7).
  const verify = urgent && URGENT.has(category) || classification.held;
  const ask = ai && !quiet && !classification.conditionalStatus &&
    (verify || (category==='unknown' ? urgent || related : roles.length>1));
  const reading = ask ? await readMail(ai,message,candidates) : null;
  const downgrade = verify && urgent && reading?.urgent===false && (SETTLED.has(reading.category) || reading.category==='unknown');
  const upgrade = classification.held && reading?.urgent===true && URGENT.has(reading.category);
  if (reading && (!verify || reading.confidence==='High' && quoted(message,reading.quote) &&
      (downgrade || upgrade || urgent && reading.urgent===true && reading.category===category))) {
    if (downgrade || upgrade) {
      category = reading.category;
      urgent = reading.urgent;
      confidence = category==='unknown' ? 'Low' : 'High';
      roles = linkRoles();
    } else if (!verify) {
      if (category==='unknown' && CATEGORIES.includes(reading.category)) { category = reading.category; confidence = reading.confidence==='High' ? 'High' : 'Medium'; }
      urgent = urgent || !!reading.urgent && URGENT.has(category);
    }
    const byId = new Map(candidates.map(app=>[app.id,app]));
    const picked = (reading.roles ?? []).map(role=>({role,app:byId.get(role.applicationId)})).filter(entry=>entry.app);
    const checked = picked.filter(({role,app})=>CATEGORIES.includes(role.outcome) && role.outcome!=='unknown' &&
      (!verify || role.outcome===category) && quoted(message,role.quote) && namedIn(message,app,thread));
    let changed = category!==classification.category || urgent!==classification.urgent || confidence!==classification.confidence;
    if (checked.length) {
      const linked = [...new Map(checked.map(({role,app})=>[app.id,{app,category:role.outcome,confidence:'High'}])).values()];
      changed ||= linked.length!==roles.length || linked.some((role,i)=>role.app!==roles[i].app || role.category!==roles[i].category || role.confidence!==roles[i].confidence);
      roles = linked;
    } else if (!roles.length && !verify) {
      // A newly read category may be enough for the rules to link the email (spec 7).
      roles = linkRoles();
      if (picked.length) extra.suggest = [...new Set(picked.map(entry=>entry.app.id))];
    }
    if (urgent && trim(reading.action)) extra.action = reading.action;
    if (urgent && reading.deadline && normalized(copyOf(message)+' '+message.subject).includes(normalized(reading.deadline)))
      extra.deadline = {text:trim(reading.deadline).slice(0,180),timezone:trim(reading.deadline).match(/(?:Z|[+-]\d\d:\d\d|UTC|GMT|[PMCE][SD]T)$/)?.[0] ?? null};
    if (changed || extra.suggest || extra.action || extra.deadline && extra.deadline.text!==deadlineOf(message.subject+' '+copyOf(message))?.text) extra.source = 'ai';
  }
  if (!roles.length && !quiet && (category==='confirmation' || classification.conditionalStatus)) {
    const app = await listedJobApplication(message,!!classification.conditionalStatus,senders,generation);
    if (app) roles = [{app,category,confidence:'High'}];
  }
  const keep = category==='unknown' && !urgent && related && !quiet;
  if (category==='unknown' && !urgent && !keep && message.provider!=='manual') return null;
  // The urgent role leads: its event carries the action; the others record their outcome quietly.
  roles.sort((a,b)=>URGENT.has(b.category)-URGENT.has(a.category));
  const events = roles.length ? roles.map((role,index)=>{
    const event = mailEvent(message,{category:role.category,urgent:index===0 && urgent,confidence:role.confidence},role.app,account,false,index===0 ? extra : {source:extra.source});
    if (event.applicationId && role.pending && role.category!=='confirmation') Object.assign(event,{inferredSubmission:true,stage:'Applied'});
    // The message ID is unique per email; the other applications' events point at it instead.
    if (index>0) { Object.assign(event,{id:event.id+':'+role.app.id,sibling:true,of:event.messageId}); delete event.messageId; }
    // "Thanks for completing the assessment" reports a step already counted; it never moves the application back.
    if (classification.closes && role.category===classification.category) delete event.stage;
    // A rejection after an assessment or interview is news the user hears about, though nothing is left to do.
    if (event.applicationId && role.category==='rejection' && ['OA','Interview','Offer'].includes(role.app.status)) event.notice = true;
    return event;
  }) : [mailEvent(message,{category,urgent,confidence},null,account,settledConfirmation(message,apps,category,senders),{...extra,keep,mailMatchExcluded:quiet})];
  let first = null;
  for (const event of events) {
    const result = !event.applicationId ? await appendEvent(event,generation) :
      await guarded(generation,[db.events,db.applications,db.jobs],async()=>{
        const pending=roles.some(role=>role.app.id===event.applicationId&&role.pending);
        if(pending) {
          const [match]=mailMatches(message,await db.applications.toArray(),thread,event.category,senders);
          if(!match?.pending || match.app.id!==event.applicationId || await manuallyCorrectedSubmission(event.applicationId)) {
            return recordEvent({...event,applicationId:undefined,stage:undefined,kind:'email',inferredSubmission:undefined,review:true});
          }
        }
        return recordLinkedMail(event,message);
      });
    if (result?.event) first ??= {event,application:result.application??null};
  }
  if (!first) return null;
  // Mail that finishes a step closes the action it answered; a rejection closes everything open for that application.
  if (classification.closes || category==='rejection') {
    const ids = new Set(events.map(event=>event.applicationId).filter(Boolean));
    for (const event of await openActions()) {
      if (event.messageId===message.id || event.at>message.at) continue;
      const same = event.threadId===message.threadId || ids.has(event.applicationId) && (category==='rejection' || event.category===category);
      if (same) await resolveAction(event.id,'followup',generation);
    }
  }
  return first;
}
const mailSince = config => Number.isFinite(Date.parse(config.gmailSince)) ? Date.parse(config.gmailSince) : Date.now()-14*86400000;

// Mail already read is matched again even when reading new mail fails (an expired sign-in), so it never waits on that.
export async function syncMail(options) {
  try { return await (options.config.mailProvider==='outlook' ? syncOutlook(options) : syncGmail(options)); }
  finally { await relinkMail(options.generation,options).catch(()=>{}); }
}
// Mail read before its application was tracked, or while it had another title, links as soon as one application
// clearly matches it, so a confirmation never waits on the user (spec 7). Mail the user set aside stays as it is.
export async function relinkMail(generation = null,{ai,signal}={}) {
  signal?.throwIfAborted();
  const repair = 'repair:confirmation-invite';
  // Only re-read old invites once: a real invitation may be past the stored excerpt (spec 7).
  if (!await db.settings.get(repair)) await guarded(generation,[db.events,db.applications,db.jobs],async()=>{
    if (await db.settings.get(repair)) return;
    const events = await db.events.toArray();
    const undone = new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
    for (const event of events) {
      if (event.kind!=='email' || !INVITES.includes(event.category) || event.source && event.source!=='rules' ||
          trim(event.action) || event.resolvedAt || undone.has(event.id) ||
          /\b(?:interviews?|assessments?|offers?|invitations?|schedul(?:e[ds]?|ing))\b/.test(normalized(event.subject))) continue;
      const reading = classifyMail(storedMail(event));
      if (reading.category!=='confirmation' || reading.confidence!=='High' || reading.urgent) continue;
      const fix = {category:'confirmation',urgent:false,deadline:null,remindAt:undefined,acknowledgedAt:undefined,review:!event.applicationId};
      if (event.applicationId) await linkStoredMail({...event,...fix},event.applicationId,generation);
      else await db.events.update(event.id,fix);
    }
    await db.settings.put({id:repair});
  });
  const events = await db.events.toArray();
  const undone = new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  // Earlier releases (1.x) left some confirmations open. This includes Claude-linked confirmations
  // with a "next steps" flag and follow-ups the rules now read as confirmations. An action Claude named stays open.
  for (const event of events) {
    if (!['email','email-confirmation'].includes(event.kind) || !event.urgent || event.resolvedAt || trim(event.action) || undone.has(event.id)) continue;
    // An excerpt can still look like a receipt after Claude verifies the request (spec 7).
    const reading = event.category==='follow-up' && event.source!=='ai' ? classifyMail(storedMail(event)) : null;
    if (!SETTLED.has(event.category) && !(reading && SETTLED.has(reading.category) && !reading.urgent && reading.confidence==='High')) continue;
    const fix = {category:reading?.category ?? event.category,urgent:false,deadline:null,remindAt:undefined,acknowledgedAt:undefined,
      ...(event.applicationId ? {} : {review:true})};
    if (!await guarded(generation,[db.events],()=>db.events.update(event.id,fix))) continue;
    Object.assign(event,fix);
    // Linked already: recorded again as linked, so a confirmation marks its application Applied.
    if (event.applicationId && !event.sibling) await linkStoredMail(event,event.applicationId,generation);
  }
  return await relinkPendingMail(generation,signal)+await matchStoredMail(ai,generation,signal);
}

const inReview=event=>event?.kind==='email'&&event.review&&!event.applicationId&&!event.resolvedAt&&!event.acknowledgedAt&&!event.mailMatchExcluded;

export async function relinkPendingMail(generation = null,signal) {
  return (await guarded(generation,[db.events,db.applications,db.jobs,db.runtime,db.sources],async()=>{
    const events = await db.events.toArray();
    const undone = new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
    const waiting = events.filter(event=>inReview(event)&&!undone.has(event.id)).sort((a,b)=>a.at.localeCompare(b.at));
    // A receipt set aside beside submitted applications at its company may name a listed job no application
    // tracks yet; each is checked once.
    const settled = events.filter(event=>event.kind==='email'&&event.category==='confirmation'&&event.review===false&&!event.applicationId&&
      !event.sibling&&!event.resolvedAt&&!event.acknowledgedAt&&!event.mailMatchExcluded&&!event.listedJobChecked&&!undone.has(event.id));
    if (!waiting.length && !settled.length) return 0;
    const apps = new Map((await db.applications.toArray()).map(app=>[app.id,app])), senders = await mailSenders();
    const threads = Map.groupBy(events,event=>event.threadId), pool = {};
    let linked = 0;
    for (const event of settled) {
      signal?.throwIfAborted();
      const mail = storedMail(event), classification = classifyMail(mail);
      const app = classification.category==='confirmation' && classification.confidence==='High' ?
        await listedJobApplication(mail,false,senders,generation,pool) : null;
      if (app && await linkStoredMail(event,app.id,generation)) {
        linked++;
        apps.set(app.id,await db.applications.get(app.id));
      } else await db.events.update(event.id,{listedJobChecked:true});
    }
    for (const event of waiting) {
      signal?.throwIfAborted();
      const mail = storedMail(event);
      const classification = classifyMail(mail);
      if (classification.confidence!=='High') continue;
      // A branded subject can recover a receipt the old rules left unknown. Keep verified decisions.
      const branded = classification.category==='confirmation' && brandedReceipt(mail.subject);
      if (event.source==='ai' && event.category==='unknown' && !branded) continue;
      const category = event.source==='ai' && !(branded && event.category==='unknown') ? event.category : classification.category;
      const current = [...apps.values()];
      const thread = threads.get(event.threadId)??[];
      const [match,...others] = mailMatches(mail,current,thread,classification.conditionalStatus ? '' : category,senders);
      const listed = !match && (category==='confirmation' || classification.conditionalStatus) ?
        await listedJobApplication(mail,!!classification.conditionalStatus,senders,generation,pool) : null;
      if (!match && !listed) {
        if (settledConfirmation(mail,current,category,senders)) await db.events.update(event.id,{review:false});
        continue;
      }
      const {app,pending}=match ?? {app:listed};
      if (pending && await manuallyCorrectedSubmission(app.id)) continue;
      const inferredSubmission=pending&&category!=='confirmation' ? true : undefined;
      if (!await linkStoredMail({...event,category,inferredSubmission},app.id,generation)) continue;
      linked++;
      apps.set(app.id,await db.applications.get(app.id));
      thread.push({...event,applicationId:app.id});
      for (const {app:other} of others) {
        const {messageId,...sibling} = mailEvent(mail,{category,urgent:false,confidence:'High'},other,null,false,{source:'rules'});
        const result=await recordLinkedMail({...sibling,id:event.id+':'+other.id,sibling:true,of:messageId,url:event.url},mail);
        if (result.application) apps.set(other.id,result.application);
      }
    }
    return linked;
  })) ?? 0;
}
const waitingForMatch=event=>inReview(event)&&event.category!=='unknown'&&CATEGORIES.includes(event.category)&&
  !ALERT_DOMAINS.some(domain=>event.sender===domain||event.sender?.endsWith('.'+domain));
const matchAttempts=event=>event.mailMatchAttempts??Number(!!event.mailMatchTried);
const activeMailMatches=new Set();
const matchState=app=>JSON.stringify([app.id,app.company,app.title,app.requisition,app.url,app.status,app.submission,app.createdAt,app.appliedAt]);

// Legacy attempts get one fresh look after the application repair.
export async function refreshLegacyMailMatches() {
  await db.events.filter(event=>waitingForMatch(event)&&event.mailMatchTried&&!event.mailMatchKey)
    .modify({mailMatchTried:false,mailMatchAttempts:1});
}

async function matchStoredMail(ai,generation,signal) {
  if (!ai?.matchEmails || signal?.aborted) return 0;
  const [events,apps,senders]=await Promise.all([db.events.toArray(),db.applications.toArray(),mailSenders()]);
  const undone=new Set(events.filter(event=>event.kind==='undo').map(event=>event.reverses));
  const threads=Map.groupBy(events,event=>event.threadId);
  apps.sort((a,b)=>newer(a,b)||a.id.localeCompare(b.id));
  const emails=[], candidates=new Map(), attempts=new Map();
  for (const event of events.filter(event=>waitingForMatch(event)&&!undone.has(event.id)).sort((a,b)=>b.at.localeCompare(a.at))) {
    const mail=storedMail(event), available=apps.filter(app=>Date.parse(app.createdAt)<=Date.parse(mail.at)+5*86400000);
    const ranked=aiCandidates(mail,available,threads.get(event.threadId)??[],senders);
    const shortlist=[...new Set([...ranked,...available])].slice(0,6);
    const count=matchAttempts(event);
    if (activeMailMatches.has(event.id) || !shortlist.length || count>=3 || event.mailMatchTried&&!event.mailMatchKey) continue;
    const states=shortlist.map(matchState);
    const key=await hash(JSON.stringify([...states].sort()));
    if(key===event.mailMatchKey) continue;
    const entry={emailId:event.id,from:mail.from.slice(0,100),subject:mail.subject.slice(0,140),snippet:mail.snippet.slice(0,360),
      candidateIds:shortlist.map(app=>app.id)};
    const additions=shortlist.filter(app=>!candidates.has(app.id)).map(app=>({id:app.id,company:app.company.slice(0,72),
      title:app.title.slice(0,96),date:(app.appliedAt||app.createdAt).slice(0,10)}));
    if (new TextEncoder().encode(JSON.stringify({emails:[...emails,entry],applications:[...candidates.values(),...additions]})).length>18000) break;
    emails.push(entry);
    const pending=mailCandidates(mail,available,threads.get(event.threadId)??[],event.category,senders).filter(entry=>entry.pending);
    attempts.set(event.id,{count,key,states,ambiguous:pending.length>1});
    for (const app of additions) candidates.set(app.id,app);
    if (emails.length===10) break;
  }
  if (!emails.length) return 0;
  const byEmail=new Map(emails.map(email=>[email.emailId,email]));
  let matches;
  const claimed=[];
  try {
    // Claim the whole batch after the budget check, so concurrent reviews cannot send the same email.
    matches=await ai.matchEmails({emails,applications:[...candidates.values()]},()=>guarded(generation,[db.events,db.applications],async()=>{
      const current=await db.events.bulkGet([...byEmail.keys()]);
      if (signal?.aborted || current.some(event=>!waitingForMatch(event)||activeMailMatches.has(event.id)||matchAttempts(event)!==attempts.get(event.id).count||
        event.mailMatchKey===attempts.get(event.id).key)) return false;
      const latest=await db.applications.bulkGet([...candidates.keys()]);
      const states=new Map(latest.filter(Boolean).map(app=>[app.id,matchState(app)]));
      if(emails.some(email=>email.candidateIds.some((id,index)=>states.get(id)!==attempts.get(email.emailId).states[index]))) return false;
      const reversals=await db.events.filter(event=>event.kind==='undo'&&byEmail.has(event.reverses)).count();
      if (reversals) return false;
      await db.events.bulkPut(current.map(event=>({...event,mailMatchTried:true,mailMatchKey:attempts.get(event.id).key,
        mailMatchAttempts:attempts.get(event.id).count+1})));
      for(const event of current) {
        claimed.push(event);
        activeMailMatches.add(event.id);
      }
      return true;
    }));
    if(!Array.isArray(matches)||matches.length>10||matches.some(pick=>typeof pick?.emailId!=='string'||
      pick.applicationId!==null&&typeof pick.applicationId!=='string'||!['High','Medium','Low'].includes(pick.confidence)))
      throw new Error('Invalid email matches.');
  } catch {
    // Roll back only this attempt, even if search was paused during the request.
    if(claimed.length) await db.transaction('rw',db.events,async()=>{
      for(const prior of claimed) {
        const event=await db.events.get(prior.id), attempt=attempts.get(prior.id);
        if(event?.mailMatchKey===attempt.key&&event.mailMatchAttempts===attempt.count+1)
          await db.events.update(event.id,{mailMatchKey:prior.mailMatchKey,mailMatchTried:prior.mailMatchTried});
      }
    });
    return 0;
  } finally {
    for(const event of claimed) activeMailMatches.delete(event.id);
  }
  let linked=0;
  for (const [id,picks] of Map.groupBy(matches,pick=>pick.emailId)) {
    const [pick]=picks;
    if (signal?.aborted || picks.length!==1 || !byEmail.get(id)?.candidateIds.includes(pick.applicationId)) continue;
    await guarded(generation,[db.events,db.applications,db.jobs],async()=>{
      const event=await db.events.get(id);
      const app=await db.applications.get(pick.applicationId);
      const attempt=attempts.get(id);
      if (!waitingForMatch(event) || event.mailMatchKey!==attempt.key || signal?.aborted ||
          await db.events.filter(other=>other.kind==='undo'&&other.reverses===id).first() || !app ||
          matchState(app)!==attempt.states[byEmail.get(id).candidateIds.indexOf(app.id)]) return;
      if (pick.confidence==='High' && !attempt.ambiguous) {
        if (await linkStoredMail({...event,source:'ai'},pick.applicationId,generation)) linked++;
      } else {
        await db.events.update(id,{suggest:[pick.applicationId]});
      }
    });
  }
  return linked;
}
export function matchesMailSearch(event,query,application,candidates=[]) {
  const needle=normalized(query);
  return !needle || normalized([event.sender,event.subject,event.company,application?.company,application?.title,application?.requisition,
    ...candidates.map(app=>app.company)].join(' ')).includes(needle);
}
export const storedMail = event => ({id:event.messageId,threadId:event.threadId,at:event.at,subject:event.subject??'',snippet:event.excerpt??'',
  from:event.sender?'mail@'+event.sender:'',provider:event.id.slice(0,event.id.indexOf(':')),link:event.url});
const KEPT = ['urgent','deadline','remindAt','remindedAt','action','notifiedAt','acknowledgedAt','resolvedAt','resolvedBy','conversation',
  'mailMatchTried','mailMatchExcluded','mailMatchKey','mailMatchAttempts','inferredSubmission'];

async function manuallyCorrectedSubmission(applicationId) {
  const history=await db.events.where('applicationId').equals(applicationId).toArray();
  const undone=new Set(history.filter(event=>event.kind==='undo').map(event=>event.reverses));
  return history.some(event=>!undone.has(event.id)&&['correction','submission-date','submission-reset'].includes(event.kind));
}

async function recordLinkedMail(event,mail) {
  const result=await recordEvent(event);
  if(result.application && junkTitle(result.application.title,result.application.company)) {
    const app=result.application;
    const history=await db.events.where('applicationId').equals(app.id).toArray();
    const details=await recoverApplicationDetails(app,history,[mail]);
    if(Object.keys(details).length) {
      await db.applications.update(app.id,details);
      Object.assign(app,details);
    }
  }
  return result;
}
// Links a recorded email to an application as if it had matched when read: the email's stage then applies by the
// usual rules, so a late confirmation never moves an interview back to Applied. A link the user chose (learn) also
// teaches MeshJob that the sender's domain speaks for that company.
export async function linkStoredMail(event,applicationId,generation = null,{learn = false} = {}) {
  const mail = storedMail(event);
  const next = {...mailEvent(mail,{...classifyMail(mail),category:event.category,confidence:'High'},{id:applicationId}),id:event.id,
    ...Object.fromEntries(KEPT.filter(key=>event[key]!==undefined).map(key=>[key,event[key]])),source:learn?'user':event.source ?? 'rules'};
  if(next.inferredSubmission) next.stage='Applied';
  if (event.sibling) {
    Object.assign(next,{id:event.id,sibling:true,of:event.of});
    delete next.messageId;
  }
  const done = await guarded(generation,[db.events,db.applications,db.jobs],async()=>{
    const current=await db.events.get(event.id);
    if (!current || current.applicationId && (current.applicationId!==applicationId || !learn && !event.applicationId)) return false;
    if (current.mailMatchTried) next.mailMatchTried=true;
    await db.events.delete(event.id);
    await recordLinkedMail(next,mail);
    return true;
  });
  if (done && learn && event.sender) {
    const app = await db.applications.get(applicationId);
    if (app) await rememberSender(event.sender,app.company,generation);
  }
  return done;
}
async function syncGmail({config,generation,signal,notify,api,ai}) {
  if (!config.gmail) throw new Error('Connect your email in Settings.');
  const lease = await claim('run:gmail','lease',4*60_000,generation);
  if (!lease) return;
  let accepted = 0, urgent = 0;
  try {
    const token = api ? null : await getMailToken({provider:'gmail'});
    const request = api ?? gmailHttp(token,signal);
    async function check() {
      signal?.throwIfAborted();
      const current = await settings();
      if (!current.gmail || (generation != null && (current.generation !== generation || current.mode !== 'Active'))) throw new Error('Gmail sync cancelled.');
      return current;
    }
    // Only mail received after the mailbox was connected is read (spec 7); older mail is never fetched.
    const since = mailSince(config);
    async function processIds(ids) {
      const apps = await db.applications.toArray(), senders = await mailSenders();
      for (const id of [...new Set(ids)].filter(value=>MAIL_ID.test(value ?? ''))) {
        await check();
        if (await db.events.where('messageId').equals(id).first()) continue;
        let message;
        // The body is read to decide and then dropped; only the subject and a short excerpt are kept (spec 7).
        try { message = normalizeMail(await request('/messages/'+encodeURIComponent(id),{query:{format:'full',fields:'id,threadId,internalDate,snippet,labelIds,payload'}})); }
        catch (error) { if (error.status===404) continue; throw error; }
        if (Date.parse(message.at) < since) continue;
        // The user's own reply answers the action in that thread.
        if (message.sent) { await closeReplied(message.threadId,message.at,generation); continue; }
        if (message.excluded) continue;
        const recorded = await recordMail(message,{apps,ai,account:state?.account,generation,senders});
        if (recorded) {
          accepted++;
          if (recorded.event.urgent) urgent++;
        }
      }
    }
    let state = await db.runtime.get('gmail-cursor');
    for (let page=0;page<MAX_PAGES;page++) {
      await check();
      if (!state?.base) {
        const profile=await request('/profile');
        state = {...state,base:profile.historyId,account:typeof profile.emailAddress==='string'?profile.emailAddress.slice(0,254):state?.account,recover:true,pageToken:null};
        if (!state.base) throw new Error('Gmail did not supply a history cursor.');
        await saveCursor(state,generation);
      }
      const start = Math.max(since, Date.now()-14*86400000);
      if (state.recover) {
        const query = 'after:'+Math.floor(start/1000)+' '+recruitingQuery((await db.applications.toArray()).map(app=>app.company),[...(await mailSenders()).keys()]);
        const batch = await request('/messages',{query:{q:query,maxResults:PAGE,pageToken:state.pageToken}});
        await processIds((batch.messages ?? []).map(item=>item.id));
        state = {...state,pageToken:batch.nextPageToken ?? null,recover:!!batch.nextPageToken};
      } else {
        let batch;
        try { batch = await request('/history',{query:{startHistoryId:state.base,historyTypes:'messageAdded',maxResults:PAGE,pageToken:state.pageToken}}); }
        catch (error) {
          if (error.status !== 404) throw error;
          state = {...state,base:null,pageToken:null,recover:true};
          await saveCursor(state,generation);
          continue;
        }
        await processIds((batch.history ?? []).flatMap(item=>(item.messagesAdded ?? []).map(entry=>entry.message.id)));
        state = {...state,pageToken:batch.nextPageToken ?? null,base:batch.nextPageToken ? state.base : batch.historyId ?? state.base};
      }
      await saveCursor(state,generation);
      if (!state.pageToken) break;
    }
    await check();
    if (notify) await notify(generation);
    return {accepted,urgent,hasMore:!!state?.pageToken};
  } finally { await release('run:gmail',lease); }
}

// Outlook, Hotmail and Microsoft 365 through Microsoft Graph (read-only).
export function graphHttp(token,signal,fetcher=fetch) {
  return async path => {
    const url = path.startsWith('https://graph.microsoft.com/') ? path : 'https://graph.microsoft.com/v1.0'+path;
    if (!url.startsWith('https://graph.microsoft.com/v1.0/')) throw new Error('Unexpected Microsoft Graph address.');
    const timeout = AbortSignal.timeout(12000);
    const response = await reach(()=>fetcher(url,{headers:{Authorization:'Bearer '+token,Prefer:'outlook.body-content-type="text"'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:signal?AbortSignal.any([signal,timeout]):timeout}),'outlook');
    if (!response.ok) throw new MailError(response.status,'outlook');
    return response.json();
  };
}
const shortId = async value => 'o'+(await hash(String(value))).slice(0,40);
export async function outlookMessage(row) {
  if (typeof row?.id !== 'string' || !row.receivedDateTime) throw new Error('Invalid Outlook message.');
  const sender = row.from?.emailAddress ?? {};
  return {provider:'outlook',id:await shortId(row.id),threadId:await shortId(row.conversationId ?? row.id),at:new Date(row.receivedDateTime).toISOString(),
    from:trim([sender.name,sender.address&&'<'+sender.address+'>'].filter(Boolean).join(' ')),subject:trim(row.subject).slice(0,250),
    snippet:trim(row.bodyPreview).slice(0,800),text:mailText(row.body?.contentType==='html' ? htmlText(row.body.content) : row.body?.content),
    conversation:typeof row.conversationId==='string' ? row.conversationId : undefined,unread:row.isRead===false,link:httpUrl(row.webLink)?.protocol==='https:'?row.webLink:undefined};
}
async function syncOutlook({config,generation,signal,notify,api,ai}) {
  if (!config.gmail) throw new Error('Connect your email in Settings.');
  const lease = await claim('run:gmail','lease',4*60_000,generation);
  if (!lease) return;
  let accepted = 0, urgent = 0, next = null;
  try {
    const request = api ?? graphHttp(await getMailToken({provider:'outlook'}),signal);
    const check = async () => {
      signal?.throwIfAborted();
      const current = await settings();
      if (!current.gmail || (generation != null && (current.generation !== generation || current.mode !== 'Active'))) throw new Error('Mail sync cancelled.');
    };
    const state = (await db.runtime.get('outlook-cursor')) ?? {};
    const since = new Date(Math.max(mailSince(config),Date.parse(state.after ?? '') || 0)).toISOString();
    const select = 'id,conversationId,subject,from,bodyPreview,body,receivedDateTime,isRead,webLink';
    next = state.nextLink ?? '/me/mailFolders/inbox/messages?$filter='+encodeURIComponent('receivedDateTime ge '+since)+
      '&$orderby=receivedDateTime asc&$top=50&$select='+select;
    let after = state.after;
    for (let page=0; page<3 && next; page++) {
      await check();
      const batch = await request(next);
      const apps = await db.applications.toArray(), senders = await mailSenders();
      for (const row of batch.value ?? []) {
        await check();
        const message = await outlookMessage(row);
        after = message.at;
        if (Date.parse(message.at) < mailSince(config) || await db.events.where('messageId').equals(message.id).first()) continue;
        const recorded = await recordMail(message,{apps,ai,generation,senders});
        if (recorded) { accepted++; if (recorded.event.urgent) urgent++; }
      }
      next = typeof batch['@odata.nextLink'] === 'string' ? batch['@odata.nextLink'] : null;
      await guarded(generation,[db.runtime],()=>db.runtime.put({id:'outlook-cursor',kind:'gmail',after,nextLink:next}));
    }
    await check();
    // Outlook's inbox does not hold the user's replies: open actions look for one in Sent Items.
    await closeAnsweredOutlook(request,generation);
    if (notify) await notify(generation);
    return {accepted,urgent,hasMore:!!next};
  } finally { await release('run:gmail',lease); }
}

// Any other mailbox: paste a message or drop a saved .eml file (spec 7).
function decodePart(body,encoding) {
  if (/base64/i.test(encoding ?? '')) {
    try { return new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\s+/g,'')),c=>c.charCodeAt(0))); } catch { return body; }
  }
  if (/quoted-printable/i.test(encoding ?? '')) {
    const bytes = body.replace(/=\r?\n/g,'').replace(/=([\dA-F]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
    try { return new TextDecoder().decode(Uint8Array.from(bytes,c=>c.charCodeAt(0))); } catch { return bytes; }
  }
  return body;
}
export function parseMailText(raw) {
  const text = String(raw ?? '').replace(/\r\n/g,'\n').slice(0,2_000_000);
  const split = text.indexOf('\n\n');
  const headBlock = split > 0 ? text.slice(0,split) : '';
  const headers = {};
  if (/^(?:[\w-]+:.*(?:\n[ \t].*)*\n?)+$/.test(headBlock) && /^(?:subject|from|date|received|message-id|mime-version):/im.test(headBlock)) {
    for (const [,name,value] of headBlock.replace(/\n[ \t]+/g,' ').matchAll(/^([\w-]+):\s*(.*)$/gm)) headers[name.toLowerCase()] ??= value;
  }
  let body = Object.keys(headers).length ? text.slice(split+2) : text;
  const boundary = /boundary="?([^";]+)"?/i.exec(headers['content-type'] ?? '')?.[1];
  if (boundary) {
    const part = body.split('--'+boundary).find(chunk=>/content-type:\s*text\/plain/i.test(chunk)) ?? body.split('--'+boundary).find(chunk=>/content-type:\s*text\/html/i.test(chunk));
    if (part) {
      const at = part.replace(/\r\n/g,'\n').indexOf('\n\n');
      const encoding = /content-transfer-encoding:\s*([\w-]+)/i.exec(part.slice(0,at))?.[1];
      body = decodePart(part.slice(at+2),encoding);
    }
  } else body = decodePart(body,headers['content-transfer-encoding']);
  body = body.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ');
  const lines = body.split('\n').map(trim).filter(Boolean);
  const subject = trim(headers.subject ?? lines.shift() ?? '').replace(/=\?[^?]+\?[BQ]\?[^?]*\?=/gi,'').slice(0,250);
  const date = Date.parse(headers.date ?? '');
  return {subject,from:trim(headers.from ?? '').slice(0,250),at:Number.isFinite(date)?new Date(date).toISOString():new Date().toISOString(),
    snippet:trim(lines.join(' ')).slice(0,800),text:mailText(lines.join('\n'))};
}
export async function addMail(raw,{ai}={}) {
  const parsed = parseMailText(raw);
  if (!parsed.subject && !parsed.snippet) throw new Error('Paste the email subject and text, or choose a saved .eml file.');
  const id = 'm'+(await hash(parsed.subject+'\n'+parsed.from+'\n'+parsed.snippet)).slice(0,40);
  if (await db.events.where('messageId').equals(id).first()) return {duplicate:true};
  const message = {...parsed,provider:'manual',id,threadId:id};
  const recorded = await recordMail(message,{apps:await db.applications.toArray(),ai});
  if (!recorded || recorded.application || !ai?.matchEmails) return {event:recorded?.event??null,application:recorded?.application??null};
  await relinkMail(null,{ai});
  const event=await db.events.get(recorded.event.id);
  return {event,application:event?.applicationId?await db.applications.get(event.applicationId):null};
}
