// Draws the map, sections and logs as lists of simple shapes. The same list becomes SVG on the page or PDF in the report.
(function (root) {
  'use strict';
  const Drill = typeof module === 'object' && module.exports ? require('./drill.js') : root.Drill;
  const RAD = Math.PI / 180;

  // Rock colours go to the rock types in order of total length. Grades use one red ramp, stronger for higher.
  const THEMES = {
    light: { ink: '#141414', soft: '#5c5c58', line: '#dededa', axis: '#a3a39d', bg: '#ffffff', mark: '#ffe600', other: '#b4b4ae',
      rocks: ['#257de0', '#f2a600', '#00b894', '#ee7fac', '#6a4ce2', '#008a17', '#f47230'], grades: ['#cfcfca', '#f3a78e', '#e5664c', '#bd2a21', '#6f0d12'] },
    dark: { ink: '#f2f2ee', soft: '#b0b0a9', line: '#393937', axis: '#75756f', bg: '#1a1a19', mark: '#ffe600', other: '#6d6d68',
      rocks: ['#338ced', '#d28e05', '#00a888', '#e24d8b', '#9887ef', '#0aac23', '#e76624'], grades: ['#55554f', '#8c3a30', '#c9503d', '#f08067', '#ffc9b8'] },
  };
  const MULTIPLES = [1, 2, 4, 10];
  const rockColour = (model, key, theme) => { const i = model.rocks.findIndex((r) => r.key === key); return theme.rocks[i] || theme.other; };
  const gradeClass = (n, cutoff) => MULTIPLES.filter((m) => n >= m * cutoff - 1e-12).length;
  const show = (n) => (n === 0 ? '0' : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en') : Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : Math.abs(n) >= 0.095 ? n.toFixed(2) : String(+n.toPrecision(2)));
  const metres = (n) => (Math.abs(n * 10 - Math.round(n * 10)) < 0.01 ? n.toFixed(1) : n.toFixed(2)).replace(/\.0$/, '');
  const gradeLegend = (element, cutoff, theme) => [{ colour: theme.grades[0], text: `Below ${show(cutoff)}` }, ...MULTIPLES.map((m, i) => ({ colour: theme.grades[i + 1], text: MULTIPLES[i + 1] ? `${show(m * cutoff)} to ${show(MULTIPLES[i + 1] * cutoff)}` : `${show(m * cutoff)} and above` }))];
  const niceStep = (range, count) => { const raw = range / Math.max(count, 1), p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) || raw; };
  const ticks = (from, to, step) => { const out = []; for (let v = Math.ceil(from / step - 1e-9) * step; v <= to + 1e-9; v += step) out.push(+v.toFixed(6)); return out; };

  // ---- Helvetica letter widths, so labels can be placed without a browser and match the PDF ----
  const W = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ').map(Number);
  const WB = '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'.split(' ').map(Number);
  const textWidth = (s, size, bold) => [...String(s)].reduce((w, c) => w + ((bold ? WB : W)[c.codePointAt(0) - 32] || 556), 0) * size / 1000;

  function canvas(w, h) {
    const items = [], boxes = [];
    const box = (x, y, s, size, o) => { const tw = textWidth(s, size, o.bold) + 4, left = o.anchor === 'middle' ? x - tw / 2 : o.anchor === 'end' ? x - tw : x; return [left, y - size, left + tw, y + size * 0.3]; };
    const free = (b) => b[0] >= 0 && b[2] <= w && b[1] >= 0 && b[3] <= h && !boxes.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1]);
    return {
      w, h, items, hits: [],
      line: (x1, y1, x2, y2, colour, width = 1, dash) => items.push({ t: 'line', x1, y1, x2, y2, colour, width, dash }),
      poly: (points, fill, stroke, width) => items.push({ t: 'poly', points, fill, stroke, width }),
      path: (points, colour, width, dash) => items.push({ t: 'path', points, colour, width, dash }),
      rect: (x, y, rw, rh, fill, opacity) => items.push({ t: 'rect', x, y, w: rw, h: rh, fill, opacity }),
      dot: (x, y, r, fill, stroke) => items.push({ t: 'dot', x, y, r, fill, stroke }),
      text: (x, y, s, size, colour, o = {}) => { items.push({ t: 'text', x, y, s: String(s), size, colour, ...o }); boxes.push(box(x, y, s, size, o)); },
      // Writes the label at the first position that is free, or not at all.
      place(spots, s, size, colour, o = {}) { for (const [x, y, anchor] of spots) { const p = { ...o, anchor }, b = box(x, y, s, size, p); if (free(b)) { this.text(x, y, s, size, colour, p); return true; } } return false; },
      block: (x1, y1, x2, y2) => boxes.push([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]),
    };
  }

  // Splits a hole into short pieces so bends are drawn smoothly.
  const depths = (from, to) => { const n = Math.max(1, Math.min(200, Math.ceil((to - from) / 10))); return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n); };

  // Plain loops, because Math.min(...list) fails on very long lists.
  const least = (a) => a.reduce((x, y) => (y < x ? y : x), Infinity), most = (a) => a.reduce((x, y) => (y > x ? y : x), -Infinity);

  // Samples too thin to see at this scale are joined into one bar with their average.
  function joined(assays, element, thinnest) {
    const out = []; let run = null;
    for (const a of assays) {
      const v = a.values.get(element); if (!v) { run = null; continue; }
      if (run && run.to - run.from < thinnest && Math.abs(a.from - run.to) < 0.001) { run.n = (run.n * (run.to - run.from) + v.n * (a.to - a.from)) / (a.to - run.from); run.to = a.to; }
      else out.push(run = { from: a.from, to: a.to, n: v.n });
    }
    return out;
  }

  // ---- map ----
  function map(model, { width, maxHeight = 520, theme, scale, plan, section, active, font = 12 }) {
    const holes = model.holes.filter((h) => h.placed), pts = holes.flatMap((h) => depths(0, h.depth).map(h.at));
    let x0 = least(pts.map((p) => p[0])), x1 = most(pts.map((p) => p[0])), y0 = least(pts.map((p) => p[1])), y1 = most(pts.map((p) => p[1]));
    const pad = Math.max(x1 - x0, y1 - y0, 40) * 0.1; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    const left = font * 1.6, bottom = font * 1.8, top = 6;
    const s = scale || Math.min((width - left - 6) / (x1 - x0), (maxHeight - top - bottom) / (y1 - y0));
    const extra = (width - left - 6) / s - (x1 - x0); if (extra > 0) { x0 -= extra / 2; x1 += extra / 2; }
    const h = top + bottom + (y1 - y0) * s, g = canvas(width, h), X = (e) => left + (e - x0) * s, Y = (n) => top + (y1 - n) * s;
    const step = niceStep(x1 - x0, Math.max(2, (width - left) / 110));
    for (const e of ticks(x0, x1, step)) { g.line(X(e), top, X(e), h - bottom, theme.line); if (X(e) > left + 34 && X(e) < width - 34) g.text(X(e), h - font * 0.6, `${Math.round(e).toLocaleString('en')} E`, font, theme.soft, { anchor: 'middle' }); }
    for (const n of ticks(y0, y1, step)) { g.line(left, Y(n), width - 6, Y(n), theme.line); if (Y(n) > top + 34 && Y(n) < h - bottom - 34) g.text(font, Y(n), `${Math.round(n).toLocaleString('en')} N`, font, theme.soft, { anchor: 'middle', rotate: -90 }); }
    if (section) {
      const a = section.azimuth * RAD, u = [Math.sin(a), Math.cos(a)], v = [Math.cos(a), -Math.sin(a)], o = [plan.origin[0] + v[0] * section.offset, plan.origin[1] + v[1] * section.offset];
      const along = pts.map((p) => (p[0] - o[0]) * u[0] + (p[1] - o[1]) * u[1]), lo = least(along) - pad * 0.6, hi = most(along) + pad * 0.6;
      const at = (d, off) => [X(o[0] + u[0] * d + v[0] * off), Y(o[1] + u[1] * d + v[1] * off)], half = section.width / 2;
      g.items.push({ t: 'poly', points: [at(lo, -half), at(hi, -half), at(hi, half), at(lo, half)], fill: theme.mark, opacity: 0.28, clip: [left, top, width - 6 - left, h - top - bottom] });
      g.items.push({ t: 'path', points: [at(lo, 0), at(hi, 0)], colour: theme.ink, width: 1.5, dash: [6, 4] });
    }
    for (const hole of holes) {
      const path = depths(0, hole.depth).map((d) => { const p = hole.at(d); return [X(p[0]), Y(p[1])]; });
      g.path(path, theme.ink, hole.id === active ? 3 : 1.5);
      for (let i = 1; i < path.length; i++) for (let k = 0; k < 8; k++) { const q = (j) => path[i - 1].map((v, m) => v + ((path[i][m] - v) * j) / 8); g.block(...q(k), ...q(k + 1)); }
      for (let i = 1; i < path.length; i++) g.hits.push({ hole, x1: path[i - 1][0], y1: path[i - 1][1], x2: path[i][0], y2: path[i][1], from: 0, to: hole.depth });
      const c = path[0]; g.block(c[0] - 5, c[1] - 5, c[0] + 5, c[1] + 5);
    }
    for (const hole of holes) { const x = X(hole.e), y = Y(hole.n); g.dot(x, y, 4.5, theme.ink, theme.bg); }
    for (const hole of holes) { const x = X(hole.e), y = Y(hole.n); g.place([[x, y - 8, 'middle'], [x, y + font + 7, 'middle'], [x - 8, y + 4, 'end'], [x + 8, y - 6, 'start']], hole.id, font, theme.ink, { bold: true }); }
    const nx = width - 24, ny = top + 14;
    g.rect(nx - 14, ny - 10, 28, 46, theme.bg, 0.85); g.poly([[nx, ny - 6], [nx + 6, ny + 12], [nx, ny + 8], [nx - 6, ny + 12]], theme.ink); g.text(nx, ny + 28, 'N', font + 1, theme.ink, { anchor: 'middle', bold: true });
    return Object.assign(g, { scale: s });
  }

  // ---- cross-section ----
  function sectionExtent(model, section, plan) {
    const a = section.azimuth * RAD, u = [Math.sin(a), Math.cos(a)], v = [Math.cos(a), -Math.sin(a)];
    const project = (p) => { const e = p[0] - plan.origin[0], n = p[1] - plan.origin[1]; return { d: e * u[0] + n * u[1], z: p[2], off: e * v[0] + n * v[1] - section.offset }; };
    const inside = (p) => Math.abs(p.off) <= section.width / 2;
    const holes = model.holes.filter((h) => h.placed && depths(0, h.depth).some((d) => inside(project(h.at(d)))));
    const pts = holes.flatMap((h) => depths(0, h.depth).map((d) => project(h.at(d))));
    const d0 = least(pts.map((p) => p.d)), d1 = most(pts.map((p) => p.d)), z0 = least(pts.map((p) => p.z)), z1 = most(pts.map((p) => p.z));
    const pad = Math.max(d1 - d0, (z1 - z0) * 0.6, 20) * 0.1;
    return { project, inside, holes, u, d0: d0 - pad, d1: d1 + pad * 1.4, z0: z0 - pad * 0.5, z1: z1 + pad * 0.4 };
  }
  function section(model, { width, maxHeight = 640, theme, scale, plan, section: sec, element, cutoff, found = [], estimate = null, zone = null, active = null, font = 12 }) {
    const x = sectionExtent(model, sec, plan);
    if (!x.holes.length) return null;
    const left = font * 3.6, right = 6, top = font * 2.6, bottom = font * 2.6;
    let { d0, d1 } = x;
    const s = scale || Math.min((width - left - right) / (d1 - d0), (maxHeight - top - bottom) / (x.z1 - x.z0));
    const extra = (width - left - right) / s - (d1 - d0); if (extra > 0) { d0 -= extra / 2; d1 += extra / 2; }
    const h = top + bottom + (x.z1 - x.z0) * s, g = canvas(width, h), X = (d) => left + (d - d0) * s, Y = (z) => top + (x.z1 - z) * s;
    const step = niceStep(d1 - d0, Math.max(2, (width - left) / 90));
    for (const z of ticks(x.z0, x.z1, step)) { g.line(left, Y(z), width - right, Y(z), theme.line); g.text(left - 6, Y(z) + 4, `${Math.round(z)} ${model.unit}`, font, theme.soft, { anchor: 'end' }); }
    // Distance is counted from the left-most hole, which means more to a reader than a project coordinate.
    const zero = Math.min(...x.holes.map((hole) => x.project(hole.at(0)).d));
    for (const d of ticks(d0 - zero, d1 - zero, step)) { const px = X(d + zero); g.line(px, h - bottom, px, h - bottom + 5, theme.axis); if (px > left + 12 && px < width - 24) g.text(px, h - bottom + font + 7, `${Math.round(d)} ${model.unit}`, font, theme.soft, { anchor: 'middle' }); }
    g.line(left, h - bottom, width - right, h - bottom, theme.axis);
    g.text(left, font + 1, Drill.compass(sec.azimuth + 180), font + 3, theme.ink, { bold: true }); g.text(width - right, font + 1, Drill.compass(sec.azimuth), font + 3, theme.ink, { bold: true, anchor: 'end' });

    const tops = x.holes.map((hole) => x.project(hole.at(0))).filter(x.inside).sort((a, b) => a.d - b.d);
    if (tops.length > 1) g.path(tops.map((p) => [X(p.d), Y(p.z)]), theme.soft, 1.5, [5, 4]);

    const values = element ? model.holes.flatMap((hole) => hole.assays.map((a) => a.values.get(element)?.n)).filter((n) => n > 0).sort((a, b) => a - b) : [];
    const top99 = Math.max(values[Math.floor(values.length * 0.99)] || 1, cutoff || 0), reach = Math.max(18, Math.min(46, (width - left) * 0.075)), thick = Math.max(5, Math.min(8, width / 90));
    const P = (hole, d) => { const p = x.project(hole.at(d)); return { x: X(p.d), y: Y(p.z), in: x.inside(p) }; };
    // A band along the hole from one distance beside it to another. The grade side is always on the right or above.
    const normal = (hole, d) => { const a = P(hole, Math.max(0, d - 0.5)), b = P(hole, d + 0.5), len = Math.hypot(b.x - a.x, b.y - a.y); if (len < 0.05 * s) return [1, 0]; const n = [(b.y - a.y) / len, -(b.x - a.x) / len]; return n[0] < -1e-6 || (Math.abs(n[0]) < 1e-6 && n[1] > 0) ? [-n[0], -n[1]] : n; };
    const band = (hole, from, to, near, far) => { const ds = depths(from, to), edge = (o) => ds.map((d) => { const p = P(hole, d), n = normal(hole, d); return [p.x + n[0] * o, p.y + n[1] * o]; }); return [...edge(near), ...edge(far).reverse()]; };
    if (estimate) {
      const v = [Math.cos(sec.azimuth * RAD), -Math.sin(sec.azimuth * RAD)], [, a, b] = estimate.axes;
      const thickness = Math.max(...[[0, estimate.side], [1, estimate.side]].map(([i, size]) => Math.abs(estimate.axes[i][0] * v[0] + estimate.axes[i][1] * v[1]) * size), 1);
      for (const k of estimate.blocks) {
        const c = x.project(k.p); if (Math.abs(c.off) > thickness / 2) continue;
        const flat = (w) => [w[0] * x.u[0] + w[1] * x.u[1], w[2]], [ad, az] = flat(a).map((n) => (n * estimate.side) / 2), [bd, bz] = flat(b).map((n) => (n * k.thick) / 2);
        g.items.push({ t: 'poly', points: [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [X(c.d + i * ad + j * bd), Y(c.z + i * az + j * bz)]), fill: theme.grades[gradeClass(k.n, cutoff)], opacity: 0.45 });
      }
    }
    for (const hole of x.holes) {
      g.path(depths(0, hole.depth).map((d) => { const p = P(hole, d); return [p.x, p.y]; }), theme.axis, 1);
      const shown = (v) => P(hole, (v.from + v.to) / 2).in;
      for (const v of hole.liths) if (shown(v)) g.poly(band(hole, v.from, v.to, -thick / 2, thick / 2), rockColour(model, v.key, theme));
      if (element) for (const a of joined(hole.assays, element, 0.7 / s)) {
        const v = a; if (!shown(a)) continue;
        const size = Math.max(1, Math.min(1, v.n / top99) * reach);
        g.poly(band(hole, a.from, a.to, thick / 2 + 1.5, thick / 2 + 1.5 + size), theme.grades[gradeClass(v.n, cutoff)]);
      }
      for (const d of depths(0, hole.depth).slice(1).map((d, i, all) => [i ? all[i - 1] : 0, d])) { const a = P(hole, d[0]), b = P(hole, d[1]); g.hits.push({ hole, from: d[0], to: d[1], x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
      const every = Math.max(1, 5 / s); for (let d = 0; d < hole.depth; d += every) { const a = P(hole, d), b = P(hole, Math.min(hole.depth, d + every)); g.block(a.x - 3, a.y, b.x + 3, b.y); }
    }
    for (const hole of x.holes) {
      const c = P(hole, 0), e = P(hole, hole.depth);
      if (c.in) { g.dot(c.x, c.y, 4, theme.ink, theme.bg); g.place([[c.x, c.y - 9, 'middle'], [c.x, c.y - 9 - font * 1.2, 'middle'], [c.x - 8, c.y - 4, 'end']], hole.id, font, theme.ink, { bold: true }); }
      if (e.in) g.place([[e.x, e.y + font + 4, 'middle'], [e.x - 6, e.y + 4, 'end']], `${Math.round(hole.depth)} ${model.unit}`, font, theme.soft);
    }
    // The best intersection of each hole, written on the side without grade bars.
    for (const hole of x.holes) {
      const best = found.find((r) => r.hole === hole); if (!best) continue;
      const d = (best.from + best.to) / 2, p = P(hole, d); if (!p.in) continue;
      const n = normal(hole, d), label = `${metres(best.length)} ${model.unit} at ${show(best.grade)}`, o = -thick / 2 - 5;
      const near = (k) => [p.x + n[0] * (o - k), p.y + n[1] * (o - k) + 4];
      g.place([[...near(0), 'end'], [near(0)[0], near(0)[1] + font * 1.3, 'end'], [near(0)[0], near(0)[1] - font * 1.3, 'end'], [near(8)[0], near(8)[1] + font * 2.6, 'end'], [p.x + n[0] * (thick + reach) + 4, p.y + n[1] * (thick + reach) + font * 1.6, 'start']], label, font, theme.ink, { bold: true });
    }
    // Where the ore zone starts and ends in each hole: a line beside the hole with a handle at each end.
    const handles = [];
    if (zone) for (const hole of x.holes) {
      const z = zone[hole.id]; if (!z) continue;
      const o = -thick / 2 - 4, side = (d) => { const p = P(hole, d), n = normal(hole, d); return [p.x + n[0] * o, p.y + n[1] * o]; };
      g.path(depths(z.from, z.to).map(side), theme.ink, 3);
      for (const end of ['from', 'to']) { const p = P(hole, z[end]), big = font > 10 ? (hole.id === active ? 7.5 : 5.5) : 3; g.dot(p.x, p.y, big + 1.5, theme.ink, theme.ink); g.dot(p.x, p.y, big - 0.5, theme.mark, theme.mark); handles.push({ hole, end, x: p.x, y: p.y }); }
    }
    return Object.assign(g, { scale: s, holes: x.holes, handles });
  }

  // ---- log of one hole ----
  function log(model, { hole, width, height, theme, elements, cutoff, found = [], font = 12 }) {
    const top = font * 3.4, bottom = 10, deep = Math.max(hole.depth, 1), h = height || Math.max(420, Math.min(2400, deep * 4.5)) + top + bottom, s = (h - top - bottom) / deep;
    const g = canvas(width, h), Y = (d) => top + d * s, axis = font * 3, rockW = Math.max(18, width * 0.05), names = Math.min(130, width * 0.27), x0 = axis + rockW + names + 8;
    const step = niceStep(deep, (h - top) / 60);
    for (const d of ticks(0, deep, step)) { g.line(axis - 5, Y(d), width, Y(d), theme.line); g.text(axis - 8, Y(d) + 4, Math.round(d), font, theme.soft, { anchor: 'end' }); }
    g.text(0, font + 2, 'Depth', font, theme.soft); g.text(axis - 8, font * 2.2 + 2, model.unit, font, theme.soft, { anchor: 'end' });
    g.text(axis, font + 2, 'Rock type', font, theme.ink, { bold: true });
    let lastName = -99;
    hole.liths.forEach((v) => {
      g.rect(axis, Y(v.from), rockW, Math.max(1, (v.to - v.from) * s - 1), rockColour(model, v.key, theme));
      const y = Math.max(Y(v.from) + font, lastName + font * 1.15);
      if (y < Y(v.to) + font * 0.9 && y < h - 2) { let name = v.rock; while (textWidth(name, font) > names - 8 && name.length > 3) name = name.replace(/…$/, '').slice(0, -1) + '…'; g.text(axis + rockW + 6, y, name, font, theme.ink); lastName = y; }
    });
    const gap = 14, w = (width - x0 - gap * elements.length) / Math.max(1, elements.length);
    elements.forEach((e, k) => {
      const x = x0 + k * (w + gap), all = hole.assays.map((a) => a.values.get(e)?.n).filter((n) => n > 0).sort((a, b) => a - b), most = Math.max(all[all.length - 1] || 0, k === 0 ? cutoff * 1.2 : 0) || 1;
      g.text(x, font + 2, e.label, font, theme.ink, { bold: true }); g.text(x + w, font * 2.2 + 2, show(most), font, theme.soft, { anchor: 'end' }); g.text(x, font * 2.2 + 2, '0', font, theme.soft);
      g.line(x, top - 4, x, h - bottom, theme.axis);
      for (const a of joined(hole.assays, e, 0.5 / s)) { const v = a, bh = (a.to - a.from) * s; g.rect(x, Y(a.from), Math.max(1, (v.n / most) * w), Math.max(0.6, bh - (bh > 4 ? 1 : 0)), k === 0 ? theme.grades[gradeClass(v.n, cutoff)] : theme.soft); }
      if (k === 0 && all.length) {
        const cx = x + (cutoff / most) * w; g.line(cx, top - 4, cx, h - bottom, theme.soft, 1.2, [5, 4]);
        for (const r of found.filter((f) => f.hole === hole)) { const y = Y((r.from + r.to) / 2) + 4, s1 = `${metres(r.length)} ${model.unit} at ${show(r.grade)}`; g.line(x - 4, Y(r.from), x - 4, Y(r.to), theme.ink, 3); const wide = textWidth(s1, font, true); g.place([[x - 9, y, 'end'], [x + w - 2, y, 'end'], [x + w - 2, Y(r.to) + font + 3, 'end'], [x + w - 2, Y(r.from) - 5, 'end']].filter((p) => p[2] !== 'end' || p[0] - wide > axis + rockW), s1, font, theme.ink, { bold: true, halo: theme.bg }); }
      }
    });
    g.hits.push({ hole, from: 0, to: hole.depth, column: true, top, s });
    return g;
  }

  // ---- control samples ----
  const stateColour = (theme, state) => (state === 'bad' ? theme.grades[theme.bg === '#ffffff' ? 3 : 2] : theme.rocks[0]);
  // Results of one standard or blank in the order the lab reported them, with the limits they should stay inside.
  function controlChart(c, { width, height = 230, theme, font = 12 }) {
    const top = font * 1.2, bottom = font * 2.4, left = font * 4.2, right = font * 5.6, g = canvas(width, height), ns = c.points.map((p) => p.n), high = most(ns), low = least(ns);
    let y0, y1;
    if (c.kind === 'blank') { y0 = 0; y1 = c.limit ? Math.max(c.limit * 1.6, Math.min(high * 1.15, c.limit * 4)) : high * 1.15 || 1; }
    else if (c.expected && c.sd) { const away = Math.max(c.sd * 4, Math.min(most(ns.map((n) => Math.abs(n - c.expected))) * 1.15, c.sd * 8)); y0 = Math.max(0, c.expected - away); y1 = c.expected + away; }
    else { const pad = (high - low) * 0.2 || high * 0.1 || 1; y0 = Math.max(0, low - pad); y1 = high + pad; }
    const n = c.points.length, X = (i) => left + ((i + 0.5) / n) * (width - left - right), Y = (v) => top + ((y1 - v) / (y1 - y0)) * (height - top - bottom), end = width - right;
    const line = (v, name, dash, colour) => { if (v < y0 || v > y1) return; g.line(left, Y(v), end, Y(v), colour, 1.4, dash); g.place([[end + 5, Y(v) + font * 0.35]], name, font, theme.soft); };
    for (const v of ticks(y0, y1, niceStep(y1 - y0, (height - top - bottom) / (font * 3)))) { g.line(left, Y(v), end, Y(v), theme.line); g.text(left - 6, Y(v) + font * 0.35, show(v), font, theme.soft, { anchor: 'end' }); }
    if (c.kind === 'blank') { if (c.limit) line(c.limit, 'Limit', null, stateColour(theme, 'bad')); }
    else if (c.expected) {
      line(c.expected, c.known ? 'Certified' : 'Middle', null, theme.ink);
      if (c.sd) { const far = c.sdKnown ? 3 : 5; for (const s of [-1, 1]) { line(c.expected + s * far * c.sd, s > 0 ? 'High limit' : 'Low limit', null, stateColour(theme, 'bad')); if (c.sdKnown) line(c.expected + s * 2 * c.sd, 'Warning', [4, 4], theme.soft); } }
    }
    g.line(left, height - bottom, end, height - bottom, theme.axis); g.text((left + end) / 2, height - font * 0.6, 'In the order of the file', font, theme.soft, { anchor: 'middle' });
    const r = n > 60 ? 3 : 4.5, spots = c.points.map((p, i) => ({ p, x: X(i), y: Math.max(top + 4, Math.min(height - bottom - 4, Y(p.n))), out: p.n > y1 || p.n < y0 }));
    if (n > 1 && n <= 200) g.path(spots.map((s) => [s.x, s.y]), theme.axis, 1);
    for (const s of spots) {
      if (s.p.state === 'bad') g.poly([[s.x, s.y - r * 1.7], [s.x + r * 1.7, s.y], [s.x, s.y + r * 1.7], [s.x - r * 1.7, s.y]], stateColour(theme, 'bad'));
      else { g.dot(s.x, s.y, r, stateColour(theme, 'ok'), theme.bg); if (s.p.state === 'watch') g.dot(s.x, s.y, r * 0.5, theme.bg); }
      g.hits.push({ point: s.p, x: s.x, y: s.y });
      g.block(s.x - r, s.y - r, s.x + r, s.y + r);
    }
    for (const s of spots) if (s.p.state === 'bad') { const name = s.out ? `${s.p.id}: ${s.p.text}` : s.p.id; g.place([[s.x + 9, s.y + font * 0.35, 'start'], [s.x - 9, s.y + font * 0.35, 'end'], [s.x, s.y - 11, 'middle'], [s.x, s.y + font + 8, 'middle']], name, font, theme.ink, { bold: true, halo: theme.bg }); }
    return g;
  }
  // First result against the repeat. Both scales grow by tens, so low and high results can be seen together.
  function repeatChart(c, { width, height, theme, font = 12 }) {
    const left = font * 4.2, bottom = font * 3.4, top = 8, size = Math.min(width - left - 8, (height || 340) - top - bottom), g = canvas(width, size + top + bottom);
    const all = c.points.flatMap((p) => [p.first, p.n]).filter((n) => n > 0), lo = Math.log10(least(all)) - 0.12, hi = Math.max(Math.log10(most(all)) + 0.12, lo + 0.6), at = (n) => (Math.log10(Math.max(n, 10 ** lo)) - lo) / (hi - lo), X = (n) => left + at(n) * size, Y = (n) => top + (1 - at(n)) * size;
    let marks = []; for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const m of hi - lo > 2 ? [1] : [1, 2, 5]) marks.push(m * 10 ** e);
    marks = marks.filter((v) => Math.log10(v) >= lo && Math.log10(v) <= hi);
    for (const v of marks) { g.line(X(v), top, X(v), top + size, theme.line); g.line(left, Y(v), left + size, Y(v), theme.line); g.text(left - 6, Y(v) + font * 0.35, show(v), font, theme.soft, { anchor: 'end' }); g.place([[X(v), top + size + font + 4, 'middle']], show(v), font, theme.soft); }
    g.line(left, top, left, top + size, theme.axis); g.line(left, top + size, left + size, top + size, theme.axis);
    g.text(left + size / 2, top + size + font * 2.8, 'First result', font, theme.soft, { anchor: 'middle' }); g.text(font, top + size / 2, 'Repeat', font, theme.soft, { anchor: 'middle', rotate: -90 });
    // A difference of t% of the pair's average is the same ratio everywhere, so the limits are straight lines.
    const t = c.tolerance / 100, k = (2 + t) / (2 - t), a = 10 ** lo, b = 10 ** hi;
    g.line(X(a), Y(a), X(b), Y(b), theme.ink, 1.2); g.line(X(a), Y(a * k), X(b / k), Y(b), stateColour(theme, 'bad'), 1.2, [5, 4]); g.line(X(a * k), Y(a), X(b), Y(b / k), stateColour(theme, 'bad'), 1.2, [5, 4]);
    for (const p of c.points) { const x = X(p.first), y = Y(p.n), r = 4.5; if (p.state === 'bad') g.poly([[x, y - r * 1.6], [x + r * 1.6, y], [x, y + r * 1.6], [x - r * 1.6, y]], stateColour(theme, 'bad')); else g.dot(x, y, p.state === 'low' ? 3 : r, p.state === 'low' ? theme.axis : stateColour(theme, 'ok'), theme.bg); g.hits.push({ point: p, x, y }); }
    return g;
  }
  const nearestPoint = (g, x, y, reach = 30) => g.hits.reduce((best, h) => { const away = Math.hypot(h.x - x, h.y - y); return away < reach && (!best || away < best.away) ? { point: h.point, away } : best; }, null)?.point || null;

  // ---- shapes to SVG ----
  function toSvg(g, label) {
    const NS = 'http://www.w3.org/2000/svg', make = (tag, o) => { const e = document.createElementNS(NS, tag); for (const k in o) if (o[k] !== undefined && o[k] !== null) e.setAttribute(k, o[k]); return e; };
    const svg = make('svg', { viewBox: `0 0 ${g.w} ${g.h}`, width: g.w, height: g.h, role: 'img', 'aria-label': label }), f = (n) => +n.toFixed(2), pts = (p) => p.map((q) => `${f(q[0])},${f(q[1])}`).join(' ');
    for (const i of g.items) {
      const dash = i.dash?.join(' ');
      if (i.t === 'line') svg.append(make('line', { x1: f(i.x1), y1: f(i.y1), x2: f(i.x2), y2: f(i.y2), stroke: i.colour, 'stroke-width': i.width, 'stroke-dasharray': dash }));
      else if (i.t === 'path') svg.append(make('polyline', { points: pts(i.points), fill: 'none', stroke: i.colour, 'stroke-width': i.width, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }));
      else if (i.t === 'poly') {
        const shape = make('polygon', { points: pts(i.points), fill: i.fill, 'fill-opacity': i.opacity });
        if (i.clip) { const c = make('clipPath', { id: 'mapclip' }), [x, y, width, height] = i.clip; c.append(make('rect', { x, y, width, height })); svg.append(c); shape.setAttribute('clip-path', 'url(#mapclip)'); }
        svg.append(shape);
      }
      else if (i.t === 'rect') svg.append(make('rect', { x: f(i.x), y: f(i.y), width: f(i.w), height: f(i.h), fill: i.fill, 'fill-opacity': i.opacity }));
      else if (i.t === 'dot') svg.append(make('circle', { cx: f(i.x), cy: f(i.y), r: i.r, fill: i.fill, stroke: i.stroke, 'stroke-width': 2 }));
      else { const e = make('text', { x: f(i.x), y: f(i.y), fill: i.colour, 'font-size': i.size, 'font-weight': i.bold ? 700 : undefined, 'text-anchor': i.anchor, transform: i.rotate ? `rotate(${i.rotate} ${f(i.x)} ${f(i.y)})` : undefined, ...(i.halo ? { stroke: i.halo, 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round' } : {}) }); e.textContent = i.s; svg.append(e); }
    }
    return svg;
  }
  // The handle nearest a point, and the depth on one hole nearest a point, for dragging the ore zone.
  const pickHandle = (g, x, y, reach = 24) => (g.handles || []).reduce((best, h) => { const away = Math.hypot(h.x - x, h.y - y); return away < reach && (!best || away < best.away) ? { ...h, away } : best; }, null);
  const depthOn = (g, hole, x, y) => pick({ hits: g.hits.filter((h) => h.hole === hole) }, x, y, Infinity)?.depth ?? null;
  // What lies under a point: the hole and depth, or null.
  function pick(g, x, y, reach = 30) {
    let best = null;
    for (const t of g.hits) {
      if (t.column) { const d = (y - t.top) / t.s; if (d >= 0 && d <= t.to) return { hole: t.hole, depth: d }; continue; }
      const dx = t.x2 - t.x1, dy = t.y2 - t.y1, k = Math.max(0, Math.min(1, ((x - t.x1) * dx + (y - t.y1) * dy) / (dx * dx + dy * dy || 1))), away = Math.hypot(x - t.x1 - k * dx, y - t.y1 - k * dy);
      if (away < reach && (!best || away < best.away)) best = { hole: t.hole, depth: t.from + k * (t.to - t.from), away };
    }
    return best;
  }

  const api = { THEMES, map, section, sectionExtent, log, controlChart, repeatChart, nearestPoint, stateColour, toSvg, pick, pickHandle, depthOn, rockColour, gradeLegend, gradeClass, show, metres, textWidth };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Draw = api;
})(globalThis);
