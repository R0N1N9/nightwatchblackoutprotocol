'use strict';
// ============================================================ utilities
const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const R1 = v => Math.round(v * 10) / 10;
const R2 = v => Math.round(v * 100) / 100;
function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let rnd = Math.random;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.add(isTouch ? 'touch' : 'desktop');
function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('bp.' + k)); localStorage.setItem('bp.' + k, JSON.stringify(v)); } catch (_) { return null; } }

// ============================================================ settings
const SET = Object.assign({ sens: 1, view: 'auto', q: isTouch ? 'med' : 'high', assist: 1, vol: 0.8, name: '' }, store('set') || {});
function saveSet() { store('set', SET); }

// ============================================================ audio (synth)
let AC = null, master = null, noiseBuf = null;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = SET.vol; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.6, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (_) { AC = null; }
}
function env(g, t0, a, peak, dur) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); }
function noiseHit(t, freq, q, dur, vol, out, type = 'bandpass') {
  const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = AC.createGain(); env(g, t, 0.004, vol, dur); s.connect(f); f.connect(g); g.connect(out); s.start(t); s.stop(t + dur + 0.05);
}
function tone(t, f0, f1, dur, vol, out, type = 'sine') {
  const o = AC.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = AC.createGain(); env(g, t, 0.006, vol, dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
}
// positional: x,z in world; null = UI sound
function sfx(kind, x, z) {
  if (!AC || !master) return;
  let vol = 1, pan = 0;
  if (x != null && VIEW.ok) {
    const dx = x - VIEW.x, dz = z - VIEW.z, d = Math.hypot(dx, dz);
    vol = clamp(1.2 / (1 + d * 0.12), 0, 1); if (vol < 0.03) return;
    const a = Math.atan2(dx, -dz) + VIEW.yaw; pan = clamp(Math.sin(a), -1, 1) * 0.7;
  }
  const t = AC.currentTime, out = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain();
  if (out.pan) out.pan.value = pan; out.connect(master);
  switch (kind) {
    case 'rifle': noiseHit(t, 900, 0.8, 0.14, 0.7 * vol, out); tone(t, 160, 60, 0.1, 0.4 * vol, out, 'square'); break;
    case 'pistol': noiseHit(t, 2400, 1.5, 0.07, 0.35 * vol, out); tone(t, 520, 200, 0.05, 0.08 * vol, out); break;
    case 'hit': tone(t, 1400, 900, 0.06, 0.18, out, 'triangle'); break;
    case 'head': tone(t, 2100, 1500, 0.09, 0.22, out, 'triangle'); tone(t + 0.04, 2600, 2000, 0.06, 0.12, out, 'triangle'); break;
    case 'hurt': noiseHit(t, 300, 1, 0.12, 0.4, out, 'lowpass'); break;
    case 'boom': noiseHit(t, 180, 0.6, 0.9, 0.9 * vol, out, 'lowpass'); tone(t, 90, 30, 0.7, 0.6 * vol, out); break;
    case 'flash': noiseHit(t, 5000, 0.5, 0.25, 0.5 * vol, out); tone(t, 3200, 2800, 1.2, 0.08 * vol, out); break;
    case 'ping': tone(t, 880, 860, 0.9, 0.25 * vol, out); tone(t + 0.25, 880, 860, 0.6, 0.12 * vol, out); break;
    case 'pinged': tone(t, 660, 640, 0.5, 0.25, out, 'triangle'); break;
    case 'hack': tone(t, 1200, 1250, 0.05, 0.08 * vol, out, 'square'); break;
    case 'hacked': tone(t, 600, 600, 0.12, 0.2, out, 'square'); tone(t + 0.14, 900, 900, 0.12, 0.2, out, 'square'); tone(t + 0.28, 1350, 1350, 0.2, 0.2, out, 'square'); break;
    case 'alert': tone(t, 700, 500, 0.25, 0.22, out, 'sawtooth'); tone(t + 0.3, 700, 500, 0.25, 0.22, out, 'sawtooth'); break;
    case 'melee': noiseHit(t, 400, 2, 0.12, 0.5 * vol, out); tone(t, 140, 70, 0.12, 0.4 * vol, out); break;
    case 'down': tone(t, 400, 120, 0.5, 0.25 * vol, out, 'triangle'); break;
    case 'reload': noiseHit(t, 3000, 6, 0.04, 0.2 * vol, out); noiseHit(t + 0.25, 2200, 6, 0.05, 0.22 * vol, out); break;
    case 'cloak': tone(t, 300, 1400, 0.35, 0.15 * vol, out, 'sine'); break;
    case 'lamp': noiseHit(t, 4000, 2, 0.2, 0.35 * vol, out); break;
    case 'click': tone(t, 1800, 1700, 0.03, 0.08, out, 'square'); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.12, f, f, 0.3, 0.18, out, 'triangle')); break;
    case 'lose': [392, 330, 262].forEach((f, i) => tone(t + i * 0.18, f, f * 0.98, 0.4, 0.18, out, 'triangle')); break;
    case 'breaker': noiseHit(t, 700, 3, 0.09, 0.6 * vol, out); tone(t, 90, 60, 0.25, 0.35 * vol, out, 'square'); break;
    case 'hum': tone(t, 120, 120, 0.6, 0.12 * vol, out, 'sawtooth'); tone(t + 0.05, 240, 240, 0.4, 0.05 * vol, out); break;
    case 'step': noiseHit(t, 500, 1, 0.05, 0.05 * vol, out, 'lowpass'); break;
  }
}

