// Turns drilling tables into drillholes: finds the columns, checks the data, places each hole in space
// and works out the intersections. Pure logic, no page and no network.
(function (root) {
  'use strict';
  const Assay = typeof module === 'object' && module.exports ? require('./check.js') : root.AssayCheck;
  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const RAD = Math.PI / 180;
  const round = (n, d = 2) => +n.toFixed(d);

  // ---- which table is this, and which column is which ----
  const nameOf = (s) => clean(s).replace(/(.)[\s_([-]+(m|metres?|meters?|ft|feet|deg|degrees)[\])]?$/i, '$1').toLowerCase().replace(/[^a-z0-9]/g, '');
  const FIELDS = {
    hole: ['Hole ID', /^(holeid|hole|bhid|dhid|ddhid|drillhole(id|no|name)?|hole(no|name|num|number)|borehole(id|no|name)?|bh(no)?|siteid|collarid|wellid)$/],
    east: ['Easting', /^(e|x|east|eastings?|x(collar|coord|coordinate|utm)|collar(x|east|easting)|(utm|mga|amg|nat|grid|local|orig)(e|x|east|easting)|longitude|long|lon)$/],
    north: ['Northing', /^(n|y|north|northings?|y(collar|coord|coordinate|utm)|collar(y|north|northing)|(utm|mga|amg|nat|grid|local|orig)(n|y|north|northing)|latitude|lat)$/],
    elev: ['Elevation', /^(rl|z|elev|elevation|altitude|height|z(collar|coord)|collar(z|rl|elev|elevation)|(nat|mga|grid|local|orig)(rl|z))$/],
    depth: ['Hole depth', /^(depth|eoh|eohdepth|(total|max|final|end|hole|drilled)(depth|length)|td|length|endofhole)$/],
    at: ['Survey depth', /^(at|depth|distance|dist|surveydepth|depthat|atdepth|downholedepth|md|surveyat)$/],
    az: ['Azimuth', /^((true|grid|mag|nat|collar)?(az|azi|azim|azimuth|brg|bearing)|(az|azi|azim|azimuth|brg|bearing)(true|grid|mag|magnetic|nat|mga|amg|utm))$/],
    dip: ['Dip', /^(collar)?(dip|incl|inclination)$/],
    from: ['From', /^(from|depthfrom|fromdepth|mfrom|samp(le)?from|geolfrom|start(depth)?)$/],
    to: ['To', /^(to|depthto|todepth|mto|samp(le)?to|geolto|end(depth)?)$/],
    rock: ['Rock type', /^(lith|litho|lithology|rock|rocktype|geology|geol|rockname|geologycode|(lith|rock|litho|lithology|geol)(code|1|type|unit|name))$/],
    sample: ['Sample ID', /^(sample|samp|spl)(id|no|num|number|identifier|name)?$/],
    ctype: ['Kind of control sample', /^((qc|qaqc|control|check|sample|samp|insert)(type|kind|class|category|code)|type|qc|qaqc)$/],
    std: ['Standard name', /^((standard|std|crm|srm|refmat|referencematerial|qc|control)(id|name|no|code|number)?)$/],
    parent: ['Original sample', /^(parent|original|orig|primary|duplicateof|dupof|repeatof)(sample|samp)?(id|no|name|number)?$/],
    element: ['Element', /^(element|analyte|symbol)$/],
    cvalue: ['Certified value', /^((certified|expected|accepted|recommended|best|cert)(value|grade|mean)?|value|mean)$/],
    csd: ['Standard deviation', /^((certified|expected|cert)?(sd|stdev|stddev|std|standarddeviation|1sd|sigma))$/],
    cunit: ['Unit', /^(unit|units|uom)$/],
  };
  const ROLES = {
    collar: { name: 'Hole locations (collar)', needs: ['hole', 'east', 'north'], may: ['elev', 'depth', 'az', 'dip'] },
    survey: { name: 'Hole directions (survey)', needs: ['hole', 'at', 'az', 'dip'], may: [] },
    litho: { name: 'Rock types (geology)', needs: ['hole', 'from', 'to', 'rock'], may: [] },
    assay: { name: 'Sample results (assay)', needs: ['hole', 'from', 'to'], may: ['sample', 'rock'] },
    lab: { name: "Lab's original results", needs: [], may: [] },
    control: { name: 'List of control samples', needs: ['sample'], may: ['ctype', 'std', 'parent'] },
    certified: { name: 'Certified values of standards', needs: ['std', 'element', 'cvalue'], may: ['csd', 'cunit'] },
    none: { name: 'Not used', needs: [], may: [] },
  };

  function mapColumns(row) {
    const map = {}, names = (row || []).map(nameOf);
    for (const [field, [, re]] of Object.entries(FIELDS)) { const col = names.findIndex((n) => re.test(n)); if (col >= 0) map[field] = col; }
    return map;
  }
  // Some files, such as Australian government reports, name the test method in the heading and give the element
  // and unit in the rows just below it. Those rows end where the first depth appears.
  function rowsBelowHeading(rows, header, map) {
    const out = [];
    for (let i = header + 1; i < Math.min(rows.length, header + 12); i++) { if (/^\s*-?\d*[.,]?\d+\s*$/.test(rows[i]?.[map.from] ?? '')) break; out.push(rows[i] || []); }
    return out;
  }
  function resultColumns(rows, header, map) {
    const taken = new Set(Object.values(map)), below = rowsBelowHeading(rows, header, map), out = [], width = Math.max(rows[header]?.length || 0, ...below.map((r) => r.length));
    for (let col = 0; col < width; col++) {
      const text = clean(rows[header]?.[col]), cells = below.map((r) => clean(r[col]));
      if (taken.has(col)) continue;
      const named = cells.find((c) => /^[A-Z][A-Za-z0-9]{0,4}$/.test(c) && Assay.readHeader(c)?.symbol === c);
      const h = named ? { symbol: named, unit: null } : /^[exyzn]?$/i.test(text) ? null : Assay.readHeader(text);
      if (!h) continue;
      const unit = h.unit || cells.map((c) => (c && c !== named && c.length < 9 ? Assay.readHeader(`Au (${c})`)?.unit : null)).find(Boolean) || null;
      // Government files give the lab's lower limit in a row of its own.
      const low = below.find((r) => r.slice(0, 3).some((c) => /^(ldl|lld|lod|mdl|(lower )?detection( limit)?)$/i.test(clean(c)))), limit = low && +clean(low[col]) > 0 ? +clean(low[col]) : undefined;
      out.push({ col, symbol: h.symbol, unit, limit, name: text || h.symbol, below: !!named || unit !== h.unit });
    }
    return out;
  }
  function roleOf(rows, header, map) {
    const has = (...f) => f.every((x) => map[x] !== undefined);
    if (has('hole', 'from', 'to')) return resultColumns(rows, header, map).length ? 'assay' : 'litho';
    if (has('hole', 'east', 'north')) return 'collar';
    if (has('hole', 'at') && (has('az') || has('dip'))) return 'survey';
    if (has('std', 'element', 'cvalue') && !has('sample')) return 'certified';
    // A list of control samples says so on most of its lines. A lab file may have a "sample type" column too.
    if (has('sample') && (has('ctype') || has('std') || has('parent'))) {
      const lines = rows.slice(header + 1).filter((r) => clean(r?.[map.sample])), says = lines.filter((r) => /blank|blk|std|standard|crm|srm|dup|repeat|replicate|reference/i.test(clean(r[map.ctype])) || clean(r[map.std]) || clean(r[map.parent])).length;
      if (says && (says >= lines.length / 2 || !resultColumns(rows, header, map).length)) return 'control';
    }
    return null;
  }
  // Best guess for one sheet: { role, header, map }.
  function recognise(sheet) {
    for (let i = 0; i < Math.min(sheet.rows.length, 60); i++) {
      const map = mapColumns(sheet.rows[i]), role = roleOf(sheet.rows, i, map);
      if (role) return { role, header: i, map };
    }
    let lab = null;
    try { lab = Assay.inspect([sheet]); } catch { /* not a lab file */ }
    if (lab?.records.length) return { role: 'lab', header: lab.header, map: {} };
    let header = 0, most = -1;
    sheet.rows.slice(0, 60).forEach((r, i) => { const n = r.filter((c) => /[A-Za-z]/.test(c)).length; if (n > most) { most = n; header = i; } });
    return { role: 'none', header, map: mapColumns(sheet.rows[header]) };
  }
  const missingFields = (t) => ROLES[t.role].needs.filter((f) => !(t.map[f] >= 0));

  // ---- where a hole goes: minimum curvature between survey points ----
  const direction = (az, dip) => [Math.cos(dip * RAD) * Math.sin(az * RAD), Math.cos(dip * RAD) * Math.cos(az * RAD), Math.sin(dip * RAD)];
  const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  function step(p, a, b, length) {
    const turn = angle(a, b), k = (length / 2) * (turn > 1e-6 ? (2 / turn) * Math.tan(turn / 2) : 1);
    return [0, 1, 2].map((i) => p[i] + k * (a[i] + b[i]));
  }
  // surveys: [{ at, az, dip }] sorted by depth, dip negative downwards. Returns depth -> [east, north, elevation].
  function makePath(start, surveys) {
    const s = surveys.map((v) => ({ at: v.at, d: direction(v.az, v.dip) }));
    if (s[0].at > 0) s.unshift({ at: 0, d: s[0].d });
    s[0].p = start;
    for (let i = 1; i < s.length; i++) s[i].p = step(s[i - 1].p, s[i - 1].d, s[i].d, s[i].at - s[i - 1].at);
    return (depth) => {
      let i = s.length - 1;
      while (i > 0 && s[i].at > depth) i--;
      const a = s[i], b = s[i + 1], length = depth - a.at;
      if (!b) return a.p.map((v, k) => v + a.d[k] * length);
      const turn = angle(a.d, b.d), f = length / (b.at - a.at);
      const d = turn < 1e-6 ? a.d : a.d.map((v, k) => (Math.sin((1 - f) * turn) * v + Math.sin(f * turn) * b.d[k]) / Math.sin(turn));
      return step(a.p, a.d, d, length);
    };
  }

  // ---- reading the tables into holes, with every problem noted ----
  const keyOf = (id) => clean(id).toUpperCase();
  const looseKey = (id) => keyOf(id).replace(/[^A-Z0-9]/g, '').replace(/(^|[A-Z])0+(?=\d)/g, '$1');
  let U = 'm'; // the length unit of the project being read, for the messages
  const metres = (n) => `${round(n)} ${U}`;

  // Lengths are metres unless the headings say feet or the person does.
  const lengthUnit = (tables) => (tables.some((t) => t.role !== 'none' && (t.rows[t.header] || []).some((c) => /[\s_(\[](ft|feet)[\])]?$/i.test(clean(c)))) ? 'ft' : 'm');
  function build(tables, { unit } = {}) {
    U = unit || lengthUnit(tables);
    const found = [], add = (level, type, table, hole, line, what, did) => found.push({ level, type, table: table && (table.sheet ? `${table.file}, ${table.sheet}` : table.file), hole, line, what, did });
    const of = (role) => tables.filter((t) => t.role === role && !missingFields(t).length);
    for (const t of tables) if (missingFields(t).length) add(3, 'columns', t, '', null, `The tool could not find these columns: ${missingFields(t).map((f) => FIELDS[f][0]).join(', ')}.`, 'This file was left out. Choose the columns under Files.');

    const rowsOf = (t) => {
      const coded = t.rows.some((r) => /^D$/i.test(clean(r[0]))) && t.rows.some((r) => /^H\d{4}$/i.test(clean(r[0])));
      const out = [];
      for (let i = t.header + 1; i < t.rows.length; i++) {
        const row = t.rows[i];
        if (!row || !row.some((c) => clean(c)) || (coded && !/^D$/i.test(clean(row[0])))) continue;
        const text = (f) => (t.map[f] >= 0 ? clean(row[t.map[f]]) : '');
        const number = (f) => { let s = text(f).replace(/\s/g, ''); if (t.decimalComma) s = s.replace(',', '.'); else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? +s : null; };
        if (!text('hole')) {
          if (['from', 'at', 'east'].some((f) => number(f) !== null)) add(3, 'nohole', t, '', i + 1, 'This row has no hole ID.', 'The row was left out.');
          continue;
        }
        // A row of units under the headings is not data.
        if (i <= t.header + 3 && ['east', 'from', 'at'].some((f) => t.map[f] >= 0) && !['east', 'north', 'from', 'to', 'at'].some((f) => number(f) !== null)) continue;
        out.push({ line: i + 1, row, text, number });
      }
      return out;
    };

    const holes = new Map(), collarTables = of('collar');
    for (const t of collarTables) {
      const head = t.rows[t.header] || [], degrees = /^(lat|lon)/.test(nameOf(head[t.map.north]));
      for (const r of rowsOf(t)) {
        const id = r.text('hole'), key = keyOf(id), e = r.number('east'), n = r.number('north'), z = r.number('elev'), depth = r.number('depth');
        if (holes.has(key)) { add(3, 'twice', t, id, r.line, 'This hole is in the location table more than once.', 'The first row was used.'); continue; }
        const hole = { id, key, line: r.line, table: t, e, n, z, depth: depth > 0 ? depth : null, az: r.number('az'), dip: r.number('dip'), degrees, surveys: [], assays: [], liths: [], placed: e !== null && n !== null };
        if (!hole.placed) add(3, 'nocoord', t, id, r.line, 'The easting or northing is missing or is not a number.', 'The hole is not on the map or sections. Its log still works.');
        else if (z === null) { hole.z = 0; hole.noZ = true; }
        if (hole.depth === null && t.map.depth >= 0) add(2, 'nodepth', t, id, r.line, 'The hole depth is missing.', 'The deepest sample or rock interval was used instead.');
        holes.set(key, hole);
      }
      if (!(t.map.depth >= 0)) add(2, 'nodepths', t, '', null, 'This file has no hole depth column.', 'The deepest record of each hole was used instead.');
    }
    const list = [...holes.values()];
    const flat = list.filter((h) => h.noZ && h.placed);
    if (flat.length) add(2, 'noelev', flat[0].table, flat.length === 1 ? flat[0].id : '', flat[0].line, flat.length === 1 ? 'The elevation is missing.' : `${flat.length} holes have no elevation.`, 'The missing elevation was replaced, so heights on the sections are not reliable.');
    const known = list.filter((h) => h.placed && !h.noZ);
    if (known.length) { const mid = median(known.map((h) => h.z)); for (const h of flat) h.z = mid; }

    // Latitude and longitude are turned into metres around the middle of the project.
    const placed = list.filter((h) => h.placed);
    // Holes in metres are never all within two units of each other, so numbers like these are degrees whatever the heading says.
    const spread = (f) => Math.max(...placed.map(f)) - Math.min(...placed.map(f));
    if (placed.length > 2 && !placed.some((h) => h.degrees) && placed.every((h) => Math.abs(h.n) <= 90 && Math.abs(h.e) <= 180) && spread((h) => h.e) < 2 && spread((h) => h.n) < 2 && spread((h) => h.e) + spread((h) => h.n) > 0) for (const h of placed) h.degrees = true;
    if (placed.some((h) => h.degrees)) {
      const lat = median(placed.map((h) => h.n)), lon = median(placed.map((h) => h.e));
      for (const h of placed) if (h.degrees) { h.e = (h.e - lon) * 111320 * Math.cos(lat * RAD); h.n = (h.n - lat) * 110574; }
      add(1, 'degrees', placed[0].table, '', null, 'The locations are in latitude and longitude.', 'They were turned into metres from the middle of the project, which is close enough for drawing.');
    }
    if (placed.length > 3) {
      const e = median(placed.map((h) => h.e)), n = median(placed.map((h) => h.n)), away = (h) => Math.hypot(h.e - e, h.n - n), usual = median(placed.map(away));
      for (const h of placed) if (away(h) > 1000 && away(h) > usual * 12) { h.placed = false; add(3, 'far', h.table, h.id, h.line, `This hole is ${Math.round(away(h)).toLocaleString('en')} ${U} from the others, so a digit may be wrong.`, 'The hole is not on the map or sections. Its log still works.'); }
    }

    // Finds the hole a row belongs to. With no location table at all, holes are made from the intervals.
    const loose = new Map(list.map((h) => [looseKey(h.key), h]));
    // When a whole file writes the names another way (GM01 for GM-01), they are matched. A single odd name is left for the user.
    const plainKey = (id) => keyOf(id).replace(/[^A-Z0-9]/g, ''), sameNames = new Map();
    const otherNames = (t) => {
      if (sameNames.has(t)) return sameNames.get(t);
      const ids = [...new Set(rowsOf(t).map((r) => keyOf(r.text('hole'))))]; let names = null;
      if (list.length && !ids.some((id) => holes.has(id))) for (const simple of [plainKey, looseKey]) {
        const by = new Map(list.map((h) => [simple(h.key), h])), hits = ids.filter((id) => by.has(simple(id)));
        if (by.size === list.length && hits.length > 1 && hits.length >= ids.length / 2 && new Set(hits.map(simple)).size === hits.length) { names = new Map(hits.map((id) => [id, by.get(simple(id)).key])); break; }
      }
      if (names) { const [id, key] = [...names][0]; add(2, 'names', t, '', null, `Hole names are written differently here than in the location table, such as ${id} for ${holes.get(key).id}.`, 'They were treated as the same holes. Check that this is right.'); }
      sameNames.set(t, names); return names;
    };
    const holeFor = (t, r) => {
      const id = r.text('hole'), key = otherNames(t)?.get(keyOf(id)) || keyOf(id);
      if (!holes.has(key) && !collarTables.length) holes.set(key, { id, key, e: null, n: null, z: null, depth: null, surveys: [], assays: [], liths: [], placed: false, table: t });
      const hole = holes.get(key);
      if (!hole) { const like = loose.get(looseKey(id)); add(3, 'unknown', t, id, r.line, 'This hole is not in the location table.' + (like ? ` It may be ${like.id}.` : ''), 'The row was left out.'); }
      return hole;
    };

    const rawSurveys = [];
    for (const t of of('survey')) for (const r of rowsOf(t)) {
      const hole = holeFor(t, r); if (!hole) continue;
      const v = { at: r.number('at'), az: r.number('az'), dip: r.number('dip'), line: r.line, table: t };
      if (v.at === null || v.at < 0 || v.az === null || v.dip === null) { add(3, 'survey', t, hole.id, r.line, 'A survey number is missing or cannot be read.', 'The survey row was left out.'); continue; }
      if (v.az < 0 || v.az > 360 || Math.abs(v.dip) > 90) { add(3, 'survey', t, hole.id, r.line, `Azimuth ${v.az} and dip ${v.dip} are not possible. Azimuth goes from 0 to 360 and dip from -90 to 90.`, 'The survey row was left out.'); continue; }
      rawSurveys.push([hole, v]);
    }
    // Some projects write dip as a positive number downwards.
    const dips = [...rawSurveys.map(([, v]) => v.dip), ...list.map((h) => h.dip).filter((d) => d !== null)];
    const down = dips.filter((d) => d > 0).length > dips.length / 2 ? -1 : 1;
    if (down < 0) add(1, 'dipsign', rawSurveys[0]?.[1].table || list[0].table, '', null, 'Most dips are positive numbers.', 'They were read as pointing down into the ground.');
    for (const [hole, v] of rawSurveys) { v.dip *= down; hole.surveys.push(v); }

    for (const hole of holes.values()) {
      hole.surveys.sort((a, b) => a.at - b.at);
      const s = [];
      for (const v of hole.surveys) {
        if (s.length && s[s.length - 1].at === v.at) { add(2, 'survey2', v.table, hole.id, v.line, `There are two surveys at ${metres(v.at)}.`, 'The first one was used.'); continue; }
        if (hole.depth && v.at > hole.depth + 0.5) add(2, 'surveydeep', v.table, hole.id, v.line, `This survey is at ${metres(v.at)}, but the hole is only ${metres(hole.depth)} deep.`, 'It was used. Check the hole depth.');
        s.push(v);
      }
      const d = s.map((v) => direction(v.az, v.dip)), gap = (i, j) => angle(d[i], d[j]) / RAD;
      hole.surveys = s.filter((v, i) => {
        if (i > 0 && i < s.length - 1 && gap(i - 1, i + 1) < 10 && gap(i - 1, i) > 15 && gap(i, i + 1) > 15) {
          add(3, 'spike', v.table, hole.id, v.line, `At ${metres(v.at)} the hole seems to turn sharply and turn back (azimuth ${v.az}, dip ${v.dip * down}). This is probably a typing mistake.`, 'This survey was left out.');
          return false;
        }
        return true;
      });
      for (let i = 1; i < hole.surveys.length; i++) {
        const a = hole.surveys[i - 1], b = hole.surveys[i], turn = angle(direction(a.az, a.dip), direction(b.az, b.dip)) / RAD;
        if (turn > 5 && turn / Math.max(b.at - a.at, 1) > 0.4) add(2, 'bend', b.table, hole.id, b.line, `The hole turns ${Math.round(turn)}° between ${metres(a.at)} and ${metres(b.at)}, which is a lot.`, 'It was drawn as written.');
      }
      if (!hole.surveys.length) {
        const own = hole.dip !== null && hole.dip !== undefined && Math.abs(hole.dip) <= 90;
        hole.surveys = [{ at: 0, az: hole.az ?? 0, dip: own ? hole.dip * down : -90 }];
        if (hole.placed && of('survey').length) add(2, 'nosurvey', hole.table, hole.id, hole.line, 'This hole has no survey.', own ? 'It was drawn straight, using the direction in the location table.' : 'It was drawn straight down.');
        else if (hole.placed && !own) hole.assumed = true;
      }
    }
    const assumed = [...holes.values()].filter((h) => h.assumed);
    if (assumed.length) add(2, 'nosurvey', assumed[0].table, '', null, `There is no survey file, and ${assumed.length === 1 ? 'one hole has' : assumed.length + ' holes have'} no dip.`, 'These were drawn straight down.');

    // Intervals: samples and rock types.
    const elements = [];
    const interval = (t, r) => {
      const hole = holeFor(t, r); if (!hole) return null;
      const from = r.number('from'), to = r.number('to');
      if (from === null || to === null) { add(3, 'badinterval', t, hole.id, r.line, 'The From or To depth is missing or is not a number.', 'The row was left out.'); return null; }
      if (to <= from || from < 0) { add(3, 'backwards', t, hole.id, r.line, `From ${round(from)} to ${round(to)} ${U} is not a possible interval.`, 'The row was left out.'); return null; }
      if (hole.depth && to > hole.depth + 0.5) { 
        const what = `This interval ends at ${metres(to)}, but the hole is only ${metres(hole.depth)} deep.`;
        if (t.role === 'litho' && from < hole.depth) { add(3, 'toodeep', t, hole.id, r.line, what, 'Only the part inside the hole was used.'); return { hole, from, to: hole.depth, line: r.line, table: t }; }
        add(3, 'toodeep', t, hole.id, r.line, what, 'The row was left out.'); return null;
      }
      return { hole, from, to, line: r.line, table: t };
    };
    for (const t of [...of('assay'), ...of('litho')]) {
      const isAssay = t.role === 'assay', columns = isAssay ? resultColumns(t.rows, t.header, t.map) : [];
      t.noUnit = columns.some((c) => !c.unit);
      for (const c of columns) {
        c.unit = c.unit || t.resultUnit || null;
        let e = elements.find((x) => x.symbol === c.symbol && (x.unit === c.unit || (x.unit && c.unit)) && !x.from.includes(t));
        if (!e) elements.push(e = { symbol: c.symbol, unit: c.unit, name: c.name, from: [] });
        e.from.push(t); c.element = e;
        c.factor = e.unit && c.unit ? UNIT_PPM[c.unit] / UNIT_PPM[e.unit] : 1;
      }
      // The highest value each test can report, known from results such as ">10000".
      const top = new Map(); if (isAssay && columns.some((c) => columns.some((o) => o !== c && o.symbol === c.symbol))) for (const r of rowsOf(t)) for (const c of columns) { const x = Assay.readValue(clean(r.row[c.col]), t.decimalComma); if (x.kind === 'above') top.set(c, Math.max(top.get(c) || 0, x.n)); }
      const ids = new Map();
      for (const r of rowsOf(t)) {
        const v = interval(t, r); if (!v) continue;
        if (r.text('rock')) v.hole.liths.push({ from: v.from, to: v.to, rock: r.text('rock'), line: v.line, table: t });
        else if (!isAssay) add(2, 'norock', t, v.hole.id, v.line, 'The rock type is blank.', 'The interval is empty on the drawings.');
        if (!isAssay) continue;
        const sample = r.text('sample');
        if (sample && ids.has(sample)) add(3, 'sample2', t, v.hole.id, v.line, `Sample ${sample} is also on line ${ids.get(sample)}.`, 'Both rows were used. One ID is probably wrong.');
        else if (sample) ids.set(sample, v.line);
        const values = new Map(), read = new Map(columns.map((c) => [c, Assay.readValue(clean(r.row[c.col]), t.decimalComma)]));
        for (const c of columns) {
          // Too high for the first test, or in the top quarter of its range: use the second test of the same element, if there is one.
          const first = read.get(c), near = first.kind === 'number' && top.has(c) && first.n >= top.get(c) * 0.75;
          const better = (near || first.kind === 'above') && c.unit ? columns.find((o) => o !== c && o.symbol === c.symbol && o.unit && read.get(o).kind === 'number' && (!near || UNIT_PPM[o.unit] > UNIT_PPM[c.unit])) : null;
          if (better) {
            values.set(c.element, { n: (read.get(better).n * UNIT_PPM[better.unit]) / UNIT_PPM[c.unit] * c.factor, text: null });
            v.over = [...(v.over || []), { c, better, near }];
            continue;
          }
          const x = read.get(c);
          if (x.kind === 'text') { add(2, 'notnumber', t, v.hole.id, v.line, `"${x.text}" in ${c.name} is not a number.`, 'It was treated as no result.'); continue; }
          if (x.kind === 'none') continue;
          // Below the limit counts as half the limit, the usual convention.
          const n = (x.kind === 'below' ? (x.n || 0) / 2 : x.n) * c.factor;
          values.set(c.element, { n, text: x.kind === 'number' ? null : x.text });
        }
        v.hole.assays.push({ from: v.from, to: v.to, sample, values, line: v.line, table: t, over: v.over });
      }
    }
    for (const hole of holes.values()) {
      for (const [name, label] of [['assays', 'Sample'], ['liths', 'Rock type']]) {
        hole[name].sort((a, b) => a.from - b.from || a.to - b.to);
        const keep = [];
        for (const v of hole[name]) {
          const last = keep[keep.length - 1];
          // Standards, blanks and duplicates are often listed at the depth of the sample beside them.
          if (last && name === 'assays' && v.from === last.from && v.to === last.to && v.sample !== last.sample) { add(1, 'repeat', v.table, hole.id, v.line, `Interval ${round(v.from)} to ${round(v.to)} ${U} is on line ${last.line} too, with another sample ID. It is probably a check sample (a standard, blank or duplicate).`, 'The first one was used. The other is judged under Control samples.'); continue; }
          if (last && v.from < last.to - 0.001) { add(3, 'overlap' + name, v.table, hole.id, v.line, `${label} interval ${round(v.from)} to ${round(v.to)} ${U} overlaps ${round(last.from)} to ${round(last.to)} ${U} on line ${last.line}.`, v.to > last.to + 0.001 ? `Only the part below ${metres(last.to)} was used from the second one.` : 'The second one was left out.'); if (v.to <= last.to + 0.001) continue; v.from = last.to; }
          if (last && v.from > last.to + 0.05) add(name === 'liths' ? 2 : 1, 'gap' + name, v.table, hole.id, v.line, `Nothing is recorded from ${round(last.to)} to ${round(v.from)} ${U} (${label.toLowerCase()} table).`, name === 'liths' ? 'The gap is empty on the drawings.' : 'The gap counts as zero grade in the intersections.');
          keep.push(v);
        }
        hole[name] = keep;
        if (name === 'assays') for (const v of keep) for (const { c, better, near } of v.over || []) add(1, `over${near ? 'near' : ''}${c.col}`, v.table, hole.id, v.line, `${c.symbol} was ${near ? 'close to the highest value' : 'too high'} for ${c.name}.`, `The result from ${better.name} was used instead.`);
      }
      if (!hole.depth) {
        const deepest = (list) => list.reduce((a, b) => Math.max(a, b), 0), logged = deepest([...hole.assays, ...hole.liths].map((v) => v.to)), last = hole.surveys[hole.surveys.length - 1];
        hole.depth = logged || last?.at || 0;
        if (logged && last && last.at > logged * 1.5) add(1, 'surveydeep', last.table, hole.id, last.line, `The last survey is at ${metres(last.at)}, far below the last sample at ${metres(logged)}.`, 'The hole was drawn to its last sample or rock interval only.');
      }
      const logged = hole.liths[hole.liths.length - 1];
      if (logged && logged.to < hole.depth - 0.5) add(1, 'short', logged.table, hole.id, logged.line, `The rock types stop at ${metres(logged.to)}, but the hole is ${metres(hole.depth)} deep.`, 'The rest of the hole has no rock type on the drawings.');
      if (hole.placed) hole.at = makePath([hole.e, hole.n, hole.z], hole.surveys);
      if (!hole.assays.length && of('assay').length) add(1, 'noassay', hole.table, hole.id, hole.line, 'This hole has no usable sample results.', 'It is drawn without grades.');
    }

    // Rock types, longest total length first, so colours stay the same everywhere.
    const rocks = new Map();
    for (const h of holes.values()) for (const v of h.liths) { const k = v.rock.toLowerCase(), r = rocks.get(k) || { key: k, name: v.rock, metres: 0 }; r.metres += v.to - v.from; rocks.set(k, r); v.key = k; }

    const all = [...holes.values()].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
    const lab = compareLab(tables, of('assay'));
    for (const e of elements) e.label = `${e.symbol}${e.unit ? ' ' + (e.unit === 'ppm' && ['Au', 'Ag', 'Pt', 'Pd'].includes(e.symbol) ? 'g/t' : e.unit) : ''}`;
    const labels = elements.map((e) => e.label);
    for (const e of elements) if (labels.filter((l) => l === e.label).length > 1) e.label += ` (${e.name})`;
    const usable = elements.filter((e) => all.some((h) => h.assays.some((a) => a.values.has(e))));
    return { unit: U, holes: all, elements: usable, rocks: [...rocks.values()].sort((a, b) => b.metres - a.metres), findings: merge(found), lab };
  }
  const UNIT_PPM = { ppb: 0.001, ppm: 1, 'g/t': 1, 'kg/t': 1000, '%': 10000, 'oz/t': 34.2857 };

  // The same problem on many lines of one hole becomes one item.
  function merge(found) {
    const groups = new Map();
    for (const f of found) { const k = [f.type, f.table, f.type === 'repeat' || /^over(near)?\d/.test(f.type) ? '' : f.hole].join('|'); groups.set(k, [...(groups.get(k) || []), f]); }
    const out = [], perType = new Map();
    for (const g of groups.values()) { const k = g[0].type + '|' + g[0].table; perType.set(k, [...(perType.get(k) || []), g]); }
    // The same problem in many holes usually has one cause, so it is one item too.
    const many = (g) => perType.get(g[0].type + '|' + g[0].table).length > 10;
    for (const same of perType.values()) if (same.length > 10) { const names = same.map((g) => g[0].hole); out.push({ ...same[0][0], hole: `${same.length} holes`, count: same.length, what: `${same[0][0].what} The same kind of problem is in ${same.length - 1} more holes: ${names.slice(1, 9).join(', ')}…` }); }
    for (const g of groups.values()) {
      if (many(g)) continue;
      if (g.length < (g[0].type === 'repeat' || /^over(near)?\d/.test(g[0].type) ? 2 : 4) && g[0].type !== 'unknown') { out.push(...g); continue; }
      const lines = g.map((f) => f.line).filter(Boolean);
      out.push(g.length === 1 ? g[0] : { ...g[0], hole: g.every((f) => f.hole === g[0].hole) ? g[0].hole : '', count: g.length, what: `${g[0].what} The same problem is on ${g.length - 1} more line${g.length > 2 ? 's' : ''}: ${lines.slice(1, 9).join(', ')}${lines.length > 9 ? '…' : ''}.` });
    }
    return out.sort((a, b) => b.level - a.level || String(a.hole).localeCompare(String(b.hole), 'en', { numeric: true }) || (a.line || 0) - (b.line || 0));
  }

  // Compares each assay table with the lab files, using the assay checker.
  function compareLab(tables, assays) {
    // Lab lines for the company's own control samples are judged by control.js, not looked for in the sample table.
    const ids = (role) => new Set(tables.filter((t) => t.role === role && t.map.sample >= 0).flatMap((t) => t.rows.slice(t.header + 1).map((r) => keyOf(r?.[t.map.sample])))), inTable = ids('assay'), hidden = new Set([...ids('control')].filter((id) => id && !inTable.has(id)));
    const without = (rows) => (hidden.size ? rows.map((r) => (r?.some((c) => hidden.has(keyOf(c))) ? [] : r)) : rows);
    const files = tables.filter((t) => t.role === 'lab').map((t) => ({ file: t.file, sheets: [{ name: t.sheet, rows: without(t.rows), decimalComma: t.decimalComma }], setup: {} }));
    if (!files.length || !assays.length) return null;
    const out = { values: 0, agreed: 0, matched: 0, findings: [], notes: [], errors: [], doubts: new Set() };
    for (const t of assays) {
      if (!(t.map.sample >= 0)) { out.errors.push(`${t.file} has no sample ID column, so it could not be compared with the lab.`); continue; }
      try {
        const r = Assay.check([{ name: t.sheet, rows: t.rows, decimalComma: t.decimalComma }], files, { id: t.map.sample, columns: Object.fromEntries(resultColumns(t.rows, t.header, t.map).filter((c) => c.below).map((c) => [c.col, { symbol: c.symbol, unit: c.unit }])) });
        out.values += r.summary.values; out.agreed += r.summary.agreed; out.matched += r.summary.matched; out.notes.push(...r.notes);
        if (!r.summary.matched) out.errors.push(`No sample in ${t.file} was found in the lab files.`);
        for (const f of r.findings) {
          out.findings.push({ ...f, file: t.file });
          if (f.level >= 2) for (const x of f.items || [f]) if (x.line && (x.element || f.element)) out.doubts.add(`${t.file}|${t.sheet || ''}|${x.line}|${x.element || f.element}`);
        }
      } catch (e) { out.errors.push(e.message); }
    }
    return out;
  }
  const inDoubt = (model, sample, element) => !!model.lab?.doubts.has(`${sample.table.file}|${sample.table.sheet || ''}|${sample.line}|${element.symbol}`);

  // ---- results ----
  function median(a) { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  const USUAL = { 'Au g/t': 0.5, 'Au ppm': 0.5, 'Au ppb': 500, 'Ag g/t': 30, 'Ag ppm': 30, 'Cu %': 0.3, 'Cu ppm': 3000, 'Zn %': 1, 'Zn ppm': 10000, 'Pb %': 1, 'Pb ppm': 10000, 'Ni %': 0.3, 'Ni ppm': 3000, 'Li2O %': 0.5, 'Sn %': 0.1, 'Sn ppm': 1000, 'W %': 0.1, 'W ppm': 1000 };
  function startCutoff(model, element) {
    const all = model.holes.flatMap((h) => h.assays.map((a) => a.values.get(element)?.n)).filter((n) => n > 0).sort((a, b) => a - b);
    const known = USUAL[`${element.symbol} ${element.unit}`] ?? USUAL[element.label];
    if (known && all.some((n) => n >= known)) return known;
    const high = all[Math.floor(all.length * 0.9)] || 1;
    return +high.toPrecision(1);
  }
  // The result to show first: a metal that is usually mined for, if any sample is rich enough, or else the first column.
  function mainElement(model) {
    // The metal with the most samples that reach a grade worth mining. A tie goes to the first in this list.
    const rich = (e) => model.holes.reduce((m, h) => h.assays.reduce((k, a) => k + ((a.values.get(e)?.n ?? 0) >= USUAL[`${e.symbol} ${e.unit}`] ? 1 : 0), m), 0);
    let best = null, most = 0;
    for (const s of ['Au', 'Cu', 'Ni', 'Zn', 'Pb', 'Sn', 'W', 'Li2O', 'Ag']) for (const e of model.elements) if (e.symbol === s && e.unit) { const n = rich(e); if (n > most) { most = n; best = e; } }
    // The same metal may have been tested twice, with the second test only on some samples. Use the fuller one.
    const tested = (e) => model.holes.reduce((m, h) => h.assays.reduce((k, a) => k + (a.values.has(e) ? 1 : 0), m), 0);
    if (best) best = model.elements.filter((e) => e.symbol === best.symbol && e.unit).reduce((a, e) => (tested(e) > tested(a) * 1.5 && rich(e) ? e : a), best);
    return best || model.elements[0] || null;
  }
  // Runs of samples at or above the cut-off, joined across short low-grade parts if the average stays above it.
  function intersections(model, element, { cutoff, minLength = 1, maxWaste = 2 }) {
    const out = [];
    for (const hole of model.holes) {
      const parts = [];
      let end = null;
      for (const a of hole.assays) {
        if (end !== null && a.from > end + 0.001) parts.push({ from: end, to: a.from, n: 0 });
        parts.push({ from: a.from, to: a.to, n: a.values.get(element)?.n ?? 0, sample: a });
        end = a.to;
      }
      let run = null, waste = [];
      const close = () => { if (run && run.to - run.from >= minLength - 1e-9) out.push(run); run = null; waste = []; };
      for (const p of parts) {
        const metal = p.n * (p.to - p.from);
        if (p.n >= cutoff && p.sample) {
          const extra = waste.reduce((s, w) => s + w.n * (w.to - w.from), 0);
          if (run && (run.metal + extra + metal) / (p.to - run.from) < cutoff) close();
          if (run) { run.metal += extra + metal; run.to = p.to; run.samples.push(...waste.filter((w) => w.sample).map((w) => w.sample), p.sample); run.gap = run.gap || waste.some((w) => !w.sample); }
          else run = { hole, from: p.from, to: p.to, metal, samples: [p.sample], gap: false };
          waste = [];
        } else if (run) { waste.push(p); if (p.to - run.to > maxWaste + 1e-9) close(); }
      }
      close();
    }
    for (const r of out) { r.length = r.to - r.from; r.grade = r.metal / r.length; r.doubt = r.samples.filter((s) => inDoubt(model, s, element)); }
    return out.sort((a, b) => b.metal - a.metal);
  }
  // Average grade of each rock type, weighted by length.
  function byRock(model, element) {
    const sums = new Map(model.rocks.map((r) => [r.key, { rock: r.name, key: r.key, metres: 0, metal: 0, max: 0, samples: 0 }]));
    for (const h of model.holes) for (const a of h.assays) {
      const v = a.values.get(element), seen = new Set(); if (!v) continue;
      for (const l of h.liths) { const m = Math.min(a.to, l.to) - Math.max(a.from, l.from); if (m <= 0) continue; const s = sums.get(l.key); s.metres += m; s.metal += m * v.n; s.max = Math.max(s.max, v.n); if (!seen.has(l.key)) { s.samples++; seen.add(l.key); } }
    }
    return [...sums.values()].filter((s) => s.metres > 0).map((s) => ({ ...s, grade: s.metal / s.metres })).sort((a, b) => b.grade - a.grade);
  }

  // ---- sections ----
  // The direction most angled holes point in, as left to right on the page (0 to 179).
  function sectionDirection(model) {
    let x = 0, y = 0, n = 0;
    const holes = model.holes.filter((h) => h.placed);
    for (const h of holes) { const v = h.surveys[0]; if (v.dip > -85) { x += Math.cos(2 * v.az * RAD); y += Math.sin(2 * v.az * RAD); n++; } }
    if (!n || Math.hypot(x, y) < n * 0.3) {
      // No common direction: cut across the long side of the drilled area.
      const e = mean(holes.map((h) => h.e)), m = mean(holes.map((h) => h.n));
      let a = 0, b = 0, c = 0;
      for (const h of holes) { a += (h.e - e) ** 2; b += (h.n - m) ** 2; c += (h.e - e) * (h.n - m); }
      x = -(b - a); y = -2 * c; if (!x && !y) x = -1;
    }
    return ((Math.round(Math.atan2(y, x) / RAD / 2) % 180) + 180) % 180;
  }
  const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  // Groups the holes into drill lines. Each section is a plane at a distance across the section direction.
  function sections(model, azimuth) {
    const holes = model.holes.filter((h) => h.placed); if (!holes.length) return { list: [], width: 0, origin: [0, 0] };
    const origin = [Math.min(...holes.map((h) => h.e)), Math.min(...holes.map((h) => h.n))];
    const across = [Math.cos(azimuth * RAD), -Math.sin(azimuth * RAD)];
    const off = (h) => (h.e - origin[0]) * across[0] + (h.n - origin[1]) * across[1];
    const at = holes.map((h) => ({ h, d: off(h) })).sort((a, b) => a.d - b.d);
    const gaps = at.slice(1).map((v, i) => v.d - at[i].d), sorted = [...gaps].sort((a, b) => a - b);
    let split = Infinity, jump = 2.5;
    for (let i = 1; i < sorted.length; i++) { const r = sorted[i] / Math.max(sorted[i - 1], 1); if (sorted[i] > 5 && r > jump) { jump = r; split = sorted[i] * 0.999; } }
    if (split === Infinity && sorted.length && sorted[0] > 5) split = 0;
    const groups = [[at[0]]];
    gaps.forEach((g, i) => { if (g >= split) groups.push([]); groups[groups.length - 1].push(at[i + 1]); });
    // Holes that are scattered rather than drilled in lines: cut evenly spaced sections instead.
    const spreadAll = at[at.length - 1].d - at[0].d, inside = (g) => g[g.length - 1].d - g[0].d;
    if (at.length > 6 && (groups.some((g) => g.length > 4 && inside(g) > spreadAll * 0.25) || groups.length > 40)) {
      const n = Math.max(3, Math.min(30, Math.round(at.length / 8))), size = spreadAll / n, bins = Array.from({ length: n }, () => []);
      for (const v of at) bins[Math.min(n - 1, Math.floor((v.d - at[0].d) / size))].push(v);
      const even = bins.map((g, i) => ({ offset: at[0].d + (i + 0.5) * size, holes: g.map((v) => v.h.id).sort(byName) })).filter((v) => v.holes.length);
      return { list: even, origin, width: Math.ceil(size) + 1, even: true };
    }
    const list = groups.map((g) => ({ offset: mean(g.map((v) => v.d)), holes: g.map((v) => v.h.id).sort(byName) }));
    if (list.length > 1 && byName(list[0].holes[0], list[list.length - 1].holes[0]) > 0) list.reverse();
    const spacing = list.slice(1).map((s, i) => Math.abs(s.offset - list[i].offset));
    const spread = at[at.length - 1].d - at[0].d;
    return { list, origin, width: Math.max(10, Math.round(spacing.length ? Math.min(...spacing, Math.max(U === 'ft' ? 200 : 60, 2.4 * Math.max(...groups.map((g) => { const m = mean(g.map((v) => v.d)); return Math.max(...g.map((v) => Math.abs(v.d - m))); })))) : spread * 1.2 + 20)) };
  }
  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const compass = (az) => COMPASS[Math.round((((az % 360) + 360) % 360) / 45) % 8];

  const compassName = (az) => ({ N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' })[compass(az)];

  // Every sample with the coordinates of its middle, for use in other software.
  function samplesCsv(model) {
    const rows = [['Hole_ID', 'From_m', 'To_m', 'Sample_ID', 'Easting', 'Northing', 'Elevation', 'Rock', ...model.elements.map((e) => e.label.replace(/ /g, '_'))]];
    for (const h of model.holes) for (const a of h.assays) {
      const mid = (a.from + a.to) / 2, p = h.placed ? h.at(mid).map((v) => v.toFixed(2)) : ['', '', ''];
      rows.push([h.id, a.from, a.to, a.sample, ...p, h.liths.find((l) => l.from <= mid && l.to > mid)?.rock || '', ...model.elements.map((e) => { const v = a.values.get(e); return v ? v.text || +v.n.toPrecision(6) : ''; })]);
    }
    return toCsv(rows);
  }
  function toCsv(rows) {
    const safe = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d.]+$/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return '\ufeff' + rows.map((r) => r.map(safe).join(',')).join('\r\n') + '\r\n';
  }

  const api = { FIELDS, ROLES, recognise, mapColumns, missingFields, resultColumns, build, makePath, intersections, byRock, startCutoff, mainElement, sectionDirection, sections, compass, compassName, inDoubt, samplesCsv, toCsv };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Drill = api;
})(globalThis);
