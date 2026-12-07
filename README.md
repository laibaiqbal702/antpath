# AntPath: Ant Colony Pathfinder with Sound

![AntPath screenshot](docs/screenshot.png)

<!-- Optional demo GIF: record a 10 to 15 second clip, save it as docs/demo.gif and uncomment the line below.
![AntPath demo](docs/demo.gif)
-->

AntPath is an interactive browser simulation of how real ant colonies find the shortest route to food without any ant knowing the map. Hundreds of ants wander from the nest, and each one follows and leaves scent trails (pheromones). Short routes are completed faster, so they get refreshed more often, and the colony gradually settles on one efficient highway. You can draw walls, drag the nest and food, or block the best route and watch the colony re-route in real time, while a live Dijkstra shortest path shows how close the ants got. A generated soundscape lets you hear the colony learn: a dissonant, noisy drone settles into a clean chord as the route forms.

**Live demo:** `https://github.com/laibaiqbal702/antpath/` (add after deploying, see below)

## Features

- **Up to 2,000 ants** simulated live on a 200 x 130 grid, with two scent maps ("food is this way" and "nest is this way") that evaporate and diffuse.
- **Draw your own world:** paint and erase walls, add up to 8 food sources, drag the nest or any food source.
- **Block the best path:** one click drops a boulder on the colony's current route and the colony finds a new one.
- **True shortest path comparison:** Dijkstra (8-way moves) on the same grid, drawn as a dashed line, with a live "ant route is X% longer than the true shortest path" readout.
- **Six maps:** Open field, Bridge (two routes), Bottleneck, Maze, Multiple food, and the classic Double bridge experiment with a live short-vs-long branch meter.
- **Live stats:** status pill (Exploring, Trail forming, Shortest path found, Path blocked), food delivered, deliveries per minute, colony harmony, and a trip-time chart.
- **Tunable colony:** ant count, trail fading (evaporation), exploration (randomness) and speed (1x to 10x), all changing live.
- **Generated sound (Web Audio API):** colony hum, chaos-to-harmony drone, delivery chimes, wall thuds and a "path blocked" tension cue. No audio files.
- **Zero setup:** works by double-clicking `index.html`. No build step, no dependencies, no internet connection needed.

## Tech stack

| Part | Technology |
| --- | --- |
| Rendering | HTML5 Canvas 2D |
| Logic | Vanilla JavaScript, classic `<script>` tags sharing one `window.AntPath` namespace |
| Sound | Web Audio API (oscillators, filters and noise, all synthesised live) |
| Styling | Plain CSS |
| Algorithms | Pheromone-based ant colony simulation, Dijkstra shortest path |
| Dependencies | **None.** No npm packages, no CDN, no frameworks, no API keys |

Because nothing is installed, there is no `package.json`, `requirements.txt` or `.env` file. They are not missing; the project does not need them.

## Folder structure

```
antpath/
├── index.html           Page layout and controls, loads the scripts in order
├── styles.css           All styling
├── src/
│   ├── world.js         Grid, walls, food, pheromone maps (evaporation and diffusion)
│   ├── ant.js           Ant behaviour (sensing, turning, laying trails, homing)
│   ├── pathfinding.js   Dijkstra shortest path for the comparison line
│   ├── presets.js       The six maps
│   ├── audio.js         Sound engine (Web Audio API)
│   └── main.js          Game loop, rendering, mouse tools, stats, trip-time chart
├── docs/
│   └── screenshot.png   Screenshot used in this README
├── .gitignore
└── README.md
```

## Setup and run

You only need a modern browser (Chrome, Edge, Firefox or Safari).

### Option 1: double-click (simplest)

```bash
git clone https://github.com/laibaiqbal702/antpath.git
cd <repo-name>
```

Then double-click `index.html`. It runs straight from disk.

### Option 2: local web server

From inside the project folder:

```bash
# Python (on Windows use "py" instead of "python3")
python3 -m http.server 8000
# then open http://localhost:8000
```

```bash
# or Node.js
npx serve .
# then open the URL it prints (usually http://localhost:3000)
```

### Option 3: deploy to GitHub Pages

1. Push the project so `index.html` is at the root of the repo:
   ```bash
   git init
   git add .
   git commit -m "AntPath: ant colony pathfinder with sound"
   git branch -M main
   git remote add origin https://github.com/laibaiqbal702/antpath.git
   git push -u origin main
   ```
2. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
3. After a minute or two the site is live at `https://github.com/laibaiqbal702/antpath/`.

Netlify (drag the folder onto app.netlify.com/drop) and Vercel (framework preset "Other", no build command) also work.

