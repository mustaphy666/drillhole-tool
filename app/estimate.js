// A rough estimate of how much mineralised rock there is and at what grade. For learning: not a reportable resource.
// The ore is one layer. In each hole the person (or the suggestion) says where it starts and ends. Between the holes the
// layer is drawn by joining those points, and its grade comes from every sample inside it, rich or poor.
(function (root) {
  'use strict';
  const Drill = typeof module === 'object' && module.exports ? require('./drill.js') : root.Drill;
  const RAD = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
  const PER_KILO = { ppb: 1e-6, ppm: 1e-3, 'g/t': 1e-3, 'kg/t': 1, '%': 10, 'oz/t': 0.0342857 }; // kg of metal in a tonne of rock, per unit
  const CUBIC = { m: 1, ft: 0.0283168466 };

  // Directions along the layer, down its slope and through it.
  function frame(dip, dipDirection) {
    const a = dipDirection * RAD, d = dip * RAD;
    return [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a) * Math.cos(d), Math.cos(a) * Math.cos(d), -Math.sin(d)], [Math.sin(a) * Math.sin(d), Math.cos(a) * Math.sin(d), Math.cos(d)]];
  }

  // The slope of the mineralised layer: the flat surface that best fits the best intersection of each hole.
  function fitLayer(p) {
    if (p.length < 4) return null;
    const c = [0, 1, 2].map((i) => p.reduce((s, q) => s + q[i], 0) / p.length);
    let m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => p.reduce((s, q) => s + (q[i] - c[i]) * (q[j] - c[j]), 0) / p.length)), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let n = 0; n < 60; n++) { // Jacobi rotations
      const [i, j] = [[0, 1], [0, 2], [1, 2]].reduce((b, q) => (Math.abs(m[q[0]][q[1]]) > Math.abs(m[b[0]][b[1]]) ? q : b));
      if (Math.abs(m[i][j]) < 1e-9) break;
      const t = 0.5 * Math.atan2(2 * m[i][j], m[i][i] - m[j][j]), co = Math.cos(t), si = Math.sin(t), r = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      r[i][i] = co; r[j][j] = co; r[i][j] = -si; r[j][i] = si;
      const mul = (a, b) => a.map((_, x) => [0, 1, 2].map((y) => a[x][0] * b[0][y] + a[x][1] * b[1][y] + a[x][2] * b[2][y])), tr = (a) => [0, 1, 2].map((x) => [0, 1, 2].map((y) => a[y][x]));
      m = mul(mul(tr(r), m), r); v = mul(v, r);
    }
    const order = [0, 1, 2].sort((a, b) => m[b][b] - m[a][a]), size = order.map((i) => Math.sqrt(Math.max(0, m[i][i])));
    if (!(size[1] > 0) || size[2] > 0.3 * size[1]) return null;
    let n = [0, 1, 2].map((i) => v[i][order[2]]); if (n[2] < 0) n = n.map((x) => -x);
    return { dip: Math.round(Math.acos(Math.min(1, n[2])) / RAD), dipDirection: Math.round(((Math.atan2(n[0], n[1]) / RAD) + 360) % 360) % 360 };
  }

  const sampled = (model, element) => model.holes.filter((h) => h.placed && h.assays.some((a) => a.values.has(element)));

  // The part of a hole that holds the most metal above the limit: poor samples cost what rich ones earn.
  function bestPart(hole, element, limit, weight = () => 1) {
    const list = hole.assays; let best = null;
    for (let i = 0; i < list.length; i++) {
      let sum = 0; if (!((list[i].values.get(element)?.n || 0) >= limit)) continue;
      for (let j = i; j < list.length; j++) {
        const gap = j > i ? list[j].from - list[j - 1].to : 0; sum += ((list[j].values.get(element)?.n || 0) - limit) * (list[j].to - list[j].from) - limit * Math.max(0, gap); if (sum <= 0 && j > i) break;
        if (!((list[j].values.get(element)?.n || 0) >= limit)) continue;
        const score = (sum + limit * 1e-6) * weight(hole.at((list[i].from + list[j].to) / 2)); if (!best || score > best.score) best = { from: list[i].from, to: list[j].to, score };
      }
    }
    return best;
  }

  // Suggested zone and settings. Everything can be changed on the page. `limit` is the grade that edges the zone.
  function suggest(model, element, { cutoff, limit = cutoff, dip = null, dipDirection = null }) {
    const holes = sampled(model, element), pick = (weight) => new Map(holes.map((h) => [h.id, bestPart(h, element, limit, weight)]).filter(([, r]) => r)), at = (zone) => holes.filter((h) => zone.has(h.id)).map((h) => h.at((zone.get(h.id).from + zone.get(h.id).to) / 2));
    const spacing = (p, level) => median(p.map((a) => p.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], level ? 0 : a[2] - b[2])).sort((a, b) => a - b)[Math.min(3, p.length - 1)] || 0));
    let zone = pick(), layer = fitLayer(at(zone));
    const given = dip !== null, slope = () => (given ? { dip, dipDirection: dipDirection ?? 0 } : layer || { dip: 0, dipDirection: 0 });
    // Holes often cut more than one rich part. Prefer the ones that line up with the other holes.
    if ((layer || given) && zone.size > 3) for (let n = 0; n < 2; n++) {
      const normal = frame(slope().dip, slope().dipDirection)[2], p = at(zone), middle = median(p.map((q) => dot(q, normal))), soft = Math.max(5, spacing(p) / 3);
      zone = pick((q) => Math.exp(-(((dot(q, normal) - middle) / soft) ** 2) / 2)); layer = fitLayer(at(zone)) || layer;
    }
    const p = at(zone).length > 3 ? at(zone) : holes.map((h) => h.at(h.depth / 2)), known = !!layer || given;
    return { ...slope(), layer: known, fitted: !!layer && !given, limit, reach: Math.max(5, +(spacing(p, !known) * 1.1).toPrecision(2)), density: 2.7, topCut: null, zone: Object.fromEntries(holes.map((h) => [h.id, zone.has(h.id) ? { from: zone.get(h.id).from, to: zone.get(h.id).to } : null])) };
  }

  // Where each hole meets the layer: its place along the layer, the thickness there, and the grade of each slice.
  function meet(model, element, { zone, dip, dipDirection, topCut, slices }) {
    const axes = frame(dip, dipDirection), local = (p) => axes.map((a) => dot(p, a)), out = [], none = [];
    for (const hole of sampled(model, element)) {
      const z = zone[hole.id]; if (!z || !(z.to > z.from)) { none.push(hole); continue; }
      const a = local(hole.at(z.from)), b = local(hole.at(z.to)), m = local(hole.at((z.from + z.to) / 2)), step = (z.to - z.from) / slices, metal = new Array(slices).fill(0); let rich = 0;
      for (const s of hole.assays) { const g = Math.min(s.values.get(element)?.n ?? 0, topCut || Infinity), from = Math.max(s.from, z.from), to = Math.min(s.to, z.to); if (to <= from) continue; rich = Math.max(rich, g * (to - from)); for (let i = Math.max(0, Math.floor((from - z.from) / step)); i < slices && z.from + i * step < to; i++) metal[i] += g * Math.max(0, Math.min(to, z.from + (i + 1) * step) - Math.max(from, z.from + i * step)); }
      const thick = Math.abs(a[2] - b[2]), total = metal.reduce((x, y) => x + y, 0);
      out.push({ hole, u: m[0], v: m[1], w: m[2], thick, g: metal.map((x) => x / step), grade: total / (z.to - z.from), rich, square: thick / (z.to - z.from) });
    }
    // A hole marked "not in this hole" thins the layer to nothing, but only if it goes deep enough to meet it.
    for (const hole of out.length ? none : []) {
      let best = null; const n = Math.max(8, Math.min(200, Math.ceil(hole.depth / 5)));
      for (let i = 0; i <= n; i++) { const q = local(hole.at((hole.depth * i) / n)); let k = 0, w = 0; for (const o of out) { const x = 1 / Math.max(1, (o.u - q[0]) ** 2 + (o.v - q[1]) ** 2); k += x; w += x * o.w; } const off = Math.abs(q[2] - w / k); if (!best || off < best.off) best = { off, q }; }
      const usual = median(out.map((o) => o.thick)); if (best.off <= usual / 2 + hole.depth / n) out.push({ hole, u: best.q[0], v: best.q[1], w: null, thick: 0, g: null });
    }
    return { axes, points: out };
  }

  function fill(model, { axes, points }, { reach, density, slices, cells = 14000 }, keep) {
    const near = reach / 2, box = (k) => [Math.min(...points.map((p) => p[k])) - near, Math.max(...points.map((p) => p[k])) + near], [u0, u1] = box('u'), [v0, v1] = box('v');
    const side = Math.max(reach / 14, Math.sqrt(((u1 - u0) * (v1 - v0)) / cells)), collars = model.holes.filter((h) => h.placed).map((h) => [h.e, h.n, h.z]), peak = Math.min(...collars.map((c) => c[2]));
    const ground = (x, y) => { let w = 0, z = 0; for (const c of collars) { const k = 1 / Math.max(1, (c[0] - x) ** 2 + (c[1] - y) ** 2); w += k; z += k * c[2]; } return z / w; };
    const blocks = [], rocks = side * side * CUBIC[model.unit] * density, nu = Math.max(1, Math.round((u1 - u0) / side)), nv = Math.max(1, Math.round((v1 - v0) / side)), sum = { t: 0, m: 0, nt: 0, nm: 0, area: 0 };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = u0 + (i + 0.5) * side, v = v0 + (j + 0.5) * side, hits = [];
      for (const p of points) { const d = (p.u - u) ** 2 + (p.v - v) ** 2; if (d <= reach * reach) hits.push({ d, p }); }
      if (!hits.length) continue; hits.sort((a, b) => a.d - b.d); if (hits.length > 8) hits.length = 8;
      // Close to a hole, or with holes all around. The layer never runs far past the last hole.
      if (hits[0].d > near * near) { const a = hits.map((h) => Math.atan2(h.p.v - v, h.p.u - u)).sort((x, y) => x - y); if (a.length < 3 || a.some((x, k) => (k + 1 < a.length ? a[k + 1] : a[0] + 2 * Math.PI) - x > Math.PI)) continue; }
      let k = 0, thick = 0, kw = 0, w = 0; for (const { d, p } of hits) { const x = 1 / Math.max(d, 1e-6); k += x; thick += x * p.thick; if (p.w !== null) { kw += x; w += x * p.w; } }
      thick /= k; if (!kw) continue; w /= kw; const first = hits[0].p;
      for (let s = 0; s < slices; s++) {
        let kg = 0, g = 0; for (const { d, p } of hits) if (p.g) { const x = p.thick / Math.max(d, 1e-6); kg += x; g += x * p.g[s]; }
        // Slice 0 is where the hole enters the layer, which is the upper side for a hole drilled down through it.
        const c = w + thick * (0.5 - (s + 0.5) / slices), p = [0, 1, 2].map((x) => u * axes[0][x] + v * axes[1][x] + c * axes[2][x]); if (p[2] > peak && p[2] > ground(p[0], p[1])) continue;
        const t = (rocks * thick) / slices, n = kg ? g / kg : 0, nt = (rocks * first.thick) / slices; sum.t += t; sum.m += t * n; sum.nt += nt; sum.nm += first.g ? nt * first.g[s] : 0; if (!s) sum.area += side * side;
        if (keep && t > 0) blocks.push({ p, n, t, thick: thick / slices });
      }
    }
    return { ...sum, blocks, side };
  }

  function run(model, element, o) {
    const settings = { ...o, slices: Math.max(1, Math.min(10, Math.round(median(Object.values(o.zone).filter(Boolean).map((z) => z.to - z.from)) / Math.max(0.1, median(sampled(model, element).flatMap((h) => h.assays.map((a) => a.to - a.from))))))) };
    const m = meet(model, element, settings), inside = m.points.filter((p) => p.thick > 0); if (!inside.length) return null;
    const all = fill(model, m, settings, true), metal = (x) => (element.unit ? (x * PER_KILO[element.unit]) / 1000 : null), figure = (t, x) => ({ tonnes: t, grade: t ? x / t : 0, metal: metal(x) });
    // How much the answer leans on single holes: work it out again without each one.
    const leave = m.points.length > 40 ? m.points.filter((_, i) => i % Math.ceil(m.points.length / 40) === 0) : m.points, tries = [];
    if (m.points.length > 3) for (const p of leave) { const points = m.points.filter((q) => q !== p); if (points.some((q) => q.thick > 0)) { const r = fill(model, { axes: m.axes, points }, { ...settings, cells: 2500 }); tries.push({ ...figure(r.t, r.m), without: p.hole.id }); } }
    // When the holes do not show the slope, other slopes are as likely.
    const slopes = []; if (!o.layer) for (const [dip, dir] of [[0, 0], [45, 0], [45, 90], [45, 180], [45, 270]]) { const q = meet(model, element, { ...settings, dip, dipDirection: dir }), r = q.points.length && fill(model, q, { ...settings, cells: 2500 }); if (r?.t) slopes.push(figure(r.t, r.m)); }
    const base = figure(all.t, all.m), others = [...tries, ...slopes, base], span = (k) => [Math.min(...others.map((r) => r[k])), Math.max(...others.map((r) => r[k]))];
    const metals = inside.map((p) => p.grade * p.thick), sum = metals.reduce((a, b) => a + b, 0), lone = inside.reduce((a, p) => { const x = (p.rich * p.square) / sum; return x > a.share ? { share: x, hole: p.hole.id } : a; }, { share: 0 });
    const result = { blocks: all.blocks, axes: m.axes, side: all.side, slices: settings.slices, area: all.area, ...base, check: figure(all.nt, all.nm), range: { tonnes: span('tonnes'), grade: span('grade'), metal: element.unit ? span('metal') : null }, holes: inside.length, thin: m.points.length - inside.length, lone, square: Math.min(...inside.map((p) => p.square)) };
    result.doubts = doubts(result, o); return result;
  }

  // The same estimate with the suggested zone drawn at a lower or higher grade. This choice is often the biggest doubt.
  function byLimit(model, element, o) {
    return [0.25, 0.5, 1, 2].map((x) => {
      const limit = +(x * o.limit).toPrecision(4), s = suggest(model, element, { cutoff: limit, limit, dip: o.dip, dipDirection: o.dipDirection }), q = { ...o, zone: s.zone, slices: 5, cells: 2500 }, m = meet(model, element, q); if (!m.points.some((p) => p.thick > 0)) return null;
      const r = fill(model, m, q); return { limit, tonnes: r.t, grade: r.t ? r.m / r.t : 0, metal: element.unit ? (r.m * PER_KILO[element.unit]) / 1000 : null };
    }).filter((r) => r?.tonnes);
  }

  // The zone's edge is a choice. If a slightly different choice changes the tonnes a lot, say so.
  function edgeDoubt(limits, limit) {
    const at = (x) => limits.find((r) => Math.abs(r.limit / (limit * x) - 1) < 0.01), here = at(1), worst = here && [at(0.5), at(2)].filter(Boolean).reduce((m, r) => Math.max(m, r.tonnes / here.tonnes, here.tonnes / r.tonnes), 1);
    return worst > 2 ? `The tonnes depend heavily on where the edge of the zone is drawn: ${span(limits.filter((r) => [at(0.5), here, at(2)].includes(r)).map((r) => r.tonnes).reduce(([a, b], t) => [Math.min(a, t), Math.max(b, t)], [Infinity, 0]))} tonnes for edges from ${rough(limit / 2)} to ${rough(limit * 2)}.` : '';
  }

  // Reasons not to trust the figure, in plain words. None of them means only that these checks passed.
  function doubts(r, o) {
    const out = [], apart = (a, b) => Math.max(a, b) / Math.max(1e-9, Math.min(a, b));
    if (!o.layer) out.push('The holes do not show which way the layer slopes, so it was drawn flat. Type the slope below if you know it from maps, trenches or a report.');
    if (r.holes < 6) out.push(`Only ${r.holes} hole${r.holes === 1 ? '' : 's'} cut${r.holes === 1 ? 's' : ''} the zone.`);
    const m = r.range.metal || r.range.tonnes; if (apart(...m) > 1.5) out.push(`The answer changes a lot ${o.layer ? 'when one hole is left out' : 'with the slope or when one hole is left out'}.`);
    if (apart(r.tonnes * r.grade, r.check.tonnes * r.check.grade) > 1.25) out.push('The simpler method gives a different amount of metal.');
    if (r.lone.share > 0.2) out.push(`One sample in ${r.lone.hole} holds ${Math.round(r.lone.share * 100)}% of the metal found in the zone.`);
    if (r.square < 0.35) out.push('Some holes run almost along the layer, so its thickness there is unsure.');
    return out;
  }

  const PRECIOUS = ['Au', 'Ag', 'Pt', 'Pd'];
  // Two figures only: more would suggest a precision that a rough estimate does not have.
  const about = (n) => { const v = +n.toPrecision(2); return v >= 1e9 ? `${+(v / 1e9).toPrecision(2)} billion` : v >= 1e6 ? `${+(v / 1e6).toPrecision(2)} million` : v.toLocaleString('en', { maximumSignificantDigits: 2 }); };
  const rough = (n) => String(+n.toPrecision(2));
  const metalText = (element, tonnes) => (tonnes === null ? '' : PRECIOUS.includes(element.symbol) ? `${about(tonnes * 1e6 / 31.1034768)} ounces of ${element.symbol}` : `${about(tonnes)} tonnes of ${element.symbol}`);

  const span = ([a, b], show = about) => (show(a) === show(b) ? show(a) : `${show(a)} to ${show(b)}`);
  const api = { frame, fitLayer, bestPart, suggest, run, byLimit, edgeDoubt, span, about, rough, metalText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Estimate = api;
})(globalThis);
