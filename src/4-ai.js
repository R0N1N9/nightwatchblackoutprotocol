// ============================================================ navigation
const NAV_N = MW * MH;
const navG = new Float32Array(NAV_N), navF = new Float32Array(NAV_N), navFrom = new Int32Array(NAV_N), navStamp = new Int32Array(NAV_N), navClosed = new Int32Array(NAV_N);
let navRun = 0;
function nearestWalkable(cx, cy) {
  if (walkable(cx, cy)) return [cx, cy];
  for (let r = 1; r < 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (walkable(cx + dx, cy + dy)) return [cx + dx, cy + dy];
  return [cx, cy];
}
function astar(sx, sz, tx, tz, costFn) {
  let [ax, ay] = nearestWalkable(Math.floor(sx / CELL), Math.floor(sz / CELL));
  let [bx, by] = nearestWalkable(Math.floor(tx / CELL), Math.floor(tz / CELL));
  const s = ay * MW + ax, goal = by * MW + bx;
  navRun++;
  const heap = [s]; navG[s] = 0; navF[s] = 0; navFrom[s] = -1; navStamp[s] = navRun;
  const push = i => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (navF[heap[p]] <= navF[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = k * 2 + 1, r = l + 1; let m = k; if (l < heap.length && navF[heap[l]] < navF[heap[m]]) m = l; if (r < heap.length && navF[heap[r]] < navF[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  let found = false, iter = 0;
  while (heap.length && iter++ < 4000) {
    const cur = pop(); if (navClosed[cur] === navRun) continue; navClosed[cur] = navRun;
    if (cur === goal) { found = true; break; }
    const cx = cur % MW, cy = (cur / MW) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy; if (!walkable(nx, ny)) continue;
      if (dx && dy && (!walkable(cx + dx, cy) || !walkable(cx, cy + dy))) continue;
      const ni = ny * MW + nx; if (navClosed[ni] === navRun) continue;
      const step = (dx && dy ? 1.414 : 1) * (1 + (costFn ? costFn(ni) : 0));
      const g = navG[cur] + step;
      if (navStamp[ni] !== navRun || g < navG[ni]) {
        navStamp[ni] = navRun; navG[ni] = g; navFrom[ni] = cur;
        const hx = Math.abs(nx - bx), hy = Math.abs(ny - by); navF[ni] = g + (Math.max(hx, hy) + 0.414 * Math.min(hx, hy));
        push(ni);
      }
    }
  }
  if (!found) return [];
  const cells = []; for (let c = goal; c !== -1 && c !== s; c = navFrom[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map(c => [(c % MW + 0.5) * CELL, (((c / MW) | 0) + 0.5) * CELL]);
  if (pts.length) pts[pts.length - 1] = [tx, tz].map((v, i) => walkable(Math.floor(tx / CELL), Math.floor(tz / CELL)) ? v : pts[pts.length - 1][i]);
  return pts;
}
function clearWalk(x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.3), r = ENT_R + 0.05;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    if (hAt(x - r, z - r) || hAt(x + r, z - r) || hAt(x - r, z + r) || hAt(x + r, z + r)) return false;
  }
  return true;
}
function yawTo(dx, dz) { return Math.atan2(-dx, -dz); }

// ============================================================ perception
// how visible spy s is to hunter m right now (0 = not at all)
function visibility(m, s) {
  if (s.state === 'dead' || m.state !== 'alive' || m.blindT > 0) return 0;
  const dx = s.x - m.x, dz = s.z - m.z, d = Math.hypot(dx, dz);
  if (d > 42) return 0;
  const rel = Math.abs(angDiff(m.yaw, yawTo(dx, dz)));
  const close = d < 1.8;
  if (rel > 1.05 && !close) return 0;
  const my = eyeH(m), top = bodyH(s);
  if (!los3(m.x, my, m.z, s.x, top * 0.65, s.z) && !los3(m.x, my, m.z, s.x, top - 0.12, s.z)) return 0;
  let L = lightCached(s.x, s.z);
  if (rel < 0.38 && d < 18 && m.lightOff <= 0) L = Math.max(L, 0.95 - d / 28);   // in the weapon light
  if (s.hackTerm >= 0) L = Math.max(L, 0.55);                   // lit by the terminal screen
  let v = (0.12 + L) * (s.prone ? 0.32 : s.crouch ? 0.5 : 1) * (s.sprint ? 1.6 : s.moving || s.hackTerm >= 0 ? 1 : 0.6) * clamp(1.35 - d / 24, 0.08, 1.35);
  if (s.state === 'down') v *= 0.8;
  if (s.firedT > 0) v += 0.7 * clamp(1.2 - d / 40, 0, 1);
  if (s.cloakT > 0) v *= d < 2.2 ? 0.5 : 0.05;
  if (rel > 0.7) v *= 0.5;
  if (close) v = Math.max(v, 1.2);
  return v;
}

// ============================================================ bots
function makeAI(e) { return e.team === 'merc' ? new HunterBot(e) : new SpyBot(e); }
class Bot {
  constructor(e) { this.e = e; this.reset(); }
  get d() { return DIFF[G.cfg.diff]; }
  reset() {
    const e = this.e;
    this.path = []; this.goal = null; this.repathT = 0; this.thinkT = rnd() * 0.3; this.stuckT = 0; this.lastX = e.x; this.lastZ = e.z;
    this.state = 'idle'; this.target = -1; this.known = {}; this.aimYaw = e.yaw; this.aimPitch = 0; this.reactT = 0; this.burst = 0; this.pauseT = 0;
    this.strafe = 0; this.strafeT = 0; this.lookOff = 0; this.waitT = 0; this.meter = {}; this.seeT = {}; this.costFn = null;
    this.wantCrouch = false; this.wantSprint = false; this.moveScale = 1;
  }
  goTo(x, z, costFn) {
    if (this.goal && Math.hypot(this.goal[0] - x, this.goal[1] - z) < 1.2 && this.path.length && this.repathT > 0) return;
    this.goal = [x, z]; this.costFn = costFn || null;
    this.path = astar(this.e.x, this.e.z, x, z, costFn); this.repathT = 1.5 + rnd();
  }
  arrived(r = 1.2) { return !this.goal || Math.hypot(this.goal[0] - this.e.x, this.goal[1] - this.e.z) < r; }
  stop() { this.goal = null; this.path = []; }
  // returns desired move direction toward current goal
  steer(dt) {
    const e = this.e; this.repathT -= dt;
    if (!this.goal) return [0, 0];
    if (this.repathT <= 0) { this.path = astar(e.x, e.z, this.goal[0], this.goal[1], this.costFn); this.repathT = 1.5 + rnd(); }
    while (this.path.length > 1 && clearWalk(e.x, e.z, this.path[1][0], this.path[1][1])) this.path.shift();
    let wp = this.path[0];
    if (wp && Math.hypot(wp[0] - e.x, wp[1] - e.z) < 0.45) { this.path.shift(); wp = this.path[0]; }
    if (!wp) { const gx = this.goal[0] - e.x, gz = this.goal[1] - e.z; if (Math.hypot(gx, gz) < 0.5) return [0, 0]; wp = this.goal; }
    // stuck detection
    this.stuckT += dt;
    if (this.stuckT > 1.2) { const m = Math.hypot(e.x - this.lastX, e.z - this.lastZ); this.stuckT = 0; this.lastX = e.x; this.lastZ = e.z; if (m < 0.3) { this.repathT = 0; this.strafe = rnd() < 0.5 ? -1 : 1; this.strafeT = 0.6; } }
    const dx = wp[0] - e.x, dz = wp[1] - e.z, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  turn(yaw, pitch, dt, rate) {
    const e = this.e, r = (rate || this.d.turn) * dt;
    e.yaw += clamp(angDiff(e.yaw, yaw), -r, r); e.pitch += clamp(pitch - e.pitch, -r, r);
  }
  aimAt(o, dt, headBias) {
    const e = this.e, ey = eyeH(e), ty = o.state === 'down' ? 0.3 : bodyH(o) * (headBias ? 0.88 : 0.62);
    const lead = 0.12, tx = o.x + o.vx * lead, tz = o.z + o.vz * lead;
    const dx = tx - e.x, dz = tz - e.z, h = Math.hypot(dx, dz);
    const yaw = yawTo(dx, dz), pitch = Math.atan2(ty - ey, h);
    this.turn(yaw, pitch, dt);
    return Math.abs(angDiff(e.yaw, yaw)) + Math.abs(pitch - e.pitch);
  }
  shoot(spreadMul) {
    const e = this.e; if (!canFire(e)) return;
    const s = this.d.spread * (spreadMul || 1) * (e.moving ? 1.4 : 1);
    const f = fwd(e.yaw + (rnd() - 0.5) * 2 * s, e.pitch + (rnd() - 0.5) * 2 * s * 0.7);
    consumeShot(e);
    resolveShot(e, e.x, eyeH(e) - 0.05, e.z, f[0], f[1], f[2]);
  }
  throwAt(slot, x, z) {
    const e = this.e, dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz);
    const yaw = yawTo(dx, dz), pitch = clamp(-0.25 + d * 0.028, -0.3, 0.75);
    e.yaw = yaw; useAbility(e, slot, yaw, pitch);
  }
  apply(dt, mx, mz) {
    const e = this.e;
    if (this.strafeT > 0) { this.strafeT -= dt; const r = [Math.cos(e.yaw), -Math.sin(e.yaw)]; mx += r[0] * this.strafe * 0.8; mz += r[1] * this.strafe * 0.8; }
    e.crouch = this.wantCrouch; e.sprint = this.wantSprint && !e.crouch;
    moveEnt(e, mx * this.moveScale, mz * this.moveScale, dt);
  }
  hear() {} hurt() {} know() {} alarm() {} blinded() {} jammed() {}
  icon() { return 0; }
}

class HunterBot extends Bot {
  reset() { super.reset(); this.state = 'patrol'; this.patrolT = 0; this.searchT = 0; this.investigate = null; this.lostT = 0; }
  know(s, strength) {
    const k = this.known[s.id] = { x: s.x, z: s.z, t: G.t };
    if (this.target < 0 || !entById(this.target) || entById(this.target).state === 'dead' || strength >= 1) this.target = s.id;
    if (this.state !== 'engage') { this.state = 'hunt'; this.searchT = 0; }
    if (strength >= 1) this.meter[s.id] = Math.max(this.meter[s.id] || 0, 1);
    return k;
  }
  hear(x, z, radius, src) {
    if (src && src.team === 'merc') return;
    const d = Math.hypot(x - this.e.x, z - this.e.z); if (d > radius) return;
    if (this.state === 'engage') return;
    if (src && d < radius * 0.5) { this.know(src, 0.4); return; }
    this.investigate = [x + (rnd() - 0.5) * 3, z + (rnd() - 0.5) * 3]; this.state = 'investigate'; this.searchT = 0;
  }
  hurt(src) { if (src && src.team === 'spy') { this.know(src, 1); this.reactT = Math.min(this.reactT, 0.15); } }
  alarm(ti) {
    if (this.state === 'engage') return;
    const t = TERMS[ti], mine = Math.hypot(t.x - this.e.x, t.z - this.e.z);
    const free = G.ents.filter(m => m.team === 'merc' && m.ai && m.state === 'alive' && m.ai.state !== 'engage');
    const rank = free.filter(m => Math.hypot(t.x - m.x, t.z - m.z) < mine).length;
    if (rank < [2, 2, 3][G.cfg.diff]) { this.investigate = [t.x + (rnd() - 0.5) * 2, t.z + 2]; this.state = 'investigate'; this.searchT = 0; this.rush = true; }
  }
  blinded() { this.reactT = 0.6; this.burst = 0; }
  jammed() { this.reactT = 0.8; this.burst = 0; this.radioT = 0; }
  // alert ladder icon for agents: 1 suspicious (?), 2 detected (!), 3 radioing it in
  icon() { if (this.radioT > 0) return 3; if (this.state === 'engage') return 2; let m = 0; for (const k in this.meter) m = Math.max(m, this.meter[k]); return m > 0.3 || this.state === 'hunt' || this.state === 'investigate' ? 1 : 0; }
  update(dt) {
    const e = this.e;
    if (e.state !== 'alive') return;
    const D = this.d;
    // ---- perceive
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      const tick = 0.12; this.thinkT = tick;
      for (const s of G.ents) {
        if (s.team !== 'spy' || s.state === 'dead') { delete this.meter[s.id]; continue; }
        const v = visibility(e, s);
        let m = this.meter[s.id] || 0;
        m = v > 0 ? Math.min(1.6, m + v * D.detect * tick) : Math.max(0, m - 0.25 * tick);
        this.meter[s.id] = m;
        if (v > 0 && m >= 1) {
          if (this.seeT[s.id] == null || G.t - this.seeT[s.id] > 1.5) this.reactT = Math.max(this.reactT, D.react);
          this.seeT[s.id] = G.t; this.know(s, 1);
          if (this.state !== 'engage') this.state = 'engage';
          // key the radio: the call lands 1.5 s later unless the Warden drops or gets jammed first (the canon alert ladder)
          if (!(this.radioT > 0) && e.jamT <= 0 && (this.calledT == null || G.t - this.calledT > 12)) { this.radioT = 1.5; this.radioOn = s.id; emitEv('rc', e.id); }
        }
        if (s.revealT > 0) this.know(s, 0.5);
      }
      // send someone to a breaker when the compound is going dark
      const out = LAMPS.filter(l => !l.alive).length;
      if ((this.state === 'patrol' || this.state === 'investigate') && G.breakerCd <= 0 && out >= (G.cfg.diff === 2 ? 1 : 2) && !G.ents.some(m => m.ai && m.ai.state === 'switch')) {
        let bi = -1, bd = 34; SWITCHES.forEach((s, i) => { const d = Math.hypot(s.ux - e.x, s.uz - e.z); if (d < bd) { bd = d; bi = i; } });
        if (bi >= 0 && rnd() < 0.12) { this.state = 'switch'; this.swIdx = bi; this.goal = null; }
      }
      const tg = entById(this.target);
      if (this.target >= 0 && (!tg || tg.state === 'dead')) { this.target = -1; if (this.state === 'engage' || this.state === 'hunt') { this.state = 'patrol'; this.goal = null; } }
    }
    if (this.radioT > 0) {
      this.radioT -= dt;
      if (e.jamT > 0) this.radioT = 0;
      else if (this.radioT <= 0) {
        this.calledT = G.t; const s = entById(this.radioOn);
        if (s && s.state !== 'dead') { for (const o of G.ents) if (o.ai && o.team === 'merc' && o.state === 'alive' && o !== e) o.ai.know(s, 0.6); s.revealT = Math.max(s.revealT, 2); }
        emitEv('hunt', e.id);
      }
    }
    if (e.blindT > 0) { // stagger
      this.turn(e.yaw + Math.sin(G.t * 3 + e.id) * 0.6, -0.2, dt, 1.5); this.apply(dt, 0, 0); return;
    }
    this.reactT -= dt;
    let mv = [0, 0]; this.wantCrouch = false; this.wantSprint = false; this.moveScale = 1;
    const tg = entById(this.target);
    const seen = tg && this.seeT[tg.id] != null && G.t - this.seeT[tg.id] < 0.35;
    if (this.state === 'engage' && tg) {
      const dx = tg.x - e.x, dz = tg.z - e.z, d = Math.hypot(dx, dz);
      if (seen) {
        this.lostT = 0;
        const err = this.aimAt(tg, dt, G.cfg.diff === 2 && rnd() < 0.3);
        if (tg.state === 'down') {
          this.goTo(tg.x, tg.z); mv = this.steer(dt);
          if (d < 1.8) { mv = [0, 0]; doUse(e); }
          else if (d > 6 && err < 0.1 && this.reactT <= 0) this.shoot(0.8);
        } else {
          if (d < 1.7 && e.meleeCd <= 0) doUse(e);
          if (err < 0.12 + 0.6 / Math.max(d, 1) && this.reactT <= 0) {
            if (this.pauseT > 0) this.pauseT -= dt;
            else { this.shoot(); if (e.fireCd > 0 && e.fireCd >= KIT.merc.wpn.rate - dt) { this.burst++; if (this.burst > 4 + rnd() * 6) { this.burst = 0; this.pauseT = 0.25 + rnd() * 0.35; } } }
          }
          // keep useful distance
          if (d > 13) { this.goTo(tg.x, tg.z); mv = this.steer(dt); this.moveScale = 0.8; }
          else if (d < 4) { mv = [-dx / d * 0.6, -dz / d * 0.6]; }
          this.strafeT -= dt; if (this.strafeT <= -0.8 && rnd() < 0.03) { this.strafe = rnd() < 0.5 ? -1 : 1; this.strafeT = 0.5 + rnd() * 0.6; }
          if (e.ammo < 6 && d > 10 && rnd() < 0.02) startReload(e);
        }
      } else {
        this.lostT += dt;
        const k = this.known[tg.id];
        if (k) {
          // grenade the last known position
          const kd = Math.hypot(k.x - e.x, k.z - e.z);
          if (this.lostT > 0.7 && this.lostT < 4 && e.cd[0] <= 0 && kd > 6 && kd < 20 && rnd() < 0.02 * (1 + G.cfg.diff)) this.throwAt(0, k.x, k.z);
          if (this.lostT > 1.5 && e.cd[1] <= 0 && kd < 26 && rnd() < 0.015 * (1 + G.cfg.diff)) useAbility(e, 1, e.yaw, 0);
          this.goTo(k.x, k.z); mv = this.steer(dt); this.wantSprint = kd > 8;
          const dx2 = k.x - e.x, dz2 = k.z - e.z; this.turn(yawTo(dx2, dz2), 0, dt);
        }
        if (this.lostT > 2.5) { this.state = 'hunt'; this.searchT = 0; }
      }
    } else if (this.state === 'hunt' && tg) {
      const k = this.known[tg.id];
      if (!k || G.t - k.t > 14) { this.state = 'patrol'; this.goal = null; }
      else {
        if (e.cd[1] <= 0 && rnd() < 0.006 * (1 + G.cfg.diff)) useAbility(e, 1, e.yaw, 0);
        if (Math.hypot(k.x - e.x, k.z - e.z) > 1.5) { this.goTo(k.x, k.z); mv = this.steer(dt); this.wantSprint = G.t - k.t < 4; this.faceMove(mv, dt, 0.6); }
        else { this.searchT += dt; this.turn(e.yaw + 1.2, 0, dt, 1.6); if (this.searchT > 3) { this.state = 'patrol'; this.goal = null; } }
      }
    } else if (this.state === 'investigate' && this.investigate) {
      const [ix, iz] = this.investigate;
      if (Math.hypot(ix - e.x, iz - e.z) > 1.4) { this.goTo(ix, iz); mv = this.steer(dt); this.wantSprint = !!this.rush; this.faceMove(mv, dt, 0.7); }
      else { this.rush = false; this.searchT += dt; this.turn(e.yaw + 1.4, Math.sin(G.t) * 0.1, dt, 1.5); if (this.searchT > 3.5) { this.state = 'patrol'; this.goal = null; } }
    } else if (this.state === 'switch') {
      const s = SWITCHES[this.swIdx];
      if (!s || G.breakerCd > 0 || !LAMPS.some(l => !l.alive)) { this.state = 'patrol'; this.goal = null; }
      else if (Math.hypot(s.ux - e.x, s.uz - e.z) > 0.9) { this.goTo(s.ux, s.uz); mv = this.steer(dt); this.wantSprint = true; this.faceMove(mv, dt, 0.2); }
      else { this.turn(yawTo(s.x - e.x, s.z - e.z), 0, dt, 6); doUse(e); }
    } else {
      this.state = 'patrol';
      this.patrolT -= dt;
      if (!this.goal || this.arrived(1.3) || this.patrolT <= 0) {
        if (this.goal && this.arrived(1.3) && this.waitT <= 0) this.waitT = 1 + rnd() * 2;
        this.waitT -= dt;
        if (this.waitT <= 0) {
          const open = TERMS.filter((t, i) => !G.terms[i].done);
          const mercs = G.ents.filter(m => m.team === 'merc' && m.ai);
          let p;
          if (!this.started && open.length) { this.started = true; const t = open[mercs.indexOf(e) % open.length]; p = { x: t.x, z: t.z + 2.5 }; }
          else if (open.length && rnd() < 0.5) { const t = open[Math.floor(rnd() * open.length)]; p = { x: t.x + (rnd() - 0.5) * 6, z: t.z + 2.5 + (rnd() - 0.5) * 4 }; }
          else p = PATROL[Math.floor(rnd() * PATROL.length)];
          this.goTo(p.x + (rnd() - 0.5) * 2, p.z + (rnd() - 0.5) * 2); this.patrolT = 25;
        }
        else this.turn(e.yaw + 0.9, 0, dt, 0.9);
      }
      if (this.waitT <= 0) { mv = this.steer(dt); this.moveScale = 0.75; this.faceMove(mv, dt, 0.5); }
    }
    this.apply(dt, mv[0], mv[1]);
  }
  faceMove(mv, dt, sweep) {
    if (!mv[0] && !mv[1]) return;
    this.lookOff = Math.sin(G.t * 0.9 + this.e.id * 2) * sweep;
    this.turn(yawTo(mv[0], mv[1]) + this.lookOff, Math.sin(G.t * 0.7) * 0.05 - 0.05, dt, Math.min(this.d.turn, 3.2));
  }
}

class SpyBot extends Bot {
  reset() { super.reset(); this.state = 'objective'; this.termT = 0; this.term = -1; this.hide = null; this.hideT = 0; this.stalk = -1; this.fleeT = 0; }
  hurt(src) { if (src) { this.threat = src.id; this.threatT = G.t; } }
  // hunters this spy knows about
  scan() {
    const e = this.e, out = [];
    for (const m of G.ents) {
      if (m.team !== 'merc' || m.state !== 'alive') continue;
      const d = Math.hypot(m.x - e.x, m.z - e.z);
      const sees = d < 30 && los3(e.x, eyeH(e), e.z, m.x, 1.5, m.z);
      if (!sees && d > 11) continue;
      const aware = m.ai ? (m.ai.target === e.id && m.ai.state === 'engage') || (m.ai.meter[e.id] || 0) > 0.55 : visibility(m, e) > 0.3;
      out.push({ m, d, sees, aware: aware || (this.threat === m.id && G.t - this.threatT < 2) });
    }
    return out;
  }
  pickHide(threats) {
    const e = this.e; let best = null, bs = -1e9;
    for (let i = 0; i < 28; i++) {
      const cx = Math.floor(e.x / CELL + (rnd() - 0.5) * 18), cy = Math.floor(e.z / CELL + (rnd() - 0.5) * 18);
      if (!walkable(cx, cy)) continue;
      const x = (cx + 0.5) * CELL, z = (cy + 0.5) * CELL;
      let s = -cellLight[cy * MW + cx] * 10 - Math.hypot(x - e.x, z - e.z) * 0.12;
      for (const t of threats) { const d = Math.hypot(x - t.m.x, z - t.m.z); s += Math.min(d, 20) * 0.35; if (los3(t.m.x, 1.6, t.m.z, x, 0.8, z)) s -= 9; }
      if (s > bs) { bs = s; best = [x, z]; }
    }
    return best;
  }
  update(dt) {
    const e = this.e;
    if (e.state !== 'alive') { this.hide = null; return; }
    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT = 0.2; this.threats = this.scan(); }
    const threats = this.threats || [];
    const aware = threats.filter(t => t.aware).sort((a, b) => a.d - b.d);
    const near = threats.filter(t => t.d < 14);
    let mv = [0, 0]; this.wantCrouch = near.length > 0; this.wantSprint = false; this.moveScale = 1;
    const costFn = i => cellLight[i] * 5 + (threats.some(t => Math.hypot((i % MW + 0.5) * CELL - t.m.x, (((i / MW) | 0) + 0.5) * CELL - t.m.z) < 7) ? 6 : 0);
    const takedownOK = t => t.m.stunT > 0 || behind(e, t.m);
    this.reactT -= dt;
    // ---- 1) revive a downed teammate
    const downed = G.ents.filter(o => o.team === 'spy' && o.state === 'down' && Math.hypot(o.x - e.x, o.z - e.z) < 32).sort((a, b) => Math.hypot(a.x - e.x, a.z - e.z) - Math.hypot(b.x - e.x, b.z - e.z))[0];
    const fight = aware[0];
    if (e.reviveId >= 0) { this.wantCrouch = true; this.apply(dt, 0, 0); if (fight && fight.d < 8) e.reviveId = -1; return; }
    if (fight) {
      const m = fight.m, d = fight.d;
      e.hackTerm = -1;
      // flash then close in
      if (e.cd[0] <= 0 && d < 13 && d > 2.5 && fight.sees && m.jamT <= 0) { this.throwAt(0, m.x, m.z); this.rushT = 2.8; }
      if ((this.rushT > 0 || takedownOK(fight)) && d < 9 && (m.stunT > 0 || m.jamT > 6 || takedownOK(fight))) {
        this.rushT -= dt; this.goTo(m.x, m.z); mv = this.steer(dt); this.wantSprint = d > 2.5; this.wantCrouch = false;
        this.turn(yawTo(m.x - e.x, m.z - e.z), 0, dt, 8);
        if (d < 1.9) doUse(e);
      } else if (e.hp > 45 && d < 16 && fight.sees && G.cfg.diff > 0 || (d < 6 && fight.sees)) {
        const err = this.aimAt(m, dt, true);
        if (err < 0.1 && this.reactT <= 0) this.shoot(1.3);
        this.strafeT -= dt; if (this.strafeT < -0.5 && rnd() < 0.05) { this.strafe = rnd() < 0.5 ? -1 : 1; this.strafeT = 0.5; }
        this.wantCrouch = d > 8;
        if (e.hp < 60 && e.cd[1] <= 0) useAbility(e, 1, e.yaw, 0);
      } else {
        // break contact
        if (e.cd[1] <= 0) useAbility(e, 1, e.yaw, 0);
        if (!this.hide || this.hideT <= 0) { this.hide = this.pickHide(threats); this.hideT = 2.5; }
        this.hideT -= dt;
        if (this.hide) { this.goTo(this.hide[0], this.hide[1], costFn); mv = this.steer(dt); this.wantSprint = true; this.wantCrouch = false; this.faceMove(mv, dt); }
      }
      this.fleeT = 2;
      this.apply(dt, mv[0], mv[1]);
      return;
    }
    if (this.fleeT > 0 && this.hide) { // stay low for a moment after breaking contact
      this.fleeT -= dt; this.goTo(this.hide[0], this.hide[1], costFn); mv = this.steer(dt); this.wantCrouch = true; this.faceMove(mv, dt); this.apply(dt, mv[0], mv[1]); return;
    }
    if (downed && !aware.length) {
      const d = Math.hypot(downed.x - e.x, downed.z - e.z);
      if (d > 1.6) { this.goTo(downed.x, downed.z, costFn); mv = this.steer(dt); this.wantSprint = d > 8 && !near.length; this.faceMove(mv, dt); }
      else { e.yaw = yawTo(downed.x - e.x, downed.z - e.z); doUse(e); }
      this.apply(dt, mv[0], mv[1]); return;
    }
    // ---- a Sparrow overhead: shoot it down
    const sp = G.drones.find(d => Math.hypot(d.x - e.x, d.z - e.z) < 16 && d.y > 3 && los3(e.x, eyeH(e), e.z, d.x, d.y, d.z, 0.3));
    if (sp && e.ammo > 0) {
      const ey = eyeH(e), yaw = yawTo(sp.x - e.x, sp.z - e.z), pitch = Math.atan2(sp.y - ey, Math.hypot(sp.x - e.x, sp.z - e.z));
      this.turn(yaw, pitch, dt, 5); this.wantCrouch = true;
      if (Math.abs(angDiff(e.yaw, yaw)) + Math.abs(pitch - e.pitch) < 0.04 && this.reactT <= 0) this.shoot(0.5);
      this.apply(dt, 0, 0); return;
    }
    // ---- 2) opportunistic takedown on an unaware hunter
    const prey = threats.filter(t => !t.aware && t.d < [4, 7, 9][G.cfg.diff] && takedownOK(t))[0];
    if (prey && e.hackTerm < 0) {
      this.goTo(prey.m.x, prey.m.z); mv = this.steer(dt); this.wantCrouch = prey.d > 3; this.turn(yawTo(prey.m.x - e.x, prey.m.z - e.z), 0, dt, 6);
      if (prey.d < 1.9) doUse(e);
      this.apply(dt, mv[0], mv[1]); return;
    }
    // ---- 3) objective
    this.termT -= dt;
    if (this.term < 0 || G.terms[this.term].done || this.termT <= 0) this.pickTerm();
    if (this.term >= 0) {
      const t = TERMS[this.term], d = Math.hypot(t.x - e.x, t.z - e.z);
      // shoot out the lamps that light the terminal before moving in
      if (d < 17 && e.hackTerm < 0 && e.ammo > 0 && (this.lampSkip || 0) < G.t && lightCached(t.x, t.z + 1.6) > 0.3) {
        const ey = eyeH(e), lamp = LAMPS.find(l => l.alive && Math.hypot(l.x - t.x, l.z - t.z) < LAMP_R && Math.hypot(l.x - e.x, l.z - e.z) < 18 && los3(e.x, ey, e.z, l.x, l.y - 0.1, l.z, 0.2));
        if (lamp) {
          this.lampTry = (this.lampTry || 0) + dt; if (this.lampTry > 5) { this.lampTry = 0; this.lampSkip = G.t + 15; }
          const yaw = yawTo(lamp.x - e.x, lamp.z - e.z), pitch = Math.atan2(lamp.y - 0.05 - ey, Math.hypot(lamp.x - e.x, lamp.z - e.z));
          this.turn(yaw, pitch, dt, 5); this.wantCrouch = true;
          if (Math.abs(angDiff(e.yaw, yaw)) + Math.abs(pitch - e.pitch) < 0.03) this.shoot(0.3);
          this.apply(dt, 0, 0); return;
        }
      }
      if (e.hackTerm === this.term) { this.wantCrouch = true; this.turn(e.yaw + 0.8, 0, dt, 0.8); }
      else if (d > USE_R) {
        // approach the side of the terminal
        const side = [[0, 1.6], [0, -1.6], [1.6, 0], [-1.6, 0]].map(o => [t.x + o[0], t.z + o[1]]).filter(p => !hAt(p[0], p[1]))
          .sort((a, b) => Math.hypot(a[0] - e.x, a[1] - e.z) - Math.hypot(b[0] - e.x, b[1] - e.z))[0] || [t.x, t.z + 1.6];
        this.goTo(side[0], side[1], costFn); mv = this.steer(dt);
        this.wantSprint = !threats.some(x => x.d < 24) && d > 6; this.faceMove(mv, dt);
      } else { e.yaw = yawTo(t.x - e.x, t.z - e.z); doUse(e); }
    }
    this.apply(dt, mv[0], mv[1]);
  }
  pickTerm() {
    const e = this.e; this.termT = 6;
    const open = TERMS.map((t, i) => i).filter(i => !G.terms[i].done);
    if (!open.length) { this.term = -1; return; }
    const bots = G.ents.filter(o => o.team === 'spy' && o.ai);
    const idx = bots.indexOf(e);
    const score = i => { const t = TERMS[i]; let s = Math.hypot(t.x - e.x, t.z - e.z) - G.terms[i].prog * 30; for (const m of G.ents) if (m.team === 'merc' && m.state === 'alive' && Math.hypot(m.x - t.x, m.z - t.z) < 10) s += 15; return s; };
    open.sort((a, b) => score(a) - score(b));
    // spread bots across terminals unless one is nearly done
    const half = open.find(i => G.terms[i].prog > 0.35);
    this.term = half != null ? half : open[idx % open.length];
  }
  faceMove(mv, dt) { if (mv[0] || mv[1]) this.turn(yawTo(mv[0], mv[1]), 0, dt, 7); }
}
