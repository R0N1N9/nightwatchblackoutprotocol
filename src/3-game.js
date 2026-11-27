// ============================================================ kits
// NightWatch agents vs Warden contractors (nightwatch canon/warden.md, design/arsenal.md, design/kit.md).
// Agents: VX-7 Lantern, suppressed, semi-auto: fewer rounds, quiet, precise. Wardens: SC-4 Sentry carbine, full auto, loud.
const KIT = {
  spy: { label: 'Agent', side: 'NightWatch', hp: 100, walk: 4.3, sprint: 6.7, crouch: 2.4, prone: 1.0,
    wpn: { name: 'VX-7 Lantern', dmg: 21, head: 2.4, rate: 0.2, mag: 20, reload: 1.6, spread: 0.008, range: 70, snd: 'pistol', noise: 7 },
    ab: [{ key: 'emp', name: 'EMP', cd: 20 }, { key: 'camo', name: 'Camo', cd: 24 }] },
  merc: { label: 'Warden', side: 'Warden Site Security', hp: 125, walk: 3.8, sprint: 5.5, crouch: 2.0, prone: 0.9,
    wpn: { name: 'SC-4 Sentry', dmg: 12, head: 1.9, rate: 0.105, mag: 30, reload: 2.1, spread: 0.02, range: 70, snd: 'rifle', noise: 30 },
    ab: [{ key: 'frag', name: 'Frag', cd: 16 }, { key: 'sparrow', name: 'Sparrow', cd: 22 }] },
};
const HACK_TIME = 24, HACKS_TO_WIN = 2, DOWN_TIME = 30, REVIVE_TIME = 3, USE_R = 2.1, ENT_R = 0.36, EMP_R = 9;
// Canon difficulty names: Recruit · Operative · Ghost.
const DIFF = [
  { react: 0.7, turn: 2.8, spread: 0.06, detect: 1.1, name: 'Recruit' },
  { react: 0.42, turn: 4.4, spread: 0.034, detect: 1.7, name: 'Operative' },
  { react: 0.24, turn: 6.2, spread: 0.022, detect: 2.4, name: 'Ghost' },
];
const SPY_NAMES = ['Wick', 'Lark', 'Kite', 'Hush', 'Wren', 'Moth'];
const MERC_NAMES = ['Brandt', 'Okafor', 'Halloran', 'Reyes', 'Kowal', 'Sato'];

let G = null; // the running match

function makeEnt(id, team, ctrl, name) {
  const k = KIT[team];
  return { id, team, ctrl, name, x: 0, z: 0, yaw: 0, pitch: 0, hp: k.hp, state: 'alive', crouch: false, sprint: false, moving: false,
    vx: 0, vz: 0, ammo: k.wpn.mag, reloadT: 0, fireCd: 0, cd: [0, 0], cloakT: 0, blindT: 0, prone: false, ads: false, nv: false, lightOff: 0, jamT: 0, stunT: 0, downT: 0, downHp: 0,
    respawnT: 0, revealT: 0, firedT: 0, hackTerm: -1, reviveId: -1, reviveProg: 0, meleeCd: 0, sp: 0, lastHit: null,
    stats: { k: 0, d: 0, h: 0, r: 0 }, ai: null, model: null, rx: 0, rz: 0, ryaw: 0, rpitch: 0, walkPh: 0, hurtT: 0 };
}
function eyeH(e) { return e.state === 'down' ? 0.45 : e.prone ? 0.42 : e.crouch ? 1.05 : 1.62; }
function bodyH(e) { return e.state === 'down' || e.prone ? 0.5 : e.crouch ? 1.2 : 1.85; }
function fwd(yaw, pitch) { const c = Math.cos(pitch); return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; }
function entById(id) { return G && G.ents[id]; }
function alive(e) { return e && e.state === 'alive'; }

