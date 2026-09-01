'use strict';

const SPIN_RATE_OPTIONS = [14, 16, 18, 20];
const DEFAULT_SPIN_RATE = 16;

function calcSpinCost(spinRate) {
  return 250 / spinRate;
}

// ---- 通常時: 図柄揃い・SEEDチャージ ----
// 導出過程は docs/superpowers/specs/2026-08-29-gundamseed-spec-design.md を参照。

const P_ZUGAR = 1 / 399.9;
// 実機公表値そのもの（表示用の参考値）。図柄揃い+SEEDチャージ昇格を含む「初当たり」
// 全体の確率。spinNormal()内でrと直接比較することはない（P_CHARGEの逆算とCHARGE_UPGRADE_RATEの
// 算出にのみ使う）。
const P_TOTAL = 1 / 349.9;
const P_CHARGE = P_TOTAL - P_ZUGAR;
const CHARGE_UPGRADE_RATE = (0.001 * P_TOTAL) / P_CHARGE;

function spinNormal() {
  const r = Math.random();
  if (r < P_ZUGAR) return 'zugar';
  if (r < P_ZUGAR + P_CHARGE) return 'charge';
  return 'miss';
}

// balls=表示出玉（画面表示用）、actual=実質獲得出玉（収支計上用、表示出玉の14/15）。
// weight=実装上のスピン判定に使う確率（合計1.0になるよう意図的に丸めた値。
// displayPercentから計算しているわけではない）。displayPercent=実機公表値そのもの
// （51.6/48.3、合計99.9のまま。画面表示用、正規化しない）。displayPercentを修正する際は
// weightも合わせて見直すこと。
const ZUGAR_TYPES = {
  climax: { weight: 0.516, balls: 1500, actual: 1400, entersRush: true,  displayPercent: 51.6 },
  normal: { weight: 0.484, balls: 1500, actual: 1400, entersRush: false, displayPercent: 48.3 },
};
const ZUGAR_TYPE_ORDER = ['climax', 'normal'];

function rollZugarType() {
  const r = Math.random();
  let cumulative = 0;
  for (const key of ZUGAR_TYPE_ORDER) {
    cumulative += ZUGAR_TYPES[key].weight;
    if (r < cumulative) return key;
  }
  return ZUGAR_TYPE_ORDER[ZUGAR_TYPE_ORDER.length - 1];
}

function rollChargeUpgrade() {
  return Math.random() < CHARGE_UPGRADE_RATE;
}

// SEEDチャージの表示出玉／実質獲得出玉（同じく14/15換算）
const CHARGE_BALLS_PLAIN = 300;
const CHARGE_ACTUAL_PLAIN = 280;
const CHARGE_BALLS_UPGRADED = 1800;
const CHARGE_ACTUAL_UPGRADED = 1680;
// SEEDチャージ昇格（CLIMAX直撃）の実機公表値：初当たり全体(1/349.9)に対する割合
const CHARGE_UPGRADE_DISPLAY_PERCENT = 0.1;

// ---- FULLBURST RUSH / FULLBURST RUSH CLIMAX（上位/下位2階層のST型） ----
// 両階層とも共通パラメータ：ST130回転、当選確率1/95.6。当選するたびにST130に
// フルリセットし、当選種別（nextTier）に応じて階層が変わりうる。ST130回転を
// 1回も当たらず消化しきったら、どちらの階層にいてもRUSH終了。
// 初当たりからのRUSH突入は必ずtier:'climax'からスタートする。

const P_RUSH_CHANCE = 1 / 95.6;
const RUSH_ST_COUNT = 130;
// ST130回転のうち1回でも当選する確率（表示用）。理論値およそ74.5%。
const RUSH_CONTINUE_RATE = 1 - Math.pow(1 - P_RUSH_CHANCE, RUSH_ST_COUNT);

function spinRushChance() {
  return Math.random() < P_RUSH_CHANCE ? 'hit' : 'miss';
}

const CLIMAX_HIT_TYPES = {
  big: { weight: 0.51, balls: 4500, actual: 4200, nextTier: 'climax' },
  mid: { weight: 0.49, balls: 3000, actual: 2800, nextTier: 'rush' },
};
const CLIMAX_HIT_TYPE_ORDER = ['big', 'mid'];

