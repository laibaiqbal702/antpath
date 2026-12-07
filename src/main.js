// main.js — game loop, rendering, mouse tools, controls, stats, chart and sound hooks.
// Classic script (no modules) so index.html also works when opened straight from disk.
(function () {
'use strict';
window.AntPath = window.AntPath || {};
const { World, GW, GH } = window.AntPath;
const { Colony, RETURN } = window.AntPath;
const { SoundEngine } = window.AntPath;
const { PRESETS, PRESET_ORDER } = window.AntPath;
const { shortestPaths, polylineLength, smoothPath } = window.AntPath;

const CELL = 4;
const $ = (id) => document.getElementById(id);

// ---------------- state ----------------
const world = new World(GW, GH);
const colony = new Colony(world);
const sound = new SoundEngine();

const params = {
  ants: 400,
  evap: 0,
  explore: 0.22,
  speed: 2,
  diffuse: true,
  brush: 4,
};
const view = { food: true, home: true, route: true, truth: true };

let tick = 0;
let running = false;
let started = false;
let tool = 'wall';
let presetKey = 'open';

let optimal = new Map();          // foodId -> { length, points } (true shortest path)
let pathsDirty = true;
let lastPathCalc = 0;

const recent = new Map();         // foodId -> [{ len, points, tick }]
let delivered = 0;
let order = 0;                    // 0..1 "harmony": how efficient trips are vs. the ideal
let effEMA = 0;
let tension = 0;                  // 0..1, raised when the best path is blocked
let preBlockRate = 0;
let blockTick = -1e9;
let rateEMA = 0;                  // deliveries per tick (smoothed)
let chimeAcc = 0;
let deliveriesThisFrame = 0;

const deliveryTicks = [];         // ticks of recent deliveries (for per-minute rate)
const chart = { bucketTicks: 180, buckets: [], cur: { sum: 0, n: 0, start: 0 } };

// expose for debugging / automated checks
window.antpath = { world, colony, sound, get tick() { return tick; }, get order() { return order; }, get tension() { return tension; },
  get delivered() { return delivered; }, chart, recent, get optimal() { return optimal; }, routeStatus: () => routeStatus(),
  step(n) { for (let i = 0; i < n; i++) simStep(); if (pathsDirty) recomputePaths(); }, loadPreset: (k) => loadPreset(k), blockBestPath: () => blockBestPath() };

// ---------------- canvases ----------------
const canvas = $('sim');
const ctx = canvas.getContext('2d');
const pherCanvas = document.createElement('canvas');
pherCanvas.width = GW; pherCanvas.height = GH;
const pctx = pherCanvas.getContext('2d');
const pherImg = pctx.createImageData(GW, GH);
const wallCanvas = document.createElement('canvas');
wallCanvas.width = GW; wallCanvas.height = GH;
const wctx = wallCanvas.getContext('2d');
let drawnWallVersion = -1;
const chartCanvas = $('chart');
const cctx = chartCanvas.getContext('2d');

// ---------------- simulation ----------------
function evapRate(v) { return 0.0004 * Math.pow(70, v / 100); }   // slider 0..100 → per-tick decay

function onDeliver(trip, foodId, path) {
  delivered++;
  deliveriesThisFrame++;
  deliveryTicks.push(tick);
  const f = world.foods.find((q) => q.id === foodId);
  if (f) f.delivered++;
  chart.cur.sum += trip; chart.cur.n++;

  const opt = optimal.get(foodId);
  if (opt) {
    const ideal = (2 * opt.length) / colony.speed;
    const eff = Math.min(1, ideal / trip);
    effEMA += (eff - effEMA) * 0.04;
  }
  if (path && path.length >= 4 && !routeHitsWalls(path)) {
    const sm = smoothPath(path, 3);
    const len = polylineLength(sm);
    let list = recent.get(foodId);
    if (!list) recent.set(foodId, (list = []));
    list.push({ len, points: sm, tick });
    if (list.length > 40) list.shift();
  }
  // chimes: one per delivery for a small colony, thinned out for a big one,
  // so the rhythm follows efficiency rather than raw ant count
  chimeAcc += Math.min(1, 160 / colony.count);
}

function simStep() {
  colony.step(tick, params, onDeliver);
  world.evaporate(params.evap);
  if (params.diffuse && (tick & 1) === 0) world.diffuse(0.12);
  tick++;
  if (tick % chart.bucketTicks === 0) closeBucket();
}

function closeBucket() {
  const c = chart.cur;
  chart.buckets.push({ t: tick, avg: c.n ? c.sum / c.n : null, n: c.n });
  if (chart.buckets.length > 160) chart.buckets.shift();
  chart.cur = { sum: 0, n: 0, start: tick };
}

function recomputePaths() {
  optimal = shortestPaths(world);
  // drop remembered ant routes that now cross a wall
  for (const [fid, list] of recent) {
    if (!world.foods.find((f) => f.id === fid)) { recent.delete(fid); continue; }
    recent.set(fid, list.filter((r) => !routeHitsWalls(r.points)));
  }
  pathsDirty = false;
}

function routeHitsWalls(p) {
  for (let k = 0; k < p.length; k += 2) if (world.isWall(p[k], p[k + 1])) return true;
  return false;
}

// the colony's current route for a food: a good-but-typical recent trip (25th percentile)
function antRoute(fid) {
  const list = recent.get(fid);
  if (!list || list.length < 3) return null;
  const fresh = list.filter((r) => tick - r.tick < 2400 && (tension < 0.3 || r.tick > blockTick));
  if (fresh.length < 3) return null;
  const sorted = [...fresh].sort((a, b) => a.len - b.len);
  return sorted[Math.floor((sorted.length - 1) * 0.25)];
}

function mainFood() {
  // the food the colony is using most right now
  let best = null, bestN = -1;
  for (const f of world.foods) {
    const list = recent.get(f.id);
    const n = list ? list.filter((r) => tick - r.tick < 2400).length : 0;
    if (n > bestN) { bestN = n; best = f; }
  }
  return best;
}

function routeStatus() {
  const f = mainFood();
  if (!f) return { food: null };
  const opt = optimal.get(f.id);
  const r = antRoute(f.id);
  return { food: f, opt, route: r, ratio: r && opt ? r.len / opt.length : null };
}

// ---------------- blocking ----------------
function triggerBlocked() {
  tension = 1;
  preBlockRate = Math.max(rateEMA, 1e-4);
  blockTick = tick;
  sound.blocked();
}

function blockBestPath() {
  const st = routeStatus();
  const pts = st.route ? st.route.points : st.opt ? st.opt.points : null;
  if (!pts) return;
  const m = Math.floor(pts.length / 4) * 2; // middle point
  world.paintWalls(pts[m], pts[m + 1], 9, 1);
  sound.thud();
  pathsDirty = true;
  triggerBlocked();
}

function strokeBlocksRoute(cells) {
  if (!cells.length) return false;
  const set = new Set(cells);
  for (const f of world.foods) {
    const r = antRoute(f.id);
    if (!r) continue;
    const p = r.points;
    for (let k = 0; k < p.length - 2; k += 2) {
      const steps = Math.ceil(Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]));
      for (let s = 0; s <= steps; s++) {
        const x = p[k] + ((p[k + 2] - p[k]) * s) / Math.max(1, steps);
        const y = p[k + 1] + ((p[k + 3] - p[k + 1]) * s) / Math.max(1, steps);
        if (set.has(world.idx(x, y))) return true;
      }
    }
  }
  return false;
}

