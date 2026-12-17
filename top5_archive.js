'use strict';
// Build a durable, human-facing archive of the site's curated model ratings.
// Only the displayed five-row analysis is retained, never the provider response.
const fs = require('node:fs'), path = require('node:path'), E = require('./engine.js');
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decode = v => String(v).replace(/&#(\d+);|&(amp|lt|gt|quot|apos);/g,(_,n,k)=>n?String.fromCodePoint(+n):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[k]));
const attrs = s => Object.fromEntries([...s.matchAll(/([\w-]+)=["']([^"']*)["']/g)].map(m=>[m[1],decode(m[2])]));
const clean = s => decode(s.replace(/<[^>]*>/g,'')).trim();
const rows = html => [...html.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)].map(m=>({a:attrs(m[1]),cells:[...m[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(x=>clean(x[1]))}));
const dateOK = d => /^\d{4}-\d{2}-\d{2}$/.test(d);
const numeric = s => s!=='' && s!=='—' && Number.isFinite(Number(s)) ? Number(s) : null;
const etDate = now => new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'}).format(new Date(now));
const stat = k => Object.prototype.hasOwnProperty.call(E.STAT_BY_KEY,k);
function sportsbookRows(html, D) {
  const source=D.meta.sources?.sportsbook_display, marker=html.match(/<section\b([^>]*\bid=["']sgoSnapshot["'][^>]*)>/);
  if(!marker || !source?.ok || !source.fetched_at || source.slate_date!==D.meta.slate_date) return [];
  const a=attrs(marker[1]);
  if(a['data-slate']!==D.meta.slate_date || a['data-observed']!==source.fetched_at) return [];
  const parsed=rows(html).filter(r=>r.a['data-player']);
  if(parsed.length!==source.rows)return [];
  const result=new Map();
  for(const {a,cells} of parsed){
    const pid=a['data-player'],key=a['data-stat'],line=numeric(cells[3]??''),P=D.players.get(pid),ctx=P&&D.gameByTeam.get(P.team);
    if(cells.length!==9||!P||!ctx||!stat(key)||line===null||!Number.isFinite(Date.parse(a['data-tip'])))continue;
    if(!result.has(pid+'|'+key)) result.set(pid+'|'+key,{pid,key,line,src:'sgo',tip:Date.parse(a['data-tip'])});
  }
  return [...result.values()];
}
function capture(D, html, now=Date.now()) {
  const date=D.meta.slate_date,source=D.meta.sources?.sportsbook_display,observed=Date.parse(source?.fetched_at);
  const tips=D.games.map(g=>Date.parse(g.tip_utc));
  // No hindsight: require a contemporaneous observation, all games still pregame,
  // and no same-day completed box scores used to calculate the model.
  if(D.meta.synthetic || date!==etDate(now)||!source?.ok||source.cached||!Number.isFinite(observed)||
      observed>now||now-observed>3600000||!tips.length||tips.some(t=>!Number.isFinite(t)||t<=now)||
      [...D.players.values()].some(p=>p.logs.some(l=>l.date>=date)))return null;
  const candidates=sportsbookRows(html,D).filter(r=>r.tip>now);
  const ranked=E.distinctFeatured(E.rankFeatured(E.scoreProps(D,candidates),now));
  if(!ranked.length || (ranked.length<5 && Math.min(...tips)-now>90*60000))return null;
  return {date,observed:source.fetched_at,captured:new Date(now).toISOString(),picks:ranked.map(({A})=>({
    pid:String(A.P.id),name:A.P.name,team:A.P.team,key:A.key,opp:A.ctx.opp,home:A.ctx.home,
    line:A.line,side:A.side,rating:A.conf,projection:A.proj,value:null,outcome:'PENDING'
  }))};
}
function grade(D,day){
  if(D.meta.synthetic)return day;
  for(const p of day.picks){
    const P=D.players.get(p.pid), S=E.STAT_BY_KEY[p.key];
    const matches=(P?.logs||[]).concat(P?.prev||[]).filter(l=>l.date===day.date&&l.opp===p.opp&&l.home===p.home);
    // Final box scores only; missing or ambiguous logs are never losses or DNPs.
    if(matches.length!==1||!S||!Number.isFinite(matches[0].MIN)||matches[0].MIN<=0)continue;
    const v=S.f(matches[0]);if(!Number.isFinite(v))continue;
    p.value=v;p.outcome=Math.abs(v-p.line)<1e-9?'PUSH':(v>p.line)===(p.side==='OVER')?'HIT':'MISS';
  }
  return day;
}
function renderDay(day) {
  const picks=day.picks, count=s=>picks.filter(p=>p.outcome===s).length;
  const dateLabel=new Date(day.date+'T12:00:00Z').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  return `<section class="card mt archive-day" data-date="${esc(day.date)}" data-observed="${esc(day.observed)}" data-captured="${esc(day.captured)}">
    <div class="sec"><h2>${esc(dateLabel)}</h2><span class="hint"><span class="pos">${count('HIT')} HIT</span> · <span class="neg">${count('MISS')} MISS</span> · ${count('PUSH')} PUSH · ${count('PENDING')} pending</span></div>
    <p class="small muted">Recorded ${esc(day.captured)} · SportsGameOdds observed ${esc(day.observed)} (UTC)</p>
    <div class="tscroll"><table class="t"><thead><tr><th># / Player</th><th>Matchup</th><th>Stat</th><th>Side</th><th>Line</th><th>Rating</th><th>Projection</th><th>Final stat</th><th>Result</th></tr></thead><tbody>${picks.map((p,i)=>`<tr data-pid="${esc(p.pid)}" data-key="${esc(p.key)}" data-opp="${esc(p.opp)}" data-home="${p.home?'1':'0'}"><td>${i+1}. <a target="_top" href="index.html?player=${encodeURIComponent(p.pid)}#players">${esc(p.name)}</a></td><td>${esc(p.team)} ${p.home?'vs':'@'} ${esc(p.opp)}</td><td>${esc(E.STAT_BY_KEY[p.key].label)}</td><td>${esc(p.side)}</td><td>${esc(p.line)}</td><td><b>${p.rating}/100</b></td><td>${esc(E.fmtN(p.projection))}</td><td>${p.value===null?'—':esc(E.fmtN(p.value))}</td><td><span class="chip ${p.outcome==='HIT'?'good':p.outcome==='MISS'?'bad':'warn'}">${p.outcome}</span></td></tr>`).join('')}</tbody></table></div>
  </section>`;
}
function readDay(html) {
  const marker=html.match(/<section\b([^>]*)>/);if(!marker)throw Error('Invalid history record');
  const a=attrs(marker[1]), date=a['data-date'], observed=a['data-observed'],captured=a['data-captured'];
  if(!dateOK(date)||!Number.isFinite(Date.parse(observed))||!Number.isFinite(Date.parse(captured)))throw Error('Invalid history timestamps');
  const picks=rows(html).filter(r=>r.a['data-pid']).map(({a,cells:c})=>{
    const [team]=c[1].split(' '),line=numeric(c[4]),rating=numeric(c[5].replace('/100','')),projection=numeric(c[6]),value=numeric(c[7]),outcome=c[8];
    if(c.length!==9||!stat(a['data-key'])||!['OVER','UNDER'].includes(c[3])||line===null||rating===null||projection===null||rating<1||rating>100||!['HIT','MISS','PUSH','PENDING'].includes(outcome))throw Error('Invalid archived model row');
    return {pid:a['data-pid'],key:a['data-key'],opp:a['data-opp'],home:a['data-home']==='1',name:c[0].replace(/^\d+\. /,''),team,line,side:c[3],rating,projection,value,outcome};
  });
  if(!picks.length||picks.length>5||new Set(picks.map(p=>p.pid)).size!==picks.length)throw Error('Invalid archive size');
  return {date,observed,captured,picks};
}
function main(dataset,sportsbook,dir,out,now=Date.now()){
  const D=E.loadDataset(JSON.parse(fs.readFileSync(dataset,'utf8')));
  fs.mkdirSync(dir,{recursive:true});
  const days=fs.readdirSync(dir).filter(n=>/^\d{4}-\d{2}-\d{2}\.html$/.test(n)).map(f=>readDay(fs.readFileSync(path.join(dir,f),'utf8')));
  const date=D.meta.slate_date;
  if(!days.some(d=>d.date===date)){
    const day=capture(D,fs.readFileSync(sportsbook,'utf8'),now);
    if(day){days.push(day);console.log('Top 5: recorded '+day.picks.length+' pregame model rows for '+date+' at '+day.captured);}
    else console.log('Top 5: no qualifying pregame snapshot to record for '+date);
  }
  days.sort((a,b)=>b.date.localeCompare(a.date));
  for(const day of days){grade(D,day);fs.writeFileSync(path.join(dir,day.date+'.html'),renderDay(day));}
  const all=days.flatMap(d=>d.picks), hit=all.filter(p=>p.outcome==='HIT').length,miss=all.filter(p=>p.outcome==='MISS').length;
  const summary=all.length?`<div class="tiles"><div class="tile"><div class="l">Recorded slates</div><div class="v">${days.length}</div></div><div class="tile"><div class="l">Verified hits / misses</div><div class="v">${hit} / ${miss}</div></div><div class="tile"><div class="l">Hit rate (decided)</div><div class="v">${hit+miss?Math.round(hit/(hit+miss)*100)+'%':'—'}</div></div></div>`:'';
  fs.writeFileSync(out,`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AndrezPicks Top 5 history</title><link rel="stylesheet" href="app.css"><style>body{margin:0;padding:12px;background:transparent}.archive-day .t td,.archive-day .t th{white-space:nowrap}.archive-day a{color:var(--blue)}.archive-day .sec{flex-wrap:wrap}.archive-day .tscroll{overflow-x:auto}details{margin-top:12px}summary{cursor:pointer;color:var(--ink2)}</style></head><body>${summary}<p class="small muted">Historical records begin when the archive captures its first qualifying pregame snapshot. Missing results remain pending, not losses. Pushes and unverified results are excluded from the hit rate.</p>${days.length?days.map((d,i)=>i<2?renderDay(d):'<details><summary>'+esc(d.date)+' · daily record</summary>'+renderDay(d)+'</details>').join(''):'<div class="card"><p>No historical snapshots have been recorded yet. The archive will begin with the next qualifying pregame board.</p></div>'}</body></html>`);
  console.log('Top 5 archive: '+days.length+' recorded slates; '+hit+' verified hits, '+miss+' misses.');
  return days;
}
if(require.main===module)main(...process.argv.slice(2));
module.exports={sportsbookRows,capture,grade,renderDay,readDay,main};
