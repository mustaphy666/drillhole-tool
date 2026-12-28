// The page: keeps the files and settings, and redraws when either changes.
{
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const count = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const { show, metres } = Draw;
const TABS = ['sections', 'logs', 'check', 'estimate', 'report', 'files'], LEVELS = { 3: 'Fix first', 2: 'Check', 1: 'Minor' };
let tables = [], isSample = true, model = null, plan = null, found = [], shownAll = false, zoom = 1, picked = null, run = 0;
let set = { tab: 'sections', sec: null, hole: '', el: '', cut: {}, azi: null, wid: null, minLength: null, maxWaste: null, est: {}, zone: {}, zoneHole: '', cert: {}, limits: {}, cel: '', unit: null, project: '', place: '', author: '', logs: true, withEst: true };

const element = () => model?.elements.find((e) => e.label === set.el) || (model ? Drill.mainElement(model) : null);
const cutoff = () => { const e = element(); return e ? set.cut[e.label] ?? Drill.startCutoff(model, e) : 0; };
const azimuth = () => set.azi ?? Drill.sectionDirection(model), width = () => set.wid ?? plan.width;
const minLength = () => set.minLength ?? (model.unit === 'ft' ? 5 : 1), maxWaste = () => set.maxWaste ?? (model.unit === 'ft' ? 10 : 2);
const theme = () => { const t = document.documentElement.dataset.theme; return Draw.THEMES[t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light']; };
const holeNow = () => model.holes.find((h) => h.id === set.hole) || model.holes[0];
const options = (select, list, value) => { select.replaceChildren(...list.map(([v, t]) => { const o = el('option', t); o.value = v; return o; })); select.value = value; };
const num = (s) => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const message = (t) => { $('msg').textContent = t || ''; $('msg').hidden = !t; };

// ---- files ----
async function readFiles(list) {
  const out = [], errors = [];
  for (const { name, bytes } of list) {
    if (!bytes.length) { errors.push(`${name} is empty.`); continue; }
    if (notText(bytes)) { errors.push(`${name} is not a CSV or Excel file.`); continue; }
    const before = out.length;
    try { for (const s of await AssayRead.readFile(bytes, name)) if (s.rows.some((r) => r?.some((c) => String(c).trim()))) out.push({ file: name, sheet: s.name || null, rows: Array.from(s.rows, (r) => r || []), decimalComma: !!s.decimalComma, ...Drill.recognise({ ...s, rows: Array.from(s.rows, (r) => r || []) }) }); }
    catch (e) { errors.push(e.message.includes(name) ? e.message : `${name}: ${e.message}`); continue; }
    if (out.length === before) errors.push(`${name} has nothing in it.`);
  }
  return { out, errors };
}
// Pictures and other files that are neither text nor Excel hold control characters near the start.
const notText = (b) => { const starts = (...s) => s.every((v, i) => b[i] === v); return !(starts(0x50, 0x4b) || starts(0xd0, 0xcf) || starts(0x09) || starts(0xff, 0xfe) || starts(0xfe, 0xff) || starts(0x25, 0x50, 0x44, 0x46)) && b.subarray(0, 1000).some((v) => (v > 0 && v < 9) || (v > 13 && v < 26)); };
async function useSample() {
  const mine = ++run, { out } = await readFiles(Object.entries(SampleProject).map(([name, text]) => ({ name, bytes: new TextEncoder().encode(text) })));
  if (mine !== run) return;
  tables = out; isSample = true; fresh(); set.project = 'Sample gold project'; set.place = ''; message(''); rebuild();
}
const fresh = () => Object.assign(set, { sec: null, hole: '', el: '', cut: {}, azi: null, wid: null, minLength: null, maxWaste: null, est: {}, zone: {}, zoneHole: '', cert: {}, limits: {}, cel: '', unit: null });
async function addFiles(files) {
  if (!files.length) return;
  const mine = ++run; message('Reading your files…');
  await new Promise((r) => setTimeout(r, 30));
  const loaded = []; for (const f of files) loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  const { out, errors } = await readFiles(loaded);
  if (mine !== run) return;
  if (out.length) {
    if (isSample) { tables = []; isSample = false; fresh(); set.project = set.place = ''; }
    // A file with the same name replaces the earlier one, so a corrected file can simply be added again.
    const names = new Set(out.map((t) => t.file)); tables = [...tables.filter((t) => !names.has(t.file)), ...out];
    rebuild();
  }
  message(errors.join(' '));
  (errors.length ? $('msg') : $('ready')).scrollIntoView({ block: 'nearest' });
}
// After files are added: what the tool has, what is missing, and what that means.
function drawReady() {
  $('ready').hidden = isSample || !tables.length; if ($('ready').hidden) return;
  const has = (role) => tables.some((t) => t.role === role && !Drill.missingFields(t).length), rows = [], line = (ok, name, text) => rows.push([ok, name, text]);
  const samples = model.holes.reduce((s, h) => s + h.assays.length, 0), rocks = model.holes.reduce((s, h) => s + h.liths.length, 0), e = element(), placed = model.holes.filter((h) => h.placed).length;
  const none = 'The file was added, but none of its lines could be used. Look under Check, and at the columns chosen below.', directed = model.holes.some((h) => h.az !== undefined && h.az !== null && h.dip !== null);
  line(placed > 0, 'Hole locations', placed ? count(placed, 'hole') : has('collar') ? none : 'Missing. The map, sections and estimate need them.');
  line(has('survey') || directed, 'Hole directions', has('survey') ? 'Added' : directed ? 'Taken from the location file, so holes are drawn straight.' : 'Missing. Holes are drawn straight down, which is wrong if they were drilled at an angle.');
  line(samples > 0 && !!e?.unit, 'Sample results', !samples ? (has('assay') ? none : 'Missing. There are no grades, intersections or estimate without them.') : !e ? `${count(samples, 'sample')}, but no column with results was recognised.` : count(samples, 'sample') + (e.unit ? '' : `. The unit of ${e.label} is not given. Choose it in the file below.`));
  line(rocks > 0, 'Rock types', rocks ? count(rocks, 'interval') : has('litho') ? none : 'Not added (optional).');
  line(has('lab'), "Lab's original results", has('lab') ? 'Added' : 'Not added (optional).');
  const short = tables.filter((t) => Drill.missingFields(t).length); for (const t of short) line(false, 'Needs a column', `${t.file} is not used yet. Choose the ${Drill.missingFields(t).map((f) => Drill.FIELDS[f][0].toLowerCase().replace(' id', ' ID')).join(' and ')} column in it below.`);
  const lost = tables.filter((t) => t.role === 'none');
  if (lost.length) line(false, 'Not recognised', `${lost.map((t) => t.file).join(', ')}. Open the file below and choose what it holds. If its first line has no column names, add them in the file and choose it again.`);
  $('readylist').replaceChildren(...rows.map(([ok, name, text]) => { const r = el('tr'); r.append(el('td', ok ? '✓' : /optional/.test(text) ? '–' : '!', ok ? '' : 'miss'), el('td', name), el('td', text)); return r; }));
  const links = [], go = (tab, text) => { const a = el('a', text); a.href = '#' + tab; links.push(a); }; if (placed) go('sections', 'See the sections'); else if (samples) go('logs', 'See the logs');
  const first = model.findings.filter((f) => f.level === 3).length; if (model.findings.length) go('check', first ? `See ${count(first, 'thing')} to fix first` : `See ${count(model.findings.length, 'thing')} to check`); $('readygo').replaceChildren(...links);
}
function drawFiles() {
  $('sample').hidden = isSample; $('unit').value = model.unit; drawReady();
  $('tables').replaceChildren(el('h3', isSample ? 'Files in the made-up sample project' : 'Your files'), ...tables.map((t, i) => {
    const box = el('details'), role = Drill.ROLES[t.role], missing = Drill.missingFields(t), title = t.sheet ? `${t.file}, sheet ${t.sheet}` : t.file;
    box.open = t.open ?? (missing.length > 0); box.ontoggle = () => { t.open = box.open; };
    box.append(el('summary', `${title}: ${role.name}${missing.length ? ', needs a column' : ''}`));
    const fields = el('div', undefined, 'fields'), pickOne = (id, name, list, value, change) => { const l = el('label', name), s = el('select'); s.id = id; options(s, list, value); s.onchange = () => { t.open = true; change(s.value); rebuild(); $(id)?.focus(); }; l.append(s); fields.append(l); };
    pickOne(`role${i}`, 'What it holds', Object.entries(Drill.ROLES).map(([k, r]) => [k, r.name]), t.role, (v) => { t.role = v; });
    if (role.needs.length) {
      pickOne(`head${i}`, 'Line with the column names', t.rows.slice(0, 60).map((r, k) => [k, `Line ${k + 1}: ${r.filter(Boolean).slice(0, 4).join(', ').slice(0, 45)}`]), t.header, (v) => { t.header = +v; t.map = Drill.mapColumns(t.rows[t.header]); });
      const cols = (t.rows[t.header] || []).map((c, k) => [k, `${String(c).trim() || `Column ${k + 1}`}${t.rows[t.header + 1]?.[k] ? ` (${String(t.rows[t.header + 1][k]).slice(0, 18)})` : ''}`]);
      for (const f of [...role.needs, ...role.may]) pickOne(`f${i}${f}`, Drill.FIELDS[f][0] + (role.needs.includes(f) ? '' : ' (optional)'), [[-1, 'Not in this file'], ...cols], t.map[f] ?? -1, (v) => { t.map = { ...t.map, [f]: +v }; });
    }
    if (t.role === 'assay' && t.noUnit) pickOne(`unit${i}`, 'Unit of results that give none', [['', 'Not known'], ...['ppm', 'g/t', '%', 'ppb'].map((u) => [u, u])], t.resultUnit || '', (v) => { t.resultUnit = v || null; });
    box.append(fields);
    const drop = el('button', 'Remove this file'); drop.type = 'button'; drop.onclick = () => { tables.splice(i, 1); rebuild(); }; if (!isSample) box.append(drop);
    return box;
  }));
}

// ---- calculate, then draw ----
function rebuild() {
  try { model = Drill.build(tables, { unit: set.unit }); } catch (e) { model = Drill.build([]); message('These files could not be worked out. Check what each one holds under Files.'); console.error(e); }
  try { model.controls = Control.read(tables); } catch (e) { model.controls = null; console.error(e); }
  picked = null; shownAll = false; settle();
}
function settle() {
  plan = Drill.sections(model, azimuth());
  // Scattered projects open on the section with the most holes, because the first one is often nearly empty.
  if (set.sec === null && plan.list.length) set.sec = plan.even ? plan.list.reduce((best, v, i) => (v.holes.length > plan.list[best].holes.length ? i : best), 0) : 0;
  if (plan.list.length) set.sec = Math.max(0, Math.min(set.sec, plan.list.length - 1));
  const e = element(); set.el = e?.label || '';
  model.control = model.controls?.total ? Control.judge(model.controls, set.cert, set.limits) : null;
  found = e ? Drill.intersections(model, e, { cutoff: cutoff(), minLength: minLength(), maxWaste: maxWaste() }) : [];
  if (model.holes.length && !model.holes.some((h) => h.id === set.hole)) set.hole = (found[0]?.hole || model.holes[0]).id;
  render(); remember();
}
const fill = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
function render() {
  const depth = model.holes.reduce((s, h) => s + h.depth, 0), problems = model.findings.length + (model.lab?.findings.length || 0) + (model.control?.findings.length || 0);
  $('title').textContent = set.project || 'Geomodel drillhole tool';
  $('about').textContent = (isSample ? 'Made-up sample. ' : '') + (model.holes.length ? `${count(model.holes.length, 'hole')}, ${Math.round(depth).toLocaleString('en')} ${model.unit} drilled, ${count(model.holes.reduce((s, h) => s + h.assays.length, 0), 'sample')}.` : 'No holes loaded yet.') + (isSample ? ' Add your own under Files.' : '');
  for (const u of document.querySelectorAll('.u')) u.textContent = model.unit;
  $('tabcheck').textContent = problems ? `Check (${problems})` : 'Check';
  for (const a of document.querySelectorAll('nav a')) a.hash === '#' + set.tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  for (const s of document.querySelectorAll('[data-tab]')) s.hidden = s.dataset.tab !== set.tab;
  ({ sections: drawSections, logs: drawLogs, check: drawCheck, estimate: drawEstimate, report: drawReport, files: drawFiles })[set.tab]();
}
const sectionNow = () => ({ ...plan.list[set.sec], azimuth: azimuth(), width: width() });
const legend = (box, title, list) => box.replaceChildren(...(list.length ? [el('b', title)] : []), ...list.map((i) => { const s = el('span'), c = el('i'); c.style.background = i.colour; s.append(c, i.text); return s; }));
const rockList = (t) => [...model.rocks.slice(0, t.rocks.length).map((r) => ({ colour: Draw.rockColour(model, r.key, t), text: r.name })), ...(model.rocks.length > t.rocks.length ? [{ colour: t.other, text: 'Other' }] : [])];
function describe(hole, d) {
  const rock = hole.liths.find((l) => l.from <= d && l.to >= d)?.rock, a = hole.assays.find((x) => x.from <= d && x.to >= d);
  const values = a ? model.elements.slice(0, 4).map((e) => { const v = a.values.get(e); return v && `${e.label} ${v.text || show(v.n)}`; }).filter(Boolean).join(', ') : '';
  return `${hole.id}, ${a ? `${metres(a.from)} to ${metres(a.to)}` : metres(d)} ${model.unit}: ${rock || 'no rock type'}. ${values || 'No result'}.` + (a && element() && Drill.inDoubt(model, a, element()) ? ' Does not match the lab.' : '');
}
// Tapping or pointing at a drawing reads out what is there.
function listen(box, g, act) {
  const svg = box.querySelector('svg'), at = (e) => { const r = svg.getBoundingClientRect(); return Draw.pick(g, ((e.clientX - r.left) * g.w) / r.width, ((e.clientY - r.top) * g.h) / r.height); };
  svg.onclick = (e) => { const p = at(e); if (p) act(p, true); };
  svg.onpointermove = (e) => { if (e.pointerType === 'mouse') { const p = at(e); if (p) act(p, false); } };
}
function drawSections() {
  const t = theme(), e = element(), ready = plan.list.length > 0;
  options($('sec'), sectionNames(), set.sec);
  $('secprev').disabled = set.sec <= 0; $('secnext').disabled = set.sec >= plan.list.length - 1;
  options($('el'), model.elements.map((x) => [x.label, x.label]), set.el); $('el').disabled = $('cut').disabled = !e; fill('cut', e ? +cutoff().toPrecision(6) : '');
  if (ready) { fill('azi', azimuth()); fill('wid', width()); } fill('minlen', minLength()); fill('waste', maxWaste());
  $('zoomout').disabled = zoom <= 1; $('zoomin').disabled = zoom >= 4 || !ready;
  legend($('rocks'), 'Rock type', ready ? rockList(t) : []); legend($('grades'), e?.label, e && ready ? Draw.gradeLegend(e, cutoff(), t) : []);
  $('seclog').hidden = !picked; $('mapnote').hidden = !ready;
  if (!ready) { $('secdraw').replaceChildren(el('p', model.holes.length ? 'There is no usable hole location file, so the map and sections cannot be drawn. The logs and intersections still work.' : 'Add your drilling files under Files to see sections here.')); $('mapdraw').replaceChildren(); $('secread').textContent = ''; return; }
  const box = $('secdraw'), g = Draw.section(model, { width: Math.max(300, box.clientWidth) * zoom, maxHeight: 660 * zoom, theme: t, plan, section: sectionNow(), element: e, cutoff: cutoff(), found, font: 13 });
  $('secread').textContent = picked ? describe(picked.hole, picked.depth) : 'Tap a hole to read its rock and results at that depth. Zoom in to see more labels.';
  if (!g) box.replaceChildren(el('p', 'No holes pass through this section. Make it wider below.'));
  else { box.replaceChildren(Draw.toSvg(g, `Cross-section looking ${Drill.compassName(azimuth() - 90)} through ${g.holes.map((h) => h.id).join(', ')}`)); listen(box, g, (p) => { picked = p; $('secread').textContent = describe(p.hole, p.depth); $('seclog').hidden = false; }); }
  const m = Draw.map(model, { width: Math.max(280, $('mapdraw').clientWidth), maxHeight: 560, theme: t, plan, section: sectionNow(), font: 13 });
  $('mapdraw').replaceChildren(Draw.toSvg(m, 'Map of the holes')); listen($('mapdraw'), m, (p, tapped) => { if (tapped) openLog(p.hole); });
}
const openLog = (hole) => { set.hole = hole.id; location.hash = '#logs'; };
function drawLogs() {
  const list = model.holes, e = element(); $('logread').parentElement.hidden = !list.length;
  options($('hole'), list.map((h) => [h.id, h.id]), set.hole);
  if (!list.length) { $('holeabout').textContent = 'Add your drilling files under Files to see logs here.'; $('logdraw').replaceChildren(); $('lognote').textContent = ''; $('samples').replaceChildren(); $('holeprev').disabled = $('holenext').disabled = true; return; }
  const hole = holeNow(), at = list.indexOf(hole), v = hole.surveys[0]; $('holeprev').disabled = at <= 0; $('holenext').disabled = at >= list.length - 1;
  $('holeabout').textContent = `${metres(hole.depth)} ${model.unit} deep.` + (hole.placed ? ` Starts at ${hole.e.toFixed(1)} E, ${hole.n.toFixed(1)} N, ${hole.z.toFixed(1)} ${model.unit} elevation, azimuth ${metres(v.az)}°, dip ${metres(v.dip)}°.` : ' Its location is not known.');
  $('logread').textContent = 'Tap the log to read the rock and results at that depth.';
  const box = $('logdraw'), w = Math.max(300, Math.min(900, box.clientWidth)), els = [e, ...model.elements.filter((x) => x !== e)].filter(Boolean).slice(0, w > 560 ? 3 : 1);
  const g = Draw.log(model, { hole, width: w, theme: theme(), elements: els, cutoff: cutoff(), found, font: 13 });
  box.replaceChildren(Draw.toSvg(g, `Log of ${hole.id}`)); listen(box, g, (p) => { $('logread').textContent = describe(p.hole, p.depth); });
  $('lognote').textContent = e ? `The dashed line is the ${show(cutoff())} ${e.label} cut-off. Black bars mark the intersections.` : '';
  const table = el('table'), row = (cells, tag) => { const r = el('tr'); r.append(...cells.map((c, i) => el(tag, c, i === 2 ? '' : 'n'))); return r; };
  table.append(row(['From', 'To', 'Sample', ...model.elements.map((x) => x.label)], 'th'), ...hole.assays.map((a) => row([metres(a.from), metres(a.to), a.sample, ...model.elements.map((x) => { const y = a.values.get(x); return y ? y.text || show(y.n) : ''; })], 'td')));
  $('samples').replaceChildren(table);
}
function item(level, where, line, what, did) { const li = el('li'), a = el('div'), b = el('p', what); a.append(el('span', LEVELS[level], 'p' + level), el('br'), el('strong', where)); li.append(a, b, el('p', did)); if (line) b.append(el('br'), el('small', line)); return li; }
function drawCheck() {
  const lab = model.lab, all = [...model.findings, ...(model.control?.findings || []), ...(lab?.findings || [])], first = all.filter((f) => f.level === 3).length;
  $('checksum').textContent = !model.holes.length && !all.length ? 'Nothing to check yet. Add your files first.' : all.length ? `${count(all.length, 'thing')} to look at, ${first} to fix first.${isSample ? ' They come from 13 mistakes put in the sample on purpose.' : ''}` : 'No problems found.';
  $('checkbox1').hidden = !model.findings.length;
  $('found1').replaceChildren(...model.findings.map((f) => item(f.level, f.hole || 'Whole file', `${f.table || ''}${f.line ? `, line ${f.line}` : ''}`, f.what, f.did)));
  drawControl();
  $('labsum').textContent = lab ? [`${lab.agreed.toLocaleString('en')} of ${count(lab.values, 'result')} agree with the lab.`, ...lab.errors].join(' ') : 'Add the lab\'s original files to compare them with your sample table. This part is optional.';
  const list = lab?.findings || [], n = shownAll ? list.length : 60;
  $('found2').replaceChildren(...list.slice(0, n).map((f) => item(f.level, `${f.sample}${f.element ? ' ' + f.element : ''}`, `${f.file}${f.line ? `, line ${f.line}` : ''}`, [f.lab && `Lab: ${f.lab}.`, f.table && `Your table: ${f.table}.`].filter(Boolean).join(' '), f.cause)));
  $('more2').hidden = list.length <= n; $('more2').textContent = `Show all ${list.length}`;
}
// ---- control samples ----
const stateText = { ok: '', bad: ' Outside the limits.', watch: ' Near the edge, and so is its neighbour.', low: ' Too low to judge.', unknown: '' };
function drawControl() {
  const c = model.control; $('controlbody').hidden = !c;
  if (!c) { $('controlsum').textContent = 'No standards, blanks or repeats were found. The tool looks for them in the lab files and in a list of control samples. This part is optional.'; $('found3').replaceChildren(); return; }
  const t = theme(), names = model.controls.elements, main = element()?.label; if (!names.includes(set.cel)) set.cel = names.includes(main) ? main : names[0];
  const failed = c.findings.length;
  $('controlsum').textContent = `${count(c.total, 'control sample')} found. ${failed ? `${count(failed, 'thing')} to look at.` : 'All are within the limits that could be checked.'}`;
  $('found3').replaceChildren(...c.findings.slice(0, 40).map((f) => item(f.level, f.sample, f.line ? `${f.file}, line ${f.line}` : f.file, f.what, [f.cause, f.around && `This may affect ${f.around}.`].filter(Boolean).join(' '))));
  options($('cel'), names.map((n) => [n, n]), set.cel); $('controlread').textContent = 'Tap a point to read it.';
  legend($('controllegend'), 'Points', [{ colour: Draw.stateColour(t, 'ok'), text: 'Within limits' }, { colour: Draw.stateColour(t, 'bad'), text: 'Outside limits (diamond)' }]);
  for (const k of ['blank', 'lab', 'coarse', 'field']) fill('l-' + k, c.limits[k]);
  const box = $('controldraw'), groups = c.groups.filter((g) => g.label === set.cel); box.replaceChildren();
  const cards = groups.map((g) => { const d = el('div'); d.append(el('h4', `${g.name}, ${g.label}`), el('p', Control.verdict(g)), el('div', undefined, 'hit')); box.append(d); return d; });
  groups.forEach((g, i) => {
    const hold = cards[i].querySelector('.hit'), w = Math.max(280, hold.clientWidth), chart = g.kind === 'repeat' ? Draw.repeatChart(g, { width: w, theme: t, font: 13 }) : Draw.controlChart(g, { width: w, theme: t, font: 13 });
    hold.append(Draw.toSvg(chart, `${g.name}, ${g.label}. ${Control.verdict(g)}`)); const svg = hold.querySelector('svg');
    const say = (e) => { const r = svg.getBoundingClientRect(), p = Draw.nearestPoint(chart, ((e.clientX - r.left) * chart.w) / r.width, ((e.clientY - r.top) * chart.h) / r.height); if (p) $('controlread').textContent = (g.kind === 'repeat' ? `${p.parent}: first ${p.firstText}, repeat ${p.text} ${g.label}, ${p.difference.toFixed(0)}% apart.` : `${p.id}: ${p.text} ${g.label}.`) + stateText[p.state]; };
    svg.onclick = say; svg.onpointermove = (e) => { if (e.pointerType === 'mouse') say(e); };
    if (g.kind === 'repeat') return;
    const more = el('details'), fields = el('div', undefined, 'fields'), ask = (name, k, value) => { const l = el('label', name), n = el('input'); n.inputMode = 'decimal'; n.autocomplete = 'off'; n.value = value ?? ''; n.onchange = () => { const v = num(n.value); set.cert[g.key] = { value: g.given?.value ?? null, sd: g.given?.sd ?? null, ...set.cert[g.key], [k]: v > 0 ? v : null }; settle(); }; l.append(n); fields.append(l); };
    more.append(el('summary', g.kind === 'blank' ? 'Set the limit' : 'Certified value'));
    if (g.kind === 'blank') ask(`Highest result allowed, ${g.label}`, 'limit', g.limit === null ? null : +g.limit.toPrecision(4)); else { ask(`Certified value, ${g.label}`, 'value', g.known ? +g.expected.toPrecision(6) : null); ask('Standard deviation', 'sd', g.sdKnown ? +g.sd.toPrecision(4) : null); more.append(el('p', 'Both numbers are on the certificate that comes with the standard.', 'note')); }
    more.append(fields); cards[i].append(more);
  });
}
// ---- rough estimate, worked out only when it is needed ----
let kept = { key: '', result: null };
// A slope needs both numbers, unless the layer is flat.
const slopeTyped = () => set.est.dip != null && (set.est.dipDirection != null || set.est.dip === 0);
const suggested = () => Estimate.suggest(model, element(), { cutoff: cutoff(), limit: set.est.limit ?? cutoff(), ...(slopeTyped() ? { dip: set.est.dip, dipDirection: set.est.dipDirection ?? 0 } : {}) });
const estSettings = (suggestion) => { const s = { ...suggestion }; for (const k of Object.keys(set.est)) if (set.est[k] !== null && (s.layer || !k.startsWith('dip'))) s[k] = set.est[k]; return s; };
function whyNoEstimate() {
  const e = element();
  if (!e) return 'Add sample results to make an estimate.';
  if (!e.unit) return `The files don't say which unit ${e.label} is in. Open your sample results under Files and choose it.`;
  if (model.holes.filter((h) => h.placed && h.assays.some((a) => a.values.has(e))).length < 4) return 'An estimate needs at least four holes with locations and results.';
  return model.holes.some((h) => h.placed && h.assays.some((a) => (a.values.get(e)?.n || 0) >= (set.est.limit ?? cutoff()))) || Object.values(set.zone[set.el] || {}).some(Boolean) ? '' : `No results reach ${show(cutoff())} ${e.label}, so there is nothing to estimate.`;
}
const zoneNow = (s) => ({ ...s.zone, ...(set.zone[set.el] || {}) });
function estimateNow() {
  if (whyNoEstimate()) return null;
  const key = JSON.stringify([set.est, set.zone[set.el], cutoff(), set.el]);
  if (kept.key !== key || kept.model !== model) {
    const suggestion = suggested(), s = { ...estSettings(suggestion), cutoff: cutoff() }; s.zone = zoneNow(suggestion);
    kept = { key, model, settings: s, suggestion, result: Estimate.run(model, element(), s), limits: Estimate.byLimit(model, element(), s) };
    const edge = kept.result && Estimate.edgeDoubt(kept.limits, s.limit); if (edge) kept.result.doubts.push(edge);
  }
  return kept;
}
// Samples inside the zone that do not match the lab.
const unsure = () => { const own = set.zone[set.el] || {}, all = Object.entries(kept.settings?.zone || {}).filter(([, z]) => z).map(([id]) => id), n = all.filter((id) => !(id in own)).length; return n ? `In ${n === all.length ? (n === 1 ? 'the only hole' : `all ${n} holes`) : `${n} of ${all.length} holes`} the zone is still the tool's own suggestion. On a real copper project with a published ore outline, the suggested zone held only about a sixth of the rock in that outline.` : ''; };
const doubts = () => { const e = element(), z = kept.settings?.zone || {}; return e ? model.holes.reduce((n, h) => n + (z[h.id] ? h.assays.filter((a) => a.to > z[h.id].from && a.from < z[h.id].to && Drill.inDoubt(model, a, e)).length : 0), 0) : 0; };
let waiting = 0, estZoom = 1;
function setZone(id, z) { set.zone[set.el] = { ...(set.zone[set.el] || {}), [id]: z }; settle(); }
function drawEstimate() {
  const why = whyNoEstimate(); if (why) $('estbody').hidden = true; $('esttext').textContent = why || 'Working it out…'; if (why) return;
  clearTimeout(waiting); waiting = setTimeout(() => {
    const { result: r, settings: s, limits } = estimateNow(), e = element(), t = theme(); $('esttext').textContent = ''; $('estbody').hidden = false;
    const n = doubts(), list = [...[unsure()].filter(Boolean), ...(r?.doubts || []), ...(n ? [`${count(n, 'sample')} in the zone ${n === 1 ? 'does' : 'do'} not match the lab.`] : [])];
    $('estbig').textContent = r ? `About ${Estimate.about(r.tonnes)} tonnes of rock at ${Estimate.rough(r.grade)} ${e.label}, holding about ${Estimate.metalText(e, r.metal)}.` : 'The zone is not in any hole. Add it to at least one.';
    $('estrange').textContent = r ? `Leaving out one hole at a time${s.layer ? '' : ', or changing the slope,'} gives ${Estimate.span(r.range.tonnes)} tonnes at ${Estimate.span(r.range.grade, Estimate.rough)} ${e.label}. A simpler method gives about ${Estimate.about(r.check.tonnes)} tonnes at ${Estimate.rough(r.check.grade)} ${e.label}.` : '';
    $('estdoubt').hidden = !r; $('esthow').textContent = list.length ? `Do not rely on this figure yet: ${count(list.length, 'reason')}` : 'No warning signs in the checks the tool can make. The shape of the zone is still your decision.'; $('estwhy').replaceChildren(...list.map((x) => el('li', x))); $('estwhy').hidden = !list.length;
    options($('estsec'), sectionNames(), set.sec); $('estprev').disabled = set.sec <= 0; $('estnext').disabled = set.sec >= plan.list.length - 1;
    const holes = Object.keys(s.zone); if (!holes.includes(set.zoneHole)) set.zoneHole = plan.list[set.sec]?.holes.find((h) => holes.includes(h)) || holes[0];
    options($('zonehole'), holes.map((h) => [h, h]), set.zoneHole); showZone(s); drawZone(r, s);
    legend($('estlegend'), `Blocks and samples, ${e.label}`, Draw.gradeLegend(e, cutoff(), t)); legend($('estrocks'), 'Rock type', rockList(t));
    const row = (c, tag) => { const x = el('tr'); x.append(...c.map((v) => el(tag, v, 'n'))); return x; };
    $('esttable').replaceChildren(row([`Edge, ${e.label}`, 'Tonnes', 'Average'], 'th'), ...limits.map((q) => row([show(q.limit), Estimate.about(q.tonnes), Estimate.rough(q.grade)], 'td')));
    $('reachname').textContent = `Reach around holes, ${model.unit}`; $('limitname').textContent = `Lowest grade at the edge of the zone, ${e.label}`; for (const k of ['limit', 'density', 'reach', 'dip', 'dipDirection', 'topCut']) fill('e-' + k, k.startsWith('dip') && !s.layer ? set.est[k] ?? '' : s[k] ?? '');
    $('zoneall').disabled = !Object.keys(set.zone[set.el] || {}).length;
  }, 30);
}
function showZone(s) {
  const id = set.zoneHole, z = s.zone[id], hole = model.holes.find((h) => h.id === id), e = element(); fill('zonefrom', z ? metres(z.from) : ''); fill('zoneto', z ? metres(z.to) : ''); $('zonenone').disabled = !z; $('zoneback').disabled = !(id in (set.zone[set.el] || {}));
  if (!z) { $('zonesay').textContent = `${id}: the zone is not in this hole. Type the depths to add it.`; return; }
  let len = 0, sum = 0; const rocks = new Map(); for (const a of hole.assays) { const l = Math.min(a.to, z.to) - Math.max(a.from, z.from); if (l > 0) { len += l; sum += l * (a.values.get(e)?.n || 0); } }
  for (const v of hole.liths) { const l = Math.min(v.to, z.to) - Math.max(v.from, z.from); if (l > 0) rocks.set(v.rock, (rocks.get(v.rock) || 0) + l); }
  $('zonesay').textContent = `${id}: ${metres(z.to - z.from)} ${model.unit} along the hole at ${show(len ? sum / (z.to - z.from) : 0)} ${e.label}.${rocks.size ? ` Rock: ${[...rocks].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, l]) => `${k} ${metres(+l.toFixed(1))} ${model.unit}`).join(', ')}.` : ''}`;
}
function drawZone(r, s) {
  const e = element(), g = Draw.section(model, { width: Math.max(300, $('estdraw').clientWidth) * estZoom, maxHeight: 620 * estZoom, theme: theme(), plan, section: sectionNow(), element: e, cutoff: cutoff(), estimate: r, zone: s.zone, active: set.zoneHole, font: 13 });
  $('estin').disabled = estZoom >= 4; $('estout').disabled = estZoom <= 1;
  if (!g) { $('estdraw').replaceChildren(el('p', 'No holes pass through this section.')); return; }
  const svg = Draw.toSvg(g, 'Cross-section with the ore zone and estimated blocks'); $('estdraw').replaceChildren(svg);
  const at = (ev) => { const b = svg.getBoundingClientRect(); return [((ev.clientX - b.left) * g.w) / b.width, ((ev.clientY - b.top) * g.h) / b.height]; };
  // A finger on a dot moves it. Anywhere else the page scrolls as usual.
  svg.addEventListener('touchstart', (ev) => { if (Draw.pickHandle(g, ...at(ev.touches[0]))) ev.preventDefault(); }, { passive: false });
  let drag = null;
  svg.onpointerdown = (ev) => {
    const h = Draw.pickHandle(g, ...at(ev)), other = h || Draw.pick(g, ...at(ev)); if (!other || !(other.hole.id in s.zone)) return;
    if (!h) return; ev.preventDefault(); drag = { ...h, z: { ...s.zone[h.hole.id] } }; svg.setPointerCapture(ev.pointerId); set.zoneHole = h.hole.id; $('zonehole').value = set.zoneHole;
  };
  svg.onpointermove = (ev) => {
    if (!drag) return; const d = Draw.depthOn(g, drag.hole, ...at(ev)); if (d === null) return;
    // Snap to the edges of the samples.
    const edges = drag.hole.assays.map((a) => a[drag.end]).filter((v) => (drag.end === 'from' ? v < drag.z.to : v > drag.z.from)); if (!edges.length) return;
    drag.z[drag.end] = edges.reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a)); drag.moved = true; showZone({ zone: { ...s.zone, [drag.hole.id]: drag.z } });
    const show2 = Draw.section(model, { width: g.w, maxHeight: 620 * estZoom, theme: theme(), plan, section: sectionNow(), element: e, cutoff: cutoff(), zone: { ...s.zone, [drag.hole.id]: drag.z }, active: drag.hole.id, font: 13 });
    svg.replaceChildren(...Draw.toSvg(show2, '').childNodes);
  };
  svg.onpointerup = () => { const d = drag; drag = null; if (d?.moved) setZone(d.hole.id, d.z); else if (d) { showZone(s); drawZone(r, s); } };
  svg.onpointercancel = () => { drag = null; drawZone(r, s); };
  svg.onclick = (ev) => { const p = Draw.pick(g, ...at(ev)); if (p && p.hole.id in s.zone && p.hole.id !== set.zoneHole) { set.zoneHole = p.hole.id; $('zonehole').value = set.zoneHole; showZone(s); drawZone(r, s); } };
}
const sectionNames = () => plan.list.map((s, i) => [i, `${i + 1}: ${s.holes.length > 2 ? `${s.holes[0]} to ${s.holes[s.holes.length - 1]}` : s.holes.join(', ')}`]);
const bestText = () => { const r = found[0], e = element(); return !model.holes.length ? 'Add your files first, then save the report here.' : !e ? 'There are no sample results, so the report has the map, sections and logs only.' : !r ? `No intersections reach ${show(cutoff())} ${e.label}.` : `Strongest intersection: ${metres(r.length)} ${model.unit} at ${show(r.grade)} ${e.label} in ${r.hole.id}, from ${metres(r.from)} ${model.unit}.` + (r.doubt.length ? ` Check it first: ${count(r.doubt.length, 'sample')} in it ${r.doubt.length === 1 ? 'does' : 'do'} not match the lab.` : ''); };
function drawReport() {
  const e = element(), t = theme(); $('best').textContent = bestText();
  for (const k of ['project', 'place', 'author']) fill(k, set[k]); $('withlogs').checked = set.logs; $('withest').checked = set.withEst; $('estline').hidden = !!whyNoEstimate();
  const any = model.holes.length > 0; $('pdf').disabled = !any || !save; $('csv1').disabled = !found.length || !save; $('csv2').disabled = !model.elements.length || !save;
  $('foundhead').hidden = $('rule').hidden = $('found').hidden = !found.length;
  $('rule').textContent = e ? `Cut-off ${show(cutoff())} ${e.label}, at least ${metres(minLength())} ${model.unit} long, with up to ${metres(maxWaste())} ${model.unit} of lower grade inside. Lengths are along the hole, so the true thickness may be less. The order is by length times grade. You can change these under Sections.` : '';
  const head = el('tr'); head.append(el('th', 'Hole'), el('th', `From, ${model.unit}`, 'n'), el('th', `Length, ${model.unit}`, 'n'), el('th', e?.label, 'n'));
  $('found').replaceChildren(head, ...found.slice(0, 40).map((r) => { const tr = el('tr'), td = el('td'), b = el('button', r.hole.id); b.type = 'button'; b.onclick = () => openLog(r.hole); td.append(b); if (r.doubt.length) td.append(el('small', `${count(r.doubt.length, 'sample')} not matching the lab`)); if (r.gap) td.append(el('small', 'Part was not sampled')); tr.append(td, el('td', metres(r.from), 'n'), el('td', metres(r.length), 'n'), el('td', show(r.grade), 'n')); return tr; }));
  const rocks = e ? Drill.byRock(model, e) : []; $('rockhead').hidden = !rocks.length; $('rockhead').textContent = `Average ${e?.label || ''} by rock type`;
  $('byrock').replaceChildren(...rocks.map((r) => { const d = el('div'), bar = el('i'); bar.style.cssText = `width:${(100 * r.grade) / (rocks[0].grade || 1)}%;background:${Draw.rockColour(model, r.key, t)}`; const hold = el('span'); hold.append(bar); d.append(el('span', r.rock), hold, el('span', show(r.grade), 'n')); return d; }));
}

