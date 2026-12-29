import assert from 'node:assert/strict';
import test from 'node:test';
import { hasSubscriber, parseRudderAngle, parseThrusterRpm, passedChecks, referenceError, rpmPair, startBlockedReason, supportsPreChecks } from '../src/preChecks/preChecks';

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
  for (const text of ['0', '-30', '30', '12.5']) assert.equal(referenceError(text, 30, '°'), null);
  for (const text of ['', ' ', 'abc', '30.1', '-31', 'Infinity']) assert.match(referenceError(text, 30, '°') ?? '', /from -30 to 30/);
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
  assert.match(startBlockedReason(false, true, 0) ?? '', /Connect/);
  assert.match(startBlockedReason(true, false, 0) ?? '', /navigation/);
  assert.match(startBlockedReason(true, true, null) ?? '', /unknown/);
  assert.match(startBlockedReason(true, true, 6) ?? '', /mission is active/);
});

test('a check passes only when the measurement follows a real reference', () => {
  assert.deepEqual(passedChecks({ rpm: null, rudderDeg: null }, { port: 0, starboard: 0 }, 0), ['control']);
  assert.deepEqual(passedChecks({ rpm: { port: 0, starboard: 0 }, rudderDeg: 0 }, { port: 0, starboard: 0 }, 0), ['control']);
  assert.deepEqual(passedChecks({ rpm: null, rudderDeg: 15 }, null, 13), ['control', 'rudderStarboard']);
  assert.deepEqual(passedChecks({ rpm: null, rudderDeg: -15 }, null, 13), ['control']);
  assert.deepEqual(passedChecks({ rpm: null, rudderDeg: -15 }, null, -14), ['control', 'rudderPort']);
  // Crossed wiring: the starboard propeller turns when only port was asked to.
  assert.deepEqual(passedChecks({ rpm: { port: 660, starboard: 0 }, rudderDeg: null }, { port: 0, starboard: 660 }, null), ['control']);
  assert.deepEqual(passedChecks({ rpm: { port: 660, starboard: 660 }, rudderDeg: null }, { port: 640, starboard: 300 }, null), ['control', 'rpmPort']);
});

test('the pre-check mode is detected from its subscriber', () => {
  assert.equal(hasSubscriber({ subscribers: ['/magicelectric0/actuator_allocation'] }), true);
  for (const input of [null, {}, { subscribers: [] }]) assert.equal(hasSubscriber(input), false);
});
