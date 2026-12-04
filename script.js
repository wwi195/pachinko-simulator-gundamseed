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
  hitHistory: [],     // 大当たり履歴 [{games, kind, chain}]（新しい順。chain=null はRUSH結果待ち）
  lastAnyHitTotal: 0, // 直前の大当たり（図柄揃い・SEEDチャージ）時点の総回転数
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
  recordSlump();
  Complete.update();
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
    const spinsThisHit = game.currentSpins;
    game.currentSpins = 0;
    game.lastHitSpins = game.totalSpins;
    game.pending = { source: 'zugar', typeKey, balls: info.balls, actual: info.actual, entersRush: info.entersRush, spinsThisHit };
    recordHit('zugar', info.entersRush);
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
    recordHit('charge', upgraded);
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

// ---- 大当たり履歴グラフ ----
function recordHit(kind, entersRush) {
  const games = game.totalSpins - game.lastAnyHitTotal;
  game.lastAnyHitTotal = game.totalSpins;
  game.hitHistory.unshift({ games, kind, chain: entersRush ? null : 0 });
}

const HIST_BLOCK = 100;
const HIST_MAX_BLOCKS = 7;
function renderHitGraph() {
  const el = document.getElementById('hist-cols');
  if (!el) return;
  const nowGames = game.totalSpins - game.lastAnyHitTotal;
  const col = (cls, games, label, idx) => {
    const blocks = Math.min(HIST_MAX_BLOCKS, Math.max(1, Math.ceil(games / HIST_BLOCK)));
    const more = games >= HIST_BLOCK * HIST_MAX_BLOCKS ? '<div class="hist-more">▲</div>' : '';
    return `<div class="hist-col ${cls}">
      <div class="hist-g">${games}</div>${more}
      ${'<div class="hist-block"></div>'.repeat(blocks)}
      <div class="hist-type">${label}</div>
      <div class="hist-idx">${idx}</div>
    </div>`;
  };
  let html = col('now', nowGames, '現在', '');
  game.hitHistory.forEach((h, i) => {
    let cls, label;
    if (h.chain === null) { cls = 'pending'; label = '…'; }
    else if (h.chain >= 1) { cls = h.chain >= 10 ? 'big-chain' : 'rush'; label = `${h.chain}連`; }
    else if (h.kind === 'charge') { cls = 'charge'; label = 'チャージ'; }
    else { cls = 'zugar'; label = '図柄'; }
    html += col(cls, h.games, label, i + 1);
  });
  if (game.hitHistory.length === 0) html += '<div class="hist-empty">まだ大当たりがありません</div>';
  el.innerHTML = html;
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
    const last = game.hitHistory[0];
    if (last && last.chain === null) last.chain = game.rush.totalHits + 1; // 初当たり含む連チャン数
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
function handleRushFast() {
  runFastSkip({
    remaining: () => game.rush.stRemaining,
    stMax: RUSH_ST_COUNT,
    spin: () => runRushSpin(),
    toIdle: () => setState('rush_idle'),
  });
}

function handleRushSkip() {
  if (fastSkipping) return;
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
  // コンプリート：実機と同じく営業日が変わったら最低点を取り直す（前日分は通算しない）
  Complete.reset();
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
  Complete.reset();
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
  game.hitHistory      = [];
  game.lastAnyHitTotal = 0;
  game.slump = [{ x: 0, y: 0 }];
  game.log             = [];
  render();
}

// ---- 状態セット & レンダリング ----

function setState(state) {
  game.state = state;
  render();
}

// ---- 差玉推移グラフ ----
// 差玉 = 持ち玉 − 投資玉（1000円=250玉）。横軸は通常時の総回転数
function currentDiffBalls() {
  return Math.round(game.mochiDama - game.toushi / 4);
}
function recordSlump() {
  if (!game.slump) game.slump = [{ x: 0, y: 0 }];
  const y = currentDiffBalls();
  const pts = game.slump;
  const last = pts[pts.length - 1];
  if (last.x === game.totalSpins && last.y === y) return;
  pts.push({ x: game.totalSpins, y });
  if (pts.length > 40000) game.slump = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
}
function slumpNiceStep(range) {
  const raw = range / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}
function renderSlumpGraph() {
  const el = document.getElementById('slump-svg');
  if (!el) return;
  recordSlump();
  const pts = game.slump;
  const W = 360, H = 170, L = 46, R = 8, T = 10, B = 22;
  const maxX = Math.max(100, pts[pts.length - 1].x);
  let minY = 0, maxY = 0;
  pts.forEach((p) => { if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y; });
  if (maxY - minY < 1000) { maxY += 500; minY -= 500; }
  const step = slumpNiceStep(maxY - minY);
  minY = Math.floor(minY / step) * step;
  maxY = Math.ceil(maxY / step) * step;
  const sx = (x) => L + (x / maxX) * (W - L - R);
  const sy = (y) => T + (1 - (y - minY) / (maxY - minY)) * (H - T - B);
  let grid = '';
  for (let v = minY; v <= maxY + 1e-9; v += step) {
    const y = sy(v).toFixed(1);
    grid += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="${v === 0 ? 'sl-zero' : 'sl-grid'}"/>`;
    grid += `<text x="${L - 4}" y="${(+y + 3).toFixed(1)}" class="sl-ylab">${v.toLocaleString()}</text>`;
  }
  const xStep = slumpNiceStep(maxX);
  for (let v = 0; v <= maxX + 1e-9; v += xStep) {
    const anchor = sx(v) > W - R - 16 ? ' style="text-anchor:end"' : '';
    grid += `<text x="${sx(v).toFixed(1)}" y="${H - 6}" class="sl-xlab"${anchor}>${v.toLocaleString()}</text>`;
  }
  const maxPts = (W - L - R) * 2;
  const stride = Math.max(1, Math.floor(pts.length / maxPts));
  const line = pts.filter((_, i) => i % stride === 0 || i === pts.length - 1)
    .map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  const cur = pts[pts.length - 1];
  const cls = cur.y >= 0 ? 'plus' : 'minus';
  // 0より上はプラス色、下はマイナス色で塗り分ける
  const zeroOff = Math.min(1, Math.max(0, (sy(0) - T) / (H - T - B))).toFixed(4);
  el.innerHTML = `<defs><linearGradient id="sl-grad" gradientUnits="userSpaceOnUse" x1="0" y1="${T}" x2="0" y2="${H - B}">
      <stop offset="${zeroOff}" stop-color="#2e9e5e"/><stop offset="${zeroOff}" stop-color="#d64545"/>
    </linearGradient></defs>
    ${grid}
    <polyline points="${line}" class="sl-line" stroke="url(#sl-grad)"/>
    <circle cx="${sx(cur.x).toFixed(1)}" cy="${sy(cur.y).toFixed(1)}" r="3" class="sl-dot ${cls}"/>`;
  document.getElementById('slump-now').innerHTML =
    `現在 <b class="${cls}">${cur.y >= 0 ? '+' : ''}${cur.y.toLocaleString()}玉</b>（${game.totalSpins.toLocaleString()}回転）`;
}

function render() {
  renderHeader();
  renderModeBadge();
  renderMainScreen();
  renderRushStats();
  renderHitGraph();
  renderSlumpGraph();
  Complete.update();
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

// ---- 理論出玉率（＝千円あたり回転数 ÷ ボーダー）----
// 等価・実質出玉ベース。100%を超えれば理論上プラス、下回れば理論上マイナス
const BORDER_SPIN_RATE = 16.7;
function theoryRateHtml(rate = game.spinRate) {
  const pct = rate / BORDER_SPIN_RATE * 100;
  const cls = pct >= 100 ? 'plus' : 'minus';
  return `<p class="theory-rate">理論出玉率 <b class="${cls}">約${pct.toFixed(1)}%</b><span>（ボーダー 約${BORDER_SPIN_RATE.toFixed(1)}回転）</span></p>`;
}

function spinRateOptionsHtml() {
  return SPIN_RATE_OPTIONS.map(rate =>
    `<option value="${rate}" ${rate === game.spinRate ? 'selected' : ''}>${rate}回転</option>`
  ).join('');
}

function tenThousandYenSpins() {
  return game.spinRate * 10;
}

function buildScreen(state) {
  switch (state) {

    case 'normal_idle':
      return `<div class="screen">
        <button class="btn-start" onclick="handleStart()">START</button>
        <p class="prob-hint">図柄揃い確率 1/${(1 / P_ZUGAR).toFixed(1)}</p>
        <div class="spin-rate-block">
          <span class="spin-rate-label">1000円あたりの回転数</span>
          <select class="spin-rate-select" onchange="handleSpinRateChange(this.value)">
            ${spinRateOptionsHtml()}
          </select>
        </div>
        ${theoryRateHtml()}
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
        // displayPercent(51.6/48.3)は実機公表値＝初当たり全体(1/349.9)に対する割合なので、
        // 図柄揃い単体(1/399.9)ベースの内訳%に直すため、図柄揃い内の合計に対する比率に正規化する。
        const zugarDisplayTotal = ZUGAR_TYPE_ORDER.reduce((sum, k) => sum + ZUGAR_TYPES[k].displayPercent, 0);
        const zugarPercent = (ZUGAR_TYPES[p.typeKey].displayPercent / zugarDisplayTotal * 100).toFixed(1);
        return `<div class="screen">
          <p class="result-main win">図柄揃い！</p>
          <p class="result-sub">${p.spinsThisHit}回転で当選</p>
          <p class="prob-hint">当選確率 1/${(1 / P_ZUGAR).toFixed(1)}の${zugarPercent}%</p>
          <div class="vibun-box ${p.entersRush ? 'rush-box' : 'normal-box'}">
            <p class="bonus-main ${p.entersRush ? 'premium' : 'standard'}">${titleMap[p.typeKey]}</p>
            <p class="bonus-sub">＋${p.balls.toLocaleString()}球獲得</p>
            ${p.entersRush ? '<p class="rush-announce">🔥 CLIMAX突入！</p>' : ''}
          </div>
          <button class="btn-action" onclick="handleHitContinue()">▶ ${p.entersRush ? 'CLIMAXへ' : '通常へ'}</button>
        </div>`;
      }
      const chargeProbHint = `当選確率 1/${(1 / P_CHARGE).toFixed(1)}`;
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
        <p class="rush-sub">ST残り <span id="st-remaining-num">${game.rush.stRemaining}</span> 回</p>
        <div class="rush-spin-btns grid4">
          <button class="btn-rush-spin" onclick="handleRushSpin()">1回転</button>
          <button class="btn-rush-spin skip" ${game.rush.stRemaining <= 10 ? 'disabled' : 'onclick="handleRushFast()"'}>高速消化</button>
          <button class="btn-rush-spin" onclick="handleRushSpin10()">10回転</button>
          <button class="btn-rush-spin skip" onclick="handleRushSkip()">スキップ</button>
        </div>
        <p class="prob-hint">当選確率 1/95.6（継続率 約${(RUSH_CONTINUE_RATE * 100).toFixed(1)}%）</p>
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

// ---- 高速消化：1回ずつ自動で高速消化（STの最初から残り10回までがちょうど3秒の速さ）----
// 残り回数は1回ずつ減っていく見た目。途中で当たれば当たり画面へ
const FAST_SKIP_STOP_AT = 10;
const FAST_SKIP_FULL_MS = 3000;
let fastSkipping = false;
// o = { remaining: () => 残り回数, stMax: ST回数, spin: () => 画面が変わったら true, toIdle: () => void,
//       stopAt: 止める残り回数（null なら止めない。既定 10）, spinMs: 1回あたりのミリ秒（省略時は stMax から計算） }
function runFastSkip(o) {
  const stopAt = o.stopAt === undefined ? FAST_SKIP_STOP_AT : o.stopAt;
  if (fastSkipping || (stopAt !== null && o.remaining() <= stopAt)) return;
  fastSkipping = true;
  const spinMs = o.spinMs || FAST_SKIP_FULL_MS / (o.stMax - (stopAt || 0));
  const screen = document.querySelector('#main-screen .screen');
  if (screen) screen.classList.add('fast-skipping');
  document.querySelectorAll('#main-screen button').forEach((b) => { b.disabled = true; });
  const numEl = document.getElementById('st-remaining-num');
  const start = performance.now();
  let done = 0;
  const tick = (now) => {
    const due = Math.floor((now - start) / spinMs) + 1;
    while (done < due) {
      done++;
      if (o.spin()) { fastSkipping = false; return; }
      if (numEl) numEl.textContent = o.remaining();
      if (stopAt !== null && o.remaining() <= stopAt) { fastSkipping = false; o.toIdle(); return; }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// コンプリート機能：差玉（実質）= 持ち玉 − 投資した玉（日またぎで最低点をリセット）
Complete.setup({
  getDiff: () => game.mochiDama - game.toushi / 4,
  onResult: () => handleTaiten(),
  adjust: n => { game.mochiDama -= n; render(); },
  onRestart: () => resetGame(),
});
