# pachinko-simulator-gundamseed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `pachinko-simulator-gundamseed`, a pachinko simulator for "eフィーバー機動戦士ガンダムSEED クライマックス", reusing `pachinko-simulator-ghoul`/`pachinko-simulator-boukyousei`'s UI shell (`pachinko-simulator-format`'s "UIシェルB") with a two-tier (FULLBURST RUSH CLIMAX / FULLBURST RUSH) ST-130 structure reconstructed from public spec data, per `docs/superpowers/specs/2026-08-29-gundamseed-spec-design.md`.

**Architecture:** Same 3-file static layout as ghoul/boukyousei (`index.html` / `style.css` / `script.js`), plus a DOM-free `logic.js` holding all pure probability/state-transition logic, unit-tested with Node's built-in `node:test`. White-based visual theme with blue/red accents (Freedom Gundam imagery). No images, no Supabase.

**Tech Stack:** Vanilla HTML/CSS/JS, no build step, no npm dependencies. Tests run via `node --test "test/**/*.test.js"`.

---

## Key design decisions (re-affirmed here for a fresh implementer with no prior context)

- `logic.js` is loaded via a plain `<script src="logic.js">` tag before `script.js`, both non-module classic scripts sharing one global lexical scope — no bundler, no `window.` prefixing, no ES modules.
- `logic.js` is dual-mode: a `if (typeof module !== 'undefined' && module.exports) { module.exports = {...}; }` guard at the bottom exports for Node's `require` (tests) while staying inert in the browser.
- Random-number-driven functions must be deterministically testable: always call `Math.random()` directly (never wrap it), so tests can monkey-patch `Math.random` via a `withMockRandom(values, fn)` helper.
- Multi-way weighted distributions use a **single** `Math.random()` draw compared against **cumulative** thresholds, not independent per-branch draws.
- **Probability model (from the spec, do not re-derive):**
  - `P_ZUGAR = 1/399.9` (図柄揃い単体、実機公表値そのまま)
  - `P_TOTAL = 1/349.9` (初当たり全体＝図柄揃い＋SEEDチャージ昇格、実機公表値そのまま。表示専用、スピン判定には使わない)
  - `P_CHARGE = P_TOTAL - P_ZUGAR` (SEEDチャージ単体、レート差分から逆算)
  - `CHARGE_UPGRADE_RATE = (0.001 * P_TOTAL) / P_CHARGE` (チャージ発生時にCLIMAX直撃する条件付き確率、≈0.8%)
  - 図柄揃い内訳（2値、実機公表値をそのまま重みとして使用、正規化しない）：`climax` weight `0.516` (1500球、CLIMAX突入)、`normal` weight `0.484` (1500球、突入なし)。`displayPercent`は実機公表値そのまま（51.6/48.3、合計99.9のまま補正しない）
  - CLIMAX（上位）当たり内訳：`big` weight `0.51` (4500球、CLIMAX継続)、`mid` weight `0.49` (3000球、RUSH（下位）へ降格)
  - RUSH（下位）当たり内訳：`big` weight `0.025` (4500球、CLIMAX昇格)、`mid` weight `0.47` (3000球、CLIMAX昇格)、`small` weight `0.505` (1500球、RUSH（下位）継続)
  - RUSH per-chance hit probability: `P_RUSH_CHANCE = 1/95.6`、ST（電サポ）は両階層共通で `RUSH_ST_COUNT = 130`。当選するたびにST130にフルリセットし、当選種別に応じて階層（tier）が変わりうる（`nextTier`）。ST130回転を1回も当たらず消化しきったらどちらの階層にいても`rush_end`
  - 初当たりからのRUSH突入は必ず`tier: 'climax'`からスタートする（`createRushState()`に引数なし、常にclimax固定）
- **表示出玉(`balls`)／実質獲得出玉(`actual`)の分離（14/15換算、boukyousei踏襲）：** 画面表示（「＋◯球獲得」など）には`balls`（表示）を使い、収支計算（`addBalls`/持ち球加算）には`actual`（実質）を使う。1500→1400、3000→2800、4500→4200、300→280、1800(300+1500)→1680。
- **日またぎ機能（boukyousei踏襲）：** `todaySpins`が`DAILY_SPIN_LIMIT=2000`に達すると営業終了アラート。「はい」で`continueNextDay()`（`mochiDama`を`ballsToYen`で`bankedYen`に繰り越し、`todaySpins`リセット、`dayNumber`加算、モードを`normal`に強制）。

---

## Task 1: Project scaffold

**Files:**
- Create: `C:\Users\ab_99\pachinko-simulator-gundamseed\package.json`
- Create: `C:\Users\ab_99\pachinko-simulator-gundamseed\.gitignore`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "pachinko-simulator-gundamseed",
  "private": true,
  "version": "0.1.0",
  "scripts": {
    "test": "node --test \"test/**/*.test.js\""
  }
}
```

- [ ] **Step 2: Create .gitignore**

```
node_modules/
```

- [ ] **Step 3: Commit**

```bash
cd /c/Users/ab_99/pachinko-simulator-gundamseed
git add package.json .gitignore
git commit -m "chore: scaffold project"
```

---

## Task 2: logic.js — spin-rate constants and normal-mode (zugar/charge) rolls

**Files:**
- Create: `logic.js`
- Test: `test/logic.test.js`

- [ ] **Step 1: Write the failing tests**

Create `test/logic.test.js`:

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "test/**/*.test.js"`
Expected: FAIL — `Cannot find module '../logic.js'`

- [ ] **Step 3: Write minimal implementation**

Create `logic.js`:

```js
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
// 全体の確率。スピン判定には使わない。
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
// weight=実装上のスピン判定に使う確率（合計1.0）。displayPercent=実機公表値そのもの
// （51.6/48.3、合計99.9のまま。画面表示用、正規化しない）。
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
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "test/**/*.test.js"`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add logic.js test/logic.test.js
git commit -m "feat: add spin-rate constants and normal-mode zugar/charge rolls"
```

---

## Task 3: logic.js — two-tier FULLBURST RUSH/CLIMAX state reducer

**Files:**
- Modify: `logic.js`
- Modify: `test/logic.test.js`

- [ ] **Step 1: Append these tests to `test/logic.test.js`**

```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "test/**/*.test.js"`
Expected: FAIL — `logic.P_RUSH_CHANCE` etc. are undefined

- [ ] **Step 3: Write minimal implementation**

Add to `logic.js` (before `module.exports`, after Task 2's additions):

```js
// ---- FULLBURST RUSH / FULLBURST RUSH CLIMAX（上位/下位2階層のST型） ----
// 両階層とも共通パラメータ：ST130回転、当選確率1/95.6。当選するたびにST130に
// フルリセットし、当選種別（nextTier）に応じて階層が変わりうる。ST130回転を
// 1回も当たらず消化しきったら、どちらの階層にいてもRUSH終了。
// 初当たりからのRUSH突入は必ずtier:'climax'からスタートする。

