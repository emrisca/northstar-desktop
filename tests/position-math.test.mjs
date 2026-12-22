// Each case here once put a point or a boundary in the wrong place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const read = name => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

/** Run browser scripts against a stand-in window. */
function load(...files) {
  const element = () => ({ addEventListener() {}, querySelector: element, querySelectorAll: () => [] });
  const context = { console, TextEncoder, TextDecoder, structuredClone,
    document: { querySelector: element, getElementById: element, querySelectorAll: () => [], addEventListener() {} } };
  context.window = context;
  context.self = context;
  context.northstarApp = {};
  vm.createContext(context);
  for (const file of files) vm.runInContext(read(file), context, { filename: file });
  return context;
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label || ''} ${actual} is not ${expected}`);

test('minus zero degrees stays west', () => {
  const { northstarCoords: C } = load('coords.js');
  near(C.parse(`51.5, -0°7'39"`).lon, -0.1275, 1e-6);
});

test('southern MGRS never parses outside its zone', () => {
  const { northstarCoords: C } = load('coords.js');
  const p = C.parse('41KPA3281634888');
  near(p.lat, -17.769, 0.001);
  near(p.lon, 64.253, 0.001);
});

test('degrees-minutes-seconds never prints 60 seconds', () => {
  const { northstarCoords: C } = load('coords.js');
  assert.doesNotMatch(C.toDMS(34 + 59.97 / 3600, 0), /60\.0"/);
});

test('RD New converts to within a metre', () => {
  const { northstarCRS: C } = load('vendor/proj4/proj4.js', 'utm.js', 'crs.js');
  const p = C.toWGS84('EPSG:28992', 155000, 463000);
  near(p.lat, 52.155174, 0.00001);
  near(p.lon, 5.387206, 0.00002);
});

test('an offset is the asked distance, to the left, with mitred corners', () => {
  const { northstarOffset: O } = load('offset.js');
  const north = O.offsetPath([{ lat: 34, lon: -118 }, { lat: 34.001, lon: -118 }], 100, false);
  assert.ok(north[0].lon < -118, 'left of northbound is west');
  near((-118 - north[0].lon) * 92385, 100, 0.2, 'metres');
  // Walking counter-clockwise, left is inside: every corner moves in on both axes.
  const square = [{ lat: 34, lon: -118 }, { lat: 34, lon: -117.99 }, { lat: 34.01, lon: -117.99 }, { lat: 34.01, lon: -118 }];
  const inside = O.offsetPath(square, 100, true);
  assert.equal(inside.length, 4);
  for (const q of inside) {
    assert.ok(q.lat > 34 && q.lat < 34.01 && q.lon > -118 && q.lon < -117.99, JSON.stringify(q));
  }
});

test('ground distance is longer than ellipsoid distance at height', () => {
  const source = read('app/waypoints.js').match(/^function groundFactor.*$/m)[0];
  near(vm.runInNewContext(`${source}; 1000 * groundFactor(1500)`), 1000.235, 0.001);
});

test('a blank RINEX field stays in its own column', () => {
  const { northstarRinex: R } = load('rinex.js');
  const head = (text, label) => text.padEnd(60) + label;
  const value = number => number.toFixed(3).padStart(14) + '  ';
  const text = [
    head('     3.04           OBSERVATION DATA    G', 'RINEX VERSION / TYPE'),
    head('G    4 C1C L1C C2W L2W', 'SYS / # / OBS TYPES'),
    head('', 'END OF HEADER'),
    '> 2026 01 01 00 00  0.0000000  0  1',
    'G01' + value(20000000) + ' '.repeat(16) + value(20000005).trimEnd()
  ].join('\n');
  const fields = R.parse(text).epochs[0].records[0].fields;
  assert.equal(fields[1].trim(), '');
  assert.equal(Number(fields[2]), 20000005);
});

test('a fixed solution on the antimeridian averages there', () => {
  const { northstarGNSS: G } = load('gnss.js');
  const epoch = lon => ({ status: 1, lat: 0, lon, height: 0 });
  near(Math.abs(G.acceptFixed([epoch(179.9999999), epoch(-179.9999999)]).lon), 180, 1e-6);
});

test('a headerless table keeps its first row', () => {
  const source = read('crsimport.js');
  const pick = name => source.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n  \\}`))[0];
  const hasHeader = vm.runInNewContext(
    `const cell=v=>String(v??'').trim(); const isNumeric=t=>t!==''&&Number.isFinite(Number(t)); ${pick('hasHeader')}; hasHeader`);
  assert.equal(hasHeader([['P1', '34.05', '-118.25']]), false);
  assert.equal(hasHeader([['name', 'lat', 'lon']]), true);
});

test('partition parts add up to the parent parcel', () => {
  const context = load('vendor/geographiclib/geographiclib-geodesic.min.js', 'geodesy.js');
  context.S = { points: [[34, -118], [34, -117.996], [34.003, -117.996], [34.003, -118]]
    .map(([lat, lon], id) => ({ id, lat, lon })) };
  const source = read('app/partition.js');
  const pick = name => source.match(new RegExp(`^function ${name}\\([\\s\\S]*?(?=^function |$(?![\\s\\S]))`, 'm'))[0];
  vm.runInContext(`const PT_R = 6371008.8;\n${['ptFrame', 'ptFrameArea', 'ptNode', 'ptHF', 'ptClip'].map(pick).join('\n')}`, context);
  const [parent, parts] = vm.runInContext(`
    const frame = ptFrame({ ids: [0, 1, 2, 3] });
    const half = s => ptClip(frame.ring, { nx: 1, ny: 0, k: 40, s });
    [ptFrameArea(frame, frame.ring), ptFrameArea(frame, half(1)) + ptFrameArea(frame, half(-1))]`, context);
  near(parts, parent, 0.001, 'square metres');
  // One cut ending partway along another.
  const teed = vm.runInContext(`
    const clip = (ring, nx, ny, k, s) => ptClip(ring, { nx, ny, k, s });
    const top = clip(frame.ring, 0, 1, 0, 1);
    ptNode([clip(top, 1, 0, 30, 1), clip(top, 1, 0, 30, -1), clip(frame.ring, 0, 1, 0, -1)])
      .reduce((sum, ring) => sum + ptFrameArea(frame, ring), 0)`, context);
  near(teed, parent, 0.001, 'square metres with a T junction');
});

test('the plan sheet prints true bearings, distances and interior angles', () => {
  const context = load('vendor/geographiclib/geographiclib-geodesic.min.js', 'geodesy.js', 'plansheet.js');
  const points = [[34, -118], [34, -117.999], [34.001, -117.999], [34.001, -118]].map(([lat, lon], id) => ({ id, lat, lon, name: 'P' + id }));
  const plan = context.northstarPlan.build({ points, lines: [{ name: 'Lot 1', ids: [0, 1, 2, 3], closed: true }],
    lengthUnit: { factor: 0.3048, label: 'ft' }, areaUnit: 'ac', info: {} });
  assert.match(plan.courses[0].bearing, /^[NS] (89°59'\d\d"|90°00'00") E$/);
  assert.match(plan.courses[1].bearing, /^N 0°00'00" [EW]$/);
  assert.equal(plan.courses[1].distance, '363.92 ft');
  const angles = plan.pages[0].filter(op => op.t === 'text' && /^\d+°/.test(op.value)).map(op => op.value);
  assert.equal(angles.length, 4);
  for (const angle of angles) assert.match(angle, /^(89°59|90°00)/);
  const pdf = context.northstarPlan.toPDF(plan);
  assert.ok(pdf.startsWith('%PDF-1.4') && /^[\x00-\x7f]*$/.test(pdf));
});

// Antenna height, end to end through the bundled engine. Rover and base are the
// same antenna (zero baseline), so the rover's marker height is known exactly.
function zeroBaseline() {
  const C = 299792458, MU = 3.986005e14, WE = 7.2921151467e-5, L1 = C / 1575.42e6;
  const sqrtA = 5153.7, inc = 55 * Math.PI / 180, toe = 345600; // Thu 2026-01-01 00:00 GPST
  const lat = 34 * Math.PI / 180, lon = -118 * Math.PI / 180, height = 100;
  const e2 = 6.69437999014e-3, N = 6378137 / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
  const site = [(N + height) * Math.cos(lat) * Math.cos(lon), (N + height) * Math.cos(lat) * Math.sin(lon),
    (N * (1 - e2) + height) * Math.sin(lat)];
  const sats = [];
  for (let plane = 0; plane < 6; plane++) {
    for (let slot = 0; slot < 8; slot++) sats.push({ om: plane * Math.PI / 3, m0: slot * Math.PI / 4 + plane * 0.4 });
  }
  const position = (s, t) => {
    const u = s.m0 + Math.sqrt(MU / sqrtA ** 6) * t, om = s.om - WE * (t + toe);
    const x = sqrtA ** 2 * Math.cos(u), y = sqrtA ** 2 * Math.sin(u);
    return [x * Math.cos(om) - y * Math.cos(inc) * Math.sin(om),
      x * Math.sin(om) + y * Math.cos(inc) * Math.cos(om), y * Math.sin(inc)];
  };
  const range = (s, t) => {
    let tau = 0.075, r = 0, up = 0;
    for (let i = 0; i < 5; i++) {
      const p = position(s, t - tau), a = WE * tau;
      const d = [p[0] * Math.cos(a) + p[1] * Math.sin(a) - site[0], p[1] * Math.cos(a) - p[0] * Math.sin(a) - site[1], p[2] - site[2]];
      r = Math.hypot(...d);
      up = (d[0] * site[0] + d[1] * site[1] + d[2] * site[2]) / r / Math.hypot(...site);
      tau = r / C;
    }
    return { r, up };
  };
  const visible = sats.filter(s => range(s, 150).up > 0.3).map((s, i) => ({ ...s, prn: i + 1 }));
  const head = (text, label) => text.padEnd(60) + label;
  const num = v => v.toExponential(12).toUpperCase().padStart(19);
  const nav = [head('     2.11           N: GPS NAV DATA', 'RINEX VERSION / TYPE'), head('', 'END OF HEADER')];
  for (const s of visible) {
    nav.push(`${String(s.prn).padStart(2)} 26  1  1  0  0  0.0${num(0)}${num(0)}${num(0)}`);
    for (const row of [[1, 0, 0, s.m0], [0, 0, 0, sqrtA], [toe, 0, s.om, 0], [inc, 0, 0, 0], [0, 1, 2399, 0], [2, 0, 0, 1], [toe, 4, 0, 0]]) {
      nav.push('   ' + row.map(num).join(''));
    }
  }
  const obs = deltaH => {
    const lines = [
      head('     3.04           OBSERVATION DATA    G', 'RINEX VERSION / TYPE'),
      head(site.map(v => v.toFixed(4).padStart(14)).join(''), 'APPROX POSITION XYZ'),
      head([deltaH, 0, 0].map(v => v.toFixed(4).padStart(14)).join(''), 'ANTENNA: DELTA H/E/N'),
      head('G    2 C1C L1C', 'SYS / # / OBS TYPES'),
      head('  2026     1     1     0     0    0.0000000     GPS', 'TIME OF FIRST OBS'),
      head('', 'END OF HEADER')
    ];
    for (let t = 0; t < 300; t += 30) {
      lines.push(`> 2026 01 01 00 ${String(Math.floor(t / 60)).padStart(2, '0')} ${(t % 60).toFixed(7).padStart(10)}  0${String(visible.length).padStart(3)}`);
      for (const s of visible) {
        const { r } = range(s, t);
        lines.push('G' + String(s.prn).padStart(2, '0') + [r, r / L1].map(v => v.toFixed(3).padStart(14) + ' 8').join(''));
      }
    }
    return lines.join('\n') + '\n';
  };
  return { height, lat: 34, lon: -118, obs, nav: nav.join('\n') + '\n' };
}

const platform = { darwin: 'macos', win32: 'windows' }[process.platform];
const engine = platform && fileURLToPath(new URL(
  `../src-tauri/resources/rtklib/${platform}/bin/rnx2rtkp${platform === 'windows' ? '.exe' : ''}`, import.meta.url));

function roverHeight(source, reference) {
  const job = zeroBaseline();
  const { northstarPostprocess: P, northstarGNSS: G } = load('postprocess.js', 'gnss.js');
  const rover = P.parseRinex(job.obs(2), 'rover.obs'), base = P.parseRinex(job.obs(1.5), 'base.obs');
  const config = P.buildRtkConfig(rover, base,
    { posMode: 'static', frequency: 'l1', solutionType: 'forward', elevationMask: 15, arMode: 'continuous', maxAge: 30, ephemeris: 'brdc' },
    { basePosition: { lat: job.lat, lon: job.lon, height: job.height, source, reference } });
  const dir = mkdtempSync(join(tmpdir(), 'northstar-antenna-'));
  try {
    const files = { 'job.conf': config, 'rover.obs': job.obs(2), 'base.obs': job.obs(1.5), 'base.nav': job.nav };
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    execFileSync(engine, ['-k', 'job.conf', 'rover.obs', 'base.obs', 'base.nav', '-o', 'out.pos'], { cwd: dir, stdio: 'ignore' });
    // The last static epoch. Noiseless synthetic phase stays float, which is
    // still good to millimetres here.
    const last = G.parsePos(readFileSync(join(dir, 'out.pos'), 'utf8')).epochs.at(-1);
    assert.ok(last, 'no solution');
    return last.height;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const skip = engine && existsSync(engine) ? false : 'no bundled RTKLIB for this platform';

test('a published ARP base coordinate does not get the base antenna height again', { skip }, () => {
  // Base ARP at 100 m, rover antenna 2 m above its mark.
  near(roverHeight('ngs'), 98, 0.02, 'rover height');
});

test('a base mark from its RINEX header gets the base antenna height once', { skip }, () => {
  // Base mark at 100 m, antenna 1.5 m above it, rover antenna 2 m above its mark.
  near(roverHeight('rinex'), 99.5, 0.02, 'rover height');
});

test('a chosen base reference overrides what the source implies', { skip }, () => {
  near(roverHeight('manual', 'arp'), 98, 0.02, 'typed ARP');
  near(roverHeight('manual', 'mark'), 99.5, 0.02, 'typed ground mark');
});
