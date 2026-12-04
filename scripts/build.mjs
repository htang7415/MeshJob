import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { AMAZON_HOSTS, ATS_ORIGINS, LIST_ORIGINS } from '../src/domain.js';
import { ATLASSIAN_BOARD_ORIGINS, JIBE_BOARD_ORIGINS, OFFICIAL_FEED_ORIGINS, ORACLE_BOARD_ORIGINS, PUBLIC_CAREER_INDEXES } from '../src/default-job-boards.js';
import { BUNDLED_LEAD_ORIGINS } from '../src/priority-employers.js';

const root=new URL('../',import.meta.url);
const path=name=>new URL(name,root);
const {version}=JSON.parse(await readFile(path('package.json'),'utf8'));
const store=process.argv.includes('--store');
let key;
if(!store) {
  key=process.env.MESHJOB_EXTENSION_PUBLIC_KEY || (await readFile(path('scripts/extension-public-key.txt'),'utf8')).trim();
  if(!/^[A-Za-z0-9+/]+=*$/.test(key)) throw new Error('Provide a base64 extension public key.');
}
const out=resolve(process.env.MESHJOB_DIST||fileURLToPath(path(store?'dist-store':'dist')));
const zipOutput=process.env.MESHJOB_ZIP||(store?fileURLToPath(path('MeshJob-'+version+'-store.zip')):null);
await mkdir(out,{recursive:true});
await cp(path('assets'),out,{recursive:true});
await Promise.all([
  build({absWorkingDir:fileURLToPath(root),entryPoints:['src/background.js','src/dashboard.js','src/panel.js','src/content.js','src/archive-worker.js'],outdir:out,bundle:true,
    format:'iife',platform:'browser',target:'chrome120',minify:true,legalComments:'linked',charset:'utf8',logLevel:'info'}),
  copyFile(path('node_modules/pdfjs-dist/build/pdf.min.mjs'),resolve(out,'pdf-runtime.mjs')),
  copyFile(path('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),resolve(out,'pdf-worker.mjs')),
  copyFile(path('node_modules/pdfjs-dist/LICENSE'),resolve(out,'PDFJS-LICENSE')),
  copyFile(path('LICENSE'),resolve(out,'LICENSE')),
  copyFile(path('data/directory.json'),resolve(out,'directory.json')),
  copyFile(path('data/h1b.json'),resolve(out,'h1b.json'))
]);
const licensePackages=['dexie','fflate','htmlparser2','dom-serializer','domelementtype','domhandler','domutils','entities','zod'];
const notices=await Promise.all(licensePackages.map(async name=>{
  const directory=path('node_modules/'+name+'/');
  const found=(await readdir(directory)).find(file=>/^licen[cs]e(?:\.|$)/i.test(file));
  if(!found) throw new Error('Missing third-party license for '+name);
  const info=JSON.parse(await readFile(new URL('package.json',directory),'utf8'));
  return name+' '+info.version+'\n\n'+(await readFile(new URL(found,directory),'utf8')).trim();
}));
await writeFile(resolve(out,'THIRD_PARTY_NOTICES.txt'),notices.join('\n\n'+('-'.repeat(72))+'\n\n')+'\n');
const manifest={
  manifest_version:3,name:'MeshJob',version,...(store?{}:{key}),description:'Find jobs early, fill applications accurately, and track your search locally.',
  minimum_chrome_version:'120',permissions:['activeTab','scripting','storage','alarms','notifications','sidePanel','declarativeContent'],
  optional_permissions:['identity','webNavigation'],optional_host_permissions:['https://*/*'],
  host_permissions:[...ATS_ORIGINS,...LIST_ORIGINS,...PUBLIC_CAREER_INDEXES.map(source=>source.origin+'/*'),...ORACLE_BOARD_ORIGINS,...JIBE_BOARD_ORIGINS,...ATLASSIAN_BOARD_ORIGINS,...OFFICIAL_FEED_ORIGINS,...BUNDLED_LEAD_ORIGINS],
  content_scripts:[{matches:AMAZON_HOSTS.flatMap(host=>[
    'https://'+host+'/applicant/jobs/*/apply*','https://'+host+'/*/applicant/jobs/*/apply*'
  ]),js:['content.js']}],
  action:{default_title:'Open MeshJob',default_icon:{16:'icons/icon16.png',32:'icons/icon32.png'}},
  icons:{16:'icons/icon16.png',32:'icons/icon32.png',48:'icons/icon48.png',128:'icons/icon128.png'},
  background:{service_worker:'background.js'},side_panel:{default_path:'panel.html'},
  commands:{_execute_action:{suggested_key:{default:'Alt+Shift+M'},description:'Open MeshJob beside the page'},
    'open-full-view':{suggested_key:{default:'Alt+Shift+F'},description:'Open the MeshJob Dashboard'}},
  content_security_policy:{extension_pages:"script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}
};
await writeFile(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
if(zipOutput) {
  async function collect(directory,prefix='') {
    const entries=await readdir(directory,{withFileTypes:true});
    const flat={};
    for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
      const file=resolve(directory,entry.name),name=prefix+entry.name;
      if(entry.isDirectory()) Object.assign(flat,await collect(file,name+'/'));
      else flat[name]=[new Uint8Array(await readFile(file)),{mtime:new Date(1980,0,1)}];
    }
    return flat;
  }
  const zipPath=resolve(zipOutput);
  const zip=zipSync(await collect(out),{level:9});
  await writeFile(zipPath,zip);
  console.log(`ZIP: ${zipPath}`);
  console.log(`SHA-256: ${createHash('sha256').update(zip).digest('hex')}`);
}
