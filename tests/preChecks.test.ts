import assert from 'node:assert/strict';
import test from 'node:test';
import { hasSubscriber, headingDifference, NO_REFERENCES, parseRudderAngle, parseThrusterRpm, passedChecks, referenceError, rpmPair, startBlockedReason, supportsPreChecks, wrap360 } from '../src/preChecks/preChecks';
import type { Measurements, PreCheckReferences } from '../src/preChecks/preChecks';

test('only the magicelectric has pre-checks', () => {
  assert.equal(supportsPreChecks('magicelectric0'), true);
  assert.equal(supportsPreChecks('myellow0'), false);
  assert.equal(supportsPreChecks('magicelectric0/extra'), false);
});

test('one propeller can be driven alone', () => {
  assert.deepEqual(rpmPair(660, 'both'), { port: 660, starboard: 660 });
  assert.deepEqual(rpmPair(660, 'port'), { port: 660, starboard: 0 });
  assert.deepEqual(rpmPair(-330, 'starboard'), { port: 0, starboard: -330 });
});

test('references must be numbers within the limits', () => {
  for (const text of ['0', '-30', '30', '12.5']) assert.equal(referenceError(text, -30, 30, '°'), null);
  for (const text of ['', ' ', 'abc', '30.1', '-31', 'Infinity']) assert.match(referenceError(text, -30, 30, '°') ?? '', /from -30 to 30/);
  assert.match(referenceError('-1', 0, 45, '% surge') ?? '', /from 0 to 45/);
});

test('headings wrap, and the difference is the shortest turn', () => {
  assert.equal(wrap360(355 + 10), 5);
  assert.equal(wrap360(3 - 10), 353);
  assert.equal(headingDifference(5, 355), 10);
  assert.equal(headingDifference(355, 5), -10);
});

test('malformed feedback is rejected', () => {
  assert.deepEqual(parseThrusterRpm({ rpm: [660, 658.5] }), { port: 660, starboard: 658.5 });
  for (const input of [null, {}, { rpm: [660] }, { rpm: [660, null] }, { rpm: [1, 2, 3] }]) assert.equal(parseThrusterRpm(input), null);
  assert.equal(parseRudderAngle({ angle: [-14.8] }), -14.8);
  for (const input of [null, {}, { angle: [] }, { angle: [null] }, { angle: ['3'] }]) assert.equal(parseRudderAngle(input), null);
});

test('starting needs a connected, live and idle vehicle', () => {
  assert.equal(startBlockedReason(true, true, 0), null);
  assert.equal(startBlockedReason(true, true, 9), null);
  assert.equal(startBlockedReason(true, true, 10), null);
  assert.match(startBlockedReason(false, true, 0) ?? '', /Connect/);
  assert.match(startBlockedReason(true, false, 0) ?? '', /navigation/);
  assert.match(startBlockedReason(true, true, null) ?? '', /unknown/);
  assert.match(startBlockedReason(true, true, 6) ?? '', /mission is active/);
});

const measured: Measurements = { rpm: null, rudderDeg: null, headingDeg: null, rpmCommand: null, rudderCommandDeg: null };
const checks = (references: Partial<PreCheckReferences>, measurements: Partial<Measurements>) => passedChecks({ ...NO_REFERENCES, ...references }, { ...measured, ...measurements });

test('a check passes only when the measurement follows a real reference', () => {
  assert.deepEqual(checks({}, { rpm: { port: 0, starboard: 0 }, rudderDeg: 0 }), ['control']);
  assert.deepEqual(checks({ rpm: { port: 0, starboard: 0 }, rudderDeg: 0 }, { rpm: { port: 0, starboard: 0 }, rudderDeg: 0 }), ['control']);
  assert.deepEqual(checks({ rudderDeg: 15 }, { rudderDeg: 13 }), ['control', 'rudderStarboard']);
  assert.deepEqual(checks({ rudderDeg: -15 }, { rudderDeg: 13 }), ['control']);
  assert.deepEqual(checks({ rudderDeg: -15 }, { rudderDeg: -14 }), ['control', 'rudderPort']);
  // Crossed wiring: the starboard propeller turns when only port was asked to.
  assert.deepEqual(checks({ rpm: { port: 660, starboard: 0 } }, { rpm: { port: 0, starboard: 660 } }), ['control']);
  assert.deepEqual(checks({ rpm: { port: 660, starboard: 660 } }, { rpm: { port: 640, starboard: 300 } }), ['control', 'rpmPort']);
});

test('the inner loop passes when the actuators follow what it asked for', () => {
  const innerLoop = { surgePercent: 30, startHeadingDeg: 355, headingDeg: 5, startedAtMs: 0 };
  const asked = { rpmCommand: { port: 660, starboard: 660 }, rudderCommandDeg: 48 };
  // 48° asked is more than the rudder can do, so 30° is following it.
  assert.deepEqual(checks({ innerLoop }, { ...asked, rpm: { port: 650, starboard: 655 }, rudderDeg: 29, headingDeg: 355 }), ['control', 'surge', 'heading']);
  // One propeller dead, and the rudder on the wrong side.
  assert.deepEqual(checks({ innerLoop }, { ...asked, rpm: { port: 650, starboard: 0 }, rudderDeg: -29, headingDeg: 355 }), ['control']);
  // The inner loop asks for the wrong side: following it is not enough.
  assert.deepEqual(checks({ innerLoop }, { ...asked, rudderCommandDeg: -20, rudderDeg: -20, headingDeg: 355 }), ['control']);
  assert.deepEqual(checks({ innerLoop }, { headingDeg: 4 }), ['control', 'turn']);
  assert.deepEqual(checks({ innerLoop: { ...innerLoop, surgePercent: 0, headingDeg: 355 } }, { rpmCommand: { port: 0, starboard: 0 }, rpm: { port: 0, starboard: 0 }, headingDeg: 355 }), ['control']);
});

test('the pre-check mode is detected from its subscriber', () => {
  assert.equal(hasSubscriber({ subscribers: ['/magicelectric0/actuator_allocation'] }), true);
  for (const input of [null, {}, { subscribers: [] }]) assert.equal(hasSubscriber(input), false);
});