// ---- saving: on claude.ai the page must ask for it, and from a folder a normal download works ----
let save = null;
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const settings = () => ({ element: element(), cutoff: cutoff(), minLength: minLength(), maxWaste: maxWaste(), plan, azimuth: azimuth(), width: width(), logs: set.logs, sample: isSample, estimate: set.withEst ? estimateNow()?.result : null, estimateSettings: kept.settings, estimateLimits: kept.limits, zoneEdited: Object.keys(set.zone[set.el] || {}).length, densityGuess: set.est.density == null, doubts: doubts(), suggested: unsure(), project: set.project, place: set.place, author: set.author, date: today() });
async function keep(ending, make, type) {
  const name = (set.project || 'drilling').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'drilling';
  $('said').textContent = 'Preparing the file…';
  try { await save({ filename: name + ending, data: new Blob([make()], { type }) }); $('said').textContent = 'The file is ready.'; }
  catch (e) { console.error(e); $('said').textContent = 'The file was not saved. Try again, and allow the download if you are asked.'; }
}
if (window.claude?.use) window.claude.use('downloads').then((d) => { if (d) { save = (f) => d.save(f); if (set.tab === 'report' && model) drawReport(); } else $('said').textContent = 'Saving files is not available in this view.'; }).catch(() => { $('said').textContent = 'Saving files is not available in this view.'; });
else save = async ({ filename, data }) => { const a = el('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9999); };

$('pdf').onclick = () => keep('-report.pdf', () => Report.make(model, settings()), 'application/pdf');
$('csv1').onclick = () => keep('-intersections.csv', () => Report.intersectionsCsv(model, settings()), 'text/csv');
$('csv2').onclick = () => keep('-samples.csv', () => Drill.samplesCsv(model), 'text/csv');
$('add').onchange = async () => { const files = [...$('add').files]; await addFiles(files); $('add').value = ''; };
$('sample').onclick = useSample;
$('more2').onclick = () => { shownAll = true; drawCheck(); };
$('sec').onchange = () => { set.sec = +$('sec').value; picked = null; settle(); };
$('secprev').onclick = () => { set.sec--; picked = null; settle(); }; $('secnext').onclick = () => { set.sec++; picked = null; settle(); };
$('el').onchange = () => { set.el = $('el').value; settle(); };
$('zoomin').onclick = () => { zoom = Math.min(4, zoom + 1); drawSections(); }; $('zoomout').onclick = () => { zoom = Math.max(1, zoom - 1); drawSections(); };
$('seclog').onclick = () => openLog(picked.hole);
const moveHole = (by) => { set.hole = model.holes[model.holes.indexOf(holeNow()) + by].id; settle(); };
$('hole').onchange = () => { set.hole = $('hole').value; settle(); }; $('holeprev').onclick = () => moveHole(-1); $('holenext').onclick = () => moveHole(1);
for (const [id, by] of [['estprev', -1], ['estnext', 1]]) $(id).onclick = () => { set.sec += by; settle(); }; $('estsec').onchange = () => { set.sec = +$('estsec').value; settle(); };
$('estreset').onclick = () => { set.est = {}; settle(); };
$('zonehole').onchange = () => { set.zoneHole = $('zonehole').value; const i = plan.list.findIndex((s) => s.holes.includes(set.zoneHole)); if (i >= 0) set.sec = i; settle(); };
for (const [id, end] of [['zonefrom', 'from'], ['zoneto', 'to']]) $(id).onchange = () => {
  const n = num($(id).value), hole = model.holes.find((h) => h.id === set.zoneHole), now = kept.settings.zone[hole.id]; $(id).blur(); if (n === null || n < 0 || n > hole.depth) { settle(); return; }
  const other = now ? now[end === 'from' ? 'to' : 'from'] : num($(end === 'from' ? 'zoneto' : 'zonefrom').value);
  if (other === null) return; // the other depth is still to come
  const z = end === 'from' ? { from: n, to: other } : { from: other, to: n }; if (z.to > z.from) setZone(hole.id, z); else { $('zonesay').textContent = '"To" must be deeper than "from".'; }
};
$('zonenone').onclick = () => setZone(set.zoneHole, null);
$('zoneback').onclick = () => { const z = { ...set.zone[set.el] }; delete z[set.zoneHole]; set.zone[set.el] = z; settle(); };
$('zoneall').onclick = () => { set.zone[set.el] = {}; settle(); };
$('estin').onclick = () => { estZoom++; drawZone(kept.result, kept.settings); $('estout').disabled = false; }; $('estout').onclick = () => { estZoom--; drawZone(kept.result, kept.settings); };
$('cel').onchange = () => { set.cel = $('cel').value; drawControl(); remember(); };
$('limitreset').onclick = () => { set.limits = {}; settle(); };
$('withest').onchange = () => { set.withEst = $('withest').checked; remember(); };
$('unit').onchange = () => { set.unit = $('unit').value; Object.assign(set, { minLength: null, maxWaste: null, est: {}, zone: {}, wid: null }); rebuild(); };
const number = (id, low, high, put) => { $(id).onchange = () => { const n = num($(id).value); if (n !== null && n >= low && n <= high) put(n); $(id).blur(); settle(); }; };
number('cut', 1e-9, 1e9, (n) => { set.cut[set.el] = n; }); number('azi', 0, 360, (n) => { set.azi = n % 360; set.wid = null; set.sec = null; }); number('wid', 1, 1e5, (n) => { set.wid = n; });
number('minlen', 0, 1000, (n) => { set.minLength = n; }); number('waste', 0, 1000, (n) => { set.maxWaste = n; });
for (const [k, low, high] of [['limit', 1e-9, 1e9], ['density', 0.5, 10], ['reach', 1, 1e5], ['dip', 0, 90], ['dipDirection', 0, 360]]) number('e-' + k, low, high, (n) => { set.est[k] = n; });
for (const k of ['blank', 'lab', 'coarse', 'field']) number('l-' + k, 0.1, 1000, (n) => { set.limits[k] = n; });
$('e-topCut').onchange = () => { const n = num($('e-topCut').value); set.est.topCut = n > 0 ? n : null; $('e-topCut').blur(); settle(); };
$('reset').onclick = () => { Object.assign(set, { cut: {}, azi: null, wid: null, minLength: null, maxWaste: null, sec: null }); settle(); };
for (const k of ['project', 'place', 'author']) $(k).oninput = () => { set[k] = $(k).value; if (k === 'project') $('title').textContent = set[k] || 'Geomodel drillhole tool'; remember(); };
$('withlogs').onchange = () => { set.logs = $('withlogs').checked; remember(); };

// ---- keep everything when a new version of the page loads ----
const remember = () => window.claude?.hot?.snapshot?.(state);
const state = () => ({ set, isSample, tables: isSample ? null : tables.reduce((s, t) => s + t.rows.length * (t.rows[t.header]?.length || 1), 0) < 200000 ? tables : null });
const route = () => { const h = location.hash.slice(1); set.tab = TABS.includes(h) ? h : 'sections'; if (model) { render(); scrollTo(0, 0); } };
addEventListener('hashchange', route);
let last = 0;
const resized = new ResizeObserver(() => { const w = document.querySelector('main').clientWidth; if (w !== last) { last = w; if (model && set.tab !== 'files') render(); } });
resized.observe(document.querySelector('main'));
new MutationObserver(() => model && render()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => model && render());
async function start(data) {
  route();
  if (data?.tables?.length) { tables = data.tables; isSample = false; set = { ...set, ...data.set }; route(); rebuild(); return; }
  await useSample();
  if (data?.isSample && data.set) { set = { ...set, ...data.set }; route(); settle(); }
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data);
}
