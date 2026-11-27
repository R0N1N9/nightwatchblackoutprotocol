// ============================================================ characters on the canon hero rig
// Agents: the NightWatch Operator (HeroAvatar: Multicam Black × FDE or Black × Ranger Green, quad NVGs, IR armbands).
// Wardens: the same rig recoloured the canon way (nightwatch tools/render/hq-sentinel.js warden()): grey digital camo,
// black hard kit, a red visor slit, Warden-blue IR markers, and a weapon light.
const NEON_GUARD = '#4aa8ff';
let digitalTex = null;
function wardenDigital() {
  if (digitalTex) return digitalTex;
  digitalTex = decal('bp-digital', 256, 256, (g, w, h) => {
    const C = ['#e6e8ea', '#c4c7cb', '#9ea2a7', '#7a7e84']; let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    g.fillStyle = C[0]; g.fillRect(0, 0, w, h); const p = 8;
    for (let layer = 1; layer < 4; layer++) for (let i = 0; i < 70 - layer * 12; i++) {
      let x = (r() * w / p | 0) * p, y = (r() * h / p | 0) * p; g.fillStyle = C[layer];
      for (let j = 0; j < 10; j++) { g.fillRect(x, y, p * (1 + (r() * 2 | 0)), p); x += (r() * 3 - 1 | 0) * p; y += (r() * 3 - 1 | 0) * p; }
    }
  });
  digitalTex.repeat.set(2, 4); return digitalTex;
}
const wardenMats = new Map();
// The hero rig bakes each bone into non-indexed meshes and builds its own copy per figure. Index them once per figure
// type and share the GPU buffers across every figure of that type: a fraction of the vertex work on phones.
const RIG_GEOS = new Map();
function shareRig(a, key) {
  const meshes = []; a.root.traverse(o => { if (o.isMesh && !o.userData.isHull) meshes.push(o); });
  const tpl = RIG_GEOS.get(key);
  if (!tpl) {
    RIG_GEOS.set(key, meshes.map(o => {
      const n = o.geometry.attributes.position.count;
      if (!o.geometry.index && n > 300) { const g = mergeVertices(o.geometry, 1e-4); g.computeBoundingSphere(); o.geometry.dispose(); o.geometry = g; }
      return { n, g: o.geometry };
    }));
    return a;
  }
  meshes.forEach((o, i) => { const t = tpl[i]; if (t && t.n === o.geometry.attributes.position.count && o.geometry !== t.g) { o.geometry.dispose(); o.geometry = t.g; } });
  return a;
}
function makeAvatar(team, variant = 0) {
  if (team === 'spy') {
    const cw = variant % 2 ? 'blackrg' : 'nightwatch', vest = variant % 3 === 2 ? 'runner' : 'plate';
    const a = new HeroAvatar({ gun: 'vx7', cw, nods: false, hat: 'helmet', vest, callsign: 'WICK', outlines: false });
    a.strobe.material = GLOW('#6e2424', 0.6);
    return shareRig(a, 'spy|' + cw + '|' + vest);
  }
  const a = new HeroAvatar({ cw: 'blackrg', hat: 'helmet', nods: false, eyes: 'none', vest: 'plate', gun: 'vx7', gunOpts: { furn: '#1d1e21', lantern: false }, callsign: 'WARDEN', outlines: false });
  shareRig(a, 'merc');
  const map = new Map([
    ['2a2b2d', (m) => hm('#8a8e93', 'cloth', { map: wardenDigital(), paint: 0.08, side: m.side })],
    ['3f4433', (m) => hm('#202124', m.userData.ramp, { map: m.map, paint: 0.14, scale: 6, side: m.side, wear: 0.3, wearCol: '#6a6e74' })],
    ['323628', (m) => hm('#18191b', m.userData.ramp, { paint: 0.12, side: m.side })],
    ['262729', () => hm('#18191c', 'hard', { wear: 0.45, wearCol: '#6a6e74', spec: 0.9 })],
    ['6e2424', () => hm('#2c5f92', 'cloth', { emissive: NEON_GUARD, ei: 0.45, side: THREE.DoubleSide })],
  ]);
  a.root.traverse((o) => {
    if (!o.isMesh || o.userData.isHull || !o.material?.color || !o.material.isMeshToonMaterial) return;
    const hex = o.material.color.getHexString(), f = map.get(hex); if (!f) return;
    if (!wardenMats.has(o.material)) wardenMats.set(o.material, f(o.material)); o.material = wardenMats.get(o.material);
  });
  if (a.nods) a.nods.visible = false;
  const h = a.head, k = K(h);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.112, 0.06, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76), hm('#0e0f11', 'hard', { spec: 1.2, wear: 0, side: THREE.DoubleSide }));
  band.position.set(0, 0.075, 0); band.scale.set(0.98, 1, 1.06); h.add(band);
  const slit = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.114, 0.018, 32, 1, true, Math.PI * 0.66, Math.PI * 0.68), GLOW('#ff4050', 3.2));
  slit.position.set(0, 0.078, 0); slit.scale.set(0.98, 1, 1.06); h.add(slit);
  k.rb(0.03, 0.03, 0.02, 0.006, hm('#18191c', 'hard'), 0, 0.125, -0.125, -0.3);
  k.ball(0.009, GLOW(NEON_GUARD, 3), 0, 0.128, -0.137);
  a.strobe.material = GLOW(NEON_GUARD, 2.4); a.strobe.visible = true;
  a.visor = slit;
  return a;
}
// IR kit: dull red by eye, near-white through the tubes (nightwatch art/style-guide.md › IR identity)
const IR_MAT = hm('#6e2424', 'cloth', { paint: 0.1, side: THREE.DoubleSide });
let irNV = null;
function setIRLook(nv) {
  if (irNV === nv) return; irNV = nv;
  IR_MAT.emissive.set(nv ? '#ffffff' : '#000000'); IR_MAT.emissiveIntensity = nv ? 2.2 : 1;
}
// ---- a pool of ready-made figures: built a few at a time on the menu, so a match starts without a stall
const MODEL_POOL = new Map(), VM_CACHE = {};
const figKey = (team, v) => team === 'spy' ? `spy|${v % 2}|${v % 3 === 2 ? 'r' : 'p'}` : 'merc';
const PREWARM = [['vm', 'spy'], ['vm', 'merc'], ['spy', 0], ['spy', 1], ['merc', 2], ['merc', 3], ['merc', 4], ['merc', 5], ['spy', 2], ['spy', 3], ['merc', 6], ['merc', 7], ['spy', 4], ['spy', 5]];
let prewarmT = 0;
function prewarmStep(dt) {
  prewarmT -= dt; if (prewarmT > 0 || !PREWARM.length) return;
  prewarmT = 0.12;
  const [kind, v] = PREWARM.shift();
  if (kind === 'vm') { if (!VM_CACHE[v]) VM_CACHE[v] = makeViewmodel(v); return; }
  const k = figKey(kind, v), list = MODEL_POOL.get(k) || MODEL_POOL.set(k, []).get(k);
  list.push(makeModel(kind, v));
}
function buildModel(e) {
  const list = MODEL_POOL.get(figKey(e.team, e.id));
  const m = list && list.length ? list.pop() : makeModel(e.team, e.id);
  m.key = figKey(e.team, e.id); m.shadow = undefined; m.acc = 0;
  m.av.outlines(Q().outlines);
  scene.add(m.av.root); scene.add(m.shimmer);
  return m;
}
function makeModel(team, variant) {
  const e = { team, id: variant };
  const av = makeAvatar(e.team, e.id);
  av.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  let beam = null, lens = null;
  if (e.team === 'merc') {
    // the weapon light: an open additive cone from the muzzle, plus a lens
    const H = 11, R = Math.tan(0.3) * H;
    beam = new THREE.Mesh(new THREE.ConeGeometry(R, H, 22, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, color: '#dfe6ff', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    beam.rotation.x = Math.PI / 2; beam.position.z = -H / 2;
    const holder = new THREE.Group(); holder.position.copy(av.gun.userData.muzzle).add(new THREE.Vector3(0, 0.03, 0.12)); av.gun.add(holder); holder.add(beam);
    lens = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: '#eef2ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    lens.scale.set(0.35, 0.35, 1); holder.add(lens);
  }
  const shimmer = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: '#9fb6ff', transparent: true, opacity: 0.08, depthWrite: false, blending: THREE.AdditiveBlending }));
  shimmer.scale.set(0.9, 1.9, 1); shimmer.visible = false;
  return { av, beam, lens, shimmer, p: new THREE.Vector3() };
}
function dropModels() {
  if (!G) return;
  for (const e of G.ents) if (e.model) {
    const m = e.model; scene.remove(m.av.root); scene.remove(m.shimmer);
    (MODEL_POOL.get(m.key) || MODEL_POOL.set(m.key, []).get(m.key)).push(m); e.model = null;
  }
}

