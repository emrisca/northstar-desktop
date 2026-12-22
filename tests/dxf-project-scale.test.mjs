// DXF project export: the drawing must measure what its labels say.
//
// Runs the real buildDXFProject with the bundled proj4, GeographicLib, geodesy.js
// and dxf.js, then compares each dimension line in the DXF with its label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const src = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');

// About 1 km square on the central meridian of UTM 10N, where grid scale is 0.9996.
const CORNERS = [[37.000, -123.000], [37.000, -122.989], [37.009, -122.989], [37.009, -123.000]];

function exportDrawing({ groundMode = false } = {}) {
  const context = createContext({ console });
  context.window = context.self = context;
  for (const file of ['vendor/geographiclib/geographiclib-geodesic.min.js', 'vendor/proj4/proj4.js', 'geodesy.js', 'utm.js', 'dxf.js', 'app/exports.js', 'app/dxf-export.js']) {
    // exports.js also wires up DOM code at load time; only its projection helper is needed.
    const code = src(file);
    runInContext(file === 'app/exports.js' ? code.slice(code.indexOf('function landXmlProjection'), code.indexOf('function buildLandXML')) : code, context);
  }
  const app = src('app.js'), start = app.indexOf('function dxfGridScale');
  assert.ok(start > 0, 'buildDXFProject is in app.js');
  runInContext(app.slice(start, app.indexOf("$('#exportDialog').addEventListener", start)), context);
  runInContext(`
    var S = { workspaceName: 'Scale', crsProject: 'EPSG:4326',
      points: ${JSON.stringify(CORNERS.map(([lat, lon], i) => ({ id: 'p' + i, name: 'P' + i, lat, lon })))},
      lines: [{ id: 'l', name: 'Parcel', closed: true, ids: ['p0', 'p1', 'p2', 'p3'] }] };
    var appSettings = { projectCrs: 'EPSG:4326', groundMode: ${groundMode}, groundHeight: 1500 };
    function groundFactor(h) { return (6371008.8 + h) / 6371008.8 }
    function groundHeightText() { return '1500 m' }
    function formatUnitValue(value) { return value.toFixed(4) }
  `, context);
  return runInContext('buildDXFProject()', context);
}

function entities(text) {
  const lines = text.split('\r\n');
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i] === '0') out.push({ type: lines[i + 1] });
    else if (out.length) out.at(-1)[lines[i]] = lines[i + 1];
  }
  return out;
}

for (const groundMode of [false, true]) {
  test('side and area labels match the drawn geometry, ground reduction ' + (groundMode ? 'on' : 'off'), () => {
    const items = entities(exportDrawing({ groundMode }));
    const vertices = items.filter(e => e.type === 'VERTEX').map(e => ({ x: +e[10], y: +e[20] }));
    const labels = items.filter(e => e.type === 'TEXT' && e[8] === 'NORTHSTAR-DIMENSIONS').map(e => +e[1]);
    assert.equal(vertices.length, 4);
    assert.equal(labels.length, 4);
    let twice = 0;
    vertices.forEach((a, i) => {
      const b = vertices[(i + 1) % vertices.length];
      twice += a.x * b.y - b.x * a.y;
      const drawn = Math.hypot(b.x - a.x, b.y - a.y);
      assert.ok(Math.abs(drawn / labels[i] - 1) < 5e-6, `side ${i}: drawn ${drawn.toFixed(4)}, labelled ${labels[i]}`);
    });
    const area = +items.find(e => e.type === 'TEXT' && e[8] === 'NORTHSTAR-AREAS')[1].replace('Area ', '');
    assert.ok(Math.abs(Math.abs(twice / 2) / area - 1) < 1e-5, `area: drawn ${Math.abs(twice / 2)}, labelled ${area}`);
  });
}

test('the drawing says what its labels are and how the geometry was scaled', () => {
  const drawing = exportDrawing();
  assert.match(drawing, /geodesic \(WGS 84 ellipsoid\)/);
  assert.match(drawing, /not true grid coordinates/);
  assert.match(drawing, /scaled by 1\.000\d+ about P0/);
});
