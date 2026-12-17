/* AndrezPicks local profile. No authentication or remote storage is implied. */
(function () {
  'use strict';
  const App = window.App, { S, E, St, esc } = App;
  const KEY = 'ap-profile-v1';
  const defaults = JSON.parse(JSON.stringify({ az: S.az, pf: S.pf, pair: S.pair }));
  let profile = { name: '', preferences: {} }, saveTimer;
  const str = (x, max=100) => typeof x === 'string' ? x.slice(0,max) : '';
  const stat = k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(E.STAT_BY_KEY,k);
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  function cleanPrefs(p) {
    const result = {};
    for (const group of ['az','pf','pair']) {
      result[group] = { ...defaults[group] };
      const src = p?.[group];
      if (!object(src)) continue;
      for (const [k, v] of Object.entries(defaults[group])) {
        const x = src[k];
        if (typeof v === 'string' && typeof x === 'string') result[group][k] = str(x, 160);
        else if (typeof v === 'number' && Number.isFinite(x)) result[group][k] = x;
        else if (typeof v === 'boolean' && typeof x === 'boolean') result[group][k] = x;
      }
    }
    if (!stat(result.az.key)) result.az.key = defaults.az.key;
    if (result.pf.stat && !stat(result.pf.stat)) result.pf.stat = '';
    if (![5,10,15,20].includes(result.pf.hitWin)) result.pf.hitWin = 10;
    if (!['conf','prob','hit','gap','name'].includes(result.pf.sort)) result.pf.sort='conf';
    if (!['','sgo','saved'].includes(result.pf.source)) result.pf.source='';
    if (!['','OVER','UNDER'].includes(result.pf.side)) result.pf.side='';
    if (!Number.isInteger(result.az.win) || result.az.win < 0 || result.az.win > 1000) result.az.win=20;
    if (p?.tab==='trends' && App.views.top5) result.tab='top5'; else if (typeof p?.tab !== 'string' || !Object.prototype.hasOwnProperty.call(App.views,p.tab)) result.tab='today'; else result.tab=p.tab;
    return result;
  }
  function prefs() { return cleanPrefs({ az: S.az, pf: S.pf, pair: S.pair, tab: S.tab === 'profile' ? (profile.preferences.tab || 'today') : S.tab }); }
  function applyPrefs(p) {
    const v=cleanPrefs(p);
    Object.assign(S.az,v.az); Object.assign(S.pf,v.pf); Object.assign(S.pair,v.pair);
    S.tab=v.tab;
  }
  function persist() {
    try { localStorage.setItem(KEY,JSON.stringify(profile)); return true; } catch(e) { return false; }
  }
  function savePreferences() { profile.preferences=prefs(); return persist(); }
  function updateHeader() {
    const label=document.querySelector('#profileLabel'), avatar=document.querySelector('#profileAvatar'), button=document.querySelector('#profileButton');
    if (label) label.textContent=profile.name || 'Profile';
    if (avatar) avatar.textContent=(profile.name.trim().charAt(0) || 'A').toUpperCase();
    if (button) { button.title=profile.name ? profile.name + ' · Local profile' : 'Local profile'; button.setAttribute('aria-label',button.title); }
  }
  function updateRefreshStatus() {
    const el=document.querySelector('#refreshStatus');
    if (!el) return;
    const s=S.refreshStatus || {};
    el.textContent=(s.error || (S.pendingStats ? 'New stats ready — check now to apply.' : 'No newer published stats waiting.')) + (s.checked ? ' Last checked ' + new Date(s.checked).toLocaleTimeString() + '.' : ' First check pending.');
  }
  function init() {
    try { const raw=JSON.parse(localStorage.getItem(KEY)); if(object(raw)) profile={name:str(raw.name,40), preferences:cleanPrefs(raw.preferences)}; } catch(e) { /* local storage unavailable */ }
    applyPrefs(profile.preferences);
    updateHeader();
    const remember = () => { clearTimeout(saveTimer); saveTimer=setTimeout(savePreferences,200); };
    for (const event of ['input','change','click']) document.addEventListener(event,remember);
    window.addEventListener('pagehide',savePreferences);
  }
  function validId(id) { return typeof id==='string' && id.length > 0 && id.length <= 160 && /^[a-zA-Z0-9_.:-]+$/.test(id); }
  // Validate before writing any saved data. Only explicitly supported fields are accepted.
  function validateBackup(raw) {
    if (!object(raw) || raw.format !== 'andrezpicks-profile' || raw.version !== 1 || !object(raw.profile) || !object(raw.lists) || !object(raw.lines) || !Array.isArray(raw.tracker) || !Array.isArray(raw.lists.favorites) || !Array.isArray(raw.lists.comparison) || !Array.isArray(raw.lines.items)) throw Error('Not a supported AndrezPicks backup.');
    const { favorites, comparison } = raw.lists;
    if (favorites.length>10000 || comparison.length>10000 || raw.lines.items.length>10000 || raw.tracker.length>10000) throw Error('Backup exceeds the supported size.');
    if (!favorites.every(validId) || !comparison.every(x=>object(x)&&validId(x.id)&&stat(x.key))) throw Error('Invalid favorite or comparison data.');
    const lines = raw.lines.items.map(x=>{
      if (!object(x)||!validId(x.id)||!validId(x.pid)||!stat(x.key)||!Number.isFinite(x.line)) throw Error('Invalid saved line.');
      return {id:x.id,pid:x.pid,key:x.key,line:x.line,src:x.src==='book'?'book':'manual',ts:Number.isFinite(x.ts)?x.ts:Date.now()};
    });
    const tracker = raw.tracker.map(x=>{
      if (!object(x)||!validId(x.id)||!validId(x.pid)||!stat(x.key)||!['OVER','UNDER'].includes(x.side)||!Number.isFinite(x.line)||!Number.isFinite(x.prob)||x.prob<0||x.prob>1||!Number.isFinite(x.conf)||typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)) throw Error('Invalid saved tracker item.');
      const result = x.result && ['HIT','MISS','PUSH','DNP','PEND'].includes(x.result.outcome) ? { outcome:x.result.outcome,value:Number.isFinite(x.result.value)?x.result.value:null,graded:Number.isFinite(x.result.graded)?x.result.graded:null } : null;
      return {id:x.id,pid:x.pid,key:x.key,line:x.line,side:x.side,date:x.date,name:str(x.name),team:str(x.team,10),prob:x.prob,conf:x.conf,src:x.src==='book'?'book':'manual',created:Number.isFinite(x.created)?x.created:0,result,v:1};
    });
    return {profile:{name:str(raw.profile.name,40),preferences:cleanPrefs(raw.profile.preferences)},lists:{favorites:[...new Set(favorites)],comparison:comparison.map(x=>({id:x.id,key:x.key}))},lines:{items:lines,ts:Number.isFinite(raw.lines.ts)?raw.lines.ts:null,src:raw.lines.src==='book'?'book':'manual'},tracker};
  }
  async function backup() {
    savePreferences();
    return {format:'andrezpicks-profile',version:1,exportedAt:new Date().toISOString(),profile,lists:App.getPersonalLists(),lines:{items:S.lines,ts:S.linesMeta.ts,src:S.linesMeta.src},tracker:St.entries()};
  }
  async function restore(raw) {
    const clean=validateBackup(raw);
    // Merge imported items without deleting or overwriting local entries.
    const lists=App.getPersonalLists();
    const favorites=[...new Set([...lists.favorites,...clean.lists.favorites])];
    const comparison=[...new Map([...clean.lists.comparison,...lists.comparison].map(x=>[x.id+'|'+x.key,x])).values()];
    const items=[...new Map([...clean.lines.items,...S.lines].map(x=>[x.pid+'|'+x.key,x])).values()];
    const tracker=[...new Map([...clean.tracker,...St.entries()].map(x=>[x.id,x])).values()];
    const lineMeta=S.lines.length?S.linesMeta:clean.lines;
    if (!await St.saveLines({items,ts:lineMeta.ts || (items.length?Date.now():null),src:lineMeta.src})) throw Error('This browser could not save the lines.');
    S.lines=items; S.linesMeta={ts:lineMeta.ts || (items.length?Date.now():null),src:lineMeta.src};
    await St.replaceAllEntries(tracker); S.track=St.entries();
    App.restorePersonalLists({favorites,comparison});
    profile.name=clean.profile.name || profile.name;
    profile.preferences=clean.profile.preferences;
    applyPrefs(profile.preferences); S.tab='profile';
    if (!persist()) throw Error('This browser could not save profile preferences.');
    updateHeader();
  }
  function download(data) {
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='andrezpicks-profile-backup.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  App.profile={init,savePreferences,updateHeader,updateRefreshStatus};
  App.views.profile={render(root) {
    const name=profile.name, lists=App.getPersonalLists();
    root.innerHTML='<div class="sec"><h1>My profile</h1><span class="chip">Local workspace</span></div>'+
      '<div class="card"><div class="profile-summary"><span class="profile-avatar">'+esc((name.charAt(0)||'A').toUpperCase())+'</span><div><h2>'+esc(name || 'Your workspace')+'</h2><p class="small muted">Personalize and save your research</p></div></div>'+
      '<form id="profileForm"><label for="localName">Display name</label><input id="localName" maxlength="40" autocomplete="nickname" placeholder="Your name" value="'+esc(name)+'"><div class="btns mt"><button class="btn pri" type="submit">Save profile</button></div></form><p class="small mt" id="profileMsg" aria-live="polite"></p></div>'+
      '<div class="tiles mt"><div class="tile"><div class="l">Favorites</div><div class="v num">'+lists.favorites.length+'</div></div><div class="tile"><div class="l">Comparisons</div><div class="v num">'+lists.comparison.length+'</div></div><div class="tile"><div class="l">Tracker entries</div><div class="v num">'+S.track.length+'</div></div><div class="tile"><div class="l">Saved lines</div><div class="v num">'+S.lines.length+'</div></div></div>'+
      '<div class="card mt"><h2>Save and move your workspace</h2><p class="profile-help muted">Favorites, comparisons, entered lines, tracker entries and main analysis settings are saved on this browser. Export your personal backup and import it on another device. Import merges saved items without deleting existing items, and restores the profile settings. The NBA stats file updates separately.</p><div class="btns mt"><button class="btn" id="backupExport" type="button">Export backup</button><button class="btn" id="backupImport" type="button">Import backup</button><input type="file" accept=".json,application/json" id="backupFile" hidden></div><p id="backupMsg" class="small mt" aria-live="polite"></p></div>'+
      '<div class="card mt"><h2>Storage</h2><p class="profile-help muted">'+(St.storageAvailable()?'Browser storage is available.':'Browser storage is unavailable; download a backup before closing this page.')+' This is not a sign-in account. Clearing site data can erase this workspace. No personal data is sent to a server by this profile.</p></div>';
    const get=id=>root.querySelector('#'+id);
    get('profileForm').onsubmit=e=>{e.preventDefault();profile.name=get('localName').value.trim().slice(0,40);const ok=savePreferences();updateHeader();if(ok){App.views.profile.render(root);root.querySelector('#profileMsg').textContent='Profile saved on this browser.';}else get('profileMsg').textContent='Could not save here. Your changes are in memory only.';};
    get('backupExport').onclick=async()=>{try{download(await backup());get('backupMsg').textContent='Backup downloaded.';}catch(e){get('backupMsg').textContent='Could not export backup.';}};
    get('backupImport').onclick=()=>get('backupFile').click();
    get('backupFile').onchange=async()=>{const file=get('backupFile').files[0];if(!file)return;if(file.size>15e6){get('backupMsg').textContent='Backup is too large.';return;}try{const raw=JSON.parse(await file.text());await restore(raw);App.views.profile.render(root);root.querySelector('#backupMsg').textContent='Backup restored and merged.';}catch(e){get('backupMsg').textContent='Could not restore: '+e.message;}finally{if(get('backupFile'))get('backupFile').value='';}};
  }};
})();

