import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { boxZoom, panPlot, plotTick, zoomPlot } from '../src/telemetry/plotViewport';
import { plotPath } from '../src/telemetry/plotGeometry';
import type { PlotSample } from '../shared/telemetry';

const full = { startMs: 0, endMs: 60000, min: -10, max: 10 };
test('rectangle zoom selects time and value ranges in either drag direction', () => {
  const expected = { startMs: 15000, endMs: 45000, min: -5, max: 5 };
  assert.deepEqual(boxZoom(full, { x: .25, y: .25 }, { x: .75, y: .75 }), expected);
  assert.deepEqual(boxZoom(full, { x: .75, y: .75 }, { x: .25, y: .25 }), expected);
  assert.equal(boxZoom(full, { x: .5, y: .2 }, { x: .5, y: .8 }), full);
});
test('pan preserves ranges and clamps time to available history; wheel zoom keeps its anchor', () => {
  const view = { startMs: 15000, endMs: 45000, min: -5, max: 5 };
  assert.deepEqual(panPlot(view, .25, .1, full), { startMs: 7500, endMs: 37500, min: -4, max: 6 });
  assert.deepEqual(panPlot(view, 100, 0, full), { ...view, startMs: 0, endMs: 30000 });
  assert.deepEqual(panPlot(view, -100, 0, full), { ...view, startMs: 30000, endMs: 60000 });
  assert.deepEqual(zoomPlot(full, { x: .25, y: .25 }, .5, full), { startMs: 7500, endMs: 37500, min: -2.5, max: 7.5 });
  assert.equal(zoomPlot(full, { x: .5, y: .5 }, 0, full), full);
});
test('traces remain visible between adjacent samples without bridging missing data; tiny axes are readable', () => {
  const sample = (sequence: number, time: number, state: number | null): PlotSample => ({ sequence, receivedAtMs: time, stampMs: time, state, reference: null, startsSegment: sequence === 1 });
  const samples = [sample(1, 0, 0), sample(2, 100, 1)];
  const path = plotPath(samples, 'state', 40, 60, 0, 1);
  assert.match(path, /^M.*L/);
  assert.equal(plotPath([samples[0], sample(2, 50, null), sample(3, 100, 1)], 'state', 40, 60, 0, 1), '');
  assert.notEqual(plotTick(.0001, .00001), plotTick(.0002, .00001));
  assert.equal(plotTick(-0, .01).startsWith('-'), false);
});