// ============================================================ match setup
// cfg: { spies, mercs, diff, time, hostTeam, guestTeam|null, seed }
function setupMatch(cfg, role) {
  rnd = mulberry(cfg.seed);
  G = { cfg, role, ents: [], me: -1, time: cfg.time, over: null, tickets: cfg.spies * 2, nades: [], evSeq: 0, ring: [],
    terms: TERMS.map(() => ({ prog: 0, done: false, hotT: 0, hackT: 0, alertCd: 0 })), lampMask: '', fx: [], t: 0, startT: 3.2, lastSnap: 0,
    lampT: LAMPS.map(() => 0), breakerCd: 0, drones: [], droneSeq: 0 };
  for (const l of LAMPS) { l.alive = true; l.flicker = false; }
  const slots = [];
  const add = (team, human) => {
    const id = slots.length; const pool = team === 'spy' ? SPY_NAMES : MERC_NAMES; const idx = slots.filter(s => s.team === team).length;
    slots.push({ id, team, ctrl: human || 'ai', name: pool[idx % pool.length] });
  };
  for (const team of ['spy', 'merc']) {
    const total = team === 'spy' ? cfg.spies : cfg.mercs;
    let n = 0;
    if (cfg.hostTeam === team) { add(team, 'host'); n++; }
    if (cfg.guestTeam === team) { add(team, 'guest'); n++; }
    for (; n < total; n++) add(team);
  }
  for (const s of slots) {
    const e = makeEnt(s.id, s.team, s.ctrl, s.name);
    if (s.ctrl === 'host') e.name = cfg.hostName || 'You';
    if (s.ctrl === 'guest') e.name = cfg.guestName || 'Friend';
    G.ents.push(e); spawnEnt(e, true);
  }
  for (const e of G.ents) if (e.ctrl === 'ai' && role !== 'guest') e.ai = makeAI(e);
  const mine = G.ents.find(e => e.ctrl === role || (role === 'solo' && e.ctrl === 'host'));
  G.me = mine ? mine.id : 0;
  return G;
}
function spawnEnt(e, first) {
  const pts = e.team === 'spy' ? SPY_SPAWNS : MERC_SPAWNS;
  const same = G.ents.filter(o => o.team === e.team);
  let p;
  if (e.team === 'spy' && first) {
    // split spies across the two insertion corners
    const corner = same.indexOf(e) % 2; const half = pts.filter(q => corner ? q.x > WORLD_W / 2 : q.x < WORLD_W / 2);
    p = half[(same.indexOf(e) >> 1) % half.length] || pts[0];
  } else p = pts[Math.floor(rnd() * pts.length)];
  e.x = p.x + (rnd() - 0.5) * 0.6; e.z = p.z + (rnd() - 0.5) * 0.6;
  e.yaw = e.team === 'spy' ? 0 : Math.PI; e.pitch = 0;
  e.hp = KIT[e.team].hp; e.state = 'alive'; e.ammo = KIT[e.team].wpn.mag; e.reloadT = 0; e.cloakT = 0; e.blindT = 0; e.stunT = 0;
  e.hackTerm = -1; e.reviveId = -1; e.crouch = false; e.sp++; e.rx = e.x; e.rz = e.z; e.ryaw = e.yaw;
  if (!first) e.cd = [Math.min(e.cd[0], 4), Math.min(e.cd[1], 4)];
  if (e.ai) e.ai.reset();
}

