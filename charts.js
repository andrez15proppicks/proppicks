/* NBA Prop Lab: small SVG charts with hover/focus tooltips. No dependencies.
   Colors follow the validated dark palette: Over = blue, Under = orange (identity), hit = status green, miss = neutral gray. */
(function () {
  'use strict';
  const C = { ink: '#efefef', ink2: '#9c9c9c', grid: '#303030', axis: '#474747', surface: '#191919', good: '#0aac23', neutral: '#6a6a6a', over: '#338ced', under: '#e76624' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (x) => (Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1));

  /* ---------- tooltip (one shared element; content set with textContent) ---------- */
  let tipEl = null;
  function tipNode() {
    if (!tipEl) {
      tipEl = document.getElementById('tip');
      if (!tipEl) { tipEl = document.createElement('div'); tipEl.id = 'tip'; tipEl.setAttribute('role', 'tooltip'); document.body.appendChild(tipEl); }
    }
    return tipEl;
  }
  function showTip(text, x, y) {
    const t = tipNode(); const parts = String(text).split('|');
    t.textContent = '';
    ['t-title', 't-val', 't-sub', 't-sub'].forEach((cls, i) => { if (parts[i]) { const d = document.createElement('div'); d.className = cls; d.textContent = parts[i]; t.appendChild(d); } });
    for (let i = 4; i < parts.length; i++) { const d = document.createElement('div'); d.className = 't-sub'; d.textContent = parts[i]; t.appendChild(d); }
    t.hidden = false;
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y - h - 12;
    if (left + w > window.innerWidth - 8) left = Math.max(8, x - w - 14);
    if (top < 8) top = y + 18;
    t.style.left = left + 'px'; t.style.top = top + 'px';
  }
  const hideTip = () => { if (tipEl) tipEl.hidden = true; };
  function bindTips(el) {
    if (el._tipBound) return; el._tipBound = true;
    const hit = (e) => e.target.closest && e.target.closest('[data-tip]');
    el.addEventListener('pointermove', (e) => { const t = hit(e); if (t && !t.closest('[data-notip]')) showTip(t.getAttribute('data-tip'), e.clientX, e.clientY); else if (!e.target.closest('[data-hover]')) hideTip(); });
    el.addEventListener('pointerdown', (e) => { const t = hit(e); if (t) showTip(t.getAttribute('data-tip'), e.clientX, e.clientY); });
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focusin', (e) => { const t = hit(e); if (t) { const r = t.getBoundingClientRect(); showTip(t.getAttribute('data-tip'), r.left + r.width / 2, r.top); } });
    el.addEventListener('focusout', hideTip);
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((es) => es.forEach((e) => e.target._redraw && e.target._redraw())) : null;
  function mount(el, draw) {
    el._redraw = () => { draw(); };
    bindTips(el); draw();
    if (ro) { let last = el.clientWidth; ro.observe(el); const prev = el._redraw; el._redraw = () => { if (el.clientWidth !== last) { last = el.clientWidth; prev(); } }; }
  }

  function niceTicks(max) {
    const raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag * 10;
    const ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
    if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
    return { max: ticks[ticks.length - 1], ticks };
  }
  function roundTop(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, h, w / 2));
    return `M${x},${y + h}L${x},${y + r}Q${x},${y} ${x + r},${y}L${x + w - r},${y}Q${x + w},${y} ${x + w},${y + r}L${x + w},${y + h}Z`;
  }
  const txt = (x, y, s, anchor, extra) => `<text x="${x}" y="${y}" text-anchor="${anchor || 'start'}" fill="${C.ink2}" font-size="11" ${extra || ''}>${esc(s)}</text>`;

  /* ---------- game-log bars: value per game vs the line ---------- */
  function logChart(el, o) {
    mount(el, () => {
      const rows = o.rows, n = rows.length;
      if (!n) { el.innerHTML = ''; return; }
      const W = Math.max(260, el.clientWidth || 320), H = 214, m = { l: 34, r: 58, t: 10, b: n <= 14 ? 42 : 26 };
      const pw = W - m.l - m.r, ph = H - m.t - m.b;
      const { max, ticks } = niceTicks(Math.max(1, ...rows.map((r) => r.v), o.line) * 1.1);
      const y = (v) => m.t + ph - (v / max) * ph, slot = pw / n, bw = Math.min(24, slot * 0.68);
      let hits = 0, s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria || '')}">`;
      for (const t of ticks) { s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}" stroke="${t === 0 ? C.axis : C.grid}" stroke-width="1"/>`; s += txt(m.l - 6, y(t) + 4, fmt(t), 'end'); }
      rows.forEach((r, i) => {
        const x = m.l + i * slot + (slot - bw) / 2, top = y(r.v), h = Math.max(1.5, (r.v / max) * ph);
        const hit = o.side === 'OVER' ? r.v > o.line : r.v < o.line; if (hit) hits++;
        const tip = `${r.date}  ${r.home ? 'vs' : '@'} ${r.opp}|${fmt(r.v)} ${o.unit || ''}|${hit ? 'Hit' : r.v === o.line ? 'Push' : 'Miss'} (${o.side.toLowerCase()} ${fmt(o.line)})|${fmt(r.min)} min`;
        s += `<path class="mk" tabindex="0" d="${roundTop(x, top, bw, h, 4)}" fill="${hit ? C.good : C.neutral}" data-tip="${esc(tip)}"/>`;
        if (n <= 14) { s += txt(x + bw / 2, H - m.b + 14, r.date.slice(5).replace('-', '/'), 'middle') + txt(x + bw / 2, H - m.b + 27, (r.home ? 'v' : '@') + r.opp, 'middle', 'fill-opacity=".75"'); }
        else if (i % Math.ceil(n / 8) === 0) s += txt(x + bw / 2, H - m.b + 14, r.date.slice(5).replace('-', '/'), 'middle');
      });
      const ly = y(o.line);
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${ly}" y2="${ly}" stroke="${C.ink2}" stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none"/>`;
      s += txt(W - m.r + 6, ly + 4, 'Line ' + fmt(o.line), 'start', 'font-weight="600"');
      if (o.roll && o.roll.length >= 3) {
        const pts = o.roll.map((v, i) => [m.l + i * slot + slot / 2, y(v)]);
        s += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${C.over}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>`;
        const e = pts[pts.length - 1];
        s += `<circle cx="${e[0]}" cy="${e[1]}" r="4" fill="${C.over}" stroke="${C.surface}" stroke-width="2" pointer-events="none"/>`;
      }
      el.innerHTML = s + '</svg>';
    });
  }

  /* ---------- probability distribution around the projection ---------- */
  function distChart(el, o) {
    mount(el, () => {
      const bins = o.bins, n = bins.length; if (!n) { el.innerHTML = ''; return; }
      const W = Math.max(260, el.clientWidth || 320), H = 150, m = { l: 8, r: 8, t: 8, b: 24 };
      const pw = W - m.l - m.r, ph = H - m.t - m.b, pmax = Math.max(...bins.map((b) => b.p)) * 1.12, slot = pw / n, bw = Math.min(24, slot * 0.8);
      const step = bins.length > 1 ? bins[1].k - bins[0].k : 1;
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria || '')}">`;
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}" stroke="${C.axis}"/>`;
      bins.forEach((b, i) => {
        const mid = b.k + (b.k2 - b.k) / 2, over = mid > o.line + 1e-9, under = mid < o.line - 1e-9;
        const x = m.l + i * slot + (slot - bw) / 2, h = Math.max(1, (b.p / pmax) * ph);
        const label = b.k2 > b.k ? `${fmt(b.k)}-${fmt(b.k2)}` : fmt(b.k);
        s += `<path class="mk" tabindex="0" d="${roundTop(x, m.t + ph - h, bw, h, 3)}" fill="${over ? C.over : under ? C.under : C.neutral}" data-tip="${esc(`${label} ${o.unit || ''}|${(b.p * 100).toFixed(1)}% chance|${over ? 'Over' : under ? 'Under' : 'Push'} side`)}"/>`;
        if (i % Math.max(1, Math.ceil(n / 7)) === 0) s += txt(x + bw / 2, H - 8, label, 'middle');
      });
      const lx = m.l + ((o.line - (bins[0].k - 0.5)) / (step * n)) * pw;
      s += `<line x1="${lx}" x2="${lx}" y1="${m.t}" y2="${m.t + ph}" stroke="${C.ink2}" stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none"/>`;
      s += txt(Math.min(W - 48, lx + 5), m.t + 10, 'Line ' + fmt(o.line), 'start', 'font-weight="600"');
      el.innerHTML = s + '</svg>';
    });
  }

  /* ---------- tiny inline bars for list rows ---------- */
  function spark(vals, line, side, w, h) {
    w = w || 84; h = h || 24; const n = vals.length; if (!n) return '';
    const max = Math.max(...vals, line) * 1.1 || 1, slot = w / n, bw = Math.max(2, slot - 2);
    let s = `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Last ${n} games versus the line">`;
    vals.forEach((v, i) => { const hh = Math.max(1.5, (v / max) * (h - 2)), hit = side === 'OVER' ? v > line : v < line; s += `<rect x="${i * slot + 1}" y="${h - hh}" width="${bw}" height="${hh}" rx="1.5" fill="${hit ? C.good : C.neutral}"/>`; });
    const ly = h - (line / max) * (h - 2);
    return s + `<line x1="0" x2="${w}" y1="${ly}" y2="${ly}" stroke="${C.ink2}" stroke-width="1" stroke-dasharray="3 2"/></svg>`;
  }

  /* ---------- strip: where an opponent sits among all 30 teams ---------- */
  function rankStrip(el, o) {
    mount(el, () => {
      const W = Math.max(260, el.clientWidth || 320), H = 64, m = { l: 10, r: 10 };
      const vs = o.teams.map((t) => t.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo) * 0.06 || 1;
      const x = (v) => m.l + ((v - (lo - pad)) / (hi - lo + 2 * pad)) * (W - m.l - m.r);
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria || '')}">`;
      s += `<line x1="${m.l}" x2="${W - m.r}" y1="34" y2="34" stroke="${C.axis}"/>`;
      o.teams.forEach((t) => { const me = t.team === o.team; s += `<rect class="mk" tabindex="0" x="${x(t.v) - (me ? 2.5 : 1.5)}" y="${me ? 16 : 24}" width="${me ? 5 : 3}" height="${me ? 36 : 20}" rx="1.5" fill="${me ? C.over : C.neutral}" data-tip="${esc(`${t.team}|${fmt(t.v)} per game`)}"/>`; });
      const lx = x(o.league);
      s += `<line x1="${lx}" x2="${lx}" y1="12" y2="56" stroke="${C.ink2}" stroke-width="1.5" stroke-dasharray="4 3" pointer-events="none"/>`;
      s += txt(m.l, 10, 'Allows fewer', 'start') + txt(W - m.r, 10, 'Allows more', 'end') + txt(Math.min(W - 60, Math.max(m.l + 40, lx)), H - 2, 'League ' + fmt(o.league), 'middle');
      el.innerHTML = s + '</svg>';
    });
  }

  /* ---------- tracker: calibration (predicted vs actual) ---------- */
  function calibChart(el, buckets) {
    mount(el, () => {
      if (!buckets.length) { el.innerHTML = '<div class="empty">Graded picks will appear here.</div>'; return; }
      const W = Math.max(260, el.clientWidth || 320), H = 230, m = { l: 40, r: 14, t: 12, b: 36 };
      const pw = W - m.l - m.r, ph = H - m.t - m.b, lo = 0.4, hi = 1;
      const X = (p) => m.l + ((p - lo) / (hi - lo)) * pw, Y = (p) => m.t + ph - ((p - lo) / (hi - lo)) * ph;
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Predicted win probability against actual hit rate">`;
      for (const t of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]) { s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0.4 ? C.axis : C.grid}"/>` + txt(m.l - 6, Y(t) + 4, Math.round(t * 100) + '%', 'end'); if (t < 1) s += txt(X(t), H - 18, Math.round(t * 100) + '%', 'middle'); }
      s += `<line x1="${X(lo)}" y1="${Y(lo)}" x2="${X(hi)}" y2="${Y(hi)}" stroke="${C.ink2}" stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none"/>`;
      s += txt(W - m.r, H - 2, 'Predicted win probability', 'end') + txt(m.l, 10, 'Actual hit rate', 'start');
      buckets.forEach((b) => { s += `<circle class="mk" tabindex="0" cx="${X(Math.min(hi, Math.max(lo, b.pred)))}" cy="${Y(Math.min(hi, Math.max(lo, b.actual)))}" r="${5 + Math.min(6, Math.sqrt(b.n))}" fill="${C.over}" stroke="${C.surface}" stroke-width="2" data-tip="${esc(`Predicted ${(b.pred * 100).toFixed(0)}%|Actual ${(b.actual * 100).toFixed(0)}%|${b.n} graded picks`)}"/>`; });
      el.innerHTML = s + '</svg>';
    });
  }

  /* ---------- tracker: cumulative hit rate with crosshair ---------- */
  function cumChart(el, cum, refLine) {
    mount(el, () => {
      if (cum.length < 2) { el.innerHTML = '<div class="empty">The curve appears after two graded picks.</div>'; return; }
      const W = Math.max(260, el.clientWidth || 320), H = 210, m = { l: 40, r: 14, t: 12, b: 26 };
      const pw = W - m.l - m.r, ph = H - m.t - m.b, lo = 0.2, hi = 0.9, n = cum.length;
      const X = (i) => m.l + (i / (n - 1)) * pw, Y = (p) => m.t + ph - ((Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo)) * ph;
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative hit rate across graded picks">`;
      for (const t of [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0.2 ? C.axis : C.grid}"/>` + txt(m.l - 6, Y(t) + 4, Math.round(t * 100) + '%', 'end');
      if (refLine) { s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(refLine)}" y2="${Y(refLine)}" stroke="${C.ink2}" stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none"/>` + txt(W - m.r, Y(refLine) - 5, 'Break-even ' + (refLine * 100).toFixed(1) + '%', 'end', 'font-weight="600"'); }
      s += `<polyline points="${cum.map((c, i) => X(i) + ',' + Y(c.rate)).join(' ')}" fill="none" stroke="${C.over}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>`;
      const e = cum[n - 1];
      s += `<circle cx="${X(n - 1)}" cy="${Y(e.rate)}" r="4" fill="${C.over}" stroke="${C.surface}" stroke-width="2" pointer-events="none"/>`;
      s += txt(m.l, H - 6, 'Graded picks, oldest to newest', 'start');
      s += `<line id="xh" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" stroke="${C.ink2}" visibility="hidden" pointer-events="none"/><circle id="xd" r="4" fill="${C.over}" stroke="${C.surface}" stroke-width="2" visibility="hidden" pointer-events="none"/>`;
      s += `<rect data-hover="1" x="${m.l}" y="${m.t}" width="${pw}" height="${ph}" fill="transparent"/></svg>`;
      el.innerHTML = s;
      const svg = el.firstChild, xh = svg.querySelector('#xh'), xd = svg.querySelector('#xd'), hov = svg.querySelector('[data-hover]');
      const move = (ev) => {
        const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - r.left - m.l) / pw) * (n - 1)))), c = cum[i];
        xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xd.setAttribute('cx', X(i)); xd.setAttribute('cy', Y(c.rate)); xh.setAttribute('visibility', 'visible'); xd.setAttribute('visibility', 'visible');
        showTip(`${c.date}|${(c.rate * 100).toFixed(1)}% after ${c.n} picks`, ev.clientX, ev.clientY);
      };
      hov.addEventListener('pointermove', move); hov.addEventListener('pointerdown', move);
      hov.addEventListener('pointerleave', () => { xh.setAttribute('visibility', 'hidden'); xd.setAttribute('visibility', 'hidden'); hideTip(); });
    });
  }

  window.Charts = { logChart, distChart, spark, rankStrip, calibChart, cumChart, hideTip, esc };
})();
