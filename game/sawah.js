"use strict";
/* Sawah Pulang — a rice-terrace maze.
   Walk the dry bund paths between flooded plots, gather the three golden
   seed sacks in every field, dodge the crows, and reach the harvest gate.
   The parchment map on the right fills in only where your feet have been. */

const VIEW_W = 1280, VIEW_H = 720;
const FIELD_W = 872;              // maze viewport; the rest is the sidebar
const TILE = 56;                  // world pixels per maze tile
const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");

/* Five fields, dawn to harvest dusk. Each is bigger, busier, and warmer. */
const LEVELS = [
  { name: "Field 1 · First Light",   cols: 25, rows: 17, crows: 1, par: 75,
    sky: "#a8dcf0", water: "#7fd0dd", plot: "#57b06a", plotDeep: "#3d9455",
    bund: "#e8cf9a", bundEdge: "#c9a86a", ink: "#17301f", accent: "#e9a13b" },
  { name: "Field 2 · Midday Channels", cols: 29, rows: 19, crows: 2, par: 95,
    sky: "#9fd8e8", water: "#5fc4d4", plot: "#4cab74", plotDeep: "#2f8a58",
    bund: "#ecd49e", bundEdge: "#c2a05e", ink: "#123326", accent: "#e07b39" },
  { name: "Field 3 · Amber Afternoon", cols: 31, rows: 21, crows: 2, par: 115,
    sky: "#f6cf8e", water: "#8fc9c4", plot: "#7cb457", plotDeep: "#598f3e",
    bund: "#f0d9a4", bundEdge: "#bd9450", ink: "#2c2a14", accent: "#d95f33" },
  { name: "Field 4 · Violet Water", cols: 33, rows: 21, crows: 3, par: 135,
    sky: "#c9b3e0", water: "#7fa8cf", plot: "#4f9e6e", plotDeep: "#35754f",
    bund: "#e6cf9f", bundEdge: "#a98a58", ink: "#1d2440", accent: "#f0a03c" },
  { name: "Field 5 · Harvest Dusk", cols: 35, rows: 23, crows: 3, par: 160,
    sky: "#f2a56b", water: "#6fa8b8", plot: "#8aa844", plotDeep: "#668030",
    bund: "#f4dcab", bundEdge: "#b08344", ink: "#33200f", accent: "#c94f2e" },
];

/* Deterministic rng so a seed always grows the same field. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y, salt) {
  let h = (x * 374761393 + y * 668265263 + salt * 1274126177) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* Maze on an odd tile grid: 1 = flooded plot (wall), 0 = bund path.
   Recursive backtracker, then a few walls knocked through for loops,
   so a crow can be dodged instead of cornering you in a dead end. */
function growMaze(cols, rows, rng) {
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(1));
  const stack = [[1, 1]];
  grid[1][1] = 0;
  const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const open = dirs.filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && grid[ny][nx] === 1;
    });
    if (!open.length) { stack.pop(); continue; }
    const [dx, dy] = open[Math.floor(rng() * open.length)];
    grid[cy + dy / 2][cx + dx / 2] = 0;
    grid[cy + dy][cx + dx] = 0;
    stack.push([cx + dx, cy + dy]);
  }
  let loops = Math.floor(cols * rows / 90);
  while (loops > 0) {
    const x = 1 + Math.floor(rng() * (cols - 2));
    const y = 1 + Math.floor(rng() * (rows - 2));
    if (grid[y][x] === 1 && ((grid[y][x - 1] === 0 && grid[y][x + 1] === 0) ||
        (grid[y - 1][x] === 0 && grid[y + 1][x] === 0))) {
      grid[y][x] = 0; loops--;
    }
  }
  return grid;
}

/* Breadth-first distances / path over path tiles. Used for seed and gate
   placement, click-to-stroll, and crow brains. */
function bfs(grid, sx, sy) {
  const rows = grid.length, cols = grid[0].length;
  const dist = Array.from({ length: rows }, () => new Array(cols).fill(-1));
  const prev = new Map();
  const queue = [[sx, sy]];
  dist[sy][sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (grid[ny][nx] === 1 || dist[ny][nx] !== -1) continue;
      dist[ny][nx] = dist[y][x] + 1;
      prev.set(nx + "," + ny, [x, y]);
      queue.push([nx, ny]);
    }
  }
  return { dist, prev };
}
function pathTo(bfsResult, sx, sy, tx, ty) {
  if (bfsResult.dist[ty][tx] < 0) return [];
  const path = [];
  let cur = [tx, ty];
  while (!(cur[0] === sx && cur[1] === sy)) {
    path.push(cur);
    cur = bfsResult.prev.get(cur[0] + "," + cur[1]);
    if (!cur) return [];
  }
  return path.reverse();
}

/* ---- game state ---- */
const S = {
  mode: "title",            // title | play | pause | clear | win
  level: 0, seedBase: 20261212,
  grid: [], cols: 0, rows: 0,
  player: { x: 1.5, y: 1.5, dir: 1, moving: false, hurt: 0 },
  gate: { x: 1, y: 1 }, seeds: [], crows: [],
  explored: new Set(), stroll: [],
  time: 0, levelTime: 0, steps: 0, score: 0, caught: 0,
  lastTile: "", message: "", messageUntil: 0,
  camX: 0, camY: 0, shake: 0, particles: [], muted: false,
  clearStats: null,
};

function farTiles(dist, count, rng, taken) {
  const spots = [];
  for (let y = 1; y < dist.length - 1; y++)
    for (let x = 1; x < dist[0].length - 1; x++)
      if (dist[y][x] > 8 && !taken.has(x + "," + y)) spots.push([x, y, dist[y][x]]);
  spots.sort((a, b) => b[2] - a[2]);
  const picked = [];
  const pool = spots.slice(0, Math.max(24, spots.length >> 2));
  while (picked.length < count && pool.length) {
    const i = Math.floor(rng() * pool.length);
    const [x, y] = pool.splice(i, 1)[0];
    if (picked.every(([px, py]) => Math.abs(px - x) + Math.abs(py - y) > 7)) picked.push([x, y]);
  }
  return picked;
}

