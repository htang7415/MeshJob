export const LEVELS=['Intern','Entry','Mid','Senior','Staff+','Manager'];
const LEGACY_LEVELS={internship:['Intern'],'entry level':['Entry'],associate:['Entry'],'mid senior level':['Mid','Senior','Staff+'],
  director:['Manager'],executive:['Manager'],junior:['Entry'],'new grad':['Entry'],'early career':['Entry'],'mid level':['Mid'],
  staff:['Staff+'],principal:['Staff+'],lead:['Senior'],senior:['Senior']};
const key=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+]+/gu,' ').trim();
const RANGE=/^\s*(.+?)\s*[–—]\s*(.+?)\s*$/;
export function normalizeLevels(values) {
  const out=new Set();
  for(const value of [values??[]].flat()) {
    // A posting open to several levels is written as a range, "Senior–Staff+".
    const range=RANGE.exec(String(value??''))?.slice(1).map(end=>LEVELS.indexOf(LEVELS.find(level=>key(level)===key(end))));
    if(range&&range.every(index=>index>=0)) {LEVELS.slice(Math.min(...range),Math.max(...range)+1).forEach(level=>out.add(level));continue;}
    const direct=LEVELS.find(level=>key(level)===key(value));
    if(direct) out.add(direct);
    else for(const level of LEGACY_LEVELS[key(value)]??[]) out.add(level);
  }
  return LEVELS.filter(level=>out.has(level));
}
export function levelRange(values) {
  const levels=normalizeLevels(values);
  return levels.length>1?levels[0]+'–'+levels.at(-1):levels[0]??'';
}
// The level to apply at: of a posting's range, the one level the user looks for; otherwise the range stays.
export function appliedLevel(value,preferred) {
  const levels=normalizeLevels(value), within=levels.filter(level=>normalizeLevels(preferred).includes(level));
  return levels.length>1&&within.length===1?within[0]:value??'';
}
// A level read later replaces the one already known only when it is a range that contains it.
export function widerLevel(known,read) {
  const before=normalizeLevels(known), after=normalizeLevels(read);
  return !known?read||'':after.length>before.length&&before.every(level=>after.includes(level))?read:known;
}
export const EMPLOYMENT_TYPES=['Full-time','Part-time','Contract','Temporary','Internship','Volunteer','Other'];
export const WORKPLACE_TYPES=['On-site','Hybrid','Remote'];
export const PRIORITIES=['High','Medium','Low'];
export const US_REGION_OPTIONS='Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,District of Columbia,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming'.split(',');
