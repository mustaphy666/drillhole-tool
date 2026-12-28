// Compares a project's assay table with the lab's original results. Pure logic: rows in, findings out.
(function (root) {
  'use strict';

  const ELEMENTS = new Set(('Ag Al As Au B Ba Be Bi Br C Ca Cd Ce Cl Co Cr Cs Cu Dy Er Eu F Fe Ga Gd Ge Hf Hg Ho I In Ir K La Li Lu Mg Mn Mo ' +
    'N Na Nb Nd Ni Os P Pb Pd Pr Pt Rb Re Rh Ru S Sb Sc Se Si Sm Sn Sr Ta Tb Te Th Ti Tl Tm U V W Y Yb Zn Zr ' +
    'SiO2 Al2O3 Fe2O3 FeO CaO MgO Na2O K2O TiO2 MnO P2O5 Cr2O3 BaO SrO Li2O U3O8 WO3 V2O5 Nb2O5 Ta2O5 SO3 LOI').split(' '));
  const BY_LOWER = new Map([...ELEMENTS].map((e) => [e.toLowerCase(), e]));

  for (const [name, symbol] of Object.entries({ gold: 'Au', silver: 'Ag', copper: 'Cu', lead: 'Pb', zinc: 'Zn', nickel: 'Ni', cobalt: 'Co', iron: 'Fe', lithium: 'Li', uranium: 'U',
    tin: 'Sn', tungsten: 'W', molybdenum: 'Mo', arsenic: 'As', platinum: 'Pt', palladium: 'Pd', antimony: 'Sb', manganese: 'Mn', sulphur: 'S', sulfur: 'S' })) BY_LOWER.set(name, symbol);

  // How many ppm one of each unit is worth. oz/t is troy ounces per short ton.
  const UNITS = { ppb: 0.001, ppm: 1, 'g/t': 1, 'kg/t': 1000, '%': 10000, 'oz/t': 34.2857 };
  const UNIT_WORDS = [
    [/^(ppb|ug\/kg|µg\/kg|mg\/t)$/i, 'ppb'], [/^(ppm|mg\/kg|ug\/g|µg\/g)$/i, 'ppm'], [/^(g\/t|g\/tonne|gpt|g_t|gt|grams?\/tonne)$/i, 'g/t'],
    [/^(kg\/t|kgt)$/i, 'kg/t'], [/^(%|pct|percent|wt ?%|wt_?pct|perc)$/i, '%'], [/^(oz\/t|oz\/ton|opt|ozt)$/i, 'oz/t'],
  ];
  const UNIT_IN_HEADER = /(^|[^a-z])(ppb|ppm|kg\/t|g\/tonne|g\/t|gpt|g_t|wt ?%|wt_?pct|pct|percent|%|oz\/ton|oz\/t|opt)(?![a-z])/i;
  const NOT_A_RESULT = /repeat|\brpt|dup|check|std ?dev|stdev|error|flag|limit|\bldl\b|\blod\b|comment|date|lab_?name|qualif|(^|[^a-z])(eq|equiv\w*|recovery|rec)([^a-z]|$)|rp\d+$/i;
  const NOT_A_SAMPLE = new Set(['description', 'units', 'unit', 'method', 'methods', 'scheme', 'detection', 'detectionlimit', 'lowerdetection', 'lowerlimit', 'upperlimit', 'upperdetection', 'ldl', 'udl', 'lod', 'dl', 'analyte', 'element', 'elements', 'symbol', 'mdl', 'datafieldnames']);
  const NO_RESULT = new Set(['', '*', '-', '--', 'na', 'n/a', '#n/a', 'nan', 'null', 'none', 'ns', 'nss', 'is', 'i.s.', 'lnr', 'nr', 'n.a.', 'not assayed', 'not sampled', 'no sample', 'pending']);
  const MISSING_CODES = new Set([-99, -999, -9999, -99999, -555, -5555]);

  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const word = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const unitOf = (s) => UNIT_WORDS.find(([re]) => re.test(clean(s)))?.[1] || null;

  function readHeader(text) {
    const header = clean(text);
    if (!header || NOT_A_RESULT.test(header)) return null;
    // "AUPPB" and "Al203" (typed with a zero) are common in older tables.
    const glued = /^([A-Za-z]{1,2})(ppb|ppm|pct|gpt)$/i.exec(header);
    if (glued && BY_LOWER.has(glued[1].toLowerCase())) return { symbol: BY_LOWER.get(glued[1].toLowerCase()), unit: unitOf(glued[2]) };
    // A heading that names two different units says nothing certain about either.
    const units = new Set([...header.matchAll(new RegExp(UNIT_IN_HEADER, 'gi'))].map((m) => unitOf(m[2])).filter(Boolean));
    const unit = units.size === 1 ? [...units][0] : null;
    const words = header.replace(/^(Al|Fe|Cr)203(?!\d)/i, '$12O3').replace(/^LOI[ _-]?\d+/i, 'LOI').split(/[^A-Za-z0-9]+/).filter(Boolean);
    let symbol = ELEMENTS.has(words[0]) ? words[0] : null;
    if (!symbol && (unit || words.length === 1) && words[0] && !/^(as|in|i|y|n|no)$/i.test(words[0])) symbol = BY_LOWER.get(words[0].toLowerCase()) || null;
    if (!symbol && unit) symbol = /^(as|in|y|n|i)$/i.test(words[0] || '') ? BY_LOWER.get(words[0].toLowerCase()) : null;
    if (!symbol && unit) { // "ME-ICP61 Ag ppm": the lab's method comes first
      const inside = words.slice(1).filter((w) => ELEMENTS.has(w));
      if (inside.length === 1) symbol = inside[0];
    }
    if (!symbol) return null;
    // "Au Name" or "Cu notes" is not a column of results: every other word must be a unit or look like a lab method.
    const rest = words.filter((w) => BY_LOWER.get(w.toLowerCase()) !== symbol);
    if (!unit && rest.some((w) => !/\d/.test(w) && !/^(ME|FA|AA|AAS|ICP|MS|OES|XRF|OG|best|final|assay|grade|value|result)$/i.test(w))) return null;
    return { symbol, unit };
  }

  // ---- finding the sample column, the element columns and the rows that describe them ----
  const LETTERS = (s) => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ID_HEADER = /^(client|company|customer|your|original|field)?(sample|samp|smp|smpl)s?(id|no|num|number|name|code|tag|ref|reference|label|identification|identifier|description)?s?$|^clientid$|^(id|no|num|numero|codigo|cod)?(de|da)?(la)?(muestra|amostra|echantillon)s?(id|no)?$/;
  // Higher wins when a file has more than one such column, for example "Sample ID" and "Sample description".
  const idRank = (cell) => {
    const w = LETTERS(cell);
    if (!ID_HEADER.test(w)) return 0;
    return /description$/.test(w) ? 1 : /^(client|company|customer|your)/.test(w) ? 4 : /(id|no|num|number|identification|identifier)$/.test(w) ? 3 : 2;
  };
  function idColumn(row) {
    let best = -1, rank = 0;
    row.forEach((cell, col) => { const r = idRank(cell); if (r > rank) { rank = r; best = col; } });
    return best;
  }
  const ANALYTE_LABEL = /^(analyte|element|parameter|component|determinand|elemento|elementname)s?(symbol|name|code)?$/;
  const VALUE_LABEL = /^(value|result|assayvalue|assayresult|analysisresult|finalvalue|finalresult|reportedvalue|reportedresult|resultvalue|concentration|grade)s?$/;
  const UNIT_LABEL = /^(unit|units|unitsymbol|uom|unitofmeasure|unitsofmeasure|resultunit|resultunits|analyteunit|valueunit)$/;
  const METHOD_LABEL = /^(method|methods|methodcode|analysismethod|analyticalmethod|analysiscode|labmethod|scheme|assaycode)$/;
  const LIMIT_LABEL = /^(detection|detectionlimit|lowerdetection|lowerdetectionlimit|lowerlimit|methoddetectionlimit|reportinglimit|ldl|lld|lod|mdl|dl|rl)$/;
  const isLabel = (s) => { const w = LETTERS(s); return NOT_A_SAMPLE.has(w) || ANALYTE_LABEL.test(w) || UNIT_LABEL.test(w) || METHOD_LABEL.test(w) || LIMIT_LABEL.test(w); };
  // The Australian and New Zealand reporting files: H rows describe the table, D rows hold it, EOF ends it.
  const recordCode = (row) => /^(H\d{3,4}|D|EOF)$/i.exec(clean((row || [])[0]))?.[1].toUpperCase() || '';

  const applyChoice = (choice, col, header) => (choice?.[col] ? (choice[col].symbol ? { symbol: choice[col].symbol, unit: choice[col].unit || null } : null) : header);

  function elementColumns(row, idAt, choice, coded) {
    const names = row.map(clean), hasX = names.some((n) => /^x$/i.test(n));
    const found = [];
    names.forEach((name, col) => {
      if (col === idAt || (coded && col === 0)) return;
      const h = name ? readHeader(name) : null;
      const bareLetter = h && !h.unit && (h.symbol === 'N' || (h.symbol === 'Y' && hasX));
      const use = applyChoice(choice, col, bareLetter ? null : h);
      if (use) found.push({ ...use, col, name: name || use.symbol, chosen: !!choice?.[col] });
    });
    return found;
  }

  // Which row names the columns? Returns { row, id, long } or null.
  function findHeader(rows, coded) {
    const at = (i) => rows[i] || [];
    for (let i = 0; i < rows.length; i++) {
      const row = at(i);
      if (coded && !/^H1\d{3}$/.test(recordCode(row))) continue;
      const id = idColumn(row);
      if (id < 0) continue;
      const words = row.map(LETTERS);
      const analyte = words.findIndex((w) => ANALYTE_LABEL.test(w)), value = words.findIndex((w) => VALUE_LABEL.test(w));
      if (analyte >= 0 && value >= 0) return { row: i, id, long: { analyte, value, unit: words.findIndex((w) => UNIT_LABEL.test(w)), method: words.findIndex((w) => METHOD_LABEL.test(w)) } };
      if (elementColumns(row, id, null, coded).length) return { row: i, id };
    }
    // Certificates with no sample heading: a row of elements, next to rows labelled Unit, Method or Detection limit.
    let best = null;
    for (let i = 0; i < Math.min(rows.length, 200); i++) {
      const row = at(i), found = elementColumns(row, -1, null, coded);
      if (!found.length) continue;
      const first = Math.min(...found.map((c) => c.col));
      const label = row.findIndex((c, col) => col < first && ANALYTE_LABEL.test(LETTERS(c)));
      let units = false;
      for (let j = Math.max(0, i - 6); j <= i + 6; j++) {
        const cells = j === i ? [] : found.map((c) => clean(at(j)[c.col])).filter(Boolean);
        if (cells.length && cells.every(unitOf)) units = true;
      }
      if (label < 0 && !units) continue;
      const data = [];
      for (let j = i + 1; j < rows.length && data.length < 60; j++) if (found.some((c) => /\d/.test(clean(at(j)[c.col]))) && !at(j).slice(0, first).some(isLabel)) data.push(at(j));
      if (!data.length) continue;
      const order = [...new Set([label, ...Array(first).keys()])].filter((c) => c >= 0);
      const distinct = (c) => new Set(data.map((r) => clean(r[c])).filter(Boolean)).size;
      // A heading that sits with the sample column, such as "Sample" one row lower, settles it.
      const named = order.find((c) => [-4, -3, -2, -1, 1, 2, 3, 4, 5, 6].some((d) => idRank(at(i + d)[c])));
      const id = named ?? order.find((c) => distinct(c) >= data.length * 0.5);
      // A row labelled "Analyte" beats one that only looks like elements, such as a row of methods.
      const score = found.length + (label >= 0 ? 1000 : 0);
      if (id !== undefined && score > (best?.score || 0)) best = { row: i, id, score };
    }
    return best;
  }

  // Reads the unit, method and detection limit rows around the heading into the columns.
  function describeColumns(rows, headerRow, columns, coded) {
    const nearby = [-1, 1, -2, 2, -3, 3, -4, 4, -5, 5, 6].map((d) => headerRow + d).filter((j) => rows[j]);
    const first = Math.min(...columns.map((c) => c.col));
    for (const j of nearby) {
      const row = rows[j], code = recordCode(row);
      if (coded && code !== 'D' && !/^H1\d{3}$/.test(code)) continue;
      const cells = columns.map((c) => clean(row[c.col]));
      const filled = cells.filter(Boolean);
      if (!filled.length) continue;
      const label = row.slice(0, first).map(LETTERS).find((w) => UNIT_LABEL.test(w) || METHOD_LABEL.test(w) || LIMIT_LABEL.test(w)) || '';
      const kind = METHOD_LABEL.test(label) || code === 'H1002' ? 'method' : LIMIT_LABEL.test(label) || code === 'H1003' ? 'limit'
        : filled.every(unitOf) ? 'unit' : UNIT_LABEL.test(label) || code === 'H1001' ? 'unit' : j === headerRow - 1 && !coded && filled.some((c) => /[A-Za-z].*\d/.test(c)) ? 'method' : null;
      columns.forEach((c, k) => {
        if (kind === 'unit' && !c.unit && !c.chosen) c.unit = unitOf(cells[k]);
        if (kind === 'method' && !c.method && /[A-Za-z]/.test(cells[k])) c.method = cells[k];
        if (kind === 'limit' && c.limit === undefined && /^<?\s*[\d.]+$/.test(cells[k])) c.limit = Number(cells[k].replace(/^<?\s*/, ''));
      });
    }
    for (const c of columns) c.method = c.method || /[A-Z]{2,}[-_ ]?[A-Z]*\d+\w*/.exec(c.name)?.[0] || '';
  }

  // One result per line: turned into one row per sample, with a made-up column for each element, unit and method.
  function readLong(rows, header, choice, idAt, coded) {
    const { analyte, value, unit, method } = header.long;
    const byName = new Map(), records = [], byId = new Map(), ignored = new Set();
    let blankIds = 0;
    for (let i = header.row + 1; i < rows.length; i++) {
      const row = rows[i] || [], name = clean(row[analyte]);
      if (!name || (coded && recordCode(row) !== 'D')) continue;
      const u = unit >= 0 ? clean(row[unit]) : '', m = method >= 0 ? clean(row[method]) : '', key = [name, u, m].join('|');
      if (!byName.has(key)) {
        const col = byName.size, h = readHeader(name), use = applyChoice(choice, col, h && { ...h, unit: h.unit || unitOf(u) });
        byName.set(key, { col, name: [name, u, m].filter(Boolean).join(' '), example: clean(row[value]), ...(use || { symbol: null, unit: null }), method: m });
      }
      const column = byName.get(key);
      if (!column.symbol) { ignored.add(name); continue; }
      const id = clean(row[idAt]);
      if (!id) { if (clean(row[value])) blankIds++; continue; }
      const mine = byId.get(id) || [];
      let record = mine.find((r) => !(column.col in r.lines));
      if (!record) { record = { id, line: i + 1, row: [], lines: {}, extra: mine.length > 0 }; mine.push(record); byId.set(id, mine); records.push(record); }
      record.row[column.col] = clean(row[value]);
      record.lines[column.col] = i + 1;
    }
    const all = [...byName.values()], columns = all.filter((c) => c.symbol);
    // A second line for the same result makes a second record, which holds only that result.
    for (const r of records) r.columns = r.extra ? columns.filter((c) => c.col in r.lines) : columns;
    return { records, columns, all, blankIds, ignored: [...ignored] };
  }

  // sheet: { rows, decimalComma }. setup holds what the person corrected: { header, id, columns: { col: { symbol, unit } } }.
  // -> { records: [{ id, line, row, columns }], columns, ... }. Cells are read later, by cellOf, so wide files stay light.
  function readTable(sheet, setup = {}) {
    const { rows } = sheet, coded = rows.some((r) => recordCode(r) === 'D') && rows.some((r) => /^H1\d{3}$/.test(recordCode(r)));
    const auto = findHeader(rows, coded);
    let header = auto;
    if (setup.header !== undefined && setup.header !== auto?.row) header = { row: setup.header, id: Math.max(0, idColumn(rows[setup.header] || [])) };
    const width = rows.slice(0, 300).reduce((w, r) => Math.max(w, r?.length || 0), 0);
    if (!header) {
      // Nothing recognised: suggest the fullest row of words, so the person can put it right.
      let best = 0, most = -1;
      rows.slice(0, 60).forEach((r, i) => { const n = (r || []).filter((c) => /[A-Za-z]/.test(clean(c))).length; if (n > most) { most = n; best = i; } });
      header = { row: best, id: setup.id ?? -1, guessed: true };
    }
    const idAt = setup.id ?? header.id, base = { header: header.row, id: idAt, long: !!header.long, valueColumn: header.long?.value, guessed: !!header.guessed, decimalComma: sheet.decimalComma };
    const head = rows[header.row] || [];
    const seen = (col) => { for (let i = header.row + 1; i < rows.length && i < header.row + 200; i++) { const t = clean((rows[i] || [])[col]); if (t && /\d/.test(t) && !unitOf(t) && !(coded && recordCode(rows[i]) !== 'D') && !(rows[i] || []).slice(0, col).some(isLabel)) return t; } return clean((rows[header.row + 1] || [])[col]); };
    const idChoices = Array.from({ length: width }, (_, col) => ({ col, name: clean(head[col]), example: seen(col) })).filter((c) => (c.name || c.example) && !(coded && c.col === 0));
    if (header.long) {
      const long = readLong(rows, header, setup.columns, idAt, coded);
      return { ...base, ...long, idChoices };
    }

    let columns = null, blankIds = 0;
    const columnsFound = [], records = [];
    const useHeader = (i) => {
      columns = elementColumns(Array.from({ length: Math.max(width, rows[i].length) }, (_, c) => rows[i][c]), idAt, setup.columns, coded);
      if (columns.length) describeColumns(rows, i, columns, coded);
      for (const c of columns) c.key = columnsFound.push(c);
    };
    if (idAt >= 0 && rows[header.row]) useHeader(header.row);
    if (columns?.length) for (let i = header.row + 1; i < rows.length; i++) {
      const row = rows[i] || [];
      if (coded && recordCode(row) !== 'D') continue;
      const id = clean(row[idAt]);
      // The heading can come again further down, for example where two certificates were pasted together.
      if (idRank(id)) { const again = elementColumns(row, idAt, null, coded); if (again.length) useHeader(i); continue; }
      const filled = columns.map((c) => clean(row[c.col])).filter(Boolean);
      if (!id) { if (filled.some((t) => /\d/.test(t) && !unitOf(t)) && !row.some(isLabel) && !(i < header.row + 7 && filled.every((t) => /[A-Za-z].*\d/.test(t)))) blankIds++; continue; }
      if (isLabel(id) || (filled.length && filled.every(unitOf))) continue;
      if (i < header.row + 7 && row.slice(0, columns[0].col).some(isLabel)) continue;
      // A section title inside a certificate, such as "Pulp Duplicates", is not a sample.
      if (!/\d/.test(id) && row.filter((c) => clean(c)).length === 1) continue;
      records.push({ id, line: i + 1, row, columns });
    }
    const chosen = new Map(columnsFound.map((c) => [c.col, c]));
    const all = idChoices.filter((c) => c.col !== idAt).map((c) => { const f = chosen.get(c.col); return { ...c, name: c.name || f?.name || '', symbol: f?.symbol || null, unit: f?.unit || null }; });
    return { ...base, records, columns: columnsFound, all, idChoices, blankIds, ignored: all.filter((c) => !c.symbol).map((c) => c.name) };
  }

  // Reads the sheet the person chose, or else the one with the most samples.
  function inspect(sheets, setup = {}) {
    const usable = sheets.map((s, index) => ({ ...s, index })).filter((s) => s.rows.length && (setup.sheet === undefined || s.index === setup.sheet));
    if (!usable.length) return null;
    const read = usable.map((s) => ({ sheet: s.name, sheetIndex: s.index, ...readTable(s, setup) }));
    const best = read.reduce((a, b) => (b.records.length > a.records.length ? b : a));
    best.others = setup.sheet === undefined ? read.filter((t) => t.records.length).length - 1 : 0;
    best.sheets = sheets.map((s, index) => ({ index, name: s.name })).filter((s) => sheets[s.index].rows.length);
    for (const r of best.records) r.decimalComma = best.decimalComma;
    return best;
  }

  function cellOf(record, column) {
    if (!record.columns.includes(column)) return null;
    const text = clean(record.row[column.col]);
    return { text, value: readValue(text, record.decimalComma, column.limit), line: record.lines?.[column.col] ?? record.line };
  }

  // Words for "too low to measure". Some labs write X.
  const TOO_LOW = /^(<\s*)?(lod|ldl|dl|lld|mdl|bdl|b\.d\.l\.?|bd|nd|n\.d\.?|below detection|not detected|x)$|^<$/i;

  function readValue(text, decimalComma, limit) {
    let t = clean(text);
    if (/^\d+(\.\d+)?$/.test(t)) return { kind: 'number', n: +t, step: 10 ** -(t.includes('.') ? t.length - t.indexOf('.') - 1 : 0), digits: t, text: t };
    if (TOO_LOW.test(t)) return { kind: 'below', text: t, ...(limit > 0 ? { n: limit, step: 0, digits: String(limit) } : {}) };
    if (NO_RESULT.has(t.toLowerCase())) return { kind: 'none', text: t };
    const m = /^([<>≤≥]?)\s*([-+]?)([\d.,]+(?:e[-+]?\d+)?)$/i.exec(t);
    if (!m) return { kind: 'text', text: t };
    let digits = m[3];
    if (decimalComma && /^\d*,\d+(e[-+]?\d+)?$/i.test(digits)) digits = digits.replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(digits)) digits = digits.replace(/,/g, '');
    const n = Number(digits);
    if (!Number.isFinite(n)) return { kind: 'text', text: t };
    // Size of the last written digit, used to recognise rounding.
    const [mantissa, exp] = digits.toLowerCase().split('e');
    const step = 10 ** (-(mantissa.split('.')[1] || '').length + (+exp || 0));
    const v = { n, step, digits, text: t };
    if (m[1] === '<' || m[1] === '≤') return { ...v, kind: 'below' };
    if (m[1] === '>' || m[1] === '≥') return { ...v, kind: 'above' };
    if (m[2] === '-') return n === 0 ? { ...v, kind: 'number' } : MISSING_CODES.has(-n) ? { kind: 'none', text: t } : { ...v, kind: 'below', negative: true };
    return { ...v, kind: 'number' };
  }

  // ---- comparing two values ----
  const near = (a, b, rel) => Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)) + 1e-12;
  const significant = (v) => v.digits.toLowerCase().split('e')[0].replace('.', '').replace(/^0+/, '').length;
  const show = (n) => String(Number(n.toPrecision(6)));

  // Same number once rounding is allowed for: "0.234" and "0.23".
  function sameRounded(lab, table, factor) {
    const inTable = lab.n * factor;
    const slack = Math.max(table.step, lab.step * factor) / 2;
    return Math.abs(inTable - table.n) <= slack * (1 + 1e-6) + 1e-12;
  }
  function multipleOf(lab, table, factor, times) {
    const target = lab.n * factor * times;
    if (near(target, table.n, 0.002)) return true;
    return significant(table) >= 2 && Math.abs(target - table.n) <= table.step / 2 * (1 + 1e-6) && near(target, table.n, 0.03);
  }

  function editKind(a, b) {
    if (a.length === b.length) {
      const diff = [...a].map((ch, i) => (ch === b[i] ? -1 : i)).filter((i) => i >= 0);
      if (diff.length === 1) return 'digit';
      if (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return 'swap';
      return null;
    }
    const [long, short] = a.length > b.length ? [a, b] : [b, a];
    if (long.length !== short.length + 1) return null;
    for (let i = 0; i < long.length; i++) if (long.slice(0, i) + long.slice(i + 1) === short) return 'missing';
    return null;
  }

  // Unit slips that can affect a whole column.
  const COLUMN_FACTORS = [
    [10000, 'ppm entered as %'], [1 / 10000, '% entered as ppm'],
    [1000, 'ppb entered as ppm (or g/t)'], [1 / 1000, 'ppm (or g/t) entered as ppb'],
    [34.2857, 'g/t entered as oz/t'], [1 / 34.2857, 'oz/t entered as g/t'],
    [100, 'the decimal point moved two places'], [1 / 100, 'the decimal point moved two places'],
    [10, 'the decimal point moved one place'], [1 / 10, 'the decimal point moved one place'],
  ];

  // lab and table are values from readValue; factor turns the lab's unit into the table's unit.
  // Returns null when they agree, or { type, level, cause }.
  function compareValues(lab, table, factor) {
    const limit = lab.kind === 'none' || lab.kind === 'text' ? 0 : lab.n * factor;
    if (table.kind === 'text') return lab.kind === 'text' && lab.text.toLowerCase() === table.text.toLowerCase() ? null : { type: 'value', level: 2, cause: 'The table has text here that cannot be read as a result.' };
    if (lab.kind === 'text') return table.kind === 'none' ? null : { type: 'value', level: 2, cause: 'The lab file has text here instead of a result, so this value could not be checked.' };
    if (lab.kind === 'none' && !lab.text && table.kind !== 'none') return { type: 'missing', level: 2, cause: 'The table has a result, but it is blank in the lab file. The result may come from another lab file.' };
    if (lab.kind === 'none') return table.kind === 'none' ? null : { type: 'value', level: 3, cause: 'The table has a result, but the lab file has none for this sample.' };
    if (table.kind === 'none' && lab.kind === 'below') return { type: 'limit', level: 1, cause: 'The lab found too little to measure, but the table is blank. A blank can also mean "not tested", so it is safer to keep what the lab wrote.' };
    if (table.kind === 'none') return { type: 'missing', level: 2, cause: 'The lab has a result, but it is blank in the table.' };

    // "Below detection" with no number, for example "BDL".
    if (lab.kind === 'below' && lab.n === undefined) {
      if (table.kind === 'below') return null;
      if (table.kind === 'above') return { type: 'value', level: 3, cause: 'The lab says too low to measure, but the table says above the upper limit.' };
      return { type: 'limit', level: 2, cause: 'The lab only says "too low to measure" and does not give its limit, but the table shows a number.' };
    }
    if (table.kind === 'below' && table.n === undefined) {
      return lab.kind === 'below' ? null : { type: 'value', level: lab.kind === 'above' ? 3 : 2, cause: 'The lab gave a result, but the table only says it was too low to measure.' };
    }

    if (lab.kind === 'below') {
      if (table.kind === 'below') return near(limit, table.n, 0.01) || sameRounded(lab, table, factor) ? null : { type: 'limit', level: 1, cause: 'Both say "too low to measure", but with different limits.' };
      if (table.kind === 'above') return { type: 'value', level: 3, cause: 'The lab says too low to measure, but the table says above the upper limit.' };
      if (near(table.n, limit / 2, 0.001)) return { type: 'limit', level: 1, cause: 'The lab could not measure this (it was below the limit). The table shows half the limit, which is a common habit, but it looks like a real result.' };
      if (table.n <= limit * 1.0001) return { type: 'limit', level: 1, cause: 'The lab could not measure this (it was below the limit), but the table shows it as a normal number.' };
      return { type: 'value', level: 3, cause: 'The lab found less than its limit, but the table shows a higher result.' };
    }
    if (lab.kind === 'above') {
      if (table.kind === 'above') return near(limit, table.n, 0.01) ? null : { type: 'limit', level: 1, cause: 'Both say "above the upper limit", but with different limits.' };
      if (table.kind === 'below' || table.n < limit * 0.9999) return { type: 'value', level: 3, cause: 'The lab found more than its upper limit, but the table shows a lower result.' };
      if (near(table.n, limit, 0.0001)) return { type: 'limit', level: 2, cause: 'The lab found more than its upper limit, but the table shows the limit as if it were the exact result.' };
      return { type: 'value', level: 2, cause: 'The lab file only says "more than its upper limit". The table value may come from a second test, so look for that certificate.' };
    }
    if (table.kind === 'below') {
      return lab.n * factor <= table.n * 1.0001 ? { type: 'limit', level: 1, cause: 'The lab gave a number, but the table shows it as too low to measure.' }
        : { type: 'value', level: 3, cause: 'The lab gave a higher result, but the table shows it as too low to measure.' };
    }
    if (table.kind === 'above') return { type: 'value', level: 2, cause: 'The lab gave an exact number, but the table only shows an upper limit.' };

    const inTable = lab.n * factor;
    if (near(inTable, table.n, 0.0005)) return null;
    const rounded = sameRounded(lab, table, factor);
    if (rounded && near(inTable, table.n, 0.02)) return null;
    if (rounded) return { type: 'rounding', level: 1, cause: 'Probably rounded, which changed the value by more than 2%.' };

    if (factor !== 1 && near(lab.n, table.n, 0.0005)) return { type: 'unit', level: 3, likely: true, cause: 'The number is the same, but the units are different. One of the two units is probably wrong.' };
    for (const times of [10, 100, 0.1, 0.01]) if (multipleOf(lab, table, factor, times)) return { type: 'value', level: 3, likely: true, cause: `Possible decimal error: the table is ${times > 1 ? times + ' times too high' : Math.round(1 / times) + ' times too low'}.` };
    for (const times of [1000, 0.001]) if (multipleOf(lab, table, factor, times)) return { type: 'unit', level: 3, likely: true, cause: 'Possible unit mix-up (ppm and ppb): the values differ 1,000 times.' };
    for (const times of [10000, 0.0001]) if (multipleOf(lab, table, factor, times)) return { type: 'unit', level: 3, likely: true, cause: 'Possible unit mix-up (% and ppm): the values differ 10,000 times.' };
    for (const times of [34.2857, 1 / 34.2857]) if (multipleOf(lab, table, factor, times)) return { type: 'unit', level: 3, likely: true, cause: 'Possible unit mix-up (g/t and oz/t).' };
    const level = near(inTable, table.n, 0.1) ? 2 : 3;
    const kind = factor === 1 ? editKind(lab.digits, table.digits) : null;
    const typing = { swap: 'Two digits look swapped.', digit: 'One digit is different, so this may be a typing mistake.', missing: 'One digit looks missing or added, so this may be a typing mistake.' }[kind];
    return { type: 'value', level, typing: !!typing, cause: typing || 'The numbers do not match. No clear cause found.' };
  }

  // ---- matching samples ----
  const exactId = (id) => id.toUpperCase();
  const looseId = (id) => { const s = id.toUpperCase().replace(/[\s\-_./\\*#]/g, ''); return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s; };
  // Handwritten or scanned labels: the letter S is read as 5, O as 0, and so on.
  const LOOK_ALIKE = { S: '5', O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', B: '8', G: '6' };
  const lookAlikeId = (id) => looseId(id).replace(/[SOQDILZBG]/g, (c) => LOOK_ALIKE[c]);
  const lookAlikes = (a, b) => {
    const x = looseId(a), y = looseId(b), pairs = new Set();
    for (let i = 0; i < x.length && x.length === y.length; i++) if (x[i] !== y[i]) pairs.add([x[i], y[i]].sort((p, q) => (/\d/.test(p) ? 1 : 0) - (/\d/.test(q) ? 1 : 0)).join(' and '));
    return [...pairs].join(', ');
  };
  function group(records, key) {
    const map = new Map();
    for (const r of records) { const k = key(r.id); if (map.has(k)) map.get(k).push(r); else map.set(k, [r]); }
    return map;
  }

  // How labs name their own standards, blanks and repeats.
  const QC_NAME = /(^|[^a-z])(blank|blk|blanco|standard|std|crm|oreas|geostats|dup|duplicate|repeat|rpt|rep|replicate|orig|meas|cert)([^a-z]|$)|^ROCK-[A-Z]{3}$/i;
  const someIds = (ids) => ids.slice(0, 12).join(', ') + (ids.length > 12 ? ` and ${ids.length - 12} more` : '');

  // When most results from one lab file differ, the cause is not hundreds of typing mistakes. The table then usually
  // holds another test of the same samples. Those differences become one finding, and are not counted as checked.
  function groupMisfits(findings, fits) {
    let left = 0;
    for (const [key, fit] of fits) {
      const [file, element] = key.split('|');
      if (fit.all < (element ? 10 : 20) || fit.fine >= fit.all * (element ? 0.3 : 0.5)) continue;
      const items = findings.filter((f) => f.file === file && (!element || f.element === element) && f.type !== 'missing' && f.level > 1 && !f.items && f.line);
      if (items.length < fit.all * 0.4 || (element && findings.some((f) => f.sample === 'Whole column' && f.element === element))) continue;
      // One known cause behind most of them, such as a wrong unit or shifted rows, says more than "another test".
      const causes = new Map();
      for (const f of items) if (!/^(The numbers do not match|One digit|Two digits)/.test(f.cause)) { const c = f.cause.replace(/ sample .*?\. /, ' '); causes.set(c, (causes.get(c) || 0) + 1); }
      if (Math.max(0, ...causes.values()) > items.length / 2) continue;
      const close = fit.numbers >= 5 && fit.near >= fit.numbers * 0.6, what = element ? `${element} results` : 'results';
      const counts = `Only ${fit.same.toLocaleString('en')} of ${fit.all.toLocaleString('en')} ${what} from this lab file agree with the table.`;
      const cause = close
        ? `${counts} The numbers are mostly close but not the same, as happens when a sample is tested twice, by another lab or another method. The table may hold the other test. Add that lab file to check these results.`
        : element ? `${counts} Different test methods can give very different ${element} results, so the table may hold another test. Check which method the table uses.`
          : `${counts} The numbers are not close either. The file may be for another project, or a column may have been read wrongly.`;
      let blanks = 0;
      if (close && !element) {
        // The file is another test, so its small differences belong to the same finding. So do its blanks, but only for
        // elements the table mostly leaves empty. A single blank among filled results may be a real gap, so it stays listed.
        const own = new Set(items), blank = (f) => f.table === 'blank', empty = new Map();
        const rest = findings.filter((f) => f.file === file && f.line && !f.items && !own.has(f) && ['missing', 'limit', 'rounding'].includes(f.type));
        for (const f of rest) if (blank(f)) empty.set(f.element, (empty.get(f.element) || 0) + 1);
        for (const f of rest) if (!blank(f)) items.push(f); else if (empty.get(f.element) > (fits.get(`${file}|${f.element}`)?.all || 0)) { items.push(f); blanks++; }
      }
      const drop = new Set(items);
      for (let i = findings.length - 1; i >= 0; i--) if (drop.has(findings[i])) findings.splice(i, 1);
      findings.push({ type: 'test', level: close || element ? 2 : 3, sample: `${items.length.toLocaleString('en')} ${what}`, line: null, items, lab: file, table: `${items[0].table} for ${items[0].sample} ${items[0].element}, lab ${items[0].lab}`, cause: blanks ? `${cause} The table is blank for ${blanks.toLocaleString('en')} other results in this file.` : cause });
      left += items.length;
    }
    return left;
  }

  // Thousands of findings with one shared cause read as one finding. The saved report still lists each of them.
  const GROUP_FROM = 4, GROUP_SAMPLES_FROM = 11;
  function groupFindings(findings) {
    const groups = new Map(), out = [];
    for (const f of findings) {
      if (f.items) { out.push(f); continue; }
      const key = f.level === 1 || f.type === 'id' || f.type === 'missing' || (f.type === 'sample' && !f.ids) ? [f.type, f.type === 'limit' || f.type === 'rounding' ? '' : f.element, f.cause].join('|') : null;
      if (!key) out.push(f);
      else if (groups.has(key)) groups.get(key).push(f);
      else groups.set(key, [f]);
    }
    for (const items of groups.values()) {
      const f = items[0], several = f.type === 'sample';
      if (items.length < (several ? GROUP_SAMPLES_FROM : GROUP_FROM)) { out.push(...items); continue; }
      const elements = [...new Set(items.map((x) => x.element).filter(Boolean))];
      out.push({ ...f, element: elements.length > 6 ? `${elements.length} elements` : elements.join(', '), sample: `${items.length.toLocaleString('en')} ${several || f.type === 'id' ? 'samples' : 'results'}`, line: null, items,
        lab: several ? 'not found' : `${f.lab} for ${f.sample}${elements.length > 1 ? ' ' + f.element : ''}`, table: several ? someIds(items.map((x) => x.sample)) : `${f.table} for ${f.sample}${elements.length > 1 ? ' ' + f.element : ''}`,
        cause: several ? (/no results/.test(f.cause) ? 'These samples are in the table with no results, and they are not in the lab files. They may never have been tested.' : 'These samples have results in the table, but they are not in the lab files. A lab file is probably missing.') : `All of these have the same cause. ${f.cause}` });
    }
    return out;
  }

  const count = (n) => `${n.toLocaleString('en')} ${n === 1 ? 'row' : 'rows'}`;
  const factorBetween = (labColumn, tableColumn) => (labColumn.unit && tableColumn.unit ? UNITS[labColumn.unit] / UNITS[tableColumn.unit] : 1);
  const withUnit = (text, unit) => (text ? text + (unit ? (unit === '%' ? '%' : ' ' + unit) : '') : 'blank');

  // tableSheets: sheets of the project's file. labFiles: [{ file, sheets }].
  function check(tableSheets, labFiles, tableSetup) {
    const table = inspect(tableSheets, tableSetup);
    if (!table?.records.length) throw new Error('No assay results were found in the project table. Below, choose which column holds the sample ID and which columns hold results.');
    const labs = labFiles.map(({ file, sheets, setup }) => {
      const t = inspect(sheets, setup);
      if (!t?.records.length) throw new Error(`No results were found in the lab file ${file}. Below, choose which column holds the sample ID and which columns hold results.`);
      for (const r of t.records) r.file = file;
      return t;
    });
    const labRecords = labs.flatMap((l) => l.records), labColumns = labs.flatMap((l) => l.columns);
    const findings = [], notes = [];
    const add = (f) => findings.push(f);

    // Match by exact ID, then by ID with spaces, dashes and leading zeros ignored, if only one sample fits.
    const labById = group(labRecords, (id) => exactId(id)), labLoose = group(labRecords, looseId);
    const tableById = group(table.records, (id) => exactId(id)), tableLoose = group(table.records, looseId);
    const labAlike = group(labRecords, lookAlikeId), tableAlike = group(table.records, lookAlikeId);
    const usedLab = new Set(), pairs = [];
    // Two IDs that only look alike count as one sample only when their results agree as well.
    const resultsAgree = (records, lab) => {
      let same = 0, all = 0;
      for (const column of table.columns) {
        const value = cellOf(records[0], column)?.value;
        const options = lab.flatMap((l) => l.columns.filter((c) => c.symbol === column.symbol).map((c) => [cellOf(l, c).value, factorBetween(c, column)])).filter(([v]) => v.kind === 'number');
        if (value?.kind !== 'number' || !options.length) continue;
        all++;
        if (options.some(([v, factor]) => !compareValues(v, value, factor))) same++;
      }
      return all >= 3 && same >= all * 0.8;
    };
    const oneId = (records) => new Set(records.map((r) => exactId(r.id))).size === 1;
    for (const [key, records] of tableById) {
      let lab = labById.get(key), loose = false;
      if (!lab) {
        const l = labLoose.get(looseId(records[0].id));
        if (l && oneId(l) && !tableById.has(exactId(l[0].id)) && oneId(tableLoose.get(looseId(records[0].id)))) { lab = l; loose = true; }
      }
      let alike = null;
      if (!lab) {
        const l = labAlike.get(lookAlikeId(records[0].id));
        if (l && oneId(l) && !tableById.has(exactId(l[0].id)) && oneId(tableAlike.get(lookAlikeId(records[0].id)))) alike = l;
        if (alike && resultsAgree(records, alike)) lab = alike;
      }
      if (lab) {
        usedLab.add(exactId(lab[0].id));
        pairs.push({ records, lab });
        if (alike) add({ type: 'id', level: 2, sample: records[0].id, line: records[0].line, lab: lab[0].id, table: records[0].id, cause: `The two IDs differ only by characters that look alike (${lookAlikes(records[0].id, lab[0].id)}), and their results agree, so they were treated as the same sample. Check which ID is right.` });
        else if (loose) add({ type: 'id', level: 1, sample: records[0].id, line: records[0].line, lab: lab[0].id, table: records[0].id, cause: 'The sample ID is written differently in the two files. They were treated as the same sample.' });
      } else add({ type: 'sample', level: 2, sample: records[0].id, line: records[0].line, lab: alike ? `not found (${alike[0].id} looks similar)` : 'not found', table: 'present', cause: records.some((r) => r.columns.some((c) => cellOf(r, c).value.kind !== 'none'))
        ? 'This sample has results in the table, but it is not in the lab file. The ID may be mistyped, or a lab file may be missing.' : 'This sample is in the table with no results, and it is not in the lab file. It may never have been tested.' });
      if (records.length > 1) {
        const texts = new Set(records.map((r) => r.columns.map((c) => cellOf(r, c).text).join('|')));
        // Do the lines contradict each other, or does each hold results that the other leaves blank?
        const clash = table.columns.filter((c) => new Set(records.map((r) => cellOf(r, c)).filter((x) => x && x.value.kind !== 'none').map((x) => (x.value.n ?? x.text) + x.value.kind)).size > 1).map((c) => c.symbol);
        add({ type: 'repeat', records, level: clash.length ? 3 : 2, sample: records[0].id, line: records[0].line, lab: '', table: `lines ${records.map((r) => r.line).join(', ')}`, cause: clash.length ? `This sample ID is used ${records.length} times with different results for ${clash.length > 6 ? clash.length + ' elements' : clash.join(', ')}. It may be two samples with one ID, or one sample tested twice, for example by another lab.` : texts.size > 1 ? `This sample ID is used ${records.length} times. The lines do not contradict each other: each has results that the other leaves blank. They may be separate tests of one sample.` : `This sample ID is repeated ${records.length} times with the same results.` });
      }
    }
    // One finding for all of them: a real lab file can hold hundreds of quality-control samples.
    const leftOver = [...labById].filter(([key]) => !usedLab.has(key)).map(([, records]) => records[0].id);
    const qc = leftOver.filter((id) => QC_NAME.test(id)), labOnlyIds = leftOver.filter((id) => !QC_NAME.test(id));
    const rowsOf = (ids) => ids.reduce((n, id) => n + labById.get(exactId(id)).length, 0);
    const matchedRows = pairs.reduce((n, { lab }) => n + lab.length, 0);
    if (labRecords.length !== pairs.length) notes.push(`The lab files hold ${count(labRecords.length)}: ${[
      `${pairs.length.toLocaleString('en')} for the matched samples`,
      matchedRows > pairs.length && `${(matchedRows - pairs.length).toLocaleString('en')} more that repeat one of those samples`,
      qc.length && `${rowsOf(qc).toLocaleString('en')} for the lab's own quality checks (${someIds(qc)})`,
      labOnlyIds.length && `${rowsOf(labOnlyIds).toLocaleString('en')} for samples that are not in your table`].filter(Boolean).join(', ')}.`);
    if (labOnlyIds.length) add({ type: 'sample', level: 2, sample: labOnlyIds.length === 1 ? labOnlyIds[0] : `${labOnlyIds.length} samples`, ids: labOnlyIds, line: null, lab: someIds(labOnlyIds), table: 'not found', cause: `${labOnlyIds.length === 1 ? 'This sample is' : 'These samples are'} in the lab file but not in the table. That is normal for quality-control samples (standards, blanks and duplicates). Otherwise ${labOnlyIds.length === 1 ? 'it was' : 'they were'} left out.` });

    // Line up each table column with the lab columns for the same element.
    const tableColumns = table.columns.map((c) => Object.assign(c, { labKeys: labColumns.filter((l) => l.symbol === c.symbol) }));
    const compared = tableColumns.filter((c) => c.labKeys.length), unchecked = tableColumns.filter((c) => !c.labKeys.length);
    const inTable = new Set(table.columns.map((c) => c.symbol));
    const labOnly = [...new Set(labColumns.map((c) => c.symbol))].filter((s) => !inTable.has(s));
    if (!compared.length) throw new Error('The two files have no element in common, so there is nothing to compare. If that is not right, correct the columns below.');

    // Every lab result for this sample and element. A lab can test one element by several methods.
    const labResults = (records, column) => {
      const all = records.flatMap((r) => r.columns.filter((c) => c.symbol === column.symbol)
        .map((c) => ({ value: cellOf(r, c).value, factor: factorBetween(c, column), unit: c.unit, method: c.method, record: r })));
      const real = all.filter((c) => c.value.kind !== 'none');
      return real.length ? real : all;
    };

    let values = 0, agreed = 0, wrongUnit = 0;
    const noUnit = { table: [], lab: [] }, tally = new Map();
    // How well each lab file, and each element in it, agrees with the table.
    const fits = new Map(), fitOf = (key) => { if (!fits.has(key)) fits.set(key, { all: 0, same: 0, fine: 0, numbers: 0, near: 0 }); return fits.get(key); };
    const firstInFile = new Map();
    for (const { lab } of pairs) for (const l of lab) firstInFile.set(l, lab.find((x) => x.file === l.file));
    const order = new Map(labRecords.map((r, i) => [r, i]));
    for (const column of compared) {
      // First: is the whole column in the wrong unit?
      let numeric = 0;
      const wrong = [];
      for (const { records, lab } of pairs) for (const r of records) {
        const cell = cellOf(r, column), options = labResults(lab, column).filter((o) => o.value.kind === 'number' && o.value.n > 0);
        if (cell?.value.kind === 'number' && cell.value.n > 0 && options.length) {
          numeric++;
          if (!options.some((o) => !compareValues(o.value, cell.value, o.factor))) wrong.push({ cell, options });
        }
      }
      let slip = null, unit = column.unit;
      // The same numbers under a different unit: the heading is wrong, not the results.
      if (wrong.length >= 3 && wrong.length >= numeric * 0.6) for (const u of new Set(wrong.flatMap(({ options }) => options.map((o) => o.unit)))) {
        if (!u || !unit || UNITS[u] === UNITS[unit]) continue;
        const hits = wrong.filter(({ cell, options }) => options.some((o) => o.unit && !compareValues(o.value, cell.value, UNITS[o.unit] / UNITS[u])));
        if (hits.length < 3 || hits.length < numeric * 0.6) continue;
        const most = Math.max(...hits.map(({ cell }) => cell.value.n));
        add({ type: 'unit', level: 3, sample: 'Whole column', line: null, element: column.symbol, lab: u, table: `${unit} (${column.name})`,
          cause: `${hits.length} of ${numeric} results have the same number as the lab, but the unit is different: the lab says ${u} and the table was read as ${unit}. The table's unit is probably wrong.${unit === '%' && most > 100 ? ` It can't be right as it is, because ${show(most)}% is more than 100%.` : ''} Check the column heading, or how it was read below.` });
        unit = u; slip = { relabel: true };
        break;
      }
      for (const [times, words] of COLUMN_FACTORS) {
        // A wrong unit label shows up as the table being larger or smaller by exactly this much.
        if (slip || wrong.length < 3 || wrong.length < numeric * 0.6) break;
        const hits = wrong.filter(({ cell, options }) => options.some((o) => multipleOf(o.value, cell.value, o.factor, times)));
        if (hits.length >= 3 && hits.length >= numeric * 0.6) { slip = { times, words, hits: hits.length }; break; }
      }
      if (slip?.times) add({ type: 'unit', level: 3, sample: 'Whole column', line: null, element: column.symbol, lab: '', table: column.name, cause: `${slip.hits} of ${numeric} results in this column differ from the lab by the same amount. It looks like ${slip.words}.` });
      if (!column.unit) noUnit.table.push(column.symbol); else if (column.labKeys.some((l) => !l.unit)) noUnit.lab.push(column.symbol);

      for (const { records, lab } of pairs) for (const r of records) {
        const cell = cellOf(r, column);
        const options = labResults(lab, column).map((o) => (slip ? { ...o, factor: slip.times ? o.factor * slip.times : factorBetween({ unit: o.unit }, { unit }) } : o));
        if (!cell || !options.length) continue;
        if (cell.value.kind === 'none' && options.every((o) => o.value.kind === 'none')) continue;
        // The result is on another line for the same sample, so it is not missing.
        if (cell.value.kind === 'none' && records.some((other) => other !== r && (cellOf(other, column)?.value.kind ?? 'none') !== 'none')) continue;
        values++;
        const line = tally.get(r) || { all: 0, same: 0 };
        tally.set(r, line);
        line.all++;
        const results = options.map((o) => ({ o, difference: compareValues(o.value, cell.value, o.factor) }));
        const best = results.reduce((a, b) => (!b.difference || (a.difference && b.difference.level < a.difference.level) ? b : a));
        const fit = [fitOf(best.o.record.file), fitOf(best.o.record.file + '|' + column.symbol)];
        if (cell.value.kind !== 'none' && best.o.value.kind !== 'none') for (const f of fit) {
          f.all++;
          if (!best.difference) f.same++;
          if (!best.difference || best.difference.level === 1) f.fine++;
          if (cell.value.kind === 'number' && best.o.value.kind === 'number' && best.o.value.n > 0) { const ratio = cell.value.n / (best.o.value.n * best.o.factor); f.numbers++; if (ratio >= 0.5 && ratio <= 2) f.near++; }
        }
        if (!best.difference) {
          // The first row for a sample in a lab file is its main result. Later rows are usually repeat tests.
          const main = results.filter((x) => x.o.record === firstInFile.get(x.o.record) && x.o.value.kind !== 'none');
          const repeat = best.o.record !== firstInFile.get(best.o.record) && main.length && main.every((x) => x.difference);
          if (!repeat) { line.same++; if (slip) wrongUnit++; else agreed++; continue; }
          add({ type: 'repeat-test', level: 2, sample: r.id, line: cell.line, element: column.symbol, lab: withUnit(main[0].o.value.text, main[0].o.unit), table: withUnit(cell.text, column.unit),
            cause: `The table matches a repeat test on line ${best.o.record.line} of the lab file, not the lab's main result for this sample.` });
          continue;
        }
        const { o, difference } = best;
        let { cause } = difference;
        if (difference.type === 'value' && !difference.likely && cell.value.kind === 'number' && significant(cell.value) >= 3) {
          // Does this value belong to the sample just before or after it in the lab file?
          const at = order.get(o.record);
          const other = [labRecords[at - 1], labRecords[at + 1]].find((n) => n && n.file === o.record.file && exactId(n.id) !== exactId(o.record.id) && labResults([n], column).some((x) => x.value.kind === 'number' && significant(x.value) >= 3 && near(x.value.n * (slip?.relabel ? factorBetween({ unit: x.unit }, { unit }) : x.factor * (slip?.times || 1)), cell.value.n, 0.0005)));
          if (other) cause = `This value matches the lab result for sample ${other.id}. The rows may have been mixed up.`;
        }
        const converted = o.value.n !== undefined && o.factor !== 1 ? ` (${o.value.kind === 'below' ? '<' : o.value.kind === 'above' ? '>' : ''}${show(o.value.n * factorBetween({ unit: o.unit }, { unit }))}${unit === '%' ? '%' : ' ' + unit})` : '';
        add({ type: difference.type, file: best.o.record.file, level: difference.level, sample: r.id, line: cell.line, element: column.symbol,
          lab: withUnit(o.value.text, o.value.kind === 'none' || o.value.kind === 'text' ? null : o.unit) + (o.unit !== unit && o.unit && unit ? converted : ''),
          table: withUnit(cell.text, cell.value.kind === 'none' || cell.value.kind === 'text' ? null : unit), cause });
      }
    }

    const notComparable = groupMisfits(findings, fits);
    for (const f of findings) if (f.type === 'repeat') {
      // Neither line could be compared, so nothing shows that the table is wrong.
      if (!f.records.some((r) => tally.has(r))) f.level = Math.min(f.level, 2);
      f.table = f.records.map((r) => { const t = tally.get(r); return `line ${r.line}: ${t ? `${t.same} of ${t.all} agree with the lab` : 'nothing to compare with the lab'}`; }).join('; ');
      delete f.records;
    }
    // More than 100% is impossible, so the unit must have been read or written wrongly.
    for (const [t, where] of [[table, 'table'], ...labs.map((l) => [l, 'lab file'])]) for (const column of t.columns) {
      if (column.unit !== '%' || findings.some((f) => f.sample === 'Whole column' && f.element === column.symbol)) continue;
      const over = t.records.find((r) => { const v = cellOf(r, column)?.value; return v?.kind === 'number' && v.n > 101; });
      if (over) add({ type: 'unit', level: 2, sample: 'Whole column', line: null, element: column.symbol, lab: where === 'table' ? '' : `${column.name}: ${cellOf(over, column).text}%`, table: where === 'table' ? `${column.name}: ${cellOf(over, column).text}%` : '',
        cause: `Sample ${over.id} has more than 100% in the ${where}, which is impossible. The unit is probably wrong.` });
    }

    // The lab's own file can hold two different results for one sample.
    const twice = pairs.filter(({ lab }) => lab.length > 1);
    if (twice.length > 3) notes.push(`${twice.length} samples, such as ${twice[0].lab[0].id}, appear more than once in the lab files. If the table only matches a repeat test, it is listed above.`);
    else for (const { lab } of twice) notes.push(`Sample ${lab[0].id} appears ${lab.length} times in the lab files. If the table only matches a repeat test in the same file, it is listed above.`);
    if (labOnly.length) notes.push(`The lab also tested ${labOnly.join(', ')}, which the table does not have.`);
    if (table.blankIds) notes.push(`${table.blankIds} table row(s) have results but no sample ID, so they were not checked.`);
    for (const l of labs) if (l.blankIds) notes.push(`${l.blankIds} lab row(s) in ${l.records[0].file} have results but no sample ID, so they were not checked.`);
    for (const t of [table, ...labs]) if (t.others) notes.push(`Only the sheet "${t.sheet}" was read. Other sheets in that file also hold results. You can choose another one under "How your files were read".`);

    const grouped = groupFindings(findings);
    grouped.sort((a, b) => b.level - a.level || (a.sample === 'Whole column' ? -1 : 0) - (b.sample === 'Whole column' ? -1 : 0) || (a.line ?? 1e9) - (b.line ?? 1e9));
    return {
      findings: grouped, notes: [...new Set(notes)], read: { table, labs, matched: pairs.flatMap((p) => p.records) },
      summary: { tableSamples: tableById.size, labSamples: labById.size, matched: pairs.length, values, agreed, wrongUnit, notComparable, files: labs.map((l) => fits.get(l.records[0].file) || null),
        elements: [...new Set(compared.map((c) => c.symbol))], unchecked: unchecked.map((c) => c.name), noUnit },
    };
  }

  // ---- testing the checker on a person's own files ----
  const MISTAKES = [
    ['decimal point moved right', (t) => String(+(+t * 10).toPrecision(12))],
    ['decimal point moved left', (t) => String(+(+t / 10).toPrecision(12))],
    ['1,000 times too high', (t) => String(+(+t * 1000).toPrecision(12))],
    ['two digits swapped', (t, random) => { const at = [...t].map((_, i) => i).filter((i) => /\d\d/.test(t.slice(i, i + 2)) && t[i] !== t[i + 1]); if (!at.length) return null; const i = at[Math.floor(random() * at.length)]; return t.slice(0, i) + t[i + 1] + t[i] + t.slice(i + 2); }],
    ['one digit mistyped', (t, random) => { const at = [...t].map((_, i) => i).filter((i) => /\d/.test(t[i])); const i = at[Math.floor(random() * at.length)]; return t.slice(0, i) + ((+t[i] + 1 + Math.floor(random() * 9)) % 10) + t.slice(i + 1); }],
    ['result of the next sample', (t, random, next) => next],
    ['result left out', () => ''],
  ];
  // Puts mistakes into a copy of the table and counts how many the check finds. The files given are not changed.
  function selfTest(tableSheets, labFiles, setup, random = Math.random) {
    const before = check(tableSheets, labFiles, setup), { table, matched: records } = before.read;
    const flat = (r) => r.findings.flatMap((f) => f.items || [f]);
    const key = (f) => [f.line, f.element, f.sample].join('|');
    const known = new Set(flat(before).map(key));
    const elements = new Set(before.summary.elements);
    const rows = tableSheets[table.sheetIndex].rows.map((r) => [...(r || [])]);
    // At most 20, and never more than one result in ten, so that the rest of the table still looks normal.
    const single = new Map();
    for (const r of records) single.set(exactId(r.id), (single.get(exactId(r.id)) || 0) + 1);
    const wanted = Math.min(20, Math.max(1, Math.floor(before.summary.values / 10))), planted = [], used = new Set();
    for (let tries = 0; planted.length < wanted && tries < 4000 && records.length; tries++) {
      const at = Math.floor(random() * records.length), record = records[at];
      const columns = record.columns.filter((c) => elements.has(c.symbol)), column = columns[Math.floor(random() * columns.length)];
      const cell = column && cellOf(record, column);
      // Samples on two lines are left out: a result missing from one line may still be on the other.
      if (!cell || single.get(exactId(record.id)) > 1 || !/^\d+(\.\d+)?$/.test(cell.text) || !(cell.value.n > 0)) continue;
      const id = key({ line: cell.line, element: column.symbol, sample: record.id });
      if (used.has(id) || known.has(id)) continue;
      const [kind, change] = MISTAKES[planted.length % MISTAKES.length];
      const next = records[at + 1] && records[at + 1].columns.includes(column) ? cellOf(records[at + 1], column).text : null;
      const to = change(cell.text, random, next);
      // A change under 5% can be honest rounding, so it would not be a fair test.
      if (to === null || (to !== '' && (!/^\d+(\.\d+)?$/.test(to) || Math.abs(+to - cell.value.n) < 0.05 * cell.value.n))) continue;
      used.add(id);
      rows[cell.line - 1][table.long ? table.valueColumn : column.col] = to;
      planted.push({ id, sample: record.id, element: column.symbol, line: cell.line, kind, from: cell.text, to });
    }
    const after = check(tableSheets.map((s, i) => (i === table.sheetIndex ? { ...s, rows } : s)), labFiles, { ...setup, sheet: table.sheetIndex });
    const found = new Set(flat(after).map(key));
    for (const p of planted) p.found = found.has(p.id);
    return { planted, found: planted.filter((p) => p.found).length, extra: flat(after).filter((f) => !known.has(key(f)) && !used.has(key(f))) };
  }

  const LEVELS = { 3: 'Fix first', 2: 'Check', 1: 'Minor' };
  function toCsv(result) {
    // A leading = + - @ could run as a formula when the report is opened in Excel.
    const safe = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d.]+$/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = [['Priority', 'Sample', 'Line in table', 'Element', 'Lab says', 'Table says', 'Likely cause'],
      ...result.findings.flatMap((f) => (f.type === 'test' ? f.items.map((x) => ({ ...x, level: f.level, cause: f.cause })) : f.items) || (f.ids ? f.ids.map((id) => ({ ...f, sample: id, lab: id })) : [f])).map((f) => [LEVELS[f.level], f.sample, f.line ?? '', f.element || '', f.lab, f.table, f.cause])];
    return '\ufeff' + rows.map((r) => r.map(safe).join(',')).join('\r\n') + '\r\n';
  }

  const api = { check, inspect, selfTest, readTable, readHeader, readValue, compareValues, toCsv, LEVELS, ELEMENTS: [...ELEMENTS].sort(), UNITS: Object.keys(UNITS) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AssayCheck = api;
})(globalThis);
