// Writes the report as an A4 PDF, with drawings at a true scale. No libraries.
(function (root) {
  'use strict';
  const node = typeof module === 'object' && module.exports, Drill = node ? require('./drill.js') : root.Drill, Draw = node ? require('./draw.js') : root.Draw, Estimate = node ? require('./estimate.js') : root.Estimate;
  const PW = 595.28, PH = 841.89, M = 42, WIDE = PW - 2 * M;
  const T = Draw.THEMES.light, { show, metres, textWidth } = Draw;

  // Letters outside the basic set, as numbered in the PDF's own text encoding.
  const CODES = { '€': 128, '‚': 130, '„': 132, '…': 133, 'Š': 138, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, 'š': 154, 'œ': 156, 'ž': 158, 'Ÿ': 159, '−': 45 };
  const encode = (s) => [...String(s)].map((c) => { let n = c.codePointAt(0); if (CODES[c]) n = CODES[c]; else if (n > 255 || (n > 126 && n < 160)) { const plain = c.normalize('NFD')[0]; n = plain.codePointAt(0) < 127 ? plain.codePointAt(0) : 63; } if (n < 32) n = 32; return c === '(' || c === ')' || c === '\\' ? '\\' + c : n < 127 ? String.fromCharCode(n) : '\\' + n.toString(8).padStart(3, '0'); }).join('');
  const f = (n) => String(+n.toFixed(2)), rgb = (hex) => [1, 3, 5].map((i) => f(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

  function pdf() {
    const pages = []; let page;
    const put = (s) => page.push(s), Y = (y) => PH - y;
    const doc = {
      y: M, pages,
      newPage() { page = []; pages.push(page); doc.y = M; },
      rect(x, y, w, h, fill) { put(`${rgb(fill)} rg ${f(x)} ${f(Y(y + h))} ${f(w)} ${f(h)} re f`); },
      line(x1, y1, x2, y2, colour, width = 0.5, dash) { put(`${rgb(colour)} RG ${f(width)} w [${dash ? dash.join(' ') : ''}] 0 d ${f(x1)} ${f(Y(y1))} m ${f(x2)} ${f(Y(y2))} l S`); },
      text(x, y, s, size, o = {}) {
        const w = o.anchor ? textWidth(s, size, o.bold) : 0, shift = o.anchor === 'middle' ? w / 2 : o.anchor === 'end' ? w : 0;
        const where = o.rotate ? `0 1 -1 0 ${f(x)} ${f(Y(y) - shift)}` : `1 0 0 1 ${f(x - shift)} ${f(Y(y))}`;
        put(`BT /${o.bold ? 'B' : 'R'} ${f(size)} Tf ${rgb(o.colour || T.ink)} rg ${where} Tm (${encode(s)}) Tj ET`);
      },
      // Places a drawing with its top left corner at x, y.
      drawing(g, x, y) {
        put('q');
        for (const i of g.items) {
          const p = (q, k) => `${f(x + q[0])} ${f(Y(y + q[1]))} ${k ? 'l' : 'm'}`;
          if (i.t === 'line') doc.line(x + i.x1, y + i.y1, x + i.x2, y + i.y2, i.colour, i.width * 0.7, i.dash);
          else if (i.t === 'path') put(`${rgb(i.colour)} RG ${f(i.width * 0.7)} w 1 j [${i.dash ? i.dash.join(' ') : ''}] 0 d ${i.points.map(p).join(' ')} S`);
          else if (i.t === 'poly' || i.t === 'rect') {
            const pts = i.points || [[i.x, i.y], [i.x + i.w, i.y], [i.x + i.w, i.y + i.h], [i.x, i.y + i.h]];
            const clip = i.clip ? `${f(x + i.clip[0])} ${f(Y(y + i.clip[1] + i.clip[3]))} ${f(i.clip[2])} ${f(i.clip[3])} re W n ` : '';
            put(`q ${clip}${i.opacity ? (i.opacity < 0.5 ? '/G1 gs ' : '/G2 gs ') : ''}${rgb(i.fill)} rg ${pts.map(p).join(' ')} h f Q`);
          } else if (i.t === 'dot') {
            const r = i.r * 0.75, k = r * 0.5523, cx = x + i.x, cy = Y(y + i.y), c = (...a) => a.map(f).join(' ');
            put(`${rgb(i.fill)} rg ${c(cx + r, cy)} m ${c(cx + r, cy + k, cx + k, cy + r, cx, cy + r)} c ${c(cx - k, cy + r, cx - r, cy + k, cx - r, cy)} c ${c(cx - r, cy - k, cx - k, cy - r, cx, cy - r)} c ${c(cx + k, cy - r, cx + r, cy - k, cx + r, cy)} c f`);
          } else {
            if (i.halo) { const w = textWidth(i.s, i.size, i.bold), lx = i.anchor === 'end' ? i.x - w : i.anchor === 'middle' ? i.x - w / 2 : i.x; doc.rect(x + lx - 1.5, y + i.y - i.size * 0.85, w + 3, i.size * 1.1, i.halo); }
            doc.text(x + i.x, y + i.y, i.s, i.size, { ...i });
          }
        }
        put('Q');
      },
      bytes(title) {
        const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${8 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
          '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
          '<< /ca 0.35 >>', '<< /ca 0.85 >>', `<< /Title (${encode(title)}) >>`];
        for (const p of pages) { const body = p.join('\n'); objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /R 3 0 R /B 4 0 R >> /ExtGState << /G1 5 0 R /G2 6 0 R >> >> /Contents ${objects.length + 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`); }
        let out = '%PDF-1.4\n'; const at = [];
        objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
        const xref = out.length;
        out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        return Uint8Array.from(out, (c) => c.charCodeAt(0));
      },
    };
    return doc;
  }

  const wrap = (s, size, width, bold) => {
    const lines = []; let line = '';
    for (let word of String(s).split(/\s+/)) {
      while (textWidth(word, size, bold) > width) { let n = word.length - 1; while (n > 1 && textWidth(word.slice(0, n), size, bold) > width) n--; if (line) { lines.push(line); line = ''; } lines.push(word.slice(0, n)); word = word.slice(n); }
      const next = line ? line + ' ' + word : word;
      if (textWidth(next, size, bold) > width) { lines.push(line); line = word; } else line = next;
    }
    return [...lines, line].filter((l, i, a) => l || a.length === 1);
  };
  const Control = node ? require('./control.js') : root.Control;
  const plural = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
  const SCALES = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 100000, 200000, 500000, 1000000];
  

  // o: { project, author, place, date, element, cutoff, minLength, maxWaste, plan, azimuth, width, logs }
  function make(model, o) {
    const U = model.unit, perMetre = (ratio) => (U === 'ft' ? 864 : 72 / 0.0254) / ratio, doc = pdf(), found = o.element ? Drill.intersections(model, o.element, o) : [], unit = o.element?.label || '';
    const need = (h) => { if (doc.y + h > PH - M - 20) doc.newPage(); };
    const para = (s, size = 10, opt = {}) => { for (const l of wrap(s, size, opt.width || WIDE, opt.bold)) { need(size * 1.4); doc.y += size * 1.4; doc.text(M, doc.y, l, size, opt); } doc.y += opt.after ?? 6; };
    const heading = (s, room = 80) => { need(room); doc.y += 22; doc.text(M, doc.y, s, 15, { bold: true }); doc.y += 8; };
    const legend = (list, title) => {
      let x = M; doc.y += 13; doc.text(x, doc.y, title, 8.5, { bold: true }); x += textWidth(title, 8.5, true) + 10;
      for (const i of list) { const w = textWidth(i.text, 8.5) + 24; if (x + w > PW - M) { x = M; doc.y += 13; } doc.rect(x, doc.y - 7, 9, 8, i.colour); doc.text(x + 12, doc.y, i.text, 8.5); x += w; }
      doc.y += 4;
    };
    const table = (cols, rows) => {
      const size = 8.5, total = cols.reduce((s, c) => s + c.w, 0), at = []; let x = M;
      for (const c of cols) { c.px = (c.w / total) * WIDE; at.push(x); x += c.px; }
      const cell = (c, k, s, y, bold) => doc.text(c.right ? at[k] + c.px - 6 : at[k], y, s, size, { bold, anchor: c.right ? 'end' : undefined });
      const head = () => { doc.y += 13; cols.forEach((c, k) => cell(c, k, c.name, doc.y, true)); doc.y += 4; doc.line(M, doc.y, PW - M, doc.y, T.ink, 0.8); };
      need(50); head();
      for (const r of rows) {
        const lines = cols.map((c, k) => wrap(r[k] ?? '', size, c.px - 8)), h = Math.max(...lines.map((l) => l.length)) * 11 + 5;
        if (doc.y + h > PH - M - 20) { doc.newPage(); head(); }
        lines.forEach((ls, k) => ls.forEach((l, i) => cell(cols[k], k, l, doc.y + 11 + i * 11)));
        doc.y += h; doc.line(M, doc.y, PW - M, doc.y, T.line);
      }
      doc.y += 8;
    };
    const scaleBar = (ratio, name) => {
      const s = perMetre(ratio), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter((n) => n * s < 130).pop() || 1;
      doc.y += 16; doc.rect(M, doc.y - 5, (step * s) / 2, 4, T.ink); doc.line(M, doc.y - 5, M + step * s, doc.y - 5, T.ink); doc.line(M, doc.y - 1, M + step * s, doc.y - 1, T.ink); doc.line(M + step * s, doc.y - 5, M + step * s, doc.y - 1, T.ink);
      doc.text(M + step * s + 6, doc.y, `${step} ${U}`, 8.5); doc.text(PW - M, doc.y, name, 8.5, { anchor: 'end', colour: T.soft }); doc.y += 4;
    };

    // Page 1: what was found.
    doc.newPage();
    doc.rect(0, 0, PW, 104, T.mark);
    const title = wrap(o.project || 'Drilling report', 24, WIDE, true)[0];
    doc.text(M, 50, title, 24, { bold: true });
    doc.text(M, 72, 'Drilling report', 12); doc.text(M, 88, [o.place, o.author && `Prepared by ${o.author}`, o.date].filter(Boolean).join('  |  '), 9.5);
    doc.y = 112;
    const total = model.holes.reduce((s, h) => s + h.depth, 0), samples = model.holes.reduce((s, h) => s + h.assays.length, 0);
    const serious = model.findings.filter((x) => x.level === 3).length + (model.lab?.findings.filter((x) => x.level === 3).length || 0) + (model.control?.findings.filter((x) => x.level === 3).length || 0), all = model.findings.length + (model.lab?.findings.length || 0) + (model.control?.findings.length || 0);
    if (o.sample) para('This report uses a made-up sample project. It does not describe a real place.', 10, { bold: true });
    para(`${plural(model.holes.length, 'hole')} and ${Math.round(total).toLocaleString('en')} ${U} of drilling were loaded, with ${plural(samples, 'sample')}.` + (found[0] ? ` The strongest intersection (length times grade) is ${metres(found[0].length)} ${U} at ${show(found[0].grade)} ${unit}, from ${metres(found[0].from)} ${U} in ${found[0].hole.id}.${found[0].doubt.length ? ` Check it first, because ${plural(found[0].doubt.length, 'sample')} in it ${found[0].doubt.length === 1 ? 'does' : 'do'} not match the lab.` : ''}` : '') + (all ? ` The data check listed ${plural(all, 'item')}, ${serious} of them to fix first. They are at the end of this report.` : ' The data check found no problems.'), 11);
    if (o.element) {
      heading(`Main intersections, ${unit}`);
      if (found.length) {
        table([{ name: 'Hole', w: 16 }, { name: 'From (' + U + ')', w: 12, right: 1 }, { name: 'To (' + U + ')', w: 12, right: 1 }, { name: 'Length (' + U + ')', w: 13, right: 1 }, { name: unit, w: 13, right: 1 }, { name: 'Note', w: 40 }],
          found.slice(0, 40).map((r) => [r.hole.id, r.from.toFixed(1), r.to.toFixed(1), r.length.toFixed(1), show(r.grade), [r.doubt.length ? `${plural(r.doubt.length, 'sample')} not matching the lab` : '', r.gap ? 'part was not sampled' : ''].filter(Boolean).join('; ')]));
        if (found.length > 40) para(`${found.length - 40} smaller intersections are not listed.`, 9);
      } else para('No intersections reach the cut-off.');
      para(`Cut-off ${show(o.cutoff)} ${unit}, at least ${metres(o.minLength)} ${U} long, with up to ${metres(o.maxWaste)} ${U} of lower grade inside. Grades are weighted by length. Lengths are measured along the hole, so the true thickness may be less.`, 9, { colour: T.soft });
      const rocks = Drill.byRock(model, o.element);
      if (rocks.length) { heading(`Average ${unit} by rock type`, 110); table([{ name: 'Rock type', w: 30 }, { name: 'Sampled length (' + U + ')', w: 20, right: 1 }, { name: 'Average', w: 15, right: 1 }, { name: 'Highest', w: 15, right: 1 }], rocks.map((r) => [r.rock, r.metres.toFixed(1), show(r.grade), show(r.max)])); }
    }

    // Map and sections, each at the largest round scale that fits the page.
    const placed = model.holes.some((h) => h.placed);
    const fit = (wide, high, roomW, roomH) => SCALES.find((r) => wide * perMetre(r) <= roomW && high * perMetre(r) <= roomH) || SCALES[SCALES.length - 1];
    const rocksLegend = () => { if (model.rocks.length) legend([...model.rocks.slice(0, T.rocks.length).map((r) => ({ colour: Draw.rockColour(model, r.key, T), text: r.name })), ...(model.rocks.length > T.rocks.length ? [{ colour: T.other, text: 'Other' }] : [])], 'Rock type'); };
    const gradesLegend = () => { if (o.element) legend(Draw.gradeLegend(o.element, o.cutoff, T), unit); };
    if (placed) {
      doc.newPage(); heading('Map of the holes');
      const probe = Draw.map(model, { width: WIDE, maxHeight: 640, theme: T, plan: o.plan, font: 8 }), ratio = SCALES.find((r) => perMetre(r) <= probe.scale) || SCALES[SCALES.length - 1];
      const g = Draw.map(model, { width: WIDE, theme: T, plan: o.plan, scale: perMetre(ratio), font: 8 });
      doc.y += 6; doc.drawing(g, M, doc.y); doc.y += g.h; scaleBar(ratio, `Scale 1:${ratio.toLocaleString('en')} on A4`);
      para('Dots are the hole collars. Lines show where each hole goes underground, seen from above.', 9, { colour: T.soft });
      o.plan.list.forEach((s, i) => {
        const sec = { ...s, azimuth: o.azimuth, width: o.width }, e = Draw.sectionExtent(model, sec, o.plan); if (!e.holes.length) return;
        const r = fit(e.d1 - e.d0, e.z1 - e.z0, WIDE - 36, 600), d = Draw.section(model, { width: WIDE, theme: T, scale: perMetre(r), plan: o.plan, section: sec, element: o.element, cutoff: o.cutoff, found, font: 8 });
        doc.newPage(); heading(`Section ${i + 1}: ${e.holes.map((h) => h.id).join(', ')}`.slice(0, 70));
        doc.y += 4; doc.drawing(d, M, doc.y); doc.y += d.h; scaleBar(r, `Scale 1:${r.toLocaleString('en')} on A4, looking ${Drill.compassName(o.azimuth - 90)}`); rocksLegend(); gradesLegend();
        para(`Shows data within ${metres(o.width / 2)} ${U} of the section. The dashed line joins the hole collars and is not a surveyed surface.` + (o.element ? ' Bold labels give the best intersection of each hole.' : ''), 9, { colour: T.soft });
      });
    }
    if (o.estimate) {
      const r = o.estimate, s = o.estimateSettings;
      doc.newPage(); heading(`Rough estimate, ${unit}`);
      para('For learning only. This is not a JORC resource or reserve. Reporting one needs a Competent Person to check the work and sign it off.', 10, { bold: true });
      if (r.tonnes) {
        const why = [...(o.suggested ? [o.suggested] : []), ...r.doubts, ...(o.doubts ? [`${plural(o.doubts, 'sample')} in the zone ${o.doubts === 1 ? 'does' : 'do'} not match the lab.`] : [])];
        para(`About ${Estimate.about(r.tonnes)} tonnes of rock at ${Estimate.rough(r.grade)} ${unit}${r.metal === null ? '' : `, holding about ${Estimate.metalText(o.element, r.metal)}`}.`, 12);
        para(`Leaving out one hole at a time${s.layer ? '' : ', or changing the slope,'} gives ${Estimate.span(r.range.tonnes)} tonnes at ${Estimate.span(r.range.grade, Estimate.rough)} ${unit}. A simpler method, which gives every place the thickness and grade of its nearest hole, gives about ${Estimate.about(r.check.tonnes)} tonnes at ${Estimate.rough(r.check.grade)} ${unit}.`, 10);
        if (why.length) { para(`Do not rely on this figure yet: ${plural(why.length, 'reason')}`, 10, { bold: true, after: 2 }); for (const w of why) para(`- ${w}`, 9.5, { after: 1 }); doc.y += 5; }
        if (o.estimateLimits?.length) { para('The suggested zone drawn at another grade:', 9.5, { after: 0 }); table([{ name: `Edge of the zone, ${unit}`, w: 25, right: 1 }, { name: 'Tonnes', w: 25, right: 1 }, { name: `Average, ${unit}`, w: 20, right: 1 }, { name: 'Metal', w: 30, right: 1 }], o.estimateLimits.map((q) => [show(q.limit), Estimate.about(q.tonnes), Estimate.rough(q.grade), Estimate.metalText(o.element, q.metal)])); }
        const [i] = o.plan.list.map((q, k) => [k, found.filter((w) => q.holes.includes(w.hole.id)).reduce((t, w) => t + w.metal, 0)]).sort((a, b) => b[1] - a[1])[0], sec = { ...o.plan.list[i], azimuth: o.azimuth, width: o.width };
        const e = Draw.sectionExtent(model, sec, o.plan), q = fit(e.d1 - e.d0, e.z1 - e.z0, WIDE - 36, 250), d = Draw.section(model, { width: WIDE, theme: T, scale: perMetre(q), plan: o.plan, section: sec, element: o.element, cutoff: o.cutoff, estimate: r, zone: s.zone, font: 8 });
        need(d.h + 70); doc.y += 6; doc.drawing(d, M, doc.y); doc.y += d.h; scaleBar(q, `Section ${i + 1}, scale 1:${q.toLocaleString('en')} on A4`); gradesLegend();
      } else para('The zone is not in any hole.');
      para(`How it was made: the ore zone is treated as one layer. The black line beside each hole shows where the zone starts and ends. ${o.zoneEdited ? `The user set it in ${plural(o.zoneEdited, 'hole')}, and the tool suggested the rest from the grades.` : 'The tool suggested it from the grades, and nobody has changed it.'} Between the holes, the thickness comes from the holes around, and the grade from every sample inside the zone. Settings: edge of the zone ${show(s.limit)} ${unit}, ${s.layer ? `layer slope ${s.dip}° towards ${s.dipDirection}°${s.fitted ? '' : ' (entered by the user)'}` : 'slope unknown, so the layer was drawn flat'}, reach ${metres(s.reach)} ${U}, density ${s.density} tonnes per cubic metre (${o.densityGuess ? 'a common starting value, not measured' : 'entered by the user'}), ${s.topCut ? `results above ${show(s.topCut)} cut to that value` : 'no limit on high results'}.`, 9, { colour: T.soft });
    }
    if (o.logs) for (const hole of model.holes) {
      if (!hole.assays.length && !hole.liths.length) continue;
      doc.newPage(); heading(`Log of ${hole.id}`);
      const v = hole.surveys[0];
      para([hole.placed && `Easting ${hole.e.toFixed(1)}, northing ${hole.n.toFixed(1)}, elevation ${hole.z.toFixed(1)} ${U}.`, hole.placed && `Azimuth ${show(v.az)}°, dip ${show(v.dip)}° at the top.`, `Depth ${metres(hole.depth)} ${U}.`].filter(Boolean).join(' '), 9.5);
      const els = [o.element, ...model.elements.filter((x) => x !== o.element)].filter(Boolean).slice(0, 3);
      const g = Draw.log(model, { hole, width: WIDE, height: 640, theme: T, elements: els, cutoff: o.cutoff, found, font: 8 });
      doc.drawing(g, M, doc.y); doc.y += g.h; gradesLegend();
    }

    if (model.control) {
      const c = model.control, label = c.groups.some((g) => g.label === unit) ? unit : c.groups[0]?.label, shown = c.groups.filter((g) => g.label === label);
      doc.newPage(); heading(`Control samples, ${label}`);
      para(`${plural(c.total, 'control sample')} checked. Standards should come back close to their certified value, blanks close to nothing, and repeats close to the first result.`);
      legend([{ colour: Draw.stateColour(T, 'ok'), text: 'Within limits' }, { colour: Draw.stateColour(T, 'bad'), text: 'Outside limits (diamond)' }], 'Points'); doc.y += 4;
      for (const g of shown) {
        const d = g.kind === 'repeat' ? Draw.repeatChart(g, { width: 300, height: 260, theme: T, font: 8 }) : Draw.controlChart(g, { width: WIDE, height: 130, theme: T, font: 8 });
        need(d.h + 52); doc.y += 16; doc.text(M, doc.y, g.name, 11, { bold: true }); doc.y += 2; para(Control.verdict(g).replace(/ (Give the certified value|, so set a limit) below.*$/, ''), 9.5, { after: 5 }); doc.drawing(d, M, doc.y); doc.y += d.h + 6;
      }
      if (c.findings.length) { heading('Control samples to look at', 100); table([{ name: 'Priority', w: 11 }, { name: 'Sample', w: 14 }, { name: 'Result', w: 38 }, { name: 'Likely cause and effect', w: 48 }], c.findings.slice(0, 100).map((f) => [{ 3: 'Fix first', 2: 'Check', 1: 'Minor' }[f.level], f.sample, f.what, [f.cause, f.around && `This may affect ${f.around}.`].filter(Boolean).join(' ')])); }
      const std = c.groups.filter((g) => g.kind === 'standard' && g.known);
      if (std.length) { heading('Standards, all results', 100); table([{ name: 'Standard', w: 20 }, { name: 'Result', w: 14 }, { name: 'Tests', w: 9, right: 1 }, { name: 'Certified', w: 13, right: 1 }, { name: 'Average', w: 13, right: 1 }, { name: 'Difference', w: 13, right: 1 }, { name: 'Outside limits', w: 15, right: 1 }], std.map((g) => [g.name, g.label, String(g.points.length), show(g.expected), show(g.average), `${g.bias > 0 ? '+' : ''}${g.bias.toFixed(1)}%`, String(g.bad)])); }
      para(`Limits used: standards fail beyond ${'three standard deviations'} from the certified value (five times the usual spread when no certified value is given). Blanks fail above ${c.limits.blank} times the lab's lower limit unless a limit was typed in. Repeats should agree within ${c.limits.lab}% (lab), ${c.limits.coarse}% (coarse) or ${c.limits.field}% (field) for ${c.limits.share}% of the pairs. Pairs averaging under ${c.limits.low} times the lab's lower limit are not judged.`, 9, { colour: T.soft });
    }
    doc.newPage(); heading('Data check');
    if (model.control?.findings.length) para('Problems with control samples are on the control sample pages.');
    if (!all) para('No problems were found.');
    const NAMES = { 3: 'Fix first', 2: 'Check', 1: 'Minor' };
    if (model.findings.length) table([{ name: 'Priority', w: 12 }, { name: 'Hole', w: 12 }, { name: 'File and line', w: 20 }, { name: 'Problem', w: 40 }, { name: 'What the tool did', w: 32 }], model.findings.map((x) => [NAMES[x.level], x.hole, `${x.table || ''}${x.line ? ` line ${x.line}` : ''}`, x.what, x.did]));
    if (model.lab) {
      heading('Sample table against the lab');
      para(`${model.lab.agreed.toLocaleString('en')} of ${plural(model.lab.values, 'result')} agree with the lab. The drawings and intersections use the values in the sample table, not the lab's.`);
      for (const e of model.lab.errors) para(e);
      if (model.lab.findings.length) table([{ name: 'Priority', w: 12 }, { name: 'Sample', w: 14 }, { name: 'Lab', w: 16 }, { name: 'Table', w: 20 }, { name: 'Likely cause', w: 46 }], model.lab.findings.slice(0, 300).map((x) => [NAMES[x.level], `${x.sample}${x.element ? ' ' + x.element : ''}`, x.lab, x.table, x.cause]));
      if (model.lab.findings.length > 300) para(`${model.lab.findings.length - 300} more items are not listed.`, 9);
    } else para('The sample results were not compared with the lab\'s original files.');
    heading('How this was made', 120);
    para('Hole paths were calculated from the surveys with the minimum curvature method. Results below the lab\'s limit count as half the limit. Unsampled parts inside an intersection count as zero. This report does not contain a reportable resource, and it does not replace a review by a qualified geologist.', 9.5);
    doc.pages.forEach((p, i) => { const s = `Page ${i + 1} of ${doc.pages.length}`, name = encode((o.project || 'Drilling report').slice(0, 70)); p.push(`BT /R 8 Tf ${rgb(T.soft)} rg 1 0 0 1 ${M} 24 Tm (${name}) Tj ET BT /R 8 Tf 1 0 0 1 ${f(PW - M - textWidth(s, 8))} 24 Tm (${s}) Tj ET`); });
    return doc.bytes(o.project || 'Drilling report');
  }
  function intersectionsCsv(model, o) {
    return Drill.toCsv([['Hole_ID', 'From_m', 'To_m', 'Length_m', o.element.label.replace(/ /g, '_'), 'Samples_not_matching_lab'], ...Drill.intersections(model, o.element, o).map((r) => [r.hole.id, +r.from.toFixed(2), +r.to.toFixed(2), +r.length.toFixed(2), +r.grade.toPrecision(4), r.doubt.length])]);
  }
  const api = { make, intersectionsCsv };
  if (node) module.exports = api; else root.Report = api;
})(globalThis);