// ---------------- rendering ----------------
function drawWalls() {
  const img = wctx.createImageData(GW, GH);
  const d = img.data, W = world.walls;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x;
    if (!W[i]) continue;
    const edge = (x > 0 && !W[i - 1]) || (x < GW - 1 && !W[i + 1]) || (y > 0 && !W[i - GW]) || (y < GH - 1 && !W[i + GW]);
    const o = i * 4;
    if (edge) { d[o] = 74; d[o + 1] = 88; d[o + 2] = 120; }
    else { d[o] = 30; d[o + 1] = 36; d[o + 2] = 52; }
    d[o + 3] = 255;
  }
  wctx.putImageData(img, 0, 0);
  drawnWallVersion = world.wallVersion;
}

function drawPheromone() {
  const d = pherImg.data, F = world.toFood, H = world.toHome;
  const sf = view.food ? 1 : 0, sh = view.home ? 1 : 0;
  for (let i = 0, o = 0; i < F.length; i++, o += 4) {
    const f = sf * (1 - Math.exp(-F[i] * 0.07));
    const h = sh * (1 - Math.exp(-H[i] * 0.12)) * 0.6;
    d[o] = Math.min(255, f * 255 + h * 30 * (1 - f));
    d[o + 1] = Math.min(255, f * 150 + h * 140 * (1 - f));
    d[o + 2] = Math.min(255, f * 30 + h * 255 * (1 - f));
    d[o + 3] = Math.min(255, Math.max(f, h) * 255);
  }
  pctx.putImageData(pherImg, 0, 0);
}

