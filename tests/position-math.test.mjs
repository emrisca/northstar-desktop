// Each case here once put a point or a boundary in the wrong place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
