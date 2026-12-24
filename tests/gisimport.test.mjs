import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const context = { window: {}, TextDecoder, DecompressionStream, Response, Blob, Uint8Array, DataView, BigInt };
vm.createContext(context);
vm.runInContext(readFileSync(new URL('../src/gisimport.js', import.meta.url), 'utf8'), context);
const gis = context.window.northstarGIS;
const fixture = name => ({ [name]: new Uint8Array(readFileSync(new URL('fixtures/' + name, import.meta.url))) });
const none = () => null;

test('reads a GeoPackage, including rows that spill over pages', async () => {
  const features = await gis.read(fixture('sample.gpkg'), none);
  assert.equal(features.length, 42);
  assert.equal(features[1].geometry.type, 'Polygon');
  assert.equal(features[1].properties.name, 'Lot 1');
  assert.equal(features[1].properties.note.length, 2000);
  assert.equal(features[41].properties.name, 'P39');
});

test('reads a zipped shapefile', async () => {
  const features = await gis.read(fixture('sample-shp.zip'), none);
  assert.deepEqual(JSON.parse(JSON.stringify(features.map(f => [f.properties.NAME, f.geometry.coordinates]))), [['Alpha', [-122, 37]], ['Beta', [-122.5, 37.5]]]);
});
