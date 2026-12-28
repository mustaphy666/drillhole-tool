const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const Drill = require('../app/drill.js'), Read = require('../app/read.js'), Report = require('../app/report.js'), Draw = require('../app/draw.js');
const table = (file, text) => { const s = { name: null, ...Read.parseDelimited(text) }; return { file, sheet: null, ...s, ...Drill.recognise(s) }; };
const project = (files) => Drill.build(Object.entries(files).map(([n, t]) => table(n, t)));
const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a} is not near ${b}`);
const COLLAR = 'BHID,X,Y,RL,EOH\nA1,1000,2000,300,50\nA2,1000,2050,301,50\n', SURVEY = 'BHID,AT,BRG,DIP\nA1,0,90,-60\nA2,0,90,-60\n';
const LITH = 'BHID,FROM,TO,LITH\nA1,0,50,Schist\nA2,0,50,Granite\n', ASSAY = 'BHID,FROM,TO,SAMPLE,Au_ppm\nA1,0,10,S1,0.1\nA1,10,12,S2,2\nA1,12,13,S3,0.2\nA1,13,15,S4,4\nA1,15,50,S5,<0.01\nA2,0,50,S6,0.02\n';

test('a clean project has no findings', () => { const m = project({ COLLAR, SURVEY, LITH, ASSAY }); assert.deepEqual(m.findings, []); assert.equal(m.holes.length, 2); });

test('straight hole and quarter circle land where geometry says', () => {
  const p = Drill.makePath([0, 0, 0], [{ at: 0, az: 90, dip: -60 }])(100); near(p[0], 50); near(p[1], 0); near(p[2], -86.603);
  // From straight down to level over 100 m is a quarter circle of radius 200/pi.
  const r = 200 / Math.PI, curve = Drill.makePath([0, 0, 0], [{ at: 0, az: 0, dip: -90 }, { at: 100, az: 0, dip: 0 }]);
  near(curve(100)[1], r); near(curve(100)[2], -r); near(curve(50)[1], r * (1 - Math.cos(Math.PI / 4))); near(curve(50)[2], -r * Math.sin(Math.PI / 4));
});

test('intersections match a hand calculation', () => {
  const m = project({ COLLAR, SURVEY, LITH, ASSAY }), au = m.elements[0], run = (o) => Drill.intersections(m, au, { cutoff: 0.5, ...o });
  const [r, ...rest] = run({}); assert.equal(rest.length, 0); assert.deepEqual([r.from, r.to], [10, 15]); near(r.grade, (2 * 2 + 1 * 0.2 + 2 * 4) / 5, 1e-9);
  assert.equal(run({ maxWaste: 0.5 }).length, 2); assert.equal(run({ minLength: 6 }).length, 0);
  near(Drill.byRock(m, au).find((x) => x.rock === 'Schist').grade, (1 + 4 + 0.2 + 8 + 35 * 0.005) / 50, 1e-9);
});

test('low grade is not joined when the average would fall below the cut-off', () => {
  const m = project({ COLLAR, a: 'BHID,FROM,TO,Au_ppm\nA1,0,1,0.5\nA1,1,3,0\nA1,3,4,0.5\n' });
  assert.equal(Drill.intersections(m, m.elements[0], { cutoff: 0.5 }).length, 2);
});

test('unsampled gaps count as zero and are flagged', () => {
  const m = project({ COLLAR, a: 'BHID,FROM,TO,Au_ppm\nA1,0,1,3\nA1,2,3,3\n' }), [r] = Drill.intersections(m, m.elements[0], { cutoff: 0.5 });
  near(r.grade, 2, 1e-9); assert.equal(r.gap, true);
});

test('other ways of writing the same project', () => {
  const m = project({ c: 'Hole No;Easting (m);Northing (m);Elevation;Total Depth;Azimuth;Dip\nB1;1000,5;2000;300;60;90;60\nB2;1000,5;2100;300;60;90;60\n', a: 'HoleNo\tDepth From\tDepth To\tLithology\tAu (ppb)\nB1\t0\t30\tSchist\t100\nB1\t30\t60\tVein\t2500\n' });
  assert.equal(m.holes[0].e, 1000.5); near(m.holes[0].at(60)[2], 300 - 51.96); assert.equal(m.rocks.length, 2); assert.equal(m.elements[0].label, 'Au ppb'); assert.equal(Drill.startCutoff(m, m.elements[0]), 500);
});

test('hole names written another way in a whole file are matched, a single odd one is not', () => {
  const same = project({ COLLAR: COLLAR.replace(/A(\d)/g, 'A-0$1'), SURVEY, LITH, ASSAY });
  assert.equal(same.holes.reduce((n, h) => n + h.assays.length, 0), 6); assert.deepEqual(same.findings.map((f) => [f.type, f.level]), [['names', 2], ['names', 2], ['names', 2]]);
  const one = project({ COLLAR, SURVEY, LITH, ASSAY: ASSAY.replace('A2,', 'A-2,') }); assert.ok(one.findings.some((f) => f.type === 'unknown'));
});

test('degrees under plain headings are turned into metres, a small local grid is not', () => {
  const at = (rows) => project({ c: `BHID,X,Y,RL,EOH\n${rows}` }), m = at('A1,6.001,-1.001,300,50\nA2,6.002,-1.001,300,50\nA3,6.003,-1.002,300,50\n');
  near(m.holes[1].e - m.holes[0].e, 111.3, 0.1); assert.ok(m.findings.some((f) => f.type === 'degrees'));
  assert.equal(at('A1,0,0,300,50\nA2,25,0,300,50\nA3,50,10,300,50\n').holes[1].e, 25);
});

test('two assay files in different units become one element', () => {
  const m = project({ COLLAR, a: 'BHID,FROM,TO,Au_ppm\nA1,0,1,2\n', b: 'BHID,FROM,TO,Au_ppb\nA2,0,1,3000\n' });
  assert.equal(m.elements.length, 1); near(m.holes[1].assays[0].values.get(m.elements[0]).n, 3, 1e-9);
});

test('latitude and longitude become metres', () => {
  const m = project({ c: 'HoleID,Latitude,Longitude,Elevation,Depth\nC1,7.000,4.000,300,50\nC2,7.001,4.000,300,50\n' });
  near(Math.abs(m.holes[0].n - m.holes[1].n), 110.6, 0.1);
});

test('without locations the logs and intersections still work', () => {
  const m = project({ LITH, ASSAY }), plan = Drill.sections(m, 0); assert.equal(m.holes.length, 2); assert.equal(plan.list.length, 0);
  assert.ok(Report.make(m, { plan, azimuth: 0, width: 10, element: m.elements[0], cutoff: 0.5, minLength: 1, maxWaste: 2, logs: true }).length > 1000);
});

test('vertical holes on a grid and one single hole can be drawn', () => {
  for (const c of ['BHID,X,Y,RL,EOH\nV1,0,0,100,50\nV2,40,0,100,50\nV3,0,200,100,50\nV4,40,200,100,50\n', 'BHID,X,Y,RL,EOH\nV1,0,0,100,50\n']) {
    const m = project({ c }), az = Drill.sectionDirection(m), plan = Drill.sections(m, az);
    if (m.holes.length > 1) { assert.equal(az, 90); assert.equal(plan.list.length, 2); }
    for (const s of plan.list) { const g = Draw.section(m, { width: 360, theme: Draw.THEMES.light, plan, section: { ...s, azimuth: az, width: plan.width } }); assert.ok(g.items.every((i) => Object.values(i).flat(2).every((v) => typeof v !== 'number' || Number.isFinite(v)))); }
  }
});

test('each kind of drilling mistake is reported', () => {
  const types = (files) => new Set(project({ COLLAR, SURVEY, LITH, ASSAY, ...files }).findings.map((f) => f.type)), has = (files, ...t) => { const got = types(files); for (const x of t) assert.ok(got.has(x), `${x} not in ${[...got]}`); };
  has({ COLLAR: COLLAR + 'A2,1,1,1,1\n' }, 'twice'); has({ COLLAR: COLLAR + 'A3,,2000,300,50\n' }, 'nocoord'); has({ COLLAR: COLLAR + 'A3,1000,2100,,50\n' }, 'noelev', 'nosurvey', 'noassay'); has({ COLLAR: COLLAR + 'A3,1000,2100,300,\n' }, 'nodepth');
  has({ COLLAR: COLLAR + 'A3,1000,2100,300,50\nA4,1000,2150,300,50\nA5,100000,2150,300,50\n' }, 'far');
  has({ SURVEY: SURVEY + 'A1,20,400,-60\n' }, 'survey'); has({ SURVEY: SURVEY + 'A1,0,90,-61\n' }, 'survey2'); has({ SURVEY: SURVEY + 'A1,80,90,-60\n' }, 'surveydeep'); has({ SURVEY: SURVEY + 'A1,20,19,-60\nA1,40,90,-60\n' }, 'spike'); has({ SURVEY: SURVEY + 'A1,20,60,-60\nA1,40,60,-60\n' }, 'bend');
  has({ LITH: 'BHID,FROM,TO,LITH\nA1,0,30,Schist\nA1,20,50,Vein\nA2,0,10,Soil\nA2,12,40,\n' }, 'overlapliths', 'norock', 'short'); has({ LITH: 'BHID,FROM,TO,LITH\nA1,0,10,Schist\nA1,20,50,Vein\n' }, 'gapliths');
  has({ ASSAY: 'BHID,FROM,TO,SAMPLE,Au_ppm\nA1,0,10,S1,0.1\nA1,12,11,S2,2\nA1,40,70,S3,2\nA1,x,3,S4,2\nA1,20,30,S1,abc\nA-01,0,1,S9,1\n,3,4,S10,1\n' }, 'backwards', 'toodeep', 'badinterval', 'sample2', 'notnumber', 'gapassays', 'unknown', 'nohole');
  assert.ok(project({ COLLAR, ASSAY: ASSAY + 'A-01,0,1,S9,1\n' }).findings.some((f) => /It may be A1/.test(f.what)));
});

test('the sample project: every planted mistake is reported', () => {
  const read = (f) => table(f, fs.readFileSync(path.join(__dirname, '../samples', f), 'utf8')), m = Drill.build(['collar.csv', 'survey.csv', 'geology.csv', 'assays.csv', 'lab_results.csv'].map(read));
  const planted = JSON.parse(fs.readFileSync(path.join(__dirname, '../samples/planted_mistakes.json'))); assert.equal(planted.length, 13);
  for (const p of planted.filter((x) => x[0] !== 'Q')) { const id = p.split(/[: ]/)[0]; assert.ok(id[0] === 'S' ? m.lab.findings.some((f) => f.sample === id) : m.findings.some((f) => f.hole === id), p); }
});

test('the PDF has correct offsets and safe text', () => {
  const m = project({ COLLAR, SURVEY, LITH: LITH.replace('Schist', 'Gn(eiss) \\ é 石'), ASSAY }), plan = Drill.sections(m, 90);
  const out = Buffer.from(Report.make(m, { project: 'A (test) \\ “é”', plan, azimuth: 90, width: 20, element: m.elements[0], cutoff: 0.5, minLength: 1, maxWaste: 2, logs: true })).toString('latin1');
  const start = +/startxref\n(\d+)/.exec(out)[1]; assert.equal(out.slice(start, start + 4), 'xref');
  [...out.slice(start).matchAll(/(\d{10}) 00000 n/g)].forEach((x, i) => assert.ok(out.slice(+x[1]).startsWith(`${i + 1} 0 obj`)));
  assert.ok(!/NaN|undefined|Infinity/.test(out));
});

test('government report layout: elements and units sit below the method names', () => {
  const top = 'H0002,Version,3\nH0100,Tenement_name,EL1\n';
  const m = project({
    c: top + 'H1000,Hole_ID,Total depth,Elevation,MGA_E,MGA_N,Dip,Azimuth_mag\nH1001,Units,metres,metres,metres,metres,degrees,degrees\nD,X1,30,700,560000,5390000,-60,55\nEOF\n',
    s: top + 'H1000,Hole_ID,Depth,Method,Dip,Azimuth_MGA\nH1001,,metres,,degrees,degrees\nD,X1,0,CO,-60,69\nEOF\n',
    a: top + 'H1000,Hole ID,Sample ID,From,To,ME-XRF05,ME-ICP41,Cu-OG46,PUL-QC,ME-XRF10\nH1001,Unit,,metres,metres,Sn,Al,Cu,Pass75um,Sn\nH1002,Code,,,,ppm,%,%,%,%\nH1003,Limit,,,,5,0.01,0.001,0.01,0.01\nD,X1,X1 0 - 1,0,1,107,0.4,,,\nD,X1,X1 1 - 2,1,2,>10000,0.4,,,1.12\nD,X1,CHK5,1,2,12,,,,\nD,X1,X1 2 - 3,2,3,<5,,,,\nEOF\n' });
  assert.equal(m.holes[0].surveys[0].az, 69); assert.deepEqual(m.elements.map((e) => e.symbol + ' ' + e.unit), ['Sn ppm', 'Al %', 'Sn %']);
  assert.equal(Drill.mainElement(m).label, 'Sn ppm'); near(m.holes[0].assays[1].values.get(m.elements[0]).n, 11200, 1e-6); near(m.holes[0].assays[2].values.get(m.elements[0]).n, 2.5, 1e-9);
  assert.deepEqual(m.findings.map((f) => [f.level, f.type.slice(0, 4)]), [[1, 'over'], [1, 'repe'], [1, 'gapa']].filter(([, t]) => t !== 'gapa'));
});

test('evenly spaced sections: every hole shows on the section that lists it', () => {
  let c = 'HOLE,X,Y,Z,EOH,DIP,AZI\n'; for (let i = 0; i < 120; i++) c += `H${i},${1361.3 * ((i * 0.618034) % 1)},${3000 * ((i * 0.414214) % 1)},100,50,-90,0\n`;
  const m = project({ c }), plan = Drill.sections(m, 0); assert.ok(plan.even);
  for (const s of plan.list) { const x = Draw.sectionExtent(m, { ...s, azimuth: 0, width: plan.width }, plan); for (const id of s.holes) assert.ok(x.holes.some((h) => h.id === id), id); }
});

test('a result near the top of a test range is replaced by the second test, and lower ones are not', () => {
  const m = project({ COLLAR, a: 'BHID,FROM,TO,Sn_ppm,Sn_pct\nA1,0,1,>10000,3.6\nA1,1,2,8000,1.1\nA1,2,3,5000,0.6\nA1,3,4,900,\nA1,4,5,1200,\n' }), sn = Drill.mainElement(m); assert.equal(sn.label, 'Sn ppm');
  assert.deepEqual(m.holes[0].assays.map((a) => Math.round(a.values.get(sn).n)), [36000, 11000, 5000, 900, 1200]);
});
