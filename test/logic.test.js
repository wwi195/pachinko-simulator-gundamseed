'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const logic = require('../logic.js');

function withMockRandom(values, fn) {
  const original = Math.random;
  let i = 0;
  Math.random = () => values[Math.min(i++, values.length - 1)];
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

test('SPIN_RATE_OPTIONS lists the four selectable rates with 16 as default', () => {
  assert.deepEqual(logic.SPIN_RATE_OPTIONS, [14, 16, 18, 20]);
  assert.equal(logic.DEFAULT_SPIN_RATE, 16);
});

test('calcSpinCost returns balls-per-spin for a given spins-per-1000-yen rate', () => {
  assert.equal(logic.calcSpinCost(16), 250 / 16);
  assert.equal(logic.calcSpinCost(14), 250 / 14);
  assert.equal(logic.calcSpinCost(18), 250 / 18);
  assert.equal(logic.calcSpinCost(20), 250 / 20);
});

test('probability constants match the spec derivation', () => {
  assert.equal(logic.P_ZUGAR, 1 / 399.9);
  assert.equal(logic.P_TOTAL, 1 / 349.9);
  assert.equal(logic.P_CHARGE, logic.P_TOTAL - logic.P_ZUGAR);
  assert.equal(logic.CHARGE_UPGRADE_RATE, (0.001 * logic.P_TOTAL) / logic.P_CHARGE);
});

test('spinNormal returns zugar/charge/miss by cumulative threshold', () => {
  assert.equal(withMockRandom([0], () => logic.spinNormal()), 'zugar');
  const midCharge = logic.P_ZUGAR + logic.P_CHARGE / 2;
  assert.equal(withMockRandom([midCharge], () => logic.spinNormal()), 'charge');
  assert.equal(withMockRandom([0.9], () => logic.spinNormal()), 'miss');
});

test('ZUGAR_TYPES lists the 2 zugar outcomes with correct weight/balls/actual/entersRush/displayPercent', () => {
  assert.deepEqual(logic.ZUGAR_TYPE_ORDER, ['climax', 'normal']);
  assert.deepEqual(logic.ZUGAR_TYPES.climax, { weight: 0.516, balls: 1500, actual: 1400, entersRush: true,  displayPercent: 51.6 });
  assert.deepEqual(logic.ZUGAR_TYPES.normal, { weight: 0.484, balls: 1500, actual: 1400, entersRush: false, displayPercent: 48.3 });
});

test('rollZugarType picks the type whose cumulative range contains the draw', () => {
  assert.equal(withMockRandom([0],    () => logic.rollZugarType()), 'climax');
  assert.equal(withMockRandom([0.5],  () => logic.rollZugarType()), 'climax');
  assert.equal(withMockRandom([0.52], () => logic.rollZugarType()), 'normal');
  assert.equal(withMockRandom([0.99], () => logic.rollZugarType()), 'normal');
});

test('rollChargeUpgrade is true under CHARGE_UPGRADE_RATE, false otherwise', () => {
  assert.equal(withMockRandom([0], () => logic.rollChargeUpgrade()), true);
  assert.equal(withMockRandom([0.9], () => logic.rollChargeUpgrade()), false);
});

test('charge balls/actual constants are the 14/15 表示/実質 pair', () => {
  assert.equal(logic.CHARGE_BALLS_PLAIN, 300);
  assert.equal(logic.CHARGE_ACTUAL_PLAIN, 280);
  assert.equal(logic.CHARGE_BALLS_UPGRADED, 1800);
  assert.equal(logic.CHARGE_ACTUAL_UPGRADED, 1680);
});

test('CHARGE_UPGRADE_DISPLAY_PERCENT is the published 0.1% share of 1/349.9', () => {
  assert.equal(logic.CHARGE_UPGRADE_DISPLAY_PERCENT, 0.1);
});