## How to use

1. Click **Start (with sound)**. Browsers only allow audio after a click, which is why this button exists. Headphones recommended.
2. Watch the status pill go from **Exploring** to **Trail forming** to **Shortest path found**, and the trip-time chart drop toward the dashed "best possible" line.
3. Interact:

| Control | What it does |
| --- | --- |
| Wall / Erase tools | Paint or remove walls (brush size slider). Right-click always erases. |
| Food tool | Click to add a food source (up to 8). Right-click a food to remove it. |
| Drag | Drag the nest or any food source with any tool. |
| Block tool / "Block the best path" | Drops a boulder on the colony's current route and plays the tension cue. |
| Ants | 50 to 2,000 ants, changes live. |
| Trail fading | How fast scent evaporates. Fast adapts quickly but forgets good routes; slow is stable but stubborn. |
| Exploration | How much ants ignore trails. Too low and they lock onto the first route; too high and no trail forms. |
| Speed | Simulation steps per frame (1x to 10x). |
| Maps | Load one of the six preset maps. |
| Show | Toggle food trail, nest trail, ant route, true shortest path and trail smoothing. |

**Keyboard:** `Space` start/pause, `R` reset, `W` wall, `E` erase, `F` food, `B` block, `M` mute.

**Reading the screen**
- Amber glow: "food is this way" trail, laid by ants carrying food. Blue glow: "nest is this way" trail.
- Solid cream line: the route the colony is actually using.
- Dashed white line: the true shortest path from Dijkstra.
- Colony harmony: 0 to 100%, how efficient and settled the colony is. The sound follows this number.

## Sample data and presets

AntPath needs no data files or uploads. All scenarios are built in (`src/presets.js`):

| Map | What it shows |
| --- | --- |
| Open field | One nest, one food, a few rocks. Wandering turns into a single highway. |
| Bridge (two routes) | Two tunnels to the food; the upper one is shorter. |
| Bottleneck | A long wall with one narrow gap. Uses slow trail fading. |
| Maze | A seeded maze with loops; ants prune dead ends over time. Uses slow trail fading. |
| Multiple food | Three food sources at different distances; the colony favours the closest. |
| Double bridge experiment | Recreates the classic real-world ant experiment: two branches, one almost twice as long, with a live meter of how many ants use each. |

For quick experiments, open the browser console (F12) and try `antpath.loadPreset('maze')`, `antpath.step(1000)`, `antpath.blockBestPath()` or `antpath.routeStatus()`. Preset keys: `open`, `bridge`, `bottleneck`, `maze`, `multi`, `doubleBridge`.

## How it works

- **World:** walls are a `Uint8Array`; the two scent maps are `Float32Array`s. Every tick scent evaporates a little, and every other tick it diffuses to neighbours for smooth gradients.
- **Ants:** stored as typed arrays so 2,000 stay fast. Each ant samples three points ahead (left, front, right) and turns toward the strongest relevant scent, with randomness set by Exploration. Searching ants lay a "nest this way" trail; ants carrying food lay a stronger "food this way" trail. The amount laid fades the longer a trip has lasted, so short routes get reinforced more. Ants lost for a long time fall back on a rough sense of where home is, like real ants, which stops endless circling.
- **Pathfinding:** Dijkstra from the nest to each food source, recomputed whenever walls, nest or food change.
- **Sound:** `main.js` feeds the audio engine activity, harmony and tension about 10 times a second.

## Limitations

- The grid is a fixed 200 x 130 and the layout is designed for desktop screens. It runs on phones and tablets, but the controls are cramped.
- Custom maps are not saved; refreshing the page or loading a preset clears your walls.
- On the open field the ant route usually settles about 5 to 20% longer than Dijkstra's line. Ants turn smoothly and spread across the trail while Dijkstra hugs corners on the grid, so 0% is not expected there. Tunnel maps like Bridge and Double bridge reach "as short as".
- Sound needs a click to start (a browser rule) and can sound slightly different between browsers.
- Very large colonies (1,500+ ants) at 10x speed can drop frames on older laptops.
- It is a simplified model of real ants: two scent types, no ant-to-ant contact and no terrain cost.

## Future work

- Save, load and share custom maps (local storage or a URL code).
- Terrain with different costs (mud, grass) and moving obstacles.
- Multiple competing colonies.
- Side-by-side comparison with other algorithms (A*, BFS) on the same map.
- Better mobile layout and touch gestures.
- Export the trip-time chart and stats as CSV.

## License

Add a license of your choice (for example MIT) before publishing.
