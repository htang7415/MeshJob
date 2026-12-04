// Run in an extension Dashboard or service-worker DevTools console.
(async()=>{
  const worker=typeof document==='undefined';
  const result={version:chrome.runtime.getManifest().version};
  const estimate=await navigator.storage?.estimate?.().catch(()=>null);
  result.storage=estimate?{usage:estimate.usage,quota:estimate.quota,usageDetails:estimate.usageDetails}:null;
  const heap=performance.memory;
  result.jsHeap=heap?{used:heap.usedJSHeapSize,total:heap.totalJSHeapSize,limit:heap.jsHeapSizeLimit}:null;

  const request=operation=>new Promise((resolve,reject)=>{
    operation.onsuccess=()=>resolve(operation.result);
    operation.onerror=()=>reject(operation.error);
  });
  const db=await request(indexedDB.open('meshjob'));
  const store=name=>db.transaction(name).objectStore(name);
  const now=Date.now();
  try {
    result.rows=Object.fromEntries(await Promise.all([...db.objectStoreNames].map(async name=>
      [name,await request(store(name).count())]
    )));
    const scan=(name,read)=>new Promise((resolve,reject)=>{
      const operation=store(name).openCursor();
      operation.onerror=()=>reject(operation.error);
      operation.onsuccess=()=>{
        const cursor=operation.result;
        if (!cursor) return resolve();
        read(cursor.value);
        cursor.continue();
      };
    });
    const kinds=new Map();
    const queues={descriptions:0,descriptionsDue:0,pendingPostings:0,dueSources:0,dueDirectory:0};
    await Promise.all([
      scan('runtime',row=>{
        const kind=row.kind??'(missing kind)';
        kinds.set(kind,(kinds.get(kind)??0)+1);
        if(kind==='candidate'&&row.expiresAt>=now) {
          queues.descriptions++;
          if(row.nextAt<=now) queues.descriptionsDue++;
        }
      }),
      scan('sources',row=>{if(row.enabled&&(!row.nextAt||row.nextAt<=now)) queues.dueSources++;}),
      scan('directory',row=>{if(row.nextAt<=now) queues.dueDirectory++;})
    ]);
    result.runtimeByKind=Object.fromEntries(kinds);
    result.queues=queues;

    let serializedChars=0,descriptionChars=0;
    const scanStart=performance.now();
    await scan('jobs',job=>{
      serializedChars+=JSON.stringify(job).length;
      descriptionChars+=(job.jd??'').length;
      if(job.pendingRead&&job.active) queues.pendingPostings++;
    });
    result.fullJobsScan={ms:Math.round(performance.now()-scanStart),serializedChars,descriptionChars};
  } finally {db.close();}

  if(worker) {
    const last=name=>performance.getEntriesByName(name).at(-1)?.duration??null;
    result.idleTickMs=last('meshjob-idle-tick');
    result.quietActiveTickMs=last('meshjob-quiet-active-tick');
  } else {
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    let blocked=0;
    const observer=new PerformanceObserver(list=>{
      for(const entry of list.getEntries()) blocked+=entry.duration;
    });
    observer.observe({type:'longtask'});
    const initialHash=location.hash;
    result.switch=[];
    try {
      for(const tab of ['tracker','discover','stats','discover','tracker','settings','discover']) {
        if(location.hash==='#'+tab) continue;
        const before=performance.getEntriesByName('meshjob-render').at(-1);
        const start=performance.now();
        blocked=0;
        location.hash='#'+tab;
        while(performance.getEntriesByName('meshjob-render').at(-1)===before&&performance.now()-start<30_000) await wait(5);
        const rendered=performance.getEntriesByName('meshjob-render').at(-1)!==before;
        await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve)));
        result.switch.push({tab,ms:rendered?Math.round(performance.now()-start):null,blockedMs:Math.round(blocked)});
        await wait(2000);
      }
    } finally {
      observer.disconnect();
      location.hash=initialHash;
    }
  }
  console.log(JSON.stringify(result));
  if(typeof copy==='function') copy(JSON.stringify(result));
  return result;
})();
