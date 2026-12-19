// Squad Command: a single-player prototype of a co-op RTS / first-person shooter (three.js r128, global build).
//
// You are both the commander and an officer on the ground. In COMMAND mode (top-down) you spend manpower on
// three squad types (Riflemen, HMG team, Mortar team) and a Jeep, select them and give orders (move, attack-move,
// attack a squad, stop, retreat, reinforce); hold Shift to queue orders as waypoints. Manpower ticks up faster the more sectors you hold; holding more of the three
// victory points (★) than the enemy drains its tickets. In FIELD mode you are the officer in first person: no
// minimap, no unit radar, just a paper map of the terrain (M). Walk up to one of your squads and press E to join
// it — you take that squad's weapon (rifle/SMG, the HMG, the mortar) and the rest follow you. E again leaves the
// squad and hands it back to the commander. Joining a Jeep puts you behind the wheel while its gunner keeps firing. To return to COMMAND you must walk back into the HQ zone (Tab).
// Tall grass gives cover (enemies hit you less often); low walls do too. Tall buildings block line of sight.
// Everything is one IIFE, no build step.
(function () {
'use strict';
const msg = document.getElementById('msg');
if (!window.THREE) { msg.textContent = 'Could not load the 3D engine. Check your connection and reload.'; return; }
msg.remove();
const $ = id => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a), lerp = (a, b, t) => a + (b - a) * t;
const wrapA = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const turn = (a, b, m) => a + clamp(wrapA(b - a), -m, m);
const dd2 = (ax, az, bx, bz) => (ax - bx) ** 2 + (az - bz) ** 2;

// ---------- definitions ----------
const MW = 200, MH = 140, HX = MW / 2, HZ = MH / 2;
const TEAMS = [
  { name: 'Allies', css: '#5aa0ff', hex: 0x5c7591, dark: 0x343f4d },
  { name: 'Axis', css: '#ff6a55', hex: 0x8c5747, dark: 0x4a3029 },
];
const HQ = [{ x: -86, z: 0, r: 16 }, { x: 86, z: 0, r: 16 }];
const TYPES = {
  rifle:  { name: 'Riflemen',    short: 'RIF', cost: 240, build: 12, men: 5, hp: 100, speed: 4.3, weapon: 'rifle' },
  hmg:    { name: 'HMG Team',    short: 'HMG', cost: 280, build: 15, men: 3, hp: 85,  speed: 3.5, weapon: 'rifle', heavy: 'hmg' },
  mortar: { name: 'Mortar Team', short: 'MOR', cost: 300, build: 17, men: 3, hp: 85,  speed: 3.5, weapon: 'rifle', heavy: 'mortar' },
  // light vehicle: fast, mounted MG fires on the move, shrugs off small arms, gives cover to infantry beside it,
  // and repairs itself after a while out of combat. It can't capture points.
  jeep:   { name: 'Jeep',        short: 'JEP', cost: 250, build: 14, men: 1, hp: 260, speed: 9,   weapon: 'jeepmg', vehicle: true },
};
// range/dmg/rof/acc/supp drive AI shooting; spread/kick/auto/mag/reload drive the player's own gun
const WEAP = {
  pistol: { name: 'Service pistol', range: 22, dmg: 20, rof: 3,   acc: 0.5,  mag: 8,   reload: 1.4, spread: 0.018, kick: 0.025, auto: false, supp: 0.02 },
  rifle:  { name: 'Rifle',          range: 38, dmg: 40, rof: 0.8, acc: 0.55, mag: 5,   reload: 2.2, spread: 0.003, kick: 0.05,  auto: false, supp: 0.04 },
  smg:    { name: 'Submachine gun', range: 20, dmg: 14, rof: 10,  acc: 0.5,  mag: 30,  reload: 2.0, spread: 0.03,  kick: 0.012, auto: true,  supp: 0.03 },
  hmg:    { name: 'Heavy MG',       range: 48, dmg: 16, rof: 9,   acc: 0.38, mag: 100, reload: 4.5, spread: 0.012, kick: 0.006, auto: true,  supp: 0.13, setup: 2.2 },
  jeepmg: { name: 'Mounted MG',     range: 34, dmg: 10, rof: 7,   acc: 0.35, mag: 60,  reload: 3,   spread: 0.02,  kick: 0,     auto: true,  supp: 0.09 },
  mortar: { name: 'Mortar',         range: 75, min: 14, dmg: 95, radius: 5.5, rof: 0.3, mag: 1, reload: 3.0, kick: 0.08, auto: false, setup: 2 },
};
const SIGHT = 38, CAP_R = 9, POP = 8, MOVE_SUPP = 1, JEEP_COVER = 4, REPAIR_AFTER = 8, REPAIR_RATE = 14;
const POINTS = [
  { x: -52, z: -42, name: 'Farm' }, { x: -52, z: 42, name: 'Mill' },
  { x: 0, z: 0, name: 'Crossroads', vp: 1 }, { x: 0, z: -50, name: 'Quarry', vp: 1 }, { x: 0, z: 50, name: 'Chapel', vp: 1 },
  { x: 52, z: -42, name: 'Orchard' }, { x: 52, z: 42, name: 'Depot' },
];
// [x, z, width, depth, height]; height < 2.5 is a low wall: blocks movement, not sight, and gives cover next to it
const BUILDINGS = [
  [-94, 0, 7, 14, 6], [94, 0, 7, 14, 6],
  [-11, -9, 8, 6, 5], [11, 9, 8, 6, 5], [-9, 12, 10, 1.2, 1.15], [9, -12, 10, 1.2, 1.15], [13, -3, 1.2, 8, 1.15], [-13, 3, 1.2, 8, 1.15],
  [-9, -55, 9, 6, 5], [9, -44, 6, 6, 4], [9, 55, 9, 6, 5], [-9, 44, 6, 6, 4],
  [-60, -32, 8, 5, 4], [-42, -48, 1.2, 10, 1.15], [-60, 32, 8, 5, 4], [-42, 48, 1.2, 10, 1.15],
  [60, 32, 8, 5, 4], [42, 48, 1.2, 10, 1.15], [60, -32, 8, 5, 4], [42, -48, 1.2, 10, 1.15],
  [-28, 0, 1.2, 16, 1.15], [28, 0, 1.2, 16, 1.15], [-26, -62, 14, 1.2, 1.15], [26, 62, 14, 1.2, 1.15], [-26, 62, 14, 1.2, 1.15], [26, -62, 14, 1.2, 1.15],
  [-34, 30, 5, 5, 4], [34, -30, 5, 5, 4], [-70, 18, 6, 4, 4], [70, -18, 6, 4, 4],
];
// tall-grass ellipses [x, z, rx, rz]
const GRASS = [
  [-35, -18, 12, 8], [35, 18, 12, 8], [-35, 18, 10, 7], [35, -18, 10, 7], [-16, -34, 10, 9], [16, 34, 10, 9],
  [-16, 34, 9, 9], [16, -34, 9, 9], [-72, -50, 12, 10], [72, 50, 12, 10], [-72, 50, 12, 10], [72, -50, 12, 10],
  [0, -26, 14, 5], [0, 26, 14, 5], [-62, 0, 5, 13], [62, 0, 5, 13], [-46, -60, 8, 6], [46, 60, 8, 6], [46, -60, 8, 6], [-46, 60, 8, 6],
];
const OBS = BUILDINGS.map(([x, z, w, d, h]) => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h, low: h < 2.5 }));
const HEDGES = [];
for (const sx of [-1, 1]) { // mirrored rows of tank traps across the approaches
  for (const z of [-34, -30.5, -27, 27, 30.5, 34]) HEDGES.push([sx * 44, z]);
  for (const z of [-19, -15.5, 15.5, 19]) HEDGES.push([sx * 17, z]);
  for (const x of [-6, -2.5, 2.5, 6]) HEDGES.push([x, sx * 38]);
}
for (const [x, z] of HEDGES) OBS.push({ x0: x - 0.55, x1: x + 0.55, z0: z - 0.55, z1: z + 0.55, h: 1.0, low: true, hedge: true });
// barbed-wire runs and burning spots (scenery only)
const WIRE = [[-40, -56, -30, -56], [30, 56, 40, 56], [-22, 29, -22, 39], [22, -39, 22, -29], [-58, 8, -58, 18], [58, -18, 58, -8], [-8, -20, 8, -20], [-8, 20, 8, 20]];
const FIRES = [[-31, -44], [26, 41], [7, -23], [-14, 24], [46, -7], [-47, 9], [63, -57], [-64, 57], [-20, -62], [21, 63]];
// a pocked battlefield: fixed crater positions
const CRATERS0 = []; { let a = 99; const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; for (let i = 0; i < 70; i++) CRATERS0.push([(r() - 0.5) * 170, (r() - 0.5) * 125, 1 + r() * 2.2]); }

// ---------- geometry queries ----------
function segBox(ax, az, bx, bz, o, inf) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  const ax_ = [[ax, dx, o.x0 - inf, o.x1 + inf], [az, dz, o.z0 - inf, o.z1 + inf]];
  for (const [a, d, lo, hi] of ax_) {
    if (Math.abs(d) < 1e-9) { if (a < lo || a > hi) return false; }
    else { let ta = (lo - a) / d, tb = (hi - a) / d; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return false; }
  }
  return true;
}
const los = (ax, az, bx, bz) => { for (const o of OBS) if (!o.low && segBox(ax, az, bx, bz, o, 0)) return false; return true; };
const clearPath = (ax, az, bx, bz) => { for (const o of OBS) if (segBox(ax, az, bx, bz, o, 0.8)) return false; return true; };
const inGrass = (x, z) => GRASS.some(([gx, gz, rx, rz]) => ((x - gx) / rx) ** 2 + ((z - gz) / rz) ** 2 < 1);
const nearLow = (x, z) => OBS.some(o => o.low && x > o.x0 - 1.6 && x < o.x1 + 1.6 && z > o.z0 - 1.6 && z < o.z1 + 1.6);
let VEH = []; // live vehicles, refreshed every step
const nearJeep = (x, z, t) => VEH.some(v => v.team === t && dd2(v.x, v.z, x, z) < JEEP_COVER * JEEP_COVER);
const cover = (x, z, t) => inGrass(x, z) ? 'grass' : nearLow(x, z) ? 'wall' : t != null && nearJeep(x, z, t) ? 'jeep' : null;
const COVER_NAME = { grass: 'Tall grass', wall: 'Wall', jeep: 'Jeep' };
function pushOut(e, r) {
  for (const o of OBS) {
    if (e.x > o.x0 - r && e.x < o.x1 + r && e.z > o.z0 - r && e.z < o.z1 + r) {
      const pl = e.x - (o.x0 - r), pr = o.x1 + r - e.x, pu = e.z - (o.z0 - r), pd = o.z1 + r - e.z, m = Math.min(pl, pr, pu, pd);
      if (m === pl) e.x -= pl; else if (m === pr) e.x += pr; else if (m === pu) e.z -= pu; else e.z += pd;
    }
  }
  e.x = clamp(e.x, -HX + 1, HX - 1); e.z = clamp(e.z, -HZ + 1, HZ - 1);
}

// ---------- path finding: A* on a 2 m grid, then string-pulled ----------
const CELL = 2, GW = MW / CELL, GH = MH / CELL, blk = new Uint8Array(GW * GH);
for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
  const x = -HX + (i + 0.5) * CELL, z = -HZ + (j + 0.5) * CELL;
  for (const o of OBS) if (x > o.x0 - 0.9 && x < o.x1 + 0.9 && z > o.z0 - 0.9 && z < o.z1 + 0.9) blk[i + j * GW] = 1;
}
const cellOf = (x, z) => clamp(Math.floor((x + HX) / CELL), 0, GW - 1) + clamp(Math.floor((z + HZ) / CELL), 0, GH - 1) * GW;
const cellPt = c => ({ x: -HX + ((c % GW) + 0.5) * CELL, z: -HZ + (Math.floor(c / GW) + 0.5) * CELL });
function freeNear(c) {
  if (!blk[c]) return c;
  const ci = c % GW, cj = Math.floor(c / GW);
  for (let r = 1; r < 12; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
    if (!blk[i + j * GW]) return i + j * GW;
  }
  return c;
}
const gS = new Float32Array(GW * GH), from = new Int32Array(GW * GH), stamp = new Int32Array(GW * GH); let stampN = 0;
function findPath(sx, sz, tx, tz) {
  if (clearPath(sx, sz, tx, tz)) return [{ x: tx, z: tz }];
  const s = freeNear(cellOf(sx, sz)), t = freeNear(cellOf(tx, tz));
  stampN++;
  const heap = [], push = (f, c) => { heap.push([f, c]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const tp = cellPt(t), h = c => { const p = cellPt(c); return Math.hypot(p.x - tp.x, p.z - tp.z); };
  gS[s] = 0; from[s] = -1; stamp[s] = stampN; push(h(s), s);
  let found = false, n = 0;
  while (heap.length && n++ < 8000) {
    const [, c] = pop(); if (c === t) { found = true; break; }
    const ci = c % GW, cj = Math.floor(c / GW);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
      const nc = i + j * GW; if (blk[nc]) continue;
      if (di && dj && (blk[ci + di + cj * GW] || blk[ci + (cj + dj) * GW])) continue;
      const g = gS[c] + (di && dj ? 2.83 : 2);
      if (stamp[nc] !== stampN || g < gS[nc]) { stamp[nc] = stampN; gS[nc] = g; from[nc] = c; push(g + h(nc), nc); }
    }
  }
  if (!found) return [{ x: tx, z: tz }];
  const cells = []; for (let c = t; c !== -1; c = from[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map(cellPt);
  if (!blk[cellOf(tx, tz)]) pts.push({ x: tx, z: tz });
  const out = []; let cur = { x: sx, z: sz }, i = 0;
  while (i < pts.length) {
    let j = pts.length - 1; while (j > i && !clearPath(cur.x, cur.z, pts[j].x, pts[j].z)) j--;
    out.push(pts[j]); cur = pts[j]; i = j + 1;
  }
  return out;
}

// ---------- renderer & scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; // filmic grade: softer highlights, richer midtones
let WIND = { value: 0 }; // shared clock for grass sway and flag cloth
const srnd = (() => { let a = 1337; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })(); // seeded, so props sit in the same place every game
const srr = (a, b) => a + srnd() * (b - a);
const scene = new THREE.Scene();
const SKY = 0xbdb5a6; // warm battlefield haze
scene.background = (() => { const c = document.createElement('canvas'); c.width = 2; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#7f8c96'); gr.addColorStop(0.5, '#b3ada0'); gr.addColorStop(1, '#c9bfa9'); g.fillStyle = gr; g.fillRect(0, 0, 2, 256); return new THREE.CanvasTexture(c); })();
const fpsFog = new THREE.Fog(SKY, 35, 185), rtsFog = new THREE.Fog(SKY, 150, 380);
const rtsCam = new THREE.PerspectiveCamera(45, 1, 1, 900);
const fpsCam = new THREE.PerspectiveCamera(85, 1, 0.05, 700); fpsCam.rotation.order = 'YXZ'; scene.add(fpsCam);
scene.add(new THREE.HemisphereLight(0xdcd4c4, 0x4d4236, 0.5));
const sun = new THREE.DirectionalLight(0xffdcae, 0.85); sun.position.set(-95, 80, 55); scene.add(sun); scene.add(sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008;
Object.assign(sun.shadow.camera, { left: -135, right: 135, top: 135, bottom: -135, near: 20, far: 360 }); sun.shadow.camera.updateProjectionMatrix();

// ground texture (5 px per metre): plains, roads, tall grass, footprints
const GPX = 5, gcv = document.createElement('canvas'); gcv.width = MW * GPX; gcv.height = MH * GPX;
const wx = x => (x + HX) * GPX, wz = z => (z + HZ) * GPX;
(function drawGround() {
  const g = gcv.getContext('2d');
  g.fillStyle = '#a2977d'; g.fillRect(0, 0, gcv.width, gcv.height);
  for (let i = 0; i < 260; i++) { // big soft patches of drier and lusher ground
    const x = Math.random() * gcv.width, y = Math.random() * gcv.height, r = rnd(40, 160), gr = g.createRadialGradient(x, y, 0, x, y, r);
    const c = Math.random() < 0.45 ? '112,102,80' : Math.random() < 0.5 ? '196,186,160' : '125,124,86'; gr.addColorStop(0, `rgba(${c},.35)`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (const p of POINTS.concat(HQ.map(h => ({ x: h.x, z: h.z + 10 })))) { // trampled earth where the fighting happens
    const r = 11 * GPX, gr = g.createRadialGradient(wx(p.x), wz(p.z), 0, wx(p.x), wz(p.z), r);
    gr.addColorStop(0, 'rgba(128,112,88,.75)'); gr.addColorStop(0.6, 'rgba(128,112,88,.35)'); gr.addColorStop(1, 'rgba(128,112,88,0)'); g.fillStyle = gr; g.fillRect(wx(p.x) - r, wz(p.z) - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(95,85,68,.25)' : 'rgba(210,200,175,.22)'; g.fillRect(Math.random() * gcv.width, Math.random() * gcv.height, rnd(2, 7), rnd(2, 7)); }
  g.strokeStyle = '#8f826a'; g.lineWidth = 4 * GPX; g.lineCap = g.lineJoin = 'round';
  for (const road of [[[-86, 0], [-52, -42], [0, -50], [52, -42], [86, 0]], [[-86, 0], [-52, 42], [0, 50], [52, 42], [86, 0]], [[-86, 0], [0, 0], [86, 0]], [[0, -50], [0, 50]]]) {
    g.beginPath(); road.forEach(([x, z], i) => i ? g.lineTo(wx(x), wz(z)) : g.moveTo(wx(x), wz(z))); g.stroke();
  }
  g.strokeStyle = 'rgba(70,58,44,.45)'; g.lineWidth = 3; g.setLineDash([14, 6]);
  for (const road of [[[-86, 0], [0, 0], [86, 0]]]) for (const off of [-0.8, 0.8]) { g.beginPath(); road.forEach(([x, z], i) => i ? g.lineTo(wx(x), wz(z + off)) : g.moveTo(wx(x), wz(z + off))); g.stroke(); }
  g.setLineDash([]); g.lineWidth = 4 * GPX;
  for (const [x, z, rx, rz] of GRASS) {
    g.fillStyle = '#6b6a43'; g.beginPath(); g.ellipse(wx(x), wz(z), rx * GPX, rz * GPX, 0, 0, TAU); g.fill();
    for (let i = 0; i < rx * rz * 6; i++) {
      const a = Math.random() * TAU, r = Math.sqrt(Math.random());
      g.fillStyle = Math.random() < 0.5 ? '#525233' : '#86825a'; g.fillRect(wx(x + Math.cos(a) * r * rx), wz(z + Math.sin(a) * r * rz), 3, 6);
    }
  }
  g.fillStyle = 'rgba(60,55,45,.5)';
  for (const o of OBS) if (!o.hedge) g.fillRect(wx(o.x0) - 4, wz(o.z0) - 4, (o.x1 - o.x0) * GPX + 8, (o.z1 - o.z0) * GPX + 8);
  const blob = (x, z, r, rgb, a) => { const gr = g.createRadialGradient(wx(x), wz(z), 0, wx(x), wz(z), r * GPX); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(wx(x) - r * GPX, wz(z) - r * GPX, 2 * r * GPX, 2 * r * GPX); };
  for (const [x, z] of FIRES) blob(x, z, 7, '35,30,26', 0.75); // scorched earth round the fires
  for (let i = 0; i < 40; i++) blob(rnd(-HX, HX), rnd(-HZ, HZ), rnd(3, 8), '50,44,38', 0.35);
  for (const [x, z, r] of CRATERS0) { // old shell holes: dark pit, pale thrown-up rim
    g.strokeStyle = 'rgba(200,188,160,.55)'; g.lineWidth = r * GPX * 0.5; g.beginPath(); g.arc(wx(x), wz(z), r * GPX * 1.1, 0, TAU); g.stroke();
    blob(x, z, r, '38,32,26', 0.85);
  }
})();
const groundTex = new THREE.CanvasTexture(gcv); groundTex.anisotropy = 8;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(MW, MH).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: groundTex }));
ground.receiveShadow = true; scene.add(ground);
const outer = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8c8269 }));
outer.position.y = -0.05; scene.add(outer);

// territory overlay (command view only): each pixel belongs to the nearest point/HQ
const tcv = document.createElement('canvas'); tcv.width = MW; tcv.height = MH;
const terrTex = new THREE.CanvasTexture(tcv);
const terr = new THREE.Mesh(new THREE.PlaneGeometry(MW, MH).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: terrTex, transparent: true, depthWrite: false }));
terr.position.y = 0.04; scene.add(terr);
const sectorOf = new Int8Array(MW * MH);
const SECT = POINTS.map(p => ({ x: p.x, z: p.z })).concat(HQ.map(h => ({ x: h.x, z: h.z })));
for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
  const x = i - HX + 0.5, z = j - HZ + 0.5; let b = 0, bd = 1e9;
  SECT.forEach((s, k) => { const d = dd2(x, z, s.x, s.z) * (k >= POINTS.length ? 1.6 : 1); if (d < bd) { bd = d; b = k; } });
  sectorOf[i + j * MW] = b;
}
function drawTerritory() {
  const g = tcv.getContext('2d'), im = g.createImageData(MW, MH), d = im.data;
  const ownOf = k => k >= POINTS.length ? k - POINTS.length : G.points[k].own;
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    const k = sectorOf[i + j * MW], o = ownOf(k), p = (i + j * MW) * 4;
    const edge = (i + 1 < MW && sectorOf[i + 1 + j * MW] !== k) || (j + 1 < MH && sectorOf[i + (j + 1) * MW] !== k);
    if (edge) { d[p] = d[p + 1] = d[p + 2] = 245; d[p + 3] = 150; continue; }
    if (o === 0) { d[p] = 70; d[p + 1] = 140; d[p + 2] = 255; d[p + 3] = 55; }
    else if (o === 1) { d[p] = 255; d[p + 1] = 90; d[p + 2] = 70; d[p + 3] = 55; }
  }
  g.putImageData(im, 0, 0); terrTex.needsUpdate = true;
}

