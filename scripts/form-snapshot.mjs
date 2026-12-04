// Runs in the inspected document. Keep current control state and remove executable site code.
export function serializeFormSnapshot({ats,owned=[],formUrl}={},source=document) {
  const writeDocument=(doc,rootDocument=false)=>{
    const copy=doc.implementation.createHTMLDocument('');
    const stylesheet=(owner,sheet)=>{
      try {
        const css=[...sheet.cssRules].map(rule=>rule.cssText)
          .filter(rule=>!/^@import\b/i.test(rule)).join('\n');
        const style=owner.createElement('style');
        style.textContent=css.replace(/<\/style/gi,'<\\/style');
        return style;
      } catch {return null;}
    };
    const appendSheets=(parent,sheets)=>{
      for(const sheet of sheets??[]) {
        const style=stylesheet(copy,sheet);
        if(style) parent.append(style);
      }
    };
    const clone=node=>{
      if(node.nodeType!==1) return copy.importNode(node,false);
      const tag=node.localName;
      if(tag==='script'&&node.getAttribute('type')!=='application/ld+json'||
        ['base','object','embed','portal'].includes(tag)||tag==='meta'&&node.hasAttribute('http-equiv')) return null;
      if(tag==='link') return node.rel==='stylesheet'&&node.sheet?stylesheet(copy,node.sheet):null;
      const element=copy.importNode(node,false);
      if(doc.URL===formUrl&&owned.some(row=>row.domId?node.id===row.domId:row.name&&node.name===row.name)) {
        element.setAttribute('data-meshjob-snapshot-owned','');
      }
      for(const {name,value} of [...element.attributes]) {
        if(/^on/i.test(name)||['src','srcset','srcdoc','action','formaction','ping','autofocus'].includes(name)||
          /^(?:javascript|vbscript):/i.test(value.trim())) element.removeAttribute(name);
      }
      const view=doc.defaultView;
      if(view&&node.namespaceURI==='http://www.w3.org/1999/xhtml'&&
        !['head','meta','title','style','script','template'].includes(tag)) {
        const style=view.getComputedStyle(node);
        if(style.display==='none') element.style.setProperty('display','none','important');
        if(style.visibility!=='visible') element.style.setProperty('visibility',style.visibility,'important');
      }
      if(tag==='iframe') {
        try {
          if(node.contentDocument?.documentElement) {
            element.removeAttribute('sandbox');
            if(/^https:\/\//i.test(node.contentDocument.URL)) {
              element.setAttribute('data-meshjob-snapshot-frame',node.contentDocument.URL);
            }
            element.setAttribute('srcdoc',writeDocument(node.contentDocument));
          }
        } catch { /* Cross-origin frame. */ }
        return element;
      }
      if(tag==='input') {
        if(['file','password','hidden'].includes(node.type)) {
          if(node.type!=='hidden') element.removeAttribute('value');
          if(node.type==='file'&&node.files?.length) {
            element.setAttribute('data-meshjob-snapshot-files',JSON.stringify([...node.files].map(file=>file.name)));
          }
        } else element.setAttribute('value',node.value);
        if(['checkbox','radio'].includes(node.type)) element.toggleAttribute('checked',node.checked);
        if(node.indeterminate) element.setAttribute('data-meshjob-snapshot-indeterminate','');
        return element;
      }
      if(tag==='option') element.toggleAttribute('selected',node.selected);
      if(tag==='textarea') {
        // HTML parsing consumes the first newline immediately after a textarea start tag.
        element.textContent=node.value.startsWith('\n')?'\n'+node.value:node.value;
        return element;
      }
      if(tag==='select'&&node.selectedIndex===-1) element.setAttribute('data-meshjob-snapshot-unselected','');
      if(node.shadowRoot) {
        const template=copy.createElement('template');
        template.setAttribute('shadowrootmode','open');
        template.toggleAttribute('shadowrootdelegatesfocus',node.shadowRoot.delegatesFocus);
        copyChildren(node.shadowRoot,template.content);
        appendSheets(template.content,node.shadowRoot.adoptedStyleSheets);
        element.append(template);
      }
      copyChildren(tag==='template'?node.content:node,tag==='template'?element.content:element);
      return element;
    };
    function copyChildren(from,to) {
      for(const child of from.childNodes) {
        const item=clone(child);
        if(item) to.append(item);
      }
    }
    copy.replaceChild(clone(doc.documentElement),copy.documentElement);
    appendSheets(copy.head,doc.adoptedStyleSheets);
    const policy=copy.createElement('meta');
    policy.setAttribute('http-equiv','Content-Security-Policy');
    policy.content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-src 'self' about:; base-uri 'none'; form-action 'none'";
    copy.head.prepend(policy);
    if(rootDocument) {
      const marker=copy.createElement('meta');
      marker.name='meshjob-snapshot';
      const address=new URL(doc.URL);
      marker.content=JSON.stringify({ats,url:address.origin+address.pathname});
      copy.head.prepend(marker);
    }
    return '<!doctype html>\n'+copy.documentElement.outerHTML;
  };
  return writeDocument(source,true);
}