// ---- first-person rig: the same hero avatar in its own scene, head hidden, the camera at its eyes
let VM = null;
function buildViewmodel(team) {
  if (VM) { vmScene.remove(VM.av.root); VM = null; }
  VM = VM_CACHE[team] || (VM_CACHE[team] = makeViewmodel(team));
  VM.kick = 0; VM.adsK = 0; vmScene.add(VM.av.root);
}
function makeViewmodel(team) {
  const av = makeAvatar(team, 0);
  av.outlines(false);
  av.head.visible = false; for (const l of av.legs) (l.thigh || l.hip || l).visible = false;
  let lens = null;
  if (team === 'merc') {
    lens = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: '#eef2ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    lens.scale.set(0.05, 0.05, 1); lens.material.opacity = 0.7; lens.position.copy(av.gun.userData.muzzle).add(new THREE.Vector3(0, 0.03, 0.1)); av.gun.add(lens);
  }
  return { av, g: av.root, lens, kick: 0, team, p: new THREE.Vector3(), eye: new THREE.Vector3() };
}

// ============================================================ effects
const FX = { tracers: [], booms: [], rings: [], puffs: [], nadeMeshes: [], drones: [] };
const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true); tracerGeo.translate(0, 0.5, 0);
function addTracer(x0, y0, z0, x1, y1, z1, team) {
  let t = FX.tracers.find(o => o.life <= 0);
  if (!t) { if (FX.tracers.length > 40) return; t = { m: new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })), life: 0 }; scene.add(t.m); FX.tracers.push(t); }
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dx, dy, dz) || 0.01;
  t.m.position.set(x0, y0, z0); t.m.scale.set(1, L, 1);
  t.m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tmpV.set(dx / L, dy / L, dz / L));
  t.m.material.color.set(team === 'spy' ? '#9fb6c8' : '#ffd9a0'); t.m.material.opacity = team === 'spy' ? 0.18 : 0.75;
  t.m.visible = true; t.life = 0.06;
  puff(x1, y1, z1, team === 'spy' ? '#ffd9a0' : '#ffd9a0', 0.14, 0.12);
}
function puff(x, y, z, color, size, life, vy = 0) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.position.set(x, y, z); s.scale.setScalar(size); scene.add(s); FX.puffs.push({ s, life, max: life, size, vy });
}
// suppressed = small grey puff; unsuppressed = a star (style guide › VFX language)
function muzzleFx(e) {
  if (!e.model) return;
  const m = e.model.av.muzzle(new THREE.Vector3());
  if (e.team === 'spy') { puff(m.x, m.y, m.z, '#9aa3ad', 0.2, 0.12); puff(m.x, m.y, m.z, '#5f666e', 0.32, 0.3, 0.25); }
  else { puff(m.x, m.y, m.z, '#ffd27a', 0.55, 0.06); puff(m.x, m.y, m.z, '#ff9a3a', 0.3, 0.09); }
}
function explosionFx(x, y, z, kind) {
  const col = kind === 'emp' ? '#38d6f2' : kind === 'spark' ? '#ff2a8a' : '#ff9a3a';
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.set(x, y, z); scene.add(m); FX.booms.push({ m, t: 0, dur: kind === 'emp' ? 0.45 : 0.5, size: kind === 'emp' ? 3 : kind === 'spark' ? 1 : 3.6 });
  if (kind === 'frag') for (let i = 0; i < 4; i++) puff(x + (rnd() - 0.5), y + 0.3, z + (rnd() - 0.5), '#3a3d42', 1.6, 1.4, 0.6);
}
function sonarFx(x, z, kind) {
  const emp = kind === 'emp';
  const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64), new THREE.MeshBasicMaterial({ color: emp ? '#38d6f2' : '#ff2a8a', transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.2, z); scene.add(m); FX.rings.push({ m, t: 0, dur: emp ? 0.7 : 1.3, size: emp ? EMP_R : 13 });
}
function tickFx(dt) {
  for (const t of FX.tracers) if (t.life > 0) { t.life -= dt; if (t.life <= 0) t.m.visible = false; }
  for (let i = FX.booms.length - 1; i >= 0; i--) {
    const b = FX.booms[i]; b.t += dt; const k = b.t / b.dur;
    b.m.scale.setScalar(0.3 + b.size * Math.sqrt(k)); b.m.material.opacity = 1 - k;
    if (k >= 1) { scene.remove(b.m); b.m.material.dispose(); FX.booms.splice(i, 1); }
  }
  for (let i = FX.rings.length - 1; i >= 0; i--) {
    const b = FX.rings[i]; b.t += dt; const k = b.t / b.dur;
    b.m.scale.setScalar(0.5 + b.size * k); b.m.material.opacity = 0.9 * (1 - k);
    if (k >= 1) { scene.remove(b.m); b.m.material.dispose(); FX.rings.splice(i, 1); }
  }
  for (let i = FX.puffs.length - 1; i >= 0; i--) {
    const f = FX.puffs[i]; f.life -= dt; f.s.position.y += f.vy * dt;
    f.s.material.opacity = Math.max(0, f.life / f.max); f.s.scale.setScalar(f.size * (1.6 - f.life / f.max * 0.6));
    if (f.life <= 0) { scene.remove(f.s); f.s.material.dispose(); FX.puffs.splice(i, 1); }
  }
}
function syncNades(list) { // [[x,y,z,type]]
  while (FX.nadeMeshes.length < list.length) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshBasicMaterial({ color: '#cccccc' })); scene.add(m); FX.nadeMeshes.push(m); }
  FX.nadeMeshes.forEach((m, i) => { const n = list[i]; m.visible = !!n; if (n) { m.position.set(n[0], n[1], n[2]); m.material.color.set(n[3] === 'emp' ? '#38d6f2' : '#4a5232'); } });
}
// Sparrow quadcopters (patrol-drone magenta trim, one red eye), with a faint search cone
function makeDrone() {
  const g = new THREE.Group(), k = K(g), body = hm('#2a2d33', 'hard'), trim = GLOW('#ff2a8a', 2.2);
  k.rb(0.36, 0.1, 0.36, 0.04, body, 0, 0, 0);
  for (const [x, z] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) { k.rb(0.3, 0.025, 0.03, 0.01, body, x / 2, 0, z / 2, 0, Math.atan2(x, z), 0); k.cyl(0.14, 0.14, 0.008, trim, x, 0.06, z); }
  k.ball(0.04, GLOW('#ff2030', 3), 0, -0.05, -0.17);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 6, 18, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, color: '#ff2a6a', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  cone.position.y = -3; g.add(cone);
  scene.add(g); return g;
}
function syncDrones(list, dt) { // [[x,y,z]]
  while (FX.drones.length < list.length) FX.drones.push(makeDrone());
  FX.drones.forEach((g, i) => {
    const d = list[i]; g.visible = !!d; if (!d) return;
    const a = 1 - Math.exp(-dt * 12); g.position.x += (d[0] - g.position.x) * a; g.position.y += (d[1] - g.position.y) * a; g.position.z += (d[2] - g.position.z) * a;
    if (Math.hypot(d[0] - g.position.x, d[2] - g.position.z) > 6) g.position.set(d[0], d[1], d[2]);
    g.rotation.y += dt * 0.6; g.position.y += Math.sin(performance.now() / 300 + i) * 0.004;
  });
}

