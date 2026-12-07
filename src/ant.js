// ant.js — ant behaviour. Ants are stored as a "structure of arrays"
// (typed arrays) so thousands of them stay cheap to update.
// Classic script (no modules) so index.html also works when opened straight from disk.
(function () {
'use strict';
window.AntPath = window.AntPath || {};

const SEARCH = 0;   // looking for food, lays "toward nest" trail
const RETURN = 1;   // carrying food home, lays stronger "food is this way" trail
const HOMING = 2;   // gave up searching, walks home to start again

const MAX_ANTS = 2000;

const SENSOR_ANGLE = 0.6;     // radians left/right of heading
const SENSOR_DIST = 4.5;      // cells ahead
const TURN = 0.38;            // how hard an ant turns toward a stronger sensor
const SPEED = 0.9;            // cells per tick
const SMELL_RANGE = 10;       // ants smell the nest / food directly within this range
const TRAIL_DECAY = 0.004;    // trail strength fades with time since leaving nest / food
const GIVE_UP = 2600;         // ticks before a searching ant heads home
const PATH_SAMPLE = 3;        // record return path every N ticks

class Colony {
  constructor(world) {
    this.world = world;
    this.x = new Float32Array(MAX_ANTS);
    this.y = new Float32Array(MAX_ANTS);
    this.a = new Float32Array(MAX_ANTS);
    this.state = new Uint8Array(MAX_ANTS);
    this.tLeft = new Int32Array(MAX_ANTS);   // tick the ant left the nest
    this.tPick = new Int32Array(MAX_ANTS);   // tick the ant picked up food
    this.food = new Int32Array(MAX_ANTS);    // id of food it carries
    this.paths = new Array(MAX_ANTS);
    this.count = 0;
    this.speed = SPEED;
  }

  spawn(i, tick) {
    const n = this.world.nest;
    const ang = Math.random() * Math.PI * 2;
    const r = Math.random() * n.r * 0.6;
    this.x[i] = n.x + Math.cos(ang) * r;
    this.y[i] = n.y + Math.sin(ang) * r;
    this.a[i] = Math.random() * Math.PI * 2;
    this.state[i] = SEARCH;
    this.tLeft[i] = tick;
    this.food[i] = -1;
    this.paths[i] = null;
  }

  reset(n, tick = 0) {
    this.count = 0;
    this.setCount(n, tick);
  }

  setCount(n, tick = 0) {
    n = Math.max(1, Math.min(MAX_ANTS, n | 0));
    for (let i = this.count; i < n; i++) this.spawn(i, tick);
    this.count = n;
  }

  counts() {
    let s = 0, r = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] === RETURN) r++; else s++;
    }
    return { searching: s, returning: r };
  }

  // one simulation tick for every ant
  step(tick, params, onDeliver) {
    const w = this.world, X = this.x, Y = this.y, A = this.a, S = this.state;
    const explore = params.explore;                  // 0..1
    const jitter = 0.08 + explore * 0.9;
    const wanderChance = explore * 0.12;
    const nest = w.nest, foods = w.foods;
    const sp = this.speed;

    for (let i = 0; i < this.count; i++) {
      let x = X[i], y = Y[i], a = A[i];
      const st = S[i];
      const follow = st === SEARCH ? w.toFood : w.toHome;

      // 1) smell the goal directly when close
      let steered = false;
      if (st === SEARCH) {
        for (let k = 0; k < foods.length; k++) {
          const f = foods[k], dx = f.x - x, dy = f.y - y, d2 = dx * dx + dy * dy, R = SMELL_RANGE + f.r;
          if (d2 < R * R) { a = turnToward(a, Math.atan2(dy, dx), 0.5); steered = true; break; }
        }
      } else {
        const dx = nest.x - x, dy = nest.y - y, R = SMELL_RANGE + nest.r;
        if (dx * dx + dy * dy < R * R) { a = turnToward(a, Math.atan2(dy, dx), 0.5); steered = true; }
      }

      // 2) follow pheromone: sample left / front / right
      if (!steered) {
        if (Math.random() < wanderChance) {
          a += (Math.random() - 0.5) * 1.6;
        } else {
          const vl = w.sample(follow, x + Math.cos(a - SENSOR_ANGLE) * SENSOR_DIST, y + Math.sin(a - SENSOR_ANGLE) * SENSOR_DIST);
          const vf = w.sample(follow, x + Math.cos(a) * SENSOR_DIST, y + Math.sin(a) * SENSOR_DIST);
          const vr = w.sample(follow, x + Math.cos(a + SENSOR_ANGLE) * SENSOR_DIST, y + Math.sin(a + SENSOR_ANGLE) * SENSOR_DIST);
          const best = Math.max(vl, vf, vr);
          if (best < 0.03) {
            // no scent nearby: plain wandering, just steer off a wall ahead
            if (vf < 0) a += (vl > vr ? -1 : 1) * TURN * 2;
            else a += (Math.random() - 0.5) * 0.5;
          } else if (vf >= vl && vf >= vr) {
            // strongest scent straight ahead: keep going
          } else if (vl > vr) a -= TURN * (0.6 + Math.random() * 0.8);
          else if (vr > vl) a += TURN * (0.6 + Math.random() * 0.8);
          else a += (Math.random() < 0.5 ? -1 : 1) * TURN;
        }
      }
      a += (Math.random() - 0.5) * jitter;

      // path integration: real ants keep a rough sense of where home is.
      // It only kicks in for ants that have been lost for a while (breaks "ant mills").
      if (st !== SEARCH) {
        const lost = tick - (st === RETURN ? this.tPick[i] : this.tLeft[i] + GIVE_UP) - 250;
        if (lost > 0) a = turnToward(a, Math.atan2(nest.y - y, nest.x - x), Math.min(0.08, lost * 0.00015));
      }

      // 3) move, bouncing off walls
      let nx = x + Math.cos(a) * sp, ny = y + Math.sin(a) * sp;
      const insideWall = w.isWall(x, y);
      if (w.isWall(nx, ny) && !insideWall) {
        a += Math.PI + (Math.random() - 0.5) * 1.4;
        nx = x; ny = y;
      }
      if (nx < 0.5) nx = 0.5; else if (nx > w.w - 1.5) nx = w.w - 1.5;
      if (ny < 0.5) ny = 0.5; else if (ny > w.h - 1.5) ny = w.h - 1.5;
      x = nx; y = ny;

      // 4) lay trail (stronger when the trip so far has been short)
      if (st === SEARCH) {
        w.deposit(w.toHome, x, y, 1 / (1 + (tick - this.tLeft[i]) * TRAIL_DECAY));
        if (tick - this.tLeft[i] > GIVE_UP) S[i] = HOMING;
      } else if (st === RETURN) {
        // sharp falloff: a lost ant must not paint a misleading "food this way" trail
        w.deposit(w.toFood, x, y, 2.2 * Math.exp(-(tick - this.tPick[i]) * 0.003));
        if (tick - this.tPick[i] > GIVE_UP * 2) { this.spawn(i, tick); continue; } // hopelessly lost
        if (((tick - this.tPick[i]) % PATH_SAMPLE) === 0) {
          const p = this.paths[i];
          if (p && p.length < 3000) p.push(x, y);
        }
      } else if (tick - this.tLeft[i] > GIVE_UP * 3) {
        this.spawn(i, tick); // lost for too long: respawn at nest
        continue;
      }

      // 5) state changes
      if (st === SEARCH) {
        const f = w.foodAt(x, y);
        if (f) {
          S[i] = RETURN;
          this.tPick[i] = tick;
          this.food[i] = f.id;
          this.paths[i] = [x, y];
          a += Math.PI;
        }
      } else if (w.inNest(x, y)) {
        if (st === RETURN) {
          const p = this.paths[i];
          if (p) p.push(x, y);
          onDeliver(tick - this.tLeft[i], this.food[i], p);
        }
        S[i] = SEARCH;
        this.tLeft[i] = tick;
        this.food[i] = -1;
        this.paths[i] = null;
        a += Math.PI + (Math.random() - 0.5);
      }

      if (a > 50 || a < -50) a %= Math.PI * 2;
      X[i] = x; Y[i] = y; A[i] = a;
    }
  }
}

function turnToward(a, target, amt) {
  let d = target - a;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return a + d * amt;
}

  Object.assign(window.AntPath, { SEARCH, RETURN, HOMING, MAX_ANTS, Colony });
})();