function rollClimaxHitType() {
  const r = Math.random();
  let cumulative = 0;
  for (const key of CLIMAX_HIT_TYPE_ORDER) {
    cumulative += CLIMAX_HIT_TYPES[key].weight;
    if (r < cumulative) return key;
  }
  return CLIMAX_HIT_TYPE_ORDER[CLIMAX_HIT_TYPE_ORDER.length - 1];
}

const RUSH_HIT_TYPES = {
  big:   { weight: 0.025, balls: 4500, actual: 4200, nextTier: 'climax' },
  mid:   { weight: 0.47,  balls: 3000, actual: 2800, nextTier: 'climax' },
  small: { weight: 0.505, balls: 1500, actual: 1400, nextTier: 'rush' },
};
const RUSH_HIT_TYPE_ORDER = ['big', 'mid', 'small'];

function rollRushHitType() {
  const r = Math.random();
  let cumulative = 0;
  for (const key of RUSH_HIT_TYPE_ORDER) {
    cumulative += RUSH_HIT_TYPES[key].weight;
    if (r < cumulative) return key;
  }
  return RUSH_HIT_TYPE_ORDER[RUSH_HIT_TYPE_ORDER.length - 1];
}

function createRushState() {
  return {
    tier: 'climax',
    stRemaining: RUSH_ST_COUNT,
    totalHits: 0,
    actualBalls: 0,
  };
}

// 階層(tier)ごとの当たりテーブルとロール関数の対応。table/rollを別々の三項演算子で
// 選ぶと、片方だけ変更し忘れて食い違う事故が起こりうるため、1回のルックアップにまとめる。
const TIER_HIT_CONFIG = {
  climax: { table: CLIMAX_HIT_TYPES, roll: rollClimaxHitType },
  rush:   { table: RUSH_HIT_TYPES,   roll: rollRushHitType },
};

function applyRushChance(rushState) {
  const result = spinRushChance();

  if (result === 'hit') {
    const { table, roll } = TIER_HIT_CONFIG[rushState.tier];
    const hitType = roll();
    const info = table[hitType];
    const newState = {
      tier: info.nextTier,
      stRemaining: RUSH_ST_COUNT,
      totalHits: rushState.totalHits + 1,
      actualBalls: rushState.actualBalls + info.actual,
    };
    return { rushState: newState, outcome: 'hit', hitType, balls: info.balls, actual: info.actual, nextTier: info.nextTier };
  }

  const newState = { ...rushState, stRemaining: rushState.stRemaining - 1 };
  if (newState.stRemaining <= 0) { // <=は0ちょうどへの防御的な余裕（到達可能な状態では常に===0）
    return { rushState: newState, outcome: 'rush_end' };
  }
  return { rushState: newState, outcome: 'miss' };
}

// ---- 日またぎ ----

const DAILY_SPIN_LIMIT = 2000;
const BALL_TO_YEN = 4;

function ballsToYen(balls) {
  return Math.floor(balls) * BALL_TO_YEN;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SPIN_RATE_OPTIONS,
    DEFAULT_SPIN_RATE,
    calcSpinCost,
    P_ZUGAR,
    P_TOTAL,
    P_CHARGE,
    CHARGE_UPGRADE_RATE,
    spinNormal,
    ZUGAR_TYPES,
    ZUGAR_TYPE_ORDER,
    rollZugarType,
    rollChargeUpgrade,
    CHARGE_BALLS_PLAIN,
    CHARGE_ACTUAL_PLAIN,
    CHARGE_BALLS_UPGRADED,
    CHARGE_ACTUAL_UPGRADED,
    CHARGE_UPGRADE_DISPLAY_PERCENT,
    P_RUSH_CHANCE,
    RUSH_ST_COUNT,
    RUSH_CONTINUE_RATE,
    spinRushChance,
    CLIMAX_HIT_TYPES,
    CLIMAX_HIT_TYPE_ORDER,
    rollClimaxHitType,
    RUSH_HIT_TYPES,
    RUSH_HIT_TYPE_ORDER,
    rollRushHitType,
    createRushState,
    applyRushChance,
    DAILY_SPIN_LIMIT,
    BALL_TO_YEN,
    ballsToYen,
  };
}
