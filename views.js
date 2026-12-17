/* NBA Prop Lab: Analyzer, 2-Pick, Tracker and Data views, data loading and cloud sync. */
(function () {
  'use strict';
  const { S, E, Ch, St, $, esc, f1, pc, ago, clock, sec, opt } = window.App;
  const App = window.App;
  const mean = E.mean;
  const q = (root, id) => root.querySelector('#' + id);

  /* shared: hand text to the user (download if the host allows it, else show it selectable) */
  async function deliver(filename, text, box) {
    try { await St.download(filename, text); box.innerHTML = `<span class="pos">Saved ${esc(filename)}.</span>`; return; } catch (e) { /* fall through */ }
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch (e) { /* ignore */ }
    box.innerHTML = `<span class="${copied ? 'pos' : 'warnc'}">${copied ? 'Copied to your clipboard.' : 'Select and copy this text:'}</span><textarea readonly rows="6" style="margin-top:6px">${esc(text)}</textarea>`;
    const ta = box.querySelector('textarea'); if (ta) ta.addEventListener('focus', () => ta.select());
  }

  /* ================================================================ ANALYZER */
  const defaultLine = (P, key) => { const S0 = E.STAT_BY_KEY[key], v = mean(P.logs.map(S0.f)); return Math.floor(v) + 0.5; };
  const WINS = [5, 10, 15, 20, 0];
  App.views.analyzer = {
    render(root) {
      const D = S.D, a = S.az;
      if (!a.pid) { const first = D.slate.slice().sort((x, y) => y.seasonMin - x.seasonMin)[0] || [...D.players.values()][0]; if (first) a.pid = first.id; }
      const P = D.players.get(String(a.pid));
      root.innerHTML = `<div class="sec" style="margin-top:6px"><h1 style="font-size:22px">Player analysis</h1><span class="hint">Detailed player statistics</span></div>
      <div class="card"><div class="filters" style="margin:0">
        <div class="fld" style="flex:2 1 190px"><label for="azP">Player</label><input type="text" id="azP" list="plist2" value="${esc(P ? P.name : '')}" autocomplete="off" placeholder="Start typing a name"></div>
        <div class="fld"><label for="azS">Stat</label><select id="azS">${E.STAT_DEFS.map((d) => opt(d.k, d.label, a.key)).join('')}</select></div>
        <div class="fld" style="flex:0 1 110px"><label for="azL">Line</label><input type="number" id="azL" step="0.5" inputmode="decimal" value="${esc(a.line)}"></div></div>
        <datalist id="plist2">${App.playerList().map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></div>
      <div id="azOut"></div>`;
      const sync = () => {
        const p = E.findPlayer(D, q(root, 'azP').value);
        if (p && p.id !== a.pid) { a.pid = p.id; if (!q(root, 'azL').dataset.touched) a.line = ''; }
        a.key = q(root, 'azS').value; a.line = q(root, 'azL').value; this.refresh();
      };
      q(root, 'azP').addEventListener('change', () => { q(root, 'azL').dataset.touched = ''; q(root, 'azL').value = ''; sync(); });
      q(root, 'azS').addEventListener('change', () => { q(root, 'azL').dataset.touched = ''; q(root, 'azL').value = ''; sync(); });
      q(root, 'azL').addEventListener('input', (e) => { e.target.dataset.touched = '1'; sync(); });
      this.refresh();
    },
    refresh() {
      const out = $('#azOut'); if (!out) return;
      const D = S.D, a = S.az, P = D.players.get(String(a.pid));
      if (!P) { out.innerHTML = '<div class="empty mt">Choose a player from the list.</div>'; return; }
      let line = parseFloat(a.line); const auto = isNaN(line);
      const reference=App.reference?.find(P.id,a.key), usingRef=auto&&!!reference;
      const field=$('#azL');
      if(field)field.placeholder=reference?'Auto: '+f1(reference.line):'Season example';
      if (auto) line = reference ? reference.line : defaultLine(P, a.key);
      const A = E.analyze(D, P, a.key, line);
      if (!A.ok) { out.innerHTML = `<div class="card mt"><b>${esc(P.name)}</b><p class="muted">${esc(A.err)}.</p></div>`; return; }
      const sx = A.S, win = a.win, rowsAll = P.logs.slice().reverse();
      const rows = (win ? rowsAll.slice(-win) : rowsAll).map((l) => ({ date: l.date, opp: l.opp, home: l.home, v: sx.f(l), min: l.MIN }));
      const roll = rows.map((r, i) => mean(rows.slice(Math.max(0, i - 4), i + 1).map((x) => x.v)));
      const ln = (x) => `${f1(x)}`, over = A.pOver, under = A.pUnder, push = A.pPush;
      const hitRow = (lbl, h) => `<tr><td>${lbl}</td><td>${h.n}</td><td>${h.over}</td><td>${h.under}</td><td>${h.push}</td><td><b>${h.n ? pc(h.pick / h.n) : '-'}</b></td></tr>`;
      const cmp = [['Edge vs line', A.comps.edge], ['Consistency', A.comps.consistency], ['Sample size', A.comps.sample], ['Minutes role', A.comps.minutes], ['Matchup/context', A.comps.context]];
      const o = A.opp;
      let h = `<div class="card mt"><div class="az-head"><div><h2>${esc(P.name)}</h2><div class="muted small">${esc(App.matchup(A))} · ${esc(App.whenTxt(A))} ${App.injChip(A.inj)}</div>
          ${A.inj ? `<div class="small warnc" style="margin-top:4px">${esc(A.inj.status)}${A.inj.note ? ': ' + esc(A.inj.note) : ''}</div>` : ''}</div>
        <div class="pickbig">${App.sideChip(A.side)}<div class="big num">${ln(line)} <span style="font-size:15px;font-weight:600">${esc(sx.label)}</span></div>${usingRef ? '<div class="small muted ap-source-chip">'+esc(App.reference.lineLabel(reference))+'</div>' : auto ? '<div class="small muted">Example line from the season average. Enter your own line above.</div>' : reference ? '<div class="small muted">Your entered line · sportsbook reference '+f1(reference.line)+' · '+esc(App.reference.lineLabel(reference))+'</div>' : ''}</div></div>
        <div class="probbar" role="img" aria-label="Over ${pc(over)}, under ${pc(under)}"><i style="width:${over * 100}%;background:var(--blue)"></i><i style="width:${under * 100}%;background:var(--orange)"></i></div>
        <div class="legend"><span><span class="sw" style="background:var(--blue)"></span>Over ${pc(over, 1)}</span><span><span class="sw" style="background:var(--orange)"></span>Under ${pc(under, 1)}</span>${push > 0.005 ? `<span class="muted">Push ${pc(push, 1)} (counted in the split)</span>` : ''}</div>
        <div class="small muted">Win estimate for the ${A.side.toLowerCase()}: <b class="num" style="color:var(--ink)">${pc(A.prob, 1)}</b>. Blends a ${esc(A.distKind)} model with the real hit rate, then pulls it toward 50% because past games overstate certainty.</div>
        <div style="display:flex;gap:14px;align-items:center;margin-top:10px"><div style="font-size:30px;font-weight:800" class="num">${A.conf}</div><div style="flex:1"><div class="small muted">Rating out of 100 · a ranking score, not a probability</div>${App.meter(A.conf)}</div></div>
        ${A.isAvoid ? `<div class="small mt" style="display:flex;gap:5px;flex-wrap:wrap">${A.avoid.map((x) => `<span class="chip bad">${esc(x)}</span>`).join('')}</div>` : ''}
        ${usingRef?'<p class="small muted mt">Auto-loaded source reference; no changes made to your saved lines or tracker.</p>':`<div class="btns mt"><button class="btn sm" type="button" data-act="track" data-pid="${esc(P.id)}" data-key="${esc(a.key)}" data-line="${line}">Track this pick</button><button class="btn sm" type="button" id="azAdd">Add to my lines</button></div>`}</div>`;

      h += sec('Key numbers') + `<div class="kv">
        <div><div class="l">Projection</div><div class="v num">${f1(A.proj)}</div></div><div><div class="l">Season avg</div><div class="v num">${f1(A.season)}</div></div>
        <div><div class="l">Last 5 avg</div><div class="v num">${f1(A.l5)}</div></div><div><div class="l">Last 10 avg</div><div class="v num">${f1(A.l10)}</div></div>
        <div><div class="l">Std deviation</div><div class="v num">${f1(A.sd)}</div></div><div><div class="l">Games</div><div class="v num">${A.n}</div></div>
        <div><div class="l">Minutes L5 / season</div><div class="v num">${f1(A.min5)} / ${f1(A.minSeason)}</div></div>
        <div><div class="l">Home / away avg</div><div class="v num">${A.homeAvg == null ? '-' : f1(A.homeAvg)} / ${A.awayAvg == null ? '-' : f1(A.awayAvg)}</div></div></div>`;

      h += sec('Hit rate against this line', 'How often the pick side would have cashed') + `<div class="card tscroll"><table class="t"><thead><tr><th>Window</th><th>Games</th><th>Over</th><th>Under</th><th>Push</th><th>${esc(A.side === 'OVER' ? 'Over' : 'Under')} hit rate</th></tr></thead><tbody>
        ${hitRow('Last 5', A.hit.l5)}${hitRow('Last 10', A.hit.l10)}${hitRow('Last 15', A.hit.l15)}${hitRow('Last 20', A.hit.l20)}${hitRow('Season', A.hit.season)}</tbody></table></div>`;

      h += sec('Game log', '', `<div class="seg" role="group" aria-label="Games shown">${WINS.map((w) => `<button type="button" data-win="${w}" aria-pressed="${win === w}">${w ? 'L' + w : 'All'}</button>`).join('')}</div>`) +
        `<div class="card"><div class="legend"><span><span class="sw" style="background:var(--good)"></span>${A.side === 'OVER' ? 'Went over' : 'Stayed under'}</span><span><span class="sw" style="background:var(--neutral)"></span>Missed</span><span><span class="sw ln"></span>Line</span><span><span class="sw lnb"></span>5-game average</span></div><div class="chart" id="logC"></div></div>`;

      h += sec('Likely outcomes', 'Model probability for each result') + `<div class="card"><div class="legend"><span><span class="sw" style="background:var(--blue)"></span>Over</span><span><span class="sw" style="background:var(--orange)"></span>Under</span><span><span class="sw ln"></span>Line</span></div><div class="chart" id="distC"></div></div>`;

      h += sec('Why this rating') + `<div class="card"><ul class="why">${A.reasons.map((r) => `<li class="${r.tone}">${esc(App.cap(r.text))}</li>`).join('')}</ul><div class="sub-h">Rating ingredients</div>${cmp.map(([l, v]) => `<div class="comp"><span>${l}</span>${App.meter(Math.round(v * 100))}<b class="num" style="color:var(--ink)">${Math.round(v * 100)}</b></div>`).join('')}</div>`;

      if (A.ctx && o) h += sec('Matchup', `${esc(A.ctx.opp)} defense vs ${esc(sx.label)}`) + `<div class="card"><div class="small">${esc(A.ctx.opp)} allows <b class="num">${f1(o.allowed)}</b> per game, ${E.ordinal(o.rank)} fewest of ${o.of} (league ${f1(o.league)}). Team level only, not tracked by position.</div><div class="chart" id="rankC"></div></div>`;
      else h += sec('Matchup') + '<div class="card muted">No game on the loaded slate, so no matchup adjustment was applied.</div>';

      if (A.h2h.n) h += sec('Against this opponent', `${A.h2h.n} game${A.h2h.n > 1 ? 's' : ''} across this and last season`) + `<div class="card tscroll"><table class="t"><thead><tr><th>Date</th><th>Opp</th><th>${esc(sx.label)}</th></tr></thead><tbody>${A.h2h.games.map((g) => `<tr><td>${esc(g.date)}</td><td>${g.home ? 'vs' : '@'} ${esc(g.opp)}</td><td>${f1(g.v)}</td></tr>`).join('')}</tbody></table><div class="small muted" style="margin-top:6px">Average ${f1(A.h2h.avg)}. Small samples, so this barely moves the rating.</div></div>`;
      if (A.ww.length) h += sec('Teammate absences') + `<div class="card">${A.ww.map((w) => `<div class="small" style="margin:4px 0">${esc(w.q)} is ${esc(w.status.toLowerCase())}. In ${w.n_out} games without him, ${esc(P.name)} averaged ${w.delta >= 0 ? '+' : ''}${f1(w.delta)} ${esc(sx.label)} versus with him. Applied: ${w.applied >= 0 ? '+' : ''}${f1(w.applied)} (shrunk for small samples).</div>`).join('')}</div>`;

      h += `<details class="card mt"><summary>Full game log table (${P.logs.length} games)</summary><div class="tscroll" style="margin-top:8px"><table class="t"><thead><tr><th>Date</th><th>Opp</th><th>Min</th><th>${esc(sx.label)}</th><th>Result</th></tr></thead><tbody>${P.logs.map((l) => { const v = sx.f(l), hit = A.side === 'OVER' ? v > line : v < line; return `<tr><td>${esc(l.date)}</td><td>${l.home ? 'vs' : '@'} ${esc(l.opp)}</td><td>${f1(l.MIN)}</td><td>${f1(v)}</td><td>${v === line ? 'Push' : hit ? '<span class="pos">Hit</span>' : 'Miss'}</td></tr>`; }).join('')}</tbody></table></div></details>`;
      out.innerHTML = h;

      Ch.logChart($('#logC', out), { rows, line, side: A.side, roll, unit: sx.label, aria: `Last ${rows.length} games of ${sx.label} for ${P.name} against a line of ${f1(line)}` });
      Ch.distChart($('#distC', out), { bins: E.distBins(A), line, unit: sx.label, aria: `Probability of each ${sx.label} result for ${P.name}` });
      if (A.ctx && o) Ch.rankStrip($('#rankC', out), { teams: Object.entries(D.teams).filter(([, t]) => t.allowed).map(([team, t]) => ({ team, v: sx.f(t.allowed) })), team: A.ctx.opp, league: o.league, aria: `${A.ctx.opp} rank among teams for ${sx.label} allowed` });
      out.querySelectorAll('[data-win]').forEach((b) => b.addEventListener('click', () => { S.az.win = parseInt(b.dataset.win, 10); this.refresh(); }));
      const add = $('#azAdd', out);
      if (add) add.addEventListener('click', async () => { await App.addLines([{ pid: P.id, key: a.key, line }], 'manual'); add.textContent = 'Added ✓'; add.disabled = true; });
    },
  };

  /* ================================================================ 2-PICK */
  let lastPairs = [];
  App.views.pairs = {
    render(root) {
      const p = S.pair;
      root.innerHTML = `<div class="sec" style="margin-top:6px"><h1 style="font-size:22px">2-Pick builder</h1><span class="hint">Both picks must hit</span></div>
      <div class="card"><div class="filters" style="margin:0">
        <div class="fld" style="flex:0 1 130px"><label for="pyO">Payout multiple</label><input type="number" id="pyO" step="0.1" min="1.1" value="${p.payout}" inputmode="decimal"></div>
        <div class="fld"><label for="pyM">Each leg at least</label><select id="pyM">${[0.5, 0.54, 0.58, 0.62, 0.66].map((n) => opt(n, pc(n), p.minLeg)).join('')}</select></div>
        <label class="chk"><input type="checkbox" id="pyS" ${p.skipSame ? 'checked' : ''}> Skip same-game pairs</label></div>
        <p class="small muted" style="margin:10px 0 0">Check the payout shown in the PrizePicks app before relying on this. Each leg must win about <b id="pyBE" class="num" style="color:var(--ink)"></b> of the time just to break even. Same-game and same-team legs move together, which changes the real odds in ways this tool does not model.</p></div>
      <div id="pyOut"></div>`;
      const upd = () => { p.payout = Math.max(1.1, parseFloat(q(root, 'pyO').value) || 3); p.minLeg = parseFloat(q(root, 'pyM').value); p.skipSame = q(root, 'pyS').checked; this.refresh(); };
      ['pyO', 'pyM', 'pyS'].forEach((id) => q(root, id).addEventListener('input', upd));
      this.refresh();
    },
    refresh() {
      const out = $('#pyOut'); if (!out) return;
      const p = S.pair, items = App.scored();
      const r = E.buildPairs(S.D, items, { payout: p.payout, skipSameGame: p.skipSame, minLeg: p.minLeg });
      $('#pyBE').textContent = pc(r.breakEven, 1);
      lastPairs = r.pairs;
      if (!S.lines.length) { out.innerHTML = '<div class="card mt"><b>Add lines first.</b><p class="muted">Pairs are built from the props you have loaded.</p><button class="btn pri" type="button" data-act="go" data-tab="props">Add lines</button></div>'; return; }
      if (!r.pairs.length) { out.innerHTML = `<div class="card mt"><b>No pairs qualify.</b><p class="muted">${r.legCount} leg${r.legCount === 1 ? '' : 's'} cleared the filters. Lower the minimum, allow same-game pairs, or add more lines.</p></div>`; return; }
      const leg = (x) => `<div class="small"><b>${esc(x.A.P.name)}</b> ${App.sideChip(x.A.side)} ${f1(x.A.line)} ${esc(x.A.S.label)}<div class="muted">${esc(App.matchup(x.A))} · ${pc(x.A.prob)} · hit ${App.hitTxt(x.A, 10)} last 10</div></div>`;
      out.innerHTML = sec('Best pairs', `${r.legCount} eligible legs · ranked by combined win estimate`) + `<div class="grid g2">${r.pairs.map((x, i) => `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><b class="num" style="font-size:22px">${pc(x.p, 1)}</b><span class="small ${x.ev > 0 ? 'pos' : 'neg'}">${x.ev > 0 ? 'Above' : 'Below'} break-even (${x.p * p.payout - 1 >= 0 ? '+' : ''}${((x.p * p.payout - 1) * 100).toFixed(0)}% EV)</span></div>
        <div style="display:grid;gap:10px;margin:10px 0">${leg(x.a)}${leg(x.b)}</div>
        ${x.sameGame || x.sameTeam ? `<div class="small warnc" style="margin-bottom:8px">${x.sameGame ? 'Same game' : 'Same team'}: results are correlated, so the combined number is only a rough guide.</div>` : ''}
        <button class="btn sm" type="button" data-act="trackPair" data-i="${i}">Track both picks</button></div>`).join('')}</div>
        <p class="small muted mt">EV assumes the win estimates are accurate and the payout is ${p.payout}x. Treat a positive number as "worth a look", not as a promise.</p>`;
    },
  };
  App.acts.trackPair = async (t) => { const x = lastPairs[+t.dataset.i]; if (!x) return; const n = await App.trackItems([x.a, x.b]); t.textContent = n ? 'Tracked ✓' : 'Already tracked'; t.disabled = true; };

  /* ================================================================ TRACKER */
  const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function toCsv(list) {
    const head = ['date', 'player', 'team', 'stat', 'line', 'side', 'win_estimate', 'rating', 'result', 'actual'];
    return [head.join(','), ...list.map((e) => [e.date, e.name, e.team, (E.STAT_BY_KEY[e.key] || { label: e.key }).label, e.line, e.side, e.prob, e.conf, e.result ? e.result.outcome : 'PENDING', e.result && e.result.value != null ? e.result.value : ''].map(csvCell).join(','))].join('\n');
  }
  App.views.tracker = {
    onTrack() { if (S.tab === 'tracker') this.render($('#view')); },
    render(root) {
      const list = S.track.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0)));
      const st = E.trackerStats(list);
      const tile = (l, v, s) => `<div class="tile"><div class="l">${l}</div><div class="v num">${v}</div><div class="s">${s}</div></div>`;
      const brk = (arr) => arr.length ? arr.map((r) => `<tr><td>${esc(r.k)}</td><td>${r.n}</td><td>${r.hit}</td><td><b>${pc(r.hit / r.n)}</b></td></tr>`).join('') : '<tr><td colspan="4" class="muted">No graded picks yet</td></tr>';
      const res = (e) => { const o = e.result ? e.result.outcome : 'PEND'; const icon = { HIT: '✓', MISS: '✕', PUSH: '=', DNP: '–', PEND: '…' }[o]; const lbl = { HIT: 'Hit', MISS: 'Miss', PUSH: 'Push', DNP: 'DNP', PEND: 'Pending' }[o]; return `<span class="res ${o}">${icon} ${lbl}</span>`; };
      root.innerHTML = `<div class="sec" style="margin-top:6px"><h1 style="font-size:22px">Tracker</h1><span class="hint">Every saved pick is graded against real box scores once they are in your data file</span></div>
      <div class="tiles">${tile('Record', st.graded ? `${st.hit}-${st.miss}` : '-', `${st.push} push · ${st.dnp} DNP · ${st.pending} pending`)}${tile('Hit rate', st.rate == null ? '-' : pc(st.rate, 1), st.avgProb == null ? 'no graded picks' : 'predicted ' + pc(st.avgProb, 1))}${tile('Brier score', st.brier == null ? '-' : st.brier.toFixed(3), 'lower is better; 0.250 = coin flip')}${tile('Saved picks', list.length, 'stored ' + (St.cloud.state === 'on' ? 'in your account' : 'on this device'))}</div>
      <div class="btns mt"><button class="btn" type="button" id="trGrade" ${S.D ? '' : 'disabled'}>Grade pending picks</button><button class="btn" type="button" id="trCsv" ${list.length ? '' : 'disabled'}>Export CSV</button><button class="btn" type="button" id="trJson" ${list.length ? '' : 'disabled'}>Export backup</button><button class="btn ghost" type="button" id="trImp">Import backup</button></div>
      <div id="trMsg" class="small mt"></div><div id="trImpBox" hidden><textarea id="trImpTa" placeholder="Paste a backup you exported earlier" spellcheck="false"></textarea><div class="btns" style="margin-top:6px"><button class="btn pri" type="button" id="trImpGo">Import</button></div></div>
      ${S.D ? '' : '<div class="banner info mt">Load a data file on the Data tab to grade picks.</div>'}
      ${list.length ? '' : '<div class="card mt"><b>Nothing tracked yet.</b><p class="muted">Use "Track this pick" on any prop, or "Save top 10" on the Today tab. After the games, load a fresh data file and picks are graded automatically.</p></div>'}
      ${st.graded ? `<div class="grid g2 mt"><div class="card"><div class="lbl">Calibration</div><div class="small muted">Dots on the dashed line mean the estimates were honest.</div><div class="chart" id="calC"></div></div><div class="card"><div class="lbl">Hit rate over time</div><div class="chart" id="cumC"></div></div></div>
      <div class="grid g3 mt">${[['By side', st.bySide], ['By stat', st.byStat], ['By rating', st.byTier]].map(([t, a]) => `<div class="card tscroll"><table class="t"><thead><tr><th>${t}</th><th>N</th><th>Hit</th><th>Rate</th></tr></thead><tbody>${brk(a)}</tbody></table></div>`).join('')}</div>` : ''}
      ${list.length ? sec('All picks') + `<div class="card tscroll"><table class="t"><thead><tr><th>Date</th><th>Pick</th><th>Win est.</th><th>Rating</th><th>Actual</th><th>Result</th><th></th></tr></thead><tbody>${list.map((e) => { const sx = E.STAT_BY_KEY[e.key] || { label: e.key }; return `<tr><td>${esc(e.date)}</td><td style="text-align:left"><b>${esc(e.name)}</b><div class="small muted">${esc(e.side.toLowerCase())} ${f1(e.line)} ${esc(sx.label)}</div></td><td>${pc(e.prob)}</td><td>${e.conf}</td><td>${e.result && e.result.value != null ? f1(e.result.value) : '-'}</td><td>${res(e)}</td><td><button class="x btn ghost sm" type="button" data-act="rmTrack" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.name)} pick">✕</button></td></tr>`; }).join('')}</tbody></table></div>` : ''}`;
      const msg = q(root, 'trMsg');
      q(root, 'trGrade').addEventListener('click', () => { const n = App.gradeAll(); msg.innerHTML = n ? `<span class="pos">Graded ${n} pick${n > 1 ? 's' : ''}.</span>` : '<span class="muted">Nothing new to grade. The games must appear in your data file first.</span>'; });
      q(root, 'trCsv').addEventListener('click', () => deliver('prop-lab-picks.csv', toCsv(list), msg));
      q(root, 'trJson').addEventListener('click', () => deliver('prop-lab-backup.json', JSON.stringify(list), msg));
      q(root, 'trImp').addEventListener('click', () => { $('#trImpBox').hidden = !$('#trImpBox').hidden; });
      q(root, 'trImpGo').addEventListener('click', async () => {
        try {
          const arr = JSON.parse(q(root, 'trImpTa').value), ok = arr.filter((e) => e && e.id && e.pid && e.key && e.side && typeof e.line === 'number' && e.date);
          if (!ok.length) throw new Error('none');
          const map = new Map(S.track.map((e) => [e.id, e])); ok.forEach((e) => map.set(e.id, e));
          await St.replaceAllEntries([...map.values()]); S.track = St.entries(); msg.innerHTML = `<span class="pos">Imported ${ok.length} picks.</span>`; this.render(root);
        } catch (e) { msg.innerHTML = '<span class="warnc">That does not look like a backup from this page.</span>'; }
      });
      if (st.graded) { Ch.calibChart($('#calC', root), st.buckets); Ch.cumChart($('#cumC', root), st.cum, 0.577); }
    },
  };
  App.acts.rmTrack = async (t) => { await St.removeEntry(t.dataset.id); S.track = St.entries(); App.views.tracker.render($('#view')); };

  /* ================================================================ DATA */
  const SRC_ORDER = ['game_logs', 'schedule', 'injuries', 'opp_defense', 'with_without', 'sportsbook_display', 'odds'];
  const SRC_NOTE = { game_logs: 'ESPN completed-game box scores', schedule: 'NBA scoreboard (ESPN as backup)', injuries: 'ESPN injury feed', opp_defense: 'Computed from the same game logs', with_without: 'Computed from the same game logs', sportsbook_display: 'SportsGameOdds reference snapshots', odds: 'The Odds API sportsbook consensus (optional)' };
  let scriptText = null;
  async function getScript() {
    if (scriptText) return scriptText;
    const r = await fetch('fetch_nba_data.txt', { cache: 'no-store' }); if (!r.ok) throw new Error('missing');
    return (scriptText = await r.text());
  }
  async function loadText(text, label) {
    const raw = JSON.parse(text), D = E.loadDataset(raw);
    S.D = D; S.dsNote = label;
    await St.saveDataset(text, raw.meta.generated_at);
    App.gradeAll();
    if (St.cloud.state === 'on') { St.cloudSaveDataset(text, raw.meta.generated_at).then((ok) => { S.dsNote = ok ? label + ' · also saved to your account' : label; if (S.tab === 'data') App.views.data.render($('#view')); }).catch(() => {}); }
    return D;
  }
  App.views.data = {
    render(root) {
      const D = S.D, src = D ? D.meta.sources || {} : {}, cl = St.cloud;
      const cloudTxt = cl.state === 'on' ? 'Signed in. Your data file and tracker sync across your devices.' : cl.state === 'connecting' ? 'Connecting…' : cl.state === 'error' ? 'Sync unavailable (' + esc(cl.msg) + '). Everything still works on this device.' : esc(cl.msg || 'Sync is off. Data stays on this device.');
      const status = (v) => (v?.cached ? '<span class="chip warn">Cached</span>' : v?.empty ? '<span class="chip warn">Empty response</span>' : !v ? '<span class="chip">Not in file</span>' : v.ok ? '<span class="chip good">✓ Loaded</span>' : '<span class="chip bad">✕ Failed</span>');
      const rowSrc = (k) => { const v = src[k]; return `<tr><td style="text-align:left"><b>${esc(App.SRC_LABEL[k])}</b><div class="small muted">${esc(v && v.name ? v.name : SRC_NOTE[k])}</div></td><td>${status(v)}</td><td>${v && v.fetched_at ? esc(clock(v.fetched_at)) + '<div class="small muted">' + esc(ago(v.fetched_at)) + '</div>' : '-'}</td><td style="text-align:left" class="small muted">${esc(v ? (v.ok ? v.detail || '' : v.error || '') : D ? 'Not collected' : 'No file loaded')}</td></tr>`; };
      root.innerHTML = `<div class="sec" style="margin-top:6px"><h1 style="font-size:22px">Data</h1><span class="hint">Where every number comes from</span></div>
      <label class="drop" id="drop" for="file" tabindex="0"><b>${D ? 'Replace data file' : 'Upload nba_data.json'}</b><div class="muted small" style="margin-top:4px">Tap to choose the file, or drop it here</div><input type="file" id="file" accept=".json,application/json" hidden></label>
      <div id="upMsg" class="small mt">${D ? `<span class="pos">Loaded ${D.players.size} players, ${D.games.length} games.</span> <span class="muted">${esc(S.dsNote)}</span>` : ''}</div>
      <div class="card mt"><div class="sec"><h2>Sportsbook reference view</h2><button type="button" class="btn sm" data-act="go" data-tab="sportsbook">Open sportsbook lines</button></div><p class="small muted">SportsGameOdds checks automatically near NBA tip-off when the free-tier budget permits. Its published snapshot is timestamped and automatically displayed in Props, Today, player research and comparisons. Provider references are kept separate from your saved lines.</p></div>
      <div class="sec"><h2>Data sources</h2><span class="hint">${D ? 'File built ' + esc(clock(D.meta.generated_at)) + ' (' + esc(ago(D.meta.generated_at)) + ')' : 'Nothing loaded yet'}</span></div>
      <div class="card tscroll"><table class="t"><thead><tr><th>Category</th><th>Status</th><th>Last updated</th><th>Detail</th></tr></thead><tbody>${SRC_ORDER.map(rowSrc).join('')}
        <tr><td style="text-align:left"><b>PrizePicks lines</b><div class="small muted">No public feed. Entered by you.</div></td><td><span class="chip ${S.lines.length ? 'good' : ''}">${S.lines.length ? '✓ ' + S.lines.length + ' entered' : 'None yet'}</span></td><td>${S.linesMeta.ts ? esc(clock(new Date(S.linesMeta.ts).toISOString())) + '<div class="small muted">' + esc(ago(new Date(S.linesMeta.ts).toISOString())) + '</div>' : '-'}</td><td style="text-align:left" class="small muted">${S.linesMeta.src === 'book' ? 'Sportsbook reference lines, not PrizePicks lines' : 'Typed or pasted by you'}</td></tr></tbody></table></div>
      <div class="card mt"><div class="sec"><h2>Automatic refresh</h2><button class="btn pri sm" id="refreshNow" type="button">Check for updates</button></div><p class="small muted">New hosted stats are scheduled about every 30 minutes. The open dashboard checks every 2 minutes; sportsbook reference values refresh independently on the same slate, without resetting your active research.</p><p class="small" id="refreshStatus" aria-live="polite"></p></div>
      <div class="sec"><h2>Get fresh data</h2></div>
      <div class="card"><ol class="steps"><li>On a computer, install Python, then run <code>pip install nba_api pandas requests</code> once.</li><li>Copy the script below into a file called <code>fetch_nba_data.py</code> and run <code>python fetch_nba_data.py</code>. It takes about a minute and creates <b>nba_data.json</b>.</li><li>Upload that file above. Run it again on game days for current injuries and results.</li></ol>
        <div class="btns mt"><button class="btn pri" type="button" id="cpScript">Copy the script</button></div><div id="cpMsg" class="small mt"></div>
        <details style="margin-top:10px"><summary class="small">Optional: sportsbook reference lines</summary><p class="small muted" style="margin:8px 0">A free key from the-odds-api.com adds sportsbook consensus lines. They are not PrizePicks lines, only a starting point. The key goes into the copied script text and is not saved by this page.</p><div class="fld"><label for="oddsKey">The Odds API key</label><input type="text" id="oddsKey" autocomplete="off" spellcheck="false" placeholder="paste key (optional)"></div></details>
        <details style="margin-top:10px"><summary class="small">No computer? Using Google Colab</summary><p class="small muted" style="margin:8px 0">Paste the script into a Colab cell, put <code>!pip install nba_api</code> above it, and run. The file downloads automatically. NBA servers sometimes block cloud notebooks. If it fails with a timeout, run it on a home computer instead.</p></details></div>
      <div class="sec"><h2>Storage</h2></div>
      <div class="card"><div class="small">${cloudTxt}</div><div class="btns mt"><button class="btn ghost" type="button" id="clr">Clear stored data file and lines</button></div><div id="clrMsg" class="small mt"></div></div>`;
      App.profile?.updateRefreshStatus();
      q(root, 'refreshNow').onclick = async () => {
        const b = q(root, 'refreshNow'); b.disabled = true; b.textContent = 'Checking…';
        try { await App.refreshHosted({ force: true }); } finally { if (b.isConnected) { b.disabled = false; b.textContent = 'Check for updates'; } App.profile?.updateRefreshStatus(); }
      };
      const msg = q(root, 'upMsg');
      const take = async (f) => {
        if (!f) return; msg.innerHTML = '<span class="muted">Reading…</span>';
        try { const D2 = await loadText(await f.text(), 'Loaded from ' + f.name); msg.innerHTML = `<span class="pos">Loaded ${D2.players.size} players and ${D2.games.length} games.</span>`; App.render(); }
        catch (e) { msg.innerHTML = `<span class="neg">Could not read that file: ${esc(e.message || e)}</span>`; }
      };
      const drop = q(root, 'drop');
      q(root, 'file').addEventListener('change', (e) => take(e.target.files[0]));
      ['dragenter', 'dragover'].forEach((n) => drop.addEventListener(n, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((n) => drop.addEventListener(n, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
      drop.addEventListener('drop', (e) => take(e.dataTransfer.files[0]));
      drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); q(root, 'file').click(); } });
      q(root, 'cpScript').addEventListener('click', async () => {
        const box = q(root, 'cpMsg');
        try {
          let t = await getScript(); const k = q(root, 'oddsKey').value.trim();
          if (k && /^[A-Za-z0-9_-]+$/.test(k)) t = t.replace('ODDS_API_KEY = os.environ.get("ODDS_API_KEY", "")', 'ODDS_API_KEY = "' + k + '"');
          try { await navigator.clipboard.writeText(t); box.innerHTML = '<span class="pos">Script copied. Paste it into a file named fetch_nba_data.py.</span>'; }
          catch (e) { box.innerHTML = '<span class="warnc">Select and copy the script:</span><textarea readonly rows="8" style="margin-top:6px"></textarea>'; const ta = box.querySelector('textarea'); ta.value = t; ta.addEventListener('focus', () => ta.select()); }
        } catch (e) { box.innerHTML = '<span class="neg">Could not load the script text.</span>'; }
      });
      let armed = false;
      q(root, 'clr').addEventListener('click', async (e) => {
        if (!armed) { armed = true; e.target.textContent = 'Press again to confirm'; return; }
        await St.clearLocal(); S.D = null; S.lines = []; S.linesMeta = { ts: null, src: '' }; q(root, 'clrMsg').innerHTML = '<span class="pos">Cleared. Your saved tracker picks were kept.</span>'; App.render();
      });
    },
  };

  /* ================================================================ cloud sync of the dataset */
  App.syncCloud = function () {
    St.onCloud(async (c) => {
      if (c.state !== 'on') { if (S.tab === 'data') App.views.data.render($('#view')); return; }
      St.startTrackerSync();
      try {
        const meta = await St.cloudDatasetMeta();
        if (meta === undefined) return;                                   // unreadable: never overwrite blindly
        const local = await St.getDataset();
        if (meta && (!local || (meta.gen || '') > (local.gen || ''))) {
          const text = await St.cloudLoadDataset(meta); S.D = E.loadDataset(JSON.parse(text)); await St.saveDataset(text, meta.gen); S.dsNote = 'Loaded from your account'; App.gradeAll(); App.render();
        } else if (local && (!meta || (local.gen || '') > (meta.gen || ''))) { await St.cloudSaveDataset(local.text, local.gen); }
      } catch (e) { /* stay local */ }
      if (S.tab === 'data') App.views.data.render($('#view'));
    });
  };


  /* Player statistics directory */
  App.tabs = App.tabs.filter(t => t[0] !== 'analyzer');
  App.tabs.splice(1, 0, ['players', 'Players']);
  const playerUI = { query: '' };
  App.views.players = {
    render(root) {
      const D = S.D;
      if (!D) { root.textContent = 'Player statistics are not loaded yet.'; return; }
      const players = [...D.players.values()].sort((a,b) => a.name.localeCompare(b.name));
      const photo = p => 'https://a.espncdn.com/i/headshots/nba/players/full/' + encodeURIComponent(p.id) + '.png';
      root.innerHTML = '<div class="sec"><h1>Players</h1><span class="hint">Search, select and explore player statistics</span></div><div class="card"><label for="playerSearch">Search by player or team</label><input type="search" id="playerSearch" placeholder="Search NBA players..." autocomplete="off"><div id="playerResults" class="player-directory"></div></div><div id="playerProfile" style="margin-top:16px"></div>';
      const search = root.querySelector('#playerSearch'), results = root.querySelector('#playerResults'), profile = root.querySelector('#playerProfile');
      search.value = playerUI.query;
      const drawProfile = () => {
        const p = D.players.get(String(S.az.pid));
        if (!p) { profile.innerHTML = '<div class="empty">Select a player to view their statistics.</div>'; return; }
        const today = D.gameByTeam.get(p.team);
        const next = (D.tomorrowGames || []).find(g => g.home === p.team || g.away === p.team);
        const nextLabel = next ? 'Tomorrow: ' + (next.home === p.team ? 'vs ' + next.away : '@ ' + next.home) : '';
        profile.innerHTML = '<div class="card feature-head"><img src="'+photo(p)+'" alt=""><div><h2>'+esc(p.name)+'</h2><p class="muted">'+esc(p.team+(today?' · Today: '+(today.home?'vs ':'@ ')+today.opp:''))+'</p><p class="muted">'+esc(nextLabel)+'</p></div></div><div id="playerReferences" class="card mt">'+(App.reference?.playerHtml(p.id)||'')+'</div><div id="embeddedAnalyzer"></div>';
        App.views.analyzer.render(profile.querySelector('#embeddedAnalyzer'));
      };
      const drawList = () => {
        playerUI.query = search.value;
        const query = E.normName(search.value);
        const matches = players.filter(p => E.normName(p.name+' '+p.team).includes(query));
        results.innerHTML = matches.map(p => '<button type="button" class="btn player-choice" aria-pressed="'+(String(S.az.pid)===String(p.id))+'" data-player="'+esc(p.id)+'"><img loading="lazy" alt="" src="'+photo(p)+'"><span>'+esc(p.name)+'<br><small class="muted">'+esc(p.team)+'</small></span></button>').join('') || '<p>No matching players.</p>';
        results.querySelectorAll('[data-player]').forEach(b => b.onclick = () => {S.az.pid=b.dataset.player;S.az.line='';drawList();drawProfile();profile.scrollIntoView({block:'start',behavior:'smooth'});});
      };
      search.oninput=drawList; drawList(); drawProfile();
    }
  };

  App.tabs = App.tabs.map(t => t[0] === 'pairs' ? ['pairs','Pick Builder'] : t);
  const compactComparison = (()=>{try{return JSON.parse(localStorage.getItem('ap-comparison'))||[];}catch(e){return [];}})();
  App.views.pairs = {
    render(root) {
      const D=S.D;
      const players=[...D.players.values()].sort((a,b)=>a.name.localeCompare(b.name));
      root.innerHTML='<div class="sec"><h1>Pick Builder</h1><span class="hint">Compare player statistics</span></div><div class="card"><div class="filters"><div class="fld"><label>Player</label><input id="pbName" list="pbNames" placeholder="Search player"><datalist id="pbNames">'+players.map(p=>'<option value="'+esc(p.name)+'">').join('')+'</datalist></div><div class="fld"><label>Statistic</label><select id="pbStat">'+E.STAT_DEFS.map(d=>opt(d.k,d.label,'PTS')).join('')+'</select></div><button class="btn pri" id="pbAdd">Add player</button></div><div id="pbMessage" class="small muted"></div></div><div class="sec"><h2>Comparison</h2><button class="btn sm" id="pbClear">Clear all</button></div><div class="card tscroll" id="pbTable"></div>';
      const get=id=>root.querySelector('#'+id);
      const draw=()=>{
        try{localStorage.setItem('ap-comparison',JSON.stringify(compactComparison));}catch(e){}
        get('pbTable').innerHTML=compactComparison.length?'<table class="t"><thead><tr><th>Player / stat</th><th>Sportsbook reference</th><th>Projection</th><th>Last 5</th><th>Last 10</th><th>Season</th><th></th></tr></thead><tbody>'+compactComparison.map((x,i)=>{
          const p=D.players.get(x.id), d=E.STAT_BY_KEY[x.key];if(!p||!d)return '';
          const v=p.logs.map(d.f), avg=v.length?E.mean(v):0,a=E.analyze(D,p,x.key,avg),ref=App.reference?.find(p.id,x.key);
          return '<tr><td><b>'+esc(p.name)+'</b><br><small class="muted">'+esc(d.label)+'</small></td><td>'+(ref?'<b title="'+esc(App.reference.lineLabel(ref))+'">'+f1(ref.line)+'</b><small class="muted"> · SGO '+esc(App.clock(new Date(ref.ts).toISOString()))+'</small>':'—')+'</td><td>'+(a.ok?f1(a.proj):'—')+'</td><td>'+(v.length?f1(E.mean(v.slice(0,5))):'—')+'</td><td>'+(v.length?f1(E.mean(v.slice(0,10))):'—')+'</td><td>'+(v.length?f1(avg):'—')+'</td><td><button class="btn sm" data-remove="'+i+'">Remove</button></td></tr>';
        }).join('')+'</tbody></table>':'<div class="empty">Add a player to compare statistics.</div>';
        get('pbTable').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{compactComparison.splice(Number(b.dataset.remove),1);draw();});
      };
      get('pbAdd').onclick=()=>{const p=E.findPlayer(D,get('pbName').value),key=get('pbStat').value;if(!p){get('pbMessage').textContent='Choose a player from the list.';return;}if(!compactComparison.some(x=>x.id===p.id&&x.key===key))compactComparison.push({id:p.id,key});get('pbMessage').textContent='';get('pbName').value='';draw();};
      get('pbClear').onclick=()=>{compactComparison.length=0;draw();};this.refreshReferences=()=>{if(get('pbTable')?.isConnected)draw();};draw();
    }
  };

  // Local research preferences and additional analytics screens.
  const readLocal=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))||f;}catch(e){return f;}};
  const saveLocal=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}};
  const favorites=new Set(readLocal('ap-favorites',[]));
  App.getPersonalLists = () => ({ favorites: [...favorites], comparison: compactComparison.slice() });
  App.restorePersonalLists = (lists) => {
    favorites.clear(); lists.favorites.forEach(id => favorites.add(id));
    compactComparison.splice(0, compactComparison.length, ...lists.comparison);
    saveLocal('ap-favorites', [...favorites]);
    saveLocal('ap-comparison', compactComparison);
  };
  const portrait=p=>'<img class="ap-portrait" loading="lazy" alt="" src="https://a.espncdn.com/i/headshots/nba/players/full/'+encodeURIComponent(p.id)+'.png" onerror="this.hidden=true">';
  const teamLogo=t=>'<img class="ap-team" alt="" src="https://a.espncdn.com/i/teamlogos/nba/500/'+encodeURIComponent(({GSW:'gs',NYK:'ny',NOP:'no',SAS:'sa',UTA:'utah',WAS:'was',BKN:'bkn'})[t]||String(t).toLowerCase())+'.png" onerror="this.hidden=true">';
  const openPlayer=id=>{S.az.pid=String(id);S.az.line='';App.go('players');};
  const bindPlayers=root=>root.querySelectorAll('[data-ap-player]').forEach(b=>b.onclick=()=>openPlayer(b.dataset.apPlayer));
  App.tabs.splice(1,0,['games','Games']);
  App.tabs.splice(App.tabs.length-1,0,['favorites','Favorites'],['accuracy','Accuracy']);
  App.views.games={render(root){
    const D=S.D, games=[...D.games.map(g=>({...g,day:'Today'})),...(D.tomorrowGames||[]).map(g=>({...g,day:'Tomorrow'}))];
    root.innerHTML='<div class="sec"><h1>Game Center</h1><span class="hint">Today and tomorrow · live ESPN scores</span></div><div class="card ap-live-toolbar"><span id="apLiveStatus" role="status">Connecting to scoreboard…</span><button class="btn" id="apLiveRefresh">Refresh scores</button></div><div class="grid g3">'+games.map((g,i)=>'<button class="card ap-game" data-game="'+i+'"><small>'+g.day+'</small><div class="ap-match">'+teamLogo(g.away)+'<b>'+esc(g.away)+'</b><span>@</span><b>'+esc(g.home)+'</b>'+teamLogo(g.home)+'</div><div class="ap-live-score" data-live-score="'+esc(g.id)+'">—</div><small data-live-clock="'+esc(g.id)+'">'+esc(App.tipTime(g.tip_utc,g.status))+'</small><small class="ap-game-refs muted" data-ref-game="'+esc(g.day==='Today'?g.away+'|'+g.home:'')+'"></small></button>').join('')+'</div><div id="apGameDetail" class="mt"></div>';
    const status=root.querySelector('#apLiveStatus'), refresh=root.querySelector('#apLiveRefresh');
    this.refreshReferences=()=>{const refs=App.reference?.activeRows()||[];root.querySelectorAll('[data-ref-game]').forEach(el=>{const teams=el.dataset.refGame.split('|');const n=el.dataset.refGame?refs.filter(r=>teams.includes(D.players.get(r.pid)?.team)).length:0;el.textContent=n?n+' sportsbook reference lines':'';});root.querySelectorAll('[data-ref-pid]').forEach(el=>{const r=App.reference?.find(el.dataset.refPid,'PTS');el.textContent=r?' · SGO PTS '+f1(r.line):'';el.title=r?App.reference.lineLabel(r):'';});};
    this.refreshReferences();
    if(App.liveScoreTimer)clearInterval(App.liveScoreTimer);
    let busy=false;
    const update=async()=>{if(busy||!status.isConnected)return;busy=true;refresh.disabled=true;
      try{
        const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
        const part=k=>day.find(x=>x.type===k).value;
        const res=await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates='+part('year')+part('month')+part('day'),{cache:'no-store'});
        if(!res.ok)throw new Error('Scoreboard HTTP '+res.status);
        const data=await res.json(), events=new Map((data.events||[]).map(e=>[String(e.id),e]));
        for(const node of root.querySelectorAll('[data-live-score]')){
          const e=events.get(node.dataset.liveScore);if(!e)continue;
          const c=e.competitions?.[0], away=c?.competitors?.find(t=>t.homeAway==='away'),home=c?.competitors?.find(t=>t.homeAway==='home'),st=e.status||c?.status;
          if(!away||!home)continue;
          node.textContent=st?.type?.state==='pre'?'—':String(away.score??'—')+' – '+String(home.score??'—');
          node.classList.toggle('ap-live-active',st?.type?.state==='in');
          const clock=[...root.querySelectorAll('[data-live-clock]')].find(x=>x.dataset.liveClock===node.dataset.liveScore);
          if(clock)clock.textContent=st?.type?.shortDetail||st?.type?.detail||'Scheduled';
        }
        status.textContent='ESPN scoreboard · updated '+new Date().toLocaleTimeString();
      }catch(e){status.textContent='Live scoreboard unavailable · showing last available information';}
      finally{busy=false;refresh.disabled=false;}
    };
    refresh.onclick=update;update();App.liveScoreTimer=setInterval(()=>{if(!status.isConnected){clearInterval(App.liveScoreTimer);return;}update();},30000);
    const detail=root.querySelector('#apGameDetail');
    let selected=null, boxBusy=false;
    const loadBox=async()=>{const g=selected, target=detail.querySelector('#apBox');if(!g||!target||!target.isConnected||boxBusy)return;boxBusy=true;
      try{const res=await fetch('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event='+encodeURIComponent(g.id),{cache:'no-store'});if(!res.ok)throw Error('HTTP '+res.status);const data=await res.json();if(selected!==g||!target.isConnected)return;
        const groups=data.boxscore?.players||[], keys=['MIN','PTS','REB','AST','STL','BLK','TO','FG','3PT','FT','+/-'];
        const html=groups.map(group=>{const block=group.statistics?.[0];if(!block)return '';const labels=block.labels||[];const rows=(block.athletes||[]).filter(x=>!x.didNotPlay&&x.stats?.length);if(!rows.length)return '';return '<div class="card mt"><h3 class="ap-match">'+teamLogo(group.team?.abbreviation||'')+esc(group.team?.displayName||'Team')+'</h3><div class="tscroll"><table class="t ap-box-table"><thead><tr><th>Player</th>'+keys.map(k=>'<th>'+k+'</th>').join('')+'</tr></thead><tbody>'+rows.map(x=>{const id=String(x.athlete?.id||''),p=D.players.get(id),name=esc(x.athlete?.displayName||'Unknown');return '<tr><td>'+(p?'<button class="btn ghost" data-ap-player="'+esc(id)+'">'+portrait(p)+name+'</button>':name)+'</td>'+keys.map(k=>'<td>'+esc(x.stats[labels.indexOf(k)]??'—')+'</td>').join('')+'</tr>';}).join('')+'</tbody></table></div></div>';}).join('');
        const lineups=[g.away,g.home].map((team,index)=>{
          const side=index===0?'away':'home';
          const competitor=data.header?.competitions?.[0]?.competitors?.find(c=>c.homeAway===side);
          const group=groups.find(x=>String(x.team?.id)===String(competitor?.team?.id))||groups.find(x=>x.team?.abbreviation===team);
          const athletes=(group?.statistics||[]).flatMap(block=>block.athletes||[]);
          const starters=[...new Map(athletes.filter(x=>x.starter===true&&x.athlete?.id).map(x=>[String(x.athlete.id),x])).values()];
          return '<div class="card ap-lineup"><h3 class="ap-match">'+teamLogo(team)+esc(team)+'</h3><p class="small '+(starters.length===5?'pos':'muted')+'">'+(starters.length===5?'5 starters listed by ESPN':starters.length?starters.length+' starters listed · incomplete':'Starting lineup not available yet')+'</p>'+starters.map(x=>{const id=String(x.athlete.id),p=D.players.get(id),name=esc(x.athlete.displayName||'Unknown'),pos=esc(x.athlete.position?.abbreviation||'');return '<div class="ap-roster">'+(p?portrait(p):'<img class="ap-portrait" loading="lazy" alt="" src="https://a.espncdn.com/i/headshots/nba/players/full/'+encodeURIComponent(id)+'.png" onerror="this.hidden=true">')+'<span><b>'+(p?'<button class="btn ghost" data-ap-player="'+esc(id)+'">'+name+'</button>':name)+'</b><small>'+pos+'</small></span><span class="ap-starter-tag">STARTER</span></div>';}).join('')+'</div>';
        }).join('');
        const lineupHtml='<div class="sec"><h2>Starting lineups</h2><span class="hint">ESPN reported starters · no projected lineup</span></div><div class="grid g2">'+lineups+'</div>';
        target.innerHTML=lineupHtml+'<div class="sec"><h2>Player box scores</h2><span class="hint">ESPN · '+esc(new Date().toLocaleTimeString())+'</span></div>'+(html||'<div class="card muted">Box scores are not available yet. Check again after tip-off.</div>');bindPlayers(target);
      }catch(e){if(selected===g&&target.isConnected){const note=target.querySelector('.ap-box-error');if(note)note.textContent='Box score refresh unavailable';else target.insertAdjacentHTML('afterbegin','<p class="ap-box-error muted">Box score refresh unavailable</p>');}}finally{boxBusy=false;if(selected!==g&&detail.isConnected)loadBox();}
    };
    const show=g=>{selected=g;detail.innerHTML='<div class="sec"><h2>'+esc(g.away+' @ '+g.home)+'</h2><span class="hint">Players in loaded season logs, not confirmed lineups</span></div><div class="grid g2">'+[g.away,g.home].map(t=>'<div class="card"><h2 class="ap-match">'+teamLogo(t)+esc(t)+'</h2>'+[...D.players.values()].filter(p=>p.team===t).sort((a,b)=>b.seasonMin-a.seasonMin).map(p=>'<button class="ap-roster" data-ap-player="'+esc(p.id)+'">'+portrait(p)+'<span><b>'+esc(p.name)+'</b><small>'+esc(D.injByPid.get(p.id)?.status||'')+'</small></span><span>'+f1(E.mean(p.logs.slice(0,10).map(l=>l.PTS)))+' PTS<small data-ref-pid="'+esc(p.id)+'"></small></span></button>').join('')+'</div>').join('')+'</div>';detail.insertAdjacentHTML('afterbegin','<div id="apBox" class="mt"><p class="muted">Loading player box scores…</p></div>');bindPlayers(detail);this.refreshReferences();loadBox();};
    if(App.boxScoreTimer)clearInterval(App.boxScoreTimer);App.boxScoreTimer=setInterval(()=>{if(!detail.isConnected){clearInterval(App.boxScoreTimer);return;}loadBox();},30000);
    root.querySelectorAll('[data-game]').forEach(b=>b.onclick=()=>show(games[Number(b.dataset.game)]));if(games.length)show(games[0]);else detail.textContent='No scheduled games in loaded data.';
  }};
  App.views.favorites={render(root){
    root.innerHTML='<div class="sec"><h1>Favorite Players</h1><span class="hint">Saved on this device</span></div><div class="card"><input id="favSearch" placeholder="Search players to save"><div id="favList"></div></div>';
    const draw=()=>{const query=E.normName(root.querySelector('#favSearch').value);const ps=[...S.D.players.values()].filter(p=>query?E.normName(p.name+' '+p.team).includes(query):favorites.has(String(p.id)));const list=root.querySelector('#favList');list.innerHTML=ps.map(p=>'<div class="ap-roster">'+portrait(p)+'<button class="btn ghost" data-ap-player="'+esc(p.id)+'">'+esc(p.name)+' · '+esc(p.team)+'</button><button class="btn" data-star="'+esc(p.id)+'">'+(favorites.has(String(p.id))?'★ Remove':'☆ Save')+'</button></div>').join('')||'<p class="muted">Search for a player to add favorites.</p>';bindPlayers(list);list.querySelectorAll('[data-star]').forEach(b=>b.onclick=()=>{const id=b.dataset.star;favorites.has(id)?favorites.delete(id):favorites.add(id);saveLocal('ap-favorites',[...favorites]);draw();});};root.querySelector('#favSearch').oninput=draw;draw();
  }};
  App.views.accuracy={render(root){
    const D=S.D, keys=['PTS','REB','AST','PRA','FG3M'];
    root.innerHTML='<div class="sec"><h1>Forecast Accuracy</h1><span class="hint">Walk-forward historical evaluation</span></div><div class="card"><p>Compare the weighted statistical forecast with a simple last-ten-game average on identical historical games. Each prediction uses only earlier games in the same season. Historical injury and opponent-defense snapshots are unavailable, so those adjustments are excluded.</p><button class="btn" id="apRunAccuracy">Run historical test</button><span id="apAccuracyStatus" class="muted"></span></div><div id="apAccuracyResults"></div>';
    const btn=root.querySelector('#apRunAccuracy'),status=root.querySelector('#apAccuracyStatus'),out=root.querySelector('#apAccuracyResults');
    btn.onclick=()=>{btn.disabled=true;status.textContent=' Testing…';setTimeout(()=>{try{
      const rows=keys.map(key=>{const def=E.STAT_BY_KEY[key];let n=0,abs=0,sq=0,bias=0,baseline=0;for(const p of D.players.values()){for(const logs of [p.logs,p.prev||[]]){for(let i=0;i+10<logs.length;i++){const actual=def.f(logs[i]),past=logs.slice(i+1),v=past.map(def.f),season=E.mean(v),l5=E.mean(v.slice(0,5)),l10=E.mean(v.slice(0,10));const base=v.length>=12?.5*season+.3*l10+.2*l5:.6*season+.4*l5;const loc=v.filter((_,j)=>past[j].home===logs[i].home);const adj=loc.length>=3?Math.max(-.05*season,Math.min(.05*season,(E.mean(loc)-season)*loc.length/(loc.length+15))):0;const pred=Math.max(0,base+adj);if(![actual,pred,l10].every(Number.isFinite))continue;const err=pred-actual;n++;abs+=Math.abs(err);sq+=err*err;bias+=err;baseline+=Math.abs(l10-actual);}}}return {label:def.label,n,mae:abs/n,rmse:Math.sqrt(sq/n),bias:bias/n,baseline:baseline/n};});
      out.innerHTML='<div class="grid g3 mt">'+rows.map(r=>'<div class="card ap-metric"><small>'+esc(r.label)+'</small><strong>'+(r.n?f1(r.mae):'—')+'</strong><span>Mean absolute error</span><div class="small muted">'+r.n+' tests · RMSE '+f1(r.rmse)+' · bias '+f1(r.bias)+'</div><div class="small">Last-10 baseline: '+f1(r.baseline)+'</div><div class="small '+(r.mae<r.baseline?'pos':'muted')+'">'+(r.n?(r.mae<r.baseline?'Lower error than baseline':'No improvement over baseline'):'Insufficient data')+'</div></div>').join('')+'</div><div class="card mt"><h3>How to read these results</h3><p>Lower MAE and RMSE are better. Positive bias means forecasts are too high on average; negative bias means too low. These are errors in statistical units, not win probabilities.</p><p class="muted">Coverage: '+D.players.size+' current players; current and available previous-season logs. This is a partial model test, not validation of the complete live engine.</p></div>';status.textContent=' Test complete';
    }catch(e){status.textContent=' Test failed: '+e.message;}finally{btn.disabled=false;}},20);};
  }};
  function addShotChart(profile,p){
    const card=document.createElement('div');card.className='card mt';card.innerHTML='<div class="sec"><h2>Shot chart</h2><span class="hint">ESPN recorded shot coordinates</span></div><div class="filters"><select class="ap-shot-date">'+p.logs.slice(0,20).map(l=>'<option value="'+esc(l.date)+'">'+esc(l.date+' · '+l.opp)+'</option>').join('')+'</select><button class="btn ap-shot-load">Load shots</button></div><div class="ap-shot-result muted">Choose a recent game to view recorded shots.</div>';profile.append(card);
    const result=card.querySelector('.ap-shot-result'),button=card.querySelector('.ap-shot-load');
    button.onclick=async()=>{button.disabled=true;result.textContent='Loading shot locations…';try{
      const date=card.querySelector('select').value,log=p.logs.find(l=>l.date===date);if(!log)throw Error('Game not found');
      const base='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/';
      const get=async url=>{const r=await fetch(url);if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
      const board=await get(base+'scoreboard?dates='+date.replaceAll('-',''));
      const norm=t=>({GSW:'GS',NYK:'NY',NOP:'NO',SAS:'SA',UTA:'UTAH',WSH:'WSH',WAS:'WSH',PHO:'PHX',BRK:'BKN'})[t]||t;
      const candidates=(board.events||[]).filter(e=>e.competitions?.[0]?.competitors?.some(c=>c.homeAway===(log.home?'away':'home')&&norm(c.team?.abbreviation)===norm(log.opp)));
      let shots=[];
      for(const event of candidates){const data=await get(base+'summary?event='+encodeURIComponent(event.id));shots=(data.plays||[]).filter(x=>x.shootingPlay===true&&x.participants?.some(y=>String(y.athlete?.id)===String(p.id))&&Number.isFinite(x.coordinate?.x)&&Number.isFinite(x.coordinate?.y)&&x.coordinate.x>=0&&x.coordinate.x<=50&&x.coordinate.y>=0&&x.coordinate.y<=94);if(shots.length)break;}
      if(!shots.length){result.textContent='No usable recorded shot coordinates available for this game.';return;}
      const made=shots.filter(x=>x.scoringPlay===true).length;
      result.innerHTML='<p><b>'+made+' / '+shots.length+'</b> recorded shots made · <span class="pos">● Made</span> · <span class="neg">× Missed</span></p><svg class="ap-shot-court" viewBox="0 0 50 94" role="img" aria-label="Recorded shot locations on full basketball court"><rect x=".5" y=".5" width="49" height="93" rx="1" fill="#15243a" stroke="#7185a5" stroke-width=".4"/><g fill="none" stroke="#7185a5" stroke-width=".35"><path d="M0 47H50 M17 0V19H33V0 M17 94V75H33V94 M3 0V14 Q25 43 47 14V0 M3 94V80 Q25 51 47 80V94"/><circle cx="25" cy="47" r="6"/><circle cx="25" cy="5.25" r=".75"/><circle cx="25" cy="88.75" r=".75"/></g>'+shots.map(x=>{const a=x.coordinate.x,b=x.coordinate.y;return x.scoringPlay===true?'<circle cx="'+a+'" cy="'+b+'" r=".85" fill="#42e5ad" opacity=".85"/>':'<path d="M'+(a-.65)+' '+(b-.65)+'l1.3 1.3m-1.3 0l1.3 -1.3" stroke="#fb7185" stroke-width=".5"/>';}).join('')+'</svg><p class="small muted">Raw provider coordinates; court orientation and completeness may vary. Only recorded locations are shown.</p>';
    }catch(e){result.textContent='Shot locations unavailable: '+e.message;}finally{button.disabled=false;}};
  }
  const oldPlayers=App.views.players.render;
  App.views.players.render=function(root){oldPlayers.call(this,root);const profile=root.querySelector('#playerProfile');if(!profile)return;const enhance=()=>{const p=S.D.players.get(String(S.az.pid));if(!p||profile.querySelector('#apFilters'))return;const el=document.createElement('div');el.className='card mt';el.id='apFilters';el.innerHTML='<div class="sec"><h2>Game Log Explorer</h2><button class="btn" id="apSaveFav">'+(favorites.has(String(p.id))?'★ Saved':'☆ Favorite')+'</button></div><div class="filters"><select id="apStat">'+E.STAT_DEFS.map(d=>opt(d.k,d.label,'PTS')).join('')+'</select><select id="apSeason"><option value="current">Current season</option><option value="previous">Previous season</option><option value="both">Both seasons</option></select><select id="apWindow">'+[5,10,20,30,1000].map(n=>opt(n,n===1000?'All games':'Last '+n,10)).join('')+'</select><select id="apVenue"><option value="">All venues</option><option value="home">Home</option><option value="away">Away</option></select><select id="apOpp"><option value="">All opponents</option>'+[...new Set(p.logs.concat(p.prev||[]).map(l=>l.opp))].sort().map(t=>opt(t,t,'')).join('')+'</select><input id="apMin" type="number" min="0" max="60" placeholder="Min minutes"></div><div id="apLog"></div>';profile.append(el);addShotChart(profile,p);const get=id=>el.querySelector('#'+id);const draw=()=>{const def=E.STAT_BY_KEY[get('apStat').value],venue=get('apVenue').value,opp=get('apOpp').value,min=Number(get('apMin').value)||0;const season=get('apSeason').value;const source=season==='previous'?(p.prev||[]):season==='both'?p.logs.concat(p.prev||[]):p.logs;const logs=source.filter(l=>(!venue||(venue==='home')===l.home)&&(!opp||l.opp===opp)&&l.MIN>=min).slice(0,Number(get('apWindow').value));const vals=logs.map(def.f),max=Math.max(1,...vals);get('apLog').innerHTML='<div class="ap-metric"><strong>'+(vals.length?f1(E.mean(vals)):'—')+'</strong><span>Filtered average · '+vals.length+' games</span></div><div class="feature-chart">'+vals.slice().reverse().map(v=>'<div class="feature-bar" style="height:'+Math.max(2,100*v/max)+'%"><span>'+esc(v)+'</span></div>').join('')+'</div><div class="tscroll"><table class="t"><thead><tr><th>Date</th><th>Opponent</th><th>Minutes</th><th>'+esc(def.label)+'</th></tr></thead><tbody>'+logs.map(l=>'<tr><td>'+esc(l.date)+'</td><td>'+esc(l.opp)+'</td><td>'+esc(l.MIN)+'</td><td>'+esc(def.f(l))+'</td></tr>').join('')+'</tbody></table></div>';};el.querySelectorAll('select,input').forEach(x=>x.oninput=draw);get('apSaveFav').onclick=()=>{const id=String(p.id);favorites.has(id)?favorites.delete(id):favorites.add(id);saveLocal('ap-favorites',[...favorites]);get('apSaveFav').textContent=favorites.has(id)?'★ Saved':'☆ Favorite';};draw();};enhance();root.querySelector('#playerResults')?.addEventListener('click',enhance);};
  App.tabs.splice(App.tabs.findIndex(t=>t[0]==='favorites'),0,['trends','Trends']);
  App.views.trends={render(root){
    root.innerHTML='<div class="sec"><h1>Player Trends</h1><span class="hint">Recent performance compared with earlier games</span></div><div class="card filters"><select id="trendStat">'+E.STAT_DEFS.map(d=>opt(d.k,d.label,'PTS')).join('')+'</select><select id="trendWindow"><option value="5">Last 5</option><option value="10">Last 10</option></select></div><div id="trendResults" class="grid g2 mt"></div>';
    const draw=()=>{const d=E.STAT_BY_KEY[root.querySelector('#trendStat').value],n=Number(root.querySelector('#trendWindow').value);const rows=[...S.D.players.values()].filter(p=>p.logs.length>=n+5).map(p=>{const v=p.logs.map(d.f),recent=E.mean(v.slice(0,n)),earlier=E.mean(v.slice(n));return {p,recent,earlier,delta:recent-earlier};}).filter(x=>Number.isFinite(x.delta));const list=root.querySelector('#trendResults');list.innerHTML=[['Rising',1],['Falling',-1]].map(([label,dir])=>'<div class="card"><h2>'+label+'</h2>'+rows.filter(x=>dir*x.delta>0).sort((a,b)=>dir*(b.delta-a.delta)).slice(0,12).map(x=>'<button class="ap-roster" data-ap-player="'+esc(x.p.id)+'">'+portrait(x.p)+'<span><b>'+esc(x.p.name)+'</b><small>'+f1(x.recent)+' recent · '+f1(x.earlier)+' earlier</small></span><b class="'+(dir>0?'pos':'neg')+'">'+(dir>0?'+':'')+f1(x.delta)+'</b></button>').join('')+'</div>').join('');bindPlayers(list);};root.querySelectorAll('select').forEach(x=>x.onchange=draw);draw();
  }};
  App.tabs.splice(App.tabs.findIndex(t=>t[0]==='data'),0,['sportsbook','Sportsbook']);
  App.views.sportsbook={render(root){
    const meta=(S.D?.meta.sources || {}).sportsbook_display;
    const status=meta?.ok ? (meta.empty?'No matched lines':meta.cached?'Saved snapshot':'Snapshot loaded') : 'Source unavailable';
    root.innerHTML='<div class="sec"><h1>Sportsbook Reference</h1><span class="chip '+(meta?.ok&&!meta?.empty?'good':'warn')+'">'+esc(status)+'</span></div><div class="small muted">NBA full-game pregame reference lines and historical statistics, based on the last published observation. Current-slate references also load automatically into the rest of the dashboard. The sportsbook source updates separately within the free-tier budget.</div><div class="card mt sportsbook-frame-shell"><iframe class="sportsbook-frame" title="SportsGameOdds NBA reference table" src="sportsbook.html?v='+encodeURIComponent(S.D?.meta.generated_at||Date.now())+'"></iframe><p class="small muted"><a href="sportsbook.html" target="_blank" rel="noopener">Open the reference view in its own tab</a></p></div>';
  }};
  App.tabs.push(['profile', 'Profile']);
  App.boot();
})();