function startLevel(index, keepRun) {
  const lv = LEVELS[index];
  const rng = mulberry32(S.seedBase + index * 7919);
  S.level = index;
  S.cols = lv.cols; S.rows = lv.rows;
  S.grid = growMaze(lv.cols, lv.rows, rng);
  S.player.x = 1.5; S.player.y = 1.5; S.player.hurt = 0; S.player.dir = 1;
  S.stroll = []; S.explored = new Set(); S.particles = [];
  S.levelTime = 0; S.lastTile = "";
  if (!keepRun) { S.time = 0; S.steps = 0; S.score = 0; S.caught = 0; }
  const fromStart = bfs(S.grid, 1, 1);
  // gate: the farthest reachable tile, bottom-right biased
  let best = [1, 1], bestScore = -1;
  for (let y = 1; y < lv.rows - 1; y++)
    for (let x = 1; x < lv.cols - 1; x++) {
      const d = fromStart.dist[y][x];
      if (d > 0 && d + (x + y) * 0.35 > bestScore) { bestScore = d + (x + y) * 0.35; best = [x, y]; }
    }
  S.gate = { x: best[0], y: best[1] };
  const taken = new Set([S.gate.x + "," + S.gate.y, "1,1"]);
  // One sack mid-field, one deep, one in the far country: the hunt
  // crosses the whole terrace instead of camping at the far end.
  const maxDist = Math.max(...fromStart.dist.flat());
  const seedSpots = [];
  for (const [lo, hi] of [[0.32, 0.52], [0.58, 0.8], [0.82, 1.01]]) {
    const band = [];
    for (let y = 1; y < lv.rows - 1; y++)
      for (let x = 1; x < lv.cols - 1; x++) {
        const d = fromStart.dist[y][x];
        if (d >= maxDist * lo && d < maxDist * hi && !taken.has(x + "," + y) &&
            seedSpots.every(([px, py]) => Math.abs(px - x) + Math.abs(py - y) > 6)) band.push([x, y]);
      }
    if (band.length) seedSpots.push(band[Math.floor(rng() * band.length)]);
  }
  while (seedSpots.length < 3) seedSpots.push(...farTiles(fromStart.dist, 1, rng, taken));
  S.seeds = seedSpots.slice(0, 3)
    .map(([x, y]) => ({ x, y, got: false, bob: rng() * 6.28 }));
  const crowSpots = farTiles(fromStart.dist, lv.crows, rng,
    new Set([...taken, ...S.seeds.map(s => s.x + "," + s.y)]));
  S.crows = crowSpots.map(([x, y], i) => ({
    x: x + 0.5, y: y + 0.5, homeX: x, homeY: y,
    path: [], repath: i * 0.4, flap: rng() * 6.28, state: "patrol",
  }));
  markExplored();
  snapCamera();
  say(lv.name + " — find 3 seed sacks, then the harvest gate.", 4.5);
}

function say(text, seconds) {
  S.message = text;
  S.messageUntil = performance.now() / 1000 + seconds;
}
function seedsGot() { return S.seeds.filter(s => s.got).length; }
function gateOpen() { return seedsGot() >= S.seeds.length; }
function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ":" + String(s).padStart(2, "0");
}

/* ---- tiny synth: no audio files, everything is oscillators ---- */
let audioCtx = null;
function tone(freq, dur, type, gain, slideTo) {
  if (S.muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  } catch (e) { /* sound is a garnish, never a blocker */ }
}
const sfx = {
  step() { tone(180 + Math.random() * 40, 0.05, "triangle", 0.015); },
  seed() { tone(880, 0.12, "sine", 0.09); setTimeout(() => tone(1318, 0.18, "sine", 0.09), 90); },
  gate() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.22, "triangle", 0.1), i * 110)); },
  caw() { tone(620, 0.16, "sawtooth", 0.05, 340); },
  bump() { tone(140, 0.08, "square", 0.03); },
};

/* ---- input: keyboard walks, mouse clicks a path tile to stroll ---- */
const keys = new Set();
window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
  keys.add(k);
  if (k === "m") { S.muted = !S.muted; say(S.muted ? "Sound off." : "Sound on.", 1.6); }
  if (k === "p" || k === "escape") {
    if (S.mode === "play") S.mode = "pause";
    else if (S.mode === "pause") S.mode = "play";
  }
  if (k === "r" && (S.mode === "play" || S.mode === "pause")) startLevel(S.level, true);
  if ((k === "enter" || k === " ") && S.mode !== "play" && S.mode !== "pause") advance();
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

function advance() {
  if (S.mode === "title" || S.mode === "win") { startLevel(0, false); S.mode = "play"; }
  else if (S.mode === "clear") {
    if (S.level + 1 < LEVELS.length) { startLevel(S.level + 1, true); S.mode = "play"; }
    else S.mode = "win";
  }
}
canvas.addEventListener("pointerdown", (e) => {
  canvas.focus();
  const rect = canvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * VIEW_W / rect.width;
  const my = (e.clientY - rect.top) * VIEW_H / rect.height;
  if (S.mode !== "play") { advance(); return; }
  if (mx >= FIELD_W) return;
  const tx = Math.floor((mx + S.camX) / TILE);
  const ty = Math.floor((my + S.camY) / TILE);
  if (tx < 0 || ty < 0 || tx >= S.cols || ty >= S.rows) return;
  if (S.grid[ty][tx] === 1) { sfx.bump(); say("That plot is flooded — walk the dry bund paths.", 2); return; }
  const px = Math.floor(S.player.x), py = Math.floor(S.player.y);
  S.stroll = pathTo(bfs(S.grid, px, py), px, py, tx, ty);
  if (S.stroll.length) tone(520, 0.07, "sine", 0.04);
});