// cloth: a segmented plane hinged at the pole (x = 0); waveCloth() ripples every flag each frame
const CLOTH = [];
function clothGeo(w, h) { const g = new THREE.PlaneGeometry(w, h, 12, 4).translate(w / 2, 0, 0); g.userData.base = g.attributes.position.array.slice(); g.userData.w = w; CLOTH.push(g); return g; }
function waveCloth(t) {
  CLOTH.forEach((g, k) => { const a = g.attributes.position.array, b = g.userData.base, w = g.userData.w;
    for (let i = 0; i < a.length; i += 3) { const u = b[i] / w; a[i + 2] = Math.sin(b[i] * 2.6 - t * 5.5 + k) * 0.2 * u + Math.sin(b[i] * 5 - t * 9 + b[i + 1] * 2) * 0.05 * u; a[i + 1] = b[i + 1] - u * u * 0.12; }
    g.attributes.position.needsUpdate = true; g.computeVertexNormals(); });
}

// tall-grass tufts (instanced) and buildings
(function decor() {
  const pts = [];
  for (const [x, z, rx, rz] of GRASS) for (let i = 0; i < rx * rz * 1.6; i++) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()); pts.push([x + Math.cos(a) * r * rx, z + Math.sin(a) * r * rz]); }
  const grassM = new THREE.MeshLambertMaterial({ color: 0xffffff });
  grassM.onBeforeCompile = sh => { // wind: bend each tuft by height, phase from its position
    sh.uniforms.uTime = WIND;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hh = position.y + 0.55; vec4 ip = vec4(0.0);
      #ifdef USE_INSTANCING
      ip = instanceMatrix[3];
      #endif
      transformed.x += sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.2) * 0.14 * hh * hh;
      transformed.z += cos(uTime * 1.3 + ip.z * 0.3) * 0.09 * hh * hh;`);
  };
  const im = new THREE.InstancedMesh(new THREE.ConeGeometry(0.22, 1.1, 4), grassM, pts.length);
  const gc = new THREE.Color(); im.receiveShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  pts.forEach(([x, z], i) => { const k = rnd(0.7, 1.4); s.set(k, k * rnd(0.8, 1.3), k); q.setFromAxisAngle(new THREE.Vector3(rnd(-1, 1), 0, rnd(-1, 1)).normalize(), rnd(0, 0.35)); m.compose(new THREE.Vector3(x, 0.45 * s.y, z), q, s); im.setMatrixAt(i, m); gc.setHSL(rnd(0.12, 0.2), rnd(0.22, 0.35), rnd(0.3, 0.42)); im.setColorAt(i, gc); });
  scene.add(im);
  const wallM = new THREE.MeshLambertMaterial({ color: 0xa89e8a }), roofM = new THREE.MeshLambertMaterial({ color: 0x6e3f30 }), lowM = new THREE.MeshLambertMaterial({ color: 0x9a948a });
  const winM = new THREE.MeshLambertMaterial({ color: 0x343a40 }), doorM = new THREE.MeshLambertMaterial({ color: 0x5a3c22 }), capM = new THREE.MeshLambertMaterial({ color: 0x7c776e });
  const add = (geo, mat, x, y, z) => { const b = new THREE.Mesh(geo, mat); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; scene.add(b); return b; };
  // sandbag walls: every low wall is drawn as staggered rows of bags (one instanced mesh)
  const bags = [];
  for (const o of OBS) if (o.low && !o.hedge) {
    const w = o.x1 - o.x0, d = o.z1 - o.z0, alongX = w >= d, len = alongX ? w : d, thick = alongX ? d : w, cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
    const cols = thick > 0.9 ? [-thick / 4, thick / 4] : [0];
    for (let row = 0; row < 3; row++) for (const c of cols) for (let u = -len / 2 + 0.45 + (row % 2) * 0.42; u < len / 2 - 0.3; u += 0.84) {
      const a = alongX ? [cx + u, cz + c] : [cx + c, cz + u]; bags.push([a[0], 0.19 + row * 0.36, a[1], alongX ? 0 : Math.PI / 2]); }
  }
  const bagIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.86, 0.38, 0.52), new THREE.MeshLambertMaterial({ color: 0xffffff }), bags.length);
  bags.forEach(([x, y, z, r], i) => { m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(new THREE.Euler(rnd(-0.05, 0.05), r + rnd(-0.08, 0.08), rnd(-0.05, 0.05))), s.set(rnd(0.95, 1.05), rnd(0.85, 1), 1)); bagIM.setMatrixAt(i, m); gc.setHSL(rnd(0.09, 0.12), rnd(0.2, 0.32), rnd(0.42, 0.55)); bagIM.setColorAt(i, gc); });
  bagIM.castShadow = bagIM.receiveShadow = true; scene.add(bagIM);
  // Czech hedgehogs: three crossed steel beams
  const steelM = new THREE.MeshLambertMaterial({ color: 0x3d342e }), beamG = new THREE.BoxGeometry(0.13, 0.13, 1.9);
  for (const o of OBS) if (o.hedge) {
    const h = new THREE.Group(); h.position.set((o.x0 + o.x1) / 2, 0.62, (o.z0 + o.z1) / 2); h.rotation.set(0.62, srr(0, TAU), 0.62);
    for (const e of [[0, 0, 0], [Math.PI / 2, 0, 0], [0, Math.PI / 2, 0]]) { const b = new THREE.Mesh(beamG, steelM); b.rotation.set(...e); b.castShadow = true; h.add(b); }
    scene.add(h);
  }
  let bIdx = 0;
  for (const o of OBS) {
    if (o.low) continue;
    const w = o.x1 - o.x0, d = o.z1 - o.z0, cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2;
    add(new THREE.BoxGeometry(w, o.h, d), wallM, cx, o.h / 2, cz);
    // battle damage: every other house has a roof half blown in, a scorch streak and a rubble heap
    if (bIdx++ % 2) {
      add(new THREE.BoxGeometry(w * 0.55 + 0.6, 0.5, d + 0.6), roofM, cx - w * 0.225, o.h + 0.25, cz);
      const beam = add(new THREE.BoxGeometry(0.15, 0.15, d + 0.4), new THREE.MeshLambertMaterial({ color: 0x3a2d22 }), cx + w * 0.2, o.h + 0.1, cz); beam.rotation.x = 0.25;
      const sc = add(new THREE.BoxGeometry(w * 0.3, o.h * 0.5, d + 0.04), new THREE.MeshLambertMaterial({ color: 0x3a3430, transparent: true, opacity: 0.55 }), cx + w * 0.25, o.h * 0.72, cz); sc.castShadow = false;
      for (let k = 0; k < 7; k++) { const r = add(new THREE.DodecahedronGeometry(srr(0.3, 0.7), 0), new THREE.MeshLambertMaterial({ color: srnd() < 0.5 ? 0x8f8676 : 0x6e3f30, flatShading: true }), cx + w / 2 + srr(0.3, 1.6), 0.15, cz + srr(-d / 2, d / 2)); r.scale.y = 0.6; }
    } else add(new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6), roofM, cx, o.h + 0.25, cz);
    add(new THREE.BoxGeometry(0.6, 1.4, 0.6), capM, cx + w * 0.3, o.h + 0.9, cz - d * 0.2);
    // windows on all four faces, a door on the side facing the map centre
    for (const [len, along, nx, nz] of [[w, 'x', 0, 1], [w, 'x', 0, -1], [d, 'z', 1, 0], [d, 'z', -1, 0]]) {
      const n = Math.max(1, Math.floor(len / 2.6));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n * len - len / 2;
        const px = along === 'x' ? cx + t : cx + nx * (w / 2 + 0.03), pz = along === 'z' ? cz + t : cz + nz * (d / 2 + 0.03);
        const geo = along === 'x' ? new THREE.BoxGeometry(0.8, 0.9, 0.06) : new THREE.BoxGeometry(0.06, 0.9, 0.8);
        add(geo, winM, px, o.h * 0.62, pz);
      }
    }
    const toC = Math.abs(cx) > Math.abs(cz) ? [-Math.sign(cx), 0] : [0, -Math.sign(cz) || 1];
    add(toC[0] ? new THREE.BoxGeometry(0.06, 2, 1.1) : new THREE.BoxGeometry(1.1, 2, 0.06), doorM, cx + toC[0] * (w / 2 + 0.04), 1, cz + toC[1] * (d / 2 + 0.04));
  }
  // treeline outside the playable area (scenery only)
  const tp = []; while (tp.length < 520) { const x = rnd(-HX - 50, HX + 50), z = rnd(-HZ - 50, HZ + 50); if (Math.abs(x) > HX + 4 || Math.abs(z) > HZ + 4) tp.push([x, z, rnd(0.8, 1.7)]); }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.25, 2.2, 6), new THREE.MeshLambertMaterial({ color: 0x5a4632 }), tp.length);
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 5, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), tp.length);
  tp.forEach(([x, z, k], i) => { m.compose(new THREE.Vector3(x, 1.1 * k, z), q.set(0, 0, 0, 1), s.set(k, k, k)); trunk.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(x, 4.3 * k, z), q, s.set(k, k * rnd(0.9, 1.3), k)); crown.setMatrixAt(i, m); gc.setHSL(rnd(0.2, 0.28), rnd(0.15, 0.3), rnd(0.16, 0.24)); crown.setColorAt(i, gc); });
  scene.add(trunk, crown);
  // ---- props (scenery only: low enough not to matter for sight lines) ----
  const free = (x, z, r) => Math.abs(x) < HX - 2 && Math.abs(z) < HZ - 2 && !OBS.some(o => x > o.x0 - r && x < o.x1 + r && z > o.z0 - r && z < o.z1 + r) && !HQ.some(h => dd2(x, z, h.x, h.z) < 36);
  const shade = (o) => { o.castShadow = o.receiveShadow = true; scene.add(o); return o; };
  const crateM = new THREE.MeshLambertMaterial({ color: 0x8a6a40 }), barrelM = new THREE.MeshLambertMaterial({ color: 0x4f5a3a }), rockM = new THREE.MeshLambertMaterial({ color: 0x8d8a82, flatShading: true }), bagM = new THREE.MeshLambertMaterial({ color: 0xa8976c });
  const crateG = new THREE.BoxGeometry(0.8, 0.8, 0.8), barrelG = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10), bagG = new THREE.BoxGeometry(0.9, 0.32, 0.45);
  for (const o of OBS) if (!o.low) { // crates and barrels stacked by buildings
    for (let k = 0; k < 3; k++) { const side = srnd() < 0.5 ? -1 : 1, x = srnd() < 0.5 ? (side < 0 ? o.x0 - 0.7 : o.x1 + 0.7) : srr(o.x0, o.x1), z = Math.abs(x - (o.x0 + o.x1) / 2) > (o.x1 - o.x0) / 2 ? srr(o.z0, o.z1) : (side < 0 ? o.z0 - 0.7 : o.z1 + 0.7);
      if (Math.abs(x) > HX - 2 || Math.abs(z) > HZ - 2) continue;
      if (srnd() < 0.55) { const c = shade(new THREE.Mesh(crateG, crateM)); c.position.set(x, 0.4, z); c.rotation.y = srr(0, 1); if (srnd() < 0.4) { const c2 = shade(new THREE.Mesh(crateG, crateM)); c2.position.set(x + 0.1, 1.2, z); c2.rotation.y = srr(0, 1); } }
      else for (let b = 0; b < 2; b++) { const br = shade(new THREE.Mesh(barrelG, barrelM)); br.position.set(x + b * 0.65, 0.45, z); }
    }
  }
  for (let i = 0; i < 90; i++) { const x = srr(-HX, HX), z = srr(-HZ, HZ); if (!free(x, z, 1)) continue; // rocks
    const r = shade(new THREE.Mesh(new THREE.DodecahedronGeometry(srr(0.25, 0.6), 0), rockM)); r.position.set(x, 0.1, z); r.rotation.set(srr(0, 3), srr(0, 3), srr(0, 3)); r.scale.y = 0.6; }
  for (const p of POINTS) for (let a = 0; a < 3; a++) { // sandbag arcs on each capture point
    const a0 = a * TAU / 3 + srr(0, 1), x0 = p.x + Math.cos(a0) * 5.5, z0 = p.z + Math.sin(a0) * 5.5; if (!free(x0, z0, 1.2)) continue;
    for (let k = -2; k <= 2; k++) for (let row = 0; row < 2; row++) { const aa = a0 + k * 0.16 + row * 0.08, b = shade(new THREE.Mesh(bagG, bagM)); b.position.set(p.x + Math.cos(aa) * 5.5, 0.16 + row * 0.3, p.z + Math.sin(aa) * 5.5); b.rotation.y = -aa + Math.PI / 2; }
  }
  // telephone poles with sagging wires along the main road
  const poleM = new THREE.MeshLambertMaterial({ color: 0x5b4630 }), poleG = new THREE.CylinderGeometry(0.1, 0.13, 7, 6), armG = new THREE.BoxGeometry(1.4, 0.1, 0.1);
  const wire = []; let prev = null;
  for (let x = -76; x <= 76; x += 13) { const z = 3.4; if (!free(x, z, 0.4)) { prev = null; continue; }
    const pl = shade(new THREE.Mesh(poleG, poleM)); pl.position.set(x, 3.5, z); const ar = shade(new THREE.Mesh(armG, poleM)); ar.position.set(x, 6.6, z); ar.rotation.y = Math.PI / 2;
    if (prev != null) for (const dz of [-0.6, 0.6]) for (let k = 0; k < 8; k++) { const u0 = k / 8, u1 = (k + 1) / 8, y = u => 6.7 - Math.sin(Math.PI * u) * 0.6; wire.push(lerp(prev, x, u0), y(u0), z + dz, lerp(prev, x, u1), y(u1), z + dz); }
    prev = x; }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2a2a })));
  // barbed wire: posts and sagging, jittered strands
  const bw = [], postG = new THREE.CylinderGeometry(0.05, 0.05, 1.1, 5), postM = new THREE.MeshLambertMaterial({ color: 0x4a3c2c });
  for (const [x0, z0, x1, z1] of WIRE) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 2.5);
    for (let k = 0; k <= n; k++) { const p = shade(new THREE.Mesh(postG, postM)); p.position.set(lerp(x0, x1, k / n), 0.55, lerp(z0, z1, k / n)); p.rotation.z = srr(-0.15, 0.15); }
    for (const y of [0.3, 0.6, 0.9]) for (let k = 0; k < n * 6; k++) { const u0 = k / (n * 6), u1 = (k + 1) / (n * 6), j = () => srr(-0.12, 0.12);
      bw.push(lerp(x0, x1, u0) + j(), y + j(), lerp(z0, z1, u0) + j(), lerp(x0, x1, u1) + j(), y + j(), lerp(z0, z1, u1) + j()); }
  }
  const bwg = new THREE.BufferGeometry(); bwg.setAttribute('position', new THREE.Float32BufferAttribute(bw, 3)); scene.add(new THREE.LineSegments(bwg, new THREE.LineBasicMaterial({ color: 0x2d2a26 })));
  // wooden watchtowers on the map's edges
  const woodM = new THREE.MeshLambertMaterial({ color: 0x6a5236 }), legG = new THREE.BoxGeometry(0.25, 7, 0.25), plankG = new THREE.BoxGeometry(3.4, 0.2, 3.4);
  for (const [x, z] of [[-96, -64], [96, 64], [-96, 64], [96, -64], [-30, -67], [30, 67]]) {
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) { const l = shade(new THREE.Mesh(legG, woodM)); l.position.set(x + dx, 3.5, z + dz); }
    const pl = shade(new THREE.Mesh(plankG, woodM)); pl.position.set(x, 6.4, z);
    for (const [dx, dz, w, d] of [[0, -1.6, 3.4, 0.1], [0, 1.6, 3.4, 0.1], [-1.6, 0, 0.1, 3.4], [1.6, 0, 0.1, 3.4]]) { const r = shade(new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), woodM)); r.position.set(x + dx, 7, z + dz); }
    const rf = shade(new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.4, 4), roofM)); rf.position.set(x, 9.4, z); rf.rotation.y = Math.PI / 4;
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, 1.3]]) { const l = shade(new THREE.Mesh(new THREE.BoxGeometry(0.15, 2, 0.15), woodM)); l.position.set(x + dx, 7.9, z + dz); }
  }
  // burnt-out debris heaps where the fires burn
  const charM = new THREE.MeshLambertMaterial({ color: 0x2a2522, flatShading: true });
  for (const [x, z] of FIRES) for (let k = 0; k < 6; k++) { const b = shade(new THREE.Mesh(k % 2 ? new THREE.BoxGeometry(srr(0.4, 1.4), srr(0.2, 0.5), srr(0.3, 1)) : new THREE.DodecahedronGeometry(srr(0.3, 0.6), 0), charM)); b.position.set(x + srr(-1.2, 1.2), 0.2, z + srr(-1.2, 1.2)); b.rotation.set(srr(-0.4, 0.4), srr(0, 3), srr(-0.4, 0.4)); }
  // distant hills, softened by the fog
  const hillM = new THREE.MeshLambertMaterial({ color: 0x7a7260, flatShading: true });
  for (let i = 0; i < 22; i++) { const a = i / 22 * TAU + srr(0, 0.2), r = srr(190, 230), h = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), hillM); h.position.set(Math.cos(a) * r * 1.2, -4, Math.sin(a) * r); h.scale.set(srr(40, 70), srr(14, 30), srr(30, 50)); scene.add(h); }
  // HQ flags + zone rings
  HQ.forEach((h, t) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 10), new THREE.MeshLambertMaterial({ color: 0xdddddd })); pole.position.set(h.x, 5, h.z + 10); scene.add(pole);
    const fl = new THREE.Mesh(clothGeo(2.6, 1.6), new THREE.MeshLambertMaterial({ color: TEAMS[t].hex, side: THREE.DoubleSide })); fl.position.set(h.x + 0.1, 9, h.z + 10); fl.castShadow = true; scene.add(fl);
    const ring = new THREE.Mesh(new THREE.RingGeometry(h.r - 0.4, h.r, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: TEAMS[t].hex, transparent: true, opacity: 0.5 })); ring.position.set(h.x, 0.06, h.z); scene.add(ring);
    // sandbag ring around the HQ flag
    for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; const sb = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 0.55), new THREE.MeshLambertMaterial({ color: 0xa8976c })); sb.position.set(h.x + Math.cos(a) * 2.2, 0.23, h.z + 10 + Math.sin(a) * 2.2); sb.rotation.y = -a; sb.castShadow = true; scene.add(sb); }
  });
})();

// clouds: soft sprites high above the field (hidden in the command view, where they would block the map)
const cloudTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  for (let i = 0; i < 14; i++) { const x = rnd(50, 206), y = rnd(45, 85), r = rnd(22, 48), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 128); }
  return new THREE.CanvasTexture(c); })();
const clouds = [];
for (let i = 0; i < 16; i++) { const c = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, color: 0xd2c8b6, transparent: true, opacity: rnd(0.35, 0.6), depthWrite: false, fog: false }));
  c.position.set(rnd(-260, 260), rnd(70, 110), rnd(-220, 220)); c.scale.set(rnd(60, 110), rnd(25, 40), 1); scene.add(c); clouds.push(c); }

// capture point visuals
const pointVis = POINTS.map(p => {
  const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, p.vp ? 8 : 6), new THREE.MeshLambertMaterial({ color: 0xdddddd })); pole.position.y = p.vp ? 4 : 3; pole.castShadow = true; g.add(pole);
  const flagM = new THREE.MeshLambertMaterial({ color: 0xeeeeee, side: THREE.DoubleSide });
  const flag = new THREE.Mesh(clothGeo(2, 1.3), flagM); flag.position.set(0.08, p.vp ? 7.3 : 5.3, 0); flag.castShadow = true; g.add(flag);
  const ringM = new THREE.MeshBasicMaterial({ color: p.vp ? 0xffd24a : 0xffffff, transparent: true, opacity: 0.55 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(CAP_R - 0.25, CAP_R, 48).rotateX(-Math.PI / 2), ringM); ring.position.y = 0.07; g.add(ring);
  scene.add(g);
  const lbl = document.createElement('div'); lbl.className = 'plbl'; $('labels').appendChild(lbl);
  return { g, flagM, lbl };
});

// ---------- unit meshes ----------
const GEO = {
  legs: new THREE.BoxGeometry(0.42, 0.85, 0.28), body: new THREE.BoxGeometry(0.52, 0.72, 0.32), head: new THREE.SphereGeometry(0.15, 8, 6),
  helm: new THREE.SphereGeometry(0.2, 10, 6, 0, TAU, 0, Math.PI / 2), cap: new THREE.CylinderGeometry(0.2, 0.18, 0.14, 10),
  gun: new THREE.BoxGeometry(0.07, 0.07, 0.9), hmg: new THREE.BoxGeometry(0.13, 0.15, 1.2), leg3: new THREE.CylinderGeometry(0.025, 0.025, 1.25),
  leg: new THREE.BoxGeometry(0.19, 0.86, 0.24).translate(0, -0.43, 0), arm: new THREE.BoxGeometry(0.12, 0.55, 0.12).translate(0, -0.26, 0), pack: new THREE.BoxGeometry(0.4, 0.45, 0.18),
  wheel: new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14).rotateZ(Math.PI / 2),
  tube: new THREE.CylinderGeometry(0.07, 0.08, 1.05, 8), ring: new THREE.RingGeometry(0.5, 0.65, 18).rotateX(-Math.PI / 2),
};
const MAT = {
  skin: new THREE.MeshLambertMaterial({ color: 0xd9a77c }), gun: new THREE.MeshLambertMaterial({ color: 0x2c2c2c }), gold: new THREE.MeshLambertMaterial({ color: 0xe0b83a }),
  team: TEAMS.map(t => new THREE.MeshLambertMaterial({ color: t.hex })), dark: TEAMS.map(t => new THREE.MeshLambertMaterial({ color: t.dark })),
  sel: new THREE.MeshBasicMaterial({ color: 0x9cff8a, transparent: true, opacity: 0.85, depthWrite: false }),
  offRing: new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.9, depthWrite: false }),
  pack: new THREE.MeshLambertMaterial({ color: 0x5c5438 }), tire: new THREE.MeshLambertMaterial({ color: 0x1d1d1d }),
  glass: new THREE.MeshLambertMaterial({ color: 0xa8c4d4, transparent: true, opacity: 0.35 }),
};
const unitsG = new THREE.Group(); scene.add(unitsG);
function makeMan(s) {
  if (s.vehicle) return makeJeep(s);
  const g = new THREE.Group(), t = s.team;
  const legs = [-0.11, 0.11].map(x => { const l = new THREE.Mesh(GEO.leg, MAT.dark[t]); l.position.set(x, 0.86, 0); g.add(l); return l; });
  if (!s.officer) { const pk = new THREE.Mesh(GEO.pack, MAT.pack); pk.position.set(0, 1.25, -0.25); g.add(pk); }
  for (const [x, r] of [[-0.32, -1.0], [0.32, -1.3]]) { const a = new THREE.Mesh(GEO.arm, s.officer ? MAT.dark[t] : MAT.team[t]); a.position.set(x, 1.5, 0.02); a.rotation.x = r; g.add(a); }
  const body = new THREE.Mesh(GEO.body, s.officer ? MAT.dark[t] : MAT.team[t]); body.position.y = 1.2; g.add(body);
  const head = new THREE.Mesh(GEO.head, MAT.skin); head.position.y = 1.7; g.add(head);
  const hat = new THREE.Mesh(s.officer ? GEO.cap : GEO.helm, s.officer ? MAT.gold : MAT.dark[t]); hat.position.y = s.officer ? 1.86 : 1.74; g.add(hat);
  const gun = new THREE.Group(); g.add(gun);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  unitsG.add(g);
  const ring = new THREE.Mesh(GEO.ring, s.officer ? MAT.offRing : MAT.sel); ring.visible = false; ring.renderOrder = 2; unitsG.add(ring);
  s.mesh = g; s.gunG = gun; s.ring = ring; s.legs = legs; setGun(s);
}
function makeJeep(s) {
  const g = new THREE.Group(), t = s.team;
  const bodyM = new THREE.MeshLambertMaterial({ color: t ? 0x6e5c3b : 0x55633a }); s.bodyM = bodyM;
  const box = (w, h, d, x, y, z, m, par) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); (par || g).add(b); return b; };
  box(1.6, 0.5, 3.3, 0, 0.78, 0, bodyM); box(1.5, 0.32, 1.15, 0, 1.08, 1.05, bodyM);           // tub, bonnet
  box(0.5, 0.06, 0.5, 0, 1.25, 1.1, MAT.team[t]);                                             // side marking on the bonnet
  box(1.55, 0.05, 0.05, 0, 1.5, 0.45, MAT.gun); box(0.05, 0.36, 0.05, 0.75, 1.32, 0.45, MAT.gun); box(0.05, 0.36, 0.05, -0.75, 1.32, 0.45, MAT.gun); // low windscreen
  box(1.45, 0.3, 0.03, 0, 1.33, 0.46, MAT.glass);
  box(0.5, 0.35, 0.5, 0.42, 1.12, -0.2, MAT.pack); box(0.5, 0.35, 0.5, -0.42, 1.12, -0.2, MAT.pack);
  for (const [x, z] of [[0.86, 1.1], [-0.86, 1.1], [0.86, -1.1], [-0.86, -1.1]]) { const w = new THREE.Mesh(GEO.wheel, MAT.tire); w.position.set(x, 0.38, z); g.add(w); }
  const spare = new THREE.Mesh(GEO.wheel, MAT.tire); spare.rotation.y = Math.PI / 2; spare.position.set(0, 0.95, -1.75); g.add(spare);
  // steering wheel and driver
  const sw = new THREE.Group(); sw.position.set(0.42, 1.42, 0.22); sw.rotation.x = -1.1; g.add(sw);
  const swr = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 6, 16), MAT.gun); sw.add(swr); s.swheel = swr;
  const drv = new THREE.Group(); g.add(drv); s.driver = drv;
  box(0.46, 0.55, 0.3, 0.42, 1.5, -0.2, MAT.team[t], drv); const dh = new THREE.Mesh(GEO.head, MAT.skin); dh.position.set(0.42, 1.92, -0.2); drv.add(dh);
  const dhh = new THREE.Mesh(GEO.helm, MAT.dark[t]); dhh.position.set(0.42, 1.96, -0.2); drv.add(dhh);
  // pintle MG with a gunner standing behind it
  const tur = new THREE.Group(); tur.position.set(0, 1.0, -0.9); g.add(tur); s.turret = tur;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9), MAT.gun); pole.position.y = 0.45; tur.add(pole);
  box(0.12, 0.15, 1.1, 0, 0.98, 0.35, MAT.gun, tur); box(0.14, 0.18, 0.14, -0.12, 0.92, 0.25, new THREE.MeshLambertMaterial({ color: 0x55613f }), tur);
  box(0.48, 0.7, 0.3, 0, 0.75, -0.42, MAT.team[t], tur);
  const gh = new THREE.Mesh(GEO.head, MAT.skin); gh.position.set(0, 1.28, -0.42); tur.add(gh);
  const ghh = new THREE.Mesh(GEO.helm, MAT.dark[t]); ghh.position.set(0, 1.32, -0.42); tur.add(ghh);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  unitsG.add(g);
  const ring = new THREE.Mesh(GEO.ring, MAT.sel); ring.visible = false; ring.renderOrder = 2; unitsG.add(ring);
  s.mesh = g; s.gunG = new THREE.Group(); s.ring = ring;
}
function setGun(s) {
  if (s.vehicle) return;
  const g = s.gunG; while (g.children.length) g.remove(g.children[0]);
  if (s.w === 'hmg') {
    const b = new THREE.Mesh(GEO.hmg, MAT.gun); b.position.set(0.12, 1.2, 0.4); g.add(b);
    s.tripod = new THREE.Group();
    for (let k = 0; k < 3; k++) { const l = new THREE.Mesh(GEO.leg3, MAT.gun); const a = k * TAU / 3; l.position.set(Math.sin(a) * 0.3, 0.56, 1.1 + Math.cos(a) * 0.3); l.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35); s.tripod.add(l); }
    const b2 = new THREE.Mesh(GEO.hmg, MAT.gun); b2.position.set(0, 1.15, 1.1); s.tripod.add(b2);
    s.tripod.visible = false; g.add(s.tripod);
  } else if (s.w === 'mortar') {
    const t = new THREE.Mesh(GEO.tube, MAT.gun); t.position.set(0, 1.25, -0.4); t.rotation.x = 0.2; g.add(t); s.tube = t;
  } else {
    const b = new THREE.Mesh(GEO.gun, MAT.gun); b.position.set(0.1, 1.27, 0.42); if (s.w === 'pistol') { b.scale.z = 0.35; b.position.z = 0.5; } if (s.w === 'smg') b.scale.z = 0.65; g.add(b);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
}

// tracers (one dynamic LineSegments), shells, explosions, move markers
const TR_MAX = 500, trPos = new Float32Array(TR_MAX * 6), trCol = new Float32Array(TR_MAX * 6);
const trGeo = new THREE.BufferGeometry(); trGeo.setAttribute('position', new THREE.BufferAttribute(trPos, 3)); trGeo.setAttribute('color', new THREE.BufferAttribute(trCol, 3));
const trLines = new THREE.LineSegments(trGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })); trLines.frustumCulled = false; scene.add(trLines);
let tracers = [];
const dustTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
const dusts = []; let dustI = 0;
for (let i = 0; i < 70; i++) { const d = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false })); d.visible = false; d.userData = { life: 0 }; scene.add(d); dusts.push(d); }
function dust(x, y, z, vis, hitMan) { // a puff where a round lands: tan dirt, or a dark spray when it hits someone
  if (!vis && mode === 'rts') return;
  const d = dusts[dustI++ % dusts.length]; d.position.set(x, Math.max(0.15, y), z); d.material.color.setHex(hitMan ? 0x5a2a22 : 0xb8a27a); d.userData.life = d.userData.max = hitMan ? 0.25 : 0.55; d.userData.k = hitMan ? 0.4 : 0.7; d.visible = true;
}
function tracer(ax, ay, az, bx, by, bz, team, vis) {
  if (tracers.length >= TR_MAX) tracers.shift();
  tracers.push({ a: [ax, ay, az], b: [bx, by, bz], life: 0.09, c: team ? [1, 0.45, 0.2] : [1, 0.82, 0.4], vis });
}
const shellGeo = new THREE.SphereGeometry(0.18, 6, 4), boomGeo = new THREE.SphereGeometry(1, 12, 8);
let shells = [], booms = [], markers = [], smokes = [], craters = [];
const flashTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,225,1)'); gr.addColorStop(0.3, 'rgba(255,205,90,.85)'); gr.addColorStop(1, 'rgba(255,120,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const flashes = []; let flashI = 0;
for (let i = 0; i < 48; i++) { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); f.visible = false; f.userData = { life: 0, vis: true }; scene.add(f); flashes.push(f); }
function flash(x, y, z, size, vis, life) { const f = flashes[flashI++ % flashes.length]; f.position.set(x, y, z); f.scale.setScalar(size * rnd(0.8, 1.2)); f.userData.life = life || 0.05; f.userData.vis = vis; f.visible = true; }
const smokeGeo = new THREE.SphereGeometry(1, 8, 6), craterGeo = new THREE.CircleGeometry(1.7, 18).rotateX(-Math.PI / 2), rimGeo = new THREE.RingGeometry(1.6, 2.3, 18).rotateX(-Math.PI / 2);
const craterMat = new THREE.MeshBasicMaterial({ color: 0x1f1a15, transparent: true, opacity: 0.65, depthWrite: false }), rimMat = new THREE.MeshBasicMaterial({ color: 0xb3a688, transparent: true, opacity: 0.45, depthWrite: false });
const debrisGeo = new THREE.BoxGeometry(0.14, 0.1, 0.12), debrisM = [new THREE.MeshLambertMaterial({ color: 0x3a332c }), new THREE.MeshLambertMaterial({ color: 0x8a7c62 })];
let debris = [];
// standing fires: a flickering flame and a column of black smoke that drifts with the wind
const smokeTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); for (let i = 0; i < 6; i++) { const x = 20 + Math.random() * 24, y = 20 + Math.random() * 24, gr = g.createRadialGradient(x, y, 0, x, y, 22); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); } return new THREE.CanvasTexture(c); })();
const fires = [];
function addFire(x, z, life, k) {
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); scene.add(flame);
  const puffs = []; for (let i = 0; i < 16; i++) { const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0x2c2825, transparent: true, depthWrite: false })); scene.add(p); puffs.push(p); }
  fires.push({ x, z, life, k: k || 1, flame, puffs, t: Math.random() * 10 });
}
function updateFires(dt) {
  for (const f of fires) {
    f.t += dt; if (f.life != null) f.life -= dt;
    const dying = f.life != null && f.life < 8 ? Math.max(0, f.life / 8) : 1, k = f.k * dying;
    f.flame.position.set(f.x, 0.9 * f.k, f.z); f.flame.scale.set((2.2 + Math.sin(f.t * 17) * 0.3 + Math.sin(f.t * 7) * 0.3) * k, (2.8 + Math.sin(f.t * 13) * 0.5) * k, 1);
    f.puffs.forEach((p, i) => { const T = 7, a = (f.t + i * T / f.puffs.length) % T, u = a / T;
      p.position.set(f.x + a * 1.1 + Math.sin(f.t * 0.7 + i) * 0.4, 1.2 + a * 2.4 * f.k, f.z + a * 0.4);
      p.scale.setScalar((1.4 + a * 1.5) * f.k); p.material.opacity = 0.62 * (1 - u) * Math.min(1, a * 1.5) * dying; p.material.color.setRGB(0.17 + u * 0.25, 0.16 + u * 0.23, 0.15 + u * 0.2); });
  }
  for (let i = fires.length - 1; i >= 0; i--) if (fires[i].life != null && fires[i].life <= 0) { scene.remove(fires[i].flame); fires[i].puffs.forEach(p => scene.remove(p)); fires.splice(i, 1); }
}
for (const [x, z] of FIRES) addFire(x, z, null, 1.2);
function fireball(x, z, k, vis) {
  const m = new THREE.Mesh(boomGeo, new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, depthWrite: false }));
  m.position.set(x, 0.5, z); m.scale.setScalar(k); scene.add(m); booms.push({ m, life: 0.45, k, max: 0.45 });
  flash(x, 1.5 * k, z, 7 * k, vis, 0.18); flash(x + rnd(-1, 1), 2.5 * k, z + rnd(-1, 1), 5 * k, vis, 0.12);
  for (let i = 0; i < 7; i++) { const sm = new THREE.Mesh(smokeGeo, new THREE.MeshLambertMaterial({ color: [0x2f2b28, 0x45403a, 0x6a6258][i % 3], transparent: true, depthWrite: false }));
    sm.position.set(x + rnd(-1, 1) * k, rnd(0.5, 1.5), z + rnd(-1, 1) * k); scene.add(sm); smokes.push({ m: sm, life: rnd(2.2, 3.6), max: 3.6, vy: rnd(1, 2.4), k: k * rnd(0.8, 1.4) }); }
  for (let i = 0; i < 10; i++) { const a = rnd(0, TAU), sp = rnd(3, 9) * k; const dm = new THREE.Mesh(debrisGeo, debrisM[i % 2]); dm.position.set(x, 0.4, z); dm.scale.setScalar(rnd(0.6, 1.6));
    scene.add(dm); debris.push({ m: dm, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(5, 11) * k, life: 1.6, spin: rnd(-12, 12) }); }
  const c = new THREE.Group(); c.position.set(x, 0.03 + craters.length * 0.0004, z); c.scale.setScalar(k * rnd(0.8, 1.1));
  c.add(new THREE.Mesh(craterGeo, craterMat)); c.add(new THREE.Mesh(rimGeo, rimMat)); scene.add(c); craters.push(c);
  if (craters.length > 40) scene.remove(craters.shift());
}
const WP_MAX = 600, wpPos = new Float32Array(WP_MAX * 6), wpCol = new Float32Array(WP_MAX * 6), dotPos = new Float32Array(WP_MAX * 3), dotCol = new Float32Array(WP_MAX * 3);
const wpGeo = new THREE.BufferGeometry(); wpGeo.setAttribute('position', new THREE.BufferAttribute(wpPos, 3)); wpGeo.setAttribute('color', new THREE.BufferAttribute(wpCol, 3));
const wpLines = new THREE.LineSegments(wpGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthTest: false })); wpLines.frustumCulled = false; wpLines.renderOrder = 3; scene.add(wpLines);
const dotGeo = new THREE.BufferGeometry(); dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3)); dotGeo.setAttribute('color', new THREE.BufferAttribute(dotCol, 3));
const wpDots = new THREE.Points(dotGeo, new THREE.PointsMaterial({ size: 8, sizeAttenuation: false, vertexColors: true, depthTest: false })); wpDots.frustumCulled = false; wpDots.renderOrder = 3; scene.add(wpDots);
const WP_COL = { move: [0.6, 1, 0.55], amove: [1, 0.62, 0.3], attack: [1, 0.35, 0.3], retreat: [1, 0.9, 0.35] };
function marker(x, z, color) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
  m.position.set(x, 0.1, z); scene.add(m); markers.push({ m, life: 0.8 });
}

// ---------- sound (tiny WebAudio synth) ----------
let AC = null, noiseBuf = null, sndCount = 0;
function audioInit() {
  if (AC) return; try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 1.2, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function snd(kind, x, z) {
  if (!AC || sndCount > 14) return;
  const lp = listener(), dist = Math.hypot(x - lp.x, z - lp.z), near = kind === 'me';
  let vol = near ? 0.35 : 0.5 / (1 + dist / 12); if (vol < 0.01) return;
  sndCount++; setTimeout(() => sndCount--, 90);
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const f = AC.createBiquadFilter(), g = AC.createGain(), t = AC.currentTime;
  const len = kind === 'boom' ? 1.0 : kind === 'thump' ? 0.25 : 0.12;
  f.type = 'lowpass'; f.frequency.value = kind === 'boom' ? 400 : kind === 'thump' ? 250 : near ? 2600 : 1800 - Math.min(1400, dist * 12);
  if (kind === 'boom') vol *= 2.2;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  src.connect(f); f.connect(g); g.connect(AC.destination); src.start(t, Math.random() * 0.5, len + 0.05);
}
const listener = () => mode === 'fps' && P.ent ? P.ent : { x: cam.x, z: cam.z };

// ---------- game state ----------
let G, mode = 'rts', paused = true, started = false;
const cam = { x: -50, z: 0, h: 95 };
const P = { ent: null, officer: null, yaw: Math.PI / 2, pitch: 0, wpn: 'pistol', ammo: {}, cd: 0, rel: 0, ads: 0, set: 0, setting: false, setDir: 0,
  dead: false, respawn: 0, mdown: false, trig: false, rmb: false, kick: 0, bob: 0, flash: 0, hitm: 0, mapOpen: false, drive: false, vel: 0, look: 0, steer: 0 };

function newGame() {
  while (unitsG.children.length) unitsG.remove(unitsG.children[0]);
  for (const s of shells) scene.remove(s.mesh); for (const b of booms) scene.remove(b.m); for (const m of markers) scene.remove(m.m);
  for (const x of smokes) scene.remove(x.m); for (const c of craters) scene.remove(c); for (const d of debris) scene.remove(d.m); debris = [];
  for (const f of fires) if (f.life != null) f.life = 0;
  shells = []; booms = []; markers = []; tracers = []; smokes = []; craters = []; VEH = [];
  G = { t: 0, sid: 1, teams: [0, 1].map(() => ({ mp: 400, queue: [], prodT: 0, tickets: 300, aiT: 1, hqCd: 0 })), squads: [], soldiers: [],
    points: POINTS.map(p => ({ ...p, own: -1, prog: 0 })), vis: [new Set(), new Set()], visT: 0, over: null, sel: [], pending: null, uiT: 0 };
  P.officer = mkSoldier(0, null, 'pistol', 100, HQ[0].x + 2, HQ[0].z + 4); P.officer.officer = true;
  P.officer.mesh.parent.remove(P.officer.mesh); P.officer.ring.parent.remove(P.officer.ring); makeMan(P.officer);
  P.ent = P.officer; P.wpn = 'pistol'; P.dead = false; P.set = 0; P.setting = false; P.drive = false; P.ammo = {}; refill();
  // each side starts with one rifle squad near its HQ
  spawnSquad(0, 'rifle', HQ[0].x + 12, 0); spawnSquad(1, 'rifle', HQ[1].x - 12, 0);
  cam.x = -50; cam.z = 0; cam.h = 95; drawTerritory();
  setMode('rts', true);
}
function mkSoldier(team, sq, w, hp, x, z) {
  const s = { id: G.sid++, team, sq, w, hp, maxhp: hp, x, z, yaw: team ? -Math.PI / 2 : Math.PI / 2, cd: rnd(0, 1), ammo: WEAP[w].mag, rel: 0, tgt: null, rt: rnd(0, 0.4), alive: true, deadT: 0, moving: false, isPlayer: false, inactive: false, vehicle: w === 'jeepmg', lastCombat: -99, tyaw: team ? -Math.PI / 2 : Math.PI / 2 };
  makeMan(s); G.soldiers.push(s); return s;
}
function spawnSquad(team, type, x, z) {
  const T = TYPES[type];
  const sq = { id: G.sid++, team, type, men: [], cx: x, cz: z, px: x, pz: z, face: team ? -Math.PI / 2 : Math.PI / 2, order: { k: 'idle' }, queue: [], path: [], setupT: 0, supp: 0, player: false, mortarCd: 3, repath: 0, moving: false, alive: true, mtgt: null };
  for (let i = 0; i < T.men; i++) sq.men.push(mkSoldier(team, sq, i === 0 && T.heavy ? T.heavy : T.weapon, T.hp, x + rnd(-2, 2), z + rnd(-2, 2)));
  G.squads.push(sq); return sq;
}
const aliveMen = sq => sq.men.filter(m => m.alive);
const inHQ = (x, z, t) => dd2(x, z, HQ[t].x, HQ[t].z) < HQ[t].r * HQ[t].r;
// Orders: a plain order replaces the current one and clears the queue; a queued (Shift) order is appended and runs
// when everything before it is done. Stop and retreat always clear the queue.
function order(sq, k, x, z, tsq, queued) {
  if (sq.player) return;
  if (k === 'stop' || k === 'retreat') sq.queue = [];
  else if (queued && (sq.order.k !== 'idle' || sq.queue.length)) { sq.queue.push({ k, x, z, sq: tsq }); return; }
  else sq.queue = [];
  startOrder(sq, k, x, z, tsq);
}
function nextOrder(sq) { sq.order = { k: 'idle' }; sq.path = []; const o = sq.queue.shift(); if (o) startOrder(sq, o.k, o.x, o.z, o.sq); }
function startOrder(sq, k, x, z, tsq) {
  if (k === 'stop') { sq.order = { k: 'idle' }; sq.path = []; return; }
  if (k === 'retreat') { x = HQ[sq.team].x + (sq.team ? -6 : 6) + rnd(-4, 4); z = HQ[sq.team].z + rnd(-8, 8); }
  if (k === 'attack') { sq.order = { k, sq: tsq }; sq.path = []; sq.repath = 0; return; }
  sq.order = { k, x, z }; sq.path = findPath(sq.cx, sq.cz, x, z);
}

// ---------- combat ----------
function damage(t, dmg, src, explosive) {
  if (!t.alive) return;
  if (t.vehicle && !explosive) dmg *= 0.35; // small arms barely scratch the jeep
  t.lastCombat = G.t;
  if (t.sq && t.sq.order.k === 'retreat') dmg *= 0.5;
  t.hp -= dmg;
  if (t.isPlayer) P.flash = Math.min(1, P.flash + dmg / 60);
  if (src && src.isPlayer) P.hitm = 0.15;
  if (t.hp <= 0) kill(t);
}
function kill(s) {
  s.alive = false; s.hp = 0; s.deadT = 0; s.tgt = null;
  if (s.vehicle) { s.mesh.rotation.z = 0.15; s.bodyM.color.setHex(0x2b2723); s.driver.visible = false; s.turret.visible = false; fireball(s.x, s.z, 1.6, true); addFire(s.x, s.z, 40, 0.8); snd('boom', s.x, s.z); }
  else s.fallDir = Math.random() < 0.7 ? -1 : 1; // keels over backwards (usually) over the next third of a second
  s.ring.visible = false; s.mesh.visible = true;
  if (s.isPlayer) playerDied();
  if (s.officer && !s.isPlayer) { P.officerDown = 6; }
  const sq = s.sq; if (!sq) return;
  const heavy = TYPES[sq.type].heavy;
  if (heavy && s.w === heavy) { // someone picks up the crew weapon
    const n = sq.men.find(m => m.alive && !m.isPlayer) || sq.men.find(m => m.alive);
    if (n && n.isPlayer) { n.w = heavy; P.wpn = heavy; refill(); setGun(n); }
    else if (n) { n.w = heavy; n.ammo = WEAP[heavy].mag; setGun(n); }
  }
  if (!aliveMen(sq).length) { sq.alive = false; G.sel = G.sel.filter(q => q !== sq); }
}
function findTarget(s, range) {
  const sq = s.sq; let best = null, bd = range * range;
  const pref = sq && sq.order.k === 'attack' && sq.order.sq ? sq.order.sq : null;
  for (const e of G.soldiers) {
    if (!e.alive || e.inactive || e.team === s.team) continue;
    let d = dd2(s.x, s.z, e.x, e.z); if (d > bd) continue;
    if (pref && e.sq === pref) d *= 0.4;
    if (d < bd && los(s.x, s.z, e.x, e.z)) { bd = d; best = e; }
  }
  return best;
}
function aiFire(s, t, w) {
  const d = Math.hypot(t.x - s.x, t.z - s.z);
  let p = w.acc * (1 - 0.45 * d / w.range);
  if (!t.vehicle && cover(t.x, t.z, t.team)) p *= 0.6;
  if (t.vehicle) p *= 1.25;
  if (s.vehicle && s.moving) p *= 0.75;
  if (t.moving) p *= 0.85;
  if (s.sq && s.sq.supp > MOVE_SUPP) p *= 0.5;
  if (t.isPlayer) p *= 0.7;
  const hit = Math.random() < p;
  const vis = s.team === 0 || G.vis[0].has(s);
  const ox = hit ? 0 : rnd(-1.2, 1.2), oz = hit ? 0 : rnd(-1.2, 1.2);
  const fy = s.vehicle ? s.tyaw : s.yaw, reach = s.vehicle ? 1.0 : 0.85;
  const mz = s.vehicle ? 2.0 : s.w === 'hmg' && s.sq && s.sq.setupT >= w.setup ? 1.15 : 1.27;
  const ex = s.x + Math.sin(fy) * reach + (s.vehicle ? -Math.sin(s.yaw) * 0.9 : 0), ez = s.z + Math.cos(fy) * reach + (s.vehicle ? -Math.cos(s.yaw) * 0.9 : 0);
  const ty = hit ? 1.1 : rnd(0, 1.2); tracer(ex, mz, ez, t.x + ox, ty, t.z + oz, s.team, vis);
  if (Math.random() < 0.6) dust(t.x + ox, hit ? 1.1 : 0.1, t.z + oz, vis || G.vis[0].has(t) || t.team === 0, hit);
  flash(ex, mz, ez, s.w === 'hmg' || s.vehicle ? 0.9 : 0.6, vis);
  s.lastCombat = G.t;
  snd(t.isPlayer && d < 10 ? 'me' : 'shot', s.x, s.z);
  if (hit) damage(t, w.dmg * rnd(0.8, 1.2), s);
  if (t.sq) t.sq.supp = Math.min(2.5, t.sq.supp + (w.supp || 0.03));
  s.cd = 1 / w.rof * rnd(0.85, 1.3); s.ammo--; if (s.ammo <= 0) s.rel = w.reload;
}
function fireShell(src, tx, tz, team) {
  const d = Math.hypot(tx - src.x, tz - src.z);
  const m = new THREE.Mesh(shellGeo, MAT.gun); scene.add(m);
  shells.push({ x0: src.x, z0: src.z, x1: tx, z1: tz, t: 0, T: 1.3 + d / 28, apex: 6 + d * 0.35, team, src, mesh: m });
  snd(src.isPlayer ? 'me' : 'thump', src.x, src.z);
}
function explode(x, z, team, src) {
  const w = WEAP.mortar;
  for (const s of G.soldiers) {
    if (!s.alive || s.inactive || s.team === team) continue;
    const d = Math.hypot(s.x - x, s.z - z); if (d > w.radius) continue;
    let dmg = w.dmg * (1 - 0.8 * d / w.radius); if (!s.vehicle && cover(s.x, s.z, s.team)) dmg *= 0.75;
    if (s.sq) s.sq.supp = Math.min(2.5, s.sq.supp + 1);
    damage(s, dmg, src, true);
  }
  fireball(x, z, 1, true);
  snd('boom', x, z);
}

// ---------- simulation ----------
function updateSquad(sq, dt) {
  const men = aliveMen(sq); if (!men.length) { sq.alive = false; return; }
  sq.supp = Math.max(0, sq.supp - 0.4 * dt);
  const T = TYPES[sq.type], o = sq.order;
  let spd = T.speed * (sq.supp > MOVE_SUPP ? 0.5 : 1), moving = false;
  if (sq.player) { sq.cx = P.ent.x; sq.cz = P.ent.z; sq.face = P.yaw; moving = P.ent.moving; }
  else {
    if (o.k === 'retreat') spd *= 1.35;
    let halt = false;
    if (o.k === 'attack') {
      const ts = o.sq;
      if (!ts || !ts.alive) nextOrder(sq);
      else {
        const rng = (sq.type === 'mortar' ? 55 : WEAP[T.heavy || T.weapon].range) * 0.8;
        if (Math.hypot(ts.px - sq.cx, ts.pz - sq.cz) > rng || !los(sq.cx, sq.cz, ts.px, ts.pz) && sq.type !== 'mortar') {
          sq.repath -= dt; if (sq.repath <= 0 || !sq.path.length) { sq.path = findPath(sq.cx, sq.cz, ts.px, ts.pz); sq.repath = 1.5; }
        } else { halt = true; sq.face = Math.atan2(ts.px - sq.cx, ts.pz - sq.cz); }
      }
    }
    if (o.k === 'amove') {
      if (sq.type === 'mortar') halt = !!sq.mtgt; else halt = men.some(m => m.tgt && m.tgt.alive);
    }
    if (!halt && sq.path.length) {
      const wp = sq.path[0], dx = wp.x - sq.cx, dz = wp.z - sq.cz, d = Math.hypot(dx, dz), step = spd * dt;
      if (d > 0.01) sq.face = turn(sq.face, Math.atan2(dx, dz), 6 * dt);
      if (d <= step) { sq.cx = wp.x; sq.cz = wp.z; sq.path.shift(); if (!sq.path.length && o.k !== 'attack') nextOrder(sq); }
      else { sq.cx += dx / d * step; sq.cz += dz / d * step; }
      moving = true;
    }
    if (!moving && sq.order.k === 'idle') { // idle squads turn to face whoever they shoot at
      const t = men.find(m => m.tgt && m.tgt.alive); if (t) sq.face = turn(sq.face, Math.atan2(t.tgt.x - sq.cx, t.tgt.z - sq.cz), 3 * dt);
    }
  }
  sq.moving = moving;
  sq.setupT = moving ? 0 : sq.setupT + dt;
  // formation slots
  const fx = Math.sin(sq.face), fz = Math.cos(sq.face), rx = fz, rz = -fx, n = men.length;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const m = men[i]; if (m.isPlayer) continue;
    let lat, back;
    if (sq.player) { lat = (k % 2 ? 1 : -1) * (1.8 + Math.floor(k / 2) * 1.8); back = 2 + (k % 3) * 0.9; k++; }
    else { lat = (i - (n - 1) / 2) * 2.3; back = (i % 2) * 1.6; if (m.w === 'mortar' || m.w === 'hmg') { lat = 0; back = -0.5; } }
    const sx = sq.cx + rx * lat - fx * back, sz = sq.cz + rz * lat - fz * back;
    const dx = sx - m.x, dz = sz - m.z, d = Math.hypot(dx, dz);
    if (m.vehicle) { // a car turns towards its slot and drives forward, slowing in tight turns
      if (d > 0.8) { const want = Math.atan2(dx, dz); m.yaw = turn(m.yaw, want, 2.4 * dt); const al = Math.max(0.15, Math.cos(wrapA(want - m.yaw))); const st = Math.min(d, spd * 1.3 * al * dt); m.x += Math.sin(m.yaw) * st; m.z += Math.cos(m.yaw) * st; m.moving = true; }
      else m.moving = false;
      pushOut(m, 1.3); continue;
    }
    if (d > 0.3) { const st = Math.min(d, spd * 1.5 * dt); m.x += dx / d * st; m.z += dz / d * st; m.moving = true; m.yaw = turn(m.yaw, Math.atan2(dx, dz), 8 * dt); }
    else { m.moving = false; const want = m.tgt && m.tgt.alive ? Math.atan2(m.tgt.x - m.x, m.tgt.z - m.z) : sq.face; m.yaw = turn(m.yaw, want, 5 * dt); }
    pushOut(m, 0.35);
  }
  let ax = 0, az = 0; for (const m of men) { ax += m.x; az += m.z; } sq.px = ax / n; sq.pz = az / n;
  // mortar crews pick targets the team can see
  if (sq.type === 'mortar') {
    const g = men.find(m => m.w === 'mortar'); sq.mortarCd -= dt; sq.mtgt = null;
    if (g && !g.isPlayer && o.k !== 'retreat') {
      let best = null, bd = 1e9;
      for (const e of G.vis[sq.team]) { if (!e.alive) continue; const d = Math.hypot(e.x - g.x, e.z - g.z); if (d >= WEAP.mortar.min && d <= WEAP.mortar.range && d < bd) { bd = d; best = e; } }
      if (o.k === 'attack' && o.sq && o.sq.alive) { const d = Math.hypot(o.sq.px - g.x, o.sq.pz - g.z); if (d <= WEAP.mortar.range && d >= WEAP.mortar.min) best = aliveMen(o.sq)[0]; }
      sq.mtgt = best;
      if (best && sq.setupT > WEAP.mortar.setup && sq.mortarCd <= 0) {
        const d = Math.hypot(best.x - g.x, best.z - g.z), sc = 2 + d * 0.06, a = Math.random() * TAU, r = Math.random() * sc;
        g.yaw = Math.atan2(best.x - g.x, best.z - g.z);
        fireShell(g, best.x + Math.cos(a) * r, best.z + Math.sin(a) * r, sq.team); sq.mortarCd = 5.5;
      }
    }
  }
  if (inHQ(sq.px, sq.pz, sq.team)) { sq.supp = 0; for (const m of men) m.hp = Math.min(m.maxhp, m.hp + 8 * dt); }
}
function updateSoldierAI(s, dt) {
  if (!s.alive || (s.isPlayer && !s.vehicle) || s.inactive) return; // a jeep's gunner keeps shooting while you drive
  const w = WEAP[s.w];
  s.cd -= dt;
  if (s.rel > 0) { s.rel -= dt; if (s.rel <= 0) s.ammo = w.mag; return; }
  if (s.w === 'mortar') return;
  s.rt -= dt;
  if (s.rt <= 0) { s.rt = 0.35 + Math.random() * 0.25; s.tgt = findTarget(s, w.range); }
  const t = s.tgt; if (!t || !t.alive || t.inactive) { s.tgt = null; return; }
  if (s.sq && s.sq.order.k === 'retreat') return;
  if (s.w === 'hmg' && (!s.sq || s.sq.setupT < w.setup)) return;
  if (!s.sq) s.yaw = turn(s.yaw, Math.atan2(t.x - s.x, t.z - s.z), 6 * dt);
  if (s.vehicle) { const want = Math.atan2(t.x - s.x, t.z - s.z); s.tyaw = turn(s.tyaw, want, 4 * dt); if (Math.abs(wrapA(want - s.tyaw)) > 0.3) return; }
  if (s.cd > 0) return;
  aiFire(s, t, w);
}
function computeVis() {
  for (let T = 0; T < 2; T++) {
    const set = G.vis[T]; set.clear();
    const obs = G.soldiers.filter(s => s.alive && !s.inactive && s.team === T);
    for (const e of G.soldiers) {
      if (e.team === T || e.inactive) continue;
      if (inHQ(e.x, e.z, T)) { set.add(e); continue; }
      for (const o of obs) if (dd2(o.x, o.z, e.x, e.z) < SIGHT * SIGHT) { set.add(e); break; }
    }
  }
}
function updatePoints(dt) {
  let dirty = false;
  for (const p of G.points) {
    const c = [0, 0];
    for (const sq of G.squads) if (sq.alive && !TYPES[sq.type].vehicle && sq.order.k !== 'retreat' && dd2(sq.px, sq.pz, p.x, p.z) < CAP_R * CAP_R) c[sq.team]++;
    p.contested = c[0] && c[1];
    if (!p.contested && (c[0] || c[1])) {
      const dir = c[0] ? 1 : -1, rate = 7 * Math.min(2, c[0] + c[1]);
      p.prog = clamp(p.prog + dir * rate * dt, -100, 100);
      const was = p.own;
      if (p.prog >= 100) p.own = 0; else if (p.prog <= -100) p.own = 1;
      else if (p.own === 0 && p.prog <= 0) p.own = -1; else if (p.own === 1 && p.prog >= 0) p.own = -1;
      if (was !== p.own) { dirty = true; if (p.own !== -1) toast(`${p.name} ${p.own === 0 ? 'captured' : 'lost to the enemy'}`); else if (was === 0) toast(`${p.name} neutralised`); }
    }
  }
  if (dirty) drawTerritory();
}
const owned = t => G.points.filter(p => p.own === t).length;
const vps = t => G.points.filter(p => p.vp && p.own === t).length;
const AI_BONUS = 1.2; // the enemy commander earns a little more manpower
const income = t => Math.round((180 + 45 * owned(t)) * (t === 1 ? AI_BONUS : 1));
function updateEconomy(dt) {
  for (let t = 0; t < 2; t++) {
    const tm = G.teams[t];
    tm.mp = Math.min(1500, tm.mp + income(t) / 60 * dt);
    if (tm.queue.length) {
      tm.prodT += dt;
      if (tm.prodT >= TYPES[tm.queue[0]].build) {
        const type = tm.queue.shift(); tm.prodT = 0;
        const h = HQ[t], sx = h.x + (t ? -8 : 8), sz = h.z + rnd(-6, 6);
        const sq = spawnSquad(t, type, sx, sz);
        order(sq, 'move', h.x + (t ? -20 : 20), h.z + rnd(-12, 12));
        if (t === 0) toast(`${TYPES[type].name} ready at HQ`);
      }
    }
  }
  const d = vps(0) - vps(1);
  if (d) G.teams[d > 0 ? 1 : 0].tickets -= Math.abs(d) * 0.5 * dt;
  // HQ guns protect the bases
  for (let t = 0; t < 2; t++) {
    const tm = G.teams[t]; tm.hqCd -= dt; if (tm.hqCd > 0) continue;
    const h = HQ[t]; let best = null, bd = (h.r + 6) ** 2;
    for (const e of G.soldiers) if (e.alive && !e.inactive && e.team !== t) { const dd = dd2(e.x, e.z, h.x, h.z); if (dd < bd) { bd = dd; best = e; } }
    if (best) { tm.hqCd = 0.45; const hit = Math.random() < 0.75; tracer(h.x + (t ? 5 : -5), 6, h.z, best.x + (hit ? 0 : rnd(-1, 1)), 1.1, best.z, t, true); snd('shot', h.x, h.z); if (hit) damage(best, 28, null); }
  }
  for (let t = 0; t < 2; t++) if (G.teams[t].tickets <= 0 && !G.over) gameOver(t === 1);
}
function queueBuild(t, type) {
  const tm = G.teams[t], T = TYPES[type];
  if (tm.mp < T.cost || tm.queue.length >= 5) return false;
  if (G.squads.filter(q => q.alive && q.team === t).length + tm.queue.length >= POP) { if (t === 0) toast('Squad cap reached'); return false; }
  tm.mp -= T.cost; tm.queue.push(type); return true;
}
function reinforce(sq) {
  const T = TYPES[sq.type], tm = G.teams[sq.team];
  if (!sq.alive || sq.player || !inHQ(sq.px, sq.pz, sq.team)) return false;
  const n = aliveMen(sq).length; if (n >= T.men || tm.mp < 30) return false;
  tm.mp -= 30;
  const hasHeavy = T.heavy && sq.men.some(m => m.alive && m.w === T.heavy);
  sq.men = sq.men.filter(m => m.alive);
  sq.men.push(mkSoldier(sq.team, sq, T.heavy && !hasHeavy ? T.heavy : T.weapon, T.hp, HQ[sq.team].x + (sq.team ? -6 : 6), HQ[sq.team].z));
  return true;
}

// enemy commander: keeps building, sends squads at points it doesn't hold, retreats broken squads
function aiBrain() {
  const t = 1, tm = G.teams[t], mine = G.squads.filter(q => q.alive && q.team === t);
  if (tm.queue.length < 2) {
    const c = { rifle: 0, hmg: 0, mortar: 0, jeep: 0 }; for (const q of mine) c[q.type]++; for (const q of tm.queue) c[q]++;
    const want = c.jeep < 1 && mine.length >= 3 ? 'jeep' : c.rifle < 2 || c.rifle <= c.hmg + c.mortar ? 'rifle' : c.hmg <= c.mortar ? 'hmg' : 'mortar';
    queueBuild(t, want);
  }
  const claimed = {};
  for (const sq of mine) if (sq.order.target != null) claimed[sq.order.target] = (claimed[sq.order.target] || 0) + 1;
  for (const sq of mine) {
    const n = aliveMen(sq).length, home = inHQ(sq.px, sq.pz, t);
    if (sq.order.k === 'retreat') continue;
    if (n <= 1 && !home) { order(sq, 'retreat'); continue; }
    if (home && n < TYPES[sq.type].men && tm.mp > 300) { reinforce(sq); if (aliveMen(sq).length < TYPES[sq.type].men) continue; }
    if (home && aliveMen(sq).some(m => m.hp < m.maxhp * 0.7)) continue;
    if (sq.order.k === 'idle' || (sq.order.k === 'amove' && !sq.path.length)) {
      let best = -1, bs = 1e9;
      G.points.forEach((p, i) => {
        let s = Math.hypot(p.x - sq.px, p.z - sq.pz) + rnd(0, 25) + (claimed[i] || 0) * 30;
        if (p.own === 1 && !p.contested) s += 120; if (p.vp) s -= 15;
        if (sq.type !== 'rifle' && p.own === 1) s -= 60; // support weapons sit on held ground
        if (s < bs) { bs = s; best = i; }
      });
      const p = G.points[best], off = sq.type === 'rifle' || sq.type === 'jeep' ? 0 : 8;
      order(sq, 'amove', p.x + rnd(-4, 4) - off, p.z + rnd(-4, 4)); sq.order.target = best; claimed[best] = (claimed[best] || 0) + 1;
    }
  }
}

// ---------- the player on the ground ----------
function refill() { for (const k in WEAP) P.ammo[k] = WEAP[k].mag; P.rel = 0; }
function playerDied() {
  P.dead = true; P.respawn = 6; P.set = 0; P.setting = false; P.drive = false;
  if (P.ent !== P.officer) { const sq = P.ent.sq; P.ent.isPlayer = false; if (sq) { sq.player = false; sq.order = { k: 'idle' }; sq.path = []; } }
  P.ent = P.officer; P.officer.isPlayer = false; P.officer.inactive = true; P.officer.mesh.visible = false;
}
function respawnOfficer() {
  const o = P.officer; o.alive = true; o.hp = o.maxhp; o.inactive = false; o.x = HQ[0].x + 2; o.z = HQ[0].z + 4;
  o.mesh.rotation.x = 0; o.mesh.position.y = 0; o.yaw = Math.PI / 2;
  o.isPlayer = mode === 'fps'; P.ent = o; P.dead = false; P.wpn = 'pistol'; refill(); P.yaw = Math.PI / 2; P.pitch = 0; P.flash = 0;
}
function nearSquadMan() {
  let best = null, bd = 4.5;
  for (const s of G.soldiers) if (s.alive && s.team === 0 && s.sq && s.sq.alive && !s.sq.player && s.sq.order.k !== 'retreat') { const d = Math.hypot(s.x - P.ent.x, s.z - P.ent.z) - (s.vehicle ? 1.8 : 0); if (d < bd) { bd = d; best = s; } }
  return best;
}
function joinSquad() {
  const near = nearSquadMan(); if (!near) return;
  const sq = near.sq, heavy = TYPES[sq.type].heavy;
  const s = (heavy && sq.men.find(m => m.alive && m.w === heavy)) || near;
  const o = P.officer; o.inactive = true; o.isPlayer = false; o.mesh.visible = false; o.tgt = null;
  s.isPlayer = true; s.tgt = null; sq.player = true; sq.order = { k: 'idle' }; sq.path = []; G.sel = G.sel.filter(q => q !== sq);
  P.ent = s; P.wpn = s.w; refill(); P.set = 0; P.setting = false;
  P.drive = !!s.vehicle;
  if (P.drive) { P.vel = 0; P.look = 0; P.steer = 0; P.yaw = s.yaw; P.pitch = -0.08; sq.queue = []; toast('Driving the Jeep — your gunner fires on his own'); }
  else toast(`Joined ${TYPES[sq.type].name}`);
}
function leaveSquad() {
  const s = P.ent, sq = s.sq, o = P.officer;
  s.isPlayer = false; sq.player = false; sq.order = { k: 'idle' }; sq.queue = []; sq.path = []; sq.cx = s.x; sq.cz = s.z; s.moving = false;
  if (s.vehicle) { o.x = s.x + Math.cos(s.yaw) * 1.6; o.z = s.z - Math.sin(s.yaw) * 1.6; P.yaw += P.look; P.look = 0; }  // step out on the driver's side
  else { o.x = s.x - Math.sin(P.yaw) * 1.2; o.z = s.z - Math.cos(P.yaw) * 1.2; }
  pushOut(o, 0.35); o.inactive = false; o.isPlayer = true; o.yaw = P.yaw;
  P.ent = o; P.wpn = 'pistol'; refill(); P.set = 0; P.setting = false; P.drive = false;
  toast(`Left ${TYPES[sq.type].name} — back under command`);
}
const ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };
function rayBox(o, d, b) {
  let t0 = 0, t1 = 1e9;
  for (const [oa, da, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, 0, b.h + (b.low ? 0 : 0.5)], [o.z, d.z, b.z0, b.z1]]) {
    if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) return -1; continue; }
    let ta = (lo - oa) / da, tb = (hi - oa) / da; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return -1;
  }
  return t0;
}
function rayMan(o, d, s) {
  const r = s.vehicle ? 1.4 : 0.38, fx = o.x - s.x, fz = o.z - s.z, a = d.x * d.x + d.z * d.z, b = 2 * (fx * d.x + fz * d.z), c = fx * fx + fz * fz - r * r, disc = b * b - 4 * a * c;
  if (disc < 0 || a < 1e-9) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a); if (t < 0) return -1;
  const y = o.y + d.y * t; return y >= 0 && y <= (s.vehicle ? 1.8 : 1.9) ? t : -1;
}
function mortarAim() {
  const w = WEAP.mortar, r = lerp(w.min, w.range, clamp((P.pitch + 0.5) / 1.1, 0, 1));
  return { r, x: P.ent.x + Math.sin(P.yaw) * r, z: P.ent.z + Math.cos(P.yaw) * r };
}
function playerFire() {
  const w = WEAP[P.wpn], e = P.ent;
  if (P.cd > 0 || P.rel > 0) return;
  if (P.ammo[P.wpn] <= 0) { startReload(); return; }
  if (w.setup && P.set < 1) { toast(`Right-click to set up the ${P.wpn === 'hmg' ? 'HMG' : 'mortar'}`); return; }
  P.cd = 1 / w.rof; P.ammo[P.wpn]--; P.kick += w.kick; vmKick = 1;
  if (P.wpn === 'mortar') {
    const a = mortarAim(), sc = 1 + a.r * 0.03, ang = Math.random() * TAU, rr = Math.random() * sc;
    fireShell(e, a.x + Math.cos(ang) * rr, a.z + Math.sin(ang) * rr, 0);
  } else {
    fpsCam.getWorldDirection(ray.d); ray.o.copy(fpsCam.position);
    const supp = e.sq && e.sq.supp > MOVE_SUPP ? 1.6 : 1, sp = w.spread * (P.ads > 0.5 ? 0.3 : 1) * (e.moving ? 1.8 : 1) * supp;
    ray.d.x += rnd(-sp, sp); ray.d.y += rnd(-sp, sp); ray.d.z += rnd(-sp, sp); ray.d.normalize();
    let best = 150, hitS = null;
    for (const b of OBS) { const t = rayBox(ray.o, ray.d, b); if (t > 0 && t < best) best = t; }
    if (ray.d.y < 0) best = Math.min(best, -ray.o.y / ray.d.y);
    for (const s of G.soldiers) { if (!s.alive || s.inactive || s.team === 0) continue; const t = rayMan(ray.o, ray.d, s); if (t > 0 && t < best) { best = t; hitS = s; } }
    const right = { x: -Math.cos(P.yaw), z: Math.sin(P.yaw) };
    const mx0 = ray.o.x + right.x * 0.2 + ray.d.x * 0.8, my0 = ray.o.y - 0.15 + ray.d.y * 0.8, mz0 = ray.o.z + right.z * 0.2 + ray.d.z * 0.8;
    tracer(mx0, my0, mz0, ray.o.x + ray.d.x * best, ray.o.y + ray.d.y * best, ray.o.z + ray.d.z * best, 0, true);
    flash(mx0, my0, mz0, 0.22, true);
    dust(ray.o.x + ray.d.x * best, ray.o.y + ray.d.y * best, ray.o.z + ray.d.z * best, true, !!hitS);
    if (hitS) { damage(hitS, w.dmg * (best > w.range * 1.6 ? 0.6 : 1), e); if (hitS.sq) hitS.sq.supp = Math.min(2.5, hitS.sq.supp + w.supp * 2); }
    else for (const s of G.soldiers) if (s.alive && s.team === 1 && s.sq && dd2(s.x, s.z, ray.o.x + ray.d.x * best, ray.o.z + ray.d.z * best) < 9) s.sq.supp = Math.min(2.5, s.sq.supp + w.supp);
    snd('me', e.x, e.z);
  }
  if (P.ammo[P.wpn] <= 0) startReload();
}
function startReload() { if (P.rel > 0 || P.ammo[P.wpn] >= WEAP[P.wpn].mag) return; P.rel = WEAP[P.wpn].reload; P.ads = 0; }
const keys = {};
function updateDrive(dt) {
  const e = P.ent, thr = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), steer = (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0);
  if (thr > 0) P.vel += (P.vel < 0 ? 16 : 8) * dt; else if (thr < 0) P.vel -= (P.vel > 0 ? 16 : 6) * dt;
  else P.vel -= Math.sign(P.vel) * Math.min(Math.abs(P.vel), 3 * dt);
  if (keys.Space) P.vel -= Math.sign(P.vel) * Math.min(Math.abs(P.vel), 22 * dt);
  P.vel = clamp(P.vel, -5, 17);
  if (inGrass(e.x, e.z) && P.vel > 10) P.vel -= 6 * dt; // tall grass slows you down a little
  P.steer = lerp(P.steer, steer, Math.min(1, dt * 6));
  P.yaw += P.steer * 1.5 * clamp(Math.abs(P.vel) / 5, 0, 1) * (P.vel < 0 ? -1 : 1) * dt;
  e.x += Math.sin(P.yaw) * P.vel * dt; e.z += Math.cos(P.yaw) * P.vel * dt;
  const bx = e.x, bz = e.z; pushOut(e, 1.3);
  if (Math.abs(e.x - bx) + Math.abs(e.z - bz) > 1e-4) P.vel *= Math.pow(0.05, dt); // scraping a wall
  e.yaw = P.yaw; e.moving = Math.abs(P.vel) > 0.5; P.trig = false;
  P.flash = Math.max(0, P.flash - dt * 0.8); P.hitm = Math.max(0, P.hitm - dt);
  fpsCam.fov = 85; fpsCam.updateProjectionMatrix();
  const lx = Math.cos(P.yaw), lz = -Math.sin(P.yaw); // the jeep's left; the driver sits on the left
  fpsCam.position.set(e.x + lx * 0.42 - Math.sin(P.yaw) * 0.2, 1.95 + Math.sin(G.t * 30) * 0.004 * Math.min(1, Math.abs(P.vel) / 8), e.z + lz * 0.42 - Math.cos(P.yaw) * 0.2);
  fpsCam.rotation.set(P.pitch, P.yaw + P.look + Math.PI, 0);
}
function updateFPS(dt) {
  if (P.dead) { P.respawn -= dt; if (P.respawn <= 0) respawnOfficer(); return; }
  if (P.drive) { updateDrive(dt); return; }
  const e = P.ent, w = WEAP[P.wpn];
  // set up / pack up crew weapons (right-click toggles)
  if (P.setting) { P.set = clamp(P.set + (P.setTo ? 1 : -1) * dt / 1.4, 0, 1); if (P.set === (P.setTo ? 1 : 0)) P.setting = false; }
  const planted = P.set > 0 || P.setting;
  let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), mz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  if (planted) mx = mz = 0;
  const supp = e.sq && e.sq.supp > MOVE_SUPP;
  const sprint = keys.ShiftLeft || keys.ShiftRight;
  const spd = 4.6 * (sprint && mz > 0 ? 1.5 : 1) * (P.ads > 0.5 ? 0.55 : 1) * (supp ? 0.6 : 1);
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw), rx = -Math.cos(P.yaw), rz = Math.sin(P.yaw);
  let vx = fx * mz + rx * mx, vz = fz * mz + rz * mx; const l = Math.hypot(vx, vz);
  e.moving = l > 0;
  if (l) { e.x += vx / l * spd * dt; e.z += vz / l * spd * dt; P.bob += dt * spd * 2.2; }
  pushOut(e, 0.35); e.yaw = P.yaw;
  if (P.set >= 1 && P.wpn === 'hmg') P.yaw = P.setDir + clamp(wrapA(P.yaw - P.setDir), -0.9, 0.9);
  // weapon
  P.cd -= dt;
  if (P.rel > 0) { P.rel -= dt; if (P.rel <= 0) { P.rel = 0; P.ammo[P.wpn] = w.mag; } }
  const canAds = !w.setup && P.rel <= 0;
  P.ads = clamp(P.ads + (P.rmb && canAds ? 1 : -1) * dt * 6, 0, 1);
  if ((w.auto && P.mdown) || P.trig) playerFire();
  P.trig = false;
  P.kick = Math.max(0, P.kick - dt * 0.35); P.flash = Math.max(0, P.flash - dt * 0.8); P.hitm = Math.max(0, P.hitm - dt);
  // camera
  fpsCam.fov = lerp(85, w === WEAP.rifle ? 45 : 60, P.ads); fpsCam.updateProjectionMatrix();
  // a set-up HMG sits on a tall tripod: eye height 1.45 m clears the 1.15 m low walls; the mortar crew kneels
  fpsCam.position.set(e.x, (planted && P.set > 0.5 ? (P.wpn === 'hmg' ? 1.45 : 1.25) : 1.62) + (e.moving ? Math.sin(P.bob) * 0.04 : 0), e.z);
  fpsCam.rotation.set(P.pitch + P.kick, P.yaw + Math.PI, 0);
}

// ---------- first-person viewmodels ----------
const vm = new THREE.Group(); fpsCam.add(vm);
const vmMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a, depthTest: false }), vmWood = new THREE.MeshLambertMaterial({ color: 0x6b4a2b, depthTest: false });
const vmModels = {};
function vmBox(g, w, h, d, x, y, z, m) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || vmMat); b.position.set(x, y, z); b.renderOrder = 10; g.add(b); return b; }
(function buildVM() {
  let g = new THREE.Group(); vmBox(g, 0.05, 0.08, 0.22, 0, 0, -0.1); vmBox(g, 0.045, 0.12, 0.05, 0, -0.08, -0.02, vmWood); vmModels.pistol = g;
  g = new THREE.Group(); vmBox(g, 0.04, 0.04, 0.9, 0, 0.01, -0.45); vmBox(g, 0.07, 0.09, 0.55, 0, -0.03, -0.1, vmWood); vmModels.rifle = g;
  g = new THREE.Group(); vmBox(g, 0.06, 0.08, 0.5, 0, 0, -0.25); vmBox(g, 0.04, 0.2, 0.05, 0, -0.13, -0.25); vmBox(g, 0.06, 0.1, 0.25, 0, -0.03, 0.08, vmWood); vmModels.smg = g;
  g = new THREE.Group(); vmBox(g, 0.08, 0.09, 0.45, 0, 0, -0.3); vmBox(g, 0.035, 0.035, 0.45, 0, 0.01, -0.72); vmBox(g, 0.09, 0.08, 0.1, -0.1, -0.02, -0.3, new THREE.MeshLambertMaterial({ color: 0x55613f, depthTest: false })); vmModels.hmg = g;
  g = new THREE.Group(); const t = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.9, 10), vmMat); t.rotation.x = -1.0; t.position.set(0, 0.05, -0.45); t.renderOrder = 10; g.add(t); vmBox(g, 0.4, 0.03, 0.3, 0, -0.3, -0.7); vmModels.mortar = g;
  for (const k in vmModels) { vmModels[k].visible = false; vm.add(vmModels[k]); }
})();
let vmKick = 0;
const aimRing = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.8, depthWrite: false }));
aimRing.visible = false; scene.add(aimRing);
function updateVM(dt) {
  for (const k in vmModels) vmModels[k].visible = mode === 'fps' && !P.dead && !P.drive && k === P.wpn;
  vmKick = Math.max(0, vmKick - dt * 8);
  if (P.drive) { aimRing.visible = false; if (P.ent.swheel) P.ent.swheel.rotation.z = -P.steer * 1.6; return; }
  const ads = P.ads, rel = P.rel > 0 ? Math.sin(Math.PI * (1 - P.rel / WEAP[P.wpn].reload)) : 0;
  const bob = P.ent && P.ent.moving ? Math.sin(P.bob) * 0.012 : 0;
  if (P.wpn === 'hmg' || P.wpn === 'mortar') vm.position.set(0.12, -0.32 + P.set * 0.06, -0.15 + vmKick * 0.05);
  else vm.position.set(lerp(0.22, 0, ads), lerp(-0.22, -0.11, ads) - rel * 0.2 + bob, -0.3 + vmKick * 0.06);
  vm.rotation.x = vmKick * 0.08 - rel * 0.6;
  aimRing.visible = mode === 'fps' && !P.dead && P.wpn === 'mortar';
  if (aimRing.visible) { const a = mortarAim(); aimRing.position.set(a.x, 0.12, a.z); }
}

// ---------- mode switching ----------
const gl = renderer.domElement;
let switching = false, noLock = false;
// pointer lock can be refused (sandboxed frames); then mouse-look works off plain mouse movement
function lock() { try { const r = gl.requestPointerLock && gl.requestPointerLock(); if (r && r.catch) r.catch(() => { noLock = true; }); } catch (e) { noLock = true; } }
const looking = () => !!document.pointerLockElement || noLock;
function setMode(m, quiet) {
  mode = m;
  $('rts').classList.toggle('hide', m !== 'rts'); $('fps').classList.toggle('hide', m !== 'fps'); $('labels').classList.toggle('hide', m !== 'rts');
  terr.visible = m === 'rts'; scene.fog = m === 'fps' ? fpsFog : rtsFog;
  if (P.officer) P.officer.isPlayer = m === 'fps' && P.ent === P.officer && !P.dead;
  if (m === 'fps') { G.sel = []; G.pending = null; if (!quiet) lock(); }
  else if (document.pointerLockElement) { switching = true; document.exitPointerLock(); }
  if (m === 'rts') { cam.x = HQ[0].x + 30; cam.z = 0; }
}
function toField() {
  if (G.over) return;
  if (!P.officer.alive || P.dead) { toast('Your officer is still being replaced…'); return; }
  P.ent = P.officer; P.yaw = Math.PI / 2; P.pitch = 0; P.wpn = 'pistol';
  setMode('fps'); toast('In the field. Walk back into the HQ zone and press Tab to command again.');
}
function toCommand() {
  if (P.dead) return;
  if (!inHQ(P.ent.x, P.ent.z, 0)) { toast('Return to the HQ zone to take command'); return; }
  if (P.ent !== P.officer) leaveSquad();
  P.officer.yaw = Math.PI / 2; P.officer.moving = false; P.officer.isPlayer = false; P.set = 0; P.setting = false; P.drive = false;
  setMode('rts');
}

// ---------- input ----------
let mouse = { x: 0, y: 0, in: false }, drag = null;
const ndc = new THREE.Vector2(), rc = new THREE.Raycaster(), gplane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitV = new THREE.Vector3();
function groundAt(px, py) {
  ndc.set(px / innerWidth * 2 - 1, -(py / innerHeight) * 2 + 1); rc.setFromCamera(ndc, rtsCam);
  return rc.ray.intersectPlane(gplane, hitV) ? { x: hitV.x, z: hitV.z } : null;
}
const proj = new THREE.Vector3();
function toScreen(x, y, z) { proj.set(x, y, z).project(rtsCam); return { x: (proj.x + 1) / 2 * innerWidth, y: (1 - proj.y) / 2 * innerHeight, ok: proj.z < 1 }; }
function manAt(px, py, team) {
  let best = null, bd = 22 * 22;
  for (const s of G.soldiers) {
    if (!s.alive || s.inactive || s.team !== team || !s.sq) continue;
    if (team === 1 && !G.vis[0].has(s)) continue;
    const p = toScreen(s.x, 1, s.z), d = (p.x - px) ** 2 + (p.y - py) ** 2; if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function issue(k, px, py, queued) {
  const sqs = G.sel.filter(q => q.alive && !q.player); if (!sqs.length) return;
  if (k === 'stop' || k === 'retreat') { for (const q of sqs) order(q, k); return; }
  const enemy = manAt(px, py, 1);
  if (enemy && (k === 'amove' || k === 'rclick')) { for (const q of sqs) order(q, 'attack', 0, 0, enemy.sq, queued); marker(enemy.x, enemy.z, 0xff5a4a); return; }
  if (k === 'rclick') k = 'move';
  const g = groundAt(px, py); if (!g) return;
  const n = sqs.length;
  sqs.forEach((q, i) => { const a = i / n * TAU, r = n > 1 ? 4 + n : 0; order(q, k, clamp(g.x + Math.cos(a) * r, -HX + 2, HX - 2), clamp(g.z + Math.sin(a) * r, -HZ + 2, HZ - 2), null, queued); });
  marker(g.x, g.z, k === 'amove' ? 0xff9a4a : 0x9cff8a);
}
gl.addEventListener('contextmenu', e => e.preventDefault());
gl.addEventListener('mousedown', e => {
  audioInit();
  if (paused) return;
  if (mode === 'fps') {
    if (!looking()) { lock(); return; }
    if (e.button === 0) { P.mdown = true; P.trig = true; }
    if (e.button === 2) {
      P.rmb = true;
      const w = WEAP[P.wpn];
      if (w.setup && !P.setting && P.rel <= 0) { P.setTo = P.set < 0.5; P.setting = true; if (P.setTo) P.setDir = P.yaw; }
    }
    return;
  }
  if (e.button === 0) {
    // with Shift held the command stays armed, so you can click a chain of waypoints (released on Shift-up)
    if (G.pending) { issue(G.pending, e.clientX, e.clientY, e.shiftKey); if (e.shiftKey) G.pendingKeep = true; else { G.pending = null; setHint(); } return; }
    drag = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, add: e.shiftKey };
  } else if (e.button === 2) { G.pending = null; setHint(); issue('rclick', e.clientX, e.clientY, e.shiftKey); }
  else if (e.button === 1) { drag = { pan: true, x: e.clientX, y: e.clientY }; e.preventDefault(); }
});
addEventListener('mousemove', e => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true;
  if (mode === 'fps' && looking() && !paused) {
    // ignore implausible spikes: Chrome sometimes reports a huge jump when pointer lock engages, and without lock the
    // cursor re-entering or a layout change can do the same
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > (document.pointerLockElement ? 250 : 120)) return;
    const sens = 0.0022 * (P.ads > 0.5 ? 0.55 : 1);
    if (P.drive) { P.look = clamp(P.look - e.movementX * sens, -2.7, 2.7); P.pitch = clamp(P.pitch - e.movementY * sens, -0.9, 0.9); return; }
    P.yaw -= e.movementX * sens; P.pitch = clamp(P.pitch - e.movementY * sens, -1.35, 1.35); return;
  }
  if (!drag) return;
  if (drag.pan) { const k = cam.h / innerHeight * 1.2; cam.x -= (e.clientX - drag.x) * k; cam.z -= (e.clientY - drag.y) * k; drag.x = e.clientX; drag.y = e.clientY; return; }
  drag.x1 = e.clientX; drag.y1 = e.clientY;
  const b = $('selbox'), big = Math.abs(drag.x1 - drag.x0) + Math.abs(drag.y1 - drag.y0) > 8;
  b.classList.toggle('hide', !big);
  Object.assign(b.style, { left: Math.min(drag.x0, drag.x1) + 'px', top: Math.min(drag.y0, drag.y1) + 'px', width: Math.abs(drag.x1 - drag.x0) + 'px', height: Math.abs(drag.y1 - drag.y0) + 'px' });
});
document.addEventListener('mouseleave', () => { mouse.in = false; });
addEventListener('mouseup', e => {
  if (mode === 'fps') { if (e.button === 0) P.mdown = false; if (e.button === 2) P.rmb = false; return; }
  if (!drag) return;
  const d = drag; drag = null; $('selbox').classList.add('hide');
  if (d.pan) return;
  if (!d.add) G.sel = [];
  if (Math.abs(d.x1 - d.x0) + Math.abs(d.y1 - d.y0) > 8) {
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    for (const sq of G.squads) if (sq.alive && sq.team === 0 && !sq.player && !G.sel.includes(sq) && aliveMen(sq).some(m => { const p = toScreen(m.x, 1, m.z); return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1; })) G.sel.push(sq);
  } else {
    const m = manAt(d.x0, d.y0, 0);
    if (m && !m.sq.player) { if (G.sel.includes(m.sq) && d.add) G.sel = G.sel.filter(q => q !== m.sq); else if (!G.sel.includes(m.sq)) G.sel.push(m.sq); }
  }
});
gl.addEventListener('wheel', e => { if (mode === 'rts') cam.h = clamp(cam.h * (e.deltaY > 0 ? 1.1 : 0.9), 30, 170); }, { passive: true });
addEventListener('keydown', e => {
  keys[e.code] = true; audioInit();
  if (e.code === 'Tab') { e.preventDefault(); if (!paused && !G.over) mode === 'rts' ? toField() : toCommand(); return; }
  if (paused) { if (e.code === 'Enter' || e.code === 'Space') ovlAction(); return; }
  if (mode === 'rts') {
    if (e.code === 'KeyM' && G.sel.length) { G.pending = 'move'; setHint(); }
    else if (e.code === 'KeyA' && G.sel.length) { G.pending = 'amove'; setHint(); }
    else if (e.code === 'KeyS' && G.sel.length && !e.repeat) cmd('stop');
    else if (e.code === 'KeyR') cmd('retreat');
    else if (e.code === 'KeyF') cmd('reinf');
    else if (e.code === 'Digit1') build('rifle'); else if (e.code === 'Digit2') build('hmg'); else if (e.code === 'Digit3') build('mortar'); else if (e.code === 'Digit4') build('jeep');
    else if (e.code === 'Escape') { G.pending = null; G.sel = []; setHint(); }
    else if (e.code === 'Space' && G.sel.length) { const q = G.sel[0]; cam.x = q.px; cam.z = q.pz + 0; }
  } else {
    if (e.code === 'KeyE' && !P.dead) { if (P.ent === P.officer) { if (nearSquadMan()) joinSquad(); } else leaveSquad(); }
    else if (e.code === 'KeyR' && !P.drive) startReload();
    else if (e.code === 'KeyQ' && !P.drive && P.ent.sq && P.ent.sq.type === 'rifle' && P.rel <= 0) { P.wpn = P.wpn === 'rifle' ? 'smg' : 'rifle'; P.ent.w = P.wpn; setGun(P.ent); toast(WEAP[P.wpn].name); }
    else if (e.code === 'KeyM') P.mapOpen = true;
  }
});
addEventListener('keyup', e => {
  keys[e.code] = false; if (e.code === 'KeyM') P.mapOpen = false;
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && G.pendingKeep) { G.pendingKeep = false; G.pending = null; setHint(); }
});
document.addEventListener('pointerlockerror', () => { noLock = true; });
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && mode === 'fps' && !switching && !G.over && started) showOverlay('pause');
  switching = false; P.mdown = P.rmb = false;
});
function cmd(c) {
  if (c === 'reinf') { let any = false; for (const q of G.sel) while (reinforce(q)) any = true; if (!any) toast('Reinforce: squad must be inside the HQ zone (30 MP per man)'); return; }
  if (c === 'move' || c === 'amove') { if (G.sel.length) { G.pending = c; setHint(); } return; }
  issue(c);
}
function build(type) { if (!queueBuild(0, type) && G.teams[0].mp < TYPES[type].cost) toast('Not enough manpower'); }
document.querySelectorAll('#cmds button').forEach(b => b.onclick = () => cmd(b.dataset.c));
document.querySelectorAll('#build button').forEach(b => b.onclick = () => build(b.dataset.b));
$('field').onclick = toField;
for (const t in TYPES) $('c_' + t).textContent = `${TYPES[t].cost} MP · ${TYPES[t].build}s`;
function setHint() { const h = $('hint'); h.classList.toggle('hide', !G.pending); h.textContent = (G.pending === 'amove' ? 'Attack-move: left-click a spot or an enemy' : 'Move: left-click a spot') + ' · hold Shift to queue waypoints · Esc cancels'; }
$('mini').addEventListener('mousedown', e => { const r = e.target.getBoundingClientRect(); cam.x = (e.clientX - r.left) / r.width * MW - HX; cam.z = (e.clientY - r.top) / r.height * MH - HZ; });
$('mini').addEventListener('contextmenu', e => {
  e.preventDefault(); const r = e.target.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * MW - HX, z = (e.clientY - r.top) / r.height * MH - HZ;
  for (const q of G.sel) order(q, 'move', x, z, null, e.shiftKey); if (G.sel.length) marker(x, z, 0x9cff8a);
});

// ---------- HUD ----------
let toastT = 0;
function toast(t) { const el = $('toast'); el.textContent = t; el.style.opacity = 1; toastT = 2.6; }
const mini = $('mini').getContext('2d'), mapov = $('mapov').getContext('2d');
function drawMapBase(g, W, H, terrOn) {
  g.drawImage(gcv, 0, 0, W, H); if (terrOn) g.drawImage(tcv, 0, 0, W, H);
  const sx = W / MW, sz = H / MH;
  g.fillStyle = '#5b5348'; for (const o of OBS) g.fillRect((o.x0 + HX) * sx, (o.z0 + HZ) * sz, Math.max(1.5, (o.x1 - o.x0) * sx), Math.max(1.5, (o.z1 - o.z0) * sz));
  HQ.forEach((h, t) => { g.strokeStyle = TEAMS[t].css; g.lineWidth = 2; g.beginPath(); g.arc((h.x + HX) * sx, (h.z + HZ) * sz, h.r * sx, 0, TAU); g.stroke(); });
  return { sx, sz };
}
function drawMini() {
  const W = 240, H = 168, { sx, sz } = drawMapBase(mini, W, H, true);
  G.points.forEach(p => { mini.fillStyle = p.own === 0 ? TEAMS[0].css : p.own === 1 ? TEAMS[1].css : '#eee'; mini.beginPath(); mini.arc((p.x + HX) * sx, (p.z + HZ) * sz, p.vp ? 5 : 4, 0, TAU); mini.fill(); mini.strokeStyle = p.vp ? '#ffd24a' : '#222'; mini.lineWidth = 1.5; mini.stroke(); });
  for (const s of G.soldiers) {
    if (!s.alive || s.inactive || (s.team === 1 && !G.vis[0].has(s))) continue;
    mini.fillStyle = s.officer ? '#ffd24a' : s.sq && G.sel.includes(s.sq) ? '#9cff8a' : TEAMS[s.team].css; mini.fillRect((s.x + HX) * sx - 1.5, (s.z + HZ) * sz - 1.5, 3, 3);
  }
  const c = [groundAt(0, 0), groundAt(innerWidth, 0), groundAt(innerWidth, innerHeight), groundAt(0, innerHeight)];
  if (c.every(Boolean)) { mini.strokeStyle = 'rgba(255,255,255,.8)'; mini.lineWidth = 1; mini.beginPath(); c.forEach((p, i) => { const X = (p.x + HX) * sx, Y = (p.z + HZ) * sz; i ? mini.lineTo(X, Y) : mini.moveTo(X, Y); }); mini.closePath(); mini.stroke(); }
}
function drawPaperMap() {
  const W = 700, H = 490, g = mapov, { sx, sz } = drawMapBase(g, W, H, false);
  g.fillStyle = 'rgba(240,225,180,.18)'; g.fillRect(0, 0, W, H);
  g.font = '700 13px "Chakra Petch",sans-serif'; g.textAlign = 'center';
  for (const p of POINTS) { const X = (p.x + HX) * sx, Y = (p.z + HZ) * sz; g.strokeStyle = '#222'; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, CAP_R * sx, 0, TAU); g.stroke(); g.fillStyle = '#1a1a1a'; g.fillText((p.vp ? '★ ' : '') + p.name, X, Y - CAP_R * sx - 4); }
  g.fillText('HQ', (HQ[0].x + HX) * sx, (HQ[0].z + HZ) * sz + 4); g.fillText('ENEMY HQ', (HQ[1].x + HX) * sx, (HQ[1].z + HZ) * sz + 4);
  const X = (P.ent.x + HX) * sx, Y = (P.ent.z + HZ) * sz;
  g.save(); g.translate(X, Y); g.rotate(-P.yaw); g.fillStyle = '#ffd24a'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, 9); g.lineTo(6, -6); g.lineTo(0, -2); g.lineTo(-6, -6); g.closePath(); g.fill(); g.stroke(); g.restore();
  g.fillStyle = '#1a1a1a'; g.textAlign = 'left'; g.fillText('Field map — terrain only. Unit positions are not shown.', 10, H - 10);
}
const hpCol = f => f > 0.6 ? '#7fd16b' : f > 0.3 ? '#e8c14a' : '#e8604a';
function squadStatus(q) {
  const t = [];
  if (q.order.k === 'retreat') t.push('<span class="sup">Retreating</span>');
  else if (q.moving) t.push('Moving'); else if (q.order.k === 'attack') t.push('Attacking');
  if (q.supp > MOVE_SUPP) t.push('<span class="sup">Suppressed</span>');
  if (TYPES[q.type].vehicle) { const v = q.men[0]; if (v && v.alive && v.hp < v.maxhp && G.t - v.lastCombat > REPAIR_AFTER) t.push('<span class="cov">Repairing</span>'); }
  else { const c = cover(q.px, q.pz, q.team); if (c) t.push(`<span class="cov">${COVER_NAME[c]} cover</span>`); }
  if (q.queue.length) t.push(`+${q.queue.length} queued`);
  if (TYPES[q.type].heavy) t.push(q.setupT >= WEAP[TYPES[q.type].heavy].setup ? 'Set up' : q.moving ? '' : 'Setting up…');
  return t.filter(Boolean).join(' ');
}
const htmlCache = {};
function setHTML(id, h) { if (htmlCache[id] !== h) { htmlCache[id] = h; $(id).innerHTML = h; } }
function updateRTSUI() {
  const tm = G.teams[0];
  $('mp').textContent = Math.floor(tm.mp); $('inc').textContent = `+${income(0)}/min`;
  for (let t = 0; t < 2; t++) { const k = Math.max(0, G.teams[t].tickets); $('tk' + t).textContent = Math.ceil(k); $('tb' + t).style.width = k / 3 + '%'; }
  $('sec').textContent = `${owned(0)} / ${POINTS.length}`; $('pop').textContent = `${G.squads.filter(q => q.alive && q.team === 0).length + tm.queue.length} / ${POP}`;
  document.querySelectorAll('#build button').forEach(b => b.disabled = tm.mp < TYPES[b.dataset.b].cost);
  setHTML('queue', tm.queue.map((t, i) => `<div class="q" data-i="${i}" title="Click to cancel (refund)">${TYPES[t].short}${i === 0 ? `<i style="width:${tm.prodT / TYPES[t].build * 100}%"></i>` : ''}</div>`).join('') || '<span style="color:#7d8470;font-size:11px">Queue empty — 1/2/3 to build</span>');
  const my = G.squads.filter(q => q.alive && q.team === 0);
  setHTML('cards', my.length ? my.map(q => {
    const men = aliveMen(q), hp = men.reduce((a, m) => a + m.hp / m.maxhp, 0) / TYPES[q.type].men, sel = G.sel.includes(q);
    return `<div class="card" data-id="${q.id}" style="${sel ? 'border-color:#9cff8a;background:#2b3526' : ''}${q.player ? ';opacity:.6' : ''}"><div class="n">${TYPES[q.type].name} <span style="color:#9aa286">${men.length}/${TYPES[q.type].men}</span></div><div class="hb"><i style="width:${hp * 100}%;background:${hpCol(hp)}"></i></div><div class="st">${q.player ? 'Led by your officer' : squadStatus(q)}</div></div>`;
  }).join('') : '<div style="color:#7d8470;padding:6px">No squads in the field. Build one at HQ →</div>');
  const any = G.sel.length > 0;
  document.querySelectorAll('#cmds button').forEach(b => b.disabled = !any || (b.dataset.c === 'reinf' && !G.sel.some(q => inHQ(q.px, q.pz, 0) && aliveMen(q).length < TYPES[q.type].men)));
  $('field').disabled = P.dead || !P.officer.alive;
}
$('queue').addEventListener('mousedown', e => { const q = e.target.closest('.q'); if (!q) return; const i = +q.dataset.i, tm = G.teams[0]; tm.mp += TYPES[tm.queue[i]].cost; tm.queue.splice(i, 1); if (i === 0) tm.prodT = 0; });
$('cards').addEventListener('mousedown', e => {
  const c = e.target.closest('.card'); if (!c) return; const q = G.squads.find(s => s.id === +c.dataset.id); if (!q || q.player) return;
  if (e.shiftKey) { if (!G.sel.includes(q)) G.sel.push(q); }
  else if (G.sel.length === 1 && G.sel[0] === q) { cam.x = q.px; cam.z = q.pz; } // second click centres the camera
  else G.sel = [q];
});
function updateFPSUI() {
  const e = P.ent, w = WEAP[P.wpn], sq = e.sq;
  $('dead').classList.toggle('hide', !P.dead);
  if (P.dead) { $('dead').innerHTML = `You were killed<br><small style="font-size:15px;color:#ddd">New officer arrives at HQ in ${Math.ceil(P.respawn)}…</small>`; }
  const nm = sq ? aliveMen(sq).length : 0;
  $('role').textContent = P.drive ? 'Jeep · you drive, the gunner shoots' : sq ? `${TYPES[sq.type].name} · ${nm} ${nm === 1 ? 'man' : 'men'}` : 'Officer (no squad)';
  const f = Math.max(0, e.hp / e.maxhp); $('hp').style.width = f * 100 + '%'; $('hp').style.background = hpCol(f);
  const tags = []; const c = P.drive ? null : cover(e.x, e.z, 0); if (c) tags.push(c === 'grass' ? 'In tall grass — harder to hit' : c === 'wall' ? 'Behind a wall — harder to hit' : 'Beside the jeep — harder to hit');
  if (P.drive && e.hp < e.maxhp && G.t - e.lastCombat > REPAIR_AFTER) tags.push('Repairing');
  if (sq && sq.supp > MOVE_SUPP) tags.push('SUPPRESSED'); if (inHQ(e.x, e.z, 0)) tags.push('In HQ zone');
  $('tags').textContent = tags.join(' · ');
  $('wname').textContent = P.drive ? 'Jeep — driving' : w.name;
  $('ammo').textContent = P.drive ? `${Math.round(Math.abs(P.vel) * 3.6)} km/h` : P.rel > 0 ? 'Reloading…' : `${P.ammo[P.wpn]} / ${w.mag}`;
  $('wsub').textContent = P.drive ? 'W/S throttle · A/D steer · Space brake · mouse looks around · the gunner fires on his own' : P.wpn === 'mortar' ? (P.set >= 1 ? `Range ${Math.round(mortarAim().r)} m — look up/down to adjust` : P.setting ? 'Setting up…' : 'Right-click to set up') :
    P.wpn === 'hmg' ? (P.set >= 1 ? 'Set up — right-click to pack up' : P.setting ? (P.setTo ? 'Setting up…' : 'Packing up…') : 'Right-click to set up') :
    P.wpn === 'rifle' || P.wpn === 'smg' ? 'Q: switch rifle / SMG' : '';
  let pr = '';
  if (!P.dead) {
    if (e === P.officer) { const n = nearSquadMan(); if (n) pr = n.vehicle ? 'E — drive the Jeep' : `E — join ${TYPES[n.sq.type].name}`; }
    else pr = P.drive ? 'E — get out' : 'E — leave squad';
    if (inHQ(e.x, e.z, 0)) pr = (pr ? pr + '   ·   ' : '') + 'Tab — take command';
  }
  $('prompt').classList.toggle('hide', !pr); $('prompt').textContent = pr;
  $('vign').style.opacity = P.flash * 0.8; $('supv').style.opacity = sq && sq.supp > MOVE_SUPP ? 0.6 : 0;
  $('hitm').style.opacity = P.hitm > 0 ? 1 : 0;
  $('cross').style.opacity = P.drive ? 0 : P.wpn === 'mortar' || P.ads > 0.6 && P.wpn === 'rifle' ? 0.25 : 1;
  $('mapov').classList.toggle('hide', !P.mapOpen); if (P.mapOpen) drawPaperMap();
}

// ---------- overlays ----------
let ovlKind = 'title';
function showOverlay(kind) {
  ovlKind = kind; paused = true; $('ovl').classList.remove('hide'); document.body.classList.remove('playing');
  const b = $('ovlbox');
  if (kind === 'title') b.innerHTML = `<h1>SQUAD COMMAND</h1><p>Prototype of a co-op RTS / shooter. You are the commander <i>and</i> an officer on the ground — later these will be different players.</p>
    <p>Hold more of the three ★ victory points than the enemy to drain its tickets. Holding sectors raises your manpower income.</p>
    <div class="cols"><div><h3>COMMAND (top-down)</h3>
    <kbd>1</kbd>–<kbd>4</kbd> build Riflemen / HMG / Mortar / Jeep<br>Left-click / drag: select squads<br>Right-click: move (on an enemy: attack it)<br><kbd>Shift</kbd> + any order: queue it as the next waypoint<br>
    <kbd>M</kbd> move · <kbd>A</kbd> attack-move · <kbd>S</kbd> stop · <kbd>R</kbd> retreat · <kbd>F</kbd> reinforce at HQ<br>WASD / edges / middle-drag pan · wheel zoom<br><kbd>Tab</kbd> go down to the field as your officer</div>
    <div><h3>FIELD (first person)</h3>WASD move · Shift sprint · mouse look · click fire<br>Right-click: aim, or set up the HMG / mortar<br><kbd>E</kbd> near one of your squads: join it and take its weapon — <kbd>E</kbd> again to leave<br><kbd>E</kbd> at a Jeep: drive it (W/S, A/D, Space brakes) while its gunner shoots<br>
    <kbd>Q</kbd> rifle ↔ SMG (riflemen) · <kbd>R</kbd> reload · hold <kbd>M</kbd> paper map<br>No minimap, no radar. To command again, walk back into the HQ ring and press <kbd>Tab</kbd>.</div></div>
    <p style="margin-top:10px">Tall grass, low walls and a friendly Jeep give cover. The Jeep can't capture points but repairs itself after a while out of combat. Squads keep their last orders while you are in the field.</p>
    <button class="go">Start (Enter)</button>`;
  else if (kind === 'pause') b.innerHTML = `<h1>PAUSED</h1><p>Mouse released. Click to return to the field.</p><button class="go">Resume (Enter)</button>`;
  else b.innerHTML = `<h1>${G.over === 'win' ? 'VICTORY' : 'DEFEAT'}</h1><p>${G.over === 'win' ? 'The enemy has run out of tickets.' : 'Your side has run out of tickets.'} Time: ${Math.floor(G.t / 60)}:${String(Math.floor(G.t % 60)).padStart(2, '0')}</p><button class="go">Play again (Enter)</button>`;
  b.querySelector('.go').onclick = ovlAction;
}
function ovlAction() {
  if (ovlKind === 'over') { newGame(); }
  $('ovl').classList.add('hide'); paused = false; started = true; document.body.classList.add('playing');
  if (mode === 'fps') lock();
}
function gameOver(win) { G.over = win ? 'win' : 'lose'; if (document.pointerLockElement) { switching = true; document.exitPointerLock(); } setMode('rts', true); showOverlay('over'); }

// ---------- per-frame visuals ----------
function syncMeshes(dt) {
  for (const s of G.soldiers) {
    const m = s.mesh;
    if (!s.alive && !s.vehicle) { const k = Math.min(1, s.deadT / 0.35), e = k * k; m.rotation.x = s.fallDir * Math.PI / 2 * e; m.position.y = 0.2 * e; if (s.legs) s.legs[0].rotation.x = s.legs[1].rotation.x = 0; }
    if (!s.alive) { s.deadT += dt; if (s.deadT > 20) { unitsG.remove(m); unitsG.remove(s.ring); s.gone = true; } else m.visible = mode === 'fps' || s.team === 0 || G.vis[0].has(s); continue; }
    m.position.set(s.x, 0, s.z); m.rotation.y = s.yaw; m.scale.setScalar(mode === 'rts' ? (s.vehicle ? 1.25 : 1.5) : 1); // bigger figures from the command view
    m.visible = !s.inactive && !(s.isPlayer && mode === 'fps' && !s.vehicle) && (mode === 'fps' || s.team === 0 || G.vis[0].has(s));
    if (s.vehicle) { s.turret.rotation.y = wrapA(s.tyaw - s.yaw); s.driver.visible = !(s.isPlayer && mode === 'fps'); }
    if (s.legs) { if (s.moving) s.anim = (s.anim || 0) + dt * 9; const a = s.moving ? Math.sin(s.anim) * 0.55 : 0; s.legs[0].rotation.x = a; s.legs[1].rotation.x = -a; }
    s.ring.visible = mode === 'rts' && (!!s.sq && G.sel.includes(s.sq) || s.officer);
    if (s.ring.visible) { s.ring.position.set(s.x, 0.08, s.z); s.ring.scale.setScalar(s.officer ? 1.6 : s.vehicle ? 3.2 : 1); }
    if (s.tripod) { const up = s.isPlayer ? P.set >= 1 : s.sq && s.sq.setupT >= WEAP.hmg.setup; s.tripod.visible = up; s.gunG.children[0].visible = !up; }
    if (s.tube) { const up = s.isPlayer ? P.set >= 1 : s.sq && s.sq.setupT >= WEAP.mortar.setup; s.tube.position.set(0, up ? 0.45 : 1.25, up ? 0.8 : -0.4); s.tube.rotation.x = up ? 0.5 : 0.2; }
  }
  G.soldiers = G.soldiers.filter(s => !s.gone);
  // tracers
  let n = 0;
  for (const t of tracers) {
    t.life -= dt; if (t.life <= 0 || (mode === 'rts' && !t.vis)) continue;
    trPos.set(t.a, n * 6); trPos.set(t.b, n * 6 + 3); trCol.set(t.c, n * 6); trCol.set(t.c, n * 6 + 3); n++;
  }
  tracers = tracers.filter(t => t.life > 0);
  trGeo.setDrawRange(0, n * 2); trGeo.attributes.position.needsUpdate = true; trGeo.attributes.color.needsUpdate = true;
  booms = booms.filter(b => { b.life -= dt; const mx = b.max || 0.6, k = 1 - b.life / mx; b.m.scale.setScalar((1 + k * 4) * (b.k || 1)); b.m.material.opacity = b.life / mx; if (b.life <= 0) scene.remove(b.m); return b.life > 0; });
  smokes = smokes.filter(sm => { sm.life -= dt; const u = 1 - sm.life / sm.max; sm.m.position.y += sm.vy * dt; sm.m.scale.setScalar(sm.k * (0.8 + u * 2.6)); sm.m.material.opacity = 0.55 * Math.max(0, sm.life / sm.max); if (sm.life <= 0) scene.remove(sm.m); return sm.life > 0; });
  for (const f of flashes) if (f.visible) { f.userData.life -= dt; if (f.userData.life <= 0 || (mode === 'rts' && !f.userData.vis)) f.visible = false; }
  drawWaypoints();
  WIND.value += dt; waveCloth(WIND.value); updateFires(dt);
  debris = debris.filter(d => { d.life -= dt; d.vy -= 18 * dt; d.m.position.x += d.vx * dt; d.m.position.z += d.vz * dt; d.m.position.y = Math.max(0.05, d.m.position.y + d.vy * dt);
    if (d.m.position.y <= 0.05) { d.vx *= 0.7; d.vz *= 0.7; d.vy = Math.abs(d.vy) * 0.25; } d.m.rotation.x += d.spin * dt; d.m.rotation.y += d.spin * 0.7 * dt; if (d.life <= 0) scene.remove(d.m); return d.life > 0; });
  for (const c of clouds) { c.visible = mode === 'fps'; c.position.x += dt * 2.5; if (c.position.x > 280) c.position.x = -280; }
  for (const d of dusts) if (d.visible) { const u = d.userData; u.life -= dt; const k = 1 - u.life / u.max; d.scale.setScalar(u.k * (0.5 + k * 2)); d.material.opacity = 0.8 * (1 - k); d.position.y += dt * 0.6; if (u.life <= 0) d.visible = false; }
  markers = markers.filter(m => { m.life -= dt; m.m.material.opacity = m.life; m.m.visible = mode === 'rts'; if (m.life <= 0) scene.remove(m.m); return m.life > 0; });
  // capture flags + labels
  G.points.forEach((p, i) => {
    const v = pointVis[i]; v.flagM.color.setHex(p.own === 0 ? TEAMS[0].hex : p.own === 1 ? TEAMS[1].hex : 0xeeeeee);
    if (mode === 'rts') {
      const s = toScreen(p.x, p.vp ? 8.5 : 6.5, p.z), col = p.own === 0 ? TEAMS[0].css : p.own === 1 ? TEAMS[1].css : '#eee';
      v.lbl.style.display = s.ok ? '' : 'none'; v.lbl.style.left = s.x + 'px'; v.lbl.style.top = s.y + 'px';
      const pc = Math.abs(p.prog), bc = p.prog > 0 ? TEAMS[0].css : TEAMS[1].css;
      v.lbl.innerHTML = `<span style="color:${col}">${p.vp ? '★ ' : ''}${p.name}${p.contested ? ' ⚔' : ''}</span><div class="pb"><i style="width:${pc}%;background:${bc}"></i></div>`;
    }
  });
}
function drawWaypoints() {
  let n = 0, nd = 0;
  const seg = (a, b, c) => { if (n >= WP_MAX) return; wpPos.set([a.x, 0.3, a.z, b.x, 0.3, b.z], n * 6); wpCol.set([...c, ...c], n * 6); n++; };
  const dot = (p, c) => { if (nd >= WP_MAX) return; dotPos.set([p.x, 0.3, p.z], nd * 3); dotCol.set(c, nd * 3); nd++; };
  if (mode === 'rts') for (const sq of G.sel) {
    if (!sq.alive || sq.player) continue;
    let cur = { x: sq.px, z: sq.pz };
    const leg = (pts, k) => { const c = WP_COL[k] || WP_COL.move; for (const p of pts) { seg(cur, p, c); cur = p; } if (pts.length) dot(cur, c); };
    const o = sq.order;
    if (o.k === 'attack') { if (o.sq && o.sq.alive) leg([{ x: o.sq.px, z: o.sq.pz }], 'attack'); }
    else if (o.k !== 'idle') leg(sq.path, o.k);
    for (const q of sq.queue) leg([q.k === 'attack' ? (q.sq && q.sq.alive ? { x: q.sq.px, z: q.sq.pz } : cur) : { x: q.x, z: q.z }], q.k);
  }
  wpGeo.setDrawRange(0, n * 2); wpGeo.attributes.position.needsUpdate = wpGeo.attributes.color.needsUpdate = true;
  dotGeo.setDrawRange(0, nd); dotGeo.attributes.position.needsUpdate = dotGeo.attributes.color.needsUpdate = true;
}
function updateShells(dt) {
  shells = shells.filter(s => {
    s.t += dt; const u = Math.min(1, s.t / s.T);
    s.mesh.position.set(lerp(s.x0, s.x1, u), 1 + 4 * s.apex * u * (1 - u), lerp(s.z0, s.z1, u));
    s.mesh.visible = mode === 'fps' || s.team === 0 || u > 0.7;
    if (u >= 1) { scene.remove(s.mesh); explode(s.x1, s.z1, s.team, s.src); return false; }
    return true;
  });
}
function updateRTSCam(dt) {
  const sp = cam.h * 0.9 * dt;
  let dx = 0, dz = 0;
  if (keys.KeyW || keys.ArrowUp) dz -= 1; if (keys.KeyS && !G.sel.length || keys.ArrowDown) dz += 1;
  if (keys.KeyA && !G.pending && !G.sel.length || keys.ArrowLeft) dx -= 1; if (keys.KeyD || keys.ArrowRight) dx += 1;
  if (mouse.in && !drag && !paused) { if (mouse.x < 6) dx -= 1; if (mouse.x > innerWidth - 6) dx += 1; if (mouse.y < 6) dz -= 1; if (mouse.y > innerHeight - 6) dz += 1; }
  cam.x = clamp(cam.x + dx * sp, -HX, HX); cam.z = clamp(cam.z + dz * sp, -HZ - 20, HZ);
  rtsCam.position.set(cam.x, cam.h, cam.z + cam.h * 0.62); rtsCam.lookAt(cam.x, 0, cam.z);
}

// ---------- main loop ----------
function step(dt) {
  G.t += dt;
  if (P.officerDown != null && !P.officer.alive && !P.dead) { P.officerDown -= dt; if (P.officerDown <= 0) { P.officerDown = null; respawnOfficer(); } }
  VEH = G.soldiers.filter(s => s.vehicle && s.alive && !s.inactive);
  for (const v of VEH) if (v.hp < v.maxhp && G.t - v.lastCombat > REPAIR_AFTER) v.hp = Math.min(v.maxhp, v.hp + REPAIR_RATE * dt); // jeeps patch themselves up out of combat
  G.visT -= dt; if (G.visT <= 0) { G.visT = 0.25; computeVis(); }
  for (const sq of G.squads) if (sq.alive) updateSquad(sq, dt);
  G.squads = G.squads.filter(q => q.alive);
  updateSoldierAI(P.officer, dt);
  for (const s of G.soldiers) if (s.sq) updateSoldierAI(s, dt);
  if (inHQ(P.officer.x, P.officer.z, 0) && P.officer.alive) P.officer.hp = Math.min(P.officer.maxhp, P.officer.hp + 10 * dt);
  updateShells(dt);
  updatePoints(dt);
  updateEconomy(dt);
  G.teams[1].aiT -= dt; if (G.teams[1].aiT <= 0) { G.teams[1].aiT = 1.5; aiBrain(); }
  if (mode === 'fps') updateFPS(dt);
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); rtsCam.aspect = fpsCam.aspect = innerWidth / innerHeight; rtsCam.updateProjectionMatrix(); fpsCam.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!paused) { let r = dt; while (r > 1e-6) { const h = Math.min(r, 1 / 60); step(h); r -= h; } }
  if (mode === 'rts') updateRTSCam(dt);
  syncMeshes(paused ? 0 : dt); updateVM(dt);
  toastT -= dt; if (toastT <= 0) $('toast').style.opacity = 0;
  G.uiT -= dt;
  if (G.uiT <= 0) { G.uiT = 0.15; if (mode === 'rts') { updateRTSUI(); drawMini(); } }
  if (mode === 'fps') updateFPSUI();
  renderer.render(scene, mode === 'fps' ? fpsCam : rtsCam);
  requestAnimationFrame(frame);
}
newGame(); showOverlay('title');
// test / console hook (used by .claude/skills/squad-command/smoke-test.js; nothing in the game reads it)
window.__sc = { get G() { return G; }, P, step, order, queueBuild, joinSquad, leaveSquad, toField, toCommand, setMode, findPath, ovlAction,
  get mode() { return mode; }, spawnSquad, fpsCam, playerFire, issue, build, get VEH() { return VEH; }, newGame, reinforce, damage, kill,
  keys, cover, clearPath, los, inHQ, aliveMen, income, TYPES, WEAP, OBS, POINTS, HQ, CONST: { SIGHT, CAP_R, POP, MOVE_SUPP, JEEP_COVER, REPAIR_AFTER, REPAIR_RATE, AI_BONUS } };
requestAnimationFrame(frame);
})();