// ============================================================ events (host emits; host + guest both play them)
// ring entries: [seq, kind, ...args]
function emitEv(kind, ...args) {
  if (!G) return;
  const ev = [++G.evSeq, kind, ...args];
  if (G.role === 'host') { G.ring.push({ at: G.t, e: ev }); }
  playEv(ev);
}
function feed(text, cls) {
  const f = $('feed'); const d = document.createElement('div'); d.textContent = text; if (cls) d.className = cls;
  f.prepend(d); while (f.children.length > 5) f.lastChild.remove();
  setTimeout(() => d.remove(), 6000);
}
function playEv(ev) {
  const k = ev[1], me = entById(G.me);
  switch (k) {
    case 't': { // tracer: shooterId, x0,y0,z0, x1,y1,z1, hitKind
      const sh = entById(ev[2]);
      if (sh && sh.id === G.me && G.role === 'guest') break; // drew it locally already
      addTracer(ev[3], ev[4], ev[5], ev[6], ev[7], ev[8], sh ? sh.team : 'merc');
      if (sh) { sh.flashT = 0.06; sfx(KIT[sh.team].wpn.snd, ev[3], ev[5]); muzzleFx(sh); if (sh.model && sh.id !== G.me) sh.model.av.fire(); }
      break;
    }
    case 'h': { // hit: victimId, shooterId, fromX, fromZ, head
      const v = entById(ev[2]);
      if (v && v.id === G.me) { hurtFx(ev[4], ev[5]); }
      if (ev[3] === G.me) hitMarker(ev[6]);
      if (v) v.hurtT = 0.15;
      break;
    }
    case 'd': { // downed: victim, by
      const v = entById(ev[2]), b = entById(ev[3]);
      if (v) feed(`${b ? b.name : '?'} downed ${v.name}`, b ? b.team : '');
      if (v) sfx('down', v.x, v.z);
      break;
    }
    case 'k': { // kill: victim, by, how
      const v = entById(ev[2]), b = entById(ev[3]);
      const how = { tk: 'took down', hs: 'headshot', gun: 'eliminated', nade: 'fragged', fin: 'finished', bleed: 'bled out', melee: 'clubbed' }[ev[4]] || 'eliminated';
      if (v) feed(ev[4] === 'bleed' ? `${v.name} bled out` : `${b ? b.name : '?'} ${how} ${v.name}`, b ? b.team : v ? v.team : '');
      if (v && ev[4] === 'tk') sfx('melee', v.x, v.z);
      break;
    }
    case 'r': { const v = entById(ev[2]), b = entById(ev[3]); if (v) feed(`${b ? b.name : '?'} revived ${v.name}`, 'spy'); break; }
    case 'x': explosionFx(ev[2], ev[3], ev[4], 'frag'); sfx('boom', ev[2], ev[4]); break;
    case 'emp': explosionFx(ev[2], ev[3], ev[4], 'emp'); sonarFx(ev[2], ev[4], 'emp'); sfx('flash', ev[2], ev[4]);
      if (me && me.team === 'merc' && Math.hypot(me.x - ev[2], me.z - ev[4]) < EMP_R) banner('EMP', 'Weapon light and radio are down');
      break;
    case 'spw': { const e = entById(ev[2]); if (e) { sfx('ping', e.x, e.z); if (me && me.team === 'merc' && e.id !== G.me) feed(`${e.name} launched a Sparrow`, 'merc'); } break; }
    case 'dr': explosionFx(ev[2], ev[3], ev[4], 'spark'); sfx('lamp', ev[2], ev[4]); if (me && me.team === 'spy') feed('Sparrow down', 'spy'); break;
    case 'pinged': if (ev[2] === G.me) { banner('Sparrow overhead', 'Wardens can see you: break line of sight'); sfx('pinged'); } break;
    case 'rc': { const e = entById(ev[2]); if (e) e.radioT = 1.5; break; }   // a Warden keys the radio
    case 'hunt': { // the call landed
      const e = entById(ev[2]);
      if (me && me.team === 'spy') { banner('Hunted', `${e ? e.name : 'A Warden'} called it in. Break contact.`); sfx('alert'); }
      else if (me) feed(`${e ? e.name : '?'}: "Code Red. Moths in the yard."`, 'merc');
      break;
    }
    case 'm': { // melee/takedown sound
      sfx('melee', ev[2], ev[3]); break;
    }
    case 'cl': { const e = entById(ev[2]); if (e) sfx('cloak', e.x, e.z); break; }
    case 'lamp': { const l = LAMPS[ev[2]]; if (l) sfx('lamp', l.x, l.z); break; }
    case 'lon': { const l = LAMPS[ev[2]]; if (l) sfx('hum', l.x, l.z); break; }
    case 'sw': {
      const b = entById(ev[2]), s = SWITCHES[ev[3]];
      if (s) sfx('breaker', s.x, s.z); sfx('hum');
      feed(`${b ? b.name : '?'} reset the breaker`, b ? b.team : '');
      if (me && b && b.team !== me.team) banner('Lights restored', 'Every lamp in the compound is back on');
      break;
    }
    case 'alert': { // terminal under attack
      const t = TERMS[ev[2]];
      if (me && me.team === 'merc') { banner(`Code Amber · Uplink ${t.name}`, 'Someone is on the console. Get there.'); sfx('alert'); }
      break;
    }
    case 'hk': { // terminal hacked
      const t = TERMS[ev[2]];
      banner(`Uplink ${t.name} breached`, me && me.team === 'spy' ? `${G.terms.filter(x => x.done).length} of ${HACKS_TO_WIN} breached` : 'Hold the rest');
      sfx('hacked'); feed(`Uplink ${t.name} breached`, 'spy');
      break;
    }
    case 'blind': { if (ev[2] === G.me) { const e = entById(G.me); if (e) e.blindT = Math.max(e.blindT, ev[3]); } break; }
  }
}

