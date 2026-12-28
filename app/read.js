// Reads CSV, text, .xlsx and .xls files into plain rows of text cells. No libraries, no network.
(function (root) {
  'use strict';

  function decodeText(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('windows-1252').decode(bytes); }
  }

  // The separator is the one that appears most often outside quotes in the first 30 lines.
  function findDelimiter(text) {
    const count = { ',': 0, ';': 0, '\t': 0 };
    let quoted = false, lines = 0;
    for (const ch of text) {
      if (ch === '"') quoted = !quoted;
      else if (!quoted && ch in count) count[ch]++;
      else if (!quoted && ch === '\n' && ++lines >= 30) break;
    }
    // A file with decimal commas has many commas, but its real separator is ; or tab.
    if (count['\t'] && count['\t'] * 2 >= count[',']) return '\t';
    if (count[';'] && count[';'] * 2 >= count[',']) return ';';
    return ',';
  }

  // "0,45" is a decimal comma, but "1,234" could be a thousand. A file with points for decimals settles it.
  function usesDecimalComma(rows, delimiter) {
    let comma = delimiter === ';';
    for (const row of rows) for (const cell of row) {
      if (/^\s*[<>-]?\s*\d*\.\d+\s*$/.test(cell)) return false;
      if (/^\s*[<>-]?\s*\d*,\d+\s*$/.test(cell) && !/^\s*[<>-]?\s*[1-9]\d{0,2},\d{3}\s*$/.test(cell)) comma = true;
    }
    return comma;
  }

  function parseDelimited(text) {
    text = text.replace(/^\ufeff/, '');
    const delimiter = findDelimiter(text);
    const rows = [];
    let row = [], cell = '', quoted = false;
    const endRow = () => { row.push(cell); rows.push(row); row = []; cell = ''; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') cell += ch;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; }
      else if (ch === delimiter) { row.push(cell); cell = ''; }
      else if (ch === '\n') endRow();
      else if (ch === '\r') { if (text[i + 1] !== '\n') endRow(); }
      else cell += ch;
    }
    if (cell !== '' || row.length) endRow();
    return { rows, decimalComma: delimiter !== ',' && usesDecimalComma(rows, delimiter) };
  }

  // ---- .xlsx: a zip of XML files ----
  const MAX_PART = 200 * 1024 * 1024;

  async function unzip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('This Excel file is damaged or incomplete.');
    const parts = new Map();
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n--) {
      const nameLength = view.getUint16(at + 28, true);
      parts.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
        method: view.getUint16(at + 10, true),
        size: view.getUint32(at + 20, true),
        fullSize: view.getUint32(at + 24, true),
        start: view.getUint32(at + 42, true),
      });
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return async (name) => {
      const part = parts.get(name);
      if (!part) return null;
      if (part.fullSize > MAX_PART) throw new Error('This Excel file is too large to open here.');
      const from = part.start + 30 + view.getUint16(part.start + 26, true) + view.getUint16(part.start + 28, true);
      const data = bytes.subarray(from, from + part.size);
      if (part.method === 0) return new TextDecoder().decode(data);
      return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    };
  }

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unescapeXml = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) =>
    e[0] !== '#' ? ENTITIES[e] ?? all
      : String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)));
  const attribute = (tag, name) => {
    const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
    return m ? unescapeXml(m[1]) : null;
  };
  // Joins the visible text of a string item, leaving out phonetic hints.
  const textOf = (xml) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((m) => unescapeXml(m[1])).join('');
  const stripPrefixes = (xml) => xml.replace(/<(\/?)\w+:(?=\w)/g, '<$1');

  function columnIndex(ref) {
    let n = 0;
    for (const ch of ref) { if (ch < 'A' || ch > 'Z') break; n = n * 26 + ch.charCodeAt(0) - 64; }
    return n - 1;
  }

  // Cell styles shown as a percentage: Excel stores 1.5% as 0.015.
  function percentStyles(xml) {
    const custom = new Map([...xml.matchAll(/<numFmt\s([^>]*)>/g)]
      .map((m) => [attribute(m[1], 'numFmtId'), attribute(m[1], 'formatCode') || '']));
    const block = /<cellXfs[\s\S]*?<\/cellXfs>/.exec(xml)?.[0] || '';
    return [...block.matchAll(/<xf\s([^>]*)>/g)].map((m) => {
      const id = attribute(m[1], 'numFmtId');
      return id === '9' || id === '10' || /%/.test((custom.get(id) || '').replace(/"[^"]*"|\\./g, ''));
    });
  }

  function sheetRows(xml, strings, percents) {
    const rows = [];
    for (const r of xml.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      for (const c of (r[2] || '').matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = c[1] || '', body = c[2] || '';
        const ref = attribute(tag, 'r'), type = attribute(tag, 't');
        const at = ref ? columnIndex(ref) : row.length;
        const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value = '';
        if (type === 'inlineStr') value = textOf(body);
        else if (!raw) value = '';
        else if (type === 's') value = strings[+raw] ?? '';
        else if (type === 'str' || type === 'e') value = unescapeXml(raw);
        else {
          const shown = percents[+attribute(tag, 's')] ? Number(raw) * 100 : Number(raw);
          // 15 digits is all Excel keeps; this turns 0.30000000000000004 back into 0.3.
          value = Number.isFinite(shown) ? String(Number(shown.toPrecision(15))) : raw;
        }
        while (row.length < at) row.push('');
        row[at] = value;
      }
      const number = +(attribute(r[1] || '', 'r') || rows.length + 1);
      while (rows.length < number - 1 && number < 1048577) rows.push([]);
      rows[number - 1] = row;
    }
    return rows;
  }

  async function readXlsx(bytes) {
    const open = await unzip(bytes);
    const get = async (name) => stripPrefixes((await open(name)) || '');
    const workbook = await get('xl/workbook.xml');
    if (!workbook) throw new Error('This is not an Excel workbook that can be read here.');
    const links = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s([^>]*)>/g)]
      .map((m) => [attribute(m[1], 'Id'), attribute(m[1], 'Target')]));
    const strings = [...(await get('xl/sharedStrings.xml')).matchAll(/<si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/si>)/g)]
      .map((m) => textOf(m[1] || ''));
    const percents = percentStyles(await get('xl/styles.xml'));
    const sheets = [];
    for (const m of workbook.matchAll(/<sheet\s([^>]*)>/g)) {
      const target = links.get(attribute(m[1], 'r:id')) || '';
      const xml = await get(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
      if (xml) sheets.push({ name: attribute(m[1], 'name'), rows: sheetRows(xml, strings, percents) });
    }
    return sheets;
  }

  // ---- .xls: the older Excel format, a small file system that holds one stream of records ----
  function openContainer(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const damaged = () => new Error('This Excel file is damaged or incomplete.');
    const size = 1 << view.getUint16(30, true), miniSize = 1 << view.getUint16(32, true), END = 0xfffffffa;
    const sector = (n) => { const at = (n + 1) * size; if (at >= bytes.length) throw damaged(); return bytes.subarray(at, at + size); };
    const numbers = (part) => { const v = new DataView(part.buffer, part.byteOffset, part.byteLength), out = []; for (let i = 0; i + 4 <= part.length; i += 4) out.push(v.getUint32(i, true)); return out; };
    const tableSectors = [];
    for (let i = 0; i < 109; i++) tableSectors.push(view.getUint32(76 + i * 4, true));
    for (let next = view.getUint32(68, true), k = 0; next < END && k < 100000; k++) { const list = numbers(sector(next)); next = list.pop(); tableSectors.push(...list); }
    const table = [];
    for (const n of tableSectors) if (n < END) for (const x of numbers(sector(n))) table.push(x);
    const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
    const chain = (start, links, piece) => {
      const parts = [];
      for (let n = start; n < END; n = links[n]) { if (n === undefined || parts.length > links.length) throw damaged(); parts.push(piece(n)); }
      return join(parts);
    };
    const folder = chain(view.getUint32(48, true), table, sector), entries = [];
    for (let at = 0; at + 128 <= folder.length; at += 128) {
      const v = new DataView(folder.buffer, folder.byteOffset + at, 128), length = v.getUint16(64, true);
      if (length > 1) entries.push({ name: new TextDecoder('utf-16le').decode(folder.subarray(at, at + length - 2)), type: v.getUint8(66), start: v.getUint32(116, true), size: v.getUint32(120, true) });
    }
    return (name) => {
      const entry = entries.find((e) => e.type === 2 && e.name === name);
      if (!entry) return null;
      if (entry.size >= view.getUint32(56, true)) return chain(entry.start, table, sector).subarray(0, entry.size);
      const small = chain(entries.find((e) => e.type === 5).start, table, sector);
      return chain(entry.start, numbers(chain(view.getUint32(60, true), table, sector)), (n) => small.subarray(n * miniSize, (n + 1) * miniSize)).subarray(0, entry.size);
    };
  }

  // The list of shared texts can run over several records, and a text can be cut in the middle.
  function sharedTexts(parts) {
    let part = 0, at = 8;
    const out = [], byte = () => { while (at >= parts[part].length) { at -= parts[part].length; part++; if (!parts[part]) throw new Error('This Excel file is damaged or incomplete.'); } return parts[part][at++]; };
    const short = () => byte() + byte() * 256, long = () => short() + short() * 65536;
    const total = new DataView(parts[0].buffer, parts[0].byteOffset).getUint32(4, true);
    for (let k = 0; k < total; k++) {
      const length = short(), flags = byte(), runs = flags & 8 ? short() : 0, extra = flags & 4 ? long() : 0;
      let wide = flags & 1, text = '';
      for (let i = 0; i < length; i++) {
        if (at >= parts[part].length) { part++; at = 0; wide = byte() & 1; }
        text += String.fromCharCode(wide ? short() : byte());
      }
      out.push(text);
      at += runs * 4 + extra;
    }
    return out;
  }

  function readXls(bytes, fileName) {
    const open = openContainer(bytes), data = open('Workbook') || open('Book');
    if (!data) throw new Error(open('EncryptedPackage') ? `${fileName} is locked with a password. Remove the password in Excel, then try again.` : `${fileName} is not an Excel workbook that can be read here.`);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const records = function* (at) {
      for (; at + 4 <= data.length;) { const type = view.getUint16(at, true), length = view.getUint16(at + 2, true); yield { type, at: at + 4, length, body: data.subarray(at + 4, at + 4 + length) }; at += 4 + length; }
    };
    const modern = view.getUint16(4, true) === 0x600, latin = new TextDecoder('windows-1252');
    // Texts outside the shared list: a length, then (in newer files) a flag for one or two bytes per letter.
    const textAt = (body, at, lengthSize) => {
      const length = lengthSize === 1 ? body[at] : body[at] + body[at + 1] * 256;
      at += lengthSize;
      if (!modern) return latin.decode(body.subarray(at, at + length));
      return body[at] & 1 ? new TextDecoder('utf-16le').decode(body.subarray(at + 1, at + 1 + length * 2)) : String.fromCharCode(...body.subarray(at + 1, at + 1 + length));
    };
    const tabs = [], styles = [], formats = new Map();
    let texts = [], shared = null;
    for (const { type, at, body } of records(0)) {
      if (type === 0x3c && shared) { shared.push(body); continue; }
      if (shared) { texts = sharedTexts(shared); shared = null; }
      if (type === 0x2f) throw new Error(`${fileName} is locked with a password. Remove the password in Excel, then try again.`);
      if (type === 0x85 && body[5] === 0) tabs.push({ start: view.getUint32(at, true), name: textAt(body, 6, 1) });
      else if (type === 0xfc) shared = [body];
      else if (type === 0xe0) styles.push(view.getUint16(at + 2, true));
      else if (type === 0x41e) formats.set(view.getUint16(at, true), textAt(body, 2, modern ? 2 : 1));
      else if (type === 0x0a) break;
    }
    const percent = styles.map((id) => id === 9 || id === 10 || /%/.test((formats.get(id) || '').replace(/"[^"]*"|\\./g, '')));
    const compact = (n) => { const value = n & 2 ? n >> 2 : (() => { const v = new DataView(new ArrayBuffer(8)); v.setInt32(0, n & ~3); return v.getFloat64(0); })(); return n & 1 ? value / 100 : value; };
    return tabs.map(({ start, name }) => {
      const rows = [];
      let pending = null, depth = 0;
      const put = (row, col, value) => { while (rows.length <= row) rows.push([]); while (rows[row].length < col) rows[row].push(''); rows[row][col] = value; };
      const number = (row, col, style, n) => put(row, col, String(Number((percent[style] ? n * 100 : n).toPrecision(15))));
      for (const { type, at, length, body } of records(start)) {
        // A chart placed on the sheet has its own beginning and end inside the sheet.
        if (type === 0x809) { depth++; continue; }
        if (type === 0x0a) { if (--depth <= 0) break; continue; }
        if (depth !== 1 || length < 6) { if (type === 0x207 && pending && depth === 1) { put(...pending, textAt(body, 0, 2)); pending = null; } continue; }
        const row = view.getUint16(at, true), col = view.getUint16(at + 2, true), style = view.getUint16(at + 4, true);
        if (type === 0xfd) put(row, col, texts[view.getUint32(at + 6, true)] ?? '');
        else if (type === 0x204 || type === 0xd6) put(row, col, textAt(body, 6, 2));
        else if (type === 0x203) number(row, col, style, view.getFloat64(at + 6, true));
        else if (type === 0x27e) number(row, col, style, compact(view.getInt32(at + 6, true)));
        else if (type === 0xbd) for (let i = 0; 4 + i * 6 + 6 <= length - 2; i++) number(row, col + i, view.getUint16(at + 4 + i * 6, true), compact(view.getInt32(at + 6 + i * 6, true)));
        else if (type === 0x06) {
          // A formula stores its last result: a number, or a mark that a text follows.
          if (view.getUint16(at + 12, true) !== 0xffff) number(row, col, style, view.getFloat64(at + 6, true));
          else if (body[6] === 0) pending = [row, col];
        } else if (type === 0x207 && pending) { put(...pending, textAt(body, 0, 2)); pending = null; }
      }
      return { name, rows };
    });
  }

  // bytes -> [{ name, rows, decimalComma }]
  async function readFile(bytes, fileName) {
    try { return await readAny(bytes, fileName); }
    catch (e) { throw e.constructor === Error ? e : new Error(`${fileName} could not be read. It may be damaged or incomplete.`); }
  }
  async function readAny(bytes, fileName) {
    const starts = (...b) => b.every((x, i) => bytes[i] === x);
    if (starts(0x50, 0x4b)) return (await readXlsx(bytes)).map((s) => ({ ...s, decimalComma: false }));
    if (starts(0xd0, 0xcf, 0x11, 0xe0)) return readXls(bytes, fileName).map((t) => ({ ...t, decimalComma: false }));
    if (bytes[0] === 0x09 && (bytes[1] === 0 || bytes[1] === 2 || bytes[1] === 4)) throw new Error(`${fileName} is in a very old Excel format. Open it in Excel and save it as .xlsx or CSV.`);
    if (starts(0x25, 0x50, 0x44, 0x46)) throw new Error(`${fileName} is a PDF. This version reads only CSV and Excel files.`);
    return [{ name: null, ...parseDelimited(decodeText(bytes)) }];
  }

  const api = { readFile, parseDelimited };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AssayRead = api;
})(globalThis);
