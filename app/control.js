// Control samples: standards (material with a known grade), blanks (material with almost none) and repeats
// (the same sample tested twice). They show whether the lab's results can be trusted. Pure logic, no page.
(function (root) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const Assay = node ? require('./check.js') : root.AssayCheck, Drill = node ? require('./drill.js') : root.Drill;
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim(), key = (s) => clean(s).toUpperCase();
  const squash = (s) => key(s).replace(/[^A-Z0-9]/g, '');
  const TO_PPM = { ppb: 0.001, ppm: 1, 'g/t': 1, 'kg/t': 1000, '%': 10000, 'oz/t': 34.2857 };
  const labelOf = (symbol, unit) => `${symbol}${unit ? ' ' + (['ppm', 'g/t'].includes(unit) ? (['Au', 'Ag', 'Pt', 'Pd'].includes(symbol) ? 'g/t' : 'ppm') : unit) : ''}`;
  const convert = (n, from, to) => (!from || !to || from === to ? n : (n * TO_PPM[from]) / TO_PPM[to]);
  const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = (a) => a.reduce((s, n) => s + n, 0) / (a.length || 1);

  // Starting limits. They are common choices, not laws, so the page lets the person change them.
  const LIMITS = { blank: 5, lab: 10, coarse: 20, field: 30, low: 10, share: 90 };
  const REPEATS = { lab: 'Lab repeats', coarse: 'Coarse duplicates', field: 'Field duplicates' };

  const word = (list) => new RegExp(`(^|[^a-z])(${list})(?![a-z])`, 'i');
  const BLANK = word('blank|blk|blanco|bk'), STANDARD = word('standard|std|crm|srm|oreas|geostats|cdn|gxr|estandar'), CERT = /[\s_-]+cert(ified)?$/i, MEASURED = /[\s_-]+meas(ured)?$/i, ORIGINAL = /[\s_-]+orig(inal)?$/i;
  const AGAIN = /^(dup(licate)?|rep(eat|licate)?|rpt|re|qc)[\s_:-]+(?=.*\d)|[\s_-]*\(?(dup(licate)?|rep(eat|licate)?|rpt)\)?$/i;
  // What a "type" column says.
  function kindOf(type) {
    const t = clean(type);
    if (!t) return null;
    if (/blank|blanco|^blk?$|^bk$/i.test(t)) return { kind: 'blank' };
    if (/dup|repeat|replicate|twin|^rep$|^f?d$|^[flcp]dup?$/i.test(t)) return { kind: 'repeat', sort: /coarse|crush|reject|^cdup?$/i.test(t) ? 'coarse' : /pulp|lab|check|fine|^[lp]dup?$|repeat|^rep$/i.test(t) ? 'lab' : 'field' };
    if (/standard|estandar|\bstd\b|^std|crm|srm|reference/i.test(t)) return { kind: 'standard' };
    return null;
  }

  // Collects every control sample from the lab files, the company's list of control samples and the certified values.
  function read(tables) {
    const usable = (role) => tables.filter((t) => t.role === role && !Drill.missingFields(t).length);
    const cell = (t, r, f) => (t.map[f] >= 0 ? clean(r?.[t.map[f]]) : ''), number = (t, s) => { const v = Assay.readValue(s, t.decimalComma); return v.kind === 'number' ? v.n : null; };
    const certified = [], listed = new Map(), names = new Map();
    for (const t of usable('certified')) t.rows.slice(t.header + 1).forEach((r) => {
      const value = number(t, cell(t, r, 'cvalue')), h = Assay.readHeader(cell(t, r, 'element')); if (value === null || !h || !cell(t, r, 'std')) return;
      const unit = h.unit || Assay.readHeader(`Au (${cell(t, r, 'cunit')})`)?.unit || null, sd = number(t, cell(t, r, 'csd'));
      certified.push({ name: cell(t, r, 'std'), symbol: h.symbol, unit, value, sd: sd > 0 ? sd : null }); names.set(squash(cell(t, r, 'std')), cell(t, r, 'std'));
    });

    // Every line that has results, in the order the files give them.
    const lines = [], byId = new Map(), keep = (line) => { lines.push(line); const k = key(line.id); byId.set(k, [...(byId.get(k) || []), line]); };
    for (const t of tables.filter((x) => x.role === 'lab')) {
      let lab = null; try { lab = Assay.inspect([{ name: t.sheet, rows: t.rows, decimalComma: t.decimalComma }]); } catch { /* reported under Check */ }
      for (const r of lab?.records || []) keep({ id: r.id, file: t.file, line: r.line, order: lines.length, cells: r.columns.map((c, i) => ({ symbol: c.symbol, unit: c.unit, name: c.name, limit: c.limit, col: i, v: Assay.readValue(clean(r.row[c.col]), r.decimalComma, c.limit) })) });
    }
    const labLines = lines.length;
    const ownResults = (t, r, line, id) => ({ id, file: t.file, line, order: lines.length, own: true, cells: Drill.resultColumns(t.rows, t.header, t.map).map((c, i) => ({ symbol: c.symbol, unit: c.unit, name: c.name, limit: c.limit, col: i, v: Assay.readValue(clean(r[c.col]), t.decimalComma, c.limit) })) });
    for (const t of usable('control')) t.rows.slice(t.header + 1).forEach((r, i) => {
      const id = cell(t, r, 'sample'); if (!id) return;
      const std = cell(t, r, 'std'), parent = cell(t, r, 'parent'), said = kindOf(cell(t, r, 'ctype')) || (BLANK.test(std) ? { kind: 'blank' } : parent ? { kind: 'repeat', sort: 'field' } : std ? { kind: 'standard' } : null);
      if (!said) return;
      listed.set(key(id), { ...said, name: said.kind === 'repeat' ? '' : names.get(squash(std)) || std, parent });
      if (!byId.has(key(id))) { const own = ownResults(t, r, t.header + 2 + i, id); if (own.cells.some((c) => c.v.n !== undefined)) keep(own); }
    });
    const none = { groups: [], certified, elements: [], total: 0 };
    // Some sample tables hold check samples too, at the depth of the sample beside them.
    const beside = new Map();
    for (const t of usable('assay')) {
      const seen = new Map();
      t.rows.slice(t.header + 1).forEach((r, i) => {
        const id = cell(t, r, 'sample'), at = ['hole', 'from', 'to'].map((f) => cell(t, r, f)).join('|'); if (!id || !cell(t, r, 'from')) return;
        const first = seen.get(at); if (!first) { seen.set(at, [t, r, t.header + 2 + i, id]); return; }
        if (key(first[3]) === key(id) || listed.has(key(id)) || byId.has(key(id))) return;
        const line = ownResults(t, r, t.header + 2 + i, id); keep(line); beside.set(line, ownResults(...first));
      });
    }
    if (!lines.length) return none;
    // The sample table gives the first result of a repeated sample when the lab file does not hold it.
    const inTable = new Map();
    if (listed.size) for (const t of usable('assay')) if (t.map.sample >= 0) t.rows.slice(t.header + 1).forEach((r, i) => { const id = clean(r?.[t.map.sample]); if (id && !inTable.has(key(id))) inTable.set(key(id), [t, r, t.header + 2 + i, id]); });
    const original = (id) => (byId.get(key(id) + ' ORIG') || byId.get(key(id)))?.[0] || (inTable.has(key(id)) ? ownResults(...inTable.get(key(id))) : null);

    const known = [...names].sort((a, b) => b[0].length - a[0].length), firstCert = new Map();
    // Two results for the same rock agree on most elements. A standard placed beside it does not.
    const alike = (a, b, within) => { let same = 0, all = 0; for (const c of a.cells) { const d = b.cells.find((x) => x.col === c.col); if (c.v.kind !== 'number' || d?.v.kind !== 'number' || !(c.v.n > 0) || !(d.v.n > 0) || Math.max(c.v.n, d.v.n) < 10 * (floorOf.get(c.col) || 0)) continue; all++; if (Math.abs(c.v.n - d.v.n) <= within * Math.max(c.v.n, d.v.n)) same++; } return all ? same / all : 0; };
    const floorOf = new Map(); for (const l of beside.keys()) for (const c of l.cells) if (c.v.kind === 'below' && c.v.n > 0) floorOf.set(c.col, c.v.n);
    const unnamed = [];
    function classify(line) {
      const said = listed.get(key(line.id)); if (said) return { ...said, from: said.parent && original(said.parent) };
      const next = beside.get(line);
      if (next) {
        const stem = key(line.id).replace(/[\s_-]*(DUP(LICATE)?|REP(EAT)?|[A-B])$/, '');
        if (stem === key(next.id) || alike(line, next, 0.3) >= 0.6) return { kind: 'repeat', sort: 'field', from: next };
        if (!STANDARD.test(line.id) && !BLANK.test(line.id) && !names.size) {
          // A standard without a name: put together the ones whose results look the same.
          let g = unnamed.find((u) => alike(line, u.line, 0.25) >= 0.6); if (!g) unnamed.push(g = { line, name: `Unnamed standard ${unnamed.length + 1}` });
          return { kind: 'standard', name: g.name, unnamed: true };
        }
      }
      const id = line.id;
      if (CERT.test(id)) { for (const c of line.cells) if (c.v.kind === 'number') firstCert.set(`${squash(id.replace(CERT, ''))}|${c.symbol}|${c.unit}`, c.v.n); return null; }
      if (MEASURED.test(id)) return BLANK.test(id) ? { kind: 'blank', name: 'Blank' } : { kind: 'standard', name: id.replace(MEASURED, '') };
      const same = byId.get(key(id)), base = clean(id.replace(AGAIN, '')), first = base && base !== id ? original(base) : null;
      if (first && first !== line) return { kind: 'repeat', sort: 'lab', from: first };
      const match = known.find(([k]) => squash(id) === k || (k.length > 2 && squash(id).startsWith(k)) || (k.length > 2 && squash(id).endsWith(k))); if (match) return { kind: 'standard', name: match[1] };
      if (BLANK.test(id)) return { kind: 'blank', name: 'Blank' };
      if (STANDARD.test(id)) return { kind: 'standard', name: id };
      // The same sample again in one file, in the same columns, is the lab testing it twice.
      const before = same[0] !== line && same.find((l) => l.file === line.file && l.line < line.line);
      return before ? { kind: 'repeat', sort: 'lab', from: before } : null;
    }
    const controls = lines.map((line) => ({ line, c: classify(line) })).filter((x) => x.c);
    // Standards numbered one by one, such as "STD HIGH 1" to "STD HIGH 30", are one standard.
    const stems = new Map(), stem = (s) => /^(.*\D)[\s_-]*(\d+)$/.exec(s);
    for (const { c } of controls) if (c.kind === 'standard' && !c.unnamed && !names.has(squash(c.name))) { const m = stem(c.name); if (m) { const k = squash(m[1]); stems.set(k, [...(stems.get(k) || []), +m[2]]); } }
    for (const { c } of controls) if (c.kind === 'standard' && !c.unnamed && !names.has(squash(c.name))) {
      const m = stem(c.name), ns = m && stems.get(squash(m[1]));
      if (ns && ns.length >= 4 && new Set(ns).size === ns.length && Math.max(...ns) - Math.min(...ns) < ns.length * 1.5) c.name = m[1].replace(/[\s_-]+$/, '');
    }
    const isControl = new Set(controls.map((x) => x.line));

    // The lab's lower limit for each element, taken from the "<" results or from a limit row.
    const lows = new Map();
    for (const l of lines) for (const c of l.cells) { const k = `${c.symbol}|${c.unit}`, n = c.v.kind === 'below' && c.v.n > 0 ? c.v.n : c.limit; if (n > 0) lows.set(k, [...(lows.get(k) || []), n]); }
    const floor = (c) => { const a = lows.get(`${c.symbol}|${c.unit}`); return a ? median(a) : null; };
    const valueOf = (c) => (c.v.kind === 'below' ? (c.v.n || 0) / 2 : c.v.n);

    const groups = new Map();
    for (const { line, c } of controls) {
      const twice = (x) => line.cells.filter((y) => y.symbol === x.symbol && y.unit === x.unit).length > 1;
      for (const x of line.cells) {
        if (!['number', 'below'].includes(x.v.kind) || valueOf(x) === undefined) continue;
        const point = { id: line.id, file: line.file, line: line.line, order: line.order, own: !!line.own, n: valueOf(x), step: x.v.step || 0, text: x.v.text, below: x.v.kind === 'below' };
        if (c.kind === 'repeat') {
          const y = c.from?.cells.find((y) => y.symbol === x.symbol && (y.unit === x.unit || (y.unit && x.unit)) && (y.name === x.name || c.from.cells.filter((z) => z.symbol === x.symbol).length === 1));
          if (!y || !['number', 'below'].includes(y.v.kind) || valueOf(y) === undefined) continue;
          Object.assign(point, { first: convert(valueOf(y), y.unit, x.unit), firstText: y.v.text, parent: c.from.id });
        }
        const name = c.kind === 'repeat' ? REPEATS[c.sort] : c.name || (c.kind === 'blank' ? 'Blank' : 'Standard'), extra = twice(x) ? ` (${x.name})` : '', k = [c.kind, squash(name), x.symbol, x.unit, extra].join('|');
        const g = groups.get(k) || { key: k, kind: c.kind, sort: c.sort, name, symbol: x.symbol, unit: x.unit, label: labelOf(x.symbol, x.unit) + extra, floor: floor(x), points: [] };
        g.points.push(point); groups.set(k, g);
      }
    }
    const list = [...groups.values()];
    // Labs often round to coarse steps, such as 10 ppm. The smallest gap between any two results of a test shows the step.
    const seenValues = new Map(); for (const g of list) { const k = g.label; seenValues.set(k, (seenValues.get(k) || new Set())); for (const p of g.points) if (!p.below) { seenValues.get(k).add(p.n); if (p.first) seenValues.get(k).add(p.first); } }
    for (const g of list) { const v = [...seenValues.get(g.label)].sort((x, y) => x - y); g.grain = v.length > 5 ? v.slice(1).reduce((m, n, i) => Math.min(m, n - v[i]), Infinity) : 0; }
    for (const g of list) if (g.kind === 'standard') {
      const c = certified.find((v) => squash(v.name) === squash(g.name) && v.symbol === g.symbol), m = firstCert.get(`${squash(g.name)}|${g.symbol}|${g.unit}`);
      g.given = c ? { value: convert(c.value, c.unit, g.unit), sd: c.sd && convert(c.sd, c.unit, g.unit) } : m !== undefined ? { value: m, sd: null } : null;
    }
    const rank = { standard: 0, blank: 1, repeat: 2 };
    list.sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name, 'en', { numeric: true }));
    return { groups: list, certified, lines: lines.slice(0, labLines), isControl, total: controls.length, elements: [...new Set(list.map((g) => g.label))] };
  }

  // Judges every control sample. given: { [group key]: { value, sd } } typed by the person; limits as in LIMITS.
  function judge(control, given = {}, limits = {}) {
    const L = { ...LIMITS, ...limits }, groups = control.groups.map((g) => ({ ...g, points: g.points.map((p) => ({ ...p, state: 'ok' })) }));
    for (const g of groups) if (g.kind === 'standard') {
      const ns = g.points.map((p) => p.n), mid = median(ns), own = Math.max(1.4826 * median(ns.map((n) => Math.abs(n - mid))), mid * 0.01, median(g.points.map((p) => p.step)) / 2);
      const typed = given[g.key], known = typed?.value > 0 ? typed : g.given;
      g.expected = known ? known.value : g.points.length >= 6 ? mid : null; g.known = !!known; g.sd = (known && known.sd) || (g.points.length >= 6 ? own : null); g.sdKnown = !!(known && known.sd);
      
      if (g.expected === null || !g.sd) { g.points.forEach((p) => { p.state = 'unknown'; }); continue; }
      const far = g.sdKnown ? 3 : 5, slack = (p) => (p.step > g.sd ? p.step / 2 : 0) + (g.sdKnown ? 0 : 2 * (g.floor || 0) + g.grain);
      for (const p of g.points) { p.z = (p.n - g.expected) / g.sd; if (Math.abs(p.n - g.expected) - slack(p) > far * g.sd) p.state = 'bad'; }
      // Two out of three in a row beyond two standard deviations, on the same side.
      if (g.sdKnown) g.points.forEach((p, i) => { for (const q of g.points.slice(i + 1, i + 3)) if (p.file === q.file && p.state !== 'bad' && q.state !== 'bad' && Math.abs(p.z) > 2 && Math.abs(q.z) > 2 && p.z * q.z > 0 && !slack(p)) p.state = q.state = 'watch'; });
      // Nine in a row on one side: the lab reads a little high or low all the time.
      if (known) { let n = 0, side = 0; for (const p of g.points) { const s = Math.sign(p.n - g.expected); n = s && s === side ? n + 1 : 1; side = s; if (n >= 9 && s) g.drift = s > 0 ? 'high' : 'low'; } }
    } else if (g.kind === 'blank') {
      g.limit = given[g.key]?.limit > 0 ? given[g.key].limit : g.floor ? g.floor * L.blank : null;
      for (const p of g.points) p.state = g.limit === null ? 'unknown' : p.n > g.limit * (1 + 1e-9) ? 'bad' : 'ok';
    } else {
      g.tolerance = L[g.sort];
      for (const p of g.points) { const m = (p.first + p.n) / 2; p.difference = m ? (Math.abs(p.first - p.n) / m) * 100 : 0; p.state = g.floor && m < g.floor * L.low ? 'low' : p.difference > g.tolerance + 1e-9 ? 'bad' : 'ok'; }
      g.judged = g.points.filter((p) => p.state !== 'low').length; g.within = g.points.filter((p) => p.state === 'ok').length; g.share = g.judged ? (100 * g.within) / g.judged : null;
    }
    // A swapped sample says nothing about how well the lab reads this standard, so it is left out of the average.
    const looksLike = (g, p) => (p.state !== 'bad' ? null : groups.find((o) => o.kind === 'standard' && o !== g && o.known && o.symbol === g.symbol && o.unit === g.unit && o.sd && Math.abs(p.n - o.expected) <= 3 * o.sd) || groups.find((o) => o.kind === 'blank' && o.symbol === g.symbol && o.unit === g.unit && o.limit && p.n <= o.limit && g.expected > o.limit * 2) || null);
    for (const g of groups) if (g.kind === 'standard') {
      for (const p of g.points) p.swap = looksLike(g, p);
      const rest = g.points.filter((p) => !p.swap); g.trimmed = rest.length > 0 && rest.length < g.points.length; g.average = mean((g.trimmed ? rest : g.points).map((p) => p.n)); g.bias = g.expected ? ((g.average - g.expected) / g.expected) * 100 : null;
    }
    for (const g of groups) g.bad = g.points.filter((p) => p.state === 'bad').length;

    // One finding for each control sample, whatever number of elements it fails on.
    const byLine = new Map(), findings = [], fmt = (n) => String(+n.toPrecision(3));
    for (const g of groups) if (g.kind !== 'repeat') for (const p of g.points) if (p.state === 'bad' || p.state === 'watch') { const k = `${p.file}|${p.line}`; byLine.set(k, [...(byLine.get(k) || []), { g, p }]); }
    for (const hits of byLine.values()) {
      hits.sort((a, b) => (a.p.state === 'bad' ? 0 : 1) - (b.p.state === 'bad' ? 0 : 1));
      const { g, p } = hits[0], serious = hits.some((h) => h.p.state === 'bad' && (h.g.kind === 'blank' || h.g.sdKnown));
      let cause;
      if (g.kind === 'blank') {
        const before = !p.own && control.lines[p.order - 1], c = before && before.file === p.file && before.cells.find((x) => x.symbol === g.symbol && x.unit === g.unit);
        cause = c?.v.kind === 'number' && c.v.n > p.n * 2 && c.v.n > g.limit ? `The sample just before it, ${before.id}, is rich (${c.v.text}). Some of it may have been carried over into the blank.` : 'A blank should hold almost nothing. The lab may have contaminated it, or it was swapped with another sample.';
      } else {
        cause = p.swap?.kind === 'standard' ? `The result fits ${p.swap.name} instead, so the two were probably swapped.` : p.swap ? 'The result looks like a blank, so the two were probably swapped.' : p.state === 'watch' ? `It is close to another one that is also too ${p.z > 0 ? 'high' : 'low'}, so the lab may have drifted.` : g.known ? 'Ask the lab to test the samples around it again.' : 'No certified value was given, so it was compared with the other results of the same standard.';
      }
      // Samples between the good results of the same control on either side depend on this one.
      const good = g.points.filter((q) => q.file === p.file && q.state === 'ok').map((q) => q.order), from = Math.max(-1, ...good.filter((o) => o < p.order)), to = Math.min(Infinity, ...good.filter((o) => o > p.order));
      const around = p.own ? [] : control.lines.filter((l) => l.file === p.file && l.order > from && l.order < to && !control.isControl.has(l));
      findings.push({ level: serious ? 3 : 2, kind: g.kind, sample: p.id, name: g.name, file: p.file, line: p.line, order: p.order,
        what: `${g.kind === 'blank' ? 'Blank' : g.name}: ${hits.slice(0, 4).map((h) => `${h.g.label} is ${h.p.text}, ${h.g.kind === 'blank' ? `limit ${fmt(h.g.limit)}` : `expected about ${fmt(h.g.expected)}`}`).join('; ')}${hits.length > 4 ? `; and ${hits.length - 4} more` : ''}.`,
        cause, around: around.length ? `${around.length} ${around.length === 1 ? 'sample' : 'samples'} around it, ${around[0].id}${around.length > 1 ? ` to ${around[around.length - 1].id}` : ''}` : '' });
    }
    findings.sort((a, b) => b.level - a.level || a.order - b.order);
    for (const g of groups) {
      if (g.kind === 'repeat' && g.judged >= 10 && g.share < L.share) findings.push({ level: 2, kind: 'repeat', sample: g.name, name: g.name, file: g.points[0].file, line: null, what: `${g.label}: only ${Math.round(g.share)}% of the pairs agree within ${g.tolerance}%. The aim is ${L.share}%.`, cause: g.sort === 'field' ? 'The metal may be uneven in the rock, or the samples are too small.' : 'The lab does not get the same answer twice often enough.', around: '' });
      if (g.drift && Math.abs(g.bias) >= 2) findings.push({ level: 2, kind: 'standard', sample: g.name, name: g.name, file: g.points[0].file, line: null, what: `${g.label}: at least nine in a row are too ${g.drift}. The average is ${Math.abs(g.bias).toFixed(1)}% ${g.bias > 0 ? 'above' : 'below'} the certified value.`, cause: `The lab seems to read a little ${g.drift}. Ask the lab about it.`, around: '' });
    }
    return { groups, findings, limits: L, total: control.total };
  }

  // One plain sentence for a chart.
  function verdict(g) {
    const n = g.points.length, s = (k) => (k === 1 ? '' : 's');
    if (g.kind === 'standard') {
      if (g.expected === null) return `${n} result${s(n)}. Give the certified value below to judge ${n === 1 ? 'it' : 'them'}.`;
      const watch = g.points.filter((p) => p.state === 'watch').length;
      return `${n - g.bad} of ${n} within limits.${watch ? ` ${watch} of them are near the edge, close together.` : ''} ${g.known ? `${g.trimmed ? 'Leaving out the swapped one, the average is' : 'The average is'} ${Math.abs(g.bias) < 0.05 ? 'equal to' : `${Math.abs(g.bias).toFixed(1)}% ${g.bias > 0 ? 'above' : 'below'}`} the certified value.` : 'No certified value was given, so this only shows results that differ from the rest.'}`;
    }
    if (g.kind === 'blank') return g.limit === null ? `${n} result${s(n)}. The lab's lower limit is not in the files, so set a limit below.` : `${n - g.bad} of ${n} clean.`;
    const low = n - g.judged, rest = low ? ` ${low} more ${low === 1 ? 'is' : 'are'} too low to judge.` : '';
    return g.judged ? `${g.within} of ${g.judged} pairs agree within ${g.tolerance}%.${rest}` : `All ${n} pairs are too low to judge.`;
  }
  const api = { read, judge, verdict, LIMITS, REPEATS };
  if (node) module.exports = api; else root.Control = api;
})(globalThis);