// ============================================================ physics
function collideCircle(x, z, r) {
  for (let it = 0; it < 3; it++) {
    let moved = false;
    const cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL), cz0 = Math.floor((z - r) / CELL), cz1 = Math.floor((z + r) / CELL);
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const solid = cx < 0 || cz < 0 || cx >= MW || cz >= MH || solidH[cz * MW + cx] > 0;
      if (!solid) continue;
      const inset = cx >= 0 && cz >= 0 && cx < MW && cz < MH && solidH[cz * MW + cx] < WALL_H ? 0.08 : 0;
      const minx = cx * CELL + inset, maxx = (cx + 1) * CELL - inset, minz = cz * CELL + inset, maxz = (cz + 1) * CELL - inset;
      const px = clamp(x, minx, maxx), pz = clamp(z, minz, maxz);
      let dx = x - px, dz = z - pz; const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); x += dx / d * (r - d); z += dz / d * (r - d); }
      else { // center inside: push out along shortest axis
        const l = x - minx, rr = maxx - x, t = z - minz, b = maxz - z, m = Math.min(l, rr, t, b);
        if (m === l) x = minx - r; else if (m === rr) x = maxx + r; else if (m === t) z = minz - r; else z = maxz + r;
      }
      moved = true;
    }
    if (!moved) break;
  }
  // lamp poles
  for (const l of LAMPS) {
    if (l.px == null) continue;
    const dx = x - l.px, dz = z - l.pz, d = Math.hypot(dx, dz), m = r + 0.12;
    if (d < m && d > 1e-6) { x = l.px + dx / d * m; z = l.pz + dz / d * m; }
  }
  return [x, z];
}
function speedOf(e) { const k = KIT[e.team]; let s = e.prone ? k.prone : e.crouch ? k.crouch : e.sprint ? k.sprint : k.walk; if (e.ads && !e.prone) s *= 0.65; if (e.hackTerm >= 0 || e.reviveId >= 0) s *= 0.6; return s; }
// mx, mz: desired world direction (length <= 1)
function moveEnt(e, mx, mz, dt) {
  if (e.state !== 'alive' || e.stunT > 0 || (G && G.startT > 0)) { mx = mz = 0; }
  const len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; }
  if (len < 0.5 || e.crouch) e.sprint = false;
  const sp = speedOf(e);
  const tvx = mx * sp, tvz = mz * sp, a = 1 - Math.exp(-dt * 14);
  e.vx += (tvx - e.vx) * a; e.vz += (tvz - e.vz) * a;
  const [nx, nz] = collideCircle(e.x + e.vx * dt, e.z + e.vz * dt, ENT_R);
  e.x = nx; e.z = nz;
  const v = Math.hypot(e.vx, e.vz); e.moving = v > 0.6;
  e.walkPh += v * dt * 2.2;
}
function separate() {
  const es = G.ents;
  for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
    const a = es[i], b = es[j]; if (a.state === 'dead' || b.state === 'dead') continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = ENT_R * 2;
    if (d < m && d > 1e-4) {
      const p = (m - d) / 2, ux = dx / d, uz = dz / d;
      const ma = a.ctrl === 'guest' ? 0 : 1, mb = b.ctrl === 'guest' ? 0 : 1; // guest owns its own position
      if (ma + mb === 0) continue;
      const fa = ma / (ma + mb) * 2, fb = mb / (ma + mb) * 2;
      [a.x, a.z] = collideCircle(a.x - ux * p * fa, a.z - uz * p * fa, ENT_R);
      [b.x, b.z] = collideCircle(b.x + ux * p * fb, b.z + uz * p * fb, ENT_R);
    }
  }
}