// ============================================================ HUD helpers
let toastT = 0, bannerT = 0;
function toast(msg, ms = 2200) { const t = $('toast'); t.textContent = msg; t.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { t.style.opacity = 0; }, ms); }
function banner(title, sub) {
  const b = $('banner'); b.textContent = title; if (sub) { const s = document.createElement('small'); s.textContent = sub; b.appendChild(s); }
  b.style.opacity = 1; clearTimeout(bannerT); bannerT = setTimeout(() => { b.style.opacity = 0; }, 2600);
}
let vignA = 0, hitmA = 0, dmgA = 0, shakeA = 0;
function hurtFx(fx, fz) {
  vignA = 0.85; shakeA = 0.25; sfx('hurt');
  const me = entById(G.me); if (!me) return;
  const a = angDiff(me.yaw, yawTo(fx - me.x, fz - me.z));
  $('dmgdir').style.transform = `rotate(${-a}rad)`; dmgA = 1;
}
function hitMarker(head) { hitmA = 1; $('hitm').classList.toggle('head', !!head); sfx(head ? 'head' : 'hit'); }

// ============================================================ input
// stance: 0 stand, 1 kneel, 2 prone (the canon rig's three stances)
const INP = { jx: 0, jy: 0, lookX: 0, lookY: 0, fire: false, stance: 0, ads: false, adsHold: false, acts: [], keys: new Set(), mouseDown: false };
const touches = new Map();
function inGame() { return STATE === 'play'; }
function onPointerDown(ev) {
  if (!inGame() || ev.pointerType === 'mouse') return;
  if (ev.target.closest('.cb, .mini, .screen')) return;
  ev.preventDefault();
  const hasMove = [...touches.values()].some(t => t.kind === 'move');
  const kind = ev.clientX < innerWidth * 0.42 && !hasMove ? 'move' : 'look';
  touches.set(ev.pointerId, { kind, x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY });
  if (kind === 'move') { const s = $('stick'); s.style.left = ev.clientX + 'px'; s.style.top = ev.clientY + 'px'; s.style.opacity = 1; $('knob').style.transform = ''; }
}
function onPointerMove(ev) {
  const t = touches.get(ev.pointerId); if (!t) return;
  ev.preventDefault();
  if (t.kind === 'move') {
    let dx = ev.clientX - t.x0, dy = ev.clientY - t.y0; const l = Math.hypot(dx, dy), max = 52;
    if (l > max) { dx *= max / l; dy *= max / l; }
    INP.jx = dx / max; INP.jy = dy / max;
    $('knob').style.transform = `translate(${dx}px,${dy}px)`;
    $('stick').classList.toggle('sprint', l > max * 1.35);
    INP.touchSprint = l > max * 1.35;
  } else {
    const k = INP.ads ? 0.0028 : 0.0052;
    INP.lookX += (ev.clientX - t.x) * k; INP.lookY += (ev.clientY - t.y) * k;
  }
  t.x = ev.clientX; t.y = ev.clientY;
}
function onPointerUp(ev) {
  const t = touches.get(ev.pointerId); if (!t) return;
  touches.delete(ev.pointerId);
  if (t.kind === 'move') { INP.jx = INP.jy = 0; INP.touchSprint = false; $('stick').style.opacity = 0; $('stick').classList.remove('sprint'); }
  if (t.kind === 'fire') { INP.fire = [...touches.values()].some(o => o.kind === 'fire'); $('bFire').classList.toggle('on', INP.fire); $('bFire2').classList.toggle('on', INP.fire); }
}
function bindHold(id, onDown) {
  const b = $(id);
  b.addEventListener('pointerdown', ev => {
    ev.preventDefault(); ev.stopPropagation(); initAudio();
    if (!inGame()) return;
    try { b.setPointerCapture(ev.pointerId); } catch (_) {}
    onDown(ev);
  });
  b.addEventListener('pointermove', onPointerMove);
  b.addEventListener('pointerup', onPointerUp); b.addEventListener('pointercancel', onPointerUp);
  b.addEventListener('click', ev => ev.preventDefault());
}
function setStance(s) { INP.stance = INP.stance === s ? 0 : s; }
function initInput() {
  addEventListener('pointerdown', onPointerDown, { passive: false });
  addEventListener('pointermove', onPointerMove, { passive: false });
  addEventListener('pointerup', onPointerUp); addEventListener('pointercancel', onPointerUp);
  for (const id of ['bFire', 'bFire2']) bindHold(id, ev => { touches.set(ev.pointerId, { kind: 'fire', x: ev.clientX, y: ev.clientY }); INP.fire = true; $(id).classList.add('on'); });
  bindHold('bInt', () => INP.acts.push('use'));
  bindHold('bAb1', () => INP.acts.push('ab0'));
  bindHold('bAb2', () => INP.acts.push('ab1'));
  bindHold('bReload', () => INP.acts.push('rl'));
  bindHold('bKneel', () => setStance(1));
  bindHold('bProne', () => setStance(2));
  bindHold('bAim', () => { INP.ads = !INP.ads; });
  bindHold('bNV', () => INP.acts.push('nv'));
  addEventListener('keydown', ev => {
    if (ev.target.tagName === 'INPUT') return;
    const k = ev.key.toLowerCase(); initAudio();
    if (!inGame()) return;
    if (k === 'escape' || k === 'p') { pauseGame(); return; }
    if (ev.repeat) return;
    INP.keys.add(k);
    if (k === 'c' || k === 'control') setStance(1);
    if (k === 'z') setStance(2);
    if (k === 'e') INP.acts.push('use');
    if (k === 'q') INP.acts.push('ab0');
    if (k === 'f') INP.acts.push('ab1');
    if (k === 'r') INP.acts.push('rl');
    if (k === 'n') INP.acts.push('nv');
    if (k === 'v') toggleView();
    if ([' ', 'tab'].includes(k)) ev.preventDefault();
  });
  addEventListener('keyup', ev => INP.keys.delete(ev.key.toLowerCase()));
  addEventListener('blur', () => { INP.keys.clear(); INP.fire = false; INP.ads = false; });
  const cv = renderer.domElement;
  cv.addEventListener('mousedown', ev => {
    if (!inGame()) return; initAudio();
    if (document.pointerLockElement !== cv) { try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {} }
    if (ev.button === 0) { INP.fire = true; INP.mouseDown = true; }
    if (ev.button === 2) INP.ads = true;
  });
  addEventListener('mouseup', ev => { if (ev.button === 0) { INP.fire = false; INP.mouseDown = false; } if (ev.button === 2) INP.ads = false; });
  cv.addEventListener('contextmenu', ev => ev.preventDefault());
  addEventListener('mousemove', ev => {
    if (!inGame()) return;
    const k = INP.ads ? 0.0013 : 0.0025;
    if (document.pointerLockElement === cv) { INP.lookX += ev.movementX * k; INP.lookY += ev.movementY * k; }
    else if (INP.mouseDown && ev.buttons & 1 && !isTouch) { INP.lookX += ev.movementX * 0.004; INP.lookY += ev.movementY * 0.004; }
  });
  $('bView').addEventListener('click', toggleView);
  $('bPause').addEventListener('click', () => pauseGame());
}
let viewOverride = null;
function toggleView() { const me = entById(G && G.me); if (!me) return; viewOverride = !firstPerson(me); toast(viewOverride ? 'First person' : 'Third person', 1200); }
function firstPerson(e) {
  if (viewOverride != null) return viewOverride;
  if (SET.view === 'first') return true; if (SET.view === 'third') return false;
  return e.team === 'merc';
}

