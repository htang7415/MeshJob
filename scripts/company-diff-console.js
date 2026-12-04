// Run in the MeshJob Dashboard or service worker DevTools console.
(async()=>{
  const result=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('meshjob');
    open.onupgradeneeded=()=>open.transaction.abort();
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>resolve(open.result);
  });
  try {
    const tx=result.transaction(['applications','jobs'],'readonly');
    const all=name=>new Promise((resolve,reject)=>{
      const request=tx.objectStore(name).getAll();
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const [applications,jobs]=await Promise.all([all('applications'),all('jobs')]);
    const byId=new Map(jobs.map(job=>[job.id,job]));
    console.table(applications.flatMap(app=>{
      const job=byId.get(app.jobId);
      if(!job||app.company===job.company) return [];
      return [{applicationId:app.id,jobId:job.id,title:app.title,applicationCompany:app.company,jobCompany:job.company}];
    }));
  } finally {
    result.close();
  }
})();