const P_RUSH_CHANCE = 1 / 95.6;
const RUSH_ST_COUNT = 130;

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

function applyRushChance(rushState) {
  const result = spinRushChance();

  if (result === 'hit') {
    const table = rushState.tier === 'climax' ? CLIMAX_HIT_TYPES : RUSH_HIT_TYPES;
    const hitType = rushState.tier === 'climax' ? rollClimaxHitType() : rollRushHitType();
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
  if (newState.stRemaining <= 0) {
    return { rushState: newState, outcome: 'rush_end' };
  }
  return { rushState: newState, outcome: 'miss' };
}
```

Update `module.exports` to also include:
`P_RUSH_CHANCE, RUSH_ST_COUNT, spinRushChance, CLIMAX_HIT_TYPES, CLIMAX_HIT_TYPE_ORDER, rollClimaxHitType, RUSH_HIT_TYPES, RUSH_HIT_TYPE_ORDER, rollRushHitType, createRushState, applyRushChance,`

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "test/**/*.test.js"`
Expected: PASS (all tests — should be 18 total: 9 from Task 2 + 9 new)

- [ ] **Step 5: Commit**

```bash
git add logic.js test/logic.test.js
git commit -m "feat: add two-tier FULLBURST RUSH/CLIMAX state reducer"
```

---

## Task 4: logic.js — day-crossing helpers

**Files:**
- Modify: `logic.js`
- Modify: `test/logic.test.js`

- [ ] **Step 1: Append these tests to `test/logic.test.js`**

```js
test('DAILY_SPIN_LIMIT is 2000 and BALL_TO_YEN is 4', () => {
  assert.equal(logic.DAILY_SPIN_LIMIT, 2000);
  assert.equal(logic.BALL_TO_YEN, 4);
});

test('ballsToYen floors fractional balls then converts at 4 yen/ball', () => {
  assert.equal(logic.ballsToYen(1000), 4000);
  assert.equal(logic.ballsToYen(250.7), 1000);
  assert.equal(logic.ballsToYen(0), 0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "test/**/*.test.js"`
Expected: FAIL — `logic.DAILY_SPIN_LIMIT` is undefined

- [ ] **Step 3: Write minimal implementation**

Add to `logic.js` (before `module.exports`, after Task 3's additions):

```js
// ---- 日またぎ ----

const DAILY_SPIN_LIMIT = 2000;
const BALL_TO_YEN = 4;

function ballsToYen(balls) {
  return Math.floor(balls) * BALL_TO_YEN;
}
```

Update `module.exports` to also include: `DAILY_SPIN_LIMIT, BALL_TO_YEN, ballsToYen,`

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test "test/**/*.test.js"`
Expected: PASS (all tests — 20 total)

- [ ] **Step 5: Commit**

```bash
git add logic.js test/logic.test.js
git commit -m "feat: add day-crossing helpers"
```

---

## Task 5: index.html — page skeleton

**Files:**
- Create: `index.html`

- [ ] **Step 1: Create index.html**

Mirrors `pachinko-simulator-boukyousei`'s header/log structure and element IDs (so `script.js` can target them the same way), retitled for this machine, with a tier badge (`mode-badge`) that will show 通常時／FULLBURST RUSH CLIMAX／FULLBURST RUSH.

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>パチンコシミュレーター（eフィーバー機動戦士ガンダムSEED クライマックス）</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div id="app">

    <div id="title-bar">パチンコ　eフィーバー機動戦士ガンダムSEED　クライマックス</div>

    <div id="header">

      <div class="hrow hrow1">
        <div class="spins-block">
          <span class="spins-current" id="current-spins">0</span>
          <span class="spins-unit">回</span>
          <span class="spins-sep">／累計</span>
          <span class="spins-total" id="total-spins-disp">0</span>
          <span class="spins-unit">回</span>
          <span class="day-badge" id="day-badge">1日目</span>
        </div>
        <div id="mode-badge">通常時</div>
        <div class="esup-block">
          <div class="esup-label">ST残り</div>
          <div class="esup-value" id="rush-count">－</div>
        </div>
      </div>

      <div class="hrow hrow2">
        <div class="money-block">
          <span class="money-label">持ち球</span>
          <span class="money-value gold" id="mochi-dama">0</span>
          <span class="money-unit">球</span>
        </div>
        <div class="money-block">
          <span class="money-label">投資</span>
          <span class="money-value red" id="toushi-value">0</span>
          <span class="money-unit">円</span>
        </div>
        <div class="money-block">
          <span class="money-label">収支</span>
          <span class="money-value red" id="shuushi-value">0</span>
          <span class="money-unit">円</span>
        </div>
      </div>

      <div class="hrow hrow3">
        <div class="hrow3-header">
          <span class="hrow3-title">大当たり総回数</span>
          <span class="total-hit-block">
            <span class="total-hit-count" id="total-hit-count">0回</span>
          </span>
          <span class="fee-block" id="fee-block">16回転/千円</span>
        </div>
        <div class="hrow3-normal-line">
          <span class="hit-label2">通常時初当たり</span>
          <span class="hit-count" id="normal-first-hit">0回</span>
          <span class="hit-prob" id="normal-first-prob">1/―</span>
          <span class="rush-entry" id="rush-entry-info">(CLIMAX突入0回)</span>
        </div>
      </div>

    </div><!-- /header -->

    <div id="main-screen"></div>

    <div id="rush-stats-bar">
      <div class="rsb-header">
        <span class="rsb-title">通算RUSH成績</span>
        <span class="rsb-item">
          <span class="rsb-label">RUSH中当たり</span>
          <span class="rsb-val" id="rs-hits">0回</span>
        </span>
        <span class="rsb-item">
          <span class="rsb-label">RUSH中回転</span>
          <span class="rsb-val" id="rs-spins">0回</span>
        </span>
      </div>
      <div class="rsb-row">
        <span class="rsb-item">
          <span class="rsb-label">4500個</span>
          <span class="rsb-val" id="rs-big">0回</span>
        </span>
        <span class="rsb-item">
          <span class="rsb-label">3000個</span>
          <span class="rsb-val" id="rs-mid">0回</span>
        </span>
        <span class="rsb-item">
          <span class="rsb-label">1500個</span>
          <span class="rsb-val" id="rs-small">0回</span>
        </span>
      </div>
    </div>

    <div id="log-area">
      <div id="log-title">履歴</div>
      <div id="log-list"></div>
    </div>

  </div>
  <script src="logic.js"></script>
  <script src="script.js"></script>
</body>
</html>
```

- [ ] **Step 2: Commit**

```bash
git add index.html
git commit -m "feat: add page skeleton (index.html)"
```

---

## Task 6: style.css — white base + blue/red accent theme

**Files:**
- Create: `style.css`

- [ ] **Step 1: Create style.css**

Structurally identical to `pachinko-simulator-boukyousei`'s stylesheet (same class names, so `script.js`'s templates need no class-name changes), recolored from black×red to a white-based theme with blue (`#1e6fd9` family) as the primary accent and red (`#d92b2b` family) reserved for the CLIMAX tier / warnings, evoking the Freedom Gundam palette.

```css
* { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }

body {
  background: #f2f4f7;
  color: #1a1a1a;
  font-family: 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif;
  max-width: 390px;
  margin: 0 auto;
  min-height: 100vh;
  overflow-x: hidden;
}

#app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: #ffffff;
}

/* タイトル */
#title-bar {
  background: linear-gradient(135deg, #eaf2ff, #d8e8ff);
  border-bottom: 2px solid #1e6fd9;
  text-align: center;
  padding: 8px 12px;
  font-size: 14px;
  font-weight: bold;
  color: #14509e;
  letter-spacing: 1px;
}

/* ========== ヘッダー ========== */
#header {
  background: #ffffff;
  border-bottom: 2px solid #1e6fd9;
  position: sticky;
  top: 0;
  z-index: 10;
}

.hrow {
  display: flex;
  align-items: center;
  padding: 6px 12px;
}

.hrow1 {
  justify-content: space-between;
  border-bottom: 1px solid #eee;
}

.spins-block { display: flex; align-items: baseline; gap: 2px; }
.spins-current { font-size: 20px; font-weight: bold; color: #1e6fd9; }
.spins-total   { font-size: 16px; font-weight: bold; color: #666; }
.spins-unit    { font-size: 11px; color: #999; }
.spins-sep     { font-size: 11px; color: #aaa; margin: 0 3px; }
.day-badge     { font-size: 10px; color: #666; margin-left: 8px; border: 1px solid #ccc; border-radius: 10px; padding: 2px 8px; }

#mode-badge {
  font-size: 12px;
  font-weight: bold;
  padding: 5px 12px;
  border-radius: 20px;
  background: #f2f2f4;
  border: 1px solid #ddd;
  color: #666;
  transition: all 0.3s;
}
#mode-badge.rush   { background: #e8f0ff; border-color: #1e6fd9; color: #14509e; }
#mode-badge.climax { background: #ffe6e6; border-color: #d92b2b; color: #a31c1c; }

.esup-block { text-align: right; min-width: 60px; }
.esup-label { font-size: 10px; color: #999; }
.esup-value { font-size: 18px; font-weight: bold; color: #1e6fd9; }

.hrow2 {
  justify-content: space-around;
  border-bottom: 1px solid #eee;
  padding: 5px 12px;
}

.money-block { display: flex; align-items: baseline; gap: 4px; }
.money-label { font-size: 10px; color: #999; }
.money-value { font-size: 19px; font-weight: bold; }
.money-value.gold  { color: #1e6fd9; }
.money-value.red   { color: #d24141; }
.money-value.green { color: #2e9e5b; }
.money-unit  { font-size: 11px; color: #999; }

.hrow3 {
  flex-direction: column;
  padding: 4px 12px 6px;
  gap: 3px;
}

.hrow3-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}

.hrow3-title {
  font-size: 11px;
  font-weight: bold;
  color: #666;
  letter-spacing: 0.5px;
}

.hrow3-normal-line {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin-bottom: 2px;
  flex-wrap: wrap;
}

.hit-label2 { font-size: 9px; color: #999; }
.hit-count  { font-size: 12px; font-weight: bold; color: #333; }
.hit-prob   { font-size: 9px; color: #aaa; }
.rush-entry { font-size: 9px; color: #d92b2b; }

.total-hit-block { display: flex; align-items: baseline; gap: 3px; }
.total-hit-count { font-size: 12px; font-weight: bold; color: #1e6fd9; }

.fee-block { font-size: 9px; color: #aaa; white-space: nowrap; }

/* ========== メイン画面 ========== */
#main-screen {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px 20px;
  min-height: 380px;
}

.screen {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  animation: fadeIn 0.25s ease;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* STARTボタン */
.btn-start {
  width: 148px;
  height: 148px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, #4d94ff, #0d4fa8);
  border: 5px solid #dceaff;
  font-size: 26px;
  font-weight: bold;
  color: #fff;
  letter-spacing: 2px;
  cursor: pointer;
  box-shadow: 0 0 24px rgba(30,111,217,0.3), 0 4px 12px rgba(0,0,0,0.12);
  transition: transform 0.1s, box-shadow 0.1s;
}
.btn-start:active { transform: scale(0.94); }

.btn-start.rush-btn {
  background: radial-gradient(circle at 35% 35%, #ff6b6b, #a81c1c);
  border-color: #ffd6d6;
}

/* アクションボタン */
.btn-action {
  width: 100%;
  max-width: 300px;
  padding: 15px;
  border-radius: 12px;
  background: linear-gradient(135deg, #1e6fd9, #0d4fa8);
  border: 2px solid #a9c9f5;
  font-size: 17px;
  font-weight: bold;
  color: #fff;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0,0,0,0.1);
  transition: opacity 0.1s, transform 0.1s;
}
.btn-action:active { opacity: 0.8; transform: scale(0.97); }

.btn-action.secondary {
  background: linear-gradient(135deg, #888, #555) !important;
  border-color: #bbb !important;
}

/* サブボタン */
.btn-sub {
  font-size: 14px;
  color: #666;
  background: none;
  border: 1px solid #ccc;
  border-radius: 8px;
  padding: 8px 20px;
  cursor: pointer;
}
.btn-sub:active { opacity: 0.7; }

/* 確率表示 */
.prob-hint { font-size: 11px; color: #999; }

/* 結果テキスト */
.result-main {
  font-size: 34px;
  font-weight: bold;
  letter-spacing: 2px;
}
.result-main.win    { color: #1e6fd9; }
.result-main.lose   { color: #aaa; }
.result-main.charge { color: #c98a1f; }

.result-balls { font-size: 30px; font-weight: bold; color: #1e6fd9; }
.result-sub   { font-size: 14px; color: #999; }

/* RUSH/CLIMAX */
.rush-title {
  font-size: 24px;
  font-weight: bold;
  letter-spacing: 1px;
  line-height: 1.3;
  text-align: center;
  color: #1e6fd9;
}
.rush-title.climax { color: #d92b2b; }

.chain-label {
  font-size: 15px;
  font-weight: bold;
  color: #d92b2b;
  letter-spacing: 1px;
}

.rush-total-balls {
  font-size: 15px;
  font-weight: bold;
  color: #1e6fd9;
}

.rush-sub { font-size: 16px; color: #666; }
.rush-sub span { font-size: 32px; font-weight: bold; color: #d92b2b; }

/* 振り分けボックス */
.vibun-box {
  width: 100%;
  max-width: 300px;
  background: #fbfbfc;
  border-radius: 12px;
  border: 2px solid #eee;
  padding: 18px;
  text-align: center;
}
.vibun-box.rush-box   { border-color: #1e6fd9; background: #f0f6ff; }
.vibun-box.normal-box { border-color: #ccc; }
.vibun-box.charge-box { border-color: #c98a1f; background: #fff8ec; }

/* ボーナス表示 */
.bonus-main {
  font-size: 24px;
  font-weight: bold;
  letter-spacing: 1px;
  line-height: 1.2;
}
.bonus-main.premium  { color: #d92b2b; }
.bonus-main.standard { color: #1e6fd9; }
.bonus-main.charge   { color: #c98a1f; }

.bonus-sub { font-size: 13px; color: #888; margin-top: 5px; }

.rush-announce { font-size: 19px; font-weight: bold; color: #d92b2b; margin-top: 8px; }
.tier-announce { font-size: 14px; font-weight: bold; color: #1e6fd9; margin-top: 4px; }

/* 一括回転 */
.auto-spin-btns { display: flex; gap: 12px; margin-top: 4px; }

.btn-auto {
  padding: 12px 24px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid #ccc;
  font-size: 15px;
  font-weight: bold;
  color: #333;
  cursor: pointer;
  transition: background 0.1s, transform 0.1s;
}
.btn-auto:active { background: #f2f2f2; transform: scale(0.96); }

.auto-spin-wrap  { display: flex; flex-direction: column; align-items: center; gap: 3px; }
.spin-cost-hint  { font-size: 9px; color: #aaa; }

.btn-taiten {
  font-size: 12px;
  color: #999;
  background: none;
  border: 1px solid #ddd;
  border-radius: 8px;
  padding: 6px 18px;
  cursor: pointer;
  margin-top: 4px;
}
.btn-taiten:active { opacity: 0.7; }

/* ========== スピンレート選択 ========== */
.spin-rate-block {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.spin-rate-label { font-size: 11px; color: #999; }
.spin-rate-select {
  background: #fff;
  color: #333;
  border: 1px solid #ccc;
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 13px;
}

/* ========== RUSH中の3種回転ボタン ========== */
.rush-spin-btns {
  display: flex;
  gap: 8px;
  margin-top: 4px;
  width: 100%;
  max-width: 320px;
}
.btn-rush-spin {
  flex: 1;
  padding: 10px 0;
  border-radius: 10px;
  background: #fff;
  border: 1px solid #ccc;
  font-size: 13px;
  font-weight: bold;
  color: #333;
  cursor: pointer;
  transition: background 0.1s, transform 0.1s;
}
.btn-rush-spin:active { background: #f2f2f2; transform: scale(0.96); }
.btn-rush-spin.skip {
  background: linear-gradient(135deg, #1e6fd9, #0d4fa8);
  border-color: #a9c9f5;
  color: #fff;
}

/* ========== リザルト ========== */
.rush-result-title {
  font-size: 20px;
  font-weight: bold;
  color: #1e6fd9;
  letter-spacing: 2px;
  border-bottom: 1px solid #eee;
  padding-bottom: 8px;
  width: 100%;
  max-width: 300px;
  text-align: center;
}

.rush-result-box {
  width: 100%;
  max-width: 300px;
  background: #fbfbfc;
  border: 1px solid #eee;
  border-radius: 12px;
  padding: 14px 16px;
}

.result-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 5px 0;
}
.result-row.highlight { background: rgba(30,111,217,0.08); border-radius: 6px; padding: 6px 4px; }

.rr-label { font-size: 13px; color: #888; }
.rr-val   { font-size: 15px; font-weight: bold; color: #333; }
.rr-val.gold { color: #1e6fd9; font-size: 18px; }

.result-hr { border: none; border-top: 1px solid #eee; margin: 8px 0; }

.rr-section {
  font-size: 10px;
  color: #999;
  letter-spacing: 1px;
  margin-bottom: 4px;
}

/* ========== RUSH成績バー ========== */
#rush-stats-bar {
  background: #fafafa;
  border-top: 1px solid #eee;
  border-bottom: 1px solid #eee;
  padding: 5px 12px;
  flex-shrink: 0;
}
.rsb-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 3px;
}
.rsb-title {
  font-size: 10px;
  font-weight: bold;
  color: #d92b2b;
  letter-spacing: 0.5px;
  white-space: nowrap;
}
.rsb-row { display: flex; gap: 14px; flex-wrap: wrap; }
.rsb-item { display: flex; align-items: baseline; gap: 3px; }
.rsb-label { font-size: 9px; color: #999; }
.rsb-val   { font-size: 12px; font-weight: bold; color: #333; }

/* ========== ログ ========== */
#log-area {
  background: #fafafa;
  border-top: 1px solid #eee;
  max-height: 140px;
  overflow-y: auto;
  flex-shrink: 0;
}
#log-title { font-size: 10px; color: #aaa; padding: 5px 12px 2px; letter-spacing: 1px; }
.log-item {
  font-size: 12px;
  padding: 4px 12px;
  border-bottom: 1px solid #f0f0f0;
  color: #888;
}
.log-item.win    { color: #1e6fd9; }
.log-item.rush   { color: #d92b2b; }
.log-item.charge { color: #c98a1f; }
.log-item.add    { color: #999; }
```

- [ ] **Step 2: Commit**

```bash
git add style.css
git commit -m "feat: add white base + blue/red accent theme"
```

---

## Task 7: script.js — game state and normal-mode flow handlers

**Files:**
- Create: `script.js`

- [ ] **Step 1: Write the game state object and normal-mode handlers**

```js
'use strict';

const game = {
  state: 'normal_idle',
  mode: 'normal',
  spinRate: DEFAULT_SPIN_RATE,
  mochiDama: 0,
  toushi: 0,
  bankedYen: 0,
  dayNumber: 1,
  totalSpins: 0,
  todaySpins: 0,
  currentSpins: 0,
  lastHitSpins: 0,
  zugarCounts: { climax: 0, normal: 0 },
  chargeCounts: { upgraded: 0, plain: 0 },
  rushEntryCount: 0,
  totalRushHits: 0,
  rushHitCounts: { big: 0, mid: 0, small: 0 },
  rushSessionHitCounts: { big: 0, mid: 0, small: 0 },
  rushEntryBalls: 0, // RUSH突入契機（初当たり）の実質獲得出玉
  rushCycleSpins: 0, // 直近のRUSH突入/当選から何回転目か
  allRushStats: { rushTotalSpins: 0 },
  rush: null,
  pending: {},
  eigyoAlertShown: false,
  log: [],
};

function addLog(text, type = '') {
  game.log.unshift({ text, type });
  if (game.log.length > 50) game.log.pop();
  renderLog();
}

// ---- 球数・投資 ----

function consumeSpinCost() {
  const cost = calcSpinCost(game.spinRate);
  if (game.mochiDama >= cost) {
    game.mochiDama -= cost;
  } else {
    const shortfall = cost - game.mochiDama;
    game.mochiDama = 0;
    const units = Math.ceil(shortfall / 250);
    game.toushi   += units * 1000;
    game.mochiDama = units * 250 - shortfall;
  }
}

function addBalls(n) {
  game.mochiDama += n;
}

function handleSpinRateChange(value) {
  game.spinRate = Number(value);
  render();
}

// ---- 通常時ハンドラ ----

function checkEigyoAlert() {
  if (!game.eigyoAlertShown && game.todaySpins >= DAILY_SPIN_LIMIT) {
    game.eigyoAlertShown = true;
    setState('eigyo_alert');
    return true;
  }
  return false;
}

// 1回転処理。演出発生など画面遷移が起きたら true を返す
function runNormalSpin() {
  game.totalSpins++;
  game.todaySpins++;
  game.currentSpins++;
  consumeSpinCost();
  const result = spinNormal();

  if (result === 'zugar') {
    const typeKey = rollZugarType();
    const info = ZUGAR_TYPES[typeKey];
    game.zugarCounts[typeKey]++;
    addBalls(info.actual); // 収支には実質獲得出玉を計上
    game.currentSpins = 0;
    game.lastHitSpins = game.totalSpins;
    game.pending = { source: 'zugar', typeKey, balls: info.balls, actual: info.actual, entersRush: info.entersRush };
    addLog(`図柄揃い！ ＋${info.balls}球`, 'win'); // 表示出玉は今まで通り
    setState('hit_result');
    return true;
  }

  if (result === 'charge') {
    const upgraded = rollChargeUpgrade();
    const balls  = upgraded ? CHARGE_BALLS_UPGRADED  : CHARGE_BALLS_PLAIN;
    const actual = upgraded ? CHARGE_ACTUAL_UPGRADED : CHARGE_ACTUAL_PLAIN;
    game.chargeCounts[upgraded ? 'upgraded' : 'plain']++;
    addBalls(actual); // 収支には実質獲得出玉を計上
    game.pending = { source: 'charge', upgraded, balls, actual, entersRush: upgraded };
    addLog(`SEEDチャージ！ ＋${balls}球${upgraded ? '（CLIMAX直撃）' : ''}`, 'charge'); // 表示出玉は今まで通り
    setState('hit_result');
    return true;
  }

  return false;
}

function handleStart() {
  if (checkEigyoAlert()) return;
  if (!runNormalSpin()) {
    setState('lose_result');
  }
}

function autoSpin(count) {
  for (let i = 0; i < count; i++) {
    if (checkEigyoAlert()) return;
    if (runNormalSpin()) return;
  }
  setState('normal_idle');
}

function handleHitContinue() {
  if (game.pending.entersRush) {
    game.rush = createRushState();
    game.rushSessionHitCounts = { big: 0, mid: 0, small: 0 };
    game.rushEntryBalls = game.pending.actual; // 初当たりの実質獲得出玉をRUSH側の総獲得出玉に持ち越す
    game.rushCycleSpins = 0;
    game.mode = 'rush';
    game.rushEntryCount++;
    addLog('FULLBURST RUSH CLIMAX突入！', 'rush');
    setState('rush_idle');
  } else {
    backToNormal();
  }
}

function backToNormal() {
  game.mode = 'normal';
  setState('normal_idle');
}
```

## Context for the implementer

This is Task 7 of an 11-task plan. `logic.js` (already done and loaded via `<script src="logic.js">` before this file in `index.html`) exports `DEFAULT_SPIN_RATE`, `calcSpinCost`, `DAILY_SPIN_LIMIT`, `spinNormal`, `rollZugarType`, `ZUGAR_TYPES`, `rollChargeUpgrade`, `CHARGE_BALLS_PLAIN`, `CHARGE_ACTUAL_PLAIN`, `CHARGE_BALLS_UPGRADED`, `CHARGE_ACTUAL_UPGRADED`, `createRushState` as plain globals, so this file can reference them directly by name.

**Domain notes (do not deviate from these):**
- `game.pending.entersRush` is read from `ZUGAR_TYPES[typeKey].entersRush` for zugar hits, or directly from the local `upgraded` boolean for charge hits.
- Only 図柄揃い (`zugar`) resets `currentSpins`/`lastHitSpins` — SEEDチャージ (`charge`) never resets it, upgraded or not (matches the `pachinko-simulator-boukyousei` precedent this project's structure descends from).
- `createRushState()` (from `logic.js`) takes no arguments and always returns a state with `tier: 'climax'` — RUSH entry always starts at the CLIMAX (upper) tier regardless of whether it was triggered by a zugar-climax hit or a charge-upgrade hit.
- `setState`, `render`, `renderLog` are forward references that don't exist yet (Task 9 adds them) — this is expected and correct, not a bug to fix. Do not add stub/placeholder definitions for them.

- [ ] **Step 2: Commit**

```bash
git add script.js
git commit -m "feat: add game state and normal-mode flow handlers"
```

---

## Task 8: script.js — RUSH/CLIMAX flow handlers and day-crossing

**Files:**
- Modify: `script.js`

- [ ] **Step 1: Append RUSH-mode and day-crossing handlers**

Add to `script.js`, after `backToNormal()`:

```js
// ---- FULLBURST RUSH/CLIMAX中ハンドラ ----

// 1チャンス消化。ヒット/RUSH終了など画面遷移が起きたら true を返す。
// 外れは無演出（ST残りが減るだけ）なので画面遷移させず false を返す。
function runRushSpin() {
  game.allRushStats.rushTotalSpins++;
  game.rushCycleSpins++;
  const { rushState, outcome, hitType, balls, actual, nextTier } = applyRushChance(game.rush);
  game.rush = rushState;

  if (outcome === 'miss') {
    return false;
  }

  if (outcome === 'rush_end') {
    addLog('RUSH終了 → リザルトへ');
    setState('rush_result');
    return true;
  }

  game.totalRushHits++;
  game.rushHitCounts[hitType]++;
  game.rushSessionHitCounts[hitType]++;
  addBalls(actual); // 収支には実質獲得出玉を計上
  game.pending = { hitType, balls, nextTier, spinsThisCycle: game.rushCycleSpins };
  const tierLabel = nextTier === 'climax' ? 'CLIMAX' : 'RUSH';
  addLog(`${balls}個！ ＋${balls}球 → ${tierLabel}`, 'rush'); // 表示出玉は今まで通り
  game.rushCycleSpins = 0;
  setState('rush_hit_result');
  return true;
}

function handleRushSpin() {
  if (!runRushSpin()) {
    setState('rush_idle'); // 外れ：ST残りの表示だけ更新して継続
  }
}

function handleRushSpin10() {
  for (let i = 0; i < 10; i++) {
    if (runRushSpin()) return;
  }
  setState('rush_idle');
}

// applyRushChance（logic.js）は最大 RUSH_ST_COUNT 回の外れで必ずhitかrush_endに
// 解決するため、この無限ループは有限回で終了する。
function handleRushSkip() {
  for (;;) {
    if (runRushSpin()) return;
  }
}

function handleRushHitContinue() {
  setState('rush_idle');
}

function handleRushResultEnd() {
  addLog('RUSH終了 → 通常時へ');
  game.mode = 'normal';
  game.rush = null;
  setState('normal_idle');
}

// ---- 営業終了・日またぎ・退店 ----

function continueNextDay() {
  game.bankedYen += ballsToYen(game.mochiDama);
  game.mochiDama = 0;
  game.dayNumber++;
  game.todaySpins = 0;
  game.eigyoAlertShown = false;
  game.mode = 'normal';
  game.rush = null;
  addLog(`${game.dayNumber}日目 開始`, 'add');
  setState('normal_idle');
}

function handleEigyoHai() {
  continueNextDay();
}

function handleEigyoIie() {
  setState('taiten_result');
}

function handleTaiten() {
  setState('taiten_result');
}

function resetGame() {
  game.state           = 'normal_idle';
  game.mode            = 'normal';
  game.spinRate        = DEFAULT_SPIN_RATE;
  game.mochiDama       = 0;
  game.toushi          = 0;
  game.bankedYen       = 0;
  game.dayNumber       = 1;
  game.totalSpins      = 0;
  game.todaySpins      = 0;
  game.currentSpins    = 0;
  game.lastHitSpins    = 0;
  game.zugarCounts     = { climax: 0, normal: 0 };
  game.chargeCounts    = { upgraded: 0, plain: 0 };
  game.rushEntryCount  = 0;
  game.totalRushHits   = 0;
  game.rushHitCounts   = { big: 0, mid: 0, small: 0 };
  game.rushSessionHitCounts = { big: 0, mid: 0, small: 0 };
  game.rushEntryBalls  = 0;
  game.rushCycleSpins  = 0;
  game.allRushStats    = { rushTotalSpins: 0 };
  game.rush            = null;
  game.pending         = {};
  game.eigyoAlertShown = false;
  game.log             = [];
  render();
}
```

## Context for the implementer

`applyRushChance`/`ballsToYen` come from `logic.js`. There is no `rush_miss` screen in this project (misses are silent, matching `pachinko-simulator-boukyousei`'s precedent) — `handleRushSpin()`'s miss path just re-renders `rush_idle` directly with the decremented ST count, no dedicated "はずれ" screen or continue-button tap required. `handleRushSkip()`'s unbounded loop is safe because `RUSH_ST_COUNT` (130) bounds the number of consecutive misses before `applyRushChance` forces `outcome: 'rush_end'`.

`continueNextDay()` unconditionally forces `game.mode = 'normal'` and clears `game.rush`, abandoning any in-progress RUSH/CLIMAX session at a day boundary — this matches `pachinko-simulator-boukyousei`'s `continueNextDay()` precedent (a player leaving the parlor cashes out regardless of what was happening on screen).

- [ ] **Step 2: Commit**

```bash
git add script.js
git commit -m "feat: add rush-mode flow and day-crossing handlers"
```

---

## Task 9: script.js — header/log rendering

**Files:**
- Modify: `script.js`

- [ ] **Step 1: Append rendering helpers**

Add to `script.js`, after `resetGame()`:

```js
// ---- 状態セット & レンダリング ----

function setState(state) {
  game.state = state;
  render();
}

function render() {
  renderHeader();
  renderModeBadge();
  renderMainScreen();
  renderRushStats();
}

function renderHeader() {
  const mochiInt = Math.floor(game.mochiDama);
  document.getElementById('mochi-dama').textContent   = mochiInt.toLocaleString();
  document.getElementById('toushi-value').textContent = game.toushi.toLocaleString();

  const shuushi   = game.bankedYen + mochiInt * 4 - game.toushi;
  const shuushiEl = document.getElementById('shuushi-value');
  shuushiEl.textContent = (shuushi >= 0 ? '+' : '') + shuushi.toLocaleString();
  shuushiEl.className   = 'money-value ' + (shuushi >= 0 ? 'green' : 'red');

  document.getElementById('current-spins').textContent    = game.currentSpins.toLocaleString();
  document.getElementById('total-spins-disp').textContent = game.totalSpins.toLocaleString();
  document.getElementById('day-badge').textContent        = `${game.dayNumber}日目`;
  document.getElementById('fee-block').textContent        = `${game.spinRate}回転/千円`;

  const rushCountEl = document.getElementById('rush-count');
  rushCountEl.textContent = game.mode === 'rush' ? `${game.rush.stRemaining}` : '－';

  const zugarTotal  = game.zugarCounts.climax + game.zugarCounts.normal;
  const chargeTotal = game.chargeCounts.upgraded + game.chargeCounts.plain;
  const normalFirstHit = zugarTotal + chargeTotal;
  document.getElementById('normal-first-hit').textContent  = normalFirstHit + '回';
  document.getElementById('normal-first-prob').textContent = normalFirstHit > 0 && game.totalSpins > 0
    ? '1/' + Math.round(game.totalSpins / normalFirstHit).toLocaleString()
    : '1/―';

  const rushRate = normalFirstHit > 0
    ? Math.round(game.rushEntryCount / normalFirstHit * 100)
    : 0;
  document.getElementById('rush-entry-info').textContent =
    `(CLIMAX突入${game.rushEntryCount}回・${rushRate}%)`;

  const totalHitCount = normalFirstHit + game.totalRushHits;
  document.getElementById('total-hit-count').textContent = totalHitCount + '回';
}

function renderModeBadge() {
  const el = document.getElementById('mode-badge');
  if (game.mode === 'rush') {
    const isClimax = game.rush.tier === 'climax';
    el.textContent = isClimax ? 'FULLBURST RUSH CLIMAX中' : 'FULLBURST RUSH中';
    el.className = isClimax ? 'climax' : 'rush';
  } else {
    el.textContent = '通常時';
    el.className = '';
  }
}

function renderMainScreen() {
  document.getElementById('main-screen').innerHTML = buildScreen(game.state);
}

function renderRushStats() {
  const a = game.allRushStats;
  const h = game.rushHitCounts;
  document.getElementById('rs-hits').textContent  = game.totalRushHits + '回';
  document.getElementById('rs-spins').textContent = a.rushTotalSpins + '回';
  document.getElementById('rs-big').textContent   = h.big + '回';
  document.getElementById('rs-mid').textContent   = h.mid + '回';
  document.getElementById('rs-small').textContent = h.small + '回';
}

function renderLog() {
  const el = document.getElementById('log-list');
  el.innerHTML = game.log.map(item =>
    `<div class="log-item ${item.type}">${item.text}</div>`
  ).join('');
}

function spinRateOptionsHtml() {
  return SPIN_RATE_OPTIONS.map(rate =>
    `<option value="${rate}" ${rate === game.spinRate ? 'selected' : ''}>${rate}回転</option>`
  ).join('');
}

function tenThousandYenSpins() {
  return game.spinRate * 10;
}
```

- [ ] **Step 2: Commit**

```bash
git add script.js
git commit -m "feat: add header/log rendering helpers"
```

---

## Task 10: script.js — buildScreen (all game states)

**Files:**
- Modify: `script.js`

- [ ] **Step 1: Append the screen-building switch**

Add to `script.js`, after `tenThousandYenSpins()`:

```js
function buildScreen(state) {
  switch (state) {

    case 'normal_idle':
      return `<div class="screen">
        <button class="btn-start" onclick="handleStart()">START</button>
        <p class="prob-hint">初当たり確率 1/${(1 / P_TOTAL).toFixed(1)}（図柄揃い＋SEEDチャージ昇格）</p>
        <div class="spin-rate-block">
          <span class="spin-rate-label">1000円あたりの回転数</span>
          <select class="spin-rate-select" onchange="handleSpinRateChange(this.value)">
            ${spinRateOptionsHtml()}
          </select>
        </div>
        <div class="auto-spin-btns">
          <div class="auto-spin-wrap">
            <button class="btn-auto" onclick="autoSpin(${tenThousandYenSpins()})">${tenThousandYenSpins()}回転回す</button>
            <p class="spin-cost-hint">約10,000円消費</p>
          </div>
        </div>
        <button class="btn-taiten" onclick="handleTaiten()">退店する</button>
      </div>`;

    case 'lose_result':
      return `<div class="screen">
        <p class="result-main lose">はずれ</p>
        <button class="btn-sub" onclick="backToNormal()" style="margin-top:8px;">続ける</button>
      </div>`;

    case 'hit_result': {
      const p = game.pending;
      if (p.source === 'zugar') {
        const titleMap = { climax: 'FULLBURST RUSH CLIMAX', normal: '図柄揃い' };
        const zugarPercent = ZUGAR_TYPES[p.typeKey].displayPercent;
        return `<div class="screen">
          <p class="result-main win">図柄揃い！</p>
          <p class="prob-hint">当選確率 1/${(1 / P_TOTAL).toFixed(1)}の${zugarPercent}%</p>
          <div class="vibun-box ${p.entersRush ? 'rush-box' : 'normal-box'}">
            <p class="bonus-main ${p.entersRush ? 'premium' : 'standard'}">${titleMap[p.typeKey]}</p>
            <p class="bonus-sub">＋${p.balls.toLocaleString()}球獲得</p>
            ${p.entersRush ? '<p class="rush-announce">🔥 CLIMAX突入！</p>' : ''}
          </div>
          <button class="btn-action" onclick="handleHitContinue()">▶ ${p.entersRush ? 'CLIMAXへ' : '通常へ'}</button>
        </div>`;
      }
      const chargeProbHint = p.upgraded
        ? `当選確率 1/${(1 / P_TOTAL).toFixed(1)}の${CHARGE_UPGRADE_DISPLAY_PERCENT}%`
        : `当選確率 1/${(1 / P_CHARGE).toFixed(1)}`;
      return `<div class="screen">
        <p class="result-main charge">SEEDチャージ！</p>
        <p class="prob-hint">${chargeProbHint}</p>
        <div class="vibun-box charge-box">
          <p class="bonus-main charge">${p.upgraded ? 'CLIMAX直撃' : 'SEEDチャージ'}</p>
          <p class="bonus-sub">＋${p.balls.toLocaleString()}球獲得</p>
          ${p.upgraded ? '<p class="rush-announce">🔥 CLIMAX突入！</p>' : ''}
        </div>
        <button class="btn-action" onclick="handleHitContinue()">▶ ${p.entersRush ? 'CLIMAXへ' : '通常へ'}</button>
      </div>`;
    }

    case 'rush_idle': {
      const chainCount = game.rush.totalHits + 1; // 初当たり含む連チャン数
      const totalBalls = game.rushEntryBalls + game.rush.actualBalls; // 初当たり含む総獲得出玉（実質）
      const isClimax = game.rush.tier === 'climax';
      return `<div class="screen">
        <p class="chain-label">${chainCount}連チャン中</p>
        <p class="rush-title ${isClimax ? 'climax' : ''}">${isClimax ? 'FULLBURST RUSH CLIMAX' : 'FULLBURST RUSH'}</p>
        <p class="rush-total-balls">総獲得出玉 ${totalBalls.toLocaleString()}球</p>
        <p class="rush-sub">ST残り <span>${game.rush.stRemaining}</span> 回</p>
        <div class="rush-spin-btns">
          <button class="btn-rush-spin" onclick="handleRushSpin()">1回転</button>
          <button class="btn-rush-spin" onclick="handleRushSpin10()">10回転</button>
          <button class="btn-rush-spin skip" onclick="handleRushSkip()">スキップ</button>
        </div>
        <p class="prob-hint">当選確率 1/95.6</p>
        <button class="btn-taiten" onclick="handleTaiten()">退店する</button>
      </div>`;
    }

    case 'rush_hit_result': {
      const p = game.pending;
      const labelMap = { big: '4500個', mid: '3000個', small: '1500個' };
      const tierLabel = p.nextTier === 'climax' ? 'FULLBURST RUSH CLIMAXへ' : 'FULLBURST RUSHへ';
      return `<div class="screen">
        <p class="result-sub">${p.spinsThisCycle}回転で当選</p>
        <div class="vibun-box rush-box">
          <p class="bonus-main standard">${labelMap[p.hitType]}</p>
          <p class="bonus-sub">＋${p.balls.toLocaleString()}球獲得</p>
          <p class="tier-announce">▶ ${tierLabel}</p>
        </div>
        <button class="btn-action" onclick="handleRushHitContinue()">▶ 継続へ</button>
      </div>`;
    }

    case 'rush_result': {
      const h = game.rushSessionHitCounts;
      const chainCount = game.rush.totalHits + 1; // 初当たり含む連チャン数
      const totalBalls = game.rushEntryBalls + game.rush.actualBalls; // 初当たり含む総獲得出玉（実質）
      const lines = [];
      if (h.big   > 0) lines.push(`<div class="result-row"><span class="rr-label">4500個</span><span class="rr-val">×${h.big}回</span></div>`);
      if (h.mid   > 0) lines.push(`<div class="result-row"><span class="rr-label">3000個</span><span class="rr-val">×${h.mid}回</span></div>`);
      if (h.small > 0) lines.push(`<div class="result-row"><span class="rr-label">1500個</span><span class="rr-val">×${h.small}回</span></div>`);
      if (lines.length === 0) lines.push(`<p style="color:#555; font-size:13px;">大当たりなし</p>`);
      return `<div class="screen">
        <p class="rush-result-title">RUSH リザルト</p>
        <div class="rush-result-box">
          <div class="result-row highlight">
            <span class="rr-label">連チャン数（初当たり含む）</span>
            <span class="rr-val gold">${chainCount}連</span>
          </div>
          <div class="result-row">
            <span class="rr-label">獲得出玉（初当たり含む）</span>
            <span class="rr-val gold">${totalBalls.toLocaleString()}球</span>
          </div>
          <hr class="result-hr">
          <p class="rr-section">ボーナス内訳</p>
          ${lines.join('')}
        </div>
        <button class="btn-action" onclick="handleRushResultEnd()" style="margin-top:16px;">▶ 通常へ戻る</button>
      </div>`;
    }

    case 'eigyo_alert':
      return `<div class="screen">
        <p style="font-size:22px; font-weight:bold; color:#1e6fd9; text-align:center; line-height:1.6;">
          本日の営業時間が終了しました
        </p>
        <p style="font-size:16px; color:#666; text-align:center;">翌日も打ちますか？</p>
        <div style="display:flex; gap:16px; margin-top:8px;">
          <button class="btn-action" style="flex:1;" onclick="handleEigyoHai()">はい</button>
          <button class="btn-action secondary" style="flex:1;" onclick="handleEigyoIie()">いいえ</button>
        </div>
      </div>`;

    case 'taiten_result': {
      const mochi    = Math.floor(game.mochiDama);
      const mochiYen = mochi * 4;
      const shuushi  = game.bankedYen + mochiYen - game.toushi;
      const shuushiColor = shuushi >= 0 ? '#2e9e5b' : '#cc6666';
      const shuushiSign  = shuushi >= 0 ? '＋' : '';
      const zugarTotal  = game.zugarCounts.climax + game.zugarCounts.normal;
      const chargeTotal = game.chargeCounts.upgraded + game.chargeCounts.plain;
      return `<div class="screen">
        <p style="font-size:24px; font-weight:bold; color:#666;">退店します（${game.dayNumber}日目）</p>
        <div class="rush-result-box" style="max-width:320px;">
          <p class="rr-section" style="margin-bottom:8px;">収支発表</p>
          <div class="result-row">
            <span class="rr-label">総回転数</span>
            <span class="rr-val">${game.totalSpins.toLocaleString()}回</span>
          </div>
          <div class="result-row">
            <span class="rr-label">投資金額</span>
            <span class="rr-val" style="color:#cc6666;">${game.toushi.toLocaleString()}円</span>
          </div>
          <div class="result-row">
            <span class="rr-label">持ち球換算</span>
            <span class="rr-val">${mochiYen.toLocaleString()}円</span>
          </div>
          <div class="result-row">
            <span class="rr-label">繰越換金額</span>
            <span class="rr-val">${game.bankedYen.toLocaleString()}円</span>
          </div>
          <hr class="result-hr">
          <div class="result-row highlight">
            <span class="rr-label" style="font-weight:bold;">収支</span>
            <span class="rr-val" style="color:${shuushiColor}; font-size:22px;">
              ${shuushiSign}${shuushi.toLocaleString()}円
            </span>
          </div>
          <hr class="result-hr">
          <div class="result-row">
            <span class="rr-label">図柄揃い</span>
            <span class="rr-val">${zugarTotal}回</span>
          </div>
          <div class="result-row">
            <span class="rr-label">SEEDチャージ</span>
            <span class="rr-val">${chargeTotal}回</span>
          </div>
          <div class="result-row">
            <span class="rr-label">RUSH中当たり</span>
            <span class="rr-val">${game.totalRushHits}回</span>
          </div>
        </div>
        <button class="btn-action" onclick="resetGame()" style="margin-top:8px;">▶ 最初の画面に戻る</button>
      </div>`;
    }

    default:
      return `<div class="screen"><p>...</p></div>`;
  }
}

render();
```

## Context for the implementer

This is the final `script.js` task — the file is now complete and self-running (the trailing `render()` call performs the initial paint, matching `pachinko-simulator-boukyousei`). `hit_result` handles both `zugar` and `charge` sources from `game.pending.source`. `rush_idle`/`rush_hit_result` read `game.rush.tier` to decide the CLIMAX-vs-RUSH label/styling — never hardcode a tier name, always derive it from state. `rush_idle`'s probability hint (`1/95.6`) is hardcoded display text, matching how `pachinko-simulator-boukyousei` hardcodes its own probability-hint strings.

- [ ] **Step 2: Commit**

```bash
git add script.js
git commit -m "feat: add screen rendering for all game states"
```

---

## Task 11: Manual browser verification

**Files:** none (verification only)

- [ ] **Step 1: Serve the project locally**

Run: `cd /c/Users/ab_99/pachinko-simulator-gundamseed && python -m http.server 8000`

- [ ] **Step 2: Open in a browser and walk through the golden path**

Open `http://localhost:8000/` and verify manually (via browser devtools console, mocking `Math.random` — same technique used for `pachinko-simulator-boukyousei`'s verification):
- 通常時 STARTボタンで回転数・持ち球・投資が更新される
- 図柄揃い(climax/normal)・SEEDチャージ(upgraded/plain)、それぞれの結果画面と確率表示が正しく出る
- CLIMAX突入後、CLIMAX中の当たり（4500→継続、3000→RUSH降格）が正しく階層遷移する
- RUSH（下位）中の当たり（4500/3000→CLIMAX昇格、1500→RUSH継続）が正しく階層遷移する
- ST130回転を1度も当てずに消化しきると、階層に関わらずRUSH終了→リザルト画面に到達する
- リザルト画面の「連チャン数（初当たり含む）」「獲得出玉（初当たり含む）」が正しい
- 日またぎ（`game.todaySpins`を2000に書き換えてから1回転）→「翌日も打ちますか？」→「はい」で2日目へ、「いいえ」で退店リザルトへ
- 退店・最終リザルトの「最初の画面に戻る」で`resetGame()`が全カウンタを0/1日目に戻す

- [ ] **Step 3: Report findings**

If any screen renders incorrectly or a handler throws (check the browser devtools console), fix it in the relevant task's file before considering the plan complete. No commit needed for this task unless a fix was required (in that case, commit the fix with a `fix:` message describing what broke).

---

## Self-review notes (for the plan author, not a task)

- **Spec coverage:** 通常時ロジック → Task 2. 2階層RUSH仕様 → Task 3. 日またぎ仕様 → Task 4 (helpers) + Task 8 (`continueNextDay`/`handleEigyoHai`/`handleEigyoIie`) + Task 10 (`eigyo_alert`/`taiten_result` screens). UI操作（◯回転回すボタン・スピンレート）→ Task 10's `normal_idle` case. アーキテクチャ/白+青赤配色 → Tasks 1, 5, 6. スコープ外（昇格演出の個別再現・先読み・画像・Supabase）→ intentionally absent from every task above.
- **Type consistency checked:** `game.pending.entersRush`/`nextTier`/`tier` field names match exactly between producers (`runNormalSpin`/`runRushSpin` in Tasks 7-8, `applyRushChance`/`createRushState` in Task 3) and consumers (`buildScreen` in Task 10). `game.rush` fields (`tier`, `stRemaining`, `totalHits`, `actualBalls`) match `createRushState`/`applyRushChance`'s return shape exactly everywhere `script.js` reads them.
