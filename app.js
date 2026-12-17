/* NBA Prop Lab: app core, shared components, Today and Props views. */
(function () {
  'use strict';
  const E = window.Engine, Ch = window.Charts, St = window.Store;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = Ch.esc, f1 = E.fmtN, pc = (x, d) => (x * 100).toFixed(d || 0) + '%';
  const S = {
    D: null, lines: [], linesMeta: { ts: null, src: '' }, track: [], tab: 'today', dsNote: '',
    az: { pid: '', key: 'PTS', line: '', win: 20 },
    pf: { stat: '', game: '', team: '', q: '', side: '', hitWin: 10, minHit: 0, minConf: 0, hideAvoid: true, sort: 'conf', source: '' },
    pair: { payout: 3, skipSame: true, minLeg: 0.54 },
  };
  const App = { S, E, Ch, St, $, esc, f1, pc, views: {}, acts: {}, tabs: [['today', 'Today'], ['props', 'Props'], ['analyzer', 'Analyzer'], ['pairs', '2-Pick'], ['tracker', 'Tracker'], ['data', 'Data']] };
  window.App = App;

  /* ---------------------------------------------------------------- time helpers */
  const ago = (iso) => { if (!iso) return ''; const m = (Date.now() - Date.parse(iso)) / 60000; if (m < 1) return 'just now'; if (m < 60) return Math.round(m) + ' min ago'; const h = m / 60; return h < 48 ? (h < 10 ? h.toFixed(1) : Math.round(h)) + ' h ago' : Math.round(h / 24) + ' days ago'; };
  const clock = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const tipTime = (iso, status) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : status || '');
  const etDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  Object.assign(App, { ago, clock, tipTime, etDate });

  /* ---------------------------------------------------------------- shared pieces */
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  App.cap = cap;
  function allLines() {
    const combined=new Map((App.reference?.activeRows()||[]).map(r=>[r.pid+'|'+r.key,r]));
    for(const line of S.lines)combined.set(String(line.pid)+'|'+line.key,line);
    return [...combined.values()];
  }
  const scored = () => E.scoreProps(S.D, allLines());
  function refSummary(){return (App.reference?.activeRows().length||0)+' auto · '+S.lines.length+' saved';}
  Object.assign(App,{allLines,refSummary});
  const lineSource=it=>it.prop.src==='sgo'?'SportsGameOdds reference':it.prop.src==='book'?'Other sportsbook reference':'Your line';
  const refBadge=it=>it.prop.src==='sgo'?'<span class="chip ap-source-chip" title="'+esc(App.reference?.lineLabel(it.prop)||'')+'">SGO · '+esc(clock(new Date(it.prop.ts).toISOString()))+'</span>':it.prop.src==='book'?'<span class="chip">Book reference</span>':'';
  const matchup = (A) => (A.ctx ? `${A.P.team} ${A.ctx.home ? 'vs' : '@'} ${A.ctx.opp}` : A.P.team);
  const whenTxt = (A) => (A.ctx ? tipTime(A.ctx.tip, A.ctx.status) : 'no game on slate');
  const sideChip = (side) => `<span class="side"><span class="dot ${side === 'OVER' ? 'over' : 'under'}"></span>${side === 'OVER' ? '▲' : '▼'} ${side}</span>`;
  const meter = (n) => `<div class="meter" role="img" aria-label="Rating ${n} of 100"><i style="width:${n}%"></i></div>`;
  const openAttrs = (it) => `data-act="open" data-pid="${esc(it.A.P.id)}" data-key="${esc(it.prop.key)}" data-line="${it.prop.line}" data-source="${esc(it.prop.src||'manual')}" tabindex="0" role="button"`;
  const injChip = (inj) => (inj ? `<span class="chip ${inj.status === 'OUT' || inj.status === 'DOUBTFUL' ? 'bad' : 'warn'}" title="${esc(inj.note || '')}">${esc(inj.status === 'DAY-TO-DAY' ? 'Day-to-day' : inj.status[0] + inj.status.slice(1).toLowerCase())}</span>` : '');
  const hitTxt = (A, w) => { const h = A.hit['l' + w]; return `${h.pick}/${h.n}`; };

  function propCard(it, rank) {
    const A = it.A;
    return `<article class="pcard" ${openAttrs(it)}>
      <div class="pc-top"><div class="pc-rank">${rank}</div>
        <div class="pc-who"><b>${esc(A.P.name)}</b><span>${esc(matchup(A))} · ${esc(whenTxt(A))} ${injChip(A.inj)} ${refBadge(it)}</span></div>
        <div class="pc-pick">${sideChip(A.side)}<div class="big num">${f1(A.line)}</div><div class="small muted">${esc(A.S.label)}</div></div></div>
      <div class="pc-stats"><span>Win est. <b class="num">${pc(A.prob)}</b></span><span>Projection <b class="num">${f1(A.proj)}</b></span><span>Hit last 10 <b class="num">${hitTxt(A, 10)}</b></span><span>Last 5 avg <b class="num">${f1(A.l5)}</b></span></div>
      <div class="pc-viz">${Ch.spark(A.vals.slice(0, 10).reverse(), A.line, A.side, 96, 26)}<div style="flex:1"><div class="small muted" style="display:flex;justify-content:space-between"><span>Rating</span><b class="num" style="color:var(--ink)">${A.conf}</b></div>${meter(A.conf)}</div></div>
      <ul class="why">${A.reasons.slice(0, 3).map((r) => `<li class="${r.tone}">${esc(cap(r.text))}</li>`).join('')}</ul>
      <div class="btns">${it.prop.src==='sgo'?'<span class="small muted">Reference snapshot · not saved</span>':`<button class="btn sm" type="button" data-act="track" data-pid="${esc(A.P.id)}" data-key="${esc(it.prop.key)}" data-line="${it.prop.line}">Track this pick</button>`}</div>
    </article>`;
  }
  function propRow(it, rank) {
    const A = it.A;
    return `<div class="row prop ${A.isAvoid ? 'avoid' : ''}" ${openAttrs(it)}>
      <div class="rk muted num">${rank}</div>
      <div class="nm"><b>${esc(A.P.name)}</b><small>${esc(matchup(A))} · ${esc(whenTxt(A))}</small></div>
      <div class="mob"><div class="stat">${esc(A.S.label)}${refBadge(it)}${A.isAvoid ? ' <span class="chip bad" title="' + esc(A.avoid.join('; ')) + '">avoid</span>' : ''}${injChip(A.inj)}</div>
        <div class="prob num"><b>${pc(A.prob)}</b><small>win est.</small></div><div class="proj num">${f1(A.proj)}<small>proj</small></div><div class="hit num">${hitTxt(A, S.pf.hitWin)}<small>L${S.pf.hitWin}</small></div></div>
      <div class="pk">${sideChip(A.side)} <b class="num">${f1(A.line)}</b></div>
      <div class="vz"><div class="spk">${Ch.spark(A.vals.slice(0, 10).reverse(), A.line, A.side, 92, 24)}</div><div class="cf"><div class="small muted num">${A.conf}</div>${meter(A.conf)}</div></div>
      ${it.prop.src==='sgo'?'<span class="small muted" title="Auto-loaded reference; not stored in your saved lines">↻</span>':`<button class="x" type="button" data-act="rmline" data-id="${esc(it.prop.id)}" aria-label="Remove this line">✕</button>`}</div>`;
  }
  function miniRow(attrs, left, sub, right) { return `<div class="row-mini" ${attrs}><div style="min-width:0"><b>${left}</b><div class="small muted">${sub}</div></div><div class="right num">${right}</div></div>`; }
  const sec = (title, hint, extra) => `<div class="sec"><h2>${esc(title)}</h2>${hint ? `<span class="hint">${hint}</span>` : ''}${extra || ''}</div>`;
  Object.assign(App, { scored, matchup, whenTxt, sideChip, meter, openAttrs, injChip, hitTxt, propCard, propRow, miniRow, sec });

  /* ---------------------------------------------------------------- lines */
  async function persistLines() { await St.saveLines({ items: S.lines, ts: S.linesMeta.ts, src: S.linesMeta.src }); }
  async function addLines(items, src) {
    const map = new Map(S.lines.map((l) => [l.pid + '|' + l.key, l]));
    for (const it of items) map.set(it.pid + '|' + it.key, { id: it.pid + '_' + it.key, pid: String(it.pid), key: it.key, line: it.line, src: src || 'manual', ts: Date.now() });
    S.lines = [...map.values()]; S.linesMeta = { ts: Date.now(), src: src || 'manual' }; await persistLines();
  }
  async function removeLine(id) { S.lines = S.lines.filter((l) => l.id !== id); await persistLines(); }
  async function clearLines() { S.lines = []; S.linesMeta = { ts: null, src: '' }; await persistLines(); }
  function bookItems() { return S.D.odds.filter((o) => o.pid != null && E.STAT_BY_KEY[o.stat]).map((o) => ({ pid: String(o.pid), key: o.stat, line: o.line })); }
  Object.assign(App, { addLines, removeLine, clearLines, bookItems, persistLines });

  /* ---------------------------------------------------------------- tracker helpers (used by several views) */
  function entryFor(it) {
    const A = it.A, date = S.D.meta.slate_date;
    return { id: `${date}_${A.P.id}_${it.prop.key}`, date, pid: A.P.id, name: A.P.name, team: A.P.team, key: it.prop.key, line: it.prop.line, side: A.side,
      prob: Math.round(A.prob * 1000) / 1000, conf: A.conf, src: it.prop.src || 'manual', created: Date.now(), result: null, v: 1 };
  }
  async function trackItems(items) {
    let added = 0;
    for (const it of items) {
      if (it.prop?.src==='sgo' || !it.A || !it.A.ok) continue;
      const e = entryFor(it);
      if (S.track.some((x) => x.id === e.id)) continue;
      await St.putEntry(e); added++;
    }
    return added;
  }
  function gradeAll() {
    if (!S.D) return 0; let n = 0;
    for (const e of S.track) {
      if (e.result && e.result.outcome !== 'PEND') continue;
      const r = E.gradeEntry(S.D, e);
      if (r) { St.putEntry(Object.assign({}, e, { result: Object.assign({ graded: Date.now() }, r) })); n++; }
    }
    return n;
  }
  Object.assign(App, { trackItems, gradeAll, entryFor });

  /* ---------------------------------------------------------------- banners, freshness, tabs */
  const SRC_LABEL = { game_logs: 'Game logs', schedule: "Today's schedule", injuries: 'Injury report', opp_defense: 'Opponent defense', with_without: 'With/without splits', odds: 'The Odds API (optional)', sportsbook_display: 'Sportsbook lines' };
  const SRC_COST = { schedule: "Tonight's matchups are unavailable.", injuries: 'Picks are not adjusted for injuries.', odds: 'No sportsbook reference lines.', with_without: 'Teammate-absence adjustments are off.', opp_defense: 'Matchup adjustments are off.' };
  Object.assign(App, { SRC_LABEL });
  function banners() {
    const D = S.D, out = [];
    if (D) {
      if (D.meta.synthetic) out.push(['bad', '<b>Synthetic test data.</b> None of these numbers are real. Do not use them to make picks.']);
      const h = (Date.now() - Date.parse(D.meta.generated_at)) / 36e5;
      if (h > 12) out.push(['warn', `<b>This data is ${Math.round(h)} hours old.</b> Run the script again for fresh stats and injuries before relying on it.`]);
      const today = etDate();
      if (D.meta.slate_date < today) out.push(['warn', `<b>The loaded slate is from ${esc(D.meta.slate_date)}</b>, but today (US Eastern) is ${today}. Re-run the script to load today's games.`]);
      for (const [k, v] of Object.entries(D.meta.sources || {})) if (k === 'sportsbook_display') continue; else if (v && v.cached) out.push(['warn', '<b>Using cached '+esc(SRC_LABEL[k] || k)+'.</b> '+esc(v.detail||'')+(v.fetched_at?' · observed '+esc(clock(v.fetched_at)):'')+' · '+esc(v.error||'')]); else if (v && v.ok === false) out.push(['warn', `<b>${esc(SRC_LABEL[k] || k)} did not load.</b> ${SRC_COST[k] || ''} <span class="muted">${esc(v.error || '')}</span>`]);
      if (!D.games.length && !((D.meta.sources || {}).schedule || {}).error) out.push(['info', 'No games on the loaded slate. It may be an off day, or the slate date is wrong.']);
    }
    $('#banners').innerHTML = out.map(([t, h]) => `<div class="banner ${t}">${h}</div>`).join('');
  }
  function fresh() {
    const D = S.D, dot = $('#freshDot'), tx = $('#freshTxt');
    if (S.pendingStats) { dot.className = 'dot good'; tx.textContent = 'New stats available'; return; }
    if (!D) { dot.className = 'dot'; tx.textContent = 'No data loaded'; return; }
    const h = (Date.now() - Date.parse(D.meta.generated_at)) / 36e5;
    const degraded = Object.entries(D.meta.sources || {}).some(([k,v]) => k !== 'sportsbook_display' && v && v.ok === false && v.name && !/Odds API/.test(v.name));
    dot.className = 'dot ' + (D.meta.synthetic || degraded ? 'warn' : h < 1 ? 'good' : h < 4 ? 'warn' : 'bad');
    tx.textContent = 'Stats ' + ago(D.meta.generated_at) + (D.meta.synthetic ? ' · TEST DATA' : '');
  }
  function renderTabs() {
    $('#tabs').innerHTML = App.tabs.map(([k, l]) => `<button class="tab" role="tab" type="button" data-tab="${k}" aria-selected="${S.tab === k}">${l}</button>`).join('');
  }
  function emptyState(root) {
    root.innerHTML = `<div class="card" style="margin-top:14px"><h1 style="font-size:20px">Load your data to begin</h1>
      <p class="muted">This dashboard never invents numbers. It reads a stats file built from NBA game logs by a small script, so every figure traces to a named source with a timestamp.</p>
      <ol class="steps"><li>Run the script once (instructions are on the Data tab). It takes about a minute.</li><li>Upload the <b>nba_data.json</b> file it creates.</li><li>Add the PrizePicks lines you are considering, and the rankings appear.</li></ol>
      <div class="btns" style="margin-top:14px"><button class="btn pri" type="button" data-act="go" data-tab="data">Go to the Data tab</button></div></div>`;
  }
  function render() {
    fresh(); banners(); renderTabs(); App.profile?.updateHeader();
    const root = $('#view'), v = App.views[S.tab] || App.views.today;
    if (!S.D && !['data', 'tracker', 'profile', 'sportsbook'].includes(S.tab)) return emptyState(root);
    v.render(root);
    App.reference?.ensure(S.D);
    window.scrollTo(0, 0);
  }
  function go(tab) { if (tab === 'analyzer') tab = 'players'; if (!App.views[tab]) tab = 'today'; S.tab = tab; applyPendingStats(); App.profile?.savePreferences(); if (location.hash !== '#' + tab) { try { history.replaceState(null, '', '#' + tab); } catch (e) { location.hash = tab; } } render(); }
  Object.assign(App, { render, go, banners, fresh });

  /* ---------------------------------------------------------------- events */
  function bindEvents() {
    $('#view').addEventListener('click', (e) => { const t = e.target.closest('[data-act]'); if (t && App.acts[t.dataset.act]) App.acts[t.dataset.act](t, e); });
    $('#view').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-act][tabindex]')) { e.preventDefault(); e.target.click(); } });
    $('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) go(t.dataset.tab); });
    $('#fresh').addEventListener('click', () => go('data'));
    $('#profileButton').addEventListener('click', () => go('profile'));
    window.addEventListener('hashchange', () => { const t = location.hash.slice(1) === 'analyzer' ? 'players' : location.hash.slice(1); if (t && t !== S.tab && App.views[t]) { S.tab = t; applyPendingStats(); App.profile?.savePreferences(); render(); } });
  }
  App.acts.go = (t) => go(t.dataset.tab);
  App.acts.open = (t) => { S.az = Object.assign(S.az, { pid: t.dataset.pid, key: t.dataset.key, line: t.dataset.source==='sgo'?'':t.dataset.line }); go('players'); };
  App.acts.referencePlayer = (t) => { S.az.pid=t.dataset.pid; S.az.key=t.dataset.key; S.az.line=''; if(S.tab==='players'&&$('#embeddedAnalyzer')){App.views.analyzer.render($('#embeddedAnalyzer'));$('#embeddedAnalyzer').scrollIntoView({behavior:'smooth',block:'start'});}else go('players'); };
  App.onReferenceChange = () => {
    const root=$('#view'); if(!S.D||!root)return;
    if(S.tab==='today'&&$('#propsLoadedCount')){const y=window.scrollY;App.views.today.render(root);window.scrollTo(0,y);}
    else if(S.tab==='props'&&$('#rows'))App.views.props.refresh();
    else if(S.tab==='players'&&$('#playerReferences')){ $('#playerReferences').innerHTML=App.reference.playerHtml(S.az.pid); if($('#azOut'))App.views.analyzer.refresh(); }
    else if(S.tab==='pairs')App.views.pairs.refreshReferences?.();
    else if(S.tab==='games')App.views.games.refreshReferences?.();
  };
  App.acts.track = async (t, e) => {
    e.stopPropagation();
    const P = S.D.players.get(t.dataset.pid), A = E.analyze(S.D, P, t.dataset.key, parseFloat(t.dataset.line));
    const n = await trackItems([{ A, prop: { key: t.dataset.key, line: parseFloat(t.dataset.line), src: 'manual' } }]);
    t.textContent = n ? 'Tracked ✓' : 'Already tracked'; t.disabled = true;
  };
  App.acts.rmline = async (t, e) => { e.stopPropagation(); await removeLine(t.dataset.id); App.views[S.tab].refresh ? App.views[S.tab].refresh() : render(); };

  /* ---------------------------------------------------------------- TODAY */
  const slateInj = (team) => {
    const list = (S.D.injByTeam.get(team) || []).filter((i) => ['OUT', 'DOUBTFUL', 'QUESTIONABLE', 'DAY-TO-DAY'].includes(i.status));
    const mins = (i) => { const P = i.pid != null && S.D.players.get(String(i.pid)); return P ? P.seasonMin : 0; };
    return list.filter((i) => mins(i) >= 10 || i.pid == null && i.status === 'OUT').sort((a, b) => mins(b) - mins(a)).slice(0, 4);
  };
  const teamMark = team => {
    const code=String(team).toLowerCase(), slug=({gsw:'gs',nyk:'ny',nop:'no',sas:'sa',uta:'utah',wsh:'was',brk:'bkn',pho:'phx'})[code]||code;
    return '<span style="display:inline-flex;align-items:center;gap:5px"><img loading="lazy" alt="" width="30" height="30" style="object-fit:contain" src="https://a.espncdn.com/i/teamlogos/nba/500/'+encodeURIComponent(slug)+'.png" onerror="this.hidden=true">'+esc(team)+'</span>';
  };
  const matchupMark = g => '<span style="display:inline-flex;align-items:center;gap:7px;flex-wrap:wrap">'+teamMark(g.away)+' @ '+teamMark(g.home)+'</span>';
  App.views.today = {
    render(root) {
      const D = S.D, items = scored(), ok = items.filter((x) => x.A.ok);
      const ranked = ok.filter((x) => !x.A.isAvoid).sort((a, b) => b.A.conf - a.A.conf), avoid = ok.filter((x) => x.A.isAvoid);
      const top = ranked[0], dt = new Date(D.meta.slate_date + 'T12:00:00');
      let h = `<section class="ap-hero"><div class="ap-orbit" aria-hidden="true"></div><div class="ap-hero-copy"><span class="ap-eyebrow">NBA / DATA CENTER</span><h1>Beyond the box score.</h1><p>Explore player performance, game schedules and historical statistics.</p><div class="ap-hero-meta"><span>${D.players.size} players</span><span>${D.games.length} games on slate</span></div></div><svg class="ap-hero-art" aria-hidden="true" viewBox="0 0 320 160"><g fill="none" stroke="currentColor" opacity=".45"><rect x="8" y="8" width="304" height="144" rx="12"/><path d="M160 8V152 M8 48H70V112H8 M312 48H250V112H312"/><circle cx="160" cy="80" r="25"/><path d="M8 24Q150 80 8 136 M312 24Q170 80 312 136"/></g><path class="ap-wave" d="M12 120L48 90L85 108L122 55L160 82L198 38L236 64L272 24L308 42" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg></section><div class="sec" style="margin-top:6px"><div><h1 style="font-size:22px">Today's board</h1><div class="muted small">${dt.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })} · ${esc(D.meta.season)} season · game logs through ${esc(D.lastDate)}</div></div></div>`;
      h += `<div class="tiles" style="margin-top:6px"><div class="tile"><div class="l">Games</div><div class="v num">${D.games.length}</div><div class="s">${D.slate.length} players on the slate</div></div>
        <div class="tile"><div class="l">Props loaded</div><div class="v num" id="propsLoadedCount">${allLines().length}</div><div class="s">${esc(refSummary())} · unique lines</div><div class="s" title="${esc(App.reference?.summary()||'')}">${esc(App.reference?.summary()||'Waiting for sportsbook')}</div></div>
        <div class="tile"><div class="l">Top rating</div><div class="v num">${top ? top.A.conf : '-'}</div><div class="s">${top ? esc(top.A.P.name) + ' ' + top.A.side.toLowerCase() + ' ' + f1(top.A.line) + ' · ' + esc(lineSource(top)) : 'needs lines'}</div></div>
        <div class="tile"><div class="l">Flagged to avoid</div><div class="v num">${avoid.length}</div><div class="s">${ok.length ? 'of ' + ok.length + ' props' : 'needs lines'}</div></div></div>`;

      h += sec("Tonight's slate", D.games.length ? '' : 'no games loaded');
      h += `<div class="grid g3">${D.games.map((g) => {
        const inj = [...slateInj(g.away), ...slateInj(g.home)];
        return `<div class="card"><div class="game"><b>${matchupMark(g)}</b><span class="tipt">${esc(tipTime(g.tip_utc, g.status))}</span></div>
          <div class="small muted" style="margin-top:7px;display:flex;gap:5px;flex-wrap:wrap">${inj.length ? inj.map((i) => `<span class="chip ${i.status === 'OUT' || i.status === 'DOUBTFUL' ? 'bad' : 'warn'}" title="${esc(i.note || '')}">${esc(i.name)} · ${esc(i.status === 'DAY-TO-DAY' ? 'DTD' : i.status[0] + i.status.slice(1).toLowerCase())}</span>`).join('') : (((D.meta.sources || {}).injuries || {}).ok === false ? 'Injury data not loaded' : 'No notable injuries listed')}</div></div>`;
      }).join('') || '<div class="empty">No games on the loaded slate.</div>'}</div>`;

      const next = D.tomorrowGames || [];
      const nextSource = (D.meta.sources || {}).tomorrow_schedule;
      const nextDate = D.tomorrowDate ? new Date(D.tomorrowDate + 'T12:00:00').toLocaleDateString([], {weekday:'long',month:'short',day:'numeric'}) : '';
      h += sec("Tomorrow's games", nextDate + (nextSource?.ok ? ' · ' + next.length + ' games' : ' · schedule unavailable'));
      h += '<div class="grid g3">' + (next.map(g => '<div class="card"><div class="game"><b>'+matchupMark(g)+'</b><span class="tipt">'+esc(tipTime(g.tip_utc,g.status))+'</span></div><div class="small muted">Upcoming matchup · local time</div></div>').join('') || '<div class="empty">'+(nextSource?.ok ? 'No games scheduled.' : 'Next-day schedule has not loaded yet.')+'</div>') + '</div>';

      h += sec('5 Featured Player Projections', 'Today’s scheduled players · model estimates, not betting recommendations');
      const categories = ['PTS','REB','AST','PRA','FG3M'];
      const featuredPool = (D.slate || []).filter(p => p.logs.length >= 10 && !['OUT','DOUBTFUL'].includes(D.injByPid.get(p.id)?.status)).flatMap(p => categories.map(key => {
        const stat = E.STAT_BY_KEY[key];
        const vals = p.logs.map(stat.f);
        const avg = E.mean(vals);
        const a = E.analyze(D,p,key,avg);
        return {p,a,stat,key,avg,l5:E.mean(vals.slice(0,5)),l10:E.mean(vals.slice(0,10)),spread:E.sd(vals.slice(0,10)),ctx:E.slateContext(D,p)};
      })).filter(x => x.a.ok && Number.isFinite(x.a.proj) && Number.isFinite(x.spread)).sort((a,b) => b.p.logs.length-a.p.logs.length || a.p.name.localeCompare(b.p.name) || (a.spread/Math.max(1,a.avg))-(b.spread/Math.max(1,b.avg)));
      const seenFeatured = new Set();
      const featured = featuredPool.filter(x=>{if(seenFeatured.has(x.p.id))return false;seenFeatured.add(x.p.id);return true;}).slice(0,5);
      h += '<div class="grid g2">' + (featured.map(x => {
        const inj = D.injByPid.get(x.p.id);
        const photo = 'https://a.espncdn.com/i/headshots/nba/players/full/'+encodeURIComponent(x.p.id)+'.png';
        const ref=App.reference?.find(x.p.id,x.key);
        const history = x.p.logs.slice(0,10).reverse();
        const ceiling = Math.max(1,...history.map(l=>x.stat.f(l)));
        const bars = history.map(l=>'<div class="feature-bar" style="height:'+Math.max(2,100*x.stat.f(l)/ceiling)+'%" title="'+esc(l.date+' vs '+l.opp+': '+x.stat.f(l)+' '+x.stat.label)+'"><span>'+esc(x.stat.f(l))+'</span></div>').join('');
        return '<div class="card feature-card"><div class="feature-head"><img src="'+esc(photo)+'" alt=""><div><b>'+esc(x.p.name)+'</b><div class="small muted">'+esc(x.p.team+' '+(x.ctx.home?'vs ':'@ ')+x.ctx.opp)+'</div><div class="small muted">'+esc(tipTime(x.ctx.tip,x.ctx.status))+'</div></div></div><div class="feature-value">'+f1(x.a.proj)+' <span>projected '+esc(x.stat.label)+'</span></div>'+(ref?'<div class="feature-reference" title="'+esc(App.reference.lineLabel(ref))+'">Sportsbook reference <b>'+f1(ref.line)+'</b><small>'+esc(App.clock(new Date(ref.ts).toISOString()))+'</small></div>':'')+'<div class="small muted">Last 10 games · '+esc(x.stat.label)+'</div><div class="feature-chart" role="img" aria-label="Last ten game statistical totals">'+bars+'</div><div class="feature-metrics"><div><small>Last 5 avg</small><b>'+f1(x.l5)+'</b></div><div><small>Last 10 avg</small><b>'+f1(x.l10)+'</b></div><div><small>Season avg</small><b>'+f1(x.avg)+'</b></div></div><div class="small muted">Last 10 standard deviation: '+f1(x.spread)+' · '+x.p.logs.length+' games</div><div class="small muted">'+esc(inj?inj.status:((D.meta.sources||{}).injuries?.ok?'No listed injury':'Injury report unavailable'))+'</div></div>';
      }).join('') || '<div class="empty">Not enough player history on the loaded slate.</div>') + '</div>';
      h += '<p class="small muted">Five distinct players selected by available game history, then player name. Projections are estimates, not guarantees.</p>';

      const tb = E.trendBoard(D), mb = E.matchupBoard(D);
      const trow = (r) => miniRow(`data-act="open" data-pid="${esc(r.P.id)}" data-key="${r.key}" data-line="${Math.floor(r.season) + 0.5}" tabindex="0" role="button"`, esc(r.P.name) + ' · ' + esc(r.label), `last 5 avg ${f1(r.l5)} vs season ${f1(r.season)}`, `<b class="${r.z > 0 ? 'pos' : 'neg'}">${r.z > 0 ? '▲ +' : '▼ '}${(r.pct * 100).toFixed(0)}%</b>`);
      h += sec('Strongest recent trends', 'Last 5 games against the season average, players on tonight\'s slate') + `<div class="grid g2"><div class="card"><div class="lbl" style="margin-bottom:6px">Running hot</div>${tb.hot.map(trow).join('') || '<div class="small muted">No clear hot streaks</div>'}</div><div class="card"><div class="lbl" style="margin-bottom:6px">Running cold</div>${tb.cold.map(trow).join('') || '<div class="small muted">No clear cold streaks</div>'}</div></div>`;
      const mrow = (r) => miniRow(`data-act="open" data-pid="${esc(r.P.id)}" data-key="${r.key}" data-line="${Math.floor(r.season) + 0.5}" tabindex="0" role="button"`, esc(r.P.name) + ' · ' + esc(r.label), `vs ${esc(r.opp)}, allows ${f1(r.o.allowed)} per game (${E.ordinal(r.o.rank)} fewest of ${r.o.of})`, `<b class="${r.o.rel > 0 ? 'pos' : 'neg'}">${r.o.rel > 0 ? '+' : ''}${(r.o.rel * 100).toFixed(1)}%</b>`);
      h += sec('Matchup spots', 'How tonight\'s opponent defends each stat, team level') + `<div class="grid g2"><div class="card"><div class="lbl" style="margin-bottom:6px">Soft matchups</div>${mb.soft.map(mrow).join('') || '<div class="small muted">None</div>'}</div><div class="card"><div class="lbl" style="margin-bottom:6px">Tough matchups</div>${mb.tough.map(mrow).join('') || '<div class="small muted">None</div>'}</div></div>`;

      if (avoid.length) h += sec('Props to avoid', 'Inconsistent, thin sample, injury or minutes concerns') + `<div class="grid g2">${avoid.slice(0, 12).map((x) => `<div class="card flat" ${openAttrs(x)} style="cursor:pointer"><b>${esc(x.A.P.name)}</b> <span class="muted">${esc(x.A.S.label)} ${f1(x.A.line)} ${refBadge(x)}</span><div class="small" style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap">${x.A.avoid.map((a) => `<span class="chip bad">${esc(a)}</span>`).join('')}</div></div>`).join('')}</div>`;
      root.innerHTML = h;
    },
  };
  App.acts.saveTop = async (t) => {
    const ranked = scored().filter((x) => x.prop.src!=='sgo' && x.A.ok && !x.A.isAvoid).sort((a, b) => b.A.conf - a.A.conf).slice(0, 10);
    const n = await trackItems(ranked); t.textContent = n ? `Saved ${n} to tracker ✓` : 'Already in tracker'; t.disabled = true;
  };
  App.acts.useBook = async () => { await addLines(bookItems(), 'book'); render(); };

  /* ---------------------------------------------------------------- PROPS */
  const SORTS = { conf: ['Rating', (a, b) => b.A.conf - a.A.conf], prob: ['Win estimate', (a, b) => b.A.prob - a.A.prob], hit: ['Hit rate', (a, b) => { const h = (x) => x.A.hit['l' + S.pf.hitWin].pick / x.A.hit['l' + S.pf.hitWin].n; return h(b) - h(a); }],
    gap: ['Projection vs line', (a, b) => Math.abs(b.A.proj - b.A.line) / b.A.sd - Math.abs(a.A.proj - a.A.line) / a.A.sd], name: ['Player A-Z', (a, b) => a.A.P.name.localeCompare(b.A.P.name)] };
  function filtered(items) {
    const f = S.pf; let r = items.filter((x) => x.A.ok);
    if(f.source==='sgo')r=r.filter(x=>x.prop.src==='sgo');
    else if(f.source==='saved')r=r.filter(x=>x.prop.src!=='sgo');
    if (f.stat) r = r.filter((x) => x.prop.key === f.stat);
    if (f.game) r = r.filter((x) => x.A.ctx && x.A.ctx.gid === f.game);
    if (f.team) r = r.filter((x) => x.A.P.team === f.team);
    if (f.q) { const q = E.normName(f.q); r = r.filter((x) => x.A.P.norm.includes(q)); }
    if (f.side) r = r.filter((x) => x.A.side === f.side);
    if (f.minHit) r = r.filter((x) => { const h = x.A.hit['l' + f.hitWin]; return h.n && h.pick / h.n >= f.minHit - 1e-9; });
    if (f.minConf) r = r.filter((x) => x.A.conf >= f.minConf);
    const hidden = f.hideAvoid ? r.filter((x) => x.A.isAvoid).length : 0;
    if (f.hideAvoid) r = r.filter((x) => !x.A.isAvoid);
    return { rows: r.sort(SORTS[f.sort][1]), hidden };
  }
  const opt = (v, l, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`;
  function playerList() { const sl = new Set(S.D.slate.map((p) => p.id)); return [...S.D.players.values()].sort((a, b) => (sl.has(b.id) - sl.has(a.id)) || a.name.localeCompare(b.name)); }
  Object.assign(App, { playerList, opt });
  App.views.props = {
    render(root) {
      const D = S.D, f = S.pf, teams = [...new Set(D.slate.map((p) => p.team))].sort();
      root.innerHTML = `<div class="sec" style="margin-top:6px"><h1 style="font-size:22px">Props</h1><span class="hint" id="propTotal">${allLines().length} unique lines · ${esc(refSummary())}</span></div>
      <div class="reference-banner card"><div><b>Automatic sportsbook references</b><p class="small muted" id="propSourceStatus">${esc(App.reference?.summary()||'Waiting for sportsbook')}</p><p class="small muted">Reference values are pregame snapshots, not PrizePicks lines or live prices. Your entered line takes priority if both sources cover the same player and stat.</p></div><button class="btn sm" data-act="go" data-tab="sportsbook">Source view</button></div>
      <details class="card"><summary>Add your own lines</summary>
        <p class="muted small" style="margin:8px 0">PrizePicks has no public data feed, so lines are entered by you. Paste straight from the app or type one per line, like <code>Player Name, Points, 24.5</code> or <code>Player Name 7.5 Rebounds</code>. Combo props such as <code>Pts+Rebs+Asts</code> and <code>3-PT Made</code> work too.</p>
        <textarea id="linesIn" placeholder="Anthony Edwards, Points, 28.5&#10;Nikola Jokic 12.5 Rebounds&#10;Jalen Brunson Pts+Asts 36.5" spellcheck="false"></textarea>
        <div class="btns" style="margin-top:8px"><button class="btn pri" type="button" id="addLines">Add lines</button>${D.odds.length ? `<button class="btn" type="button" data-act="useBook">Use ${D.odds.length} sportsbook reference lines</button>` : ''}${S.lines.length ? '<button class="btn ghost" type="button" id="clearLines">Clear all lines</button>' : ''}</div>
        <div id="lineMsg" class="small" style="margin-top:8px"></div>
        <div class="lbl" style="margin:14px 0 6px">Or add one prop</div>
        <div class="filters" style="margin:0"><div class="fld" style="flex:2 1 180px"><label for="onePl">Player</label><input type="text" id="onePl" list="plist" placeholder="Start typing a name" autocomplete="off"></div>
          <div class="fld"><label for="oneSt">Stat</label><select id="oneSt">${E.STAT_DEFS.map((d) => opt(d.k, d.label, 'PTS')).join('')}</select></div>
          <div class="fld" style="flex:0 1 100px"><label for="oneLn">Line</label><input type="number" id="oneLn" step="0.5" inputmode="decimal" placeholder="24.5"></div>
          <button class="btn" type="button" id="addOne" style="margin-bottom:1px">Add</button></div>
        <datalist id="plist">${playerList().map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></details>
      <div class="sec"><h2>Rankings</h2><span class="hint" id="resCount"></span></div>
      <div class="filters">
        <div class="fld"><label for="fSource">Source</label><select id="fSource">${opt('', 'All sources', f.source)}${opt('sgo','SportsGameOdds',f.source)}${opt('saved','My saved lines',f.source)}</select></div>
        <div class="fld"><label for="fStat">Stat</label><select id="fStat">${opt('', 'All stats', f.stat)}${E.STAT_DEFS.map((d) => opt(d.k, d.label, f.stat)).join('')}</select></div>
        <div class="fld"><label for="fGame">Game</label><select id="fGame">${opt('', 'All games', f.game)}${D.games.map((g) => opt(g.id, g.away + ' @ ' + g.home, f.game)).join('')}</select></div>
        <div class="fld"><label for="fTeam">Team</label><select id="fTeam">${opt('', 'All teams', f.team)}${teams.map((t) => opt(t, t, f.team)).join('')}</select></div>
        <div class="fld"><label for="fQ">Player</label><input type="search" id="fQ" placeholder="Search" value="${esc(f.q)}"></div>
        <div class="fld"><label for="fSide">Side</label><select id="fSide">${opt('', 'Either', f.side)}${opt('OVER', 'Overs only', f.side)}${opt('UNDER', 'Unders only', f.side)}</select></div>
        <div class="fld"><label for="fHw">Hit window</label><select id="fHw">${[5, 10, 15, 20].map((n) => opt(n, 'Last ' + n, f.hitWin)).join('')}</select></div>
        <div class="fld"><label for="fHit">Hit rate at least</label><select id="fHit">${opt(0, 'Any', f.minHit)}${[0.6, 0.7, 0.8, 0.9].map((n) => opt(n, pc(n) + ' of games', f.minHit)).join('')}</select></div>
        <div class="fld"><label for="fConf">Rating at least</label><select id="fConf">${opt(0, 'Any', f.minConf)}${[40, 55, 70, 85].map((n) => opt(n, n + '', f.minConf)).join('')}</select></div>
        <div class="fld"><label for="fSort">Sort by</label><select id="fSort">${Object.entries(SORTS).map(([k, v]) => opt(k, v[0], f.sort)).join('')}</select></div>
        <label class="chk"><input type="checkbox" id="fAvoid" ${f.hideAvoid ? 'checked' : ''}> Hide flagged props</label></div>
      <div class="rowhead"><span>#</span><span>Player</span><span>Stat</span><span>Pick</span><span>Win est.</span><span>Proj</span><span>Hit</span><span>Last 10</span><span>Rating</span><span></span></div>
      <div id="rows"></div>`;
      const q = (id) => $('#' + id, root);
      const bindSel = (id, key, num) => q(id).addEventListener('input', (e) => { S.pf[key] = num ? parseFloat(e.target.value) : e.target.value; this.refresh(); });
      bindSel('fSource','source'); bindSel('fStat', 'stat'); bindSel('fGame', 'game'); bindSel('fTeam', 'team'); bindSel('fQ', 'q'); bindSel('fSide', 'side'); bindSel('fHw', 'hitWin', true); bindSel('fHit', 'minHit', true); bindSel('fConf', 'minConf', true); bindSel('fSort', 'sort');
      q('fAvoid').addEventListener('change', (e) => { S.pf.hideAvoid = e.target.checked; this.refresh(); });
      q('addLines').addEventListener('click', async () => {
        const r = E.parseLines(S.D, q('linesIn').value);
        if (r.items.length) await addLines(r.items, 'manual');
        q('lineMsg').innerHTML = (r.items.length ? `<span class="pos">Added ${r.items.length} line${r.items.length > 1 ? 's' : ''}.</span> ` : '') + (r.bad.length ? `<span class="warnc">Could not place ${r.bad.length}: ${r.bad.slice(0, 6).map((b) => '<code>' + esc(b) + '</code>').join(', ')}. Check the spelling, or that the player is in your data file.</span>` : '') + (!r.items.length && !r.bad.length ? '<span class="muted">Nothing recognized. Try "Player Name, Points, 24.5".</span>' : '');
        if (r.items.length) { q('linesIn').value = ''; this.refresh(); }
      });
      q('addOne').addEventListener('click', async () => {
        const P = E.findPlayer(S.D, q('onePl').value), ln = parseFloat(q('oneLn').value);
        if (!P || isNaN(ln)) { q('lineMsg').innerHTML = '<span class="warnc">Pick a player from the list and enter a line.</span>'; return; }
        await addLines([{ pid: P.id, key: q('oneSt').value, line: ln }], 'manual'); q('onePl').value = ''; q('oneLn').value = ''; q('lineMsg').innerHTML = `<span class="pos">Added ${esc(P.name)}.</span>`; this.refresh();
      });
      const cl = q('clearLines'); if (cl) cl.addEventListener('click', async () => { await clearLines(); render(); });
      this.refresh();
    },
    refresh() {
      const host = $('#rows'); if (!host) return;
      const { rows, hidden } = filtered(scored()), all = allLines().length;
      if($('#propTotal'))$('#propTotal').textContent=all+' unique lines · '+refSummary();
      if($('#propSourceStatus'))$('#propSourceStatus').textContent=App.reference?.summary()||'Waiting for sportsbook';
      $('#resCount').textContent = all ? `${rows.length} shown${hidden ? ' · ' + hidden + ' flagged and hidden' : ''}` : '';
      host.innerHTML = rows.length ? rows.map((x, i) => propRow(x, i + 1)).join('') : `<div class="empty">${all ? 'No props match these filters.' : 'No current pregame reference lines or saved lines yet.'}</div>`;
    },
  };

  /* ---------------------------------------------------------------- hosted stats refresh */
  let refreshInFlight = null;
  let ready = false;
  S.refreshStatus = { checked: null, error: '' };
  function applyPendingStats() {
    if (!S.pendingStats) return false;
    const next = S.pendingStats;
    S.pendingStats = null;
    if (S.D && Date.parse(next.data.meta.generated_at) <= Date.parse(S.D.meta.generated_at)) return false;
    S.D = next.data;
    S.dsNote = 'Auto-loaded from this site';
    St.saveDataset(next.text, next.data.meta.generated_at).catch(() => {});
    if (ready) gradeAll();
    return true;
  }
  async function refreshHosted({ force = false, initial = false } = {}) {
    if (refreshInFlight) {
      await refreshInFlight;
      if (force && applyPendingStats()) render();
      return S.refreshStatus;
    }
    refreshInFlight = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      try {
        const r = await fetch('nba_data.json?t=' + Date.now(), { cache: 'no-store', signal: controller.signal });
        if (!r.ok) throw Error('HTTP ' + r.status);
        const text = await r.text(), raw = JSON.parse(text);
        const generated = Date.parse(raw.meta?.generated_at);
        if (!Number.isFinite(generated) || !raw.players || raw.meta.synthetic) throw Error('Invalid hosted stats file');
        const current = Math.max(Date.parse(S.D?.meta.generated_at) || 0, Date.parse(S.pendingStats?.data.meta.generated_at) || 0);
        if (generated > current) {
          const data = E.loadDataset(raw);
          if (!data.players.size) throw Error('Hosted stats file contains no players');
          S.pendingStats = { data, text };
          if(S.D?.meta.slate_date===data.meta.slate_date)App.reference?.ensure(data);
        } else App.reference?.ensure(S.pendingStats?.data||S.D);
        S.refreshStatus = { checked: Date.now(), error: '' };
        // Keep active research forms, game selections and drafts intact.
        if (initial || force || S.tab === 'today' && !$('#view').contains(document.activeElement)) {
          const changed = applyPendingStats();
          if (changed && !initial) {
            const y = window.scrollY;
            render();
            window.scrollTo(0, y);
          }
        }
      } catch (e) {
        S.refreshStatus = { checked: Date.now(), error: 'Hosted refresh unavailable; existing stats retained.' };
      } finally {
        clearTimeout(timeout);
        fresh();
        App.profile?.updateRefreshStatus();
      }
      return S.refreshStatus;
    })();
    try { return await refreshInFlight; } finally { refreshInFlight = null; }
  }
  App.refreshHosted = refreshHosted;
  /* ---------------------------------------------------------------- boot */
  async function boot() {
    bindEvents();
    if (location.hash === '#analyzer') history.replaceState(null, '', '#players');
    renderTabs();
    await St.init();
    App.profile?.init();
    const requestedTab = location.hash.slice(1);
    if (requestedTab && App.views[requestedTab]) S.tab = requestedTab;
    const url = new URL(location.href), requestedPlayer = url.searchParams.get('player');
    if (requestedTab === 'players' && requestedPlayer && /^\d+$/.test(requestedPlayer)) {
      S.az.pid = requestedPlayer; S.az.line = '';
      url.searchParams.delete('player'); history.replaceState(null, '', url);
    }
    renderTabs();
    try { const ds = await St.getDataset(); if (ds) { S.D = E.loadDataset(JSON.parse(ds.text)); S.dsNote = 'Loaded from this device'; } } catch (e) { S.D = null; }
    try { const L = await St.getLines(); S.lines = L.items || []; S.linesMeta = { ts: L.ts, src: L.src }; } catch (e) { /* none */ }
    try { S.track = await St.loadTracker(); } catch (e) { /* none */ }
    St.onTracker((list) => { S.track = list; if (['tracker', 'today'].includes(S.tab) && App.views[S.tab].onTrack) App.views[S.tab].onTrack(); });
    // Show the saved dashboard immediately, even on a slow or offline connection.
    ready = true;
    if (S.D) gradeAll();
    render();
    if (App.syncCloud) App.syncCloud();
    refreshHosted({ force: true });
    setInterval(() => { if (!document.hidden) refreshHosted(); }, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshHosted(); });
  }
  App.boot = boot;
  setInterval(() => { fresh(); }, 60000);
})();