function render() {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // pheromone glow: one blurred pass + one sharp pass, added together
  drawPheromone();
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  ctx.filter = 'blur(5px)';
  ctx.globalAlpha = 0.7;
  ctx.drawImage(pherCanvas, 0, 0, canvas.width, canvas.height);
  ctx.filter = 'none';
  ctx.globalAlpha = 0.75;
  ctx.drawImage(pherCanvas, 0, 0, canvas.width, canvas.height);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  if (drawnWallVersion !== world.wallVersion) drawWalls();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(wallCanvas, 0, 0, canvas.width, canvas.height);

  // routes
  for (const f of world.foods) {
    const opt = optimal.get(f.id);
    if (view.truth && opt) drawPolyline(opt.points, 'rgba(255,255,255,0.75)', 1.6, [7, 6]);
    const r = view.route ? antRoute(f.id) : null;
    if (r) {
      ctx.shadowColor = '#ffd27a'; ctx.shadowBlur = 10;
      drawPolyline(r.points, 'rgba(255,241,201,0.95)', 2.6, []);
      ctx.shadowBlur = 0;
    }
  }

  // nest
  const n = world.nest;
  drawBlob(n.x, n.y, n.r, '#a05cff', '#5a2ea8', 'NEST');
  for (const f of world.foods) drawBlob(f.x, f.y, f.r, '#5dffa0', '#1f8f52', 'FOOD');

  // ants
  const X = colony.x, Y = colony.y, S = colony.state, N = colony.count;
  const sz = N > 1000 ? 1.6 : 2.2, hs = sz / 2;
  ctx.fillStyle = 'rgba(220,230,255,0.85)';
  ctx.beginPath();
  for (let i = 0; i < N; i++) if (S[i] !== RETURN) ctx.rect(X[i] * CELL - hs, Y[i] * CELL - hs, sz, sz);
  ctx.fill();
  ctx.fillStyle = '#ffc95c';
  ctx.beginPath();
  for (let i = 0; i < N; i++) if (S[i] === RETURN) ctx.rect(X[i] * CELL - hs - 0.3, Y[i] * CELL - hs - 0.3, sz + 0.6, sz + 0.6);
  ctx.fill();

  // brush preview
  if (pointer.inside && !drag && (tool === 'wall' || tool === 'erase' || tool === 'block')) {
    const r = (tool === 'block' ? 7 : params.brush) * CELL;
    ctx.strokeStyle = tool === 'erase' ? 'rgba(120,200,255,.6)' : tool === 'block' ? 'rgba(255,93,108,.7)' : 'rgba(255,255,255,.45)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(pointer.gx * CELL, pointer.gy * CELL, r, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawPolyline(p, color, width, dash) {
  if (!p || p.length < 4) return;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(p[0] * CELL, p[1] * CELL);
  for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k] * CELL, p[k + 1] * CELL);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawBlob(x, y, r, c1, c2, label) {
  const px = x * CELL, py = y * CELL, pr = r * CELL;
  const g = ctx.createRadialGradient(px, py, pr * 0.2, px, py, pr * 1.8);
  g.addColorStop(0, c1 + 'aa'); g.addColorStop(1, c1 + '00');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(px, py, pr * 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = c2; ctx.strokeStyle = c1; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, px, py);
}

