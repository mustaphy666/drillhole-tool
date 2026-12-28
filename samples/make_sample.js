// Makes the sample drilling project. Everything in it is made up. Run: node samples/make_sample.js
const fs = require('fs'), path = require('path'), { makePath } = require('../app/drill.js');
let seed = 20261227;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const normal = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
// Control samples use their own random numbers, so the rest of the project does not change with them.
let seed2 = 77;
const rnd2 = () => { seed2 = (seed2 * 1664525 + 1013904223) % 4294967296; return seed2 / 4294967296; };
const normal2 = () => Math.sqrt(-2 * Math.log(rnd2() + 1e-9)) * Math.cos(2 * Math.PI * rnd2());
const E0 = 412300, N0 = 812500, tan = Math.tan(62 * Math.PI / 180);
const ground = (e, n) => 342 - (e - E0) * 0.05 + 4 * Math.sin((n - N0) / 60);
// Distance (m, across) from the vein, which runs north-south, dips west and swells in the middle.
const fromVein = (e, n, z) => ((e - (E0 + 150 + 0.12 * (n - N0) + 5 * Math.sin((n - N0) / 40))) + (z - 335) / -tan * -1 * -1) * Math.sin(62 * Math.PI / 180);
const half = (n) => 2.2 + 2.2 * Math.exp(-(((n - N0 - 95) / 60) ** 2));
function rock(e, n, z) {
  const below = ground(e, n) - z, v = fromVein(e, n, z);
  if (below < 2.5) return 'Soil';
  if (below < 17 + 4 * Math.sin(e / 23)) return 'Saprolite';
  if (Math.abs(v) < half(n)) return 'Quartz vein';
  if (Math.abs(v) < half(n) + 4.5) return 'Altered schist';
  const dyke = e - (E0 + 88 + 0.3 * (n - N0)) - (z - 335) * 0.12;
  if (Math.abs(dyke) < 3.5) return 'Dolerite';
  return v > 0 ? 'Granite' : 'Schist';
}
const collars = [['Hole_ID', 'Easting', 'Northing', 'Elevation', 'Depth_m', 'Azimuth', 'Dip']], surveys = [['Hole_ID', 'Depth', 'Azimuth', 'Dip']];
const geology = [['Hole_ID', 'From_m', 'To_m', 'Rock_type']], assays = [['Hole_ID', 'From_m', 'To_m', 'Sample_ID', 'Au_ppm', 'Ag_ppm', 'Cu_ppm']];
const lab = [['Certificate 26-0418, made-up example'], ['Sample', 'Au', 'Ag', 'Cu'], ['Units', 'ppm', 'ppm', 'ppm']];
const controls = [['Sample_ID', 'Type', 'Standard', 'Original_sample']], STANDARDS = { 'GEO-L': [1.52, 0.04, 5.2, 0.25, 212, 6], 'GEO-H': [6.1, 0.15, 19.4, 0.7, 655, 16] };
const certified = [['Standard', 'Element', 'Certified_value', 'SD', 'Unit'], ...Object.entries(STANDARDS).flatMap(([s, v]) => ['Au', 'Ag', 'Cu'].map((e, i) => [s, e, v[i * 2], v[i * 2 + 1], 'ppm']))];
let id = 26001, number = 0, q = 501, turn = 0;
const results = (au, ag, cu) => [au < 0.01 ? '<0.01' : au.toFixed(2), ag < 0.5 ? '<0.5' : ag.toFixed(1), cu < 1 ? '<1' : String(Math.round(cu))];
const standard = (s) => { const v = STANDARDS[s]; return results(...[0, 2, 4].map((i) => v[i] + Math.max(-1.9, Math.min(1.9, normal2())) * v[i + 1])); };
for (let line = 0; line < 4; line++) for (let k = 0; k < 3; k++) {
  number++;
  const hole = 'GM-' + String(number).padStart(2, '0');
  const e = +(E0 + 112 - k * 34 + line * 6 + normal() * 1.5).toFixed(1), n = +(N0 + line * 50 + normal() * 1.5).toFixed(1), z = +ground(e, n).toFixed(1);
  const depth = [78, 126, 171][k] + Math.round(rnd() * 8), az = 88 + Math.round(rnd() * 5), dip = -60 + Math.round(rnd() * 3);
  const s = [];
  for (let d = 0; d <= depth; d += 30) s.push({ at: d, az: +(az + d * 0.012 + (d ? normal() * 0.4 : 0)).toFixed(1), dip: +(dip + d * 0.018 + (d ? normal() * 0.3 : 0)).toFixed(1) });
  const at = makePath([e, n, z], s);
  collars.push([hole, e, n, z, depth, az, dip]);
  for (const v of s) surveys.push([hole, v.at, v.az, v.dip]);
  let start = 0, now = rock(...at(0.05));
  for (let i = 1; i <= depth * 10; i++) {
    const d = i / 10, r = d >= depth ? null : rock(...at(d + 0.05));
    if (r !== now) { geology.push([hole, +start.toFixed(1), +Math.min(d, depth).toFixed(1), now]); start = d; now = r; }
    if (r === null) break;
  }
  for (let d = 0; d < depth;) {
    const near = Math.abs(fromVein(...at(d + 1))) < 14, to = Math.min(depth, d + (near ? 1 : 2)), p = at((d + to) / 2), r = rock(...p), v = Math.abs(fromVein(...p));
    const h = half(p[1]), rich = Math.exp(normal() * 0.65);
    let au = 0.012 * Math.exp(normal() * 0.8);
    if (v < h && r !== 'Soil') au = 4.2 * rich * (1 - 0.5 * v / h); else if (v < h + 4.5 && r !== 'Soil') au = 0.42 * rich;
    const ag = au * 3.1 * Math.exp(normal() * 0.35) + 0.2, cu = (r === 'Dolerite' ? 110 : r === 'Granite' ? 18 : 45) * Math.exp(normal() * 0.35) + au * 95;
    const sample = 'S' + id++, text = [au < 0.01 ? '<0.01' : au.toFixed(2), ag < 0.5 ? '<0.5' : ag.toFixed(1), String(Math.round(cu))];
    lab.push([sample, ...text]); assays.push([hole, d, to, sample, ...text]);
    if (id % 40 === 0) normal();
    // The company sends its own control samples under ordinary numbers. The lab repeats some samples itself.
    if (id % 24 === 0) { const s = ++turn % 2 ? 'GEO-L' : 'GEO-H', name = 'Q' + q++; lab.push([name, ...standard(s)]); controls.push([name, 'Standard', s, '']); }
    if (id % 32 === 0 || (au > 6 && rnd2() < 0.25)) { const name = 'Q' + q++; lab.push([name, ...results(0.004, 0.1, 0.5 + rnd2() * 2)]); controls.push([name, 'Blank', '', '']); }
    if (rnd2() < (au > 0.2 ? 0.16 : 0.015)) { const name = 'Q' + q++, k = Math.exp(normal2() * 0.09); lab.push([name, ...results(au * k, ag * k, cu * Math.exp(normal2() * 0.05))]); controls.push([name, 'Field duplicate', '', sample]); }
    if (rnd2() < (au > 0.2 ? 0.16 : 0.015)) lab.push(['REP ' + sample, ...results(au * (1 + normal2() * 0.025), ag * (1 + normal2() * 0.025), cu * (1 + normal2() * 0.02))]);
    d = to;
  }
}
// ---- mistakes planted on purpose ----
const planted = [], row = (t, hole, test) => t.findIndex((r) => r[0] === hole && test(r));
const plant = (what) => planted.push(what);
let i = row(assays, 'GM-08', (r) => +r[4] > 1.2 && +r[4] < 3); assays[i][4] = String(+(assays[i][4] * 10).toFixed(2)); plant(`${assays[i][3]}: gold 10 times too high`);
i = row(assays, 'GM-05', (r) => +r[4] > 3); assays[i][4] = ''; plant(`${assays[i][3]}: gold left blank`);
i = row(assays, 'GM-02', (r) => +r[6] > 100 && r[6][0] !== r[6][1]); { const t = assays[i][6]; assays[i][6] = t[1] + t[0] + t.slice(2); } plant(`${assays[i][3]}: copper digits swapped`);
i = row(assays, 'GM-11', (r) => r[1] === 20); [assays[i][1], assays[i][2]] = [assays[i][2], assays[i][1]]; plant('GM-11: From and To swapped');
i = row(assays, 'GM-04', (r) => r[1] === 10); assays[i][0] = 'GM-4'; plant('GM-4 typed for GM-04');
i = row(assays, 'GM-10', (r) => r[1] === 30); assays[i + 1][3] = assays[i][3]; plant('GM-10: a sample ID used twice');
i = row(surveys, 'GM-09', (r) => r[1] === 60); surveys[i][2] = 19; plant('GM-09: azimuth 19 at 60 m');
for (let j = surveys.length - 1; j > 0; j--) if (surveys[j][0] === 'GM-12') surveys.splice(j, 1); plant('GM-12: survey missing');
i = geology.map((r) => r[0]).lastIndexOf('GM-07'); geology[i][2] += 100; plant('GM-07: last rock interval deeper than the hole');
i = row(geology, 'GM-03', (r) => r[3] === 'Schist'); geology[i][1] -= 3; plant('GM-03: rock intervals overlap');

