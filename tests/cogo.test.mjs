import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const context = { window: {} };
context.window.window = context.window;
vm.createContext(context);
vm.runInContext(readFileSync(new URL('../src/vendor/geographiclib/geographiclib-geodesic.min.js', import.meta.url), 'utf8'), context);
context.window.geodesic ||= context.geodesic;
vm.runInContext(readFileSync(new URL('../src/cogo.js', import.meta.url), 'utf8'), context);
const cogo = context.window.northstarCogo;
const geod = context.window.geodesic.Geodesic.WGS84;
const close = (a, b, tolerance = 0.01) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);
const at = (lat, lon, az, s) => { const r = geod.Direct(lat, lon, az, s); return { lat: r.lat2, lon: r.lon2 }; };
const gap = (a, b) => geod.Inverse(a.lat, a.lon, b.lat, b.lon).s12;

test('a curve is solved from any two elements and ends where its chord says', () => {
  const curve = cogo.curveElements({ radius: 100, delta: 90 });
  close(curve.length, 157.0796);
  close(curve.chord, 141.4214);
  close(cogo.curveElements({ radius: 100, length: curve.length }).delta, 90);
  close(cogo.curveElements({ chord: curve.chord, delta: 90 }).radius, 100);
  assert.equal(cogo.curveElements({ radius: 10, chord: 30 }), null);
  const start = { lat: 37, lon: -122 };
  const arc = cogo.arcFromChord(start, 45, curve, 'R');
  close(gap(start, arc.end), curve.chord);
  for (const p of arc.points) close(gap(arc.centre, p), 100);
  close(arc.tangentOut, 90);
});

test('curve calls are read', () => {
  const bearing = text => text.startsWith('N 45 E') ? { azimuth: 45, length: 1 } : null;
  assert.deepEqual(JSON.parse(JSON.stringify(cogo.parseCurve('curve right radius 250 length 80', bearing))), { turn: 'R', parts: { radius: 250, length: 80 } });
  const other = cogo.parseCurve('c L r=100 delta 30-30-00 chord N 45 E', bearing);
  assert.equal(other.turn, 'L');
  close(other.parts.delta, 30.5);
  assert.equal(other.chordAzimuth, 45);
});

test('intersections and resection recover a known point', () => {
  const p = { lat: 37.001, lon: -122.001 };
  const a = at(p.lat, p.lon, 0, 200), b = at(p.lat, p.lon, 120, 300), c = at(p.lat, p.lon, 250, 250);
  const az = from => geod.Inverse(from.lat, from.lon, p.lat, p.lon).azi1;
  const has = list => assert.ok(list.some(q => gap(q, p) < 0.02), JSON.stringify(list));
  has(cogo.solvePoint([{ type: 'azimuth', from: a, value: az(a) }, { type: 'azimuth', from: b, value: az(b) }]));
  const two = cogo.solvePoint([{ type: 'distance', from: a, value: 200 }, { type: 'distance', from: b, value: 300 }]);
  has(two);
  assert.equal(two.length, 2);
  has(cogo.solvePoint([{ type: 'azimuth', from: a, value: az(a) }, { type: 'distance', from: c, value: 250 }]));
  const seen = q => geod.Inverse(p.lat, p.lon, q.lat, q.lon).azi1;
  has(cogo.solvePoint([{ type: 'angle', from: a, to: b, value: seen(b) - seen(a) }, { type: 'angle', from: b, to: c, value: seen(c) - seen(b) }]));
});

test('adjusted traverses close', () => {
  const courses = [{ azimuth: 0, length: 100.2 }, { azimuth: 90, length: 100 }, { azimuth: 180, length: 100 }, { azimuth: 270.1, length: 100 }];
  for (const method of ['compass', 'transit']) {
    const legs = cogo.adjustTraverse(courses, method);
    const sum = f => legs.reduce((s, l) => s + l.length * f(l.azimuth * Math.PI / 180), 0);
    close(sum(Math.sin), 0, 1e-6);
    close(sum(Math.cos), 0, 1e-6);
  }
});

test('legal descriptions name each course', () => {
  const text = cogo.legalDescription({ beginning: 'an iron pin', unit: 'feet', area: '1.00 acres', courses: [{ azimuth: 45.5, length: 100, to: 'a point' }, { curve: { turn: 'L', radius: 50, delta: 90, length: 78.54, chord: 70.71, chordAzimuth: 180 } }] });
  assert.match(text, /North 45°30'00" East, a distance of 100\.00 feet to a point;/);
  assert.match(text, /curve to the left having a radius of 50\.00 feet.*to the Point of Beginning\./);
  assert.match(text, /Containing 1\.00 acres/);
});

test('surfaces triangulate, contour and give volumes', () => {
  // A 10 m square rising from 0 on the west to 10 on the east.
  const points = [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 10 }, { x: 10, y: 10, z: 10 }, { x: 0, y: 10, z: 0 }];
  const triangles = cogo.triangulate(points);
  assert.equal(triangles.length, 2);
  const lines = cogo.contours(points, triangles, 5);
  const mid = lines.find(l => l.z === 5);
  for (const p of mid.path) close(p.x, 5);
  const v = cogo.volumes(points, triangles, 5);
  close(v.area, 100);
  close(v.cut, 125);
  close(v.fill, 125);
});
