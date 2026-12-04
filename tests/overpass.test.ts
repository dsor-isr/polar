import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { containsBounds, MAX_MARKERS, nauticalBounds, nauticalQuery, parseNauticalMarkers } from '../src/map/overpass.ts';
import { nauticalSymbol } from '../src/map/nauticalStyles.ts';

test('nautical data includes unnamed objects, area centers, and harbour tags while rejecting invalid objects', () => {
  const markers = parseNauticalMarkers({ elements: [
    { type: 'node', id: 1, lon: -9.14, lat: 38.7, tags: { 'seamark:type': 'buoy_lateral', 'seamark:buoy_lateral:colour': 'red' } },
    { type: 'way', id: 2, center: { lon: -9.12, lat: 38.71 }, tags: { leisure: 'marina', name: 'Harbour' } },
    { type: 'relation', id: 3, center: { lon: 0, lat: 0 }, tags: { 'seamark:type': 'harbour', 'seamark:harbour:name': 'Port' } },
    { type: 'node', id: 4, lon: 200, lat: 38, tags: { 'seamark:type': 'beacon_lateral' } },
    { type: 'node', id: 5, lon: 1, lat: 2, tags: { 'seamark:type': 42 } },
    { type: 'node', id: 6, lon: 1, lat: 2, tags: { name: 'Unrelated' } },
  ] });
  assert.equal(markers.length, 3);
  assert.equal(markers[0].name, null);
  assert.equal(markers[0].tags['seamark:buoy_lateral:colour'], 'red');
  assert.equal(markers[1].type, 'marina');
  assert.equal(markers[1].longitude, -9.12);
  assert.equal(markers[2].name, 'Port');
  assert.deepEqual(parseNauticalMarkers({ elements: [] }), []);
});

test('partial, malformed, and oversized Overpass results are errors rather than empty success', () => {
  assert.throws(() => parseNauticalMarkers({ elements: [], remark: 'runtime error: timed out' }), /could not complete/);
  assert.throws(() => parseNauticalMarkers({ elements: Array(MAX_MARKERS + 1).fill(null) }), /Too many/);
  assert.throws(() => parseNauticalMarkers({ elements: [null] }), /no usable/);
  assert.throws(() => parseNauticalMarkers({}), /Invalid response/);
});

test('bounded queries split at the dateline, include unnamed objects, and reuse buffered coverage', () => {
  assert.equal(nauticalBounds([-9.5, 38.5, -9, 39], 10), null);
  assert.equal(nauticalBounds([-180, -80, 180, 80], 12), null);
  assert.equal(nauticalBounds([0, 0, NaN, 1], 12), null);
  assert.equal(nauticalBounds([0, 85.01, 0.1, 85.02], 12), null);
  const bounds = nauticalBounds([179.8, 0, 180.2, 0.2], 12)!;
  const query = nauticalQuery(bounds);
  assert.ok(query.includes('180.000000'));
  assert.ok(query.includes('-180.000000'));
  assert.ok(query.includes('nwr["seamark:type"]'));
  assert.ok(!query.includes('["name"]'));
  assert.ok(containsBounds(bounds, nauticalBounds([-180.15, 0.01, -179.85, 0.19], 12, 0)!));
  assert.ok(!containsBounds(bounds, nauticalBounds([-178, 0, -177.9, 0.1], 12, 0)!));
});

test('external tag strings cannot inject SVG markup into nautical symbols', () => {
  const [marker] = parseNauticalMarkers({ elements: [{ type: 'node', id: 1, lon: 1, lat: 2,
    tags: { 'seamark:type': 'buoy_lateral', 'seamark:buoy_lateral:colour': '"><script>alert(1)</script>', name: '<img src=x>' } }] });
  const svg = nauticalSymbol(marker);
  assert.ok(svg.includes('<svg'));
  assert.ok(!svg.includes('<script'));
  assert.ok(!svg.includes('<img'));
});