// ============================================================ local player control
function localControl(e, dt) {
  const look = SET.sens;
  e.yaw -= INP.lookX * look; e.pitch = clamp(e.pitch - INP.lookY * look, -1.2, 1.1);
  INP.lookX = INP.lookY = 0;
  let jx = INP.jx, jy = INP.jy;
  const K_ = INP.keys;
  if (K_.has('w') || K_.has('arrowup')) jy -= 1; if (K_.has('s') || K_.has('arrowdown')) jy += 1;
  if (K_.has('a') || K_.has('arrowleft')) jx -= 1; if (K_.has('d') || K_.has('arrowright')) jx += 1;
  const l = Math.hypot(jx, jy); if (l > 1) { jx /= l; jy /= l; }
  const sy = Math.sin(e.yaw), cy = Math.cos(e.yaw);
  const mx = cy * jx + -sy * -jy, mz = -sy * jx + -cy * -jy;
  if (e.state !== 'alive') { INP.stance = 0; INP.ads = false; }
  const wantSprint = (INP.touchSprint || K_.has('shift')) && jy < -0.3 && l > 0.5;
  if (wantSprint) { INP.stance = 0; INP.ads = false; }
  e.crouch = INP.stance === 1; e.prone = INP.stance === 2; e.ads = INP.ads && e.state === 'alive';
  e.sprint = wantSprint;
  e.strafe = l > 0.1 ? clamp(jx * (jy > 0.2 ? -1 : 1), -1, 1) : 0; e.back = jy > 0.2;
  moveEnt(e, mx, mz, dt);
  if (e.state === 'alive' && e.moving && !e.crouch && !e.prone && Math.floor(e.walkPh) !== Math.floor(e.walkPh - Math.hypot(e.vx, e.vz) * dt * 2.2)) sfx('step');
  if (INP.fire && canFire(e) && !e.sprint) fireLocal(e);
  else if (INP.fire && e.ammo <= 0 && e.reloadT <= 0) startReload(e);
  for (const a of INP.acts.splice(0)) {
    if (a === 'rl') { startReload(e); continue; }
    if (a === 'nv') { if (e.team === 'spy') { e.nv = !e.nv; sfx('click'); toast(e.nv ? 'NODs down' : 'NODs up', 900); } else toast('Wardens carry weapon lights, not NODs', 1400); continue; }
    if (G.role === 'guest') { netAct(a, e); if (a[0] === 'a' && a[1] === 'b') { const s = +a[2]; if (e.cd[s] <= 0 && e.state === 'alive' && G.startT <= 0) { e.cd[s] = KIT[e.team].ab[s].cd; } } continue; }
    if (a === 'use') doUse(e);
    else if (a === 'ab0' || a === 'ab1') { if (!useAbility(e, +a[2], e.yaw, e.pitch) && e.cd[+a[2]] > 0) toast(`${KIT[e.team].ab[+a[2]].name} recharging`, 900); }
  }
}
function fireLocal(e) {
  const w = KIT[e.team].wpn;
  consumeShot(e);
  const cam = camera.position;
  let spread = w.spread * (e.moving ? 1.5 : 1) * (e.prone ? 0.5 : e.crouch ? 0.7 : 1) * (e.ads ? 0.4 : 1);
  if (e.blindT > 0) spread *= 3;
  camera.getWorldDirection(tmpV);
  let dx = tmpV.x, dy = tmpV.y, dz = tmpV.z;
  if (isTouch && SET.assist) {   // touch aim assist: pull toward an enemy near the crosshair
    let best = null, ba = 0.06;
    for (const o of G.ents) {
      if (o.team === e.team || o.state === 'dead' || (o.cloakT > 0 && o.team === 'spy')) continue;
      const ty = o.state === 'down' || o.prone ? 0.3 : bodyH(o) * 0.7, vx = o.x - cam.x, vy = ty - cam.y, vz = o.z - cam.z, vl = Math.hypot(vx, vy, vz);
      if (vl > 35) continue;
      const a = Math.acos(clamp((vx * dx + vy * dy + vz * dz) / vl, -1, 1));
      if (a < ba && los3(cam.x, cam.y, cam.z, o.x, ty, o.z)) { ba = a; best = [vx / vl, vy / vl, vz / vl]; }
    }
    if (best) { dx = lerp(dx, best[0], 0.6); dy = lerp(dy, best[1], 0.6); dz = lerp(dz, best[2], 0.6); }
  }
  dx += (rnd() - 0.5) * 2 * spread; dy += (rnd() - 0.5) * 2 * spread * 0.7; dz += (rnd() - 0.5) * 2 * spread;
  let dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
  // aim point from the camera; the shot leaves the muzzle toward it
  let t = rayWorld(cam.x, cam.y, cam.z, dx, dy, dz, w.range);
  for (const o of G.ents) { if (o === e || o.state === 'dead') continue; const r = rayEnt(o, cam.x, cam.y, cam.z, dx, dy, dz, t); if (r) t = r.t; }
  const px = cam.x + dx * t, py = cam.y + dy * t, pz = cam.z + dz * t;
  let ox = cam.x, oy = cam.y, oz = cam.z;
  if (!firstPerson(e) && e.model) { const m = e.model.av.muzzle(tmpV); ox = m.x; oy = m.y; oz = m.z; if (hAt(ox, oz) > oy) { ox = e.x; oz = e.z; } }
  let ax = px - ox, ay = py - oy, az = pz - oz; dl = Math.hypot(ax, ay, az) || 1; ax /= dl; ay /= dl; az /= dl;
  if (G.role === 'guest') {
    netShot(ox, oy, oz, ax, ay, az);
    const tw = rayWorld(ox, oy, oz, ax, ay, az, w.range);
    addTracer(ox, oy, oz, ox + ax * Math.min(tw, dl), oy + ay * Math.min(tw, dl), oz + az * Math.min(tw, dl), e.team);
    sfx(w.snd, e.x, e.z); e.flashT = 0.06; muzzleFx(e);
  } else resolveShot(e, ox, oy, oz, ax, ay, az);
  if (VM) VM.kick = 1;
  if (e.model) e.model.av.fire();
  const kick = e.team === 'merc' ? 0.006 + rnd() * 0.004 : 0.016;
  e.pitch += kick * (e.ads ? 0.6 : 1) * (e.prone ? 0.5 : 1);
  e.yaw += (rnd() - 0.5) * 0.006;
}

