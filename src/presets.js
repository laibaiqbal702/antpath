// presets.js — ready-made maps. Each preset rebuilds the world in place.
// Coordinates are grid cells (world is 200 x 130).
// Classic script (no modules) so index.html also works when opened straight from disk.
(function () {
'use strict';
window.AntPath = window.AntPath || {};

function base(world) {
  world.nest.r = 6;
  world.clearWalls();
  world.foods.length = 0;
  world.clearPheromone();
}

function setNest(world, x, y) { world.nest.x = x; world.nest.y = y; world.clearWallsAround(x, y, world.nest.r + 1); }

function rocks(world, list) { for (const [x, y, r] of list) world.paintWalls(x, y, r, 1); }

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PRESETS = {
  open: {
    name: 'Open field',
    blurb: 'One nest, one food source, a few rocks. Watch scattered wandering turn into a single highway.',
    build(world) {
      base(world);
      setNest(world, 28, 65);
      world.addFood(172, 65);
      rocks(world, [[100, 52, 9], [100, 82, 7], [70, 30, 6], [135, 100, 8]]);
    },
  },

  bridge: {
    name: 'Bridge (two routes)',
    blurb: 'Two tunnels lead to the food. The upper one is shorter. Which one will the colony pick?',
    build(world) {
      base(world);
      world.fillAll(1);
      world.corridor([[22, 70], [50, 38], [150, 38], [178, 70]], 13);
      world.corridor([[22, 70], [38, 120], [162, 120], [178, 70]], 13);
      world.corridor([[14, 70], [30, 70]], 18);
      world.corridor([[170, 70], [186, 70]], 18);
      setNest(world, 20, 70);
      world.addFood(180, 70);
    },
  },

  bottleneck: {
    name: 'Bottleneck',
    blurb: 'A long wall with a single narrow gap. Finding the door takes a while, then the whole colony squeezes through it.',
    evap: 15,
    build(world) {
      base(world);
      world.rect(97, 0, 6, 130, 1);
      world.rect(97, 66, 6, 10, 0);
      setNest(world, 35, 38);
      world.addFood(165, 38);
      rocks(world, [[60, 95, 7], [145, 100, 6]]);
    },
  },

  maze: {
    name: 'Maze',
    blurb: 'A maze with a few loops. Ants try dead ends first and slowly prune them away. Trails fade slowly here so long routes survive.',
    evap: 12,
    build(world) {
      base(world);
      world.fillAll(1);
      const rand = mulberry32(7);
      const CW = 8, CH = 5, S = 24, ox = 4, oy = 5;
      const visited = new Uint8Array(CW * CH);
      const carveCell = (cx, cy) => world.rect(ox + cx * S + 3, oy + cy * S + 3, S - 6, S - 6, 0);
      const carveLink = (ax, ay, bx, by) => {
        const x0 = Math.min(ax, bx), y0 = Math.min(ay, by);
        if (ax !== bx) world.rect(ox + x0 * S + 3, oy + ay * S + 3, S * 2 - 6, S - 6, 0);
        else world.rect(ox + ax * S + 3, oy + y0 * S + 3, S - 6, S * 2 - 6, 0);
      };
      const stack = [[0, 0]];
      visited[0] = 1; carveCell(0, 0);
      while (stack.length) {
        const [cx, cy] = stack[stack.length - 1];
        const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .map(([dx, dy]) => [cx + dx, cy + dy])
          .filter(([x, y]) => x >= 0 && y >= 0 && x < CW && y < CH && !visited[y * CW + x]);
        if (!nb.length) { stack.pop(); continue; }
        const [nx, ny] = nb[(rand() * nb.length) | 0];
        visited[ny * CW + nx] = 1;
        carveCell(nx, ny); carveLink(cx, cy, nx, ny);
        stack.push([nx, ny]);
      }
      // knock out some extra walls so there are several routes of different length
      for (let k = 0; k < 9; k++) {
        const cx = (rand() * (CW - 1)) | 0, cy = (rand() * (CH - 1)) | 0;
        if (rand() < 0.5) carveLink(cx, cy, cx + 1, cy); else carveLink(cx, cy, cx, cy + 1);
      }
      world.nest.r = 6;
      setNest(world, ox + 12, oy + 12);
      world.addFood(ox + (CW - 1) * S + 12, oy + (CH - 1) * S + 12, 6);
    },
  },

  multi: {
    name: 'Multiple food',
    blurb: 'Three food sources at different distances. The colony splits its effort and favours the closest.',
    build(world) {
      base(world);
      setNest(world, 100, 65);
      world.addFood(150, 40);
      world.addFood(30, 30);
      world.addFood(170, 115);
      rocks(world, [[125, 52, 6], [65, 48, 8], [140, 95, 7], [100, 25, 5]]);
    },
  },

  doubleBridge: {
    name: 'Double bridge experiment',
    blurb: 'The classic experiment: two branches, one almost twice as long. No ant can compare them, yet the colony picks the short one.',
    experiment: true,
    build(world) {
      base(world);
      world.fillAll(1);
      world.corridor([[100, 124], [100, 104]], 16);
      world.corridor([[100, 104], [82, 86], [82, 46], [100, 28]], 9);                        // short branch (left)
      world.corridor([[100, 104], [118, 86], [162, 86], [162, 46], [118, 46], [100, 28]], 9); // long branch (right), about twice as long
      world.corridor([[100, 28], [100, 6]], 16);
      world.nest.r = 6;
      setNest(world, 100, 120);
      world.addFood(100, 9);
    },
    // regions used for the live "which branch" meter
    branchOf(x, y) {
      if (y < 38 || y > 94) return 0;
      if (x < 94) return 1;      // short
      if (x > 108) return 2;     // long
      return 0;
    },
  },
};

const PRESET_ORDER = ['open', 'bridge', 'bottleneck', 'maze', 'multi', 'doubleBridge'];

  Object.assign(window.AntPath, { PRESETS, PRESET_ORDER });
})();
