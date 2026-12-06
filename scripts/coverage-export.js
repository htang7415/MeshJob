// MeshJob read-only coverage export for scripts/coverage-check.mjs. Paste into the DevTools console of the MeshJob Dashboard.
// Opens the 'meshjob' IndexedDB read-only, writes nothing, sends nothing, and downloads one JSON file.
(async () => {
  const cut = (v, d = 0) => {
    if (typeof v === 'string') return v.length > 300 ? v.slice(0, 300) + '…[' + v.length + ']' : v;
    if (Array.isArray(v)) return v.length > 40 ? [...v.slice(0, 40).map(x => cut(x, d + 1)), '…[' + v.length + ']'] : v.map(x => cut(x, d + 1));
    if (v && typeof v === 'object') {
      if (d > 4) return '[object]';
      const o = {};
      for (const [k, x] of Object.entries(v)) o[k] = cut(x, d + 1);
      return o;
    }
    return v;
  };
  const drop = (row, keys) => { const o = { ...row }; for (const k of keys) if (k in o) o[k] = o[k] == null ? o[k] : '[dropped]'; return o; };
  const db = await new Promise((ok, fail) => { const r = indexedDB.open('meshjob'); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); r.onupgradeneeded = () => { r.transaction.abort(); fail(new Error('no meshjob database here')); }; });
  const all = name => new Promise((ok, fail) => {
    if (!db.objectStoreNames.contains(name)) return ok([]);
    const r = db.transaction(name, 'readonly').objectStore(name).getAll();
    r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
  });
  const [settings, sources, jobs, directory, runtime, applications] = await Promise.all(
    ['settings', 'sources', 'jobs', 'directory', 'runtime', 'applications'].map(all));
  const out = {
    format: 'meshjob-coverage-export/1',
    exportedAt: new Date().toISOString(),
    extensionVersion: chrome.runtime?.getManifest?.().version ?? null,
    dbVersion: db.version,
    counts: { sources: sources.length, jobs: jobs.length, directory: directory.length, runtime: runtime.length, applications: applications.length },
    preferences: cut(settings.find(s => s.id === 'settings')?.preferences ?? null),
    sources: sources.map(s => cut({ ...s, indexSeen: s.indexSeen ? Object.keys(s.indexSeen).length : s.indexSeen, indexNew: Array.isArray(s.indexNew) ? s.indexNew.length : s.indexNew })),
    jobs: jobs.map(j => cut(drop(j, ['jd', 'description', 'descriptionHtml', 'html', 'content', 'match', 'notes', 'materials', 'resume', 'coverLetter']))),
    directory: directory.map(r => cut(r)),
    runtime: runtime.filter(r => r.kind !== 'score').map(r => cut(r)),
    applications: applications.map(a => ({ id: a.id, jobId: a.jobId, status: a.status, appliedAt: a.appliedAt, company: a.company ?? null }))
  };
  db.close();
  const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'meshjob-coverage-export-' + out.exportedAt.slice(0, 10) + '.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  console.log('MeshJob coverage export downloaded:', a.download, out.counts, Math.round(blob.size / 1024) + ' KB');
})();
