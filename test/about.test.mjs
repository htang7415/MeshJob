import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.window=new EventTarget();
globalThis.addEventListener=window.addEventListener.bind(window);
const {about}=await import('../src/profile.js');
delete globalThis.window;
delete globalThis.addEventListener;

class Element {
  constructor(tag,text='') {this.tag=tag;this.textContent=text;this.children=[];}
  setAttribute(name,value) {this[name]=value;}
  addEventListener(name,handler) {this[name]=handler;}
  append(...children) {this.children.push(...children);}
  nodes() {return [this,...this.children.flatMap(child=>child.nodes())];}
}

test('store installs omit the ZIP instructions and GitHub update controls',async t=>{
  const manifest={version:'1.5.7',update_url:'https://clients2.google.com/service/update2/crx'};
  globalThis.chrome={runtime:{getManifest:()=>manifest}};
  globalThis.Node=Element;
  globalThis.document={createElement:tag=>new Element(tag),createTextNode:text=>new Element('#text',text)};
  t.after(()=>{
    delete globalThis.chrome;
    delete globalThis.Node;
    delete globalThis.document;
  });
  const fetchLatest=t.mock.method(globalThis,'fetch',async()=>Response.json({tag_name:'v1.5.7'}));

  const store=about().nodes();
  assert.ok(store.some(node=>node.textContent==='Chrome Web Store updates MeshJob automatically.'));
  assert.ok(store.every(node=>!['ol','button','a'].includes(node.tag)));
  assert.equal(fetchLatest.mock.callCount(),0);

  delete manifest.update_url;
  const unpacked=about().nodes();
  assert.ok(unpacked.some(node=>node.tag==='ol'));
  await unpacked.find(node=>node.tag==='button').click();
  assert.match(fetchLatest.mock.calls[0].arguments[0],/^https:\/\/api\.github\.com\/.+\/releases\/latest$/);
});
