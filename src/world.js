// world.js — grid, walls, nest/food objects and the two pheromone maps.
// Pheromone is stored in Float32Arrays (one value per cell) for speed.
// Classic script (no modules) so index.html also works when opened straight from disk.
(function () {
'use strict';
window.AntPath = window.AntPath || {};

const GW = 200;          // grid width  (cells)
const GH = 130;          // grid height (cells)
const MAX_PHEROMONE = 60;

class World {
  constructor(w = GW, h = GH) {
    this.w = w;
    this.h = h;
    const n = w * h;
    this.walls = new Uint8Array(n);
    this.toFood = new Float32Array(n);   // laid by ants carrying food: "food is this way"
    this.toHome = new Float32Array(n);   // laid by searching ants: "nest is this way"
    this._tmp = new Float32Array(n);
    this.nest = { x: 25, y: 65, r: 6 };
    this.foods = [];
    this.version = 0;       // bumps whenever walls / nest / food change (triggers path recompute)
    this.wallVersion = 0;   // bumps when walls change (triggers wall layer redraw)
    this._nextFoodId = 0;
  }

  idx(x, y) { return (y | 0) * this.w + (x | 0); }

  isWall(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return true;
    return this.walls[(y | 0) * this.w + (x | 0)] === 1;
  }

  touch(walls = false) {
    this.version++;
    if (walls) this.wallVersion++;
  }

  // ---------- objects ----------
  addFood(x, y, r = 5) {
    const f = { id: this._nextFoodId++, x, y, r, delivered: 0 };
    this.foods.push(f);
    this.clearWallsAround(x, y, r + 1);
    this.touch(true);
    return f;
  }

  removeFood(f) {
    const i = this.foods.indexOf(f);
    if (i >= 0) { this.foods.splice(i, 1); this.touch(); }
  }

  foodAt(x, y, pad = 0) {
    for (const f of this.foods) {
      const dx = x - f.x, dy = y - f.y, rr = f.r + pad;
      if (dx * dx + dy * dy <= rr * rr) return f;
    }
    return null;
  }

  inNest(x, y, pad = 0) {
    const dx = x - this.nest.x, dy = y - this.nest.y, rr = this.nest.r + pad;
    return dx * dx + dy * dy <= rr * rr;
  }

  moveObject(obj, x, y) {
    obj.x = Math.max(obj.r + 1, Math.min(this.w - obj.r - 2, x));
    obj.y = Math.max(obj.r + 1, Math.min(this.h - obj.r - 2, y));
    this.clearWallsAround(obj.x, obj.y, obj.r + 1);
    this.touch(true);
  }

  // ---------- walls ----------
  _protected(x, y) {
    if (this.inNest(x + 0.5, y + 0.5, 1.5)) return true;
    for (const f of this.foods) {
      const dx = x + 0.5 - f.x, dy = y + 0.5 - f.y, rr = f.r + 1.5;
      if (dx * dx + dy * dy <= rr * rr) return true;
    }
    return false;
  }

  // paint (val=1) or erase (val=0) a disc of walls; returns list of newly walled cell indices
  paintWalls(cx, cy, r, val) {
    const changed = [];
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r * r) continue;
        const i = y * this.w + x;
        if (this.walls[i] === val) continue;
        if (val === 1 && this._protected(x, y)) continue;
        this.walls[i] = val;
        if (val === 1) { this.toFood[i] = 0; this.toHome[i] = 0; changed.push(i); }
        else changed.push(i);
      }
    }
    if (changed.length) this.touch(true);
    return changed;
  }

  paintLine(x0, y0, x1, y1, r, val) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(d / Math.max(1, r * 0.5)));
    let changed = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      changed = changed.concat(this.paintWalls(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, val));
    }
    return changed;
  }

  clearWallsAround(cx, cy, r) {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.h - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) this.walls[y * this.w + x] = 0;
    }
  }

  fillAll(val = 1) { this.walls.fill(val); this.touch(true); }
  clearWalls() { this.walls.fill(0); this.touch(true); }

  rect(x, y, w, h, val = 1) {
    for (let j = Math.max(0, y | 0); j < Math.min(this.h, (y + h) | 0); j++)
      for (let i = Math.max(0, x | 0); i < Math.min(this.w, (x + w) | 0); i++)
        this.walls[j * this.w + i] = val;
    this.touch(true);
  }

  // carve a thick corridor along a polyline (used by presets)
  corridor(points, thickness) {
    for (let k = 0; k < points.length - 1; k++) {
      const [ax, ay] = points[k], [bx, by] = points[k + 1];
      const d = Math.hypot(bx - ax, by - ay), steps = Math.ceil(d);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        this.clearWallsAround(ax + (bx - ax) * t, ay + (by - ay) * t, thickness / 2);
      }
    }
    this.touch(true);
  }

  // ---------- pheromone ----------
  clearPheromone() { this.toFood.fill(0); this.toHome.fill(0); }

  deposit(grid, x, y, amt) {
    const i = (y | 0) * this.w + (x | 0);
    const v = grid[i] + amt;
    grid[i] = v > MAX_PHEROMONE ? MAX_PHEROMONE : v;
  }

  sample(grid, x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    const i = (y | 0) * this.w + (x | 0);
    if (this.walls[i]) return -1;
    return grid[i];
  }

  evaporate(rate) {
    const k = 1 - rate, a = this.toFood, b = this.toHome;
    for (let i = 0; i < a.length; i++) {
      a[i] *= k; b[i] *= k;
      if (a[i] < 1e-3) a[i] = 0;
      if (b[i] < 1e-3) b[i] = 0;
    }
  }

  // light 4-neighbour blur so trails become smooth gradients
  diffuse(amount) {
    this._diffuseGrid(this.toFood, amount);
    this._diffuseGrid(this.toHome, amount);
  }

  _diffuseGrid(g, d) {
    const w = this.w, h = this.h, t = this._tmp, walls = this.walls;
    for (let y = 1; y < h - 1; y++) {
      let i = y * w + 1;
      for (let x = 1; x < w - 1; x++, i++) {
        if (walls[i]) { t[i] = 0; continue; }
        const avg = (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) * 0.25;
        t[i] = g[i] * (1 - d) + avg * d;
      }
    }
    for (let y = 1; y < h - 1; y++) {
      const s = y * w + 1, e = y * w + w - 1;
      g.set(t.subarray(s, e), s);
    }
  }
}

  Object.assign(window.AntPath, { GW, GH, MAX_PHEROMONE, World });
})();