// ============================================================ map
// '#' wall  'o' low cover  '.' floor  '+' doorway  'L' lamp overhead  A/B/C terminals
// 'S' spy insertion  'M' hunter spawn  'P' patrol point
const MAP_SRC = [
  '########################################',
  '#......#.....L....#MMMM#....L.....#....#',
  '#.oo...#..........#....#..........#.oo.#',
  '#......+....oo....+..P.+....oo....+....#',
  '#..L...#..........#....#..........#..L.#',
  '#......#####+######.L..######+#####....#',
  '##+#####...............................#',
  '#......#....o......####......o....######',
  '#..P...#...........#..#................#',
  '#......+....####...#..#...####...+.....#',
  '#.##...#....#..#.......L..#..#...#..L..#',
  '#..A...#..L.#..+..oo...oo.+..#...#..B..#',
  '#......#....####..........####...#.....#',
  '#......#.........###++###........#.##..#',
  '#..L...+.........#.....#.........+.....#',
  '#......#...oo....#..C..#....oo...#..P..#',
  '#####+##.........#..L..#.........###+###',
  '#................###..###..............#',
  '#..o.......L...........................#',
  '#..o..######.....o..P..o.....######....#',
  '#.....#....#...................#....#..#',
  '#.....#.L..+.......oo.oo.......+..L.#..#',
  '#.....#....#...................#....#..#',
  '#.....######..oo...........oo..######..#',
  '#..........................L...........#',
  '#....oo.......####.....####.......oo...#',
  '#.............#..#.....#..#............#',
  '#SSS..........#..........##.........SSS#',
  '#SSS..........####.....####.........SSS#',
  '########################################',
];
const CELL = 2, MW = 40, MH = MAP_SRC.length, WALL_H = 3.2, LOW_H = 1.1;
const GRID = MAP_SRC.map((r, y) => { r = r.padEnd(MW, '.').slice(0, MW).split(''); if (y === 0 || y === MH - 1) r = r.map(() => '#'); r[0] = r[MW - 1] = '#'; return r; });
const solidH = new Float32Array(MW * MH);       // obstacle height per cell (0 = walkable)
const LAMPS = [], TERMS = [], SPY_SPAWNS = [], MERC_SPAWNS = [], PATROL = [];
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
  const c = GRID[y][x], wx = (x + 0.5) * CELL, wz = (y + 0.5) * CELL, i = y * MW + x;
  if (c === '#') solidH[i] = WALL_H;
  else if (c === 'o') solidH[i] = LOW_H;
  else if (c === 'A' || c === 'B' || c === 'C') { solidH[i] = LOW_H; TERMS.push({ name: c, x: wx, z: wz, cx: x, cy: y }); }
  if (c === 'L') LAMPS.push({ x: wx, z: wz, y: 5.75, alive: true });
  if (c === 'S') SPY_SPAWNS.push({ x: wx, z: wz });
  if (c === 'M') MERC_SPAWNS.push({ x: wx, z: wz });
  if (c === 'P') PATROL.push({ x: wx, z: wz });
}
TERMS.sort((a, b) => a.name < b.name ? -1 : 1);
for (const t of TERMS) PATROL.push({ x: t.x, z: t.z + 2.5 });
const WORLD_W = MW * CELL, WORLD_H = MH * CELL;
function cellAt(x, z) { const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); if (cx < 0 || cz < 0 || cx >= MW || cz >= MH) return -1; return cz * MW + cx; }
function hAt(x, z) { const i = cellAt(x, z); return i < 0 ? WALL_H : solidH[i]; }
function walkable(cx, cy) { return cx >= 0 && cy >= 0 && cx < MW && cy < MH && solidH[cy * MW + cx] === 0; }

// 2D line of sight through tall walls only (for lamps)
function los2(x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.4);
  for (let i = 1; i < n; i++) { const t = i / n; if (hAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t) >= WALL_H) return false; }
  return true;
}
// 3D line of sight: true if clear
function los3(x0, y0, z0, x1, y1, z1, step = 0.25) {
  const d = Math.hypot(x1 - x0, y1 - y0, z1 - z0), n = Math.ceil(d / step);
  for (let i = 1; i < n; i++) { const t = i / n, h = hAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); if (h >= WALL_H || h > y0 + (y1 - y0) * t) return false; }
  return true;
}
// ray march world: returns distance to first solid
function rayWorld(ox, oy, oz, dx, dy, dz, max) {
  let t = 0; const st = 0.08;
  while (t < max) {
    t += st; const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
    if (y <= 0) return t;
    const h = hAt(x, z);
    if (h >= WALL_H || h > y) return t - st * 0.5;   // walls stop shots at any height (the buildings are taller than they look)
  }
  return max;
}

