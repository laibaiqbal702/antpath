// pathfinding.js — the "true" shortest path, used to grade the colony.
// Dijkstra on the grid with 8-way moves (diagonals cost √2), starting from
// every cell inside the nest and ending at the edge of each food source.
// Classic script (no modules) so index.html also works when opened straight from disk.
(function () {
'use strict';
window.AntPath = window.AntPath || {};

const SQRT2 = Math.SQRT2;

function shortestPaths(world) {
  const { w, h, walls, nest } = world;
  const n = w * h;
  const dist = new Float32Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap = new MinHeap(n);

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (world.inNest(x + 0.5, y + 0.5) && !walls[y * w + x]) {
      const i = y * w + x;
      dist[i] = 0;
      heap.push(i, 0);
    }
  }

  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  const C = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];

  while (heap.size) {
    const [i, d] = heap.pop();
    if (d > dist[i]) continue;
    const x = i % w, y = (i / w) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX[k], ny = y + DY[k];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (walls[j]) continue;
      // no squeezing diagonally between two walls
      if (k >= 4 && (walls[y * w + nx] || walls[ny * w + x])) continue;
      const nd = d + C[k];
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; heap.push(j, nd); }
    }
  }

  // for each food: best cell on its edge, and the path back to the nest
  const result = new Map();
  for (const f of world.foods) {
    let best = -1, bestD = Infinity;
    const r = f.r;
    for (let y = Math.floor(f.y - r - 1); y <= Math.ceil(f.y + r + 1); y++) {
      for (let x = Math.floor(f.x - r - 1); x <= Math.ceil(f.x + r + 1); x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (!world.foodAt(x + 0.5, y + 0.5)) continue;
        const i = y * w + x;
        if (dist[i] < bestD) { bestD = dist[i]; best = i; }
      }
    }
    if (best < 0 || !isFinite(bestD)) { result.set(f.id, null); continue; }
    const pts = [];
    for (let c = best; c >= 0; c = prev[c]) pts.push((c % w) + 0.5, ((c / w) | 0) + 0.5);
    result.set(f.id, { length: bestD, points: pts });
  }
  return result;
}

function polylineLength(p) {
  let L = 0;
  for (let k = 2; k < p.length; k += 2) L += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  return L;
}

// moving-average smoothing so an ant's wobble doesn't count as extra distance
function smoothPath(p, win = 3) {
  const m = p.length / 2, out = [];
  for (let k = 0; k < m; k++) {
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(0, k - win); j <= Math.min(m - 1, k + win); j++) { sx += p[2 * j]; sy += p[2 * j + 1]; c++; }
    out.push(sx / c, sy / c);
  }
  if (m > 1) { out[0] = p[0]; out[1] = p[1]; out[2 * m - 2] = p[2 * m - 2]; out[2 * m - 1] = p[2 * m - 1]; }
  return out;
}

class MinHeap {
  constructor(cap) { this.ids = new Int32Array(cap * 4 + 16); this.keys = new Float32Array(cap * 4 + 16); this.size = 0; }
  push(id, key) {
    if (this.size >= this.ids.length) this._grow();
    let i = this.size++;
    const ids = this.ids, keys = this.keys;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p]; i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop() {
    const ids = this.ids, keys = this.keys;
    const rid = ids[0], rk = keys[0];
    const lid = ids[--this.size], lk = keys[this.size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= lk) break;
      ids[i] = ids[c]; keys[i] = keys[c]; i = c;
    }
    ids[i] = lid; keys[i] = lk;
    return [rid, rk];
  }
  _grow() {
    const a = new Int32Array(this.ids.length * 2); a.set(this.ids); this.ids = a;
    const b = new Float32Array(this.keys.length * 2); b.set(this.keys); this.keys = b;
  }
}

  Object.assign(window.AntPath, { shortestPaths, polylineLength, smoothPath });
})();
