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

test('P_RUSH_CHANCE is 1/95.6 and RUSH_ST_COUNT is 130', () => {
  assert.equal(logic.P_RUSH_CHANCE, 1 / 95.6);
  assert.equal(logic.RUSH_ST_COUNT, 130);
});

test('spinRushChance returns hit when the draw beats P_RUSH_CHANCE, miss otherwise', () => {
  assert.equal(withMockRandom([0], () => logic.spinRushChance()), 'hit');
  assert.equal(withMockRandom([0.5], () => logic.spinRushChance()), 'miss');
});

test('CLIMAX_HIT_TYPES lists the 2 upper-tier outcomes with correct weight/balls/actual/nextTier', () => {
  assert.deepEqual(logic.CLIMAX_HIT_TYPE_ORDER, ['big', 'mid']);
  assert.deepEqual(logic.CLIMAX_HIT_TYPES.big, { weight: 0.51, balls: 4500, actual: 4200, nextTier: 'climax' });
  assert.deepEqual(logic.CLIMAX_HIT_TYPES.mid, { weight: 0.49, balls: 3000, actual: 2800, nextTier: 'rush' });
});

test('RUSH_HIT_TYPES lists the 3 lower-tier outcomes with correct weight/balls/actual/nextTier', () => {
  assert.deepEqual(logic.RUSH_HIT_TYPE_ORDER, ['big', 'mid', 'small']);
  assert.deepEqual(logic.RUSH_HIT_TYPES.big,   { weight: 0.025, balls: 4500, actual: 4200, nextTier: 'climax' });
  assert.deepEqual(logic.RUSH_HIT_TYPES.mid,   { weight: 0.47,  balls: 3000, actual: 2800, nextTier: 'climax' });
  assert.deepEqual(logic.RUSH_HIT_TYPES.small, { weight: 0.505, balls: 1500, actual: 1400, nextTier: 'rush' });
});

test('rollClimaxHitType picks the type whose cumulative range contains the draw', () => {
  assert.equal(withMockRandom([0],    () => logic.rollClimaxHitType()), 'big');
  assert.equal(withMockRandom([0.6],  () => logic.rollClimaxHitType()), 'mid');
});

test('rollRushHitType picks the type whose cumulative range contains the draw', () => {
  assert.equal(withMockRandom([0],    () => logic.rollRushHitType()), 'big');
  assert.equal(withMockRandom([0.1],  () => logic.rollRushHitType()), 'mid');
  assert.equal(withMockRandom([0.9],  () => logic.rollRushHitType()), 'small');
});

test('createRushState always starts fresh at tier climax with ST130 and zeroed counters', () => {
  assert.deepEqual(logic.createRushState(), {
    tier: 'climax',
    stRemaining: 130,
    totalHits: 0,
    actualBalls: 0,
  });
});

test('applyRushChance: a miss decrements stRemaining and keeps the same tier', () => {
  const state = logic.createRushState();
  const { rushState, outcome } = withMockRandom([0.9], () => logic.applyRushChance(state));
  assert.equal(outcome, 'miss');
  assert.deepEqual(rushState, { tier: 'climax', stRemaining: 129, totalHits: 0, actualBalls: 0 });
});

test('applyRushChance: a miss on the last ST spin ends the RUSH', () => {
  const state = { tier: 'rush', stRemaining: 1, totalHits: 3, actualBalls: 9000 };
  const { rushState, outcome } = withMockRandom([0.9], () => logic.applyRushChance(state));
  assert.equal(outcome, 'rush_end');
  assert.equal(rushState.stRemaining, 0);
});

test('applyRushChance: a climax-tier hit uses CLIMAX_HIT_TYPES and can keep or drop the tier', () => {
  const state = { tier: 'climax', stRemaining: 40, totalHits: 2, actualBalls: 6000 };
  // draws: [0]=spinRushChance hit, [0.6]=rollClimaxHitType->'mid' (3000表示/2800実質, nextTier 'rush')
  const { rushState, outcome, hitType, balls, actual, nextTier } =
    withMockRandom([0, 0.6], () => logic.applyRushChance(state));
  assert.equal(outcome, 'hit');
  assert.equal(hitType, 'mid');
  assert.equal(balls, 3000);
  assert.equal(actual, 2800);
  assert.equal(nextTier, 'rush');
  assert.deepEqual(rushState, { tier: 'rush', stRemaining: 130, totalHits: 3, actualBalls: 8800 });
});

test('applyRushChance: a rush(lower)-tier hit uses RUSH_HIT_TYPES and can promote back to climax', () => {
  const state = { tier: 'rush', stRemaining: 12, totalHits: 5, actualBalls: 20000 };
  // draws: [0]=spinRushChance hit, [0]=rollRushHitType->'big' (4500表示/4200実質, nextTier 'climax')
  const { rushState, outcome, hitType, balls, actual, nextTier } =
    withMockRandom([0, 0], () => logic.applyRushChance(state));
  assert.equal(outcome, 'hit');
  assert.equal(hitType, 'big');
  assert.equal(balls, 4500);
  assert.equal(actual, 4200);
  assert.equal(nextTier, 'climax');
  assert.deepEqual(rushState, { tier: 'climax', stRemaining: 130, totalHits: 6, actualBalls: 24200 });
});

test('DAILY_SPIN_LIMIT is 2000 and BALL_TO_YEN is 4', () => {
  assert.equal(logic.DAILY_SPIN_LIMIT, 2000);
  assert.equal(logic.BALL_TO_YEN, 4);
});

test('ballsToYen floors fractional balls then converts at 4 yen/ball', () => {
  assert.equal(logic.ballsToYen(1000), 4000);
  assert.equal(logic.ballsToYen(250.7), 1000);
  assert.equal(logic.ballsToYen(0), 0);
});