function drawChart() {
  const W = chartCanvas.width, H = chartCanvas.height;
  const padL = 44, padR = 12, padT = 12, padB = 24;
  cctx.clearRect(0, 0, W, H);
  const pts = chart.buckets.filter((b) => b.avg != null);
  const st = routeStatus();
  const ideal = st.opt ? (2 * st.opt.length) / colony.speed : null;
  let maxY = ideal ? ideal * 2 : 600;
  for (const b of pts) maxY = Math.max(maxY, b.avg);
  maxY = niceCeil(maxY / 60) * 60;

  // grid
  cctx.strokeStyle = '#1d2433'; cctx.lineWidth = 1;
  cctx.fillStyle = '#6c7489'; cctx.font = '11px system-ui, sans-serif'; cctx.textAlign = 'right'; cctx.textBaseline = 'middle';
  for (let k = 0; k <= 4; k++) {
    const y = padT + ((H - padT - padB) * k) / 4;
    cctx.beginPath(); cctx.moveTo(padL, y); cctx.lineTo(W - padR, y); cctx.stroke();
    cctx.fillText(((maxY / 60) * (1 - k / 4)).toFixed(0) + 's', padL - 6, y);
  }
  const N = 160;
  const xOf = (i) => padL + ((W - padL - padR) * i) / (N - 1);
  const yOf = (v) => padT + (H - padT - padB) * (1 - v / maxY);

  if (ideal) {
    cctx.strokeStyle = 'rgba(255,255,255,.5)'; cctx.setLineDash([6, 5]);
    cctx.beginPath(); cctx.moveTo(padL, yOf(ideal)); cctx.lineTo(W - padR, yOf(ideal)); cctx.stroke();
    cctx.setLineDash([]);
    cctx.fillStyle = 'rgba(255,255,255,.6)'; cctx.textAlign = 'left';
    cctx.fillText('best possible', padL + 6, yOf(ideal) - 9);
  }

  const off = N - chart.buckets.length;
  cctx.beginPath();
  let started = false;
  chart.buckets.forEach((b, i) => {
    if (b.avg == null) return;
    const x = xOf(i + off), y = yOf(b.avg);
    if (!started) { cctx.moveTo(x, y); started = true; } else cctx.lineTo(x, y);
  });
  if (started) {
    cctx.strokeStyle = '#ffb547'; cctx.lineWidth = 2.2; cctx.shadowColor = '#ffb547'; cctx.shadowBlur = 8;
    cctx.stroke(); cctx.shadowBlur = 0;
  } else {
    cctx.fillStyle = '#6c7489'; cctx.textAlign = 'center';
    cctx.fillText('Waiting for the first ant to bring food home…', W / 2, padT + (H - padT - padB) * 0.3);
  }
  cctx.fillStyle = '#6c7489'; cctx.textAlign = 'left'; cctx.textBaseline = 'alphabetic';
  cctx.fillText('older', padL, H - 6); cctx.textAlign = 'right'; cctx.fillText('now', W - padR, H - 6);
}

function niceCeil(v) {
  const steps = [4, 8, 12, 16, 20, 24, 32, 40, 60, 80, 100, 120, 160, 200, 300, 400];
  for (const s of steps) if (v <= s) return s;
  return Math.ceil(v / 100) * 100;
}

// ---------------- status / stats (10x per second) ----------------
const statusEl = $('status'), statusText = $('statusText'), routeInfo = $('routeInfo');
let lastHud = 0;
let lastHudTick = 0;

