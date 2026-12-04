// Title matching benchmark on live public titles: several large boards plus the SimplifyJobs New Grad list.
// For each role, a broad keyword pattern marks titles a person searching that role would likely want; the report
// shows how many of them the title rules match (recall) and what they match outside the pattern (to review for
// false positives). Built-in rules only: Claude-suggested aliases are not included.
// node scripts/title-recall.mjs [--details] [--sample "Role Name"]...   (--sample prints 25 random matches for review)
import { collect, detectSource, fetchPublic } from '../src/sources.js';
import { titleMatch } from '../src/domain.js';

const boards = ['https://job-boards.greenhouse.io/stripe','https://job-boards.greenhouse.io/databricks','https://job-boards.greenhouse.io/figma',
  'https://job-boards.greenhouse.io/airbnb','https://jobs.ashbyhq.com/openai','https://jobs.ashbyhq.com/ramp','https://jobs.ashbyhq.com/notion',
  'https://jobs.lever.co/palantir','https://jobs.ashbyhq.com/linear','https://job-boards.greenhouse.io/doordashusa',
  'https://github.com/SimplifyJobs/New-Grad-Positions/blob/dev/.github/scripts/listings.json',
  // Trading firms, for quant roles.
  ...['janestreet','wehrtyou','jumptrading','drweng','optiverus','imc','akunacapital','virtu','towerresearchcapital','pdtpartners'].map(board=>'https://job-boards.greenhouse.io/'+board),
  // Data-heavy consumer, fintech and health companies, for data science roles.
  ...['lyft','instacart','pinterest','robinhood','coinbase','duolingo','affirm','chime','recursionpharmaceuticals','flatironhealth'].map(board=>'https://job-boards.greenhouse.io/'+board),
  // Hardware, aerospace, robotics, biotech and materials companies, for physical engineering and science roles.
  ...['spacex','andurilindustries','relativity','waymo','ginkgobioworks','twistbioscience','lucidmotors','archer','astranis','rocketlab',
    'redwoodmaterials','apptronik','figure','agilityrobotics','formlabs','markforged'].map(board=>'https://job-boards.greenhouse.io/'+board),
  ...['insitro','formenergy','helion','1x'].map(board=>'https://jobs.ashbyhq.com/'+board),
  ...['zoox','hermeus','velo3d'].map(board=>'https://jobs.lever.co/'+board),
  // Sales-led software, for solutions and sales engineers.
  ...['brex','gusto','carta','datadog','samsara','toast','zscaler','cloudflare','mercury','billcom','wise','adyen']
    .map(board=>'https://job-boards.greenhouse.io/'+board),
  ...['plaid','snowflake','deel','airwallex'].map(board=>'https://jobs.ashbyhq.com/'+board),
  // Product design, developer tools and games.
  ...['squarespace','webflow','descript','epicgames','riotgames','bungie','scopely','2k','gitlab'].map(board=>'https://job-boards.greenhouse.io/'+board),
  ...['gamma','runway','niantic'].map(board=>'https://jobs.ashbyhq.com/'+board),
  // Infrastructure and security.
  ...['coreweave','tailscale','huntress','chainguard','okta','socket'].map(board=>'https://job-boards.greenhouse.io/'+board),
  ...['crusoe','lambda','wiz','snyk','1password','secureframe','drata','semgrep'].map(board=>'https://jobs.ashbyhq.com/'+board)];