// ============================================================ combat
function rayEnt(e, ox, oy, oz, dx, dy, dz, max) {
  const r = e.state === 'down' ? 0.55 : 0.4, h = bodyH(e);
  const px = ox - e.x, pz = oz - e.z, a = dx * dx + dz * dz;
  if (a < 1e-6) return null;
  const b = 2 * (px * dx + pz * dz), c = px * px + pz * pz - r * r, disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc); let t = (-b - sq) / (2 * a);
  if (t < 0) return null;
  // check entry side, then along the chord for top entry
  for (const tt of [t, (t + (-b + sq) / (2 * a)) / 2]) {
    if (tt > max) continue;
    const y = oy + dy * tt;
    if (y >= 0 && y <= h) return { t: tt, head: e.state !== 'down' && y > h - 0.34 };
  }
  return null;
}
function raySphere(cx, cy, cz, r, ox, oy, oz, dx, dy, dz) {
  const px = ox - cx, py = oy - cy, pz = oz - cz, b = px * dx + py * dy + pz * dz, c = px * px + py * py + pz * pz - r * r, disc = b * b - c;
  if (disc < 0) return -1; const t = -b - Math.sqrt(disc); return t > 0 ? t : -1;
}
// authoritative hitscan. returns end point
function resolveShot(sh, ox, oy, oz, dx, dy, dz) {
  const w = KIT[sh.team].wpn;
  let t = rayWorld(ox, oy, oz, dx, dy, dz, w.range), hit = null, head = false, lamp = -1;
  for (const e of G.ents) {
    if (e === sh || e.team === sh.team || e.state === 'dead') continue;
    const r = rayEnt(e, ox, oy, oz, dx, dy, dz, t); if (r && r.t < t) { t = r.t; hit = e; head = r.head; }
  }
  LAMPS.forEach((l, i) => { if (!l.alive) return; const tl = raySphere(l.x, l.y - 0.05, l.z, 0.36, ox, oy, oz, dx, dy, dz); if (tl > 0 && tl < t) { t = tl; lamp = i; hit = null; } });
  let drone = null;
  if (sh.team === 'spy') for (const d of G.drones) { const td = raySphere(d.x, d.y, d.z, 0.45, ox, oy, oz, dx, dy, dz); if (td > 0 && td < t) { t = td; drone = d; hit = null; lamp = -1; } }
  const ex = ox + dx * t, ey = oy + dy * t, ez = oz + dz * t;
  emitEv('t', sh.id, R1(ox), R1(oy), R1(oz), R1(ex), R1(ey), R1(ez), hit ? (head ? 2 : 1) : lamp >= 0 ? 3 : 0);
  if (hit) damage(hit, w.dmg * (head ? w.head : 1), sh, head ? 'hs' : 'gun', head);
  if (lamp >= 0) breakLamp(lamp, sh);
  if (drone) downDrone(drone, sh);
  noise(sh.x, sh.z, w.noise, sh);
  sh.firedT = sh.team === 'spy' ? 0.5 : 1.2;
  if (sh.cloakT > 0) sh.cloakT = 0;
}
function damage(v, amt, src, how, head) {
  if (!G.host || v.state === 'dead' || G.over) return;
  amt = Math.round(amt);
  emitEv('h', v.id, src ? src.id : -1, src ? R1(src.x) : R1(v.x), src ? R1(src.z) : R1(v.z), head ? 1 : 0);
  v.lastHit = src ? src.id : null;
  if (v.state === 'down') { v.downHp -= amt; if (v.downHp <= 0) kill(v, src, how === 'nade' ? 'nade' : 'fin'); return; }
  v.hp -= amt;
  if (v.ai) v.ai.hurt(src);
  if (v.hp <= 0) {
    v.hp = 0;
    const others = G.ents.some(o => o !== v && o.team === 'spy' && o.state === 'alive');
    if (v.team === 'spy' && how !== 'tk' && others) {
      v.state = 'down'; v.downT = DOWN_TIME; v.downHp = 35; v.crouch = false; v.hackTerm = -1; v.reviveId = -1; v.cloakT = 0;
      emitEv('d', v.id, src ? src.id : -1);
    } else kill(v, src, how);
  }
}
function kill(v, src, how) {
  v.state = 'dead'; v.hp = 0; v.hackTerm = -1; v.reviveId = -1; v.cloakT = 0; v.stats.d++;
  if (src && src !== v && src.team !== v.team) src.stats.k++;
  if (v.team === 'merc') v.respawnT = 6;
  else if (G.tickets > 0) { G.tickets--; v.respawnT = 9; }
  else v.respawnT = -1;
  emitEv('k', v.id, src ? src.id : -1, how);
}
// ---- lamps and the breaker
function breakLamp(i, by, noRelight) {
  const l = LAMPS[i]; if (!l.alive) return;
  l.alive = false; l.flicker = false; G.lampT[i] = LAMP_RESPAWN;
  if (!noRelight) relight();
  emitEv('lamp', i);
  noise(l.x, l.z, 11, null);
}
function restoreLights(e, si) {
  if (G.breakerCd > 0) return;
  G.breakerCd = BREAKER_CD;
  LAMPS.forEach((l, i) => { l.alive = true; l.flicker = false; G.lampT[i] = 0; });
  relight();
  emitEv('sw', e.id, si);
}
function tickLamps(dt) {
  G.breakerCd = Math.max(0, G.breakerCd - dt);
  let ch = false;
  LAMPS.forEach((l, i) => {
    if (l.alive) return;
    G.lampT[i] -= dt; l.flicker = G.lampT[i] < 1.6;
    if (G.lampT[i] <= 0) { l.alive = true; l.flicker = false; ch = true; emitEv('lon', i); }
  });
  if (ch) relight();
}
function noise(x, z, radius, src) { if (G.host) for (const e of G.ents) if (e.ai && e !== src) e.ai.hear(x, z, radius, src); }

function canFire(e) { return e.state === 'alive' && e.fireCd <= 0 && e.reloadT <= 0 && e.ammo > 0 && e.stunT <= 0 && G.startT <= 0 && !G.over; }
function startReload(e) { const w = KIT[e.team].wpn; if (e.reloadT > 0 || e.ammo >= w.mag || e.state !== 'alive') return; e.reloadT = w.reload; if (e.id === G.me) sfx('reload'); }
function tickWeapon(e, dt) {
  e.fireCd -= dt; e.firedT -= dt; e.meleeCd -= dt;
  if (e.reloadT > 0) { e.reloadT -= dt; if (e.reloadT <= 0) { e.reloadT = 0; e.ammo = KIT[e.team].wpn.mag; } }
}
// fire with a computed aim (direction already includes spread)
function consumeShot(e) { const w = KIT[e.team].wpn; e.ammo--; e.fireCd = w.rate; if (e.ammo <= 0) startReload(e); }