function updateHud(now) {
  const dtTicks = tick - lastHudTick;
  lastHudTick = tick;

  // delivery rate per tick (smoothed), used for tension recovery
  while (deliveryTicks.length && tick - deliveryTicks[0] > 3600) deliveryTicks.shift();
  const recentWindow = Math.min(tick, 600);
  const rate = recentWindow > 0 ? deliveryTicks.filter((t) => tick - t <= 600).length / recentWindow : 0;
  if (dtTicks > 0) rateEMA += (rate - rateEMA) * 0.2;

  // nothing delivered for a while → harmony drains
  const sinceLast = deliveryTicks.length ? tick - deliveryTicks[deliveryTicks.length - 1] : tick;
  if (sinceLast > 400 && dtTicks > 0) effEMA *= 0.97;

  const st = routeStatus();
  const routeGood = st.ratio != null && st.ratio <= 1.2 ? 1 : st.ratio != null ? Math.max(0, 1 - (st.ratio - 1.2) * 1.5) : 0;
  const target = clamp((effEMA - 0.15) / 0.45) * 0.7 + routeGood * 0.3;
  order += (target - order) * (dtTicks > 0 ? 0.08 : 0);

  // tension resolves gradually as deliveries come back to their pre-block rate
  if (tension > 0 && dtTicks > 0) {
    const since = tick - blockTick;
    if (since > 300) {
      const win = Math.min(600, since);
      const n = deliveryTicks.filter((t) => t > tick - win).length;
      const rec = clamp(n / win / preBlockRate);
      const routeOk = st.ratio != null && st.ratio < 1.35 ? 1 : 0.25;
      tension = Math.max(0, tension - (0.0015 + 0.012 * rec * rec * routeOk) * (dtTicks / 12));
    }
  }

  sound.update({ activity: running ? clamp(0.35 + rateEMA * 60) * Math.min(1, colony.count / 300 + 0.4) : 0, order, tension, running });

  // status pill
  let cls, txt;
  if (!started) { cls = 'exploring'; txt = 'Press Start'; }
  else if (tension > 0.3) { cls = 'blocked'; txt = 'Path blocked: the colony is re-routing…'; }
  else if (!delivered || !st.route) { cls = 'exploring'; txt = delivered ? 'Food found! Trails are forming…' : 'Exploring: no food found yet'; }
  else if (st.ratio <= 1.2 && order > 0.5) { cls = 'found'; txt = 'Shortest path found'; }
  else { cls = 'forming'; txt = 'Trail forming: still improving'; }
  if (!running && started) txt += ' (paused)';
  statusEl.className = 'status ' + cls;
  statusText.textContent = txt;

  if (st.ratio != null) {
    const pct = Math.max(0, Math.round((st.ratio - 1) * 100));
    routeInfo.innerHTML = `Ant route is <b>${pct <= 2 ? 'as short as' : pct + '% longer than'}</b> the true shortest path`;
  } else if (st.food && !st.opt) routeInfo.textContent = 'This food cannot be reached from the nest';
  else routeInfo.textContent = '';

  $('stDelivered').textContent = delivered.toLocaleString();
  const perMin = Math.round(deliveryTicks.length * (3600 / Math.max(1, Math.min(tick, 3600))));
  $('stRate').textContent = perMin.toLocaleString();
  $('stCarry').textContent = colony.counts().returning.toLocaleString();
  $('stOrder').textContent = Math.round(order * 100) + '%';

  if (PRESETS[presetKey].experiment) updateExperiment();
  drawChart();
}