function solidAt(x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= S.cols || ty >= S.rows) return true;
  return S.grid[ty][tx] === 1;
}
function tryMove(dx, dy) {
  const r = 0.30, p = S.player;
  const nx = p.x + dx, ny = p.y + dy;
  if (!solidAt(nx - r, p.y - r) && !solidAt(nx + r, p.y - r) &&
      !solidAt(nx - r, p.y + r) && !solidAt(nx + r, p.y + r)) p.x = nx;
  if (!solidAt(p.x - r, ny - r) && !solidAt(p.x + r, ny - r) &&
      !solidAt(p.x - r, ny + r) && !solidAt(p.x + r, ny + r)) p.y = ny;
}
function markExplored() {
  const px = Math.floor(S.player.x), py = Math.floor(S.player.y);
  for (let y = py - 3; y <= py + 3; y++)
    for (let x = px - 3; x <= px + 3; x++)
      if (x >= 0 && y >= 0 && x < S.cols && y < S.rows &&
          Math.abs(x - px) + Math.abs(y - py) <= 4) S.explored.add(x + "," + y);
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = 0.6 + Math.random() * 1.8;
    S.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.2,
      life: 0.7 + Math.random() * 0.5, color, size: 2 + Math.random() * 3 });
  }
}

/* Crows patrol their corner; step within six tiles and one hunts you
   along the paths. Caught: back to the field gate, +10 seconds. */
function updateCrow(crow, dt) {
  crow.flap += dt * 10;
  crow.repath -= dt;
  const px = Math.floor(S.player.x), py = Math.floor(S.player.y);
  const cx = Math.floor(crow.x), cy = Math.floor(crow.y);
  const near = Math.abs(cx - px) + Math.abs(cy - py) <= 6;
  crow.state = near ? "hunt" : "patrol";
  if (crow.repath <= 0 || !crow.path.length) {
    crow.repath = near ? 0.45 : 1.6;
    let tx, ty;
    if (near) { tx = px; ty = py; }
    else {
      tx = crow.homeX + Math.floor((hash2(cx, cy, Math.floor(S.time)) - 0.5) * 9);
      ty = crow.homeY + Math.floor((hash2(cy, cx, Math.floor(S.time) + 5) - 0.5) * 9);
      tx = Math.max(1, Math.min(S.cols - 2, tx));
      ty = Math.max(1, Math.min(S.rows - 2, ty));
      if (S.grid[ty][tx] === 1) { tx = crow.homeX; ty = crow.homeY; }
    }
    crow.path = pathTo(bfs(S.grid, cx, cy), cx, cy, tx, ty);
  }
  if (crow.path.length) {
    const [tx, ty] = crow.path[0];
    const dx = tx + 0.5 - crow.x, dy = ty + 0.5 - crow.y;
    const d = Math.hypot(dx, dy), speed = (near ? 2.3 : 1.4) * dt;
    if (d < 0.08) crow.path.shift();
    else { crow.x += dx / d * Math.min(speed, d); crow.y += dy / d * Math.min(speed, d); }
  }
  if (S.player.hurt <= 0 && Math.hypot(crow.x - S.player.x, crow.y - S.player.y) < 0.55) {
    S.caught++; S.time += 10; S.levelTime += 10;
    S.player.hurt = 2; S.shake = 9; S.stroll = [];
    S.player.x = 1.5; S.player.y = 1.5;
    for (const c of S.crows) { c.x = c.homeX + 0.5; c.y = c.homeY + 0.5; c.path = []; }
    burst(1.5, 1.5, "#ffffff", 16);
    sfx.caw();
    say("A crow scattered you back to the gate! +10 seconds.", 3.2);
    snapCamera();
  }
}

function update(dt) {
  if (S.mode !== "play") return;
  S.time += dt; S.levelTime += dt;
  S.player.hurt = Math.max(0, S.player.hurt - dt);
  S.shake = Math.max(0, S.shake - dt * 26);
  let dx = 0, dy = 0;
  if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
  if (keys.has("d") || keys.has("arrowright")) dx += 1;
  if (keys.has("w") || keys.has("arrowup")) dy -= 1;
  if (keys.has("s") || keys.has("arrowdown")) dy += 1;
  const hurry = keys.has("shift") ? 1.55 : 1;
  S.player.moving = false;
  if (dx || dy) {
    S.stroll = [];
    const len = Math.hypot(dx, dy), speed = 4.4 * hurry * dt;
    tryMove(dx / len * speed, dy / len * speed);
    if (dx) S.player.dir = dx > 0 ? 1 : -1;
    S.player.moving = true;
  } else if (S.stroll.length) {
    const [tx, ty] = S.stroll[0];
    const vx = tx + 0.5 - S.player.x, vy = ty + 0.5 - S.player.y;
    const d = Math.hypot(vx, vy), speed = 4.4 * hurry * dt;
    if (d < 0.07) S.stroll.shift();
    else {
      tryMove(vx / d * Math.min(speed, d), vy / d * Math.min(speed, d));
      if (Math.abs(vx) > 0.05) S.player.dir = vx > 0 ? 1 : -1;
      S.player.moving = true;
    }
  }
  const tileKey = Math.floor(S.player.x) + "," + Math.floor(S.player.y);
  if (tileKey !== S.lastTile) {
    if (S.lastTile) { S.steps++; if (S.steps % 2 === 0) sfx.step(); }
    S.lastTile = tileKey;
    markExplored();
  }
  for (const seed of S.seeds) {
    if (!seed.got && Math.floor(S.player.x) === seed.x && Math.floor(S.player.y) === seed.y) {
      seed.got = true; S.score += 300;
      burst(seed.x + 0.5, seed.y + 0.5, "#f6c453", 22);
      sfx.seed();
      say(gateOpen()
        ? "All 3 seed sacks gathered — the harvest gate is open, follow the gold arrow!"
        : "Seed sack " + seedsGot() + " of 3. " + (3 - seedsGot()) + " to go.", 3.4);
    }
  }
  for (const crow of S.crows) updateCrow(crow, dt);
  S.particles = S.particles.filter(p => {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 3.2 * dt;
    return p.life > 0;
  });
  if (Math.floor(S.player.x) === S.gate.x && Math.floor(S.player.y) === S.gate.y) {
    if (gateOpen()) finishLevel();
    else if (!S.gateWarned || S.time - S.gateWarned > 4) {
      S.gateWarned = S.time; sfx.bump();
      say("The harvest gate is shut — it opens for 3 seed sacks, you carry " + seedsGot() + ".", 3);
    }
  }
  followCamera(dt);
}
function finishLevel() {
  const lv = LEVELS[S.level];
  const bonus = Math.max(0, Math.round((lv.par - S.levelTime) * 12));
  S.score += 500 + bonus;
  S.clearStats = { time: S.levelTime, par: lv.par, bonus };
  S.mode = S.level + 1 < LEVELS.length ? "clear" : "win";
  burst(S.gate.x + 0.5, S.gate.y + 0.5, "#f6c453", 40);
  sfx.gate();
}
function snapCamera() {
  S.camX = clampCam(S.player.x * TILE - FIELD_W / 2, S.cols * TILE - FIELD_W);
  S.camY = clampCam(S.player.y * TILE - VIEW_H / 2, S.rows * TILE - VIEW_H);
}
function clampCam(v, max) { return Math.max(0, Math.min(Math.max(0, max), v)); }
function followCamera(dt) {
  const tx = clampCam(S.player.x * TILE - FIELD_W / 2, S.cols * TILE - FIELD_W);
  const ty = clampCam(S.player.y * TILE - VIEW_H / 2, S.rows * TILE - VIEW_H);
  const k = Math.min(1, dt * 6);
  S.camX += (tx - S.camX) * k;
  S.camY += (ty - S.camY) * k;
}