// ============================================================ abilities
function useAbility(e, slot, yaw, pitch) {
  if (e.state !== 'alive' || e.stunT > 0 || e.cd[slot] > 0 || G.startT > 0 || G.over) return false;
  const ab = KIT[e.team].ab[slot]; e.cd[slot] = ab.cd;
  const f = fwd(yaw, pitch), ey = eyeH(e);
  switch (ab.key) {
    case 'emp': case 'frag': {
      const sp = ab.key === 'emp' ? 14 : 13;
      G.nades.push({ type: ab.key, owner: e.id, x: e.x + f[0] * 0.5, y: ey - 0.1, z: e.z + f[2] * 0.5, vx: f[0] * sp + e.vx * 0.4, vy: f[1] * sp + 3.5, vz: f[2] * sp + e.vz * 0.4, fuse: ab.key === 'emp' ? 1.1 : 1.7, id: G.evSeq + 1 });
      if (e.cloakT > 0) e.cloakT = 0;
      break;
    }
    case 'camo': e.cloakT = 6; emitEv('cl', e.id); break;
    case 'sparrow': {
      // A Sparrow spotting drone: climbs, flies to where the Warden was looking, and pings agents under it.
      let tx = e.x, tz = e.z; for (let d = 0; d < 16; d += 0.5) { const x = e.x + f[0] / Math.max(0.2, Math.hypot(f[0], f[2])) * d, z = e.z + f[2] / Math.max(0.2, Math.hypot(f[0], f[2])) * d; if (hAt(x, z) >= WALL_H) break; tx = x; tz = z; }
      G.drones.push({ id: ++G.droneSeq, owner: e.id, x: e.x, y: 1.8, z: e.z, tx, tz, life: 9, ping: 0 });
      emitEv('spw', e.id);
      break;
    }
  }
  return true;
}
function tickNades(dt) {
  for (let i = G.nades.length - 1; i >= 0; i--) {
    const n = G.nades[i];
    n.vy -= 18 * dt;
    let nx = n.x + n.vx * dt, ny = n.y + n.vy * dt, nz = n.z + n.vz * dt;
    if (hAt(nx, nz) > ny) {
      if (hAt(nx, n.z) > ny) { n.vx *= -0.4; nx = n.x; }
      if (hAt(n.x, nz) > ny) { n.vz *= -0.4; nz = n.z; }
      if (hAt(nx, nz) > ny) { if (n.vy < 0) { ny = hAt(nx, nz) + 0.08; n.vy *= -0.3; n.vx *= 0.6; n.vz *= 0.6; } else { nx = n.x; nz = n.z; } }
    }
    if (ny < 0.08) { ny = 0.08; n.vy = Math.abs(n.vy) * 0.3; n.vx *= 0.65; n.vz *= 0.65; }
    n.x = nx; n.y = ny; n.z = nz; n.fuse -= dt;
    if (n.fuse <= 0) { G.nades.splice(i, 1); detonate(n); }
  }
}
function detonate(n) {
  const own = entById(n.owner);
  if (n.type === 'frag') {
    emitEv('x', R1(n.x), R1(n.y), R1(n.z));
    for (const e of G.ents) {
      if (e.state === 'dead' || (own && e.team === own.team && e !== own)) continue;
      const d = Math.hypot(e.x - n.x, e.z - n.z); if (d > 5.5) continue;
      if (!los3(n.x, n.y + 0.3, n.z, e.x, 0.9, e.z, 0.2)) continue;
      damage(e, (e === own ? 0.4 : 1) * (90 * (1 - d / 5.5) + 15), own, 'nade');
    }
    let any = false; LAMPS.forEach((l, i) => { if (l.alive && Math.hypot(l.x - n.x, l.z - n.z) < 3) { breakLamp(i, own, true); any = true; } }); if (any) relight();
    noise(n.x, n.z, 40, own);
  } else {
    // EMP: lamps and weapon lights die, radios jam, drones drop, Wardens close by lose a second
    emitEv('emp', R1(n.x), R1(n.y), R1(n.z));
    let any = false;
    LAMPS.forEach((l, i) => { if (l.alive && Math.hypot(l.x - n.x, l.z - n.z) < EMP_R) { breakLamp(i, own, true); any = true; } });
    if (any) relight();
    for (const d of G.drones.slice()) if (Math.hypot(d.x - n.x, d.z - n.z) < EMP_R + 2) downDrone(d, own);
    for (const e of G.ents) {
      if (e.team !== 'merc' || e.state !== 'alive') continue;
      const d = Math.hypot(e.x - n.x, e.z - n.z); if (d > EMP_R) continue;
      e.lightOff = 8; e.jamT = 8; e.stunT = Math.max(e.stunT, d < EMP_R * 0.5 ? 1.4 : 0.6);
      if (e.ai) e.ai.jammed();
    }
    noise(n.x, n.z, 14, own);
  }
}
function downDrone(d, by) {
  const i = G.drones.indexOf(d); if (i < 0) return;
  G.drones.splice(i, 1); emitEv('dr', R1(d.x), R1(d.y), R1(d.z));
  if (by) noise(d.x, d.z, 10, by);
}
function tickDrones(dt) {
  for (const d of G.drones.slice()) {
    d.life -= dt; if (d.life <= 0) { downDrone(d, null); continue; }
    d.y += (6.5 - d.y) * Math.min(1, dt * 1.5);
    const dx = d.tx - d.x, dz = d.tz - d.z, l = Math.hypot(dx, dz); if (l > 0.2) { d.x += dx / l * Math.min(l, 6 * dt); d.z += dz / l * Math.min(l, 6 * dt); }
    d.ping -= dt;
    if (d.ping <= 0 && d.y > 4) {
      d.ping = 0.5;
      for (const s of G.ents) if (s.team === 'spy' && s.state !== 'dead' && Math.hypot(s.x - d.x, s.z - d.z) < 13 && !(s.cloakT > 0 && s.prone)) {
        if (s.revealT <= 0 && s.id === G.me) emitEv('pinged', s.id);
        if (s.revealT <= 0 && s.ctrl === 'guest') emitEv('pinged', s.id);
        s.revealT = 1.6; for (const m of G.ents) if (m.ai && m.team === 'merc') m.ai.know(s, 0.6);
      }
    }
  }
}
// ============================================================ interaction
function useTarget(e) {
  if (!e || e.state !== 'alive') return null;
  const f = fwd(e.yaw, 0);
  let best = null, bd = 99;
  const consider = (kind, obj, d) => { if (d < bd) { bd = d; best = { kind, obj }; } };
  for (const o of G.ents) {
    if (o === e || o.state === 'dead') continue;
    const dx = o.x - e.x, dz = o.z - e.z, d = Math.hypot(dx, dz); if (d > USE_R) continue;
    const front = (dx * f[0] + dz * f[2]) / Math.max(d, 0.01);
    if (e.team === 'spy') {
      if (o.team === 'spy' && o.state === 'down') consider('revive', o, d - 0.5);
      else if (o.team === 'merc' && o.state === 'alive' && front > 0.35) consider('tk', o, d - 1);
    } else {
      if (o.team === 'spy' && o.state === 'down') consider('finish', o, d - 0.5);
      else if (o.team === 'spy' && o.state === 'alive' && front > 0.35 && (o.cloakT <= 0 || d < 1.2)) consider('melee', o, d - 1);
    }
  }
  if (G.breakerCd <= 0 && LAMPS.some(l => !l.alive)) SWITCHES.forEach((s, i) => { const d = Math.hypot(s.ux - e.x, s.uz - e.z); if (d < 1.5) consider('switch', i, d); });
  if (e.team === 'spy') TERMS.forEach((t, i) => { const d = Math.hypot(t.x - e.x, t.z - e.z); if (d < USE_R + 0.4 && !G.terms[i].done) consider('hack', i, d); });
  return best;
}
function behind(attacker, victim) {
  const f = fwd(victim.yaw, 0), dx = attacker.x - victim.x, dz = attacker.z - victim.z, d = Math.hypot(dx, dz) || 1;
  return (f[0] * dx + f[2] * dz) / d < 0.25 || victim.blindT > 0 || victim.stunT > 0;
}
function doUse(e) {
  if (G.startT > 0 || G.over) return;
  if (e.hackTerm >= 0) { e.hackTerm = -1; return; } // toggle off
  const u = useTarget(e); if (!u) return;
  switch (u.kind) {
    case 'hack': e.hackTerm = u.obj; e.reviveId = -1; break;
    case 'revive': e.reviveId = u.obj.id; e.reviveProg = 0; e.hackTerm = -1; break;
    case 'tk': {
      if (e.meleeCd > 0) return; e.meleeCd = 1.0;
      const v = u.obj; emitEv('m', R1(v.x), R1(v.z));
      if (behind(e, v)) { kill(v, e, 'tk'); }
      else { damage(v, 50, e, 'melee'); v.stunT = Math.max(v.stunT, 1.0); }
      if (e.cloakT > 0) e.cloakT = 0;
      noise(e.x, e.z, 6, e);
      break;
    }
    case 'switch': restoreLights(e, u.obj); break;
    case 'finish': kill(u.obj, e, 'fin'); emitEv('m', R1(u.obj.x), R1(u.obj.z)); break;
    case 'melee': {
      if (e.meleeCd > 0) return; e.meleeCd = 1.0;
      emitEv('m', R1(u.obj.x), R1(u.obj.z)); damage(u.obj, 45, e, 'melee'); u.obj.stunT = Math.max(u.obj.stunT, 0.5); break;
    }
  }
}