// ============================================================ rendering
const camState = { eye: 1.6, dist: 3.1, side: 0.7, fov: 62 };
const _p = new THREE.Vector3();
function updateModels(dt) {
  const me = entById(G.me), nv = VIEW.nv;
  setIRLook(nv);
  for (const e of G.ents) {
    if (!e.model) e.model = buildModel(e);
    const m = e.model, av = m.av;
    const smooth = G.role === 'guest' && e.id !== G.me;
    if (smooth) {
      const a = 1 - Math.exp(-dt * 14);
      if (Math.hypot(e.x - e.rx, e.z - e.rz) > 4) { e.rx = e.x; e.rz = e.z; }
      e.rx += (e.x - e.rx) * a; e.rz += (e.z - e.rz) * a; e.ryaw += angDiff(e.ryaw, e.yaw) * a; e.rpitch += (e.pitch - e.rpitch) * a;
    } else { e.rx = e.x; e.rz = e.z; e.ryaw = e.yaw; e.rpitch = e.pitch; }
    const fp = e.id === G.me && firstPerson(e) && e.state !== 'dead';
    if (e.state === 'dead') e.deadT = (e.deadT || 0) + dt; else e.deadT = 0;
    const enemyCloak = e.cloakT > 0 && e.team !== me.team;
    av.root.visible = !fp && !(e.state === 'dead' && e.deadT > 2.5) && !enemyCloak;
    m.shimmer.visible = enemyCloak && e.state === 'alive' && Math.hypot(e.rx - camera.position.x, e.rz - camera.position.z) < 9;
    if (m.shimmer.visible) { m.shimmer.position.set(e.rx, 0.95, e.rz); m.shimmer.material.opacity = 0.03 + 0.04 * Math.abs(Math.sin(G.t * 7)); }
    if (!av.root.visible) continue;
    // far figures update at a lower rate, skip the shadow pass, and drop out past the haze
    const dist = Math.hypot(e.rx - camera.position.x, e.rz - camera.position.z), far = dist > 40;
    if (dist > 85) { av.root.visible = false; continue; }
    const shadow = dist < 22; if (m.shadow !== shadow) { m.shadow = shadow; av.root.traverse(o => { if (o.isMesh) o.castShadow = shadow; }); }
    m.acc = (m.acc || 0) + dt; if (far && m.acc < 0.1) continue;
    const step = m.acc; m.acc = 0;
    const down = e.state === 'down' || e.state === 'dead';
    const spd = Math.hypot(e.vx || 0, e.vz || 0), moving = spd > 0.3 && !down;
    const f = [-Math.sin(e.ryaw), -Math.cos(e.ryaw)], r = [Math.cos(e.ryaw), -Math.sin(e.ryaw)];
    const fs = (e.vx * f[0] + e.vz * f[1]) / Math.max(spd, 0.01), rs = (e.vx * r[0] + e.vz * r[1]) / Math.max(spd, 0.01);
    const st = down ? 2 : e.prone ? 2 : e.crouch ? 1 : 0;
    _p.set(e.rx, 0, e.rz);
    av.setNods(e.team === 'spy' && !!e.nv);
    av.update(step, { p: _p, yaw: e.ryaw, pitch: down ? -0.2 : (e.rpitch || 0), st, moving, sprint: e.sprint && moving, ads: !!e.ads && !down, speed: spd, strafe: moving ? clamp(rs * (fs < -0.3 ? -1 : 1), -1, 1) : 0, back: fs < -0.3, lowReady: down ? true : undefined });
    av.root.rotation.z = down ? 0.5 : 0;
    if ((e.flashT || 0) > 0) { e.flashT -= dt; }
    if (e.team === 'spy') av.strobe.material.color.set(nv ? '#ffffff' : '#6e2424').multiplyScalar(nv ? 4 : 0.6);
    if (m.beam) { const on = e.state === 'alive' && !(e.lightOff > 0); m.beam.visible = on; m.lens.visible = on; m.beam.material.opacity = nv ? 0.14 : 0.07; }
    if (av.visor) av.visor.visible = e.state !== 'dead';
  }
}
function assignSpots() {
  const mercs = G.ents.filter(e => e.team === 'merc' && e.state === 'alive' && !(e.lightOff > 0) && e.model);
  mercs.sort((a, b) => (a.id === G.me ? -1 : b.id === G.me ? 1 : 0) || (Math.hypot(a.rx - camera.position.x, a.rz - camera.position.z) - Math.hypot(b.rx - camera.position.x, b.rz - camera.position.z)));
  SPOT_POOL.forEach((s, i) => {
    const e = mercs[i];
    if (!e) { s.intensity = 0; return; }
    if (e.id === G.me && firstPerson(e)) {
      camera.getWorldDirection(tmpV);
      s.position.copy(camera.position).add(new THREE.Vector3(0.12, -0.15, 0).applyQuaternion(camera.quaternion));
      s.target.position.copy(s.position).addScaledVector(tmpV, 10);
    } else {
      e.model.av.muzzle(s.position); e.model.av.muzzleDir(tmpV);
      s.target.position.copy(s.position).addScaledVector(tmpV, 10);
    }
    s.intensity = 70;
  });
}
function updateCamera(dt) {
  const me = entById(G.me);
  let e = me;
  if (me.state === 'dead') { const mate = G.ents.find(o => o.team === me.team && o.state === 'alive' && o !== me); if (mate) e = mate; }
  const fp = e === me && firstPerson(me) && me.state !== 'dead';
  const ads = e === me && me.ads ? 1 : 0, st = e.state === 'down' ? 2 : e.prone ? 2 : e.crouch ? 1 : 0;
  const k = 1 - Math.exp(-dt * 12);
  const yaw = e === me ? me.yaw : e.ryaw, pitch = e === me ? me.pitch : (e.rpitch || 0);
  const sh = shakeA > 0 ? (rnd() - 0.5) * shakeA * 0.08 : 0;
  if (fp) {
    const tEye = eyeH(me); camState.eye += (tEye - camState.eye) * k;
    camState.fov += ((ads ? 48 : 72) - camState.fov) * k;
    camera.position.set(e.rx, camState.eye, e.rz);
    camera.rotation.set(pitch + sh, yaw, 0, 'YXZ');
  } else {
    // over the right shoulder (Yard Drill): tighter when aiming, lower with the stance, pulled in when a wall is behind
    const tgt = { dist: me.state === 'dead' ? 4.2 : ads ? 1.7 : 3.1, side: e.state === 'down' ? 0 : ads ? 0.62 : 0.7, fov: ads ? 42 : 62 };
    for (const key in tgt) camState[key] += (tgt[key] - camState[key]) * k;
    const pivotY = st === 0 ? 1.62 : st === 1 ? 1.15 : 0.55;
    camState.eye += (pivotY - camState.eye) * k;
    const f = fwd(yaw, pitch), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const px = e.rx + rx * camState.side, py = camState.eye, pz = e.rz + rz * camState.side;
    const hitT = rayWorld(px, py, pz, -f[0], -f[1], -f[2], camState.dist + 0.3);
    const d = Math.max(0.4, Math.min(camState.dist, hitT - 0.3));
    camera.position.set(px - f[0] * d, Math.max(0.25, py - f[1] * d), pz - f[2] * d);
    camera.rotation.set(pitch + sh, yaw, 0, 'YXZ');
  }
  camera.fov = camState.fov; camera.updateProjectionMatrix();
  VIEW.x = camera.position.x; VIEW.z = camera.position.z; VIEW.yaw = yaw; VIEW.ok = true;
  // first-person rig
  if (VM) {
    VM.g.visible = fp && me.state === 'alive';
    if (VM.g.visible) {
      VM.kick = Math.max(0, VM.kick - dt * 12);
      const spd = Math.hypot(me.vx, me.vz);
      VM.av.update(dt, { p: VM.p, yaw: 0, pitch: me.pitch, st: me.prone ? 2 : me.crouch ? 1 : 0, moving: spd > 0.3, sprint: me.sprint, ads: me.ads, speed: spd, strafe: 0, back: false, lowReady: me.sprint || me.reloadT > 0 });
      VM.av.eye(VM.eye);
      // a step back and up from the eyes frames the carbine like a shooter's view; ADS slides onto the sight line
      const ak = VM.adsK = (VM.adsK || 0) + ((me.ads ? 1 : 0) - (VM.adsK || 0)) * Math.min(1, dt * 12);
      vmCam.position.copy(VM.eye);
      vmCam.position.x += 0.02 + ak * 0.05; vmCam.position.y += 0.03 - ak * 0.048; vmCam.position.z += 0.08 - ak * 0.03 + VM.kick * 0.012;
      vmCam.rotation.set(me.pitch, 0, 0, 'YXZ');
      vmCam.fov = camState.fov; vmCam.updateProjectionMatrix();
      if (VM.lens) VM.lens.visible = !(me.lightOff > 0);
    }
  }
}