/* ---- drawing ---- */
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || "") + " " + size + "px Georgia, 'Times New Roman', serif";
  ctx.fillStyle = color;
  ctx.textAlign = align || "left";
  ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

/* One flooded plot: water sheen, terrace lip, rows of rice seedlings.
   Variation is hashed from the tile so the field never shimmers. */
function drawPlot(x, y, sx, sy, lv, now) {
  const v = hash2(x, y, S.level * 13 + 7);
  ctx.fillStyle = v > 0.5 ? lv.plot : lv.plotDeep;
  ctx.fillRect(sx, sy, TILE, TILE);
  ctx.fillStyle = lv.water;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(sx + 3, sy + 3, TILE - 6, TILE - 12);
  ctx.globalAlpha = 0.35 + 0.2 * Math.sin(now * 1.6 + v * 9);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(sx + 7 + v * 22, sy + 9, 15, 3);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "rgba(23,64,36,.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(sx + 1.5, sy + 1.5, TILE - 3, TILE - 3);
  ctx.strokeStyle = "#2f7a3e";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  for (let i = 0; i < 5; i++) {
    const gx = sx + 9 + hash2(x * 5 + i, y, 3) * (TILE - 18);
    const gy = sy + 14 + hash2(x, y * 5 + i, 4) * (TILE - 24);
    const sway = Math.sin(now * 2 + gx * 0.08) * 2;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.quadraticCurveTo(gx + sway, gy - 7, gx + sway * 1.6 - 3, gy - 12);
    ctx.moveTo(gx, gy);
    ctx.quadraticCurveTo(gx + sway, gy - 8, gx + sway * 1.6 + 4, gy - 13);
    ctx.stroke();
  }
}
/* One dry bund path tile: packed earth, pebbles, grassy rim. */
function drawBund(x, y, sx, sy, lv) {
  const v = hash2(x, y, S.level * 29 + 1);
  ctx.fillStyle = lv.bund;
  ctx.fillRect(sx, sy, TILE, TILE);
  ctx.fillStyle = "rgba(255,255,255,.28)";
  ctx.fillRect(sx + 5, sy + 5, TILE - 10, 7);
  ctx.fillStyle = lv.bundEdge;
  for (let i = 0; i < 4; i++) {
    const px = sx + 8 + hash2(x * 7 + i, y, 8) * (TILE - 16);
    const py = sy + 9 + hash2(x, y * 7 + i, 9) * (TILE - 18);
    ctx.beginPath(); ctx.ellipse(px, py, 3.4, 2.2, v * 3, 0, 6.29); ctx.fill();
  }
  ctx.strokeStyle = "rgba(122,92,44,.35)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(sx + 0.75, sy + 0.75, TILE - 1.5, TILE - 1.5);
}
function drawSeedSack(sx, sy, now, bob) {
  const y = sy + Math.sin(now * 3 + bob) * 3;
  ctx.fillStyle = "rgba(90,60,10,.28)";
  ctx.beginPath(); ctx.ellipse(sx, sy + 17, 15, 5, 0, 0, 6.29); ctx.fill();
  const glow = ctx.createRadialGradient(sx, y, 2, sx, y, 30);
  glow.addColorStop(0, "rgba(246,196,83,.75)");
  glow.addColorStop(1, "rgba(246,196,83,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(sx, y, 30, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#c98a2e";
  ctx.beginPath();
  ctx.moveTo(sx - 13, y + 15);
  ctx.quadraticCurveTo(sx - 16, y - 4, sx - 6, y - 10);
  ctx.lineTo(sx + 6, y - 10);
  ctx.quadraticCurveTo(sx + 16, y - 4, sx + 13, y + 15);
  ctx.quadraticCurveTo(sx, y + 20, sx - 13, y + 15);
  ctx.fill();
  ctx.fillStyle = "#8a5a17";
  ctx.fillRect(sx - 7, y - 13, 14, 6);
  ctx.fillStyle = "#f6c453";
  ctx.beginPath(); ctx.arc(sx, y + 3, 6.5, 0, 6.29); ctx.fill();
  text("seed", sx, y + 3.5, 8, "#7a4d0c", "center", "bold");
}
function drawGate(sx, sy, now) {
  const open = gateOpen();
  const pulse = 0.5 + 0.5 * Math.sin(now * 3.2);
  const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 58);
  glow.addColorStop(0, open ? "rgba(255,214,90,.9)" : "rgba(255,240,200,.45)");
  glow.addColorStop(1, "rgba(255,214,90,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(sx, sy, 58, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#7a4a21";
  ctx.fillRect(sx - 24, sy - 26, 8, 50);
  ctx.fillRect(sx + 16, sy - 26, 8, 50);
  ctx.fillStyle = "#96602c";
  roundRect(sx - 32, sy - 38, 64, 11, 5); ctx.fill();
  ctx.fillStyle = "#b57a38";
  roundRect(sx - 27, sy - 24, 54, 8, 4); ctx.fill();
  if (!open) {
    ctx.strokeStyle = "#5d3c17"; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx - 16, sy - 14); ctx.lineTo(sx + 16, sy + 18);
    ctx.moveTo(sx + 16, sy - 14); ctx.lineTo(sx - 16, sy + 18);
    ctx.stroke();
  }
  ctx.fillStyle = open ? "#ffd65a" : "#d8c49a";
  ctx.beginPath(); ctx.arc(sx, sy - 32, 6 + pulse * 1.6, 0, 6.29); ctx.fill();
  text(open ? "HOME" : "GATE " + seedsGot() + "/3", sx, sy + 34, 13,
    open ? "#7a4d0c" : "#6b5636", "center", "bold");
}
function drawFarmer(sx, sy, now) {
  const p = S.player;
  const bob = p.moving ? Math.abs(Math.sin(now * 11)) * 4 : Math.sin(now * 2.2) * 1.2;
  if (p.hurt > 0 && Math.floor(now * 9) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.fillStyle = "rgba(60,44,14,.32)";
  ctx.beginPath(); ctx.ellipse(sx, sy + 19, 14, 5, 0, 0, 6.29); ctx.fill();
  const swing = p.moving ? Math.sin(now * 11) * 7 : 0;
  ctx.strokeStyle = "#31556e"; ctx.lineWidth = 6; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(sx - 4, sy + 6 - bob); ctx.lineTo(sx - 4 + swing, sy + 18);
  ctx.moveTo(sx + 4, sy + 6 - bob); ctx.lineTo(sx + 4 - swing, sy + 18);
  ctx.stroke();
  ctx.fillStyle = "#c94f2e";
  roundRect(sx - 10, sy - 9 - bob, 20, 18, 7); ctx.fill();
  ctx.fillStyle = "#f2c14e";
  ctx.fillRect(sx - 10, sy + 3 - bob, 20, 4);
  ctx.strokeStyle = "#a83e22"; ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(sx - 10, sy - 4 - bob); ctx.lineTo(sx - 16, sy + 5 - bob - swing * 0.6);
  ctx.moveTo(sx + 10, sy - 4 - bob); ctx.lineTo(sx + 16, sy + 5 - bob + swing * 0.6);
  ctx.stroke();
  ctx.fillStyle = "#e8b07d";
  ctx.beginPath(); ctx.arc(sx, sy - 15 - bob, 8.5, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#17301f";
  ctx.beginPath();
  ctx.arc(sx - 3 * p.dir, sy - 15 - bob, 1.4, 0, 6.29);
  ctx.arc(sx + 3.4 * p.dir, sy - 15 - bob, 1.4, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = "#e9c46a";
  ctx.beginPath(); ctx.ellipse(sx, sy - 20 - bob, 17, 6, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#d9a83f";
  ctx.beginPath(); ctx.ellipse(sx, sy - 23 - bob, 9, 5.5, 0, 3.14, 6.29); ctx.fill();
  ctx.globalAlpha = 1;
}
function drawCrow(crow, sx, sy, now) {
  const flap = Math.sin(crow.flap) * 9;
  ctx.fillStyle = "rgba(40,30,60,.3)";
  ctx.beginPath(); ctx.ellipse(sx, sy + 16, 13, 4.5, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = crow.state === "hunt" ? "#3a2b52" : "#2e2a3d";
  ctx.beginPath();
  ctx.moveTo(sx - 4, sy - 2);
  ctx.quadraticCurveTo(sx - 24, sy - 14 - flap, sx - 27, sy - 2 - flap);
  ctx.quadraticCurveTo(sx - 14, sy + 3, sx - 4, sy + 5);
  ctx.moveTo(sx + 4, sy - 2);
  ctx.quadraticCurveTo(sx + 24, sy - 14 - flap, sx + 27, sy - 2 - flap);
  ctx.quadraticCurveTo(sx + 14, sy + 3, sx + 4, sy + 5);
  ctx.fill();
  ctx.beginPath(); ctx.ellipse(sx, sy, 11, 9, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(sx, sy - 10, 7, 0, 6.29); ctx.fill();
  ctx.fillStyle = "#e9a13b";
  ctx.beginPath();
  ctx.moveTo(sx - 3, sy - 9); ctx.lineTo(sx + 3, sy - 9); ctx.lineTo(sx, sy - 3);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = crow.state === "hunt" ? "#ff5a4e" : "#ffd65a";
  ctx.beginPath();
  ctx.arc(sx - 3, sy - 12, 1.7, 0, 6.29);
  ctx.arc(sx + 3, sy - 12, 1.7, 0, 6.29);
  ctx.fill();
  if (crow.state === "hunt") text("!", sx + 13, sy - 22, 19, "#c0392b", "center", "bold");
}

function drawField(now) {
  const lv = LEVELS[S.level];
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, FIELD_W, VIEW_H); ctx.clip();
  ctx.fillStyle = lv.sky;
  ctx.fillRect(0, 0, FIELD_W, VIEW_H);
  const shakeX = S.shake ? (Math.random() - 0.5) * S.shake : 0;
  const shakeY = S.shake ? (Math.random() - 0.5) * S.shake : 0;
  const ox = -S.camX + shakeX, oy = -S.camY + shakeY;
  const x0 = Math.max(0, Math.floor(S.camX / TILE) - 1);
  const y0 = Math.max(0, Math.floor(S.camY / TILE) - 1);
  const x1 = Math.min(S.cols - 1, x0 + Math.ceil(FIELD_W / TILE) + 2);
  const y1 = Math.min(S.rows - 1, y0 + Math.ceil(VIEW_H / TILE) + 2);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const sx = x * TILE + ox, sy = y * TILE + oy;
      if (S.grid[y][x] === 1) drawPlot(x, y, sx, sy, lv, now);
      else drawBund(x, y, sx, sy, lv);
    }
  // stroll route dots
  ctx.fillStyle = "rgba(201,79,46,.75)";
  for (const [tx, ty] of S.stroll) {
    ctx.beginPath();
    ctx.arc(tx * TILE + TILE / 2 + ox, ty * TILE + TILE / 2 + oy, 4, 0, 6.29);
    ctx.fill();
  }
  drawGate(S.gate.x * TILE + TILE / 2 + ox, S.gate.y * TILE + TILE / 2 + oy, now);
  for (const seed of S.seeds)
    if (!seed.got) drawSeedSack(seed.x * TILE + TILE / 2 + ox, seed.y * TILE + TILE / 2 + oy, now, seed.bob);
  for (const crow of S.crows) drawCrow(crow, crow.x * TILE + ox, crow.y * TILE + oy - 6, now);
  drawFarmer(S.player.x * TILE + ox, S.player.y * TILE + oy, now);
  for (const p of S.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x * TILE + ox, p.y * TILE + oy, p.size, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawGoalArrow(now);
  // drifting pollen / fireflies over the water
  ctx.fillStyle = "rgba(255,246,190,.85)";
  for (let i = 0; i < 26; i++) {
    const fx = (hash2(i, 3, 11) * FIELD_W + now * (9 + i % 5)) % FIELD_W;
    const fy = hash2(i, 7, 12) * VIEW_H + Math.sin(now * 1.7 + i * 2.1) * 12;
    ctx.beginPath(); ctx.arc(fx, fy, 1.8, 0, 6.29); ctx.fill();
  }
  ctx.restore();
}
/* Gold arrow at the screen edge pointing at the nearest seed, or home. */
function drawGoalArrow(now) {
  const target = gateOpen() ? S.gate : S.seeds.find(s => !s.got);
  if (!target || S.mode !== "play") return;
  const tx = target.x * TILE + TILE / 2 - S.camX;
  const ty = target.y * TILE + TILE / 2 - S.camY;
  if (tx > 30 && tx < FIELD_W - 30 && ty > 30 && ty < VIEW_H - 30) return;
  const cx = Math.max(44, Math.min(FIELD_W - 44, tx));
  const cy = Math.max(48, Math.min(VIEW_H - 66, ty));
  const ang = Math.atan2(ty - VIEW_H / 2, tx - FIELD_W / 2);
  ctx.save();
  ctx.translate(cx, cy + Math.sin(now * 4) * 3);
  ctx.rotate(ang);
  ctx.fillStyle = "#f6c453";
  ctx.strokeStyle = "#7a4d0c"; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 0); ctx.lineTo(-8, -11); ctx.lineTo(-3, 0); ctx.lineTo(-8, 11);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  text(gateOpen() ? "HOME" : "SEED", cx, cy + 26, 12, "#7a4d0c", "center", "bold");
}

/* Sidebar: the counted run (time, steps, score) and the parchment map
   that fills tile by tile as you explore. */
function drawSidebar(now) {
  const lv = LEVELS[S.level];
  const x = FIELD_W;
  ctx.fillStyle = "#fff3d6";
  ctx.fillRect(x, 0, VIEW_W - x, VIEW_H);
  ctx.fillStyle = "#6b4a26";
  ctx.fillRect(x, 0, 5, VIEW_H);
  text("SAWAH PULANG", x + 204, 42, 31, lv.ink, "center", "bold");
  text("the rice-terrace maze", x + 204, 70, 16, "#7a6238", "center", "italic");
  text(lv.name, x + 204, 102, 18, lv.accent, "center", "bold");

  const stats = [
    ["TIME", fmtTime(S.time), "par " + fmtTime(lv.par) + " this field"],
    ["STEPS", String(S.steps), "tiles walked"],
    ["SCORE", String(S.score), S.caught ? "crows caught you " + S.caught + "x" : "no crow has caught you"],
  ];
  stats.forEach(([label, value, note], i) => {
    const y = 140 + i * 62;
    ctx.fillStyle = "#ffffff";
    roundRect(x + 24, y - 26, 360, 54, 10); ctx.fill();
    ctx.strokeStyle = "#d8c49a"; ctx.lineWidth = 1.5; ctx.stroke();
    text(label, x + 42, y - 8, 13, "#8a6f3c", "left", "bold");
    text(value, x + 42, y + 14, 24, lv.ink, "left", "bold");
    text(note, x + 368, y + 6, 13.5, "#7a6238", "right", "italic");
  });

  // seed sacks carried
  text("SEED SACKS", x + 42, 340, 13, "#8a6f3c", "left", "bold");
  S.seeds.forEach((seed, i) => {
    const sx = x + 148 + i * 46, sy = 340;
    ctx.globalAlpha = seed.got ? 1 : 0.28;
    drawSeedSack(sx, sy, now, i * 2);
    ctx.globalAlpha = 1;
  });
  text(gateOpen() ? "gate open — go home!" : "gate needs " + (3 - seedsGot()) + " more",
    x + 368, 340, 14, gateOpen() ? "#2e7d46" : "#8a6f3c", "right", "bold");

  drawParchmentMap(x + 24, 368, 360, 252, lv);
  const pct = Math.round(100 * S.explored.size / (S.cols * S.rows));
  text("map charted " + pct + "% — it fills where you walk", x + 204, 638, 14, "#7a6238", "center", "italic");
  text("WASD walk · Shift hurry · click a path", x + 204, 668, 14.5, lv.ink, "center");
  text("P pause · R restart field · M sound " + (S.muted ? "off" : "on"), x + 204, 692, 14.5, lv.ink, "center");
}
function drawParchmentMap(mx, my, mw, mh, lv) {
  ctx.fillStyle = "#f7e8c3";
  roundRect(mx, my, mw, mh, 12); ctx.fill();
  ctx.strokeStyle = "#a98a58"; ctx.lineWidth = 2; ctx.stroke();
  const cell = Math.min((mw - 20) / S.cols, (mh - 48) / S.rows);
  const ox = mx + (mw - cell * S.cols) / 2;
  const oy = my + 32 + (mh - 40 - cell * S.rows) / 2;
  for (const key of S.explored) {
    const [tx, ty] = key.split(",").map(Number);
    ctx.fillStyle = S.grid[ty][tx] === 1 ? lv.plot : "#e8cf9a";
    ctx.fillRect(ox + tx * cell, oy + ty * cell, cell + 0.6, cell + 0.6);
  }
  // remembered landmarks, once seen
  for (const seed of S.seeds) {
    if (seed.got || !S.explored.has(seed.x + "," + seed.y)) continue;
    ctx.fillStyle = "#e9a13b";
    ctx.beginPath();
    ctx.arc(ox + (seed.x + 0.5) * cell, oy + (seed.y + 0.5) * cell, Math.max(3, cell * 0.42), 0, 6.29);
    ctx.fill();
  }
  if (S.explored.has(S.gate.x + "," + S.gate.y) || gateOpen()) {
    ctx.fillStyle = gateOpen() ? "#ffd65a" : "#96602c";
    ctx.strokeStyle = "#7a4d0c"; ctx.lineWidth = 1.6;
    const gx = ox + (S.gate.x + 0.5) * cell, gy = oy + (S.gate.y + 0.5) * cell;
    ctx.beginPath();
    ctx.moveTo(gx, gy - cell * 0.75); ctx.lineTo(gx + cell * 0.6, gy + cell * 0.5);
    ctx.lineTo(gx - cell * 0.6, gy + cell * 0.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  const px = ox + S.player.x * cell, py = oy + S.player.y * cell;
  ctx.fillStyle = "#c94f2e";
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(px, py, Math.max(4, cell * 0.5), 0, 6.29); ctx.fill(); ctx.stroke();
  text("PARCHMENT MAP", mx + mw / 2, my + 15, 12, "#8a6f3c", "center", "bold");
}

function panel(w, h) {
  const x = (FIELD_W - w) / 2, y = (VIEW_H - h) / 2;
  ctx.fillStyle = "rgba(23,48,31,.42)";
  ctx.fillRect(0, 0, FIELD_W, VIEW_H);
  ctx.fillStyle = "#fff7df";
  roundRect(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = "#6b4a26"; ctx.lineWidth = 3; ctx.stroke();
  return [x, y];
}
function button(cx, cy, label, now) {
  const w = 300, h = 54;
  ctx.fillStyle = "#2e7d46";
  roundRect(cx - w / 2, cy - h / 2, w, h, 27); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.18)";
  roundRect(cx - w / 2 + 6, cy - h / 2 + 5, w - 12, 20, 10); ctx.fill();
  text(label, cx, cy + 1 + Math.sin(now * 3) * 1, 21, "#ffffff", "center", "bold");
}
function drawOverlays(now) {
  const cx = FIELD_W / 2;
  if (S.mode === "title") {
    const [, y] = panel(620, 470);
    text("SAWAH PULANG", cx, y + 62, 52, "#17301f", "center", "bold");
    text("the rice-terrace maze", cx, y + 104, 21, "#b57a38", "center", "italic");
    const lines = [
      "Five flooded fields stand between you and home.",
      "Walk the dry bund paths. Gather 3 golden seed sacks",
      "in every field to open its harvest gate — then go through.",
      "Crows hunt anyone who strays close; caught means",
      "back to the gate and +10 seconds on the clock.",
      "Your parchment map fills in only where you have walked.",
    ];
    lines.forEach((line, i) => text(line, cx, y + 152 + i * 30, 19, "#40543f", "center"));
    text("WASD / arrows walk · Shift hurries · click a path to stroll", cx, y + 352, 16.5, "#7a6238", "center", "bold");
    button(cx, y + 408, "▶  Start Field 1", now);
  } else if (S.mode === "pause") {
    const [, y] = panel(420, 240);
    text("Paused", cx, y + 66, 40, "#17301f", "center", "bold");
    text("The water waits. So do the crows.", cx, y + 112, 18, "#40543f", "center", "italic");
    button(cx, y + 178, "▶  Keep walking  (P)", now);
  } else if (S.mode === "clear") {
    const [, y] = panel(560, 380);
    const cs = S.clearStats || { time: 0, par: 0, bonus: 0 };
    text("Field cleared!", cx, y + 58, 42, "#17301f", "center", "bold");
    text(LEVELS[S.level].name + " is behind you.", cx, y + 100, 19, "#40543f", "center", "italic");
    text("field time  " + fmtTime(cs.time) + "    par  " + fmtTime(cs.par), cx, y + 152, 21, "#17301f", "center");
    text(cs.bonus > 0 ? "under par: +" + cs.bonus + " bonus" : "over par — no bonus, no shame", cx, y + 190, 19, "#b57a38", "center");
    text("run so far:  " + fmtTime(S.time) + "  ·  " + S.steps + " steps  ·  score " + S.score, cx, y + 232, 19, "#17301f", "center");
    button(cx, y + 308, "▶  Next field", now);
  } else if (S.mode === "win") {
    const [, y] = panel(600, 430);
    text("PULANG — you are home", cx, y + 60, 40, "#17301f", "center", "bold");
    text("All five terraces crossed, every seed sack carried in.", cx, y + 104, 19, "#40543f", "center", "italic");
    const rows = [
      ["total time", fmtTime(S.time)],
      ["steps walked", String(S.steps)],
      ["crow catches", String(S.caught)],
      ["final score", String(S.score)],
    ];
    rows.forEach(([label, value], i) => {
      text(label, cx - 150, y + 158 + i * 38, 20, "#7a6238", "left");
      text(value, cx + 150, y + 158 + i * 38, 22, "#17301f", "right", "bold");
    });
    button(cx, y + 362, "▶  Walk it again", now);
  }
  if (S.mode === "play" && S.message && performance.now() / 1000 < S.messageUntil) {
    ctx.font = "bold 18px Georgia, serif";
    const w = Math.min(FIELD_W - 60, ctx.measureText(S.message).width + 44);
    ctx.fillStyle = "rgba(255,247,223,.94)";
    roundRect(cx - w / 2, 16, w, 42, 21); ctx.fill();
    ctx.strokeStyle = "#a98a58"; ctx.lineWidth = 1.6; ctx.stroke();
    text(S.message, cx, 38, 18, "#17301f", "center", "bold");
  }
}
function draw(now) {
  drawField(now);
  drawSidebar(now);
  drawOverlays(now);
}

/* ---- screenshot scenes: ?shot=cover|play|gate|win, deterministic ---- */
function exploreAlongPath() {
  // walk the real solution route so the parchment map fills honestly
  const route = [];
  let at = [1, 1];
  for (const seed of S.seeds) {
    route.push(...pathTo(bfs(S.grid, at[0], at[1]), at[0], at[1], seed.x, seed.y));
    at = [seed.x, seed.y];
  }
  route.push(...pathTo(bfs(S.grid, at[0], at[1]), at[0], at[1], S.gate.x, S.gate.y));
  return route;
}
function setupShot(kind) {
  if (kind === "cover") {
    // Cover is live gameplay: farmer mid-field, a seed sack in sight,
    // a crow closing in, and the parchment map half charted.
    startLevel(0, false);
    S.mode = "play";
    const route = exploreAlongPath();
    const stop = Math.floor(route.length * 0.38);
    for (const [x, y] of route.slice(0, stop)) {
      S.player.x = x + 0.5; S.player.y = y + 0.5; markExplored(); S.steps++;
    }
    S.seeds[0].got = true; S.score = 300;
    S.time = 38; S.levelTime = 38;
    if (S.crows[0]) {
      const near = route[Math.min(route.length - 1, stop + 5)];
      S.crows[0].x = near[0] + 0.5; S.crows[0].y = near[1] + 0.5; S.crows[0].state = "hunt";
    }
    say("Gather 3 seed sacks to open the harvest gate!", 999);
    snapCamera();
  } else if (kind === "play") {
    startLevel(1, false);
    S.mode = "play";
    const route = exploreAlongPath();
    const stop = Math.floor(route.length * 0.52);
    for (const [x, y] of route.slice(0, stop)) {
      S.player.x = x + 0.5; S.player.y = y + 0.5; markExplored(); S.steps++;
    }
    S.seeds[0].got = true; S.seeds[1].got = true; S.score = 600;
    S.time = 64; S.levelTime = 64;
    if (S.crows[0]) { // a crow close enough to read as a threat
      const near = route[Math.min(route.length - 1, stop + 4)];
      S.crows[0].x = near[0] + 0.5; S.crows[0].y = near[1] + 0.5; S.crows[0].state = "hunt";
    }
    say("Seed sack 2 of 3. 1 to go — mind the crow!", 999);
    snapCamera();
  } else if (kind === "gate") {
    startLevel(2, false);
    S.mode = "play";
    const route = exploreAlongPath();
    for (const [x, y] of route) {
      S.player.x = x + 0.5; S.player.y = y + 0.5; markExplored(); S.steps++;
    }
    S.seeds.forEach(s => { s.got = true; });
    S.score = 1750; S.time = 187; S.levelTime = 98;
    const before = route[Math.max(0, route.length - 3)];
    S.player.x = before[0] + 0.5; S.player.y = before[1] + 0.5;
    say("All 3 seed sacks gathered — the harvest gate is open!", 999);
    snapCamera();
  } else if (kind === "win") {
    startLevel(4, false);
    const route = exploreAlongPath();
    for (const [x, y] of route) {
      S.player.x = x + 0.5; S.player.y = y + 0.5; markExplored();
    }
    S.seeds.forEach(s => { s.got = true; });
    S.time = 512; S.steps = 1184; S.caught = 2; S.score = 5240;
    S.mode = "win";
    snapCamera();
  }
}

/* ---- boot + main loop ---- */
const params = new URLSearchParams(location.search);
if (params.get("seed")) S.seedBase = Number(params.get("seed")) || S.seedBase;
startLevel(0, false);
if (params.get("shot")) {
  setupShot(params.get("shot"));
  // Screenshot scenes render the stage edge to edge, chrome hidden.
  document.body.style.padding = "0";
  const frame = document.querySelector(".frame");
  frame.style.width = "1280px"; frame.style.padding = "0";
  frame.style.border = "none"; frame.style.borderRadius = "0";
  document.querySelector(".foot").style.display = "none";
}
canvas.focus();
let lastFrame = performance.now();
function frame(nowMs) {
  const dt = Math.min(0.05, (nowMs - lastFrame) / 1000);
  lastFrame = nowMs;
  update(dt);
  draw(nowMs / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