function updateExperiment() {
  const fn = PRESETS[presetKey].branchOf;
  let s = 0, l = 0;
  for (let i = 0; i < colony.count; i++) {
    const b = fn(colony.x[i], colony.y[i]);
    if (b === 1) s++; else if (b === 2) l++;
  }
  const tot = s + l;
  const ps = tot ? Math.round((s / tot) * 100) : 50;
  $('expShort').style.width = ps + '%';
  $('expLong').style.width = 100 - ps + '%';
  $('expShort').textContent = `short ${ps}%`;
  $('expLong').textContent = `long ${100 - ps}%`;
  $('expNote').textContent = !delivered
    ? 'At first ants split between both branches at random.'
    : ps >= 75
      ? 'The colony has chosen the short branch. Ants on it come back sooner, so its trail is refreshed more often.'
      : 'Ants that took the short branch return first, so that trail gets stronger sooner…';
}

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ---------------- main loop ----------------
let lastFrame = performance.now();
function frame(now) {
  deliveriesThisFrame = 0;
  if (running) {
    const steps = params.speed;
    for (let s = 0; s < steps; s++) simStep();
  }
  if (pathsDirty && now - lastPathCalc > 120) { recomputePaths(); lastPathCalc = now; }

  // chimes (at most a few per frame; the accumulator carries the rest)
  if (running && chimeAcc >= 1) {
    chimeAcc -= 1;
    if (chimeAcc > 4) chimeAcc = 4;
    sound.chime(order);
  }

  render();
  if (now - lastHud > 100) { updateHud(now); lastHud = now; }
  lastFrame = now;
  requestAnimationFrame(frame);
}

// ---------------- controls ----------------
function start() {
  sound.init();
  started = true;
  running = true;
  $('overlay').classList.add('gone');
  syncPlay();
}

function togglePlay() {
  if (!started) return start();
  running = !running;
  syncPlay();
}

function syncPlay() { $('btnPlay').textContent = running ? 'Pause' : started ? 'Resume' : 'Start'; }

function resetColony() {
  tick = 0;
  world.clearPheromone();
  colony.reset(params.ants, 0);
  recent.clear();
  delivered = 0; order = 0; effEMA = 0; tension = 0; rateEMA = 0; chimeAcc = 0;
  deliveryTicks.length = 0;
  chart.buckets.length = 0; chart.cur = { sum: 0, n: 0, start: 0 };
  lastHudTick = 0;
  for (const f of world.foods) f.delivered = 0;
  pathsDirty = true;
}

function loadPreset(key) {
  presetKey = key;
  PRESETS[key].build(world);
  resetColony();
  document.querySelectorAll('#presets button').forEach((b) => b.classList.toggle('active', b.dataset.key === key));
  $('presetBlurb').textContent = PRESETS[key].blurb;
  $('experiment').classList.toggle('hidden', !PRESETS[key].experiment);
  // slow the classic experiment down so the switch-over is easy to watch
  const sp = $('speed');
  if (PRESETS[key].experiment) { sp.value = 1; sp.dispatchEvent(new Event('input')); }
  const ev = $('evap');
  ev.value = PRESETS[key].evap ?? 35; ev.dispatchEvent(new Event('input'));
}

function bindSlider(id, fmt, onChange) {
  const el = $(id), out = $(id + 'Val');
  const apply = () => { const v = +el.value; onChange(v); if (out) out.textContent = fmt(v); };
  el.addEventListener('input', apply);
  apply();
}

bindSlider('ants', (v) => v, (v) => { params.ants = v; colony.setCount(v, tick); });
bindSlider('evap', (v) => (v < 25 ? 'slow' : v < 60 ? 'medium' : 'fast'), (v) => { params.evap = evapRate(v); });
bindSlider('explore', (v) => (v < 15 ? 'low' : v < 45 ? 'medium' : 'high'), (v) => { params.explore = v / 100; });
bindSlider('speed', (v) => v + 'x', (v) => { params.speed = v; });
bindSlider('brush', (v) => v, (v) => { params.brush = v; });
$('volume').addEventListener('input', (e) => sound.setVolume(+e.target.value / 100));

$('btnStart').addEventListener('click', start);
$('btnPlay').addEventListener('click', togglePlay);
$('btnReset').addEventListener('click', resetColony);
$('btnMute').addEventListener('click', toggleMute);
$('btnBlock').addEventListener('click', blockBestPath);
$('btnClearWalls').addEventListener('click', () => { world.clearWalls(); pathsDirty = true; });