{ const line = (name) => lab.find((r) => r[0] === name), of = (type) => controls.filter((r) => r[1] === type);
  const swapped = of('Standard').filter((r) => r[2] === 'GEO-L')[6]; line(swapped[0]).splice(1, 3, ...standard('GEO-H')); plant(`${swapped[0]}: standard GEO-H sent instead of GEO-L`);
  const dirty = of('Blank').find((r) => { const i = lab.indexOf(line(r[0])); return +lab[i - 1][1] > 6; }); line(dirty[0])[1] = '0.21'; plant(`${dirty[0]}: blank contaminated by the rich sample before it`);
  const drift = of('Standard').filter((r) => r[2] === 'GEO-H').slice(13, 15); for (const r of drift) line(r[0])[1] = (6.1 - 0.15 * (2.3 + rnd2() * 0.4)).toFixed(2); plant(`${drift[0][0]}: this standard and the next one read low`); }

const csv = (rows) => rows.map((r) => r.join(',')).join('\n') + '\n', files = { 'collar.csv': collars, 'survey.csv': surveys, 'geology.csv': geology, 'assays.csv': assays, 'lab_results.csv': lab, 'control_samples.csv': controls, 'certified_values.csv': certified };
const out = {};
for (const [name, rows] of Object.entries(files)) { out[name] = csv(rows); fs.writeFileSync(path.join(__dirname, name), out[name]); }
fs.writeFileSync(path.join(__dirname, 'planted_mistakes.json'), JSON.stringify(planted, null, 1));
fs.writeFileSync(path.join(__dirname, '../app/sample.js'), '// Made by samples/make_sample.js. A made-up drilling project, with a few mistakes planted on purpose.\nglobalThis.SampleProject = ' + JSON.stringify(out) + ';\n');
