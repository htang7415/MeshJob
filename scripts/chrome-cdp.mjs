import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

const minimizedTarget=url=>({url,newWindow:true,background:true,windowState:'minimized'});

export async function emulateActivePage(cdp) {
  await cdp.send('Page.setWebLifecycleState',{state:'active'});
  await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
}

export async function backgroundPage(browser,{headless=false}={}) {
  const context=browser.contexts()[0];
  const url='about:blank#meshjob-'+randomUUID();
  const cdp=await browser.newBrowserCDPSession();
  try {
    const page=context.waitForEvent('page',{
      predicate:page=>page.waitForURL(url,{waitUntil:'commit',timeout:10000}).then(()=>true,()=>false),
      timeout:12000
    });
    // The sole tab in its own window is active for chrome.tabs without activating the window.
    const params=headless?{url,newWindow:true,background:true}:minimizedTarget(url);
    const [created]=await Promise.all([page,cdp.send('Target.createTarget',params)]);
    return created;
  } finally {
    await cdp.detach();
  }
}

// Chrome never takes the screen or focus by default: headless (new headless), or with MESHJOB_HEADED=1 a real
// browser (some career sites refuse headless ones) whose only window is minimized and opened in the background.
// MESHJOB_VISIBLE=1 opens a normal visible window instead.
export function openChrome(executable,profile,{socket=false,stderr=process.stderr,visible=process.env.MESHJOB_VISIBLE==='1',headless=!visible&&process.env.MESHJOB_HEADED!=='1',restoreSession=false,args=[]}={}) {
  const background=!headless&&!visible;
  const child=spawn(executable,[...(headless?['--headless=new']:[]),...(background?['--no-startup-window']:[]),'--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check',
    '--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling',
    '--enable-unsafe-extension-debugging','--remote-debugging-pipe','--user-data-dir='+profile,
    ...(socket?['--remote-debugging-port=0','--remote-debugging-address=127.0.0.1']:[]),
    ...(restoreSession&&!background?['--restore-last-session']:[]),...args,...(background||restoreSession?[]:['about:blank'])],{stdio:['ignore','ignore','pipe','pipe','pipe']});
  const pending=new Map(), listeners=new Set();
  let partial='',nextId=0;
  let debugSocket;
  function cancel(error) {
    for(const [id,request] of pending) {
      clearTimeout(request.timer);request.reject(error);pending.delete(id);
    }
  }
  child.on('error',cancel);
  child.on('exit',()=>cancel(new Error('Disposable Chrome exited.')));
  child.stdio[3].on('error',cancel);
  child.stderr.setEncoding('utf8').on('data',value=>{
    debugSocket ||= /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/.exec(value)?.[1];
    stderr?.write(value);
  });
  child.stdio[4].setEncoding('utf8').on('data',data=>{
    partial+=data;
    const fragments=partial.split('\0');
    partial=fragments.pop();
    for(const fragment of fragments) {
      if(!fragment) continue;
      const message=JSON.parse(fragment);
      if(message.method) for(const listener of listeners) listener(message);
      const request=pending.get(message.id);
      if(!request) continue;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if(message.error) request.reject(new Error(request.method+' '+message.error.message));
      else request.resolve(message.result);
    }
  });
  function send(method,params={},sessionId,timeout=30000) {
    // A page opened in the background in a minimized window does not activate Chrome (macOS focus stays put).
    if(background&&method==='Target.createTarget') params={...params,...minimizedTarget(params.url)};
    return new Promise((resolve,reject)=>{
      const id=++nextId;
      const timer=setTimeout(()=>{
        pending.delete(id);reject(new Error('Timed out on '+method));
      },timeout);
      pending.set(id,{method,timer,resolve,reject});
      child.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  async function close() {
    if(child.exitCode!=null||child.signalCode!=null) return;
    void send('Browser.close').catch(()=>{});
    const exited=once(child,'exit').catch(()=>{});
    let kill;
    await Promise.race([exited,new Promise(resolve=>{
      kill=setTimeout(()=>{child.kill('SIGTERM');resolve();},3000);
    })]);
    clearTimeout(kill);
  }
  // The first page, for clients that attach to an existing one (Playwright's contexts()[0].pages()).
  if(background) send('Target.createTarget',{url:'about:blank'}).catch(()=>{});
  // on(listener) receives every CDP event ({method, params, sessionId}).
  return {send,close,socketUrl:()=>debugSocket,on:listener=>listeners.add(listener),exited:()=>child.exitCode!=null||child.signalCode!=null};
}
