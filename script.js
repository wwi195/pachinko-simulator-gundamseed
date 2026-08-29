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
