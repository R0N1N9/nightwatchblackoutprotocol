// ============================================================ networking
// Host-authoritative. The host simulates everything except the guest's own
// movement and aim, which the guest owns. Both sides send "latest state plus a
// short ring of recent events", so a dropped update never loses an event.
// Transport: the claude.ai room (presence) when available, otherwise PeerJS.
const NET = {
  kind: null, role: null, code: '', lobby: null, room: null, peer: null, conn: null,
  run: 0, seenSeq: 0, gSeq: 0, lastRecv: 0, sendT: 0, partner: null, ring: [], seq: 0, guestRun: -1, lastPres: null,
  openGames: [], roomState: 'checking',
};
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function partnerHere() { return NET.partner && performance.now() - NET.lastRecv < 5000; }
function netStatus(t, cls) { const el = $('netStatus'); el.textContent = t; el.className = 'status' + (cls ? ' ' + cls : ''); }

async function probeRoom() {
  let room = null;
  try { room = window.claude && window.claude.use ? await Promise.race([window.claude.use('room'), new Promise(r => setTimeout(() => r(null), 11000))]) : null; } catch (_) { room = null; }
  if (room) {
    NET.lobby = room; NET.roomState = 'on';
    room.onPeers(ch => {
      NET.openGames = ch.peers.filter(p => !p.sameTab && p.presence && typeof p.presence.open === 'string' && /^[A-Z]{4}$/.test(p.presence.open))
        .map(p => ({ code: p.presence.open, name: String(p.presence.hn || 'Host').slice(0, 14) }));
      renderOpenGames();
    }, () => { NET.roomState = 'off'; NET.lobby = null; renderOpenGames(); });
  } else NET.roomState = 'off';
  renderOpenGames();
}
function renderOpenGames() {
  const box = $('openGames'); box.textContent = '';
  if (NET.roomState === 'checking') { $('netHelp').textContent = 'Connecting to the game service…'; return; }
  $('netHelp').textContent = NET.roomState === 'on'
    ? 'One of you hosts and picks the mode. Your friend opens this same page, signed in, and joins below or with the code.'
    : 'One of you hosts and picks the mode. The other opens this same page and joins with the 4-letter code.';
  for (const g of NET.openGames.slice(0, 4)) {
    const b = document.createElement('button'); b.className = 'btn';
    b.innerHTML = `Join ${escapeHtml(g.name)}<small>Game ${g.code}</small>`;
    b.addEventListener('click', () => joinGame(g.code)); box.appendChild(b);
  }
}
function loadPeerJS() {
  return new Promise((res, rej) => {
    if (window.Peer) return res();
    const s = document.createElement('script'); s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
    s.onload = () => window.Peer ? res() : rej(); s.onerror = rej; document.head.appendChild(s);
  });
}
function netSendRaw(d) {
  if (NET.kind === 'room' && NET.room) NET.room.presence({ d }).catch(() => {});
  else if (NET.kind === 'peer' && NET.conn && NET.conn.open) { try { NET.conn.send(d); } catch (_) {} }
}
function onRoomPeers(ch) {
  const want = NET.role === 'host' ? 'g' : 'h';
  const p = ch.peers.find(q => !q.sameTab && q.presence && q.presence.d && q.presence.d.t === want);
  if (p && p.presence !== NET.lastPres) { NET.lastPres = p.presence; onRecv(p.presence.d); }
}
async function hostGame() {
  initAudio(); netLeave();
  NET.role = 'host'; NET.code = Array.from({ length: 4 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join('');
  NET.partner = null; NET.run = 0;
  netStatus('Opening a game…');
  if (NET.roomState === 'on') {
    try {
      NET.kind = 'room'; NET.room = await NET.lobby.join('bp-' + NET.code.toLowerCase());
      NET.room.onPeers(onRoomPeers, () => netDrop('Connection to the game service ended.'));
      NET.lobby.presence({ open: NET.code, hn: SET.name || 'Host' }).catch(() => {});
    } catch (err) { netStatus('Could not open a game here (' + (err && err.code || 'error') + ').', 'err'); NET.role = null; return; }
  } else {
    try { await loadPeerJS(); } catch (_) { netStatus('The multiplayer service did not load. Check your connection and try again.', 'err'); NET.role = null; return; }
    NET.kind = 'peer';
    await new Promise(res => {
      const peer = NET.peer = new Peer('blackoutp-v1-' + NET.code, { debug: 0 });
      peer.on('open', res);
      peer.on('connection', c => {
        if (NET.conn && NET.conn.open) { c.on('open', () => c.close()); return; }
        NET.conn = c; c.on('data', onRecv); c.on('close', () => { if (NET.conn === c) NET.conn = null; });
      });
      peer.on('error', e => { if (e.type === 'unavailable-id') { NET.code = Array.from({ length: 4 }, () => CODE_CH[Math.floor(Math.random() * 24)]).join(''); } netStatus('Network error: ' + (e.type || e), 'err'); res(); });
    });
  }
  showLobby();
}
async function joinGame(code) {
  initAudio();
  code = (code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) { netStatus('Enter the 4-letter code from the host.', 'err'); return; }
  netLeave();
  NET.role = 'guest'; NET.code = code; NET.partner = null; NET.guestRun = -1; NET.seq = 0; NET.ring = [];
  netStatus('Joining ' + code + '…');
  if (NET.roomState === 'on') {
    try {
      NET.kind = 'room'; NET.room = await NET.lobby.join('bp-' + code.toLowerCase());
      NET.room.onPeers(onRoomPeers, () => netDrop('Connection to the game service ended.'));
    } catch (err) { netStatus('Could not join (' + (err && err.code || 'error') + ').', 'err'); NET.role = null; return; }
  } else {
    try { await loadPeerJS(); } catch (_) { netStatus('The multiplayer service did not load. Check your connection and try again.', 'err'); NET.role = null; return; }
    NET.kind = 'peer';
    const peer = NET.peer = new Peer({ debug: 0 });
    peer.on('open', () => {
      const c = NET.conn = peer.connect('blackoutp-v1-' + code, { reliable: true, serialization: 'json' });
      c.on('data', onRecv); c.on('close', () => { if (NET.conn === c) netDrop('The host closed the game.'); });
    });
    peer.on('error', e => netStatus(e.type === 'peer-unavailable' ? 'No game with that code. Check it with your friend.' : 'Network error: ' + (e.type || e), 'err'));
  }
  NET.joinT = performance.now();
  setTimeout(() => { if (NET.role === 'guest' && !NET.partner && NET.code === code) netStatus('No host answered for ' + code + '. Check the code, and that your friend is still on the lobby screen.', 'err'); }, 9000);
}
function netLeave() {
  if (NET.lobby) NET.lobby.presence({ open: null, hn: null }).catch(() => {});
  if (NET.room) { try { NET.room.leave(); } catch (_) {} }
  if (NET.conn) { try { NET.conn.close(); } catch (_) {} }
  if (NET.peer) { try { NET.peer.destroy(); } catch (_) {} }
  NET.room = NET.conn = NET.peer = null; NET.role = null; NET.kind = null; NET.partner = null; NET.lastPres = null;
}
function netDrop(msg) {
  if (!NET.role) return;
  const wasGuest = NET.role === 'guest';
  netLeave();
  if (STATE === 'play' || STATE === 'end' || STATE === 'lobby') { quitToMenu(); showScreen('sFriend'); }
  netStatus(msg, 'err');
  if (wasGuest) toast(msg, 3500);
}

// ---- payloads
function hostPayload() {
  const base = { t: 'h', run: NET.run, hn: SET.name || 'Host' };
  if (!G || STATE === 'lobby' || G.role !== 'host') return Object.assign(base, { ph: 'lobby', cfg: lobbyCfg() });
  const now = G.t;
  G.ring = G.ring.filter(o => now - o.at < 1.2);
  const ge = G.ents.find(e => e.ctrl === 'guest');
  const d = Object.assign(base, {
    ph: G.over ? 'end' : 'play', cfg: G.cfg, tm: R1(G.time), st: R1(G.startT), tk: G.tickets,
    e: G.ents.map(e => [R2(e.x), R2(e.z), R2(e.yaw), R2(e.pitch), Math.round(e.hp),
      (e.crouch ? 1 : 0) | (e.moving ? 2 : 0) | (e.sprint ? 4 : 0) | (e.state === 'down' ? 8 : 0) | (e.state === 'dead' ? 16 : 0) | (e.cloakT > 0 ? 32 : 0) | (e.revealT > 0 ? 64 : 0) | (e.firedT > 0 ? 128 : 0) | (e.blindT > 0 ? 256 : 0) | (e.stunT > 0 ? 512 : 0) | (e.prone ? 1024 : 0) | (e.ads ? 2048 : 0) | (e.nv ? 4096 : 0) | (e.lightOff > 0 ? 8192 : 0),
      e.sp, R1(e.vx), R1(e.vz), e.ai && e.state === 'alive' ? e.ai.icon() : 0]),
    dr: G.drones.map(d => [R1(d.x), R1(d.y), R1(d.z)]),
    tr: G.terms.map(t => [R2(t.prog), t.hotT > 0 ? 1 : 0]),
    lm: LAMPS.map(l => l.alive ? 1 : l.flicker ? 2 : 0).join(''), bk: R1(G.breakerCd),
    n: G.nades.map(n => [R1(n.x), R1(n.y), R1(n.z), n.type === 'emp' ? 1 : 0]),
    g: ge ? [R1(ge.cd[0]), R1(ge.cd[1]), R1(ge.cloakT), R1(ge.downT), R1(ge.respawnT), ge.hackTerm, ge.reviveId, R2(ge.reviveProg), R2(detectOf(ge)), R1(ge.blindT)] : null,
    ev: G.ring.map(o => o.e),
    ov: G.over ? { w: G.over.w, why: G.over.why, s: G.ents.map(e => [e.stats.k, e.stats.d, e.stats.h, e.stats.r]) } : null,
  });
  // keep the payload under the 4 KB presence limit
  let s = JSON.stringify(d);
  while (s.length > 3700 && d.ev.length) { d.ev.shift(); s = JSON.stringify(d); }
  return d;
}
function guestPayload() {
  const d = { t: 'g', run: NET.guestRun, name: SET.name || 'Friend', ev: [] };
  if (G && G.role === 'guest' && STATE !== 'menu') {
    const e = entById(G.me);
    if (e) d.me = [R2(e.x), R2(e.z), R2(e.yaw), R2(e.pitch), (e.crouch ? 1 : 0) | (e.moving ? 2 : 0) | (e.sprint ? 4 : 0) | (e.prone ? 8 : 0) | (e.ads ? 16 : 0) | (e.nv ? 32 : 0), R1(e.vx), R1(e.vz), e.sp];
    const now = performance.now(); NET.ring = NET.ring.filter(o => now - o.at < 1500).slice(-24);
    d.ev = NET.ring.map(o => o.e);
  }
  return d;
}
function guestEv(...e) { NET.ring.push({ at: performance.now(), e: [++NET.seq, ...e] }); }
function netShot(ox, oy, oz, dx, dy, dz) { guestEv('s', R2(ox), R2(oy), R2(oz), Math.round(dx * 1000) / 1000, Math.round(dy * 1000) / 1000, Math.round(dz * 1000) / 1000); }
function netAct(a, e) { if (a === 'use') guestEv('u'); else guestEv('a', +a[2], R2(e.yaw), R2(e.pitch)); }
function detectOf(e) { let m = 0; for (const o of G.ents) if (o.ai && o.team === 'merc' && o.state === 'alive') m = Math.max(m, o.ai.meter[e.id] || 0); return Math.min(1, m); }

function onRecv(d) {
  if (!d || typeof d !== 'object') return;
  NET.lastRecv = performance.now();
  if (NET.role === 'host' && d.t === 'g') {
    const first = !NET.partner;
    NET.partner = { name: String(d.name || 'Friend').slice(0, 12) };
    if (first) { sfx('click'); if (STATE === 'lobby') renderLobby(); else toast(NET.partner.name + ' connected'); }
    if (STATE === 'lobby') renderLobbyStatus();
    if (G && G.role === 'host' && d.run === NET.run && (STATE === 'play' || STATE === 'end')) applyGuest(d);
  } else if (NET.role === 'guest' && d.t === 'h') {
    const first = !NET.partner;
    NET.partner = { name: String(d.hn || 'Host').slice(0, 12) };
    if (first) { netStatus('Connected', 'ok'); sfx('click'); }
    if (d.ph === 'lobby') {
      if (STATE !== 'lobby') { if (STATE === 'play' || STATE === 'end') quitToMenu(true); showLobby(d.cfg); }
      else { NET.hostCfg = d.cfg; renderLobby(); }
      return;
    }
    if (d.run !== NET.guestRun) {
      if (!d.cfg || d.ph === 'end') return;
      NET.guestRun = d.run; NET.seq = 0; NET.ring = []; NET.seenSeq = 0;
      const cfg = Object.assign({}, d.cfg); beginMatch(cfg, 'guest');
    }
    if (G && G.role === 'guest') applySnap(d);
  }
}
function applyGuest(d) {
  const e = G.ents.find(x => x.ctrl === 'guest'); if (!e) return;
  const m = d.me;
  if (m && m[7] === e.sp && e.state === 'alive' && e.stunT <= 0) {
    e.x = +m[0]; e.z = +m[1]; e.yaw = +m[2]; e.pitch = +m[3];
    e.crouch = !!(m[4] & 1); e.moving = !!(m[4] & 2); e.sprint = !!(m[4] & 4); e.prone = !!(m[4] & 8); e.ads = !!(m[4] & 16); e.nv = !!(m[4] & 32); e.vx = +m[5]; e.vz = +m[6];
    if (!isFinite(e.x) || !isFinite(e.z)) { e.x = e.rx; e.z = e.rz; }
    [e.x, e.z] = collideCircle(e.x, e.z, ENT_R);
  }
  if (!Array.isArray(d.ev)) return;
  for (const ev of d.ev) {
    if (!Array.isArray(ev) || !(ev[0] > NET.gSeq)) continue;
    NET.gSeq = ev[0];
    if (e.state !== 'alive') continue;
    if (ev[1] === 's' && G.startT <= 0 && !G.over) {
      const l = Math.hypot(ev[5], ev[6], ev[7]) || 1;
      e.firedT = 0.5;
      resolveShot(e, +ev[2], +ev[3], +ev[4], ev[5] / l, ev[6] / l, ev[7] / l);
    } else if (ev[1] === 'a') useAbility(e, ev[2] ? 1 : 0, +ev[3], +ev[4]);
    else if (ev[1] === 'u') doUse(e);
  }
}
function applySnap(d) {
  G.time = d.tm; G.startT = d.st; G.tickets = d.tk;
  const me = entById(G.me);
  (d.e || []).forEach((a, i) => {
    const e = G.ents[i]; if (!e) return;
    const f = a[5];
    const prevState = e.state;
    e.state = f & 16 ? 'dead' : f & 8 ? 'down' : 'alive';
    e.hp = a[4]; e.stunT = f & 512 ? 0.3 : 0;
    if (e === me) {
      if (a[6] !== e.sp) { e.sp = a[6]; e.x = e.rx = a[0]; e.z = e.rz = a[1]; e.yaw = a[2]; e.pitch = 0; e.ammo = KIT[e.team].wpn.mag; e.reloadT = 0; INP.crouch = false; }
      if (prevState === 'alive' && e.state !== 'alive') { e.reloadT = 0; }
    } else {
      e.x = a[0]; e.z = a[1]; e.yaw = a[2]; e.pitch = a[3]; e.crouch = !!(f & 1); e.moving = !!(f & 2); e.sprint = !!(f & 4);
      e.vx = a[7]; e.vz = a[8]; e.sp = a[6]; e.blindT = f & 256 ? 0.5 : 0; e.prone = !!(f & 1024); e.ads = !!(f & 2048); e.nv = !!(f & 4096); e.icon = a[9] | 0;
      if (prevState === 'dead' && e.state === 'alive') { e.rx = e.x; e.rz = e.z; }
    }
    e.cloakT = f & 32 ? 1 : 0; e.revealT = f & 64 ? 1 : 0; e.firedT = f & 128 ? 0.3 : 0; e.lightOff = f & 8192 ? 1 : 0;
  });
  if (d.g && me) { me.cd[0] = d.g[0]; me.cd[1] = d.g[1]; me.cloakT = d.g[2]; me.downT = d.g[3]; me.respawnT = d.g[4]; me.hackTerm = d.g[5]; me.reviveId = d.g[6]; me.reviveProg = d.g[7]; G.gDet = d.g[8]; if (d.g[9] > me.blindT) me.blindT = d.g[9]; }
  (d.tr || []).forEach((t, i) => { const st = G.terms[i]; if (!st) return; st.prog = t[0]; st.done = t[0] >= 1; st.hotT = t[1] ? 0.5 : 0; });
  if (typeof d.lm === 'string' && d.lm !== G.lampMask) { G.lampMask = d.lm; let ch = false; LAMPS.forEach((l, i) => { const a = d.lm[i] === '1'; l.flicker = d.lm[i] === '2'; if (l.alive !== a) { l.alive = a; ch = true; } }); if (ch) relight(); }
  G.breakerCd = +d.bk || 0;
  syncNades((d.n || []).map(n => [n[0], n[1], n[2], n[3] ? 'emp' : 'frag']));
  G.droneList = Array.isArray(d.dr) ? d.dr : [];
  for (const ev of d.ev || []) if (Array.isArray(ev) && ev[0] > NET.seenSeq) { NET.seenSeq = ev[0]; try { playEv(ev); } catch (_) {} }
  if (d.ov && !G.over) { G.over = { w: d.ov.w, why: d.ov.why, t: G.t }; (d.ov.s || []).forEach((s, i) => { const e = G.ents[i]; if (e) e.stats = { k: s[0], d: s[1], h: s[2], r: s[3] }; }); }
}
function netTick() {
  if (!NET.role) return;
  const now = performance.now();
  if (now - NET.sendT < 50) return; NET.sendT = now;
  netSendRaw(NET.role === 'host' ? hostPayload() : guestPayload());
  // dropouts
  if (NET.partner && now - NET.lastRecv > 12000) {
    if (NET.role === 'host') {
      const name = NET.partner.name; NET.partner = null;
      if (G && G.role === 'host' && STATE === 'play') { const e = G.ents.find(x => x.ctrl === 'guest'); if (e) { e.ctrl = 'ai'; e.ai = makeAI(e); } toast(`${name} disconnected. A bot took over.`, 3500); }
      if (STATE === 'lobby') renderLobby();
    } else netDrop('Lost connection to the host.');
  }
}

// ============================================================ menus
let STATE = 'menu', paused = false;
const SOLO = Object.assign({ team: 'spy', spies: 2, mercs: 4, diff: 1, time: 360 }, store('solo') || {});
const LOB = Object.assign({ mode: 'coop-spy', side: 'spy', spies: 2, mercs: 4, diff: 1, time: 360 }, store('lob') || {});
function showScreen(id) { document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; }); }
function hideScreens() { document.querySelectorAll('.screen').forEach(s => { s.hidden = true; }); }
function segBind(el, get, set) {
  const sync = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v) === String(get())));
  el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { set(b.dataset.v); sync(); sfx('click'); }));
  sync(); return sync;
}
function stepBind(el, get, set, min, max) {
  const out = el.querySelector('output'); const sync = () => { out.textContent = get(); };
  el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { set(clamp(get() + +b.dataset.d, min(), max)); sync(); sfx('click'); }));
  sync(); return sync;
}
function humansOn(team, cfg) { return (cfg.hostTeam === team ? 1 : 0) + (cfg.guestTeam === team ? 1 : 0); }
function lobbyCfg() {
  const hostTeam = LOB.mode === 'coop-spy' ? 'spy' : LOB.mode === 'coop-merc' ? 'merc' : LOB.side;
  const guestTeam = LOB.mode === 'vs' ? (LOB.side === 'spy' ? 'merc' : 'spy') : hostTeam;
  const c = { spies: LOB.spies, mercs: LOB.mercs, diff: +LOB.diff, time: +LOB.time, hostTeam, guestTeam, mode: LOB.mode, hostName: SET.name || 'Host', guestName: NET.partner ? NET.partner.name : 'Friend' };
  c.spies = Math.max(c.spies, humansOn('spy', c), 1); c.mercs = Math.max(c.mercs, humansOn('merc', c), 1);
  return c;
}
let lobSync = [];
function initMenus() {
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { sfx('click'); if (STATE === 'menu') { netLeave(); showScreen('sMenu'); } else showScreen('sPause'); }));
  $('goSolo').addEventListener('click', () => { initAudio(); showScreen('sSolo'); });
  $('goFriend').addEventListener('click', () => { initAudio(); netStatus(''); renderOpenGames(); showScreen('sFriend'); });
  $('goHow').addEventListener('click', () => showScreen('sHow'));
  $('goSet').addEventListener('click', () => { syncSettings(); showScreen('sSet'); });
  // solo
  const sp = $('sSolo');
  segBind($('soloTeam'), () => SOLO.team, v => { SOLO.team = v; });
  stepBind(sp.querySelector('[data-k=spies]'), () => SOLO.spies, v => { SOLO.spies = v; }, () => 1, 5);
  stepBind(sp.querySelector('[data-k=mercs]'), () => SOLO.mercs, v => { SOLO.mercs = v; }, () => 1, 6);
  segBind(sp.querySelector('[data-k=diff]'), () => SOLO.diff, v => { SOLO.diff = +v; });
  segBind(sp.querySelector('[data-k=time]'), () => SOLO.time, v => { SOLO.time = +v; });
  $('soloStart').addEventListener('click', () => {
    store('solo', SOLO); goFull();
    beginMatch({ spies: SOLO.spies, mercs: SOLO.mercs, diff: SOLO.diff, time: SOLO.time, hostTeam: SOLO.team, guestTeam: null, hostName: SET.name || 'You', seed: (Math.random() * 2 ** 31) >>> 0 }, 'solo');
  });
  // friend
  $('hostBtn').addEventListener('click', hostGame);
  $('joinBtn').addEventListener('click', () => joinGame($('joinCode').value));
  $('joinCode').addEventListener('keydown', ev => { if (ev.key === 'Enter') joinGame($('joinCode').value); });
  // lobby
  const lp = $('sLobby');
  const modeDefaults = { 'coop-spy': [2, 4], 'coop-merc': [3, 2], vs: [2, 2] };
  lobSync.push(segBind($('lobMode'), () => LOB.mode, v => { LOB.mode = v; [LOB.spies, LOB.mercs] = modeDefaults[v]; lobSync.forEach(f => f()); renderLobby(); }));
  lobSync.push(segBind($('lobSide'), () => LOB.side, v => { LOB.side = v; renderLobby(); }));
  lobSync.push(stepBind(lp.querySelector('[data-k=spies]'), () => LOB.spies, v => { LOB.spies = v; renderLobby(); }, () => humansOn('spy', lobbyCfg()) || 1, 5));
  lobSync.push(stepBind(lp.querySelector('[data-k=mercs]'), () => LOB.mercs, v => { LOB.mercs = v; renderLobby(); }, () => humansOn('merc', lobbyCfg()) || 1, 6));
  lobSync.push(segBind(lp.querySelector('[data-k=diff]'), () => LOB.diff, v => { LOB.diff = +v; renderLobby(); }));
  lobSync.push(segBind(lp.querySelector('[data-k=time]'), () => LOB.time, v => { LOB.time = +v; renderLobby(); }));
  $('lobStart').addEventListener('click', () => { if (NET.role === 'host' && partnerHere()) { store('lob', LOB); goFull(); startHostMatch(lobbyCfg()); } });
  $('lobLeave').addEventListener('click', () => { netLeave(); STATE = 'menu'; showScreen('sFriend'); netStatus(''); });
  // settings
  $('setName').addEventListener('input', ev => { SET.name = ev.target.value.trim().slice(0, 12); saveSet(); });
  for (const id of ['setSens', 'pSens']) $(id).addEventListener('input', ev => { SET.sens = +ev.target.value; $('sensV').textContent = SET.sens.toFixed(2) + '×'; saveSet(); });
  $('setVol').addEventListener('input', ev => { SET.vol = +ev.target.value; if (master) master.gain.value = SET.vol; saveSet(); });
  segBind($('setView'), () => SET.view, v => { SET.view = v; viewOverride = null; saveSet(); });
  segBind($('setQ'), () => SET.q, v => { SET.q = v; saveSet(); applyQuality(); });
  segBind($('setAssist'), () => SET.assist, v => { SET.assist = +v; saveSet(); });
  // pause / end
  $('pResume').addEventListener('click', () => { paused = false; hideScreens(); });
  $('pQuit').addEventListener('click', () => { const online = !!NET.role; if (online) netLeave(); quitToMenu(); showScreen(online ? 'sFriend' : 'sMenu'); });
}
function syncSettings() { $('setName').value = SET.name; $('setSens').value = SET.sens; $('pSens').value = SET.sens; $('sensV').textContent = SET.sens.toFixed(2) + '×'; $('setVol').value = SET.vol; }
function goFull() {
  if (!isTouch) return;
  try { const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (_) {}
  try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (_) {}
}
function showLobby(hostCfg) {
  STATE = 'lobby'; NET.hostCfg = hostCfg || null;
  showScreen('sLobby'); renderLobby();
}
function renderLobby() {
  const host = NET.role === 'host';
  $('lobRole').textContent = host ? 'Hosting · give your friend this code' : 'Joined game';
  $('lobCode').textContent = NET.code;
  for (const id of ['lobModeF', 'lobSideF', 'lobSizes', 'lobOpts']) { $(id).style.pointerEvents = host ? '' : 'none'; $(id).style.opacity = host ? '' : '0.75'; }
  const cfg = host ? lobbyCfg() : (NET.hostCfg || lobbyCfg());
  if (!host && NET.hostCfg) { LOB.mode = cfg.mode; LOB.spies = cfg.spies; LOB.mercs = cfg.mercs; LOB.diff = cfg.diff; LOB.time = cfg.time; LOB.side = cfg.guestTeam === 'spy' ? 'merc' : 'spy'; lobSync.forEach(f => f()); }
  $('lobSideF').hidden = cfg.mode !== 'vs';
  const myTeam = host ? cfg.hostTeam : cfg.guestTeam;
  const teams = $('lobTeams'); teams.textContent = '';
  for (const team of ['spy', 'merc']) {
    const col = document.createElement('div'); col.className = 'teamcol ' + team;
    const total = team === 'spy' ? cfg.spies : cfg.mercs;
    col.innerHTML = `<h3>${team === 'spy' ? 'NightWatch' : 'Warden'} · ${total}</h3>`;
    const names = [];
    if (cfg.hostTeam === team) names.push([host ? 'You' : (cfg.hostName || 'Host'), 'host']);
    if (cfg.guestTeam === team) names.push([host ? (NET.partner ? NET.partner.name : 'Waiting for friend…') : 'You', 'friend']);
    while (names.length < total) names.push(['AI ' + (team === 'spy' ? 'agent' : 'contractor'), 'bot']);
    for (const [n, k] of names) { const s = document.createElement('div'); s.className = 'slot'; s.innerHTML = `<b>${escapeHtml(n)}</b><span>${k}</span>`; col.appendChild(s); }
    teams.appendChild(col);
  }
  $('lobStart').hidden = !host;
  renderLobbyStatus();
  void myTeam;
}
function renderLobbyStatus() {
  const host = NET.role === 'host', st = $('lobStatus');
  if (host) { st.textContent = partnerHere() ? `${NET.partner.name} is here` : 'Waiting for your friend to join…'; st.className = 'status' + (partnerHere() ? ' ok' : ''); $('lobStart').disabled = !partnerHere(); }
  else { st.textContent = 'The host picks the mode and starts the op'; st.className = 'status'; }
}

// ============================================================ match flow
function startHostMatch(cfg) {
  NET.run++; NET.gSeq = 0;
  cfg.seed = (Math.random() * 2 ** 31) >>> 0;
  cfg.guestName = NET.partner ? NET.partner.name : 'Friend';
  beginMatch(cfg, 'host');
}
function beginMatch(cfg, role) {
  dropModels(); clearMarkers(); FX.tracers.forEach(t => { t.life = 0; t.m.visible = false; }); syncNades([]);
  $('feed').textContent = ''; $('objs').textContent = '';
  setupMatch(cfg, role);
  G.host = role !== 'guest';
  const me = entById(G.me);
  VIEW.nv = false; relight();
  buildViewmodel(me.team);
  viewOverride = null; paused = false;
  INP.stance = 0; INP.ads = false; INP.fire = false; INP.acts.length = 0; INP.jx = INP.jy = 0; touches.clear();
  const ab = KIT[me.team].ab; $('bAb1').setAttribute('aria-label', ab[0].name); $('bAb2').setAttribute('aria-label', ab[1].name);
  $('bFire2').hidden = me.team !== 'merc';
  STATE = 'play'; hideScreens(); $('hud').hidden = false; G.endShown = false;
  $('rotate').classList.add('want');
  $('hint').textContent = isTouch ? 'Left thumb: move · right thumb: look · hold FIRE and drag to aim' : 'Click to lock the mouse · WASD · right mouse aim · C kneel · Z prone · N NODs · E use · Q / F kit · V view';
  $('hint').style.opacity = 1; setTimeout(() => { $('hint').style.opacity = 0; }, 7000);
  if (me.team === 'spy') banner('Breach 2 of 3 uplinks', 'Darkness is cover. Light is a threat.');
  else banner('Night shift', 'Moths in the yard. Hold uplinks A, B and C.');
  sfx('click');
}
function quitToMenu(keepNet) {
  STATE = keepNet ? 'lobby' : 'menu'; paused = false;
  dropModels(); clearMarkers(); syncNades([]);
  if (VM) VM.g.visible = false;
  $('hud').hidden = true; $('rotate').classList.remove('want');
  for (const s of SPOT_POOL) s.intensity = 0;
  for (const l of LAMPS) { l.alive = true; l.flicker = false; }
  VIEW.nv = false; relight(); G = null;
  if (document.pointerLockElement) document.exitPointerLock();
  showScreen('sMenu');
}
function pauseGame() {
  if (STATE !== 'play') return;
  if (document.pointerLockElement) document.exitPointerLock();
  syncSettings();
  paused = !NET.role;
  $('pauseNote').textContent = NET.role ? 'Online · the op keeps running' : 'Paused';
  showScreen('sPause');
}
function showEnd() {
  G.endShown = true; STATE = 'end';
  if (document.pointerLockElement) document.exitPointerLock();
  const me = entById(G.me), won = G.over.w === me.team;
  sfx(won ? 'win' : 'lose');
  $('endWhy').textContent = (G.over.w === 'spy' ? 'NightWatch wins · exfil at dawn' : 'Warden holds · the night shift');
  $('endRes').textContent = won ? 'Op complete' : 'Compromised';
  $('endRes').className = 'result ' + (won ? 'win' : 'lose');
  $('endSub').textContent = G.over.why;
  const rows = G.ents.slice().sort((a, b) => a.team < b.team ? 1 : a.team > b.team ? -1 : b.stats.k - a.stats.k)
    .map(e => `<tr class="${e.team}"><td>${escapeHtml(e.name)}${e.id === G.me ? ' (you)' : e.ctrl === 'ai' ? ' · AI' : ''}</td><td>${KIT[e.team].label}</td><td class="n">${e.stats.k}</td><td class="n">${e.stats.d}</td><td class="n">${e.team === 'spy' ? e.stats.h : '–'}</td><td class="n">${e.team === 'spy' ? e.stats.r : '–'}</td></tr>`).join('');
  $('endStats').innerHTML = `<tr><th>Operative</th><th>Side</th><th class="n">Kills</th><th class="n">Deaths</th><th class="n">Uplinks</th><th class="n">Revives</th></tr>${rows}`;
  const btns = $('endBtns'); btns.textContent = ''; $('endStatus').textContent = '';
  const add = (label, cls, fn) => { const b = document.createElement('button'); b.className = 'btn center ' + cls; b.textContent = label; b.addEventListener('click', fn); btns.appendChild(b); return b; };
  if (G.role === 'solo') {
    add('Play again', 'primary', () => beginMatch(Object.assign({}, G.cfg, { seed: (Math.random() * 2 ** 31) >>> 0 }), 'solo'));
    add('Switch sides', '', () => { const c = Object.assign({}, G.cfg, { seed: (Math.random() * 2 ** 31) >>> 0 }); c.hostTeam = c.hostTeam === 'spy' ? 'merc' : 'spy'; SOLO.team = c.hostTeam; beginMatch(c, 'solo'); });
    add('Menu', 'ghost', () => quitToMenu());
  } else if (G.role === 'host') {
    const re = add('Rematch', 'primary', () => { if (partnerHere()) startHostMatch(Object.assign({}, G.cfg)); else $('endStatus').textContent = 'Your friend is not connected.'; });
    if (G.cfg.mode === 'vs') add('Swap sides', '', () => { if (!partnerHere()) { $('endStatus').textContent = 'Your friend is not connected.'; return; } LOB.side = LOB.side === 'spy' ? 'merc' : 'spy'; startHostMatch(lobbyCfg()); });
    add('Change mode', '', () => { quitToMenu(true); showLobby(); });
    add('Leave', 'ghost', () => { netLeave(); quitToMenu(); showScreen('sFriend'); });
    void re;
  } else {
    $('endStatus').textContent = 'Waiting for the host to start the next op…';
    add('Leave', 'ghost', () => { netLeave(); quitToMenu(); showScreen('sFriend'); });
  }
  showScreen('sEnd');
}

// ============================================================ main loop
let lastT = performance.now(), menuAng = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (G && (STATE === 'play' || STATE === 'end')) {
    const me = entById(G.me);
    if (!paused) {
      if (G.role === 'guest') {
        G.t += dt;
        tickWeapon(me, dt);
        me.cd[0] = Math.max(0, me.cd[0] - dt); me.cd[1] = Math.max(0, me.cd[1] - dt); me.blindT = Math.max(0, me.blindT - dt);
        if (STATE === 'play') localControl(me, dt); else moveEnt(me, 0, 0, dt);
      } else {
        if (STATE === 'play') localControl(me, dt); else moveEnt(me, 0, 0, dt);
        for (const e of G.ents) if (e.ai) e.ai.update(dt);
        hostTick(dt);
        syncNades(G.nades.map(n => [n.x, n.y, n.z, n.type]));
      }
    }
    tickFx(dt);
    updateFixtures(dt, G.terms, G.breakerCd);
    updateModels(dt);
    updateCamera(dt);
    assignSpots();
    VIEW.nv = me.team === 'spy' && !!me.nv && me.state !== 'dead';
    syncDrones(G.role === 'guest' ? (G.droneList || []) : G.drones.map(d => [d.x, d.y, d.z]), dt);
    if (STATE === 'play') updateHud(dt);
    if (G.over && !G.endShown && G.t - G.over.t > 2.2) showEnd();
    if (G.over && !G.endShown && G.t - G.over.t < 0.1) banner(G.over.w === me.team ? 'Op complete' : 'Compromised', G.over.why);
  } else {
    // menu: a slow pass over the yard from the dark toward the lit compound (the key-art composition)
    menuAng += dt * 0.035;
    const cx = WORLD_W / 2, cz = WORLD_H / 2 + 4;
    camera.position.set(cx + Math.cos(menuAng) * 30, 11 + Math.sin(menuAng * 0.7) * 2, cz + Math.sin(menuAng) * 22);
    camera.lookAt(cx + Math.cos(menuAng + 1.2) * 6, 1.5, cz + Math.sin(menuAng + 1.2) * 4);
    camera.fov = 58; camera.updateProjectionMatrix();
    VIEW.ok = false; VIEW.x = cx; VIEW.z = cz; VIEW.nv = false;
    prewarmStep(dt);
    updateFixtures(dt, null, 0);
  }
  netTick();
  if (!window.__bpNoRender) renderFrame(dt);   // tests can run the simulation without drawing
}

// ============================================================ boot
function boot() {
  try { initRenderer(); } catch (err) {
    document.body.insertAdjacentHTML('beforeend', '<div class="screen"><div class="panel"><h2>WebGL is off</h2><p>This game needs WebGL. Try another browser, or turn on hardware acceleration.</p></div></div>');
    return;
  }
  buildWorld();
  initInput(); initMenus(); syncSettings();
  showScreen('sMenu');
  requestAnimationFrame(frame);
  probeRoom();
}
boot();

// For automated checks (as Yard Drill's window.__yard): drive the game without input.
window.__bp = {
  get G() { return G; }, get STATE() { return STATE; }, INP, SET, LAMPS, TERMS, SWITCHES, KIT,
  beginMatch, setupMatch, hostTick, applyQuality, detonate, tickDrones, DIFF, updateHud, updateFixtures, assignSpots, localControl, tickFx, netTick, entById, breakLamp, restoreLights, endMatch, useTarget, doUse, useAbility, hostPayload,
  updateModels, updateCamera, renderFrame, relight, get renderer() { return renderer; }, get camera() { return camera; },
};
