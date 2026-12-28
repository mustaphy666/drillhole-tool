// Checks how standards, blanks and repeats are found and judged.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const Drill = require('../app/drill.js'), Read = require('../app/read.js'), Control = require('../app/control.js'), Report = require('../app/report.js');
const load = (files) => Object.entries(files).map(([file, text]) => { const s = { name: null, ...Read.parseDelimited(text) }; return { file, sheet: null, ...s, ...Drill.recognise(s) }; });
const run = (files, given, limits) => Control.judge(Control.read(load(files)), given, limits);
const LAB = 'Sample,Au\nUnits,ppm\n', CERT = 'Standard,Element,Certified_value,SD,Unit\nREF-1,Au,1.00,0.05,ppm\n';
const states = (g) => g.points.map((p) => p.state).join(' ');

test('a standard fails beyond three standard deviations, and two close together beyond two are a warning', () => {
  const j = run({ lab: LAB + 'REF-1,1.02\nS1,5\nREF-1,1.16\nS2,3\nS3,4\nREF-1,1.14\nREF-1,0.99\nREF-1,0.89\nREF-1,0.97\nREF-1,0.88\nREF-1,1.11\n', cert: CERT }), g = j.groups[0];
  assert.equal(states(g), 'ok bad ok ok watch ok watch ok'); assert.equal(g.known, true); assert.equal(j.findings[0].level, 3); assert.equal(j.findings[0].around, '3 samples around it, S1 to S3');
});
test('certified values in another unit are converted', () => { const g = run({ lab: 'Sample,Au_ppb\nREF-1,1020\nREF-1,980\n', cert: CERT }).groups[0]; assert.equal(g.expected, 1000); assert.equal(g.sd, 50); assert.equal(states(g), 'ok ok'); assert.ok(Math.abs(g.bias) < 1e-9); });
test('without a certified value only results far from the rest are flagged, and never as "fix first"', () => {
  const j = run({ lab: LAB + [1.5, 1.52, 1.49, 1.51, 1.5, 3.1, 1.48].map((v) => `STD-A,${v}`).join('\n') }); assert.equal(states(j.groups[0]), 'ok ok ok ok ok bad ok'); assert.equal(j.findings[0].level, 2);
  assert.equal(states(run({ lab: LAB + 'STD-A,1.5\nSTD-A,3\n' }).groups[0]), 'unknown unknown');
});
test('nine in a row on one side show a lab that reads low', () => { const j = run({ lab: LAB + Array(9).fill('REF-1,0.96').join('\n'), cert: CERT }); assert.equal(j.groups[0].drift, 'low'); assert.match(j.findings[0].what, /4\.0% below/); });
test('a blank fails above five times the lower limit, and the limit can be changed', () => {
  const files = { lab: LAB + 'S1,<0.01\nBLANK,<0.01\nBLANK,0.05\nS2,9\nBLANK,0.06\n' }, j = run(files); assert.equal(states(j.groups[0]), 'ok ok bad'); assert.match(j.findings[0].cause, /S2, is rich/);
  assert.equal(run(files, {}, { blank: 10 }).findings.length, 0); assert.equal(run({ lab: LAB + 'S1,2\nBLANK,0.3\n' }).groups[0].points[0].state, 'unknown');
});
test('repeats: difference over the average of the pair, and low pairs are not judged', () => {
  const g = run({ lab: LAB + 'S1,1.00\nS2,2.00\nS3,0.02\nS4,<0.01\nS1 DUP,1.10\nREP S2,2.30\nS3 R2,1\nS3 DUP,0.05\n' }).groups.find((x) => x.kind === 'repeat');
  assert.equal(states(g), 'ok bad low'); assert.ok(Math.abs(g.points[0].difference - 100 * 0.1 / 1.05) < 1e-9); assert.equal(g.share, 50);
});
test('a list of control samples gives the hidden ones their meaning', () => {
  const files = { list: 'Sample_ID,QC_Type,Standard,Parent_ID\nS2,Standard,REF-1,\nS4,Field Duplicate,,S3\nS5,Blank,,\n', lab: LAB + 'S1,2\nS2,1.01\nS3,4\nS4,5\nS5,<0.01\n', cert: CERT, collar: 'BHID,X,Y\nA,1,2\n', a: 'BHID,FROM,TO,SAMPLE,Au_ppm\nA,0,1,S1,2\nA,1,2,S3,4\n' };
  const tables = load(files), j = Control.judge(Control.read(tables)); assert.deepEqual(tables.map((t) => t.role), ['control', 'lab', 'certified', 'collar', 'assay']);
  assert.deepEqual(j.groups.map((g) => [g.kind, g.name, states(g)]), [['standard', 'REF-1', 'ok'], ['blank', 'Blank', 'ok'], ['repeat', 'Field duplicates', 'ok']]);
  assert.deepEqual(Drill.build(tables).lab.findings, []);
});
test('results kept in the company list are used when the lab file is missing', () => { const j = run({ list: 'sample_id,qc_type,qc_name,Au_ppm\nX1,CRM,REF-1,1.30\nX2,CRM,REF-1,1.0\n', cert: CERT }); assert.equal(states(j.groups[0]), 'bad ok'); assert.equal(j.findings[0].around, ''); });
test('ordinary samples and a lab file with a sample type column are left alone', () => {
  assert.equal(Control.read(load({ lab: LAB + 'S1,2\nCORE-2,3\nREPUBLIC-1,3\n' })).total, 0); assert.equal(load({ lab: 'Sample,Sample type,Au_ppm\nS1,Core,2\nS2,Core,3\nS3,Core,1\nSTD1,Standard,1\n' })[0].role, 'lab');
});
test('the sample project: the three planted control problems are found, and nothing else', () => {
  const dir = path.join(__dirname, '../samples'), files = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.csv')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')])), tables = load(files), m = Drill.build(tables);
  m.control = Control.judge(Control.read(tables)); const [swap, blank, low, low2] = m.control.findings; assert.equal(m.control.findings.length, 4);
  for (const p of JSON.parse(files['planted_mistakes.json'] || fs.readFileSync(path.join(dir, 'planted_mistakes.json'))).filter((x) => x[0] === 'Q')) assert.ok(m.control.findings.some((f) => p.startsWith(f.sample)), p);
  assert.match(swap.cause, /GEO-H/); assert.match(blank.cause, /carried over/); assert.match(low.cause + low2.cause, /drifted.*drifted/);
  const out = Buffer.from(Report.make(m, { project: 'x', plan: Drill.sections(m, 90), azimuth: 90, width: 50, element: m.elements[0], cutoff: 0.5, minLength: 1, maxWaste: 2 })).toString('latin1'); assert.match(out, /Control samples, Au g\/t/); assert.ok(!/NaN|undefined|Infinity/.test(out));
});
test('check samples kept in the sample table: repeats and unnamed standards are told apart', () => {
  let a = 'Hole,From,To,Sample,Sn_ppm,Cu_ppm,Zn_ppm,Sn_pct\n', k = 0;
  for (let i = 0; i < 40; i++) { a += `H1,${i},${i + 1},M${i},${50 + i * 3},${90 + i * 5},${200 - i},\n`; if (i % 5 === 1) a += `H1,${i},${i + 1},M${i}a,${52 + i * 3},${92 + i * 5},${204 - i},\n`; if (i % 5 === 3) a += `H1,${i},${i + 1},X${++k},${k % 2 ? 2000 + k : 700 + k},${k % 2 ? 30 : 4000 + k},${k % 2 ? 1500 + k : 20},\n`; }
  const j = run({ a, collar: 'Hole,X,Y\nH1,1,2\n' }), sn = j.groups.filter((g) => g.label === 'Sn ppm'); assert.deepEqual(sn.map((g) => [g.kind, g.name, g.points.length]), [['standard', 'Unnamed standard 1', 4], ['standard', 'Unnamed standard 2', 4], ['repeat', 'Field duplicates', 8]]);
  assert.equal(j.total, 16);
});
