/* NBA Prop Lab: persistence.
   Local: IndexedDB (falls back to memory). Cloud: the artifact's private per-viewer `db` space, when the viewer is signed in,
   so the data file uploaded on a computer is also there on a phone, and the tracker survives a cleared browser.
   Every cloud call is optional and wrapped: if it fails, the page keeps working from local storage. */
(function () {
  'use strict';
  const mem = {};
  let idb = null;
  const cloud = { state: 'off', db: null, uid: null, msg: '', dl: null };
  const subs = [];

  function openIdb() {
    return new Promise((res) => {
      try {
        const r = indexedDB.open('nba-prop-lab', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
        r.onblocked = () => res(null);
        setTimeout(() => res(null), 3000);
      } catch (e) { res(null); }
    });
  }
  const kvGet = (k) => new Promise((res) => {
    if (!idb) { let v = mem[k]; if (v === undefined) { try { const t = localStorage.getItem('npl:' + k); if (t) v = JSON.parse(t); } catch (e) { /* storage unavailable */ } } return res(v); }
    try { const q = idb.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch (e) { res(undefined); }
  });
  const kvSet = (k, v) => new Promise((res) => {
    mem[k] = v;
    if (!idb) { try { localStorage.setItem('npl:' + k, JSON.stringify(v)); return res(true); } catch (e) { return res(false); } }
    try { const t = idb.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); } catch (e) { res(false); }
  });
  const kvDel = (k) => new Promise((res) => {
    delete mem[k];
    if (!idb) { try { localStorage.removeItem('npl:' + k); } catch (e) { /* ignore */ } return res(); }
    try { const t = idb.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => res(); t.onerror = () => res(); } catch (e) { res(); }
  });

  /* ---------- compression helpers for the cloud copy of the data file ---------- */
  const hasGz = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
  async function gz(text) { const cs = new CompressionStream('gzip'); const w = cs.writable.getWriter(); w.write(new TextEncoder().encode(text)); w.close(); return new Uint8Array(await new Response(cs.readable).arrayBuffer()); }
  async function gunz(u8) { const ds = new DecompressionStream('gzip'); const w = ds.writable.getWriter(); w.write(u8); w.close(); return new Response(ds.readable).text(); }
  function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function fromB64(b) { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);

  async function init() {
    idb = await openIdb();
    initCloud();
  }
  async function initCloud() {
    try {
      if (typeof claude === 'undefined' || !claude.use) return;
      cloud.state = 'connecting';
      const [db, user] = await withTimeout(Promise.all([claude.use('db'), claude.use('user')]), 12000, 'cloud connect');
      const uid = user ? await user.id() : null;
      if (!db || !uid) { cloud.state = 'off'; cloud.msg = 'Not signed in, so data stays on this device.'; return notify(); }
      cloud.db = db; cloud.uid = uid; cloud.state = 'on';
      try { cloud.dl = await claude.use('downloads'); } catch (e) { cloud.dl = null; }
    } catch (e) { cloud.state = 'error'; cloud.msg = String((e && e.message) || e); }
    notify();
  }
  const notify = () => subs.forEach((f) => { try { f(cloud); } catch (e) { /* ignore */ } });
  const onCloud = (f) => { subs.push(f); if (cloud.state === 'on' || cloud.state === 'error' || cloud.state === 'off') f(cloud); };

  /* ---------- dataset: local first, cloud copy in chunks ---------- */
  const dsCol = () => cloud.db.collection('data/users/' + cloud.uid + '/lists/dataset');
  async function getDataset() { const v = await kvGet('dataset'); return v && v.text ? v : null; }
  async function saveDataset(text, gen) { await kvSet('dataset', { text, gen, saved: Date.now() }); }
  async function cloudDatasetMeta() {
    if (cloud.state !== 'on') return null;
    try { const s = await withTimeout(dsCol().doc('meta').get(), 15000, 'cloud read'); return s.exists ? s.data() : s.metadata && s.metadata.fromCache ? undefined : null; } catch (e) { return undefined; }
  }
  async function cloudSaveDataset(text, gen) {
    if (cloud.state !== 'on') return false;
    const col = dsCol();
    let old = 0; try { const m = await col.doc('meta').get(); if (m.exists) old = m.data().n || 0; } catch (e) { /* first save */ }
    const bytes = hasGz ? await gz(text) : null, payload = bytes ? toB64(bytes) : text, CH = 180000, parts = [];
    for (let i = 0; i < payload.length; i += CH) parts.push(payload.slice(i, i + CH));
    for (let i = 0; i < parts.length; i++) await col.doc('c' + i).set({ i, s: parts[i] });
    await col.doc('meta').set({ n: parts.length, gz: !!bytes, gen, size: text.length, saved: Date.now() });
    for (let i = parts.length; i < old; i++) { try { await col.doc('c' + i).delete(); } catch (e) { /* ignore */ } }
    return true;
  }
  async function cloudLoadDataset(meta) {
    const col = dsCol(), snaps = await withTimeout(Promise.all(Array.from({ length: meta.n }, (_, i) => col.doc('c' + i).get())), 30000, 'cloud read');
    if (snaps.some((s) => !s.exists)) throw new Error('cloud copy is incomplete');
    const payload = snaps.map((s) => s.data().s).join('');
    return meta.gz ? gunz(fromB64(payload)) : payload;
  }

  /* ---------- lines (PrizePicks lines the user entered) ---------- */
  const getLines = async () => (await kvGet('lines')) || { items: [], ts: null, src: '' };
  const saveLines = (v) => kvSet('lines', v);

  /* ---------- tracker ---------- */
  let entries = [];
  const trackSubs = [];
  const emitTrack = () => trackSubs.forEach((f) => { try { f(entries.slice()); } catch (e) { /* ignore */ } });
  async function loadTracker() { entries = (await kvGet('tracker')) || []; return entries.slice(); }
  const persistTracker = () => kvSet('tracker', entries);
  function onTracker(f) { trackSubs.push(f); }
  let unsub = null, migrated = false;
  function startTrackerSync() {
    if (cloud.state !== 'on' || unsub) return;
    try {
      unsub = cloud.db.collection('data/users/' + cloud.uid).onSnapshot((snap) => {
        const remote = new Map(snap.docs.map((d) => [d.id, Object.assign({}, d.data())]));
        const definitive = !snap.metadata.fromCache;
        const local = new Map(entries.map((e) => [e.id, e]));
        remote.forEach((v, id) => local.set(id, v));
        entries = [...local.values()];
        if (definitive && !migrated) { migrated = true; entries.forEach((e) => { if (!remote.has(e.id)) cloud.db.doc('data/users/' + cloud.uid + '/' + e.id).set(e).catch(() => {}); }); }
        persistTracker(); emitTrack();
      }, () => { /* terminal listener error: keep working locally */ });
    } catch (e) { /* ignore */ }
  }
  async function putEntry(e) {
    const i = entries.findIndex((x) => x.id === e.id);
    if (i >= 0) entries[i] = e; else entries.push(e);
    await persistTracker(); emitTrack();
    if (cloud.state === 'on') { try { await cloud.db.doc('data/users/' + cloud.uid + '/' + e.id).set(e); } catch (err) { /* local copy is kept */ } }
  }
  async function removeEntry(id) {
    entries = entries.filter((x) => x.id !== id);
    await persistTracker(); emitTrack();
    if (cloud.state === 'on') { try { await cloud.db.doc('data/users/' + cloud.uid + '/' + id).delete(); } catch (err) { /* ignore */ } }
  }
  async function replaceAllEntries(list) {
    const ids = new Set(list.map((e) => e.id)), drop = entries.filter((e) => !ids.has(e.id));
    entries = list.slice(); await persistTracker(); emitTrack();
    if (cloud.state === 'on') { for (const e of entries) { try { await cloud.db.doc('data/users/' + cloud.uid + '/' + e.id).set(e); } catch (err) { /* ignore */ } } for (const e of drop) { try { await cloud.db.doc('data/users/' + cloud.uid + '/' + e.id).delete(); } catch (err) { /* ignore */ } } }
  }

  async function download(filename, data) {
    if (!cloud.dl) { try { cloud.dl = await claude.use('downloads'); } catch (e) { cloud.dl = null; } }
    if (!cloud.dl) throw new Error('unavailable');
    return cloud.dl.save({ filename, data });
  }
  async function clearLocal() { await Promise.all(['dataset', 'lines'].map(kvDel)); }

  window.Store = { init, storageAvailable: () => { if (idb) return true; try { localStorage.setItem('npl:probe', '1'); localStorage.removeItem('npl:probe'); return true; } catch(e) { return false; } }, cloud, onCloud, getDataset, saveDataset, cloudDatasetMeta, cloudSaveDataset, cloudLoadDataset, getLines, saveLines,
    loadTracker, onTracker, startTrackerSync, putEntry, removeEntry, replaceAllEntries, download, clearLocal, entries: () => entries.slice() };
})();