function toggleMute() {
  sound.setMuted(!sound.muted);
  $('btnMute').textContent = sound.muted ? '🔇' : '🔊';
}

for (const [id, key] of [['showFood', 'food'], ['showHome', 'home'], ['showRoute', 'route'], ['showTrue', 'truth']])
  $(id).addEventListener('change', (e) => { view[key] = e.target.checked; });
$('diffuse').addEventListener('change', (e) => { params.diffuse = e.target.checked; });

document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
function setTool(t) {
  tool = t;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
}

const presetBox = $('presets');
for (const key of PRESET_ORDER) {
  const b = document.createElement('button');
  b.textContent = (PRESETS[key].experiment ? '🤯 ' : '') + PRESETS[key].name;
  b.dataset.key = key;
  if (PRESETS[key].experiment) b.className = 'exp';
  b.addEventListener('click', () => loadPreset(key));
  presetBox.appendChild(b);
}

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'r') resetColony();
  else if (k === 'm') toggleMute();
  else if (k === 'w') setTool('wall');
  else if (k === 'e') setTool('erase');
  else if (k === 'f') setTool('food');
  else if (k === 'b') setTool('block');
});

// ---------------- mouse / touch ----------------
const pointer = { gx: 0, gy: 0, inside: false };
let drag = null;          // { obj }
let painting = null;      // { val, last, cells }

function toGrid(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * GW, y: ((e.clientY - r.top) / r.height) * GH };
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  const g = toGrid(e);
  canvas.setPointerCapture(e.pointerId);
  const food = world.foodAt(g.x, g.y, 2);
  if (e.button === 2) {
    if (food) { world.removeFood(food); recent.delete(food.id); pathsDirty = true; return; }
    painting = { val: 0, last: g };
    world.paintWalls(g.x, g.y, params.brush, 0); pathsDirty = true;
    return;
  }
  if (world.inNest(g.x, g.y, 2)) { drag = { obj: world.nest, isNest: true }; return; }
  if (food) { drag = { obj: food }; return; }

  if (tool === 'wall' || tool === 'erase') {
    const val = tool === 'wall' ? 1 : 0;
    painting = { val, last: g };
    const c = world.paintWalls(g.x, g.y, params.brush, val);
    if (val && c.length) { sound.thud(); if (started && strokeBlocksRoute(c)) triggerBlocked(); }
    pathsDirty = true;
  } else if (tool === 'food') {
    if (world.foods.length < 8) { world.addFood(g.x, g.y); pathsDirty = true; }
  } else if (tool === 'block') {
    const c = world.paintWalls(g.x, g.y, 7, 1);
    if (c.length) { sound.thud(); pathsDirty = true; if (started) triggerBlocked(); }
  }
});

canvas.addEventListener('pointermove', (e) => {
  const g = toGrid(e);
  pointer.gx = g.x; pointer.gy = g.y; pointer.inside = true;
  if (drag) {
    world.moveObject(drag.obj, g.x, g.y);
    pathsDirty = true;
    return;
  }
  if (painting) {
    const c = world.paintLine(painting.last.x, painting.last.y, g.x, g.y, params.brush, painting.val);
    if (painting.val && c.length) {
      sound.thud();
      if (started && tension < 0.9 && strokeBlocksRoute(c)) triggerBlocked();
    }
    painting.last = g;
    pathsDirty = true;
  }
  canvas.style.cursor = world.inNest(g.x, g.y, 2) || world.foodAt(g.x, g.y, 2) ? 'grab' : 'crosshair';
});

const endPointer = () => {
  if (drag) {
    // moved nest/food: old routes are meaningless now
    if (drag.isNest) recent.clear(); else recent.delete(drag.obj.id);
    drag = null; pathsDirty = true;
  }
  if (painting) {
    painting = null;
  }
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { pointer.inside = false; });

// ---------------- go ----------------
loadPreset('open');
syncPlay();
requestAnimationFrame(frame);

})();