const roles = {
  'Software Engineer': /\b(software (engineer|developer|development engineer)|(back|front)[- ]?end (engineer|developer)|full[- ]?stack|ios engineer|android (engineer|developer)|web developer|\bswe\b|\bsde\b)/i,
  'Product Manager': /\b(product (manager|management|lead|owner)|\bapm\b)\b/i,
  'Data Scientist': /\b(data scien|applied scien|machine learning scien|decision scien)/i,
  'Product Designer': /\b(product design|ux designer|ui designer|interaction design|experience design)/i,
  'Data Analyst': /\b(data analy|business intelligence|bi analyst|insights analyst)/i,
  'DevOps Engineer': /\b(devops|site reliability|\bsre\b|platform engineer|infrastructure engineer)/i,
  'AI Engineer': /\b(ai engineer|applied ai|ai\/ml engineer|ml engineer|machine learning engineer|llm engineer|genai engineer|generative ai engineer)/i,
  'Machine Learning Engineer': /\b(machine learning engineer|ml engineer|\bmle\b|ai\/ml engineer|machine learning infrastructure|ml infrastructure|ml platform)/i,
  'Forward Deployed Engineer': /\b(forward deployed|\bfde\b)/i,
  'Data Engineer': /\b(data engineer|analytics engineer|data platform engineer|data infrastructure engineer|etl developer|big data engineer)/i,
  'Research Scientist': /\b(research scien|applied scien|machine learning scien|ai scien)/i,
  'Quantitative Researcher': /\bquant(itative)?\s*research/i,
  'Quantitative Trader': /\b(quant(itative)?\s*trad|trader\b|trading (analyst|associate|intern))/i,
  'Quantitative Developer': /\b(quant(itative)?\s*(developer|engineer|software|dev\b)|trading (systems|infrastructure|software) (engineer|developer)|algo(rithmic)? trading (engineer|developer)|strategy developer)/i,
  'Quantitative Analyst': /\bquant(itative)?\s*analy/i,
  'Applied Scientist': /\b(applied scien|machine learning scien|ml scien)/i,
  'Machine Learning Scientist': /\b(machine learning scien|ml scien|applied scien)/i,
  'Statistician': /\b(statistician|statistical (analyst|scientist|programmer)|statistics)\b/i,
  'Biostatistician': /\b(biostatistic|clinical statistic|statistical programmer)/i,
  'Decision Scientist': /\b(decision scien|data scien)/i,
  'Product Analyst': /\b(product analy|product data scien|growth analy)/i,
  'Analytics Manager': /\b(analytics (manager|lead)|manager,? (data |product )?analytics|data science manager|manager,? data science|head of (data|analytics))/i,
  'Data Science Manager': /\b(data science manager|manager,? data science|head of data science|data science (lead|director)|director,? data science)/i,
  'Mechanical Engineer': /\b(mechanical (engineer|design engineer|engineering)|mechatronics engineer)/i,
  'Electrical Engineer': /\b(electrical (engineer|engineering|design engineer)|electronics engineer|power electronics engineer|circuit design engineer)/i,
  'Hardware Engineer': /\b(hardware (engineer|design engineer|development engineer)|asic|fpga|pcb design|board design engineer|silicon (design|validation) engineer)/i,
  'Embedded Engineer': /\b(firmware|embedded (software |systems )?engineer)/i,
  'Process Engineer': /\bprocess (development )?engineer/i,
  'Manufacturing Engineer': /\b(manufacturing (engineer|engineering)|industrial engineer)/i,
  'Aerospace Engineer': /\b(aerospace engineer|propulsion engineer|avionics engineer|gnc engineer|guidance,? navigation|structures engineer|structural analysis engineer)/i,
  'Test Engineer': /\b(test engineer|validation engineer|verification engineer|qualification engineer)/i,
  'Sales Engineer': /\b(sales engineer|solutions engineer|pre-?sales engineer|solutions architect|solutions consultant|customer engineer)/i,
  'UX Researcher': /\b(ux research|user research|design research)/i,
  'Content Designer': /\b(content design|ux writ|ux content)/i,
  'Technical Writer': /\b(technical writ|documentation (writer|engineer)|docs writer)/i,
  'Quality Engineer': /\b(quality engineer|supplier quality|quality engineering)/i,
  // Computer science specialties, to check the software groups closely.
  'Backend Engineer': /\b(back[- ]?end (software )?engineer|software engineer,? (back[- ]?end|server|api)|api engineer)/i,
  'Frontend Engineer': /\b(front[- ]?end (software )?engineer|software engineer,? front[- ]?end|ui engineer|web engineer)/i,
  'Full Stack Engineer': /\bfull[- ]?stack/i,
  'Mobile Engineer': /\b(mobile|ios|android) (software )?(engineer|developer)|software engineer,? (mobile|ios|android)/i,
  'Platform Engineer': /\b(platform engineer|software engineer,? platform)/i,
  'Infrastructure Engineer': /\b(infrastructure engineer|software engineer,? infrastructure)/i,
  'Site Reliability Engineer': /\b(site reliability|\bsre\b)/i,
  'Cloud Engineer': /\bcloud (engineer|infrastructure engineer|platform engineer)/i,
  'QA Engineer': /\b(qa engineer|quality assurance engineer|sdet|test automation engineer|software (development )?engineer in test|automation test engineer)/i,
  'Engineering Manager': /\b(engineering manager|manager,? (software )?engineering|software engineering manager|head of engineering|director,? engineering|vp,? engineering)/i,
  'Developer Advocate': /\b(developer (advocate|relations|experience|evangelist)|devrel)/i,
  'Founding Engineer': /\bfounding (software )?engineer/i,
  'Compiler Engineer': /\bcompiler/i,
  'Graphics Engineer': /\b(graphics|rendering|gpu) (software )?engineer/i,
  'Distributed Systems Engineer': /\bdistributed systems/i,
  'Research Engineer': /\bresearch engineer/i,
  'Gameplay Engineer': /\b(gameplay (engineer|programmer)|game (engineer|programmer|developer)|engine programmer)/i,
  'Security Engineer': /\b(security engineer|security software engineer|product security|application security|appsec|infrastructure security|cloud security|detection engineer)/i,
  'Security Analyst': /\b(security analyst|soc analyst|security operations|threat (analyst|intelligence|hunter)|incident response)/i,
  'Penetration Tester': /\b(penetration test|pentest|offensive security|red team)/i,
  'GRC Analyst': /\b(grc|governance,? risk|security compliance|it compliance)/i,
  'Security Architect': /\bsecurity architect/i,
  'IT Support Specialist': /\b(it support|help ?desk|service desk|desktop support|it (specialist|technician)|end user (support|computing))/i,
  'Systems Administrator': /\b(systems? administrator|sysadmin|linux administrator|windows administrator)/i,
  'Network Engineer': /\bnetwork (engineer|administrator|architect)/i,
  'IT Manager': /\b(it (manager|director|lead)|head of it|director,? it|it operations)\b/i,
  'Database Administrator': /\b(database administrator|\bdba\b|database reliability)/i,
  'IT Engineer': /\b(it engineer|corporate (it|engineering)|it systems engineer|enterprise systems engineer)/i,
  'AI Infra': /\b(ai infrastructure|inference (engineer|performance)|ml (systems|platform)|model (serving|runtime|deployment))/i,
  'Robotics Engineer': /\b(robotics (engineer|software engineer|systems engineer|engineering))/i,
  'Product Design Manager': /\b(product design (manager|director|lead)|(?:manager|director),? product design|ux design (manager|director))/i,
  'Technical Program Manager': /\b(technical program manag|\btpm\b)/i,
  'Product Owner': /\bproduct owner/i,
  'Business Systems Analyst': /\b(business systems analyst|systems analyst)/i,
  'Salesforce Administrator': /\b(salesforce|crm (administrator|developer|analyst))/i,
  'ERP Consultant': /\b(erp|sap|netsuite)\b/i,
  'Support Engineer': /\b(support engineer|technical support|customer engineer|application support)/i,
  'Prompt Engineer': /\bprompt engineer/i,
};
const titles = new Set(), queue = [...boards];
await Promise.all(Array.from({length:6}, async () => {
  while (queue.length) {
    const url = queue.shift();
    try { (await collect(detectSource(url), {fetcher:fetchPublic, full:true})).items.forEach(item => titles.add(item.title)); }
    catch (error) { console.error(url, error.message); }
  }
}));
console.log(`${titles.size} distinct titles\n`);
console.log('role'.padEnd(26) + 'recall'.padStart(8) + 'likely'.padStart(8) + 'outside'.padStart(9));
for (const [role, likely] of Object.entries(roles)) {
  const preferences = {titles:[role]};
  const wanted = [...titles].filter(title => likely.test(title));
  const matched = [...titles].filter(title => titleMatch(title, preferences) !== null);
  const found = wanted.filter(title => titleMatch(title, preferences) !== null).length;
  const outside = matched.filter(title => !likely.test(title));
  console.log(role.padEnd(26) + (wanted.length ? Math.round(100 * found / wanted.length) + '%' : '-').padStart(8) + String(wanted.length).padStart(8) + String(outside.length).padStart(9));
  if (process.argv.includes('--details')) {
    console.log('  missed:', wanted.filter(title => titleMatch(title, preferences) === null).slice(0, 8).join(' | '));
    console.log('  outside:', outside.slice(0, 8).join(' | '));
  }
}
// Manual precision review: a fixed-seed random sample of what a role matches.
for (let index = process.argv.indexOf('--sample'); index > 0; index = process.argv.indexOf('--sample', index + 1)) {
  const role = process.argv[index + 1];
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const matched = [...titles].filter(title => titleMatch(title, {titles:[role]}) !== null).sort().sort(() => random() - 0.5);
  console.log(`\n${role}: ${matched.length} matched, 25 at random`);
  for (const title of matched.slice(0, 25)) console.log('  ' + title.trim());
}
