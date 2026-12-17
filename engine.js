/* NBA Prop Lab: statistics engine. Pure functions, no DOM. Runs in the browser and in Node (for tests). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------------------------------------------------------- basics */
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const sd = (a) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
  };
  function normName(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((p) => p && !['jr', 'sr', 'ii', 'iii', 'iv'].includes(p)).join(' ');
  }
  const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

  /* ---------------------------------------------------------------- stat definitions */
  const STAT_DEFS = [
    { k: 'PTS', label: 'Points', f: (o) => o.PTS },
    { k: 'REB', label: 'Rebounds', f: (o) => o.REB },
    { k: 'AST', label: 'Assists', f: (o) => o.AST },
    { k: 'FG3M', label: '3-PT Made', f: (o) => o.FG3M },
    { k: 'PRA', label: 'Pts+Rebs+Asts', f: (o) => o.PTS + o.REB + o.AST },
    { k: 'PR', label: 'Pts+Rebs', f: (o) => o.PTS + o.REB },
    { k: 'PA', label: 'Pts+Asts', f: (o) => o.PTS + o.AST },
    { k: 'RA', label: 'Rebs+Asts', f: (o) => o.REB + o.AST },
    { k: 'SB', label: 'Blks+Stls', f: (o) => o.STL + o.BLK },
    { k: 'STL', label: 'Steals', f: (o) => o.STL },
    { k: 'BLK', label: 'Blocked Shots', f: (o) => o.BLK },
    { k: 'TOV', label: 'Turnovers', f: (o) => o.TOV },
    { k: 'FANTASY', label: 'Fantasy Score', f: (o) => o.PTS + 1.2 * o.REB + 1.5 * o.AST + 3 * o.STL + 3 * o.BLK - o.TOV, cont: true },
    { k: 'FGA', label: 'FG Attempted', f: (o) => o.FGA },
    { k: 'FGM', label: 'FG Made', f: (o) => o.FGM },
    { k: 'FG3A', label: '3-PT Attempted', f: (o) => o.FG3A },
    { k: 'FG2M', label: 'Two Pointers Made', f: (o) => o.FGM - o.FG3M },
    { k: 'FTM', label: 'Free Throws Made', f: (o) => o.FTM },
    { k: 'OREB', label: 'Offensive Rebounds', f: (o) => o.OREB },
    { k: 'DREB', label: 'Defensive Rebounds', f: (o) => o.DREB },
  ];
  const STAT_BY_KEY = Object.fromEntries(STAT_DEFS.map((d) => [d.k, d]));
  // Order matters: combos and "attempted" before the singles they contain.
  const STAT_ALIASES = [
    ['FANTASY', /fantasy( score)?/],
    ['PRA', /pts?\s*\+\s*rebs?\s*\+\s*asts?|points?\s*\+\s*rebounds?\s*\+\s*assists?|\bpra\b/],
    ['PR', /pts?\s*\+\s*rebs?|points?\s*\+\s*rebounds?|\bpr\b/],
    ['PA', /pts?\s*\+\s*asts?|points?\s*\+\s*assists?|\bpa\b/],
    ['RA', /rebs?\s*\+\s*asts?|rebounds?\s*\+\s*assists?|\bra\b/],
    ['SB', /blks?\s*\+\s*stls?|stls?\s*\+\s*blks?|blocks?\s*\+\s*steals?|steals?\s*\+\s*blocks?/],
    ['FG3A', /3[\s-]*(pt|pts|pointers?|point)\s*(attempted|att)|three[\s-]*pointers?\s*attempted|\b3pa\b/],
    ['FG3M', /3[\s-]*(pt|pts|pointers?|point)(\s*made)?|three[\s-]*pointers?(\s*made)?|\b3pm\b|\bthrees\b/],
    ['FG2M', /two[\s-]*pointers?\s*made|2[\s-]*pt\s*made|\b2pm\b/],
    ['FGA', /fg\s*attempted|field goals?\s*attempted|\bfga\b/],
    ['FGM', /fg\s*made|field goals?\s*made|\bfgm\b/],
    ['FTM', /free throws?\s*made|\bftm\b/],
    ['OREB', /offensive rebounds?|\boreb\b/],
    ['DREB', /defensive rebounds?|\bdreb\b/],
    ['BLK', /blocked shots?|\bblocks?\b|\bblk\b/],
    ['STL', /\bsteals?\b|\bstl\b/],
    ['TOV', /turnovers?|\btov\b/],
    ['PTS', /\bpoints?\b|\bpts\b/],
    ['REB', /\brebounds?\b|\brebs?\b/],
    ['AST', /\bassists?\b|\basts?\b/],
  ];
  function parseStat(text) {
    const s = String(text).toLowerCase().replace(/\s*\+\s*/g, '+').replace(/\+/g, ' + ');
    for (const [k, re] of STAT_ALIASES) {
      const m = re.exec(s);
      if (m) return { key: k, rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
    }
    return { key: null, rest: s };
  }

  /* ---------------------------------------------------------------- distributions */
  function erf(x) {
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  const normCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2));
  function lgamma(z) {
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
      12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    z -= 1; let x = c[0];
    for (let i = 1; i < 9; i++) x += c[i] / (z + i);
    const t = z + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }
  /** Returns { kind, cdf(k) = P(X <= k) } for an integer-valued (or continuous) stat. */
  function makeDist(mu, v, cont) {
    mu = Math.max(mu, 0.05); v = Math.max(v, 0.01);
    if (cont) return { kind: 'norm', cdf: (k) => normCdf((k - mu) / Math.sqrt(v)), mu, v };
    if (mu < 12) {
      let pmf, kind;
      if (v > mu * 1.02) {
        const p = mu / v, r = (mu * mu) / (v - mu);
        pmf = (k) => Math.exp(lgamma(k + r) - lgamma(r) - lgamma(k + 1) + r * Math.log(p) + k * Math.log(1 - p));
        kind = 'nb';
      } else { pmf = (k) => Math.exp(-mu + k * Math.log(mu) - lgamma(k + 1)); kind = 'pois'; }
      const cum = []; let acc = 0;
      for (let k = 0; k < 160; k++) { acc += pmf(k); cum.push(Math.min(1, acc)); }
      return { kind, cdf: (k) => (k < 0 ? 0 : k >= 160 ? 1 : cum[Math.floor(k)]), mu, v };
    }
    return { kind: 'norm', cdf: (k) => normCdf((k + 0.5 - mu) / Math.sqrt(v)), mu, v };
  }
  function overUnder(dist, line, cont) {
    const isInt = Math.abs(line - Math.round(line)) < 1e-9;
    let pUnder, pPush = 0, pOver;
    if (cont) { pUnder = dist.cdf(line); pOver = 1 - pUnder; }
    else if (isInt) { pUnder = dist.cdf(line - 1); pPush = dist.cdf(line) - dist.cdf(line - 1); pOver = 1 - dist.cdf(line); }
    else { pUnder = dist.cdf(Math.floor(line)); pOver = 1 - pUnder; }
    return { pOver, pUnder, pPush };
  }

  /* ---------------------------------------------------------------- dataset */
  function loadDataset(raw) {
    if (!raw || typeof raw !== 'object' || !raw.players || !raw.meta || !raw.meta.cols) throw new Error('This is not an NBA Prop Lab data file.');
    const cols = raw.meta.cols;
    const D = {
      meta: raw.meta, teams: raw.teams || {}, league: raw.league_allowed || {}, games: raw.games || [], tomorrowGames: raw.tomorrow_games || [], tomorrowDate: raw.tomorrow_date, odds: raw.odds || [],
      ww: raw.with_without || {}, injList: raw.injuries || [], players: new Map(), byNorm: new Map(), byCompact: new Map(), _rk: {},
      gameByTeam: new Map(), injByPid: new Map(), injByTeam: new Map(), teamDates: new Map(),
    };
    const rowObj = (r) => { const o = { date: r[0], opp: r[1], home: !!r[2] }; for (let i = 0; i < cols.length; i++) o[cols[i]] = r[3 + i]; return o; };
    let lastDate = '';
    for (const [id, p] of Object.entries(raw.players)) {
      const P = { id, name: p.name, norm: normName(p.name), team: p.team, logs: (p.logs || []).map(rowObj), prev: (p.prev || []).map(rowObj) };
      P.seasonMin = mean(P.logs.map((l) => l.MIN));
      D.players.set(id, P);
      const arr = D.byNorm.get(P.norm) || []; arr.push(P); D.byNorm.set(P.norm, arr);
      const ck = P.norm.replace(/ /g, ''); const ca = D.byCompact.get(ck) || []; ca.push(P); D.byCompact.set(ck, ca);
      if (P.logs.length) {
        if (P.logs[0].date > lastDate) lastDate = P.logs[0].date;
        let s = D.teamDates.get(P.team); if (!s) D.teamDates.set(P.team, (s = new Set()));
        for (const l of P.logs) s.add(l.date);
      }
    }
    D.lastDate = raw.meta.last_game_date || lastDate;
    for (const g of D.games) {
      D.gameByTeam.set(g.home, { gid: g.id, opp: g.away, home: true, tip: g.tip_utc, status: g.status });
      D.gameByTeam.set(g.away, { gid: g.id, opp: g.home, home: false, tip: g.tip_utc, status: g.status });
    }
    for (const i of D.injList) {
      if (i.pid != null) D.injByPid.set(String(i.pid), i);
      if (i.team) { const a = D.injByTeam.get(i.team) || []; a.push(i); D.injByTeam.set(i.team, a); }
    }
    D.slate = [...D.players.values()].filter((P) => D.gameByTeam.has(P.team));
    return D;
  }

  const slateContext = (D, P) => { const g = D.gameByTeam.get(P.team); return g ? { opp: g.opp, home: g.home, tip: g.tip, status: g.status, gid: g.gid } : null; };

  /** Opponent-allowed ranking for one stat. rank 1 = allows the fewest (toughest defense), N = allows the most. */
  function oppInfo(D, team, key) {
    const S = STAT_BY_KEY[key];
    if (!S || !D.teams[team] || !D.teams[team].allowed) return null;
    let rk = D._rk[key];
    if (!rk) {
      const arr = Object.entries(D.teams).filter(([, t]) => t.allowed).map(([t, v]) => [t, S.f(v.allowed)]).sort((a, b) => a[1] - b[1]);
      rk = D._rk[key] = { rank: new Map(arr.map(([t], i) => [t, i + 1])), val: new Map(arr), n: arr.length, league: S.f(D.league) };
    }
    const allowed = rk.val.get(team);
    return { rank: rk.rank.get(team), of: rk.n, allowed, league: rk.league, rel: allowed / rk.league - 1 };
  }

  const STATUS_WEIGHT = { OUT: 1, DOUBTFUL: 0.75, QUESTIONABLE: 0.35, 'DAY-TO-DAY': 0.3, PROBABLE: 0 };
  const STATUS_MULT = { OUT: 0, DOUBTFUL: 0.5, QUESTIONABLE: 0.8, 'DAY-TO-DAY': 0.85, PROBABLE: 0.95 };

  /* ---------------------------------------------------------------- the model */
  function analyze(D, P, key, line, opts) {
    opts = opts || {};
    const S = STAT_BY_KEY[key];
    if (!S) return { ok: false, err: 'Unknown stat' };
    const logs = P.logs, n = logs.length;
    if (n < 3) return { ok: false, err: 'Fewer than 3 games this season' };
    const vals = logs.map(S.f);
    const win = (k) => vals.slice(0, Math.min(k, n));
    const season = mean(vals), l5 = mean(win(5)), l10 = mean(win(10)), l15 = mean(win(15)), l20 = mean(win(20));
    const ctx = opts.ctx !== undefined ? opts.ctx : slateContext(D, P);
    const home = ctx ? ctx.home : null;

    // 1) base projection: season 50%, last 10 30%, last 5 20% (fewer games, fewer windows)
    const base = n >= 12 ? 0.5 * season + 0.3 * l10 + 0.2 * l5 : n >= 6 ? 0.6 * season + 0.4 * l5 : season;

    // 2) home/away split, shrunk hard because the samples are small
    const hv = vals.filter((_, i) => logs[i].home), av = vals.filter((_, i) => !logs[i].home);
    let adjLoc = 0;
    if (home !== null) {
      const lv = home ? hv : av;
      if (lv.length >= 3) adjLoc = clamp((mean(lv) - season) * (lv.length / (lv.length + 15)), -0.05 * season, 0.05 * season);
    }

    // 3) opponent matchup: team-level "allowed per game" vs league average, shrunk 50%, capped at 8%
    let matchFactor = 1, opp = null;
    if (ctx && ctx.opp) {
      opp = oppInfo(D, ctx.opp, key);
      if (opp) matchFactor = 1 + clamp(opp.rel * 0.5, -0.08, 0.08);
    }

    // 4) with/without: shift for teammates currently listed out (shrunk by sample size, weighted by status)
    let adjWW = 0; const ww = [];
    const cols = D.meta.cols;
    const toObj = (a) => { const o = {}; for (let i = 0; i < cols.length; i++) o[cols[i]] = a[i]; return o; };
    for (const e of D.ww[P.id] || []) {
      const inj = D.injByPid.get(String(e.qid));
      const w = inj ? STATUS_WEIGHT[inj.status] || 0 : 0;
      if (!w) continue;
      const delta = S.f(toObj(e.out)) - S.f(toObj(e.in));
      const applied = delta * (e.n_out / (e.n_out + 6)) * w;
      adjWW += applied;
      ww.push({ q: e.q, status: inj.status, delta, applied, n_out: e.n_out, n_in: e.n_in });
    }
    adjWW = clamp(adjWW, -0.25 * season, 0.25 * season);

    const proj = Math.max(0, (base + adjLoc + adjWW) * matchFactor);

    // 5) spread and probabilities
    const v25 = vals.slice(0, 25);
    const sdv = Math.max(sd(v25), 0.05);
    const varTotal = sdv * sdv * (1 + 1 / Math.min(n, 25));
    const dist = makeDist(proj, varTotal, !!S.cont);
    const ou = overUnder(dist, line, !!S.cont);
    const denom = ou.pOver + ou.pUnder || 1;
    const po = ou.pOver / denom;
    const w20 = vals.slice(0, 20);
    const eOver = w20.filter((x) => x > line).length, eUnder = w20.filter((x) => x < line).length;
    const emp = (eOver + 1) / (eOver + eUnder + 2);
    const blend = 0.7 * po + 0.3 * emp;
    const pOverFinal = clamp(0.5 + 0.8 * (blend - 0.5), 0.04, 0.96); // pulled toward 50%: lines are usually well set
    const side = pOverFinal >= 0.5 ? 'OVER' : 'UNDER';
    const prob = side === 'OVER' ? pOverFinal : 1 - pOverFinal;

    // hit rates for each window
    const hitFor = (k) => {
      const a = k === 'season' ? vals : vals.slice(0, Math.min(k, n));
      const over = a.filter((x) => x > line).length, under = a.filter((x) => x < line).length;
      const push = a.length - over - under;
      return { n: a.length, over, under, push, pick: side === 'OVER' ? over : under };
    };
    const hit = { l5: hitFor(5), l10: hitFor(10), l15: hitFor(15), l20: hitFor(20), season: hitFor('season') };

    // minutes and consistency
    const mins = logs.map((l) => l.MIN);
    const min5 = mean(mins.slice(0, 5)), minSeason = mean(mins), minSd10 = sd(mins.slice(0, 10));
    const m25 = mean(v25), cv = sd(v25) / Math.max(m25, 0.01);
    const consistency = Math.round(100 * clamp(1 - (cv - 0.15) / 0.6));
    const z = sd(vals) > 0 ? (l5 - season) / (sd(vals) / Math.sqrt(Math.min(5, n))) : 0;
    const trend = { z, l5, season, label: z >= 1 ? 'Hot' : z <= -1 ? 'Cold' : 'Steady' };

    // confidence score 1-100 (a statistical rating, not a probability)
    const sEdge = clamp(Math.abs(pOverFinal - 0.5) / 0.18);
    const hr = (h) => (h.n ? h.pick / h.n : 0);
    const sCons = n >= 5 ? mean([hr(hit.l5), hr(hit.l10), hr(hit.l20)].map((h) => clamp((h - 0.45) / 0.35))) : 0.3;
    const sN = clamp((n - 4) / 16);
    const sMin = clamp(1 - Math.abs(min5 / Math.max(minSeason, 1) - 1) * 4)
      * (minSeason >= 20 ? 1 : minSeason >= 14 ? 0.8 : 0.55) * (minSd10 <= 4 ? 1 : minSd10 <= 6 ? 0.85 : 0.65);
    let sCtx = 0.5;
    if (opp) sCtx += 0.35 * clamp(((side === 'OVER' ? 1 : -1) * (matchFactor - 1)) / 0.08, -1, 1);
    if (adjWW) sCtx += 0.15 * clamp(((side === 'OVER' ? 1 : -1) * adjWW) / (0.1 * Math.max(season, 1)), -1, 1);
    sCtx = clamp(sCtx);
    const inj = D.injByPid.get(String(P.id)) || null;
    let conf = 100 * (0.45 * sEdge + 0.2 * sCons + 0.1 * sN + 0.15 * sMin + 0.1 * sCtx);
    if (inj) conf *= STATUS_MULT[inj.status] != null ? STATUS_MULT[inj.status] : 0.9;
    if (!ctx) conf *= 0.9;
    conf = Math.max(1, Math.round(conf));

    // head-to-head history (this season + last season) vs tonight's opponent
    const h2hGames = ctx ? logs.filter((l) => l.opp === ctx.opp).concat(P.prev.filter((l) => l.opp === ctx.opp)) : [];
    const h2hVals = h2hGames.map(S.f);
    const h2h = { n: h2hVals.length, avg: h2hVals.length ? mean(h2hVals) : null, games: h2hGames.slice(0, 8).map((l, i) => ({ date: l.date, opp: l.opp, home: l.home, v: h2hVals[i] })) };

    // reasons, flags, avoid rules
    const reasons = [], avoid = [];
    const dirWord = side === 'OVER' ? 'cleared' : 'stayed under';
    const h10 = hit.l10;
    reasons.push({ tone: h10.pick / h10.n >= 0.6 ? 'pos' : h10.pick / h10.n <= 0.4 ? 'neg' : 'neutral', text: `${dirWord} ${fmtN(line)} in ${h10.pick} of the last ${h10.n} games` });
    reasons.push({ tone: (side === 'OVER' ? l5 > line : l5 < line) ? 'pos' : 'neg', text: `Last 5 average ${fmtN(l5)} against a line of ${fmtN(line)}` });
    reasons.push({ tone: (side === 'OVER' ? proj > line : proj < line) ? 'pos' : 'neg', text: `Projection ${fmtN(proj)} (season ${fmtN(season)}, last 10 ${fmtN(l10)})` });
    if (opp && Math.abs(matchFactor - 1) >= 0.012) {
      const easy = opp.rank > opp.of / 2;
      const good = (side === 'OVER') === easy;
      reasons.push({ tone: good ? 'pos' : 'neg', text: `${ctx.opp} allows ${fmtN(opp.allowed)} ${S.label}/game, ${easy ? ordinal(opp.of + 1 - opp.rank) + ' most' : ordinal(opp.rank) + ' fewest'} in the league` });
    }
    if (Math.abs(min5 - minSeason) >= 2.5) reasons.push({ tone: min5 > minSeason ? 'pos' : 'neg', text: `Minutes ${min5 > minSeason ? 'up' : 'down'}: ${fmtN(min5)} over the last 5 vs ${fmtN(minSeason)} on the season` });
    for (const w of ww) reasons.push({ tone: (side === 'OVER') === (w.applied > 0) ? 'pos' : 'neg', text: `${w.applied >= 0 ? '+' : ''}${fmtN(w.applied)} ${S.label} adjustment with ${w.q} ${w.status.toLowerCase()} (${w.n_out} games without him)` });
    if (Math.abs(trend.z) >= 1) reasons.push({ tone: (trend.z > 0) === (side === 'OVER') ? 'pos' : 'neg', text: `${trend.label} lately: last 5 vs season is ${trend.z > 0 ? '+' : ''}${trend.z.toFixed(1)} standard errors` });
    if (h2h.n >= 3) reasons.push({ tone: (side === 'OVER' ? h2h.avg > line : h2h.avg < line) ? 'pos' : 'neutral', text: `Averages ${fmtN(h2h.avg)} in ${h2h.n} games against ${ctx.opp} (small sample)` });
    if (inj) reasons.push({ tone: 'neg', text: `Injury report: ${inj.raw || inj.status}${inj.note ? ' - ' + inj.note : ''}` });

    if (inj && inj.status === 'OUT') avoid.push('Listed OUT on the injury report');
    else if (inj && inj.status === 'DOUBTFUL') avoid.push('Listed doubtful');
    if (n < 8) avoid.push(`Only ${n} games of data`);
    if (minSeason < 14) avoid.push('Low-minutes role');
    if (n >= 6 && min5 < 0.78 * minSeason) avoid.push('Minutes have dropped sharply');
    if (cv > Math.max(0.55, 1.1 / Math.sqrt(Math.max(m25, 0.5)))) avoid.push(`Very inconsistent (std dev is ${Math.round(cv * 100)}% of the average)`);
    if (m25 < 1.0 && !S.cont) avoid.push(`Low-volume stat (averages ${fmtN(m25)}), outcomes are mostly luck`);
    if (!ctx) avoid.push("Team has no game on the loaded slate");

    return {
      ok: true, P, key, S, line, n, vals, season, l5, l10, l15, l20, hit, proj, base, adjLoc, adjWW, matchFactor, opp, ww,
      sd: sdv, cv, consistency, trend, min5, minSeason, minSd10, ctx, inj, h2h,
      homeAvg: hv.length ? mean(hv) : null, awayAvg: av.length ? mean(av) : null, nHome: hv.length, nAway: av.length,
      pOver: pOverFinal, pUnder: 1 - pOverFinal, pPush: ou.pPush, pOverModel: po, pOverEmp: emp, side, prob, conf,
      comps: { edge: sEdge, consistency: sCons, sample: sN, minutes: sMin, context: sCtx }, reasons, avoid, isAvoid: avoid.length > 0,
      dist, distKind: dist.kind,
    };
  }
  function fmtN(x) { return Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1); }

  /** Probability mass for the distribution chart (integers around the projection). */
  function distBins(A) {
    const mu = A.dist.mu, s = Math.sqrt(A.dist.v);
    const lo = Math.max(0, Math.floor(mu - 3.4 * s)), hi = Math.max(lo + 4, Math.ceil(mu + 3.4 * s));
    const step = hi - lo > 45 ? Math.ceil((hi - lo) / 45) : 1;
    const out = [];
    for (let k = lo; k <= hi; k += step) {
      const p = A.S.cont ? A.dist.cdf(k + step - 0.5) - A.dist.cdf(k - 0.5) : A.dist.cdf(k + step - 1) - A.dist.cdf(k - 1);
      out.push({ k, k2: k + step - 1, p });
    }
    return out;
  }

  /* ---------------------------------------------------------------- lines (props) */
  function findPlayer(D, text) {
    const nt = normName(text), t = ' ' + nt + ' ';
    let best = null;
    for (const P of D.players.values()) {
      if (t.includes(' ' + P.norm + ' ') && (!best || P.norm.length > best.norm.length || (P.norm.length === best.norm.length && D.gameByTeam.has(P.team) && !D.gameByTeam.has(best.team)))) best = P;
    }
    if (best) return best;
    // spacing variants such as "PJ Washington" vs "P.J. Washington": whole words joined without spaces
    const tk = nt.split(' ');
    let span = 0;
    for (let i = 0; i < tk.length; i++) {
      let acc = '';
      for (let j = i; j < Math.min(tk.length, i + 5); j++) {
        acc += tk[j];
        const c = D.byCompact.get(acc);
        if (c && j - i + 1 > span) { span = j - i + 1; best = c.find((P) => D.gameByTeam.has(P.team)) || c[0]; }
      }
    }
    return best;
  }
  /** Reads pasted PrizePicks-style text. Accepts "Name, Points, 24.5", "Name 24.5 Points", or one field per line
   *  (name / team / line / stat on separate lines). Lines it cannot place come back in `bad`. */
  function parseLines(D, text) {
    const out = [], bad = [];
    const lite = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9.+:/ -]/g, ' ').replace(/\s+/g, ' ').trim();
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const FILLER = new Set(['over', 'under', 'more', 'less', 'o', 'u', 'vs', 'at']);
    let pend = { P: null, key: null, line: null, lines: 0, raw: [] };
    const reset = (keepP) => { pend = { P: keepP ? pend.P : null, key: null, line: null, lines: 0, raw: [] }; };
    for (const raw of String(text).split(/\r?\n/)) {
      const s = raw.trim();
      if (!s) continue;
      const P = findPlayer(D, s);
      let work = lite(s);
      if (P) {
        const strict = new RegExp('(^|[^a-z0-9])' + P.norm.split(' ').map(esc).join('[^a-z0-9]+') + '(?=$|[^a-z0-9])');
        const loose = new RegExp('(^|[^a-z0-9])' + P.norm.replace(/ /g, '').split('').map(esc).join('[^a-z0-9]*') + '(?=$|[^a-z0-9])');
        work = work.replace(strict.test(work) ? strict : loose, ' ');
      }
      const st = parseStat(work);
      const toks = st.rest.split(' ').filter((t) => t && !FILLER.has(t));
      const nums = toks.filter((t) => /^\d+(\.\d+)?$/.test(t));
      const others = toks.filter((t) => !/^\d+(\.\d+)?$/.test(t));
      let num = nums.length ? parseFloat(nums[nums.length - 1]) : null;
      if (!P && others.length && num != null && st.key) { bad.push(s); continue; } // e.g. "Some Unknown Name Assists 6.5"
      if (!P && others.length) num = null;                                           // team/time/position noise
      if (!P && !st.key && num == null) continue;
      if (P && pend.P && pend.P !== P) { if (pend.key || pend.line != null) bad.push(pend.raw.join(' | ')); reset(false); }
      if (P) pend.P = P;
      if (st.key) pend.key = st.key;
      if (num != null) pend.line = num;
      pend.lines++; pend.raw.push(s);
      if (pend.P && pend.key && pend.line != null) {
        out.push({ pid: pend.P.id, key: pend.key, line: pend.line });
        reset(pend.lines > 1); // a name given once on its own line keeps applying to the stat/line pairs below it
      }
    }
    if (pend.key || pend.line != null) bad.push(pend.raw.join(' | '));
    const seen = new Map();
    for (const o of out) seen.set(o.pid + '|' + o.key, o);
    return { items: [...seen.values()], bad };
  }

  function scoreProps(D, props) {
    return props.map((p) => {
      const P = D.players.get(String(p.pid));
      return { prop: p, A: P ? analyze(D, P, p.key, p.line) : { ok: false, err: 'Player not in the data file' } };
    });
  }

  // One shared ranking for the browser board and the immutable daily archive.
  function rankFeatured(items, now = Date.now()) {
    return items.filter(({A}) => A.ok && !A.isAvoid && A.ctx &&
      (!Number.isFinite(Date.parse(A.ctx.tip)) || Date.parse(A.ctx.tip) > now) &&
      Number.isFinite(A.conf))
      .sort((a,b) => b.A.conf - a.A.conf || b.A.prob - a.A.prob);
  }
  function distinctFeatured(ranked, limit = 5) {
    const seen = new Set();
    return ranked.filter(({A}) => {
      const pid = String(A.P.id);
      if (seen.has(pid)) return false;
      seen.add(pid);
      return true;
    }).slice(0,limit);
  }

  function buildPairs(D, items, o) {
    o = Object.assign({ payout: 3, skipSameGame: true, minLeg: 0.54, maxLegs: 24, top: 12 }, o || {});
    const legs = items.filter((x) => x.A.ok && !x.A.isAvoid && x.A.prob >= o.minLeg).sort((a, b) => b.A.conf - a.A.conf).slice(0, o.maxLegs);
    const pairs = [];
    for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) {
      const a = legs[i], b = legs[j];
      if (a.A.P.id === b.A.P.id) continue;
      const ga = a.A.ctx && a.A.ctx.gid, gb = b.A.ctx && b.A.ctx.gid;
      const sameGame = !!ga && ga === gb, sameTeam = a.A.P.team === b.A.P.team;
      if (sameGame && o.skipSameGame) continue;
      const p = a.A.prob * b.A.prob;
      pairs.push({ a, b, p, ev: p * o.payout - 1, sameGame, sameTeam, conf: (a.A.conf + b.A.conf) / 2 });
    }
    pairs.sort((x, y) => y.p - x.p || y.conf - x.conf);
    return { pairs: pairs.slice(0, o.top), legCount: legs.length, breakEven: 1 / Math.sqrt(o.payout) };
  }

  /* ---------------------------------------------------------------- boards that need no lines */
  function trendBoard(D) {
    const keys = ['PTS', 'REB', 'AST', 'FG3M', 'PRA'], min = { PTS: 12, REB: 5, AST: 3.5, FG3M: 1.5, PRA: 20 };
    const rows = [];
    for (const P of D.slate) {
      if (P.logs.length < 8 || P.seasonMin < 20) continue;
      for (const k of keys) {
        const S = STAT_BY_KEY[k], vals = P.logs.map(S.f), season = mean(vals);
        if (season < min[k]) continue;
        const s = sd(vals); if (!s) continue;
        const l5 = mean(vals.slice(0, 5)), z = (l5 - season) / (s / Math.sqrt(5));
        rows.push({ P, key: k, label: S.label, season, l5, z, pct: l5 / season - 1 });
      }
    }
    rows.sort((a, b) => b.z - a.z);
    return { hot: rows.filter((r) => r.z >= 1).slice(0, 8), cold: rows.filter((r) => r.z <= -1).reverse().slice(0, 8) };
  }
  function matchupBoard(D) {
    const keys = ['PTS', 'REB', 'AST', 'FG3M'], min = { PTS: 14, REB: 6, AST: 4.5, FG3M: 2 };
    const rows = [];
    for (const P of D.slate) {
      if (P.logs.length < 8 || P.seasonMin < 24) continue;
      const ctx = slateContext(D, P);
      for (const k of keys) {
        const S = STAT_BY_KEY[k], season = mean(P.logs.map(S.f));
        if (season < min[k]) continue;
        const o = oppInfo(D, ctx.opp, k);
        if (!o) continue;
        rows.push({ P, key: k, label: S.label, season, opp: ctx.opp, o });
      }
    }
    return {
      soft: rows.filter((r) => r.o.rank >= r.o.of - 4).sort((a, b) => b.o.rel - a.o.rel).slice(0, 8),
      tough: rows.filter((r) => r.o.rank <= 5).sort((a, b) => a.o.rel - b.o.rel).slice(0, 8),
    };
  }

  /* ---------------------------------------------------------------- tracker */
  function gradeEntry(D, e) {
    const P = D.players.get(String(e.pid));
    if (!P) return null;
    const S = STAT_BY_KEY[e.key];
    const log = P.logs.find((l) => l.date === e.date);
    if (log) {
      const v = S.f(log);
      const outcome = Math.abs(v - e.line) < 1e-9 ? 'PUSH' : (v > e.line) === (e.side === 'OVER') ? 'HIT' : 'MISS';
      return { value: v, outcome };
    }
    const dates = D.teamDates.get(P.team);
    if (dates && dates.has(e.date)) return { value: null, outcome: 'DNP' };
    return null;
  }
  function trackerStats(entries) {
    const graded = entries.filter((e) => e.result && (e.result.outcome === 'HIT' || e.result.outcome === 'MISS')).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created || 0) - (b.created || 0)));
    const hit = graded.filter((e) => e.result.outcome === 'HIT').length, miss = graded.length - hit;
    const push = entries.filter((e) => e.result && e.result.outcome === 'PUSH').length;
    const dnp = entries.filter((e) => e.result && e.result.outcome === 'DNP').length;
    const pending = entries.filter((e) => !e.result).length;
    const brier = graded.length ? mean(graded.map((e) => Math.pow(e.prob - (e.result.outcome === 'HIT' ? 1 : 0), 2))) : null;
    const edges = [0.5, 0.55, 0.6, 0.65, 0.7, 1.01];
    const buckets = [];
    for (let i = 0; i < edges.length - 1; i++) {
      const g = graded.filter((e) => e.prob >= edges[i] && e.prob < edges[i + 1]);
      if (g.length) buckets.push({ lo: edges[i], hi: Math.min(edges[i + 1], 1), n: g.length, pred: mean(g.map((e) => e.prob)), actual: g.filter((e) => e.result.outcome === 'HIT').length / g.length });
    }
    const by = (fn) => { const m = new Map(); for (const e of graded) { const k = fn(e); const r = m.get(k) || { k, n: 0, hit: 0 }; r.n++; if (e.result.outcome === 'HIT') r.hit++; m.set(k, r); } return [...m.values()].sort((a, b) => b.n - a.n); };
    let h = 0; const cum = graded.map((e, i) => { if (e.result.outcome === 'HIT') h++; return { i: i + 1, date: e.date, rate: h / (i + 1), n: i + 1 }; });
    return {
      graded: graded.length, hit, miss, push, dnp, pending, rate: graded.length ? hit / graded.length : null,
      avgProb: graded.length ? mean(graded.map((e) => e.prob)) : null, brier, buckets, cum,
      bySide: by((e) => e.side), byStat: by((e) => (STAT_BY_KEY[e.key] || { label: e.key }).label),
      byTier: by((e) => (e.conf >= 75 ? '75-100' : e.conf >= 55 ? '55-74' : '1-54')),
    };
  }

  return {
    STAT_DEFS, STAT_BY_KEY, clamp, mean, sd, normName, ordinal, fmtN, parseStat, loadDataset, slateContext, oppInfo, analyze, distBins,
    findPlayer, parseLines, scoreProps, rankFeatured, distinctFeatured, buildPairs, trendBoard, matchupBoard, gradeEntry, trackerStats, makeDist, overUnder, normCdf, lgamma,
  };
});

