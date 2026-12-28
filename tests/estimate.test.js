// Checks the rough estimate against cases where the answer is known.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const Drill = require('../app/drill.js'), Read = require('../app/read.js'), Estimate = require('../app/estimate.js');
const project = (files, o) => Drill.build(Object.entries(files).map(([file, text]) => { const s = { name: null, ...Read.parseDelimited(text) }; return { file, sheet: null, ...s, ...Drill.recognise(s) }; }), o);
const RULES = { cutoff: 0.5 };

// A flat-sided layer of one grade, drilled by a 5 by 5 grid of vertical holes 40 apart.
function layer(dip, thickness, unit, extra = {}) {
  const n = Estimate.frame(dip, 270)[2], mid = [80, 80, -150]; let c = 'HOLE,X,Y,Z,EOH\n', a = 'HOLE,FROM,TO,Au_ppm\n', k = 0;
  for (let x = 0; x <= 160; x += 40) for (let y = 0; y <= 160; y += 40) { c += `H${++k},${x},${y},0,300\n`; for (let z = 0; z < 300; z++) a += `H${k},${z},${z + 1},${Math.abs((x - mid[0]) * n[0] + (y - mid[1]) * n[1] + (-z - 0.5 - mid[2]) * n[2]) < thickness / 2 ? 3 : 0.01}\n`; }
  const m = project({ c, a }, { unit }), s = Estimate.suggest(m, m.elements[0], RULES);
  return { m, s, r: Estimate.run(m, m.elements[0], { ...s, ...RULES, ...extra }) };
}
for (const [dip, thickness] of [[0, 20], [45, 12]]) test(`a layer ${thickness} m thick sloping ${dip} degrees: tonnes within 8%, exact grade, no doubts`, () => {
  const { s, r } = layer(dip, thickness); assert.ok(Math.abs(s.dip - dip) <= 2); if (dip) assert.ok(Math.abs(s.dipDirection - 270) <= 2);
  // The estimate reaches about half a hole spacing past the outer holes.
  const known = (200 * 200 / Math.cos(dip * Math.PI / 180)) * thickness * 2.7;
  assert.ok(Math.abs(r.tonnes / known - 1) < 0.08, `${r.tonnes / known}`); assert.ok(Math.abs(r.tonnes / (r.area * thickness * 2.7) - 1) < 0.06); assert.ok(Math.abs(r.grade - 3) < 0.05); assert.ok(Math.abs(r.metal - r.tonnes * 3 / 1e6) < 0.01); assert.deepEqual(r.doubts, []);
});
test('feet are turned into cubic metres', () => { const a = layer(0, 20).r, b = layer(0, 20, 'ft').r; assert.ok(Math.abs(b.tonnes / a.tonnes - 0.0283168) < 1e-5); });
test('the zone can be changed: half the thickness gives half the tonnes, and a hole without it takes tonnes away', () => {
  const { m, s, r } = layer(0, 20), half = Object.fromEntries(Object.entries(s.zone).map(([k, z]) => [k, { from: z.from, to: z.from + 10 }])), go = (zone) => Estimate.run(m, m.elements[0], { ...s, ...RULES, zone });
  assert.ok(Math.abs(go(half).tonnes / r.tonnes - 0.5) < 0.01); const less = go({ ...s.zone, H13: null }).tonnes / r.tonnes; assert.ok(less > 0.94 && less < 0.98, `${less}`);
  // Poor rock inside the zone lowers the grade: 20 m at 3 and 20 m at 0.01.
  assert.ok(Math.abs(go(Object.fromEntries(Object.entries(s.zone).map(([k, z]) => [k, { from: z.from - 10, to: z.to + 10 }]))).grade - 1.505) < 0.02);
});
test('the zone bridges poor rock only while the rich rock pays for it, and prefers parts that line up', () => {
  const part = (list, limit = 1) => { const m = project({ c: 'HOLE,X,Y,Z,EOH\nA,0,0,0,50\n', a: 'HOLE,FROM,TO,Au_ppm\n' + list.map((v, i) => `A,${i},${i + 1},${v}`).join('\n') }), z = Estimate.bestPart(m.holes[0], m.elements[0], limit); return z && [z.from, z.to]; };
  assert.deepEqual(part([0, 5, 0, 0, 5, 0]), [1, 5]); assert.deepEqual(part([0, 5, 0, 0, 0, 0, 0, 0, 6, 0]), [8, 9]); assert.equal(part([0, 0.5, 0]), null);
});
test('single rich samples with no shared slope are called unreliable', () => {
  let c = 'HOLE,X,Y,Z,EOH\n', a = 'HOLE,FROM,TO,Au_ppm\n'; const at = [20, 70, 45, 90, 12, 60, 33, 80, 5]; at.forEach((d, k) => { c += `H${k},${(k % 3) * 30},${Math.floor(k / 3) * 30},0,100\n`; for (let z = 0; z < 100; z++) a += `H${k},${z},${z + 1},${z === d ? (k ? 2 : 30) : 0.01}\n`; });
  const m = project({ c, a }), s = Estimate.suggest(m, m.elements[0], RULES), r = Estimate.run(m, m.elements[0], { ...s, ...RULES }); assert.equal(s.layer, false); assert.match(Estimate.edgeDoubt([{ limit: 1, tonnes: 9e6 }, { limit: 2, tonnes: 3e6 }, { limit: 4, tonnes: 1e6 }], 2), /1 million to 9 million tonnes/); assert.equal(Estimate.edgeDoubt([{ limit: 1, tonnes: 4 }, { limit: 2, tonnes: 3 }], 2), '');
  assert.match(r.doubts.join(' '), /which way the layer slopes.*changes a lot.*One sample in H0/);
});
test('the sample project: slope is right, and metal is within 15% of the rule that made it', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '../samples', f), 'utf8'), m = project({ c: read('collar.csv'), s: read('survey.csv'), a: read('assays.csv') }), s = Estimate.suggest(m, m.elements[0], RULES), r = Estimate.run(m, m.elements[0], { ...s, ...RULES });
  assert.ok(Math.abs(s.dip - 62) <= 3); assert.ok(Math.abs(s.dipDirection - 277) <= 4);
  // Over the same area, the rule puts 1.64 tonnes of gold in the vein and 1.94 with its poor edges.
  assert.ok(r.metal > 1.64 * 0.95 && r.metal < 1.94 * 1.05, `${r.metal}`);
});
test('limiting high results lowers the grade', () => { assert.ok(layer(0, 20, undefined, { topCut: 2 }).r.grade < 2.01); });