// ============================================================ HUD
const markerEls = new Map();
function marker(key, cls, html, x, y, z, show) {
  let el = markerEls.get(key);
  if (!show) { if (el) el.style.display = 'none'; return; }
  if (!el) { el = document.createElement('div'); $('markers').appendChild(el); markerEls.set(key, el); }
  tmpV.set(x, y, z).project(camera);
  if (tmpV.z > 1 || tmpV.z < -1) { el.style.display = 'none'; return; }
  const sx = (tmpV.x * 0.5 + 0.5) * innerWidth, sy = (-tmpV.y * 0.5 + 0.5) * innerHeight;
  el.style.display = '';
  if (el._cls !== cls) { el.className = 'mk ' + cls; el._cls = cls; }
  if (el._html !== html) { el.innerHTML = html; el._html = html; }
  el.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-100%)`;
}
function clearMarkers() { for (const el of markerEls.values()) el.remove(); markerEls.clear(); }
let hudT = 0;
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function iconOf(e) { return G.role === 'guest' ? (e.icon || 0) : e.ai ? e.ai.icon() : 0; }
function updateHud(dt) {
  const me = entById(G.me), k = KIT[me.team];
  vignA = Math.max(0, vignA - dt * 1.6); hitmA = Math.max(0, hitmA - dt * 5); dmgA = Math.max(0, dmgA - dt * 1.2); shakeA = Math.max(0, shakeA - dt);
  $('vign').style.opacity = Math.max(vignA, me.state === 'down' ? 0.6 : me.hp < 35 && me.state === 'alive' ? 0.25 : 0);
  $('hitm').style.opacity = hitmA; $('dmgdir').style.opacity = dmgA;
  $('blind').style.opacity = me.blindT > 0 ? clamp(me.blindT / 1.5, 0, 1) : 0;
  $('xhair').dataset.ads = String(!!me.ads);
  // world markers
  const mt = G.terms;
  TERMS.forEach((t, i) => {
    const st = mt[i], hot = st.hotT > 0 && !st.done, d = Math.hypot(t.x - me.x, t.z - me.z);
    marker('t' + i, 'term' + (st.done ? ' done' : hot && me.team === 'merc' ? ' hot' : ''), `<b>${t.name}</b>${st.done ? 'BREACHED' : st.prog > 0 ? Math.round(st.prog * 100) + '%' : Math.round(d) + ' m'}`, t.x, 3.1, t.z, d > 3);
  });
  const anyOut = LAMPS.some(l => !l.alive);
  SWITCHES.forEach((s, i) => {
    const d = Math.hypot(s.x - me.x, s.z - me.z), ready = G.breakerCd <= 0;
    marker('s' + i, 'sw' + (ready ? '' : ' cool'), `<b>⚡</b>${ready ? (anyOut ? 'BREAKER' : 'READY') : Math.ceil(G.breakerCd) + ' S'}`, s.x, 2.3, s.z, d < 18 && d > 1.2);
  });
  for (const e of G.ents) {
    if (e.id === G.me) continue;
    const ally = e.team === me.team;
    if (ally) marker('e' + e.id, 'ally ' + e.team, `${e.state === 'down' ? '<b>✚</b>' : ''}${escapeHtml(e.name.toUpperCase())}${e.cloakT > 0 ? ' · CAMO' : ''}`, e.rx, bodyH(e) + 0.5, e.rz, e.state !== 'dead');
    else {
      const revealed = me.team === 'merc' && e.revealT > 0 && e.state !== 'dead';
      const ic = me.team === 'spy' && e.state === 'alive' ? iconOf(e) : 0;
      const near = Math.hypot(e.rx - me.x, e.rz - me.z) < 30;
      if (revealed) marker('e' + e.id, 'foe', '<b>◆</b>', e.rx, bodyH(e) + 0.45, e.rz, true);
      else marker('e' + e.id, 'foe ic' + ic, ic === 3 ? '<b>(•)</b>' : ic === 2 ? '<b>!</b>' : '<b>?</b>', e.rx, 2.25, e.rz, ic > 0 && near);
    }
  }
  hudT -= dt; if (hudT > 0) return; hudT = 0.1;
  // lockup and objective
  const hacked = mt.filter(t => t.done).length;
  $('hTitle').innerHTML = me.team === 'spy' ? `Breach the <b>uplinks</b>` : `Hold the <b>night</b>`;
  $('hObj').innerHTML = me.team === 'spy' ? `UPLINKS <b>${hacked} / ${HACKS_TO_WIN}</b> · RESPAWNS <b>${G.tickets}</b>` : `BREACHED <b>${hacked} / ${HACKS_TO_WIN}</b> · STOP THE UPLOAD`;
  $('timer').textContent = G.startT > 0 ? `DEPLOYING ${Math.ceil(G.startT)}` : fmtTime(G.time);
  $('timer').classList.toggle('low', G.time < 30 && G.startT <= 0);
  const objs = $('objs');
  if (!objs.children.length) TERMS.forEach(t => { const d = document.createElement('div'); d.className = 'obj'; d.innerHTML = `<span>${t.name}</span><div class="bar"><i></i></div>`; objs.appendChild(d); });
  TERMS.forEach((t, i) => { const el = objs.children[i], st = mt[i]; el.className = 'obj' + (st.done ? ' done' : st.hotT > 0 ? ' hot' : ''); el.querySelector('i').style.width = st.prog * 100 + '%'; });
  // alert meter: agents see how seen they are; Wardens see the upload
  const al = $('alert');
  if (me.team === 'spy') {
    const v = me.state === 'alive' ? (G.role === 'guest' ? (G.gDet || 0) : detectOf(me)) : 0;
    al.querySelector('span').textContent = me.revealT > 0 ? 'HUNTED' : 'ALERT';
    $('alertFill').style.transform = `scaleX(${clamp(me.revealT > 0 ? 1 : v, 0, 1).toFixed(3)})`;
    al.dataset.level = me.revealT > 0 || v >= 1 ? 'red' : v > 0.35 ? 'amber' : 'calm';
    $('seen').hidden = !(v > 0.05 && me.state === 'alive');
    $('seen').textContent = v >= 1 ? 'DETECTED' : 'BEING SEEN';
  } else {
    let v = 0, hot = false; mt.forEach(t => { if (!t.done) v = Math.max(v, t.prog); if (t.hotT > 0 && !t.done) hot = true; });
    al.querySelector('span').textContent = 'INTRUSION';
    $('alertFill').style.transform = `scaleX(${v.toFixed(3)})`;
    al.dataset.level = hot ? 'red' : v > 0 ? 'amber' : 'calm';
    $('seen').hidden = !hot; $('seen').textContent = 'UPLOAD IN PROGRESS';
  }
  // status block
  $('gun').textContent = k.wpn.name.toUpperCase();
  $('ammo').innerHTML = me.state !== 'alive' ? '' : me.reloadT > 0 ? 'RELOADING' : `${me.ammo}<small> / ${k.wpn.mag}</small>`;
  $('hHp').style.transform = `scaleX(${(me.state === 'alive' ? me.hp / k.hp : 0).toFixed(3)})`;
  $('hHp').parentElement.dataset.low = String(me.hp < 35);
  const stance = me.prone ? 'PRONE' : me.crouch ? 'KNEELING' : me.sprint ? 'SPRINTING' : 'STANDING';
  $('hRow').textContent = me.team === 'spy'
    ? `${stance} · ${me.nv ? 'NV ON' : 'NV OFF'} · LIGHT ${Math.round(lightCached(me.x, me.z) * 100)}%${me.cloakT > 0 ? ' · CAMO' : ''}`
    : `${stance} · ${me.lightOff > 0 ? 'LIGHT DEAD · RADIO JAMMED' : 'WEAPON LIGHT ON'}`;
  // context action
  const u = G.startT > 0 ? null : useTarget(me);
  const bi = $('bInt'); let lab = 'USE', ctx = '';
  if (me.hackTerm >= 0) { const st = mt[me.hackTerm]; ctx = `UPLOADING · UPLINK ${TERMS[me.hackTerm].name}<div class="bar"><i style="transform:scaleX(${st.prog})"></i></div>`; lab = 'STOP'; }
  else if (me.reviveId >= 0) { ctx = `IFAK · REVIVING<div class="bar"><i style="transform:scaleX(${me.reviveProg})"></i></div>`; }
  else if (u) {
    lab = { hack: 'HACK', revive: 'REVIVE', tk: 'TAKEDOWN', finish: 'FINISH', melee: 'BASH', switch: 'BREAKER' }[u.kind];
    const hint = isTouch ? lab : 'E · ' + lab;
    ctx = u.kind === 'switch' ? `${hint} · every lamp back on` : u.kind === 'hack' ? `${hint} · uplink ${TERMS[u.obj].name}` : u.kind === 'tk' ? (behind(me, u.obj) ? `${hint} · from behind` : `${hint} · they see you`) : hint;
  }
  if (!ctx && G.breakerCd > 0 && SWITCHES.some(s => Math.hypot(s.ux - me.x, s.uz - me.z) < 1.6)) ctx = `BREAKER RECHARGING · ${Math.ceil(G.breakerCd)} S`;
  bi.textContent = lab; bi.classList.toggle('avail', !!u || me.hackTerm >= 0);
  $('ctx').innerHTML = ctx;
  k.ab.forEach((ab, i) => {
    const b = $(i ? 'bAb2' : 'bAb1'), cd = me.cd[i];
    b.textContent = cd > 0 ? Math.ceil(cd) : ab.name.toUpperCase(); b.classList.toggle('cool', cd > 0);
    b.style.setProperty('--cd', cd > 0 ? (1 - cd / ab.cd).toFixed(3) : '1');
    b.classList.toggle('on', ab.key === 'camo' && me.cloakT > 0);
  });
  $('bKneel').classList.toggle('on', me.crouch); $('bProne').classList.toggle('on', me.prone); $('bAim').classList.toggle('on', !!me.ads);
  $('bNV').classList.toggle('on', !!me.nv); $('bNV').hidden = me.team !== 'spy';
  // down / dead overlay
  const dov = $('downOv');
  if (me.state === 'down') dov.innerHTML = `DOWN<small>Your cell can revive you · ${Math.ceil(me.downT)} s</small>`;
  else if (me.state === 'dead') dov.innerHTML = me.respawnT > 0 ? `OUT<small>Back in ${Math.ceil(me.respawnT)} s</small>` : `OUT OF RESPAWNS<small>Watching your team</small>`;
  else dov.innerHTML = '';
  camera.getWorldDirection(tmpV);
  const cp = camera.position; let foe = false;
  const tw = rayWorld(cp.x, cp.y, cp.z, tmpV.x, tmpV.y, tmpV.z, 50);
  for (const o of G.ents) if (o.team !== me.team && o.state !== 'dead' && !(o.cloakT > 0)) { const r = rayEnt(o, cp.x, cp.y, cp.z, tmpV.x, tmpV.y, tmpV.z, tw); if (r) foe = true; }
  $('xhair').classList.toggle('foe', foe);
  $('xhair').style.opacity = me.state === 'alive' && !(firstPerson(me) && me.ads) ? 1 : 0;
  drawRadar(me);
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function drawRadar(me) {
  const cv = $('radar'), c = cv.getContext('2d'), W = cv.width, H = W / 2, RANGE = 16, sc = H / RANGE;
  c.clearRect(0, 0, W, W);
  c.save(); c.beginPath(); c.arc(H, H, H - 1, 0, TAU); c.clip();
  c.fillStyle = 'rgba(6,12,16,.55)'; c.fillRect(0, 0, W, W);
  const yaw = me.yaw, sy = Math.sin(yaw), cy = Math.cos(yaw);
  const toS = (x, z) => { const dx = x - me.x, dz = z - me.z; const rx = dx * cy - dz * sy, fz = -dx * sy - dz * cy; return [H + rx * sc, H - fz * sc]; };
  const r0 = Math.ceil(RANGE / CELL) + 1, mcx = Math.floor(me.x / CELL), mcy = Math.floor(me.z / CELL);
  c.save(); c.translate(H, H); c.rotate(yaw);
  for (let y = mcy - r0; y <= mcy + r0; y++) for (let x = mcx - r0; x <= mcx + r0; x++) {
    if (x < 0 || y < 0 || x >= MW || y >= MH) continue; const h = solidH[y * MW + x]; if (!h) continue;
    c.fillStyle = h >= WALL_H ? 'rgba(56,214,242,.22)' : 'rgba(56,214,242,.1)';
    c.fillRect((x * CELL - me.x) * sc, (y * CELL - me.z) * sc, CELL * sc + 0.5, CELL * sc + 0.5);
  }
  c.restore();
  c.strokeStyle = 'rgba(56,214,242,.25)'; c.lineWidth = 1; c.beginPath(); c.arc(H, H, H * 0.5, 0, TAU); c.stroke();
  c.font = '700 18px Rajdhani, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  TERMS.forEach((t, i) => { const [x, y] = toS(t.x, t.z); c.fillStyle = G.terms[i].done ? '#9fe07a' : '#38d6f2'; c.fillText(t.name, x, y); });
  for (const e of G.ents) {
    if (e === me || e.state === 'dead') continue;
    const d = Math.hypot(e.x - me.x, e.z - me.z);
    let show = false, col = '';
    if (e.team === me.team) { show = true; col = '#9fe07a'; }
    else if (me.team === 'merc') { show = e.revealT > 0 || (d < 15 && ((e.moving && !e.crouch && !e.prone && e.cloakT <= 0) || e.firedT > 0)); col = '#e0283a'; }
    else { show = d < 14; col = '#e0283a'; }
    if (!show) continue;
    const [x, y] = toS(e.rx, e.rz); c.fillStyle = col; c.beginPath(); c.arc(x, y, e.team === me.team ? 5 : 6, 0, TAU); c.fill();
  }
  c.restore();
  c.fillStyle = '#e8e6f0'; c.beginPath(); c.moveTo(H, H - 8); c.lineTo(H + 6, H + 6); c.lineTo(H - 6, H + 6); c.fill();
}
