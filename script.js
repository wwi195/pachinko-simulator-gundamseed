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