// ============================================================ host simulation step
function hostTick(dt) {
  G.t += dt;
  if (G.startT > 0) G.startT -= dt;
  else if (!G.over) G.time -= dt;
  for (const e of G.ents) {
    tickWeapon(e, dt);
    e.cd[0] = Math.max(0, e.cd[0] - dt); e.cd[1] = Math.max(0, e.cd[1] - dt);
    e.cloakT = Math.max(0, e.cloakT - dt); e.blindT = Math.max(0, e.blindT - dt); e.lightOff = Math.max(0, e.lightOff - dt); e.jamT = Math.max(0, e.jamT - dt); e.stunT = Math.max(0, e.stunT - dt);
    e.revealT = Math.max(0, e.revealT - dt); e.hurtT = Math.max(0, e.hurtT - dt);
    if (e.state === 'down') {
      e.downT -= dt; if (e.downT <= 0) kill(e, entById(e.lastHit), 'bleed');
      else if (!G.ents.some(o => o.team === 'spy' && o.state === 'alive')) kill(e, entById(e.lastHit), 'bleed');
    }
    if (e.state === 'dead' && e.respawnT > 0) { e.respawnT -= dt; if (e.respawnT <= 0) spawnEnt(e, false); }
    // continuous actions
    if (e.state !== 'alive') { e.hackTerm = -1; e.reviveId = -1; }
    if (e.hackTerm >= 0) {
      const t = TERMS[e.hackTerm], st = G.terms[e.hackTerm];
      if (st.done || Math.hypot(t.x - e.x, t.z - e.z) > USE_R + 0.6 || e.stunT > 0) e.hackTerm = -1;
      else {
        const crew = G.ents.filter(o => o.hackTerm === e.hackTerm).length;
        st.prog += dt / HACK_TIME * (crew > 1 ? 0.8 : 1); st.hotT = 1; st.hackT += dt;
        if (Math.floor(st.prog * 40) !== Math.floor((st.prog - dt / HACK_TIME) * 40)) sfx('hack', t.x, t.z);
        if (st.hackT > 1.2 && st.alertCd <= 0) { st.alertCd = 14; emitEv('alert', e.hackTerm); for (const m of G.ents) if (m.ai && m.team === 'merc') m.ai.alarm(e.hackTerm); }
        if (st.prog >= 1) {
          st.prog = 1; st.done = true;
          for (const o of G.ents) if (o.hackTerm === e.hackTerm) { o.hackTerm = -1; o.stats.h++; }
          emitEv('hk', TERMS.indexOf(t));
        }
      }
    }
    if (e.reviveId >= 0) {
      const v = entById(e.reviveId);
      if (!v || v.state !== 'down' || Math.hypot(v.x - e.x, v.z - e.z) > USE_R + 0.6 || e.stunT > 0) e.reviveId = -1;
      else {
        e.reviveProg += dt / REVIVE_TIME; v.downT = Math.max(v.downT, 4);
        if (e.reviveProg >= 1) { v.state = 'alive'; v.hp = 50; e.reviveId = -1; e.stats.r++; emitEv('r', v.id, e.id); }
      }
    }
  }
  for (const st of G.terms) { st.hotT = Math.max(0, st.hotT - dt); st.alertCd -= dt; if (st.hotT <= 0) st.hackT = 0; }
  tickNades(dt);
  tickDrones(dt);
  tickLamps(dt);
  separate();
  // win conditions
  if (!G.over && G.startT <= 0) {
    const hacked = G.terms.filter(t => t.done).length;
    const spiesLeft = G.ents.some(e => e.team === 'spy' && (e.state !== 'dead' || e.respawnT > 0));
    if (hacked >= HACKS_TO_WIN) endMatch('spy', `${hacked} uplinks breached. In and out before sunrise.`);
    else if (!spiesLeft) endMatch('merc', 'Every agent in the yard is down. The night shift holds.');
    else if (G.time <= 0) endMatch('merc', 'The Batch Window closed before the upload finished.');
  }
}
function endMatch(winner, why) {
  G.over = { w: winner, why, t: G.t };
  G.time = Math.max(0, G.time);
}
