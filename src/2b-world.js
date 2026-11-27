// ============================================================ breaker switches (on wall faces)
// [cell x, cell y, facing dx, facing dz]: the wall cell holding the box, and the side it faces
const SWITCH_DEFS = [[18, 2, 1, 0], [0, 13, 1, 0], [39, 13, -1, 0], [17, 15, 1, 0], [20, 29, 0, -1]];
const SWITCHES = SWITCH_DEFS.filter(([cx, cy, dx, dz]) => solidH[cy * MW + cx] >= WALL_H && walkable(cx + dx, cy + dz)).map(([cx, cy, dx, dz]) => {
  const fx = (cx + 0.5) * CELL + dx * CELL / 2, fz = (cy + 0.5) * CELL + dz * CELL / 2;
  return { x: fx + dx * 0.09, z: fz + dz * 0.09, dx, dz, ux: fx + dx * 0.75, uz: fz + dz * 0.75 };
});
const LAMP_RESPAWN = 30, BREAKER_CD = 45;

// ============================================================ gameplay light model (what guards can see by)
const LAMP_R = 10;
function lampF(l, x, z) {
  const d = Math.hypot(x - l.x, z - l.z); if (d >= LAMP_R) return 0;
  if (!los2(l.x, l.z, x, z)) return 0;
  const f = 1 - d / LAMP_R; return f * f * 1.25;
}
function lightAt(x, z) { let L = 0.04; for (const l of LAMPS) if (l.alive) L += lampF(l, x, z); return Math.min(1, L); }
function makeField(pts) {
  const n = pts.length / 2;
  const per = LAMPS.map(l => {
    const idx = [], val = [];
    for (let i = 0; i < n; i++) {
      const x = pts[2 * i], z = pts[2 * i + 1];
      if (Math.abs(x - l.x) >= LAMP_R || Math.abs(z - l.z) >= LAMP_R) continue;
      const f = lampF(l, x, z); if (f > 0) { idx.push(i); val.push(f); }
    }
    return { idx: Int32Array.from(idx), val: Float32Array.from(val) };
  });
  return { n, per, out: new Float32Array(n) };
}
function evalField(F) {
  const o = F.out; o.fill(0.04);
  LAMPS.forEach((l, k) => { if (!l.alive) return; const p = F.per[k]; for (let j = 0; j < p.idx.length; j++) o[p.idx[j]] += p.val[j]; });
  for (let i = 0; i < F.n; i++) o[i] = Math.min(1, o[i]);
  return o;
}
const cellLight = new Float32Array(MW * MH);
let cellField = null;
function relight() { if (cellField) cellLight.set(evalField(cellField)); }
function lightCached(x, z) {
  const fx = x / CELL - 0.5, fz = z / CELL - 0.5, x0 = Math.floor(fx), z0 = Math.floor(fz), tx = fx - x0, tz = fz - z0;
  const g = (a, b) => { a = clamp(a, 0, MW - 1); b = clamp(b, 0, MH - 1); return solidH[b * MW + a] >= WALL_H ? null : cellLight[b * MW + a]; };
  const own = g(Math.floor(x / CELL), Math.floor(z / CELL)), f = own ?? 0.04;
  const a = lerp(g(x0, z0) ?? f, g(x0 + 1, z0) ?? f, tx), b = lerp(g(x0, z0 + 1) ?? f, g(x0 + 1, z0 + 1) ?? f, tx);
  return lerp(a, b, tz);
}
function hash2(x, y) { let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }

// ============================================================ renderer, scene, post
// Night theme "Batch Window" (nightwatch design/maps.md) and the Yard Drill quality tiers.
const QUALITY = {
  high: { dpr: 2, shadow: 2048, samples: 4, bloom: true, ink: true, lights: 6, spots: 2, outlines: true },
  med: { dpr: 1.25, shadow: 1024, samples: 0, bloom: true, ink: true, lights: 4, spots: 2, outlines: false },
  low: { dpr: 1, shadow: 0, samples: 0, bloom: false, ink: false, lights: 3, spots: 1, outlines: false },
};
const Q = () => QUALITY[SET.q] || QUALITY.med;
let renderer, scene, camera, moon, rim, vmScene, vmCam, composer, gradePass, bloomPass, vmPass, nvPass, rt;
const VIEW = { ok: false, x: 0, z: 0, yaw: 0, nv: false };
const SPOT_POOL = [], LIGHT_POOL = [];
const tmpV = new THREE.Vector3();
const NVShader = {   // the canon white-phosphor goggles (Sniper Cell CellShader, mode 0; Yard Drill's port)
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1920, 1080) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 d = uv - 0.5; d.x *= uRes.x / uRes.y; float r = length(d);
      vec3 c = texture2D(tDiffuse, uv).rgb; float g = hash(uv * uRes + fract(uTime) * 91.7) - 0.5;
      float l = dot(c, vec3(0.3, 0.59, 0.11)); float v = 1.0 - exp(-l * 9.0);
      vec3 nv = mix(vec3(0.02, 0.035, 0.06), vec3(0.46, 0.53, 0.62), smoothstep(0.0, 0.55, v)); nv = mix(nv, vec3(0.94, 0.97, 1.0), smoothstep(0.55, 1.0, v));
      nv += g * 0.018; vec3 tint = vec3(0.86, 0.92, 1.0); float glow = 0.0;
      for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; vec2 o = vec2(cos(a), sin(a)) * 0.012 * vec2(uRes.y / uRes.x, 1.0); glow += smoothstep(0.25, 1.4, dot(texture2D(tDiffuse, uv + o).rgb, vec3(0.3, 0.59, 0.11))); }
      nv += tint * glow * 0.05 + tint * smoothstep(0.6, 3.0, l) * 0.25; nv *= mix(1.0, smoothstep(0.95, 0.35, r), 0.55);
      gl_FragColor = vec4(nv, 1.0);
    }`,
};

function initRenderer() {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.domElement.className = 'gl';
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.prepend(renderer.domElement);
  heroStyle('keyart');
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#050810');
  scene.fog = new THREE.Fog('#0a1020', 26, 95);
  camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.05, 400);
  scene.add(camera);
  scene.add(new THREE.HemisphereLight('#7f92c8', '#221c16', 2.4));
  moon = new THREE.DirectionalLight('#b8c8ff', 2.1);
  moon.castShadow = true; moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03;
  Object.assign(moon.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 });
  scene.add(moon, moon.target);
  rim = new THREE.DirectionalLight('#8fc4ff', 0.9); rim.position.set(6, 5, -8); scene.add(rim);
  // Fixed light counts (shaders compile once): sodium pool lights follow the nearest live lamps; weapon lights follow the nearest Wardens.
  buildLightPools();
  vmScene = new THREE.Scene(); vmCam = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.01, 10); vmScene.add(vmCam);
  vmScene.add(new THREE.HemisphereLight('#9fb0d8', '#221c16', 1.6));
  const vl = new THREE.DirectionalLight('#b8c8ff', 1.4); vl.position.set(-0.4, 1, 0.5); vmScene.add(vl);
  const vr = new THREE.DirectionalLight('#8fc4ff', 0.8); vr.position.set(0.6, 0.3, -1); vmScene.add(vr);
  addEventListener('resize', () => onResize(false)); onResize(true);
}
// Every light costs every pixel even at zero intensity, so the pools are sized by the quality tier (and rebuilt
// only when the tier changes, which recompiles the shaders once).
function buildLightPools() {
  const q = Q();
  while (LIGHT_POOL.length > q.lights) scene.remove(LIGHT_POOL.pop());
  while (SPOT_POOL.length > q.spots) { const s = SPOT_POOL.pop(); scene.remove(s, s.target); }
  while (LIGHT_POOL.length < q.lights) { const L = new THREE.PointLight('#ffb25e', 0, 17, 1.6); scene.add(L); LIGHT_POOL.push(L); }
  while (SPOT_POOL.length < q.spots) { const s = new THREE.SpotLight('#eef2ff', 0, 24, 0.34, 0.5, 1.5); scene.add(s, s.target); SPOT_POOL.push(s); }
}
function buildPost(w, h) {
  const q = Q();
  if (composer) { composer.dispose(); rt.dispose(); }
  rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: q.samples, depthTexture: new THREE.DepthTexture(w, h) });
  composer = new EffectComposer(renderer, rt);
  composer.renderTarget2.depthTexture = new THREE.DepthTexture(w, h);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.5, 0.5, 0.88); bloomPass.enabled = q.bloom; composer.addPass(bloomPass);
  gradePass = new ShaderPass(GradeShader);
  gradePass.uniforms.uNear.value = camera.near; gradePass.uniforms.uFar.value = camera.far;
  gradePass.uniforms.uRes.value.set(w, h); gradePass.uniforms.uInked.value = q.ink ? 1 : 0; gradePass.uniforms.uAmount.value = 0.42;
  gradePass.enabled = q.ink; composer.addPass(gradePass);
  // First-person weapon: its own scene on top, after the ink so it never clips into walls.
  vmPass = new RenderPass(vmScene, vmCam); vmPass.clear = false; vmPass.clearDepth = true; vmPass.enabled = false; composer.addPass(vmPass);
  nvPass = new ShaderPass(NVShader); nvPass.uniforms.uRes.value.set(w, h); nvPass.enabled = VIEW.nv; composer.addPass(nvPass);
  composer.addPass(new OutputPass());
}
// Adaptive resolution: if frames run long on a phone, render fewer pixels; recover when there is headroom.
let dprScale = 1, frameEma = 1 / 60, dprCheck = 0;
function adaptResolution(dt) {
  frameEma += (dt - frameEma) * 0.05; dprCheck += dt;
  if (dprCheck < 2) return; dprCheck = 0;
  if (frameEma > 1 / 36 && dprScale > 0.55) { dprScale = Math.max(0.55, dprScale - 0.15); onResize(true); }
  else if (frameEma < 1 / 56 && dprScale < 1) { dprScale = Math.min(1, dprScale + 0.1); onResize(true); }
}
function onResize(force) {
  const q = Q(), w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, q.dpr) * dprScale;
  if (!force && renderer.getPixelRatio() === dpr && renderer.domElement.width === Math.round(w * dpr) && renderer.domElement.height === Math.round(h * dpr)) return;
  renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
  camera.aspect = vmCam.aspect = w / h; camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
  setOutlineRes(Math.round(w * dpr), Math.round(h * dpr));
  buildPost(Math.round(w * dpr), Math.round(h * dpr));
}
function applyQuality() {
  const q = Q();
  renderer.shadowMap.enabled = q.shadow > 0; moon.castShadow = q.shadow > 0;
  if (q.shadow) { moon.shadow.mapSize.set(q.shadow, q.shadow); if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; } }
  buildLightPools();
  scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
  if (G) for (const e of G.ents) if (e.model && e.model.av) e.model.av.outlines(q.outlines);
  onResize(true);
}
let renderT = 0;
function renderFrame(dt) {
  renderT += dt;
  if (STATE === 'play') adaptResolution(dt);
  const q = Q();
  // shadows follow the view
  moon.position.set(VIEW.x - 14, 24, VIEW.z - 12); moon.target.position.set(VIEW.x, 0, VIEW.z);
  vmPass.enabled = !!(VM && VM.g.visible && G && STATE !== 'menu');
  nvPass.enabled = VIEW.nv && !!G && STATE !== 'menu';
  gradePass.uniforms.uTime.value = renderT; nvPass.uniforms.uTime.value = renderT;
  gradePass.uniforms.tDepth.value = composer.readBuffer.depthTexture;
  gradePass.uniforms.uDamage.value = Math.min(1, vignA * 0.8);
  void q;
  composer.render(dt);
}

// ============================================================ set dressing
// Static props are merged per material at load (the key-art recipe: hundreds of meshes, a couple of dozen draws).
class Batch {
  constructor() { this.groups = new Map(); }
  add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    const g = geo.clone(); g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);   // indexed: far less vertex work
    (this.groups.get(mat) || this.groups.set(mat, []).get(mat)).push(g);
  }
  box(w, h, d, mat, x, y, z, ry = 0, r = 0) { this.add(r > 0 ? roundedBox(w, h, d, r, 2) : new THREE.BoxGeometry(w, h, d), mat, x, y, z, 0, ry); }
  build(shadow = true) {
    for (const [mat, geos] of this.groups) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.castShadow = shadow && !mat.transparent; mesh.receiveShadow = !mat.transparent; mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
  }
}
let haloTex, poolTex, beamTex;
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function glowTextures() {
  const radial = (stops) => canvasTex(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); for (const [o, a] of stops) g.addColorStop(o, `rgba(255,255,255,${a})`); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
  haloTex = radial([[0, 1], [0.3, 0.45], [1, 0]]);
  poolTex = radial([[0, 0.9], [0.45, 0.4], [1, 0]]);
  beamTex = canvasTex(4, 128, (c) => { const g = c.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#fff'); g.addColorStop(0.4, '#666'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 4, 128); });
}
const MAT = {};
function materials() {
  Object.assign(MAT, {
    wall: hm('#2a2f37', 'plate', { wear: 0.25, wearCol: '#7a7f86', paint: 0.3, scale: 1.2 }),
    wallLo: hm('#1d2128', 'plate', { wear: 0.2, paint: 0.2, scale: 1.5 }),
    cap: hm('#3a4049', 'plate', { wear: 0.45 }),
    rib: hm('#171b21', 'plate', { wear: 0.1 }),
    perim: hm('#4a4f57', 'plate', { wear: 0.5, wearCol: '#9a9282', paint: 0.35, scale: 1.4 }),
    post: hm('#2a2d31', 'hard'), pole: hm('#262a2f', 'hard'),
    cont: ['#2c3a44', '#3a2e2a', '#2f3a2c', '#3d3f45', '#46362c'].map(c => hm(c, 'plate', { wear: 0.5, wearCol: '#9a8f7a', paint: 0.2, scale: 2 })),
    crate: hm('#4a3f2e', 'plate', { wear: 0.6, wearCol: '#c9b48e', paint: 0.25, scale: 5 }),
    tarp: hm('#3f4433', 'cloth', { map: webbing(), paint: 0.2, scale: 3 }),
    jersey: hm('#6a6e74', 'plate', { wear: 0.5, wearCol: '#b8b0a0', paint: 0.3, scale: 3 }),
    barrel: hm('#2f3a44', 'plate', { wear: 0.6, wearCol: '#9a8f7a' }), barrelR: hm('#5a2a24', 'plate', { wear: 0.6, wearCol: '#9a8f7a' }),
    pipe: hm('#3b4148', 'hard'), pipeR: hm('#6a4632', 'plate', { wear: 0.4 }),
    unit: hm('#5a5f66', 'plate', { wear: 0.4 }),
    glassDark: hm('#0c1118', 'hard', { spec: 1 }),
    winWarm: GLOW('#ffcf8a', 1.4), winCold: GLOW('#d8e4ff', 1.2),
    red: GLOW('#ff2a4a', 2.2), cyan: GLOW('#38d6f2', 2.0),
    sentWhite: hm('#c9d0d9', 'hard', { wear: 0.2, spec: 0.8 }), sentDark: hm('#1d2229', 'hard'),
    warden: hm('#8a8e93', 'plate', { wear: 0.3 }), wardenDark: hm('#1c1d20', 'plate'),
    fence: new THREE.MeshLambertMaterial({ color: '#5d656f', map: null, alphaTest: 0.5, side: THREE.DoubleSide }),
  });
  MAT.fence.map = canvasTex(64, 64, (c) => { c.clearRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 2; for (let i = -64; i < 128; i += 12) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 64, 64); c.stroke(); c.beginPath(); c.moveTo(i + 64, 0); c.lineTo(i, 64); c.stroke(); } });
  MAT.fence.map.wrapS = MAT.fence.map.wrapT = THREE.RepeatWrapping;
}
const isWall = (x, y) => x < 0 || y < 0 || x >= MW || y >= MH || GRID[y][x] === '#';
const isBorder = (x, y) => x === 0 || y === 0 || x === MW - 1 || y === MH - 1;
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
function buildGround() {
  const S = 1024, cw = S / MW, ch = S / MH;
  const tex = canvasTex(S, S, (c) => {
    const r = mulberry(7);
    c.fillStyle = '#5d636b'; c.fillRect(0, 0, S, S);
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const k = GRID[y][x], v = 86 + r() * 16 | 0;
      c.fillStyle = k === 'M' ? `rgb(${v + 14},${v + 12},${v + 8})` : `rgb(${v - 4},${v},${v + 6})`;
      c.fillRect(x * cw, y * ch, cw + 1, ch + 1);
    }
    for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.07})`; c.fillRect(r() * S, r() * S, 2, 2); }
    for (let i = 0; i < 60; i++) { c.fillStyle = r() < 0.6 ? 'rgba(10,12,16,.25)' : 'rgba(60,80,110,.16)'; c.beginPath(); c.ellipse(r() * S, r() * S, 8 + r() * 30, 5 + r() * 16, r() * 3, 0, TAU); c.fill(); }
    c.strokeStyle = 'rgba(10,12,16,.4)'; c.lineWidth = 1.5;
    for (let i = 0; i < 50; i++) { let x = r() * S, y = r() * S; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; c.lineTo(x, y); } c.stroke(); }
    // painted lanes in the open yard, hazard boxes round the uplinks, the Warden post
    c.fillStyle = 'rgba(160,135,60,.55)';
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (GRID[y][x] !== '#' && GRID[y][x] !== 'o' && y % 6 === 3 && x % 2 === 0) c.fillRect(x * cw + 4, y * ch + ch / 2 - 1.5, cw - 8, 3);
    for (const t of TERMS) { c.strokeStyle = 'rgba(220,180,60,.75)'; c.lineWidth = 3; c.strokeRect((t.cx - 1) * cw + 3, (t.cy - 1) * ch + 3, cw * 3 - 6, ch * 3 - 6); c.save(); c.beginPath(); c.rect((t.cx - 1) * cw + 3, (t.cy - 1) * ch + 3, cw * 3 - 6, ch * 3 - 6); c.clip(); c.fillStyle = 'rgba(220,180,60,.22)'; for (let i = -6; i < 8; i++) { c.beginPath(); c.moveTo((t.cx - 1) * cw + i * 14, (t.cy - 1) * ch); c.lineTo((t.cx - 1) * cw + i * 14 + 7, (t.cy - 1) * ch); c.lineTo((t.cx - 1) * cw + i * 14 + 7 + ch * 3, (t.cy + 2) * ch); c.lineTo((t.cx - 1) * cw + i * 14 + ch * 3, (t.cy + 2) * ch); c.fill(); } c.restore(); }
    c.font = `700 ${ch * 1.2}px Rajdhani, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const t of TERMS) { c.fillStyle = 'rgba(230,236,245,.5)'; c.fillText('UPLINK ' + t.name, (t.cx + 0.5) * cw, (t.cy + 2.6) * ch); }
    c.fillStyle = 'rgba(200,204,208,.55)'; c.fillText('WARDEN POST', 20.5 * cw, 3.2 * ch);
  });
  tex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W, WORLD_H).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#3a414b', map: tex }));
  ground.position.set(WORLD_W / 2, 0, WORLD_H / 2); ground.receiveShadow = true; scene.add(ground);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#151a20' }));
  outer.position.set(WORLD_W / 2, -0.02, WORLD_H / 2); outer.receiveShadow = true; scene.add(outer);
}
function buildStructures(B, BW) {
  const winCount = { warm: 0, cold: 0 };
  // interior walls: concrete block buildings, merged into row runs
  for (let y = 1; y < MH - 1; y++) {
    let x = 1;
    while (x < MW - 1) {
      if (GRID[y][x] !== '#') { x++; continue; }
      let x2 = x; while (x2 + 1 < MW - 1 && GRID[y][x2 + 1] === '#') x2++;
      const w = (x2 - x + 1) * CELL, cx = (x + x2 + 1) / 2 * CELL, cz = (y + 0.5) * CELL;
      B.box(w, WALL_H, CELL, MAT.wall, cx, WALL_H / 2, cz);
      B.box(w + 0.16, 0.18, CELL + 0.16, MAT.cap, cx, WALL_H + 0.09, cz, 0, 0.03);
      B.box(w + 0.04, 0.42, CELL + 0.04, MAT.wallLo, cx, 0.21, cz);
      x = x2 + 1;
    }
  }
  // exposed faces: panel ribs, windows, pipes and units
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    if (GRID[y][x] !== '#') continue;
    for (const [dx, dz] of DIRS) {
      if (isWall(x + dx, y + dz)) continue;
      const fx = (x + 0.5) * CELL + dx * CELL / 2, fz = (y + 0.5) * CELL + dz * CELL / 2, ry = Math.atan2(dx, dz), k = hash2(x * 7 + dx, y * 13 + dz);
      const tx = dz, tz = -dx;
      B.box(0.12, WALL_H - 0.3, 0.06, MAT.rib, fx + dx * 0.03 + tx * (CELL / 2 - 0.06), WALL_H / 2, fz + dz * 0.03 + tz * (CELL / 2 - 0.06), ry);
      if (k < 0.2) {
        const r = hash2(y * 3, x * 11), mat = r < 0.2 ? MAT.winWarm : r < 0.3 ? MAT.winCold : MAT.glassDark;
        if (mat === MAT.winWarm) winCount.warm++; if (mat === MAT.winCold) winCount.cold++;
        B.box(1.2, 0.7, 0.04, MAT.rib, fx + dx * 0.02, 2.15, fz + dz * 0.02, ry);
        (mat.isMeshBasicMaterial ? BW : B).box(1.05, 0.56, 0.05, mat, fx + dx * 0.035, 2.15, fz + dz * 0.035, ry);
      } else if (k < 0.3) B.add(new THREE.CylinderGeometry(0.07, 0.07, CELL, 8), k < 0.25 ? MAT.pipe : MAT.pipeR, fx + dx * 0.16, 2.6, fz + dz * 0.16, dx ? 0 : Math.PI / 2, 0, dx ? Math.PI / 2 : 0);
      else if (k > 0.94 && GRID[y + dz][x + dx] !== 'o') { B.box(0.9, 0.7, 0.5, MAT.unit, fx + dx * 0.26, 0.35, fz + dz * 0.26, ry, 0.05); B.box(0.6, 0.05, 0.4, MAT.rib, fx + dx * 0.26, 0.72, fz + dz * 0.26, ry); }
    }
  }
  // perimeter: precast panels, fence on top, the red line (red is information)
  const P = [];
  for (let x = 0; x < MW; x++) P.push([x, 0, 0, 1], [x, MH - 1, 0, -1]);
  for (let y = 1; y < MH - 1; y++) P.push([0, y, 1, 0], [MW - 1, y, -1, 0]);
  const fenceGeos = [];
  for (const [x, y, dx, dz] of P) {
    const cx = (x + 0.5) * CELL, cz = (y + 0.5) * CELL, ry = Math.atan2(dx, dz);
    B.box(CELL, 2.6, 0.4, MAT.perim, cx, 1.3, cz, ry);
    B.box(CELL + 0.02, 0.12, 0.55, MAT.cap, cx, 2.66, cz, ry);
    B.box(0.12, 1.9, 0.12, MAT.post, cx + dz * 0.95, 3.6, cz - dx * 0.95, 0);
    B.box(CELL, 0.05, 0.05, MAT.post, cx, 4.5, cz, ry);
    BW.box(CELL, 0.025, 0.025, MAT.red, cx + dx * 0.04, 4.0, cz + dz * 0.04, ry);
    const f = new THREE.PlaneGeometry(CELL, 1.8); f.rotateY(ry); f.translate(cx, 3.6, cz);
    const uv = f.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 2.7); fenceGeos.push(f);
  }
  const fence = new THREE.Mesh(mergeGeometries(fenceGeos), MAT.fence); scene.add(fence);
  void winCount;
}
function buildCover(B) {
  const barrel = new THREE.CylinderGeometry(0.36, 0.36, LOW_H, 16);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (GRID[y][x] !== 'o') continue;
    const cx = (x + 0.5) * CELL, cz = (y + 0.5) * CELL, k = hash2(x, y);
    if (k < 0.25) { for (const [ox, oz] of [[-0.45, -0.45], [0.42, -0.38], [-0.38, 0.45], [0.45, 0.45]]) B.add(barrel, k < 0.12 ? MAT.barrelR : MAT.barrel, cx + ox, LOW_H / 2, cz + oz, 0, k * 9); }
    else if (k < 0.55) { B.box(0.92, 1.1, 0.92, MAT.crate, cx - 0.45, 0.55, cz - 0.42, 0.05, 0.04); B.box(0.92, 1.1, 0.92, MAT.crate, cx + 0.47, 0.55, cz + 0.4, -0.1, 0.04); B.box(0.92, 0.9, 0.92, MAT.crate, cx + 0.4, 0.45, cz - 0.5, 0.2, 0.04); if (k > 0.45) B.box(0.8, 0.8, 0.8, MAT.crate, cx - 0.2, 1.5, cz, 0.4, 0.04); }
    else if (k < 0.8) { B.box(1.84, 0.95, 1.6, MAT.tarp, cx, 0.5, cz, k * 3, 0.25); B.box(1.9, 0.14, 1.7, MAT.crate, cx, 0.07, cz, k * 3, 0.02); }
    else { const vert = !isWall(x, y - 1) && GRID[y - 1] && GRID[y - 1][x] === 'o' || GRID[y + 1] && GRID[y + 1][x] === 'o'; const ry = vert ? 0 : Math.PI / 2;
      B.box(0.7, 0.35, CELL, MAT.jersey, cx, 0.175, cz, ry, 0.04); B.box(0.36, 0.75, CELL, MAT.jersey, cx, 0.72, cz, ry, 0.05); }
  }
}
function buildBackdrop(B, BW) {
  // container stacks and a data hall beyond the fence: silhouettes against the slightly brighter sky
  const r = mulberry(21);
  for (let i = 0; i < 26; i++) {
    const side = i % 4, t = r();
    let x, z, ry;
    if (side === 0) { x = t * WORLD_W; z = -6 - r() * 10; ry = 0; } else if (side === 1) { x = t * WORLD_W; z = WORLD_H + 6 + r() * 10; ry = 0; }
    else if (side === 2) { x = -6 - r() * 10; z = t * WORLD_H; ry = Math.PI / 2; } else { x = WORLD_W + 6 + r() * 8; z = t * WORLD_H * 0.4; ry = Math.PI / 2; }
    const n = 1 + (r() * 3 | 0);
    for (let s = 0; s < n; s++) { B.box(6.06, 2.6, 2.44, MAT.cont[(i + s) % 5], x + (r() - 0.5) * 0.4, 1.3 + s * 2.6, z, ry + (r() - 0.5) * 0.06, 0.05); }
  }
  // the data hall (east): window grid, mostly dark, a cyan data band
  const hx = WORLD_W + 40, hz = WORLD_H * 0.62;
  B.box(30, 16, 46, MAT.wall, hx, 8, hz);
  B.box(30.4, 0.6, 46.4, MAT.cap, hx, 16.3, hz);
  BW.box(0.1, 0.5, 46, MAT.cyan, hx - 15.06, 12.2, hz);
  for (let y = 0; y < 4; y++) for (let k = 0; k < 14; k++) {
    const q = r(); const m = q < 0.15 ? MAT.winWarm : q < 0.23 ? MAT.winCold : MAT.glassDark;
    (m.isMeshBasicMaterial ? BW : B).box(0.06, 1.2, 2, m, hx - 15.03, 2.5 + y * 2.6, hz - 20 + k * 3.1);
  }
  // comms tower with aviation beacons
  const tx = -24, tz = 10;
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; B.add(new THREE.CylinderGeometry(0.08, 0.14, 34, 6), MAT.post, tx + Math.cos(a) * 1.2, 17, tz + Math.sin(a) * 1.2, Math.sin(a) * 0.04, 0, -Math.cos(a) * 0.04); }
  for (let y = 3; y < 33; y += 3) B.box(2.2, 0.06, 2.2, MAT.post, tx, y, tz);
  for (const y of [20, 34.2]) BW.add(new THREE.SphereGeometry(0.22, 10, 8), MAT.red, tx, y, tz);
  // tree line
  const pine = new THREE.ConeGeometry(1.6, 7, 7), trunk = hm('#0f1418', 'cloth');
  for (let i = 0; i < 70; i++) { const a = r() * TAU, d = 75 + r() * 50; B.add(pine, trunk, WORLD_W / 2 + Math.cos(a) * d, 3.2 + r() * 1.5, WORLD_H / 2 + Math.sin(a) * d * 0.8, 0, 0, 0, 1 + r() * 0.8, 1 + r() * 0.9, 1 + r() * 0.8); }
}
function buildLamps(B) {
  const headGeo = roundedBox(0.62, 0.14, 0.3, 0.05, 2);
  for (const l of LAMPS) {
    // pole beside the lamp head; the head (and the light) sits over the cell centre
    l.px = l.x + 0.55; l.pz = l.z; l.y = 5.75;
    B.add(new THREE.CylinderGeometry(0.08, 0.11, 6, 10), MAT.pole, l.px, 3, l.pz);
    B.box(0.75, 0.08, 0.1, MAT.pole, l.x + 0.25, 5.98, l.z);
    B.add(headGeo, MAT.pole, l.x, 5.88, l.z);
    B.box(0.5, 0.5, 0.2, MAT.unit, l.px + 0.12, 2.4, l.pz, Math.PI / 2, 0.03);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.04, 0.22), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf8a').multiplyScalar(3) }));
    bulb.position.set(l.x, 5.8, l.z); scene.add(bulb);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: '#ffb25e', transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(2.6, 2.0, 1); halo.position.set(l.x, 5.72, l.z); scene.add(halo);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(3.4, 5.6, 22, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, color: '#ffb25e', transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    cone.position.set(l.x, 5.75 - 2.8, l.z); scene.add(cone);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(LAMP_R * 1.5, LAMP_R * 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, color: '#ff9c48', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
    pool.position.set(l.x, 0.03, l.z); scene.add(pool);
    Object.assign(l, { bulb, halo, cone, pool, flicker: false });
  }
}
function drawTermScreen(t, st) {
  const c = t.scr.getContext('2d'), W = 256, H = 128;
  const col = st.done ? '#9fe07a' : st.hotT > 0 ? '#f2b35b' : '#38d6f2';
  c.fillStyle = '#04080c'; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(56,214,242,.05)'; for (let y = 0; y < H; y += 4) c.fillRect(0, y, W, 2);
  c.fillStyle = col; c.font = '700 30px Rajdhani, monospace'; c.fillText('UPLINK ' + t.name, 14, 36);
  c.font = '600 18px "JetBrains Mono", monospace';
  c.fillText(st.done ? 'BREACHED' : st.hotT > 0 ? 'UPLOAD ' + Math.round(st.prog * 100) + '%' : st.prog > 0 ? 'HELD ' + Math.round(st.prog * 100) + '%' : 'SENTINEL · LOCKED', 14, 66);
  c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(14, 86, W - 28, 20); c.fillRect(18, 90, (W - 36) * st.prog, 12);
  t.scrTex.needsUpdate = true;
  t.seamMat.color.set(st.done ? '#9fe07a' : st.hotT > 0 ? '#f2b35b' : '#38d6f2').multiplyScalar(2);
}
function buildTerminals() {
  // SENTINEL uplink consoles: clean, pale, cyan seams, one red sensor (cold light is the machine's)
  for (const t of TERMS) {
    const g = new THREE.Group(), k = K(g);
    t.seamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38d6f2').multiplyScalar(2) });
    k.rb(1.6, 0.14, 1.1, 0.04, MAT.sentDark, 0, 0.07, 0);
    k.rb(1.4, 0.9, 0.85, 0.12, MAT.sentWhite, 0, 0.58, 0);
    k.rb(1.42, 0.04, 0.87, 0.02, t.seamMat, 0, 0.42, 0);
    k.rb(1.42, 0.04, 0.87, 0.02, t.seamMat, 0, 0.82, 0);
    t.scr = document.createElement('canvas'); t.scr.width = 256; t.scr.height = 128;
    t.scrTex = new THREE.CanvasTexture(t.scr); t.scrTex.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.MeshBasicMaterial({ map: t.scrTex });
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(0, 1.12, s * 0.2); p.rotation.set(s * 0.45, s > 0 ? 0 : Math.PI, 0); g.add(p);
      K(p).rb(1.2, 0.5, 0.06, 0.03, MAT.sentDark, 0, 0, 0);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.4), sm); scr.position.z = 0.032; p.add(scr);
    }
    k.cyl(0.03, 0.04, 1.6, MAT.sentDark, 0.6, 1.8, 0.3);
    k.lathe([[0.001, 0], [0.22, 0.05], [0.26, 0.12], [0.001, 0.12]], MAT.sentWhite, 0.6, 2.5, 0.3, -0.6, 0.5, 0);
    t.tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2030').multiplyScalar(3) });
    t.tip = k.ball(0.045, t.tipMat, 0.6, 2.63, 0.3);
    t.light = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: '#38d6f2', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    t.light.scale.set(2.8, 1.6, 1); t.light.position.set(0, 1.1, 0); g.add(t.light);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.position.set(t.x, 0, t.z); scene.add(g); t.mesh = g; t.drawn = '';
    drawTermScreen(t, { prog: 0, done: false, hotT: 0 });
  }
}
function wardenHexTex() {
  return canvasTex(128, 128, (c) => {
    c.fillStyle = '#2a2d31'; c.fillRect(0, 0, 128, 128);
    c.translate(64, 56); c.fillStyle = '#8a8e93'; c.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; c.lineTo(Math.cos(a) * 34, Math.sin(a) * 34); } c.fill();
    c.fillStyle = '#ff4050'; c.fillRect(-20, -4, 40, 8);
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#c8ccd0'; c.font = '700 18px Rajdhani, sans-serif'; c.textAlign = 'center'; c.fillText('BREAKER', 64, 116);
  });
}
function buildSwitches() {
  const tex = wardenHexTex();
  for (const s of SWITCHES) {
    const g = new THREE.Group(), k = K(g);
    k.rb(0.6, 0.78, 0.18, 0.05, MAT.warden, 0, 0, 0);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshLambertMaterial({ map: tex })); plate.position.set(0, 0.15, 0.092); g.add(plate);
    k.rb(0.1, 0.32, 0.04, 0.02, MAT.wardenDark, 0, -0.18, 0.1);
    const lever = new THREE.Group(); lever.position.set(0, -0.18, 0.11); g.add(lever);
    K(lever).cyl(0.022, 0.022, 0.24, MAT.wardenDark, 0, 0.12, 0); K(lever).ball(0.05, hm('#d8432f', 'hard'), 0, 0.25, 0);
    lever.rotation.x = 0.7;
    const lampM = new THREE.MeshBasicMaterial({ color: '#3cf28a' });
    k.ball(0.04, lampM, 0.21, -0.3, 0.09);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: '#3cf28a', transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(0.5, 0.5, 1); glow.position.set(0.21, -0.3, 0.12); g.add(glow);
    k.cyl(0.04, 0.04, WALL_H - 1.8, MAT.wardenDark, 0, (WALL_H - 1.8) / 2 + 0.38, -0.02);
    g.position.set(s.x, 1.4, s.z); g.rotation.y = Math.atan2(s.dx, s.dz); scene.add(g);
    Object.assign(s, { mesh: g, lever, lampM, glow });
  }
}
function buildSky() {
  // Batch Window sky: horizon rgb(.035,.05,.09) to zenith rgb(.008,.012,.03), stars, moon at (-0.35, 0.42, -0.84)
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ vec3 P = normalize(vP); float h = clamp(P.y, 0.0, 1.0);
      vec3 c = mix(vec3(0.035, 0.05, 0.09), vec3(0.008, 0.012, 0.03), pow(h, 0.5));
      vec3 md = normalize(vec3(-0.35, 0.42, -0.84)); float m = dot(P, md);
      c += vec3(0.55, 0.62, 0.8) * smoothstep(0.9993, 0.9996, m) + vec3(0.08, 0.1, 0.16) * pow(max(m, 0.0), 40.0);
      gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.position.set(WORLD_W / 2, 0, WORLD_H / 2); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  const n = 700, p = new Float32Array(n * 3), r = mulberry(3);
  for (let i = 0; i < n; i++) { const a = r() * TAU, e = 0.1 + r() * 1.35, R = 280; p[i * 3] = WORLD_W / 2 + Math.cos(a) * Math.cos(e) * R; p[i * 3 + 1] = Math.sin(e) * R; p[i * 3 + 2] = WORLD_H / 2 + Math.sin(a) * Math.cos(e) * R; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfd8ff', size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
  stars.frustumCulled = false; scene.add(stars);
}
function buildWorld() {
  glowTextures(); materials();
  const cpts = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) cpts.push((x + 0.5) * CELL, (y + 0.5) * CELL);
  cellField = makeField(cpts);
  buildGround();
  const B = new Batch(), BW = new Batch();
  buildStructures(B, BW); buildCover(B); buildBackdrop(B, BW); buildLamps(B);
  B.build(true); BW.build(false);
  buildTerminals(); buildSwitches(); buildSky();
  relight();
}
// ---- per-frame fixtures: lamps (and their pooled lights), breakers, uplink screens
let fixT = 0;
function updateFixtures(dt, terms, breakerCd) {
  const now = performance.now();
  for (const l of LAMPS) {
    const on = l.alive || (l.flicker && Math.random() < 0.3);
    l.bulb.visible = on; l.halo.visible = on; l.cone.visible = l.alive; l.pool.visible = l.alive;
  }
  // nearest live lamps get the real lights, faded out with distance so the hand-off is invisible
  const n = LIGHT_POOL.length, cx = camera.position.x, cz = camera.position.z;
  const near = LAMPS.filter(l => l.alive || l.flicker).map(l => [Math.hypot(l.x - cx, l.z - cz), l]).sort((a, b) => a[0] - b[0]);
  LIGHT_POOL.forEach((L, i) => {
    const e = i < n && near[i];
    if (!e) { L.intensity = 0; return; }
    const [d, l] = e, on = l.alive || Math.random() < 0.3;
    L.position.set(l.x, 5.45, l.z); L.intensity = on ? 42 * clamp(1 - (d - 26) / 14, 0, 1) : 0;
  });
  const ready = breakerCd <= 0;
  for (const s of SWITCHES) {
    s.lampM.color.set(ready ? '#3cf28a' : '#ff2a4a'); s.glow.material.color.set(ready ? '#3cf28a' : '#ff2a4a');
    s.glow.material.opacity = ready ? 0.6 + 0.3 * Math.sin(now / 300) : 0.5;
    s.lever.rotation.x += ((ready ? 0.7 : -0.7) - s.lever.rotation.x) * Math.min(1, dt * 10);
  }
  fixT -= dt; if (fixT > 0 || !terms) return; fixT = 0.2;
  TERMS.forEach((t, i) => {
    const st = terms[i], key = `${Math.round(st.prog * 100)}|${st.done}|${st.hotT > 0}`;
    if (key !== t.drawn) { t.drawn = key; drawTermScreen(t, st); t.light.material.color.set(st.done ? '#9fe07a' : st.hotT > 0 ? '#f2b35b' : '#38d6f2'); }
    t.tip.visible = Math.floor(now / 600) % 2 === 0;
  });
}
