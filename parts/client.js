/* ================= CLIENT: drawing, sound, controls, menus, co-op ================= */
(() => {
'use strict';
const { TS, MW, MH, STATIONS, ROOMS, I, grid, roomAt, SYS_NAME, TOOL_NAME, TOOL_AT } = SIM;
const $ = id => document.getElementById(id);
const RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const GAME_VER = '0.016'; // versions count in hundredths: 1.0 was v0.01, 1.1 was v0.011
// how big to draw everything for the screen they play on: ui scales words and panels, z zooms the ship
const SCR = { phone: { ui: 1, z: 1 }, pc: { ui: 1.3, z: 1.25 }, tv: { ui: 1.75, z: 1.6 } };
const scr = () => SCR[PREFS.screen] || (typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches ? SCR.phone : SCR.pc);
let INK = 'key'; // what the player touched last: key, touch or pad (a controller). Prompts name its buttons.

/* ---------------- settings that live outside a run ---------------- */
const PREFS_K = 'sinking-ship-prefs', BEST_K = 'sinking-ship-best', NAME_K = 'sinking-ship-name', ROOM_K = 'sinking-ship-room';
const PREFS = Object.assign({ vol: 90, mus: true, tmus: true, klax: true, bg: false, res: 'high', fps: 60, ui: 1, shake: true, cam: 'auto', touch: 'auto', arrows: true, crt: true, flash: true, outline: true, names: true, mini: true, rumble: true },
  (() => { try { return JSON.parse(localStorage.getItem(PREFS_K) || '{}') || {}; } catch (e) { return {}; } })());
const prefsSave = () => { try { localStorage.setItem(PREFS_K, JSON.stringify(PREFS)); } catch (e) {} };
let BEST = (() => { try { return JSON.parse(localStorage.getItem(BEST_K) || '[]') || []; } catch (e) { return []; } })();
const bestSave = () => { try { localStorage.setItem(BEST_K, JSON.stringify(BEST)); } catch (e) {} };
const fmtT = t => { t = Math.max(0, Math.floor(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/* ---------------- canvas ---------------- */
const cv = $('scene'), ctx = cv.getContext('2d');
const buf = document.createElement('canvas'), B = buf.getContext('2d');
let CW = 800, CH = 600, DPR = 1, P = 2, BW = 400, BH = 300, camX = MW * TS / 2, camY = MH * TS / 2, follow = false, shakeT = 0;
function resize(){
  CW = innerWidth; CH = innerHeight;
  const dp = window.devicePixelRatio || 1;
  DPR = PREFS.res === 'high' ? Math.min(2, dp) : PREFS.res === 'med' ? 1 : .75;
  cv.width = Math.round(CW * DPR); cv.height = Math.round(CH * DPR);
  const usableH = CH - 110, fitP = Math.min(CW / (MW * TS + 24), usableH / (MH * TS - 30));
  // follow the player close up by default; the whole ship only on a big screen or when asked
  const z = scr().z;
  follow = PREFS.cam === 'follow' || (PREFS.cam === 'auto' && (fitP < 1.7 || PREFS.screen === 'pc' || PREFS.screen === 'tv'));
  if (follow){ let p = Math.min(CW / (26 * TS), CH / (15 * TS)) * z; p = Math.max(1.5, Math.min(4 * z, p)); if (p >= 2) p = Math.floor(p * 2) / 2; P = p; } else P = fitP;
  BW = Math.ceil(CW / P); BH = Math.ceil(CH / P);
  buf.width = BW; buf.height = BH;
  touchShow();
}
addEventListener('resize', () => setTimeout(resize, 30));

/* ---------------- pixel helpers ---------------- */
let X = B;
const R = (x, y, w, h, c) => { X.fillStyle = c; X.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
function disc(cx, cy, r, c){ X.fillStyle = c; for (let y = -r; y <= r; y++){ const w = Math.floor(Math.sqrt(Math.max(0, r * r - y * y + r * .8))); X.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); } }
function ell(cx, cy, rx, ry, c){ X.fillStyle = c; for (let y = -ry; y <= ry; y++){ const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / ((ry + .5) * (ry + .5))))); X.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); } }
function ring(cx, cy, r, c){ X.fillStyle = c; const n = Math.max(24, Math.round(r * 7)); for (let a = 0; a < n; a++){ const t = a / n * Math.PI * 2; X.fillRect(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r), 1, 1); } }
function line(x0, y0, x1, y1, c, w){ X.fillStyle = c; w = w || 1; const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))); for (let i = 0; i <= n; i++){ X.fillRect(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), w, w); } }
const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; const f = v => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))); return `rgb(${f(r)},${f(g)},${f(b)})`; };
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// a soft pool of light, drawn in steps so it stays pixel-y
function pool(ctx2, cx, cy, r, col, a){ const old = X; X = ctx2; for (let k = 4; k >= 1; k--){ X.globalAlpha = a * (5 - k) / 4 * .5; disc(cx, cy, Math.round(r * k / 4), col); } X.globalAlpha = 1; X = old; }

/* ---------------- the Gull: a rusty cargo hauler the crew made homey. Drawn once. ---------------- */
// paint
const PAL = {
  hull: '#4c6660', hullD: '#2c3d3c', hullL: '#79968b', rust: '#8a4a2a', rustL: '#b8693a', rustD: '#5a2e1c',
  cap: '#5c524a', capL: '#7d7064', capD: '#3a332e', face: '#3e3530', faceD: '#2a2320', faceL: '#55493f',
  copper: '#b06a3c', copperL: '#e09a5c', copperD: '#6e3c22', greenPipe: '#4d7050', greenPipeL: '#7aa070',
  hazY: '#e8b23a', hazK: '#1e1a18', lamp: '#ffd48a', lampL: '#fff4c8',
};
const FLOOR = { engine: ['plate', '#4a423c'], reactor: ['plate', '#454740'], tools: ['plate', '#4a4542'], shield: ['plate', '#42464c'], o2: ['soil', '#3e4a3a'], cargo: ['cargo', '#4f4a3c'], med: ['wood', '#6e4a30'], bridge: ['wood', '#664530'], hall: ['grate', '#2a2624'] };
const shipC = document.createElement('canvas'); shipC.width = MW * TS; shipC.height = MH * TS;
const darkC = document.createElement('canvas'); darkC.width = shipC.width; darkC.height = shipC.height;
const warmC = document.createElement('canvas'); warmC.width = shipC.width; warmC.height = shipC.height;
const LAMPS = [], BULBS = [], STACKS = [];
const fl = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && grid[I(x, y)] === 1;
const wl = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && grid[I(x, y)] === 2;
const sp = (x, y) => x < 0 || y < 0 || x >= MW || y >= MH || grid[I(x, y)] === 0;
const isDoor = (x, y) => SIM.DOORS.some(([dx, dy]) => dx === x && dy === y);
const rivet = (x, y) => { R(x, y, 1, 1, '#9a8c7c'); R(x + 1, y + 1, 1, 1, 'rgba(0,0,0,.45)'); };

function floorTile(x, y, px, py){
  const rid = roomAt[I(x, y)] || 'hall', [kind, base] = FLOOR[rid] || FLOOR.hall, h = hash(x, y);
  if (kind === 'plate' || kind === 'cargo'){
    R(px, py, TS, TS, base);
    // tread plate: little raised dashes
    for (let j = 2; j < TS - 1; j += 4) for (let i = 2 + (j % 8 ? 2 : 0); i < TS - 2; i += 4){ R(px + i, py + j, 2, 1, shade(base, .14)); R(px + i, py + j + 1, 2, 1, shade(base, -.22)); }
    R(px, py, TS, 1, shade(base, .12)); R(px, py, 1, TS, shade(base, .08)); R(px, py + TS - 1, TS, 1, shade(base, -.45)); R(px + TS - 1, py, 1, TS, shade(base, -.4));
    rivet(px + 2, py + 2); rivet(px + TS - 4, py + 2); rivet(px + 2, py + TS - 4); rivet(px + TS - 4, py + TS - 4);
    if (h < .3){ X.globalAlpha = .35; ell(px + 6 + h * 30, py + 8 + hash(y, x) * 8, 4, 2, '#1a1410'); X.globalAlpha = 1; } // grime
    if (h > .86){ R(px + 5, py + 14, 6, 1, PAL.rust); R(px + 7, py + 15, 3, 1, PAL.rustD); }
    if (kind === 'cargo'){ // painted lanes
      const rr = ROOMS.find(o => o.id === 'cargo');
      if (y === rr.y || y === rr.y + rr.h - 1) for (let i = 0; i < TS; i += 6) R(px + i, py + (y === rr.y ? 1 : TS - 4), 3, 3, ((i / 6 + x) % 2) ? PAL.hazY : PAL.hazK);
      if (x === 27 && y > rr.y && y < rr.y + rr.h - 1) R(px + 10, py, 3, TS, 'rgba(232,178,58,.55)');
    }
  } else if (kind === 'wood'){
    R(px, py, TS, TS, base);
    for (let k = 0; k < 4; k++){ const pyk = py + k * 6, tone = hash(x * 4 + k, y) ; const c = tone < .33 ? shade(base, .1) : tone < .66 ? base : shade(base, -.12);
      R(px, pyk, TS, 6, c); R(px, pyk, TS, 1, shade(c, .16)); R(px, pyk + 5, TS, 1, shade(c, -.4));
      const seam = Math.floor(hash(y * 4 + k, x) * 16) + 4; if ((x + k) % 2) { R(px + seam, pyk, 1, 6, shade(c, -.45)); R(px + seam + 2, pyk + 3, 1, 1, '#2a1a10'); }
      if (tone > .8) R(px + 4 + k * 3, pyk + 2, 3, 1, shade(c, -.25)); }
  } else if (kind === 'soil'){ // the greenhouse: planked walkways over damp soil beds
    R(px, py, TS, TS, '#3a2e24');
    for (let k = 0; k < 10; k++){ const a = hash(x * 10 + k, y), b = hash(y * 10 + k, x); R(px + a * 22, py + b * 22, 2, 1, a < .5 ? '#4a3a2c' : '#2a2018'); }
    R(px + 2, py, TS - 4, TS, '#5a4a36'); for (let j = 0; j < TS; j += 4){ R(px + 2, py + j, TS - 4, 1, '#6e5c42'); R(px + 2, py + j + 3, TS - 4, 1, '#3e3226'); }
    if (h < .4){ R(px, py + 6, 2, 3, '#5f8a3a'); R(px + TS - 2, py + 15, 2, 3, '#4e7a30'); }
  } else { // the corridor: grating over the ship's pipes
    R(px, py, TS, TS, '#16120f');
    const r = ROOMS.find(o => o.id === 'hall');
    if (y === r.y){ R(px, py + 9, TS, 6, PAL.copperD); R(px, py + 10, TS, 3, PAL.copper); R(px, py + 10, TS, 1, PAL.copperL); if (x % 5 === 0) R(px + 10, py + 8, 3, 8, '#7a6a5a'); }
    else { R(px, py + 7, TS, 7, '#2e4430'); R(px, py + 8, TS, 4, PAL.greenPipe); R(px, py + 8, TS, 1, PAL.greenPipeL); R(px, py + 17, TS, 3, '#3a3a40'); }
    for (let j = 0; j < TS; j += 4) R(px, py + j, TS, 2, '#5a5048');
    for (let i = 0; i < TS; i += 8) R(px + i, py, 2, TS, '#4a4038');
    R(px, py, TS, 1, '#6e6256');
  }
}
function wallTile(x, y, px, py){
  const outer = [[0, -1], [0, 1], [-1, 0], [1, 0]].some(([a, b]) => sp(x + a, y + b));
  const h = hash(x, y);
  // the cap: painted steel plates, teal outside, warm grey inside
  const base = outer ? PAL.hull : PAL.cap, L = outer ? PAL.hullL : PAL.capL, D = outer ? PAL.hullD : PAL.capD;
  R(px, py, TS, TS, base);
  R(px, py, TS, 1, L); R(px, py, 1, TS, shade(base, .1)); R(px, py + TS - 1, TS, 1, D); R(px + TS - 1, py, 1, TS, D);
  if (x % 2 === 0) R(px + TS - 1, py + 2, 1, TS - 4, shade(base, -.25));
  rivet(px + 3, py + 3); rivet(px + TS - 5, py + 3);
  if (outer){
    if (h < .35){ R(px + 6, py + 6, 5, 3, PAL.rust); R(px + 7, py + 9, 2, 5, PAL.rustD); R(px + 7, py + 6, 2, 1, PAL.rustL); }
    if (sp(x, y - 1)) R(px, py, TS, 2, '#a4bcb0');
    if (sp(x, y + 1)) R(px, py + TS - 3, TS, 3, '#1c2626');
    if (sp(x - 1, y)) R(px, py, 2, TS, '#94ae a2'.replace(' ', ''));
    if (sp(x + 1, y)) R(px + TS - 2, py, 2, TS, '#1c2626');
  } else if (h < .2) R(px + 8, py + 10, 6, 1, shade(base, -.3));
  // the face you see when a room is below
  if (fl(x, y + 1) && !isDoor(x, y + 1)){
    const fy = py + 10, fh = TS - 10;
    R(px, fy, TS, fh, PAL.face); R(px, fy, TS, 1, PAL.faceL); R(px, py + TS - 2, TS, 2, PAL.faceD);
    // pipes along the wall
    R(px, fy + 3, TS, 3, PAL.copperD); R(px, fy + 3, TS, 2, PAL.copper); R(px, fy + 3, TS, 1, PAL.copperL);
    if (x % 3 === 0) R(px + 4, fy + 2, 3, 5, '#8a7a68');
    R(px, fy + 8, TS, 2, '#2e3a2e'); R(px, fy + 8, TS, 1, PAL.greenPipe);
    const rid = roomAt[I(x, y + 1)];
    if (rid && rid !== 'hall' && h > .82){ disc(px + 12, fy + 6, 3, '#d8cfbe'); ring(px + 12, fy + 6, 3, '#2a2420'); R(px + 12, fy + 4, 1, 2, '#c0392b'); } // gauge
    if ((x * 7 + y) % 5 === 0 || (rid === 'hall' && x % 6 === 0)){ // a lamp
      R(px + 10, fy + 1, 5, 2, '#2a2420'); R(px + 10, fy + 3, 5, 3, PAL.lamp); R(px + 11, fy + 3, 2, 1, PAL.lampL);
      LAMPS.push([px + 12, py + TS + 14, rid === 'hall' ? 44 : 58]);
    }
  }
  // a wall with a room to the side gets a little shadow
  if (fl(x + 1, y) && !fl(x, y + 1)) R(px + TS - 3, py, 3, TS, shade(base, -.35));
}
function doorTile(x, y, px, py){
  floorTile(x, y, px, py);
  // a bulkhead hatch, slid open
  R(px, py, 3, TS, '#3a3430'); R(px + TS - 3, py, 3, TS, '#3a3430');
  for (let i = 0; i < TS; i += 4){ R(px + 3, py + i, TS - 6, 2, ((i / 4) % 2) ? PAL.hazY : PAL.hazK); }
  R(px + 3, py + 4, TS - 6, TS - 8, '#26201c'); R(px + 3, py + 4, TS - 6, 1, '#4a4038');
  for (let i = 6; i < TS - 6; i += 3) R(px + 5, py + i, TS - 10, 1, '#3a322c');
}
function container(x, y, w, h, col, label, n){
  const px = x * TS, py = y * TS, W = w * TS - 4, H = h * TS - 6;
  R(px + 2, py + 4, W, H, shade(col, -.2));
  R(px + 2, py + 4, W, 3, shade(col, .25));
  for (let i = 6; i < W - 4; i += 4){ R(px + 2 + i, py + 7, 1, H - 9, shade(col, -.38)); R(px + 3 + i, py + 7, 1, H - 9, shade(col, .1)); }
  for (const [cx, cy] of [[0, 0], [W - 4, 0], [0, H - 4], [W - 4, H - 4]]) R(px + 2 + cx, py + 4 + cy, 4, 4, '#2a2622');
  R(px + 2, py + 4 + H - 1, W, 1, '#1a1614');
  for (let k = 0; k < 3; k++){ const a = hash(x * 3 + k, n); R(px + 8 + a * (W - 16), py + 10 + hash(n, k) * (H - 16), 3 + (k % 2) * 2, 2, PAL.rust); }
  X.save(); X.font = '8px Silkscreen, monospace'; X.textBaseline = 'middle'; X.fillStyle = 'rgba(240,230,210,.75)'; X.fillText(label, px + 9, py + 4 + H / 2 + .5); X.restore();
}
function stack(x, y){ // an exhaust stack poking out of the hull
  const px = x * TS + TS / 2, py = y * TS + TS / 2;
  ell(px + 2, py + 4, 10, 5, 'rgba(0,0,0,.35)');
  disc(px, py, 10, '#3a3430'); disc(px, py, 9, '#5c4a3e'); ring(px, py, 9, '#7a6656'); disc(px, py, 6, '#140f0c'); ring(px, py, 6, '#2a201a');
  R(px - 9, py - 1, 18, 2, PAL.rust);
  STACKS.push([px, py]);
}
function tire(px, py, vert){ // tug fenders hung on the hull
  if (vert){ R(px - 4, py - 7, 8, 14, '#1a1818'); R(px - 3, py - 6, 6, 12, '#2c2a2a'); R(px - 1, py - 4, 2, 8, '#0c0a0a'); R(px - 4, py - 9, 1, 3, '#8a7a5a'); }
  else { R(px - 7, py - 4, 14, 8, '#1a1818'); R(px - 6, py - 3, 12, 6, '#2c2a2a'); R(px - 4, py - 1, 8, 2, '#0c0a0a'); }
}
function buildShip(){
  X = shipC.getContext('2d'); X.clearRect(0, 0, shipC.width, shipC.height);
  LAMPS.length = 0; STACKS.length = 0; BULBS.length = 0;
  const free = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (!sp(i, j) || i < 0 || j < 0 || i >= MW || j >= MH) return false; return true; };
  // a truss down the spine, with containers clamped on
  for (const [y0, y1] of [[1, 3], [22, 25]]){ for (let x = 12; x < 40; x++){ const y = y0 === 1 ? 3 : 22; if (!sp(x, y) && !sp(x, y0 === 1 ? 2 : 23)) continue; } }
  const CONT = [[13, 1, 4, 2, '#8a3b2a', 'GULL 07'], [17, 1, 5, 2, '#3a5a7a', 'KESTREL'], [23, 2, 4, 2, '#b08a2a', 'GULL 12'], [27, 2, 4, 2, '#4a6a3a', 'FRAGILE'], [32, 3, 3, 2, '#b85a2a', '88'], [35, 3, 4, 2, '#5a4a7a', 'GULL 03'],
    [13, 23, 5, 2, '#4a6a3a', 'SEEDS'], [18, 23, 4, 2, '#8a3b2a', 'GULL 21'], [23, 22, 4, 2, '#3a5a7a', 'SPARES'], [27, 22, 4, 2, '#b08a2a', 'GULL 09'], [32, 21, 3, 2, '#5a4a7a', '42'], [35, 21, 4, 2, '#b85a2a', 'TEA']];
  // the frame they sit on
  for (const [x, y, w, h] of CONT) if (free(x, y, w, h)){ R(x * TS - 4, (y + h) * TS - 8, w * TS + 4, 5, '#2a2a2e'); for (let i = 0; i < w * TS; i += 8) line(x * TS + i, (y + h) * TS - 8, x * TS + i + 6, (y + h) * TS - 4, '#4a4a52'); }
  CONT.forEach(([x, y, w, h, col, lab], n) => { if (free(x, y, w, h)) container(x, y, w, h, col, lab, n); });
  // radar mast over the wheelhouse
  // engine bells out the back
  for (const ey of [7, 18]){
    const cy = ey * TS + TS / 2;
    for (let i = 0; i < 2 * TS + 6; i++){ const r = 8 + i * .28; R(i, cy - r, 1, r * 2, i % 6 < 3 ? '#4a4038' : '#3a322c'); R(i, cy - r, 1, 2, '#7a6a5a'); R(i, cy + r - 2, 1, 2, '#1a1614'); }
    R(0, cy - 21, 4, 42, '#2a3a5a'); R(0, cy - 21, 2, 42, '#5a7aa8'); // heat-blued rim
    R(2 * TS - 2, cy - 12, 8, 24, '#5c524a');
  }
  stack(5, 3); stack(8, 3);
  // tiles
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++){
    const px = x * TS, py = y * TS, k = I(x, y);
    if (grid[k] === 1){ if (isDoor(x, y)) doorTile(x, y, px, py); else floorTile(x, y, px, py); }
    else if (grid[k] === 2) wallTile(x, y, px, py);
  }
  // windows in the nose and portholes along the hull
  for (let y = 9; y <= 16; y++){ const x = y <= 10 || y >= 15 ? 46 : 47; if (grid[I(x, y)] === 2){ R(x * TS + 5, y * TS + 3, TS - 9, TS - 6, '#1c4a6a'); R(x * TS + 6, y * TS + 4, TS - 11, TS - 8, '#3a8ab8'); R(x * TS + 7, y * TS + 5, 3, TS - 12, '#a8dcff'); R(x * TS + 5, y * TS + 3, TS - 9, 1, '#d8c090'); } }
  for (const r of ROOMS) if (!r.hall){ const y = r.y - 1; for (let x = r.x + 1; x < r.x + r.w - 1; x += 3) if (wl(x, y) && sp(x, y - 1)){ const cx = x * TS + 12, cy = y * TS + 6; disc(cx, cy, 4, '#c8a050'); disc(cx, cy, 3, '#1c4a6a'); R(cx - 1, cy - 2, 2, 2, '#a8dcff'); } }
  // fenders along the outside
  for (let x = 4; x < MW; x += 4){ for (let y = 1; y < MH - 1; y++){ if (wl(x, y) && sp(x, y - 1) && !sp(x, y + 1)){ tire(x * TS + 12, y * TS + 2, false); break; } } for (let y = MH - 2; y > 0; y--){ if (wl(x, y) && sp(x, y + 1) && !sp(x, y - 1)){ tire(x * TS + 12, y * TS + TS - 2, false); break; } } }
  for (let y = 10; y <= 15; y += 2) tire(48 * TS + 2, y * TS + 12, true);
  // rugs
  rug(42, 11, 3, 4, '#8a2e2e', '#d8a050'); rug(34, 17, 3, 2, '#2e5a6a', '#e0c890'); rug(14, 12, 2, 2, '#5a3a2a', '#c89a5a');
  // name plates over the rooms
  if (PREFS.names) for (const r of ROOMS) if (r.name){
    const cx = (r.x + r.w / 2) * TS, cy = (r.y - 1) * TS + 15;
    X.save(); X.font = '8px Silkscreen, monospace'; const w = Math.ceil(X.measureText(r.name.toUpperCase()).width) + 8; X.restore();
    R(cx - w / 2, cy - 6, w, 11, '#2a1c14'); R(cx - w / 2 + 1, cy - 5, w - 2, 9, '#5a3a24'); R(cx - w / 2 + 1, cy - 5, w - 2, 1, '#8a5a34');
    rivet(cx - w / 2 + 2, cy - 1); rivet(cx + w / 2 - 4, cy - 1);
    X.save(); X.font = '8px Silkscreen, monospace'; X.textAlign = 'center'; X.textBaseline = 'middle'; X.fillStyle = '#f4e4c0'; X.fillText(r.name.toUpperCase(), Math.round(cx), Math.round(cy) + .5); X.restore();
  }
  // string lights along the corridor
  for (const yy of [11]) for (let x = 12; x < 40; x++){ if (!wl(x, yy) || isDoor(x, yy + 1)) continue; const px = x * TS, py = yy * TS + 21; for (let i = 0; i < TS; i += 2){ const sag = Math.round(Math.sin(i / TS * Math.PI) * 3); R(px + i, py + sag, 2, 1, '#1a1412'); } BULBS.push([px + 12, py + 3, x]); }
  // the lighting: dim the ship, then let the lamps through
  const d = darkC.getContext('2d'), w = warmC.getContext('2d');
  d.clearRect(0, 0, darkC.width, darkC.height); w.clearRect(0, 0, warmC.width, warmC.height);
  d.fillStyle = 'rgba(14,8,26,.4)';
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (grid[I(x, y)]) d.fillRect(x * TS, y * TS, TS, TS);
  d.globalCompositeOperation = 'destination-out';
  for (const [lx, ly, r] of LAMPS) pool(d, lx, ly, r, '#000', .95);
  for (const [bx, by] of BULBS) pool(d, bx, by + 8, 22, '#000', .5);
  for (const s of STATIONS) if (s.kind === 'sys' || s.kind === 'helm' || s.kind === 'port') pool(d, (s.x + .5) * TS, (s.y + .5) * TS, s.big ? 54 : 30, '#000', .7);
  d.globalCompositeOperation = 'source-over';
  for (const [lx, ly, r] of LAMPS) pool(w, lx, ly, r * .8, '#ffb060', .22);
  for (const [bx, by, x] of BULBS) pool(w, bx, by + 6, 16, ['#ff7050', '#ffd060', '#60d0a0', '#70a0ff'][x % 4], .18);
  pool(w, 17.5 * TS, 7.5 * TS, 60, '#70ff90', .16); pool(w, 17.5 * TS, 18.5 * TS, 56, '#ff70d0', .14);
  X = B;
}
function rug(x, y, w, h, col, edge){
  const px = x * TS + 3, py = y * TS + 3, W = w * TS - 6, H = h * TS - 6;
  R(px, py, W, H, edge); R(px + 2, py + 2, W - 4, H - 4, col);
  for (let j = 6; j < H - 6; j += 6) for (let i = 6; i < W - 6; i += 6) if ((i + j) % 12 === 0){ R(px + i, py + j, 2, 2, edge); R(px + i - 2, py + j + 1, 6, 1, shade(col, .2)); }
  for (let i = 0; i < W; i += 3){ R(px + i, py - 2, 1, 2, edge); R(px + i, py + H, 1, 2, edge); }
}

/* ---------------- space and the gas giant ---------------- */
const planetC = document.createElement('canvas'); planetC.width = 640; planetC.height = 360;
function buildPlanet(){
  const p = planetC.getContext('2d'); X = p;
  const bands = ['#5a2e22', '#8a4a2c', '#c27a42', '#e8b878', '#a85a34', '#f0d6a0', '#7a3a26', '#d49456', '#5e3226', '#b8683a', '#efc890', '#8e4630'];
  let y = 0, i = 0;
  while (y < 360){ const h = 14 + ((hash(i, 3) * 30) | 0); const c = bands[i % bands.length];
    for (let x = 0; x < 640; x += 2){ const w = Math.sin(x / 640 * Math.PI * 4 + i) * 3 + Math.sin(x / 640 * Math.PI * 10 + i * 2) * 1.5; R(x, y + w, 2, h + 4, c); }
    y += h; i++; }
  for (let s = 0; s < 6; s++){ const sx = hash(s, 9) * 600 + 20, sy = hash(9, s) * 320 + 20, r = 6 + hash(s, s) * 14;
    for (let k = r; k > 0; k -= 3) disc(sx, sy, Math.round(k), k % 2 ? '#f6e0b4' : '#b0502c'); }
  X = B;
}
const STARS = Array.from({ length: 160 }, (_, i) => ({ x: hash(i, 1) * 2400, y: hash(1, i) * 1400, z: .2 + hash(i, i) * .8, c: hash(i, 5) < .25 ? '#ffe4b0' : hash(i, 6) < .2 ? '#b0d8ff' : '#ffffff' }));
let scroll = 0;
function drawSpace(G, dt){
  const alt = G ? G.alt : 70, thrust = G ? G.thrust : .8;
  scroll += dt * (20 + thrust * 60);
  B.fillStyle = '#07060c'; B.fillRect(0, 0, BW, BH);
  const near = Math.max(0, Math.min(1, (100 - alt) / 100));
  const sc = 1.2 + near * 2.2, pw = planetC.width * sc, ph = planetC.height * sc;
  B.save(); B.globalAlpha = .25 + near * .65; B.imageSmoothingEnabled = false;
  const ox = -((scroll * (.5 + near)) % pw), oy = (BH - ph) / 2;
  for (let x = ox; x < BW; x += pw) B.drawImage(planetC, Math.round(x), Math.round(oy), Math.ceil(pw), Math.ceil(ph));
  B.restore();
  B.globalAlpha = 1 - near * .85;
  for (const s of STARS){ const x = ((s.x - scroll * s.z * 1.6) % 2400 + 2400) % 2400, y = s.y % Math.max(1, BH); if (x < BW){ R(x, y, s.z > .8 ? 2 : 1, s.z > .8 ? 2 : 1, s.c); } }
  B.globalAlpha = 1;
  if (alt < 35){ const k = (35 - alt) / 35; const g = B.createRadialGradient(BW / 2, BH / 2, Math.min(BW, BH) * .3, BW / 2, BH / 2, Math.max(BW, BH) * .7);
    g.addColorStop(0, 'rgba(255,90,30,0)'); g.addColorStop(1, `rgba(255,${90 - k * 40},30,${k * .55})`); B.fillStyle = g; B.fillRect(0, 0, BW, BH); }
}

/* ---------------- particles ---------------- */
const PT = [];
function puff(x, y, vx, vy, life, col, s){ if (PT.length > 700) PT.shift(); PT.push({ x, y, vx, vy, life, max: life, col, s: s || 1 }); }
function partStep(dt){ for (let i = PT.length - 1; i >= 0; i--){ const p = PT[i]; p.life -= dt; if (p.life <= 0){ PT.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; if (p.grow) p.s += p.grow * dt; if (p.pull){ const dx = p.pull[0] - p.x, dy = p.pull[1] - p.y, d = Math.hypot(dx, dy) || 1; p.vx += dx / d * 160 * dt; p.vy += dy / d * 160 * dt; if (d < 3) p.life = 0; } } }
function partDraw(ox, oy){ for (const p of PT){ B.globalAlpha = Math.min(1, p.life / p.max * 1.5) * (p.a || 1); const s = Math.round(p.s); R(p.x + ox - s / 2, p.y + oy - s / 2, s, s, p.col); } B.globalAlpha = 1; }
function smoke(x, y, vx, vy){ if (PT.length > 700) PT.shift(); PT.push({ x, y, vx, vy, life: 2.2, max: 2.2, col: '#3a3436', s: 3, grow: 3, a: .7 }); }

/* ---------------- tools ---------------- */
function toolIcon(tool, x, y, dir){
  const f = dir || 1;
  if (tool === 'weld'){ // a torch on a hose
    R(x - 1, y + 3, 9, 3, '#3a3a3a'); R(x, y + 3, 7, 2, '#ff8a2a'); R(x, y + 3, 7, 1, '#ffc080');
    R(f > 0 ? x + 7 : x - 3, y + 2, 4, 2, '#b8c0c8'); R(f > 0 ? x + 10 : x - 4, y + 2, 1, 2, '#5fe3ff');
    R(x + 2, y + 6, 1, 3, '#2a2a2a'); R(x + 1, y + 8, 3, 1, '#2a2a2a');
  } else if (tool === 'ext'){ // red bottle
    R(x + 1, y - 1, 6, 11, '#8a1a1a'); R(x + 2, y - 1, 4, 11, '#e03a2a'); R(x + 2, y, 1, 9, '#ff8a7a'); R(x + 2, y + 4, 4, 2, '#f0e6d0');
    R(x + 2, y - 3, 4, 2, '#2a2a2a'); R(x + 5, y - 4, 4, 1, '#2a2a2a'); R(f > 0 ? x + 8 : x - 1, y - 4, 2, 2, '#1a1a1a');
  } else if (tool === 'wrench'){ // a big adjustable wrench
    R(x, y + 3, 10, 3, '#9aa4b0'); R(x, y + 3, 10, 1, '#dce4ec'); R(x + 1, y + 5, 8, 1, '#5a6470');
    R(f > 0 ? x + 9 : x - 3, y + 1, 4, 2, '#b0bac6'); R(f > 0 ? x + 9 : x - 3, y + 6, 4, 2, '#b0bac6'); R(f > 0 ? x - 2 : x + 9, y + 2, 3, 5, '#c0392b');
  } else if (tool === 'fuel'){ // a fuel canister with a glowing window
    R(x, y, 9, 11, '#3a4a30'); R(x + 1, y + 1, 7, 9, '#5a6e44'); R(x + 1, y + 1, 7, 1, '#8aa070');
    R(x + 3, y + 3, 3, 5, '#ffb84a'); R(x + 3, y + 3, 1, 5, '#fff0b0'); R(x + 2, y - 2, 5, 2, '#2a2a22'); R(x + 3, y - 3, 3, 1, '#6a6a5a');
    R(x + 1, y + 9, 7, 1, '#2a3420');
  }
}
const TOOLC = { weld: '#ff8a2a', ext: '#e03a2a', wrench: '#b0bac6', fuel: '#ffb84a' };

/* ---------------- stations ---------------- */
function hpBar(x, y, v, c){ R(x - 11, y, 22, 4, '#000'); R(x - 10, y + 1, Math.round(20 * Math.max(0, Math.min(1, v))), 2, c); }
const sparks = (x, y, n) => { for (let k = 0; k < n; k++) puff(x + (Math.random() - .5) * 10, y, (Math.random() - .5) * 70, -30 - Math.random() * 50, .35, Math.random() < .5 ? '#fff6a0' : '#ffb84a'); };
function drawStations(G, ox, oy, t){
  for (const s of STATIONS){
    const x = Math.round((s.x + .5) * TS + ox), y = Math.round((s.y + .5) * TS + oy), wx = x - ox, wy = y - oy;
    if (s.kind === 'rack'){ // a tool locker against the wall
      ell(x, y + 10, 11, 3, 'rgba(0,0,0,.35)');
      R(x - 10, y - 12, 20, 22, '#2a2622'); R(x - 9, y - 11, 18, 20, '#4a4440'); R(x - 9, y - 11, 18, 1, '#7a7068');
      for (let j = -8; j < 7; j += 3) for (let i = -7; i < 8; i += 3) R(x + i, y + j, 1, 1, '#2a2622');
      R(x - 9, y + 6, 18, 3, TOOLC[s.tool]); R(x - 9, y + 6, 18, 1, shade(TOOLC[s.tool], .4));
      toolIcon(s.tool, x - 5, y - 8);
    } else if (s.kind === 'crate'){ // an open crate of fuel canisters
      ell(x, y + 10, 12, 3, 'rgba(0,0,0,.35)');
      R(x - 11, y - 6, 22, 16, '#6a4628'); R(x - 11, y - 6, 22, 2, '#9a6a3a'); R(x - 11, y + 8, 22, 2, '#3a2414');
      for (let i = -11; i < 11; i += 5) R(x + i, y - 4, 1, 12, '#4a2e18');
      for (let k = 0; k < 3; k++) toolIcon('fuel', x - 13 + k * 8, y - 13 + (k === 1 ? -2 : 0));
      if (Math.floor(t * 2 + s.x) % 6 === 0) R(x - 2, y - 11, 2, 2, '#fff0b0');
    } else if (s.kind === 'port'){ // the fuel intake on the engine room wall
      const low = G && G.fuel < 25;
      ell(x + 2, y + 10, 10, 3, 'rgba(0,0,0,.3)');
      disc(x, y, 11, '#2a2622'); for (let a = 0; a < 16; a++){ const q = a / 16 * Math.PI * 2; R(x + Math.cos(q) * 10 - 1, y + Math.sin(q) * 10 - 1, 2, 2, a % 2 ? PAL.hazY : PAL.hazK); }
      disc(x, y, 7, '#5c524a'); ring(x, y, 7, '#8a7a6a'); disc(x, y, 4, low && Math.floor(t * 3) % 2 ? '#ff5a3a' : '#ffb84a'); R(x - 2, y - 3, 2, 2, '#fff0b0');
      R(x - 15, y - 2, 5, 4, PAL.copper);
      if (G) hpBar(x, y + 14, G.fuel / 100, '#ffb84a');
    } else if (s.kind === 'sys' && (s.sys === 'engA' || s.sys === 'engB')){ // an engine block, pistons pumping
      const v = G ? G.sys[s.sys] : 100, run = G ? G.thrust * (v / 100) : .8, ph = t * (4 + run * 10);
      ell(x + 2, y + 13, 15, 4, 'rgba(0,0,0,.4)');
      R(x - 14, y - 12, 28, 24, '#2a2420'); R(x - 13, y - 11, 26, 22, '#5a4e44'); R(x - 13, y - 11, 26, 2, '#8a7a6a');
      for (let k = 0; k < 3; k++){ const pis = Math.round((Math.sin(ph + k * 2.1) + 1) * 2 * run); R(x - 10 + k * 7, y - 9, 5, 8, '#1a1614'); R(x - 9 + k * 7, y - 8 + pis, 3, 4, '#c8ccd0'); R(x - 9 + k * 7, y - 8 + pis, 3, 1, '#ffffff'); }
      disc(x + 9, y + 5, 5, '#3a3430'); const a = ph * .6; line(x + 9, y + 5, x + 9 + Math.cos(a) * 4, y + 5 + Math.sin(a) * 4, '#c8ccd0');
      R(x - 12, y + 2, 14, 6, '#2a2420'); R(x - 11, y + 3, 4, 4, v < 50 && Math.floor(t * 4) % 2 ? '#ff3a2a' : '#7cf07a'); R(x - 6, y + 3, 7, 1, '#ffb84a'); R(x - 6, y + 5, 5, 1, '#5fe3ff');
      if (v < 100) hpBar(x, y + 16, v / 100, v < 50 ? '#ff5a5a' : '#ffb84a');
      if (v < 60 && Math.random() < .3) sparks(wx, wy - 10, 1);
      if (v < 40 && Math.random() < .2) smoke(wx + (Math.random() - .5) * 12, wy - 8, (Math.random() - .5) * 8, -14);
    } else if (s.sys === 'shield'){ // a coil that throws the shield
      const v = G ? G.sys.shield : 100, up = v > 45 && (!G || G.power > .45);
      ell(x + 2, y + 12, 13, 4, 'rgba(0,0,0,.4)');
      R(x - 11, y + 2, 22, 9, '#2a2622'); R(x - 10, y + 3, 20, 7, '#4a4440'); R(x - 10, y + 3, 20, 1, '#7a7068');
      for (let k = 0; k < 6; k++) R(x - 5, y - 12 + k * 3, 10, 2, k % 2 ? PAL.copper : PAL.copperL);
      disc(x, y - 14, 5, up ? '#bfe6ff' : '#5a6070'); disc(x, y - 14, 3, up ? '#ffffff' : '#7a808c');
      if (up && Math.random() < .5){ let px = x, py = y - 14; const n = 4; for (let k = 0; k < n; k++){ const nx = px + (Math.random() - .5) * 10, ny = py - 3 + (Math.random() - .5) * 8; line(px, py, nx, ny, '#9fd8ff'); px = nx; py = ny; } }
      if (v < 100) hpBar(x, y + 15, v / 100, v < 50 ? '#ff5a5a' : '#ffb84a');
      if (v < 60 && Math.random() < .3) sparks(wx, wy - 12, 1);
    } else if (s.sys === 'reactor'){ // the old furnace-style reactor
      const v = G ? G.sys.reactor : 100, heat = G ? G.heat : 30, up = v > 0;
      const hc = heat < 50 ? '#5cff8a' : heat < 75 ? '#ffe45c' : heat < 90 ? '#ff9a3c' : '#ff4030';
      ell(x + 3, y + 30, 32, 7, 'rgba(0,0,0,.45)');
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]){ R(x + a * 26 - 3, y + b * 26 - 3, 6, 6, '#3a3430'); line(x + a * 26, y + b * 26, x + a * 18, y + b * 18, PAL.copper, 3); }
      disc(x, y, 30, '#1e1a18'); disc(x, y, 28, '#4a4038'); ring(x, y, 28, '#7a6a5a'); for (let a = 0; a < 20; a++){ const q = a / 20 * Math.PI * 2; R(x + Math.cos(q) * 25, y + Math.sin(q) * 25, 2, 2, '#9a8c7c'); }
      disc(x, y, 21, '#2a221e');
      const pr = up ? 15 + Math.sin(t * (4 + heat / 15)) * 1.5 : 12;
      disc(x, y, Math.round(pr + 3), up ? shade(hc, -.55) : '#2a2a30'); disc(x, y, Math.round(pr), up ? hc : '#3a3a44'); disc(x - 4, y - 4, 4, up ? shade(hc, .55) : '#4a4a54');
      for (let k = -2; k <= 2; k++) R(x + k * 6 - 1, y - 18, 2, 36, 'rgba(20,14,10,.7)'); // the grate
      // gauge
      disc(x + 28, y - 24, 8, '#e8dcc4'); ring(x + 28, y - 24, 8, '#2a2420'); const ga = Math.PI * .8 + heat / 100 * Math.PI * 1.4; line(x + 28, y - 24, x + 28 + Math.cos(ga) * 6, y - 24 + Math.sin(ga) * 6, '#c0392b'); R(x + 27, y - 25, 2, 2, '#2a2420');
      if (v < 100) hpBar(x, y + 34, v / 100, '#ff5a5a');
      if (!up && Math.random() < .3) smoke(wx + (Math.random() - .5) * 20, wy - 6, (Math.random() - .5) * 8, -18);
      if (up && heat > 75 && Math.random() < .3) sparks(wx, wy - 14, 1);
    } else if (s.kind === 'vent'){ // a big red valve wheel
      const venting = G && G.crew.some(c => c.work === 'vent'), a = (venting ? t * 6 : 0);
      R(x - 3, y - 12, 6, 24, '#5c524a'); R(x - 3, y - 12, 2, 24, '#7a7068');
      disc(x, y, 9, '#8a1a12'); disc(x, y, 7, '#2a2420'); disc(x, y, 3, '#c0392b');
      for (let k = 0; k < 4; k++){ const q = a + k * Math.PI / 2; line(x, y, x + Math.cos(q) * 8, y + Math.sin(q) * 8, '#e03a2a', 2); }
      ring(x, y, 9, '#ff6a5a');
      if (venting && Math.random() < .9) puff(wx + 6, wy - 12, 20 + Math.random() * 30, -50 - Math.random() * 30, .9, '#e8f0ff', 3);
      if (G && G.heat > 70 && Math.floor(t * 3) % 2) ring(x, y, 13, '#ff9a3c');
    } else if (s.sys === 'o2'){ // the greenhouse: grow beds, lamps and a big fan
      const v = G ? G.sys.o2 : 100, ok = v >= 50, a = t * (v / 100) * 6;
      ell(x + 3, y + 30, 32, 7, 'rgba(0,0,0,.35)');
      for (const by of [-24, 12]){ R(x - 32, y + by, 64, 14, '#4a3a2a'); R(x - 31, y + by + 1, 62, 12, '#2e2218'); R(x - 32, y + by, 64, 1, '#7a5a3a');
        for (let k = 0; k < 9; k++){ const lx = x - 28 + k * 7, ly = y + by + 6, gr = ok ? ['#4e9a3a', '#6ec04a', '#3a7a2e'][k % 3] : ['#8a7a3a', '#6a5a2a', '#9a8040'][k % 3];
          disc(lx, ly, 3, gr); R(lx - 1, ly - 3, 2, 2, ok ? '#a8e070' : '#b0a060'); if (k % 3 === 1 && ok) R(lx, ly - 1, 2, 2, '#ff7ac8'); } }
      R(x - 14, y - 9, 28, 20, '#2a2622'); R(x - 13, y - 8, 26, 18, '#4a4440'); disc(x, y + 1, 8, '#1a1614');
      for (let k = 0; k < 3; k++){ const q = a + k * Math.PI * 2 / 3; line(x, y + 1, x + Math.cos(q) * 7, y + 1 + Math.sin(q) * 7, '#c8ccd0', 2); }
      disc(x, y + 1, 2, '#8a7a6a');
      R(x - 30, y - 29, 60, 2, ok ? '#ff9ae0' : '#4a3a40'); R(x - 30, y + 7, 60, 2, ok ? '#ff9ae0' : '#4a3a40'); // grow lights
      if (v < 100) hpBar(x, y + 34, v / 100, v < 50 ? '#ff5a5a' : '#ffb84a');
      if (v < 60 && Math.random() < .3) sparks(wx, wy - 6, 1);
    } else if (s.kind === 'helm'){ // the wheel
      const on = G && (G.rocks.warn > 0 || G.rocks.left > 0), steer = G && G.crew.some(c => c.work === 'helm');
      R(x + 4, y - 12, 10, 24, '#2a2420'); R(x + 5, y - 11, 8, 22, '#3a3430'); R(x + 6, y - 9, 6, 8, on && Math.floor(t * 4) % 2 ? '#ff7a2a' : '#3fb8e8'); R(x + 6, y + 1, 6, 1, '#ffb84a'); R(x + 6, y + 4, 4, 1, '#7cf07a');
      const a = steer ? Math.sin(t * 5) * .8 : 0;
      for (let k = 0; k < 8; k++){ const q = a + k * Math.PI / 4; line(x - 4, y, x - 4 + Math.cos(q) * 11, y + Math.sin(q) * 11, '#a06a3a', 2); }
      ring(x - 4, y, 9, '#7a4a24'); ring(x - 4, y, 8, '#c8904a'); disc(x - 4, y, 3, '#d8b04a');
    } else if (s.kind === 'bed'){ // a hammock
      R(x - 13, y - 2, 2, 5, '#6a4a2a'); R(x + 11, y - 2, 2, 5, '#6a4a2a');
      line(x - 11, y, x - 7, y - 4, '#d8c8a0'); line(x - 11, y, x - 7, y + 4, '#d8c8a0'); line(x + 11, y, x + 7, y - 4, '#d8c8a0'); line(x + 11, y, x + 7, y + 4, '#d8c8a0');
      ell(x, y, 8, 6, '#c86a4a'); for (let i = -7; i < 8; i += 3) R(x + i, y - 5, 1, 11, '#e8b84a'); R(x - 8, y - 6, 16, 1, '#f0d8b0');
      R(x - 6, y - 3, 4, 3, '#f0ead8'); // pillow
    }
  }
}
function drawDecor(ox, oy, t){
  for (const d of SIM.DECOR){
    const x = Math.round((d.x + .5) * TS + ox), y = Math.round((d.y + .5) * TS + oy), h = hash(d.x, d.y);
    ell(x + 1, y + 9, 9, 3, 'rgba(0,0,0,.35)');
    if (d.kind === 'plant' || d.kind === 'cactus'){
      R(x - 6, y + 1, 12, 8, '#9a4a2a'); R(x - 6, y + 1, 12, 2, '#c8683a'); R(x - 5, y + 8, 10, 1, '#5a2a18'); R(x - 5, y, 10, 2, '#3a2a1a');
      if (d.kind === 'cactus'){ R(x - 2, y - 12, 5, 13, '#4a8a3a'); R(x - 1, y - 12, 1, 13, '#7ac05a'); R(x - 6, y - 7, 4, 3, '#4a8a3a'); R(x - 6, y - 10, 2, 4, '#4a8a3a'); R(x + 3, y - 5, 4, 3, '#4a8a3a'); R(x + 5, y - 8, 2, 4, '#4a8a3a'); R(x, y - 14, 2, 2, '#ff7ac8'); }
      else { const sw = Math.round(Math.sin(t * 1.3 + h * 6)); const leaves = [[-6, -4], [5, -5], [-2, -10], [3, -12], [-5, -13], [7, -9], [0, -6]];
        for (const [lx, ly] of leaves){ disc(x + lx + sw, y + ly, 3, h < .5 ? '#3e7a32' : '#2f6a3a'); R(x + lx + sw - 1, y + ly - 2, 2, 1, '#7ac05a'); }
        if (h > .6){ R(x + 4 + sw, y - 12, 2, 2, '#ffd04a'); R(x - 5 + sw, y - 7, 2, 2, '#ff8ac8'); } }
    } else if (d.kind === 'crate' || d.kind === 'crate2'){
      const c = d.kind === 'crate' ? '#7a5230' : '#6a5a3a';
      R(x - 11, y - 10, 22, 20, '#3a2414'); R(x - 10, y - 9, 20, 18, c); R(x - 10, y - 9, 20, 2, shade(c, .3));
      line(x - 9, y - 7, x + 8, y + 7, shade(c, -.35), 2); line(x + 8, y - 7, x - 9, y + 7, shade(c, -.35), 2);
      R(x - 4, y - 2, 8, 4, '#e8dcc0'); R(x - 3, y - 1, 6, 1, '#5a4a3a');
    } else if (d.kind === 'drum'){
      const c = ['#2e5a8a', '#8a2e2e', '#b08a2a'][Math.floor(h * 3)];
      disc(x, y - 1, 9, shade(c, -.35)); disc(x, y - 1, 8, c); ring(x, y - 1, 5, shade(c, -.3)); disc(x - 3, y - 3, 1, '#d8d0c0'); R(x + 2, y + 1, 3, 2, PAL.rust);
    } else if (d.kind === 'toolbox'){
      R(x - 9, y - 5, 18, 12, '#8a1a12'); R(x - 9, y - 5, 18, 2, '#e03a2a'); R(x - 3, y - 8, 6, 3, '#2a2a2a'); R(x - 2, y - 7, 4, 1, '#5a5a5a'); R(x - 9, y + 1, 18, 1, '#5a0a08');
    } else if (d.kind === 'bench'){
      R(x - 11, y - 11, 22, 22, '#3a2414'); R(x - 10, y - 10, 20, 20, '#8a6038'); for (let j = -10; j < 10; j += 5) R(x - 10, y + j, 20, 1, '#6a4428');
      if (d.y % 2){ R(x - 6, y - 6, 8, 5, '#5a6470'); R(x - 5, y - 6, 6, 1, '#9aa4b0'); R(x + 3, y + 2, 5, 2, '#c8a050'); }
      else { R(x - 4, y - 2, 9, 2, '#9aa4b0'); disc(x + 5, y - 5, 2, '#d8d0c0'); R(x - 7, y + 3, 3, 3, '#f0ead8'); R(x - 6, y + 4, 1, 1, '#6a3a1a'); }
    } else if (d.kind === 'radio'){
      R(x - 9, y - 6, 18, 12, '#6a4a2a'); R(x - 8, y - 5, 16, 10, '#a07040'); disc(x - 3, y, 3, '#3a2a1a'); R(x + 2, y - 3, 5, 2, '#ffd48a'); R(x + 3, y + 1, 3, 2, '#2a1a10'); line(x + 6, y - 6, x + 10, y - 14, '#9aa4b0');
      if (Math.floor(t * 1.5) % 3 === 0){ const k = (t * 1.5) % 1; R(x - 6 + k * 4, y - 12 - k * 8, 2, 3, '#f0e6d0'); R(x - 4 + k * 4, y - 13 - k * 8, 2, 1, '#f0e6d0'); }
    } else if (d.kind === 'chart'){
      R(x - 11, y - 8, 22, 16, '#5a3a24'); R(x - 10, y - 7, 20, 14, '#e8dcb8'); line(x - 7, y + 3, x + 6, y - 4, '#c0392b'); disc(x - 4, y - 2, 2, '#7a9a5a'); disc(x + 4, y + 3, 2, '#5a8ab0'); R(x + 6, y - 6, 2, 3, '#2a2a2a');
    } else if (d.kind === 'stool'){ disc(x, y - 2, 6, '#3a2414'); disc(x, y - 2, 5, '#8a5a34'); R(x - 3, y - 4, 3, 1, '#b07a44'); }
    else if (d.kind === 'locker'){ R(x - 10, y - 12, 20, 22, '#2a3a3a'); R(x - 9, y - 11, 8, 20, '#4a6a66'); R(x + 1, y - 11, 8, 20, '#4a6a66'); for (let j = -9; j < -4; j += 2){ R(x - 8, y + j, 6, 1, '#2a3a3a'); R(x + 2, y + j, 6, 1, '#2a3a3a'); } R(x - 3, y, 1, 3, '#c8a050'); R(x + 2, y, 1, 3, '#c8a050'); R(x - 7, y + 2, 3, 3, '#ffd04a'); }
    else if (d.kind === 'lamp'){ R(x - 1, y - 6, 2, 14, '#3a3430'); disc(x, y + 7, 4, '#3a3430'); disc(x, y - 9, 6, '#d8a050'); disc(x, y - 9, 4, '#ffe0a0'); }
    else if (d.kind === 'tray'){ R(x - 10, y - 8, 20, 16, '#4a3a2a'); R(x - 9, y - 7, 18, 14, '#2e2218'); for (let k = 0; k < 6; k++){ const lx = x - 7 + (k % 3) * 7, ly = y - 3 + Math.floor(k / 3) * 7; disc(lx, ly, 2, k % 2 ? '#5a9a3a' : '#7ac04a'); if (k === 4) R(lx, ly - 1, 2, 2, '#ff5a3a'); } }
  }
}
// engine flames and exhaust smoke
function engineFlames(G, ox, oy, t){
  const thr = G ? G.thrust : .8;
  for (const [sid, ey] of [['engA', 7], ['engB', 18]]){
    const v = G ? G.sys[sid] / 100 : 1, len = Math.round((22 + Math.random() * 12) * thr * (.3 + v * .7) * 1.6);
    const y = Math.round(ey * TS + TS / 2 + oy), x0 = Math.round(ox + 2);
    if (len > 2){ R(x0 - len, y - 12, len, 24, 'rgba(255,90,40,.5)'); R(x0 - len * .85, y - 9, len * .85, 18, '#ff8a3a'); R(x0 - len * .6, y - 6, len * .6, 12, '#ffd45c'); R(x0 - len * .35, y - 3, len * .35, 6, '#ffffff');
      for (let k = 0; k < 3; k++) R(x0 - len - 4 - Math.random() * 10, y - 8 + Math.random() * 16, 3, 2, '#ffb84a'); }
  }
  if (Math.random() < .35 * (G ? Math.max(.2, thr) : .7)) for (const [sx, sy] of STACKS) smoke(sx + (Math.random() - .5) * 6, sy, -20 - Math.random() * 20, -10 + (Math.random() - .5) * 10);
}
function drawBreach(b, ox, oy, t){
  const x = Math.round((b.x + .5) * TS + ox), y = Math.round((b.y + .5) * TS + oy);
  // a hole through the deck: you can see the stars
  disc(x, y, 11, '#0c0a08'); disc(x, y, 9, '#000000');
  for (let k = 0; k < 6; k++){ const a = k * 1.7 + b.id; R(x + Math.cos(a) * 5, y + Math.sin(a) * 5, 1, 1, Math.floor(t * 4 + k) % 3 ? '#ffffff' : '#7aa8ff'); }
  // torn metal petals curling up
  for (let k = 0; k < 9; k++){ const a = k / 9 * Math.PI * 2 + b.id * .7, r1 = 9, r2 = 13 + (k % 3);
    line(x + Math.cos(a) * r1, y + Math.sin(a) * r1, x + Math.cos(a + .2) * r2, y + Math.sin(a + .2) * r2, k % 2 ? '#a89a8a' : '#d8ccbc', 2); }
  if (Math.floor(t * 3) % 2) ring(x, y, 16, '#ff5a3a');
  if (Math.random() < .7){ const a = Math.random() * Math.PI * 2, d = 26 + Math.random() * 30; const p = { x: x - ox + Math.cos(a) * d, y: y - oy + Math.sin(a) * d, vx: 0, vy: 0, life: 1, max: 1, col: 'rgba(210,230,255,.85)', s: 1, pull: [x - ox, y - oy] }; if (PT.length < 700) PT.push(p); }
  if (Math.random() < .08) sparks(x - ox, y - oy, 1);
  if (b.p > 0) hpBar(x, y - 20, b.p, '#ff9a3c');
}
function drawFire(f, ox, oy, t){
  const x = Math.round((f.x + .5) * TS + ox), y = Math.round((f.y + .5) * TS + oy), fr = Math.floor(t * 12 + f.id * 3);
  B.globalAlpha = .35; disc(x, y + 4, 14, '#ff7a2a'); B.globalAlpha = 1;
  R(x - 10, y + 6, 20, 3, 'rgba(0,0,0,.45)');
  for (let k = 0; k < 7; k++){ const h = 11 + ((hash(fr, k + f.id) * 12) | 0), cx = x - 10 + k * 3;
    R(cx, y + 8 - h, 3, h, '#d8301a'); R(cx, y + 8 - h * .78, 3, h * .78, '#ff6a2a'); R(cx + 1, y + 8 - h * .5, 2, h * .5, '#ffc84a'); }
  R(x - 4, y + 2, 8, 5, '#fff3a0');
  if (Math.random() < .3) smoke(x - ox + (Math.random() - .5) * 12, y - oy - 10, (Math.random() - .5) * 8, -22 - Math.random() * 10);
  if (Math.random() < .2) puff(x - ox + (Math.random() - .5) * 14, y - oy - 6, (Math.random() - .5) * 20, -40, .5, '#ffd04a');
  if (f.p > 0) hpBar(x, y - 20, f.p, '#5fe3ff');
}

/* ---------------- the cast: ten deckhands, each one their own person ---------------- */
// one look per cast member, in the same order as SIM.CAST
// w body width, th torso height, ll leg length
const LOOK = [
  { key: 'dot',     skin: '#f1c7a3', hair: '#c8502a', hs: 'pig',    top: '#f4efe2', sleeve: '#f4efe2', pants: '#3a6ab0', boot: '#4a2e1e', fit: 'overalls', w: 9,  th: 7,  ll: 4 },
  { key: 'brick',   skin: '#6e4430', hair: '#1a1210', hs: 'bald',   top: '#9a4a36', sleeve: '#9a4a36', pants: '#4a4a52', boot: '#2a1e18', fit: 'apron',    w: 13, th: 10, ll: 5, beard: '#2a1a12' },
  { key: 'ash',     skin: '#c68a62', hair: '#2a1a12', hs: 'short',  top: '#b89a5a', sleeve: '#b89a5a', pants: '#8a7444', boot: '#1e1a16', fit: 'turnout',  w: 11, th: 10, ll: 6 },
  { key: 'skip',    skin: '#f4d0b0', hair: '#e8c060', hs: 'short',  top: '#7a4a28', sleeve: '#7a4a28', pants: '#4a5a3a', boot: '#3a2414', fit: 'bomber',   w: 10, th: 8,  ll: 6 },
  { key: 'juniper', skin: '#8a5236', hair: '#4a2a5a', hs: 'afro',   top: '#5a9a6a', sleeve: '#5a9a6a', pants: '#4a3a5a', boot: '#5a3a2a', fit: 'sweater',  w: 10, th: 10, ll: 4, glasses: 1 },
  { key: 'mo',      skin: '#d9a27a', hair: '#3a2a1a', hs: 'short',  top: '#f6f2ea', sleeve: '#f6f2ea', pants: '#2a2a2a', boot: '#1a1a1a', fit: 'chef',     w: 13, th: 9,  ll: 4, stache: '#3a2a1a' },
  { key: 'tank',    skin: '#5e3a26', hair: '#1a1a1a', hs: 'short',  top: '#3a3e44', sleeve: '#3a3e44', pants: '#2e3a4e', boot: '#2a1e18', fit: 'vest',     w: 14, th: 11, ll: 6 },
  { key: 'volt',    skin: '#f6dcc8', hair: '#c8f4ff', hs: 'spiky',  top: '#f0c830', sleeve: '#f0c830', pants: '#f0c830', boot: '#2a2a2a', fit: 'hazmat',   w: 10, th: 9,  ll: 5 },
  { key: 'zip',     skin: '#a8704a', hair: '#1a1210', hs: 'pony',   top: '#2aa89a', sleeve: '#2aa89a', pants: '#2aa89a', boot: '#f0f0f0', fit: 'track',    w: 9,  th: 7,  ll: 6 },
  { key: 'doc',     skin: '#e2ad86', hair: '#c8c8cc', hs: 'bun',    top: '#f2f6f8', sleeve: '#f2f6f8', pants: '#4aa0a8', boot: '#3a3a40', fit: 'labcoat',  w: 11, th: 11, ll: 4, glasses: 1 },
];
const lookOf = c => LOOK[((c.cast === undefined ? c.id : c.cast) % LOOK.length + LOOK.length) % LOOK.length];
const SKIN = LOOK.map(l => l.skin), HAIR = LOOK.map(l => l.hair);
function drawHead(c, x, y, dir, t){
  const L = lookOf(c), sk = L.skin, hr = L.hair, k = L.key;
  // hair that sits behind the head
  if (L.hs === 'afro'){ disc(x, y - 6, 7, hr); disc(x - 4, y - 9, 3, shade(hr, .15)); disc(x + 3, y - 10, 3, shade(hr, .1)); }
  if (L.hs === 'pony' && dir !== 'down'){ const sw = Math.round(Math.sin(t * 9) * 1); if (dir === 'up') R(x - 1 + sw, y - 3, 3, 6, hr); else R(dir === 'left' ? x + 4 : x - 6, y - 6 + sw, 3, 6, hr); }
  // head
  R(x - 4, y - 7, 9, 8, sk); R(x - 4, y, 9, 1, shade(sk, -.25)); R(x + 4, y - 6, 1, 6, shade(sk, -.18));
  // hair on top
  const top = () => { R(x - 4, y - 7, 9, 2, hr); };
  if (L.hs === 'bald'){ R(x - 2, y - 7, 3, 1, shade(sk, .3)); }
  else if (L.hs === 'afro'){ R(x - 4, y - 7, 9, 2, hr); if (dir === 'up') R(x - 4, y - 7, 9, 7, hr); }
  else if (dir === 'up') R(x - 4, y - 7, 9, 7, hr);
  else { top(); if (dir === 'left') R(x + 1, y - 6, 4, 4, hr); else if (dir === 'right') R(x - 4, y - 6, 4, 4, hr); else { R(x - 4, y - 6, 1, 3, hr); R(x + 4, y - 6, 1, 3, hr); } }
  if (L.hs === 'pig'){ R(x - 7, y - 5, 3, 4, hr); R(x + 5, y - 5, 3, 4, hr); R(x - 7, y - 2, 3, 1, '#f04a4a'); R(x + 5, y - 2, 3, 1, '#f04a4a'); }
  if (L.hs === 'spiky'){ for (let i = -4; i <= 4; i += 2) R(x + i, y - 10 + (i % 4 === 0 ? 0 : 1), 2, 3, hr); R(x - 4, y - 8, 9, 2, hr); }
  if (L.hs === 'bun'){ disc(x, y - 9, 2, hr); R(x - 4, y - 8, 9, 2, hr); }
  if (L.hs === 'pony' && dir === 'down'){ R(x + 4, y - 5, 2, 4, hr); }
  // face
  const eye = '#1a1010';
  if (dir === 'down'){
    R(x - 2, y - 4, 1, 2, eye); R(x + 2, y - 4, 1, 2, eye);
    R(x - 3, y - 1, 1, 1, 'rgba(255,120,120,.5)'); R(x + 3, y - 1, 1, 1, 'rgba(255,120,120,.5)');
    if (L.stache) R(x - 2, y - 2, 5, 1, L.stache); else R(x, y - 1, 2, 1, shade(sk, -.35));
    if (L.beard){ R(x - 4, y - 2, 9, 3, L.beard); R(x - 1, y - 1, 3, 1, shade(sk, -.3)); }
    if (L.glasses){ R(x - 3, y - 5, 3, 3, 'rgba(200,230,255,.35)'); R(x + 1, y - 5, 3, 3, 'rgba(200,230,255,.35)'); R(x - 3, y - 5, 7, 1, '#2a2a2a'); }
    if (k === 'dot') R(x + 2, y - 2, 2, 1, 'rgba(40,30,20,.5)'); // grease smudge
  } else if (dir === 'left' || dir === 'right'){
    const f = dir === 'left' ? -1 : 1;
    R(x + f * 3, y - 4, 1, 2, eye); R(x + f * 5, y - 3, 1, 2, sk);
    if (L.stache) R(x + f * 2 - (f < 0 ? 1 : 0), y - 2, 3, 1, L.stache); else R(x + f * 2 - (f < 0 ? 1 : 0), y - 1, 2, 1, shade(sk, -.35));
    if (L.beard) R(f < 0 ? x - 5 : x, y - 2, 6, 3, L.beard);
    if (L.glasses){ R(x + f * 2 - 1, y - 5, 3, 3, 'rgba(200,230,255,.35)'); R(x + f * 2 - 1, y - 5, 3, 1, '#2a2a2a'); }
  }
  // headgear: each one is how you spot them across the deck
  if (k === 'dot'){ R(x - 4, y - 6, 9, 2, '#e03a3a'); R(x - 2, y - 6, 1, 1, '#ffffff'); R(x + 2, y - 5, 1, 1, '#ffffff'); }
  else if (k === 'brick'){ R(x - 5, y - 11, 11, 4, '#3a3c40'); R(x - 4, y - 12, 9, 1, '#4a4c52'); R(x - 3, y - 10, 7, 1, dir === 'up' ? '#3a3c40' : '#3fd0c0'); R(x - 5, y - 7, 11, 1, '#222428'); }
  else if (k === 'ash'){ const hc = '#d8302a'; R(x - 7, y - 7, 15, 2, shade(hc, -.25)); R(x - 5, y - 11, 11, 5, hc); R(x - 4, y - 12, 9, 1, hc); R(x - 3, y - 11, 4, 1, shade(hc, .45)); if (dir === 'down'){ R(x - 1, y - 10, 3, 3, '#f0c030'); } if (dir === 'up') R(x - 5, y - 6, 11, 2, shade(hc, -.3)); }
  else if (k === 'skip'){ const cc = '#6a4024'; R(x - 5, y - 9, 11, 4, cc); R(x - 4, y - 10, 9, 1, cc); if (dir !== 'up'){ R(x - 5, y - 5, 2, 4, cc); R(x + 4, y - 5, 2, 4, cc); } R(x - 4, y - 8, 9, 2, '#2a2a2a'); if (dir !== 'up'){ disc(x - 2, y - 8, 1, '#9ad8ff'); disc(x + 2, y - 8, 1, '#9ad8ff'); } }
  else if (k === 'juniper'){ if (dir !== 'up'){ const fx = dir === 'left' ? x + 3 : x - 5; disc(fx, y - 9, 2, '#ff8ac8'); R(fx, y - 9, 1, 1, '#fff2a0'); } }
  else if (k === 'mo'){ R(x - 4, y - 9, 9, 3, '#ffffff'); disc(x - 2, y - 13, 3, '#ffffff'); disc(x + 2, y - 13, 3, '#ffffff'); disc(x, y - 14, 3, '#f8f8f8'); R(x - 4, y - 8, 9, 1, '#dcdcdc'); }
  else if (k === 'tank'){ R(x - 5, y - 10, 11, 5, '#7a8088'); for (let i = -4; i < 6; i += 2) R(x + i, y - 8, 1, 2, '#5a6068'); R(x - 5, y - 6, 11, 1, '#5a6068'); }
  else if (k === 'volt'){ if (dir !== 'up'){ R(x - 5, y - 5, 11, 1, '#2a2a2a'); const g = .5 + .5 * Math.sin(t * 6); X.globalAlpha = .7 + .3 * g; if (dir === 'down'){ R(x - 3, y - 6, 3, 2, '#7aff7a'); R(x + 1, y - 6, 3, 2, '#7aff7a'); } else R(dir === 'left' ? x - 4 : x + 2, y - 6, 3, 2, '#7aff7a'); X.globalAlpha = 1; } else R(x - 5, y - 5, 11, 1, '#2a2a2a'); }
  else if (k === 'zip'){ R(x - 4, y - 6, 9, 2, '#f04a6a'); R(x - 4, y - 6, 9, 1, '#ff7a9a'); }
  else if (k === 'doc'){ R(x - 4, y - 7, 9, 1, '#2a2a2a'); if (dir === 'down'){ disc(x, y - 8, 2, '#d8dde4'); R(x - 1, y - 9, 1, 1, '#ffffff'); } else if (dir !== 'up') disc(dir === 'left' ? x - 2 : x + 2, y - 8, 2, '#d8dde4'); }
}
// the body without tools, tags or puffs, so the role card can use it too
function drawFigure(c, x, y, t, o){
  const L = lookOf(c), hw = L.w >> 1, big = L.w >= 13;
  const dir = o.dir, st = o.st || 0, bob = o.bob || 0, working = o.working, carry = o.carry;
  const body = o.hurt ? '#ff5a4a' : L.top, sl = o.hurt ? '#ff5a4a' : L.sleeve, light = shade(L.top, .3), dark = shade(L.top, -.35);
  const gnd = y + 9, legTop = gnd - 2 - L.ll, tTop = legTop - L.th + bob, yb = y + bob;
  const pd = shade(L.pants, -.25), sk = L.skin;
  // a trailing scarf behind the pilot
  if (L.key === 'skip' && dir !== 'down'){ const w = Math.round(Math.sin(t * 8) * 1.5); if (dir === 'up') R(x - 1, tTop + 1, 3, 6 + w, '#f4f0e4'); else { const f = dir === 'left' ? 1 : -1; R(x + f * (hw + 1) - (f < 0 ? 5 : 0), tTop + 1 + w, 6, 2, '#f4f0e4'); } }
  // legs and boots
  const l1 = st === 1 ? -1 : st === 3 ? 1 : 0, lw = big ? 4 : 3;
  if (dir === 'left' || dir === 'right'){
    R(x - lw + l1 * 2, legTop, lw, L.ll, L.pants); R(x + l1 * -2, legTop, lw, L.ll, pd);
    R(x - lw + l1 * 2 + (dir === 'left' ? -1 : 0), gnd - 2, lw + 1, 2, L.boot); R(x - l1 * 2 + (dir === 'left' ? -1 : 0), gnd - 2, lw + 1, 2, shade(L.boot, -.2));
  } else {
    R(x - lw - 1, legTop, lw, L.ll + l1, L.pants); R(x + 1, legTop, lw, L.ll - l1, L.pants);
    R(x - lw - 1, gnd - 2 + l1, lw, 2, L.boot); R(x + 1, gnd - 2 - l1, lw, 2, L.boot);
  }
  if (L.fit === 'track'){ R(x - lw - 1, legTop, 1, L.ll, '#ffffff'); R(x + lw, legTop, 1, L.ll, '#ffffff'); }
  // torso
  R(x - hw, tTop, L.w, L.th, body); R(x - hw, tTop, L.w, 1, light); R(x + hw - (L.w % 2 ? 0 : 1), tTop + 1, 1, L.th - 1, dark); R(x - hw, tTop + L.th - 1, L.w, 1, dark);
  const front = dir === 'down', side = dir === 'left' || dir === 'right';
  switch (L.fit){
    case 'overalls': { const bib = Math.max(5, L.w - 4); R(x - (bib >> 1), tTop + 2, bib, L.th - 2, L.pants); if (front || dir === 'up'){ R(x - (bib >> 1), tTop, 1, 2, L.pants); R(x + (bib >> 1) - 1, tTop, 1, 2, L.pants); } if (front){ R(x - 1, tTop + 3, 3, 2, shade(L.pants, -.2)); R(x - (bib >> 1), tTop + 2, 1, 1, '#f0d060'); R(x + (bib >> 1) - 1, tTop + 2, 1, 1, '#f0d060'); } break; }
    case 'apron': if (!(dir === 'up')){ R(x - hw + 1, tTop + 2, L.w - 2, L.th - 1, '#b07a40'); R(x - hw + 1, tTop + 2, L.w - 2, 1, '#d09a5a'); R(x - hw + 1, legTop, L.w - 2, 2, '#b07a40'); if (front){ R(x - 3, tTop + 5, 6, 3, '#7a4a26'); } } else { R(x - hw + 1, tTop + 4, L.w - 2, 1, '#b07a40'); } break;
    case 'turnout': R(x - hw, tTop + 3, L.w, 2, '#f0e040'); R(x - hw, tTop + 4, L.w, 1, '#d8dde4'); R(x - hw, tTop + L.th - 3, L.w, 1, '#f0e040'); if (front){ R(x, tTop + 1, 1, L.th - 2, shade(L.top, -.4)); R(x - 3, tTop + 6, 2, 1, '#3a3020'); R(x + 2, tTop + 6, 2, 1, '#3a3020'); } break;
    case 'bomber': R(x - hw, tTop, L.w, 2, '#e8dcc0'); if (front){ R(x, tTop + 2, 1, L.th - 2, '#c8a040'); R(x - 3, tTop + 2, 2, 1, '#f4f0e4'); R(x + 2, tTop + 2, 2, 1, '#f4f0e4'); } R(x - hw, tTop + L.th - 2, L.w, 2, shade(L.top, -.3)); break;
    case 'sweater': for (let r = tTop + 2; r < tTop + L.th; r += 3) for (let q = -hw + (r % 2); q < hw; q += 2) R(x + q, r, 1, 1, shade(L.top, -.2)); R(x - hw - 1, tTop + L.th - 1, L.w + 2, 3, L.top); R(x - hw, tTop, L.w, 2, '#e8c070'); if (side) R(dir === 'left' ? x + hw - 1 : x - hw - 2, tTop + 1, 3, 5, '#e8c070'); break;
    case 'chef': if (front){ for (let r = 0; r < 3; r++){ R(x - 3, tTop + 2 + r * 2, 1, 1, '#9a9a9a'); R(x + 3, tTop + 2 + r * 2, 1, 1, '#9a9a9a'); } R(x - hw, tTop, L.w, 1, '#dcdcdc'); } R(x - hw, tTop + L.th - 1, L.w, 1, '#c84a3a'); for (let q = -hw; q < hw; q += 2) R(x + q, legTop, 1, 1, '#f6f2ea'); break;
    case 'vest': { const v = '#ff7a1a'; R(x - hw, tTop + 1, 4, L.th - 1, v); R(x + hw - 3 - (L.w % 2 ? 0 : 1), tTop + 1, 4, L.th - 1, v); if (dir === 'up') R(x - hw, tTop + 1, L.w, L.th - 1, v); R(x - hw, tTop + 5, L.w, 1, '#e8eef4'); R(x - hw, tTop + 8, L.w, 1, '#e8eef4'); if (side) R(x - hw, tTop + 1, L.w, L.th - 1, v), R(x - hw, tTop + 5, L.w, 1, '#e8eef4'); break; }
    case 'hazmat': R(x - hw, tTop + L.th - 2, L.w, 2, '#2a2a2a'); for (let q = -hw; q < hw; q += 3) R(x + q, tTop + L.th - 2, 1, 2, '#f0c830'); if (front){ disc(x, tTop + 4, 2, '#2a2a2a'); R(x, tTop + 4, 1, 1, '#f0c830'); } break;
    case 'track': if (front){ R(x, tTop + 1, 1, L.th - 1, '#e8f4f0'); } R(x - hw, tTop + 1, 1, L.th - 1, '#ffffff'); R(x + hw - (L.w % 2 ? 0 : 1), tTop + 1, 1, L.th - 1, '#ffffff'); break;
    case 'labcoat': { // the coat hangs past the knees
      R(x - hw, tTop + L.th - 1, L.w, Math.max(2, L.ll - 1), body); R(x - hw, tTop + L.th + L.ll - 3, L.w, 1, shade(L.top, -.15));
      if (front){ R(x - 1, tTop + 1, 3, L.th + L.ll - 3, L.pants); R(x - 4, tTop + 1, 1, 5, '#3a3a40'); R(x - 4, tTop + 6, 3, 1, '#3a3a40'); disc(x - 2, tTop + 7, 1, '#9aa0a8'); R(x + 3, tTop + 3, 2, 2, '#e04a4a'); }
      break; }
  }
  // backpack or not: the hauler carries straps, everyone else a small kit bag when facing away
  if (dir === 'up' && L.fit !== 'labcoat' && L.fit !== 'vest'){ R(x - 3, tTop + 1, 7, Math.min(6, L.th - 2), '#6a5a3a'); R(x - 3, tTop + 1, 7, 1, '#8a7a5a'); }
  // arms
  const aw = big ? 3 : 2, sw = o.moving && !working && !carry ? (st === 1 ? 1 : st === 3 ? -1 : 0) : 0;
  if (carry){ R(x - hw - aw, tTop + 2, aw, 4, sl); R(x + hw + (L.w % 2 ? 1 : 0), tTop + 2, aw, 4, sl); if (o.tools) toolIcon('fuel', x - 4, tTop); R(x - hw - aw + 1, tTop + 6, 2, 2, sk); R(x + hw, tTop + 6, 2, 2, sk); }
  else if (side){ const f = dir === 'left' ? -1 : 1, reach = working ? 3 : 0; R(x - 1 + f * reach, tTop + 2 + sw, aw + 1, Math.min(6, L.th - 1), shade(sl, -.1)); R(x - 1 + f * (reach + 1), tTop + 2 + Math.min(6, L.th - 1) + sw, aw + 1, 2, sk); }
  else { const ah = Math.min(7, L.th - 1); R(x - hw - aw, tTop + 1 + sw, aw, ah, sl); R(x + hw + (L.w % 2 ? 1 : 0), tTop + 1 - sw, aw, ah, sl); R(x - hw - aw, tTop + 1 + ah + sw, aw, 2, sk); R(x + hw + (L.w % 2 ? 1 : 0), tTop + 1 + ah - sw, aw, 2, sk);
    if (c.color && o.band) R(x - hw - aw, tTop + 3 + sw, aw, 1, c.color); }
  drawHead(c, x, tTop - 1, dir, t);
  return tTop;
}
function drawCrew(G, c, ox, oy, t, me){
  const x = Math.round(c.x * TS + ox), y = Math.round(c.y * TS + oy), L = lookOf(c);
  ell(x, y + 9, (L.w >> 1) + 2, 2, 'rgba(0,0,0,.4)');
  if (c.down > 0){ // out cold on the deck
    const len = L.th + L.ll + 2;
    R(x - 9, y, len, Math.min(9, L.w - 2), L.top); R(x - 9, y, len, 1, shade(L.top, .3)); R(x - 9 + L.th, y + 1, L.ll + 2, Math.min(9, L.w - 2) - 2, L.pants); R(x - 9 + len, y + 1, 3, 2, L.boot); R(x - 9 + len, y + 4, 3, 2, L.boot);
    R(x - 17, y - 1, 8, 8, L.skin); R(x - 17, y - 1, 3, 8, L.hair);
    const k = (t * 1.2) % 1; B.save(); B.font = '8px Silkscreen, monospace'; B.fillStyle = `rgba(255,255,255,${1 - k})`; B.fillText('z', x - 13 + k * 6, y - 6 - k * 10); B.restore();
    nameTag(c, x, y - 14, me); return;
  }
  const moving = Math.hypot(c.ix || 0, c.iy || 0) > .1;
  const st = moving ? Math.floor(c.walkT * 2.4) % 4 : 0, bob = moving && (st === 1 || st === 3) ? -1 : 0;
  const ax = Math.abs(c.fx || 0), ay = Math.abs(c.fy || 0);
  const dir = ax > ay * .9 ? (c.fx < 0 ? 'left' : 'right') : (c.fy < 0 ? 'up' : 'down');
  const hurt = c.hurtT > 0 && Math.floor(t * 12) % 2;
  const carry = c.hold === 'fuel', working = !!c.work;
  if (c.hold && !carry && dir === 'up') toolIcon(c.hold, x + 3, y + bob - 4, 1);
  const tTop = drawFigure(c, x, y, t, { dir, st, bob, moving, working, carry, hurt, tools: true, band: !c.bot && G && NET.role });
  const yb = y + bob;
  if (c.hold && !carry && dir !== 'up'){
    if (dir === 'down') toolIcon(c.hold, x + (L.w >> 1) + 1, tTop + 3, 1); else toolIcon(c.hold, dir === 'left' ? x - 13 : x + 3, tTop + 2, dir === 'left' ? -1 : 1);
  }
  if (working){
    const fx = c.fx || 1, fy = c.fy || 0, wx = c.x * TS + fx * 12, wy = c.y * TS + fy * 12 - 2;
    if (c.hold === 'weld' && Math.random() < .9){ puff(wx, wy, (Math.random() - .5) * 110, (Math.random() - .5) * 110, .22, Math.random() < .5 ? '#ffffff' : '#5fe3ff'); if (Math.random() < .3) puff(wx, wy, (Math.random() - .5) * 60, -60, .4, '#ffb84a'); }
    if (c.hold === 'ext') for (let k = 0; k < 3; k++) puff(c.x * TS + fx * 8, c.y * TS + fy * 8 - 3, fx * 110 + (Math.random() - .5) * 50, fy * 110 + (Math.random() - .5) * 50, .4, '#f0f8ff', 3);
    if (c.hold === 'wrench' && Math.random() < .25) puff(wx, wy - 4, (Math.random() - .5) * 60, -50, .3, '#ffe45c');
  }
  nameTag(c, x, Math.min(yb - 20, tTop - 12), me);
}
let showTags = false, tagAll = false;
function nameTag(c, x, y, me){
  if (me){ const b = Math.floor(performance.now() / 300) % 2; R(x - 3, y - 4 + b, 7, 2, '#ffffff'); R(x - 2, y - 2 + b, 5, 1, '#ffffff'); R(x - 1, y - 1 + b, 3, 1, '#ffffff'); R(x, y + b, 1, 1, '#ffffff'); return; }
  if (!(tagAll || (showTags && !c.bot))) return;
  const C = SIM.CAST[c.cast], label = C ? `${c.name} · ${C.role}` : c.name;
  B.save(); B.font = '8px Silkscreen, monospace'; B.textAlign = 'center'; B.textBaseline = 'bottom';
  const w = Math.ceil(B.measureText(label).width) + 4; R(x - w / 2, y - 9, w, 9, 'rgba(0,0,0,.6)');
  B.fillStyle = c.bot ? '#f6ead2' : c.color; B.fillText(label, x, y); B.restore();
}
function drawRocksBg(G, t){
  const Rk = G.rocks;
  if (Rk.left > 0 || Rk.warn > 0){
    const n = Rk.left > 0 ? 16 : 5;
    for (let k = 0; k < n; k++){ const spd = 120 + hash(k, 2) * 220, rx = BW - ((t * spd + hash(k, 1) * 3000) % (BW + 240)) + 120, ry = hash(k, 3) * BH, r = 4 + ((hash(k, 4) * 9) | 0);
      disc(rx, ry, r, '#4a3e34'); disc(rx - 1, ry - 1, Math.max(1, r - 2), '#7a6a56'); disc(rx - 2, ry - 2, Math.max(1, r - 5), '#9a8a72'); R(rx + 2, ry + 1, 3, 2, '#3a2e26'); }
  }
}
function drawRocks(G, ox, oy, t){
  for (const h of G.rocks.hits){
    const age = G.t - h.t; if (age > .8) continue;
    if (h.shield){ B.globalAlpha = (1 - age / .8) * .8; const cx = MW * TS / 2 + ox, cy = MH * TS / 2 + oy;
      B.strokeStyle = '#7ac8ff'; B.lineWidth = 3; B.beginPath(); B.ellipse(cx, cy, MW * TS * .56, MH * TS * .62, 0, 0, Math.PI * 2); B.stroke(); B.globalAlpha = 1;
      disc(h.x * TS + ox, h.y * TS + oy, Math.round(5 + age * 20), 'rgba(160,210,255,.6)'); }
    else disc(h.x * TS + ox, h.y * TS + oy, Math.round(4 + age * 28), age < .2 ? '#ffffff' : 'rgba(255,150,60,.7)');
  }
}
// small moving touches: string light twinkle, the radar
function drawLife(G, ox, oy, t){
  for (const [bx, by, x] of BULBS){ const on = (Math.floor(t * 1.5 + x * .7) % 5) !== 0 || !(G && G.power < .5); R(bx + ox - 1, by + oy - 1, 3, 3, on ? ['#ff7050', '#ffd060', '#60e0a0', '#80b0ff'][x % 4] : '#3a3430'); if (on) R(bx + ox - 1, by + oy - 1, 1, 1, '#ffffff'); }
  const rx = 43.5 * TS + ox, ry = 8 * TS + 6 + oy, a = t * 1.6;
  R(rx - 5, ry - 1, 10, 6, '#3a3430'); R(rx - 5, ry - 1, 10, 1, '#7a6a5a'); R(rx - 1, ry - 6, 2, 6, '#5c524a'); disc(rx, ry - 6, 3, '#5c524a'); line(rx, ry - 6, rx + Math.cos(a) * 11, ry - 6 + Math.sin(a) * 4, '#c8ccd0', 2); R(rx + Math.cos(a) * 11 - 1, ry - 7 + Math.sin(a) * 4, 3, 3, '#ff5a3a');
  // headlights out the nose
  B.globalAlpha = .12; for (let k = 0; k < 5; k++){ const len = 40 + k * 16; R(48 * TS + ox + k * 16, 12.5 * TS + oy - 6 - k * 6, 16, 12 + k * 12, '#fff0c0'); } B.globalAlpha = 1;
}
function drawWorld(G, ox, oy, t, meIdx, dim){
  X = B;
  if (G) drawRocksBg(G, t);
  engineFlames(G, ox, oy, t);
  B.drawImage(shipC, Math.round(ox), Math.round(oy));
  if (G){ for (const b of G.breaches) drawBreach(b, ox, oy, t); }
  // everything that stands on the deck, back to front
  const items = [];
  for (const s of STATIONS) items.push([s.y + (s.big ? 1 : 0), 0]);
  drawStations(G, ox, oy, t); drawDecor(ox, oy, t);
  if (G){
    for (const f of G.fires) drawFire(f, ox, oy, t);
    if (G.orderFx) G.orderFx(ox, oy, t);
    const order = G.crew.slice().sort((a, b) => a.y - b.y);
    drawDog(ox, oy, t);
    for (const c of order) drawCrew(G, c, ox, oy, t, c.id === meIdx && !dim);
    drawRocks(G, ox, oy, t);
  }
  partDraw(ox, oy);
  // the lights: a dim ship with warm pools, darker when the power fails
  const pw = G ? Math.max(0, Math.min(1, G.power)) : 1;
  B.drawImage(darkC, Math.round(ox), Math.round(oy));
  if (pw < .95){ B.globalAlpha = Math.min(1, (1 - pw) * 1.3); B.drawImage(darkC, Math.round(ox), Math.round(oy)); B.globalAlpha = 1; }
  B.save(); B.globalCompositeOperation = 'lighter'; B.globalAlpha = .3 + pw * .7; B.drawImage(warmC, Math.round(ox), Math.round(oy)); B.restore();
  drawLife(G, ox, oy, t);
}


/* ---------------- sound: everything is made on the spot, nothing loaded ---------------- */
let A = null;
const mVol = () => Math.max(0, Math.min(1, PREFS.vol / 100));
function audio(){
  if (A){ if (A.ctx.state === 'suspended') A.ctx.resume(); return A; }
  try {
    const ctxA = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctxA.createGain(); master.gain.value = .8 * mVol(); master.connect(ctxA.destination);
    const sfx = ctxA.createGain(); sfx.gain.value = .9; sfx.connect(master);
    const mus = ctxA.createGain(); mus.gain.value = .0; mus.connect(master);
    const nb = ctxA.createBuffer(1, ctxA.sampleRate, ctxA.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    A = { ctx: ctxA, master, sfx, mus, noise: nb, next: 0, step: 0, tnext: 0, tstep: 0 };
  } catch (e) { A = null; }
  return A;
}
function tone(f, d, type, vol, slide, dest, when){
  if (!A) return; const t = when || A.ctx.currentTime, o = A.ctx.createOscillator(), g = A.ctx.createGain();
  o.type = type || 'square'; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + d);
  g.gain.setValueAtTime(vol || .1, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g); g.connect(dest || A.sfx); o.start(t); o.stop(t + d + .02);
}
function noise(d, vol, freq, q, dest, when){
  if (!A) return; const t = when || A.ctx.currentTime, s = A.ctx.createBufferSource(), f = A.ctx.createBiquadFilter(), g = A.ctx.createGain();
  s.buffer = A.noise; f.type = 'bandpass'; f.frequency.value = freq || 1000; f.Q.value = q || 1;
  g.gain.setValueAtTime(vol || .1, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  s.connect(f); f.connect(g); g.connect(dest || A.sfx); s.start(t, Math.random() * .5); s.stop(t + d + .02);
}
const SFX = {
  pick(){ tone(660, .06, 'square', .06); tone(990, .08, 'square', .05, 0, null, A.ctx.currentTime + .05); },
  fuel(){ tone(220, .25, 'triangle', .12, 660); noise(.3, .05, 2000, 2); },
  done(){ tone(523, .08, 'square', .06); tone(784, .12, 'square', .06, 0, null, A.ctx.currentTime + .07); },
  weld(){ noise(.06, .05, 3500 + Math.random() * 2000, 3); },
  spray(){ noise(.08, .05, 6000, .7); },
  fix(){ if (Math.random() < .25) tone(180 + Math.random() * 60, .05, 'square', .05); },
  vent(){ noise(.1, .04, 1200, .5); },
  helm(){},
  nav(){ tone(560, .03, 'square', .035); },
  mgok(){ tone(740 + Math.random() * 80, .06, 'square', .06); tone(1110, .07, 'square', .04, 0, null, A.ctx.currentTime + .05); },
  mgbad(){ tone(150, .14, 'square', .07, 90); },
  breach(){ noise(.6, .18, 400, .6); tone(90, .5, 'sawtooth', .08, 40); },
  fire(){ noise(.5, .12, 900, .8); },
  fault(){ tone(300, .1, 'square', .08); tone(200, .18, 'square', .08, 0, null, A.ctx.currentTime + .1); noise(.15, .06, 2500, 4); },
  rocks(){ for (let i = 0; i < 3; i++) tone(880, .12, 'square', .07, 0, null, A.ctx.currentTime + i * .18); },
  hit(){ noise(.45, .25, 200, .5); tone(70, .4, 'sine', .2, 30); },
  shield(){ tone(1200, .25, 'sine', .06, 400); },
  down(){ tone(400, .5, 'triangle', .08, 100); },
  info(){ tone(880, .08, 'triangle', .05); },
  over(){ [392, 330, 262, 196].forEach((f, i) => tone(f, .35, 'square', .08, 0, null, A.ctx.currentTime + i * .28)); },
  klax(){ tone(520, .22, 'sawtooth', .05); tone(390, .22, 'sawtooth', .05, 0, null, A.ctx.currentTime + .24); },
};
const sfx = k => { if (A && SFX[k] && !(document.hidden && !PREFS.bg)) try { SFX[k](); } catch (e) {} };
// ship music: a low pulse that speeds up when things get bad
function musicTick(G){
  if (!A) return; const now = A.ctx.currentTime;
  const playing = PREFS.mus && G && !G.over && MODE === 'play' && !(document.hidden && !PREFS.bg);
  A.mus.gain.setTargetAtTime(playing ? .35 : 0, now, .3);
  if (!playing){ A.next = 0; return; }
  const danger = Math.max(0, 1 - Math.min(G.alt, G.hull, G.o2 * 1.2, 100) / 60);
  const spb = .3 - danger * .1;
  if (A.next < now) A.next = now + .05;
  const BASS = [45, 45, 52, 45, 48, 45, 43, 50], ARP = [69, 72, 76, 72, 67, 71, 74, 71];
  while (A.next < now + .25){
    const s = A.step++, f = n => 440 * Math.pow(2, (n - 69) / 12);
    if (s % 2 === 0) tone(f(BASS[(s >> 2) % 8]), spb * 1.6, 'triangle', .16, 0, A.mus, A.next);
    if (s % 4 === 1 && danger > .2) tone(f(ARP[s % 8] + 12), spb * .8, 'square', .03 + danger * .03, 0, A.mus, A.next);
    if (s % 8 === 4) noise(.08, .05, 6000, 1, A.mus, A.next);
    if (s % 2 === 1) tone(f(ARP[(s >> 1) % 8]), spb * .9, 'square', .025, 0, A.mus, A.next);
    A.next += spb;
  }
}
// title music
const TM = { on: PREFS.tmus !== false, g: null };
function titleMusicTick(){
  if (!A) return; const now = A.ctx.currentTime;
  if (!TM.g){ TM.g = A.ctx.createGain(); TM.g.gain.value = 0; TM.g.connect(A.master); }
  const on = TM.on && MODE === 'title' && !(document.hidden && !PREFS.bg);
  TM.g.gain.setTargetAtTime(on ? .5 : 0, now, .4);
  if (!on){ A.tnext = 0; return; }
  if (A.tnext < now) A.tnext = now + .05;
  const CH = [[57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67], [52, 56, 59, 64]], ORD = [0, 2, 1, 3, 2, 1, 3, 2], f = n => 440 * Math.pow(2, (n - 69) / 12);
  while (A.tnext < now + .3){
    const s = A.tstep++, ch = CH[(s >> 4) % 4];
    tone(f(ch[ORD[s % 8]] + 12), .22, 'square', .035, 0, TM.g, A.tnext);
    if (s % 8 === 0) tone(f(ch[0] - 12), 1.1, 'triangle', .14, 0, TM.g, A.tnext);
    if (s % 16 === 10) tone(f(ch[3] + 24), .5, 'sine', .04, 0, TM.g, A.tnext);
    A.tnext += .16;
  }
}

/* ---------------- controls ---------------- */
const keys = new Set(); let usePress = false, dropPress = false;
const isTyping = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'); };
addEventListener('keydown', e => {
  audio();
  if (isTyping()) return;
  setInk('key');
  const k = e.key.toLowerCase();
  if (k === 'escape'){ if (!askEl.hidden && askOn && askOn.esc !== false && askOn.esc != null){ askBack(); return; } if (!$('whatsNew').hidden){ newClose(); return; } if (!$('settings').hidden){ closeSettings(); return; } if (MODE === 'play') togglePause(); return; }
  if (k === 'p' && MODE === 'play'){ togglePause(); return; }
  if ([' ', 'e', 'enter'].includes(k)){ if (!keys.has('use')) usePress = true; keys.add('use'); if (MODE === 'play') e.preventDefault(); return; }
  if (k === 'q'){ dropPress = true; return; }
  if (k === 'tab' && MODE === 'play'){ tagAll = !tagAll; e.preventDefault(); return; }
  keys.add(k); if (MODE === 'play' && k.startsWith('arrow')) e.preventDefault();
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); if ([' ', 'e', 'enter'].includes(k)) keys.delete('use'); else keys.delete(k); });
addEventListener('blur', () => keys.clear());
function readInput(){
  let ix = 0, iy = 0;
  if (keys.has('a') || keys.has('arrowleft')) ix -= 1; if (keys.has('d') || keys.has('arrowright')) ix += 1;
  if (keys.has('w') || keys.has('arrowup')) iy -= 1; if (keys.has('s') || keys.has('arrowdown')) iy += 1;
  let use = keys.has('use') || touch.use;
  // the controller: left stick or d-pad walks, Cross / A uses (presses are counted in padTick)
  if (PAD.on){ ix += PAD.ax; iy += PAD.ay;
    if (PAD.b[14]) ix -= 1; if (PAD.b[15]) ix += 1; if (PAD.b[12]) iy -= 1; if (PAD.b[13]) iy += 1;
    if (PAD.b[0] && !PAD.hold0) use = true; }
  ix += touch.x; iy += touch.y;
  const m = Math.hypot(ix, iy); if (m > 1){ ix /= m; iy /= m; }
  const out = { ix, iy, use, press: usePress, drop: dropPress }; usePress = false; dropPress = false; return out;
}
// touch: a stick on the left, Use and Drop on the right
const touch = { x: 0, y: 0, use: false, id: null };
const touchUI = $('touch'), stick = $('stick'), knob = $('stickKnob');
let hadTouch = false;
addEventListener('touchstart', () => { setInk('touch'); if (!hadTouch){ hadTouch = true; touchShow(); } }, { passive: true });
function touchShow(){ const on = PREFS.touch === 'on' || (PREFS.touch === 'auto' && INK !== 'pad' && (hadTouch || (matchMedia && matchMedia('(pointer:coarse)').matches))); touchUI.hidden = !(on && MODE === 'play'); }
function stickMove(e){ const r = stick.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2); const m = Math.hypot(dx, dy); if (m > 1){ dx /= m; dy /= m; } touch.x = Math.abs(dx) < .15 ? 0 : dx; touch.y = Math.abs(dy) < .15 ? 0 : dy; knob.style.transform = `translate(${dx * 34}px,${dy * 34}px)`; }
stick.addEventListener('pointerdown', e => { audio(); touch.id = e.pointerId; stick.setPointerCapture(e.pointerId); stickMove(e); });
stick.addEventListener('pointermove', e => { if (e.pointerId === touch.id) stickMove(e); });
const stickEnd = e => { if (e.pointerId !== touch.id) return; touch.id = null; touch.x = touch.y = 0; knob.style.transform = ''; };
stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);
const tUse = $('tUse');
tUse.addEventListener('pointerdown', e => { audio(); touch.use = true; usePress = true; tUse.classList.add('on'); tUse.setPointerCapture(e.pointerId); });
const useEnd = () => { touch.use = false; tUse.classList.remove('on'); }; tUse.addEventListener('pointerup', useEnd); tUse.addEventListener('pointercancel', useEnd);
$('tDrop').addEventListener('pointerdown', () => { dropPress = true; });

/* ---------------- controller: DualSense, Xbox and most others, through the browser ----------------
   Play: left stick or d-pad walks, Cross / A uses, Circle / B (or Square / X) drops and backs out of a job game,
   Triangle / Y shows names and roles, Options / Menu pauses.
   Menus: stick or d-pad moves between buttons, left and right change a setting, Cross presses, Circle goes back. */
const PAD = { on: false, kind: 'gen', rest: {}, b: [], ax: 0, ay: 0, hold0: false, nav: null, navT: 0 };
function setInk(k){ if (INK === k) return; INK = k; document.body.classList.toggle('padnav', k === 'pad'); ordLast = ''; touchShow(); }
// button names on screen match the controller in hand. Buttons go by where they sit, so the bottom face button always uses.
const PADNAMES = { sony: { use: '✕', drop: '○', tag: '△', pause: 'Options' }, xbox: { use: 'A', drop: 'B', tag: 'Y', pause: 'Menu' }, nin: { use: 'B', drop: 'A', tag: 'X', pause: '+' }, gen: { use: 'A', drop: 'B', tag: 'Y', pause: 'Start' } };
const padN = () => PADNAMES[PAD.kind] || PADNAMES.gen;
// the pixel font has no button symbols, so words drawn on the ship spell them out
const cvsTxt = s => String(s).replace(/✕/g, 'X').replace(/○/g, 'O').replace(/△/g, 'Triangle');
const ctl = () => INK === 'pad' ? 'pad' : touchUI.hidden ? 'key' : 'touch';
function padList(){ try { return navigator.getGamepads ? [...navigator.getGamepads()].filter(g => g && g.connected !== false) : []; } catch (e) { return []; } }
function padRead(){
  const gps = padList(), b = []; let ax = 0, ay = 0;
  for (const gp of gps){
    gp.buttons.forEach((bt, i) => { if (bt && (bt.pressed || bt.value > .5)) b[i] = true; });
    const x = +gp.axes[0] || 0, y = +gp.axes[1] || 0; if (Math.hypot(x, y) > Math.hypot(ax, ay)){ ax = x; ay = y; }
    if (gp.mapping !== 'standard') padOdd(gp, b);
    padKind(gp.id);
  }
  const m = Math.hypot(ax, ay); if (m < .25){ ax = 0; ay = 0; } else { const k = Math.min(1, (m - .25) / .65) / m; ax *= k; ay *= k; } // dead zone, then full speed near the rim
  const e = []; for (let i = 0; i < 18; i++) e[i] = !!b[i] && !PAD.b[i];
  PAD.b = b; PAD.ax = ax; PAD.ay = ay; PAD.on = gps.length > 0;
  if (!b[0]) PAD.hold0 = false;
  if (e.some(Boolean) || ax || ay){ setInk('pad'); if (e.some(Boolean)) audio(); }
  return e;
}
function padKind(id){ id = String(id || '');
  PAD.kind = /xbox|045e|xinput/i.test(id) ? 'xbox' : /057e|nintendo|pro controller|joy-con/i.test(id) ? 'nin' : /054c|sony|dualsense|dualshock|playstation|^wireless controller/i.test(id) ? 'sony' : 'gen'; }
// pads without the standard layout often put the d-pad on axes 6 and 7, or on one "hat" axis. Read them against where they rest.
function padOdd(gp, b){
  const ax = gp.axes, rest = PAD.rest[gp.index] || (PAD.rest[gp.index] = Array.from(ax));
  const moved = i => ax.length > i && Math.abs((+ax[i] || 0) - (+rest[i] || 0)) > .5;
  if (moved(6)){ if (ax[6] < 0) b[14] = true; else b[15] = true; }
  if (moved(7)){ if (ax[7] < 0) b[12] = true; else b[13] = true; }
  if (ax.length > 9 && Math.abs(ax[9]) <= 1.01 && moved(9)){ const k = Math.round((ax[9] + 1) / 2 * 7) % 8; // 0 up, going clockwise
    if (k === 7 || k <= 1) b[12] = true; if (k >= 1 && k <= 3) b[15] = true; if (k >= 3 && k <= 5) b[13] = true; if (k >= 5 && k <= 7) b[14] = true; }
}
addEventListener('gamepadconnected', e => { padKind(e.gamepad && e.gamepad.id); setInk('pad'); const n = padN(); toast(`Controller connected. ${n.use} uses, ${n.drop} backs out, ${n.pause} pauses.`, 3600); if (MODE === 'title' && !askOn && !menuLayer().contains(document.activeElement)) navFocus($('startBtn')); });
// moving the mouse hands control back to it
addEventListener('mousemove', e => { if (INK === 'pad' && Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0) > 3) setInk('key'); });
addEventListener('gamepaddisconnected', () => { if (!padList().length){ setInk(hadTouch ? 'touch' : 'key'); if (MODE === 'play' && !paused && !NET.role && G && !G.over) togglePause(); toast('Controller disconnected.'); } });
// a short buzz in the controller's hands
function rumble(ms, lo, hi){
  if (!PREFS.rumble || INK !== 'pad') return;
  for (const gp of padList()){ const v = gp.vibrationActuator; if (v && v.playEffect) try { const r = v.playEffect('dual-rumble', { duration: ms, weakMagnitude: lo, strongMagnitude: hi }); if (r && r.catch) r.catch(() => {}); } catch (e) {} }
}
// which menu has the controller, if any
function menuLayer(){
  if (!askEl.hidden) return askEl;
  if (MODE === 'title' && !$('whatsNew').hidden) return $('whatsNew');
  if (!setEl.hidden) return setEl;
  if (!$('lobby').hidden) return $('lobby');
  if (MODE === 'title' && !$('start').hidden) return $('start');
  return null;
}
const navable = L => [...L.querySelectorAll('button, select, input')].filter(el => !el.disabled && !el.closest('[hidden]') && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
function navFocus(el){ if (!el) return; try { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {} }
function navCur(L){ const a = document.activeElement; return a && L.contains(a) && navable(L).includes(a) ? a : null; }
function navMove(L, d){
  const cur = navCur(L), all = navable(L);
  if (!cur){ navFocus(all[0]); return; }
  if ((d === 'L' || d === 'R') && (cur.tagName === 'SELECT' || cur.type === 'range')){ navNudge(cur, d === 'R' ? 1 : -1, false); return; }
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bs = 1e9;
  for (const el of all){ if (el === cur) continue;
    const q = el.getBoundingClientRect(), x = q.left + q.width / 2 - cx, y = q.top + q.height / 2 - cy;
    const main = d === 'U' ? -y : d === 'D' ? y : d === 'L' ? -x : x, side = d === 'U' || d === 'D' ? Math.abs(x) : Math.abs(y);
    if (main <= 4) continue;
    const sc = main + side * (d === 'U' || d === 'D' ? .6 : 2.5); if (sc < bs){ bs = sc; best = el; } }
  if (best){ navFocus(best); sfx('nav'); }
}
// left/right on a setting, or Cross on a list setting: step its value
function navNudge(el, dir, wrap){
  if (el.tagName === 'SELECT'){ const n = el.options.length; let i = el.selectedIndex + dir; if (wrap) i = (i + n) % n; else i = Math.max(0, Math.min(n - 1, i)); if (i === el.selectedIndex) return; el.selectedIndex = i; el.dispatchEvent(new Event('change', { bubbles: true })); }
  else { const st = +el.step || 1, v = Math.max(+el.min || 0, Math.min(+el.max || 100, +el.value + dir * st)); if (v === +el.value) return; el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }
  sfx('nav');
}
function askBack(){ const a = askOn; if (!a) return; askPick(typeof a.esc === 'number' ? a.esc : a.opts.length - 1); }
// every frame: read the controller, then let the open menu have it, or the game
function padTick(dt){
  const e = padRead(); if (!PAD.on) return;
  const L = menuLayer();
  if (L){
    if (e[0]){ PAD.hold0 = true; const el = navCur(L);
      if (!el) navFocus(navable(L)[0]);
      else if (el.tagName === 'SELECT') navNudge(el, 1, true);
      else if (el.tagName === 'INPUT' && el.type !== 'range') el.focus();
      else if (el.type !== 'range') el.click(); }
    else if (e[1]){ if (L === askEl){ if (askOn && askOn.esc !== false && askOn.esc != null) askBack(); } else if (L === setEl) closeSettings(); else if (L.id === 'whatsNew') newClose(); else if (L.id === 'lobby') $('lobbyBack').click(); }
    else if (e[9]){ if (L === setEl) closeSettings(); else if (L === askEl && askOn && askOn.pause) togglePause(); else if (MODE === 'title') openSettings(); }
    let d = null;
    if (PAD.b[12]) d = 'U'; else if (PAD.b[13]) d = 'D'; else if (PAD.b[14]) d = 'L'; else if (PAD.b[15]) d = 'R';
    else if (Math.hypot(PAD.ax, PAD.ay) > .45) d = Math.abs(PAD.ax) > Math.abs(PAD.ay) ? (PAD.ax < 0 ? 'L' : 'R') : (PAD.ay < 0 ? 'U' : 'D');
    if (d !== PAD.nav){ PAD.nav = d; PAD.navT = .36; if (d) navMove(L, d); }
    else if (d){ PAD.navT -= dt; if (PAD.navT <= 0){ PAD.navT = .13; navMove(L, d); } }
    return;
  }
  PAD.nav = null;
  if (MODE !== 'play') return;
  if (e[0] && !PAD.hold0) usePress = true;
  if (e[1] || e[2]) dropPress = true;
  if (e[3] || e[8]) tagAll = !tagAll;
  if (e[9]) togglePause();
}

/* ---------------- cards and toasts ---------------- */
const askEl = $('askCard'); let askOn = null;
function ask(title, text, opts, esc){
  askEl.querySelectorAll('.portrait').forEach(e => e.remove());
  askOn = { opts, esc }; $('askT').textContent = title; $('askP').textContent = text;
  const box = $('askB'); box.textContent = '';
  opts.forEach((o, i) => { const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = o.label; if (o.quiet) bt.className = 'quiet'; bt.addEventListener('click', ev => { ev.stopPropagation(); askPick(i); }); box.appendChild(bt); });
  askEl.hidden = false; try { box.firstChild.focus({ preventScroll: true }); } catch (e) {}
}
function askPick(i){ const a = askOn; if (!a) return; askOn = null; askEl.hidden = true; const o = a.opts[i]; if (o && o.fn) o.fn(); }
let toastT = 0;
function toast(msg, ms){ const t = $('toast'); t.textContent = msg; t.dataset.show = 'true'; clearTimeout(toastT); toastT = setTimeout(() => { t.dataset.show = 'false'; }, ms || 2600); }

/* ---------------- runs ---------------- */
let MODE = 'title', G = null, ME = 0, paused = false, demo = null, lastEv = 0, devFast = false, botMe = false, seatsPick = SIM.CREW_SEATS;
const hud = $('hud'), dock = $('dock');
function startRun(seats, humans, me){
  audio();
  G = SIM.newGame(seats, humans); ME = me || 0; lastEv = 0; paused = false; PT.length = 0;
  if (!humans){ G.crew[0].bot = false; G.crew[0].name = myName() || SIM.CAST[G.crew[0].cast].name; }
  MGO = null; DOG.x = 36.5; DOG.y = 16.5; DOG.path = null; DOG.said = '';
  if (NET.role !== 'guest') setTimeout(() => { if (G && MODE === 'play' && !G.script && !G.roleShown){ G.roleShown = true; roleCard(); } }, 0);
  MODE = 'play'; $('start').hidden = true; $('whatsNew').hidden = true; $('lobby').hidden = true; closeSettings(); askEl.hidden = true; askOn = null;
  hud.hidden = false; dock.hidden = false; touchShow(); resize();
  const m = G.crew[ME]; camX = m.x * TS; camY = m.y * TS;
  if (!G.script) toast(humans && humans.length > 1 ? 'All aboard. Keep her flying!' : 'Follow the job box at the top. Keep her flying!', 3200);
}
// who you are this run, and what your knack is
function roleCard(){
  const me = G && (G.crew.find(c => c.id === ME) || G.crew[ME]); if (!me) return;
  const C = SIM.CAST[me.cast]; if (!C) return;
  const solo = !NET.role, named = me.name !== C.name;
  const others = G.crew.filter(c => c !== me).map(c => `${c.name} the ${SIM.CAST[c.cast].role.toLowerCase()}`).join(', ');
  if (solo) paused = true;
  ask(named ? `${me.name}, you're ${C.name} the ${C.role}` : `You're ${C.name}, the ${C.role}`, `${C.perk} Aboard with you: ${others}.`,
    [{ label: "Let's go", fn: () => { paused = false; } }].concat(solo ? [{ label: 'Someone else', quiet: true, fn: () => { SIM.setCast(G, me, (me.cast + 1) % SIM.CAST.length); roleCard(); } }] : []), solo ? false : true);
  askEl.insertBefore(castPortrait(me.cast), askEl.firstChild);
}
function toTitle(){
  if (NET.role === 'host') netSend({ k: 'title' });
  MODE = 'title'; G = null; paused = false; MGO = null; ordEl.hidden = true; ordLast = ''; $('start').hidden = false; hud.hidden = true; dock.hidden = true; askEl.hidden = true; askOn = null; closeSettings(); touchShow(); showBest(); resize(); if (INK === 'pad') navFocus($('startBtn'));
}
function togglePause(){
  if (MODE !== 'play' || !G || G.over) return;
  if (NET.role){ openSettings(); return; } // co-op never pauses
  paused = !paused; $('btnPause').textContent = paused ? 'Resume' : 'Pause';
  if (paused) pauseCard();
  else if (askOn){ askEl.hidden = true; askOn = null; }
}
function pauseCard(){ ask('Paused', 'The ship waits for you.', [{ label: 'Resume', fn: () => togglePause() }, { label: 'Settings', fn: () => { openSettings(); } }, { label: 'Quit to title', quiet: true, fn: () => toTitle() }], 0); askOn.pause = true; }
function gameOver(){
  sfx('over');
  const run = { t: Math.floor(G.t), km: Math.floor(G.dist), crew: G.crew.length, co: !!NET.role, when: Date.now() };
  let rank = -1;
  { BEST.push(run); BEST.sort((a, b) => b.t - a.t); BEST = BEST.slice(0, 5); rank = BEST.indexOf(run); bestSave(); }
  const s = G.stats;
  const txt = `${G.over.text} You kept her flying for ${fmtT(G.t)} and ${Math.floor(G.dist).toLocaleString()} km. Breaches welded ${s.weld}, fires out ${s.fires}, repairs ${s.fixes}, fuel canisters ${s.fuel}, asteroids blocked ${s.blocked}.${rank === 0 ? ' Your best run yet!' : ''}`;
  const again = NET.role === 'guest' ? [] : [{ label: 'Fly again', fn: () => { if (NET.role === 'host') hostLaunch(); else startRun(seatsPick); } }];
  ask('The ship went down', txt, again.concat([{ label: 'Title screen', quiet: NET.role !== 'guest', fn: () => { if (NET.role === 'guest') netLeave(); toTitle(); } }]));
}
function myName(){ try { return (localStorage.getItem(NAME_K) || '').slice(0, 14); } catch (e) { return ''; } }

/* ---------------- HUD ---------------- */
let hudT = 0, klaxT = 0;
const meterEls = { alt: $('mAlt'), hull: $('mHull'), o2: $('mO2'), power: $('mPow'), fuel: $('mFuel') };
function hudTick(dt){
  hudT -= dt; if (hudT > 0 || !G) return; hudT = .1;
  const v = { alt: G.alt, hull: G.hull, o2: G.o2, power: G.power * 100, fuel: G.fuel };
  for (const k in meterEls){ const el = meterEls[k]; el.querySelector('i').style.width = Math.max(0, Math.min(100, v[k])) + '%'; el.classList.toggle('low', v[k] < 25 && PREFS.flash); }
  const meC = G.crew.find(c => c.id === ME), myRole = meC && SIM.CAST[meC.cast] ? ` · ${SIM.CAST[meC.cast].role}` : '';
  $('hudSub').textContent = `${G.script ? 'First shift' : NET.role ? 'Co-op' : 'Endless'}${myRole} · ${fmtT(G.t)} · ${Math.floor(G.dist).toLocaleString()} km`;
  ordersTick();
  // the klaxon when something is about to give
  const low = Math.min(G.alt, G.hull, G.o2);
  klaxT -= .1; if (low < 20 && !G.over && PREFS.klax && klaxT <= 0 && MODE === 'play' && !paused){ klaxT = 2.4; sfx('klax'); }
}

/* ---------------- one frame ---------------- */
let last = performance.now(), acc = 0, lastDraw = 0;
const STEP = 1 / 60;
function frame(now){
  requestAnimationFrame(frame);
  const fps = +PREFS.fps || 0;
  if (fps && now - lastDraw < 1000 / fps - 1.5) return;
  let dt = Math.min(.1, (now - last) / 1000); last = now; lastDraw = now;
  if (A){ musicTick(G); titleMusicTick(); }
  padTick(dt);
  if (MODE === 'title'){ titleFrame(dt); return; }
  if (!G) return;
  // simulate (solo and host); guests only draw what the host sends
  if (NET.role !== 'guest' && !paused && !G.over){
    const inp = readInput();
    const me = G.crew[ME];
    if (me && !botMe){
      me.bot = false; me.mini = PREFS.mini !== false;
      let held = mgTick(dt, inp);
      if (!held && inp.press){ const p = mgWant(me); if (p){ mgOpen(p); held = true; } }
      me.mg = MGO ? MGO.key : null;
      if (held) Object.assign(me, { ix: 0, iy: 0, use: false });
      else { Object.assign(me, { ix: inp.ix, iy: inp.iy, use: inp.use }); if (inp.press) me.press = true; if (inp.drop) me.drop = true; }
    }
    else if (me && botMe){ me.bot = true; me.mini = false; me.mg = null; MGO = null; }
    for (const c of G.crew) if (c.peer && NET.inputs[c.peer]){ const q = NET.inputs[c.peer]; c.ix = q.ix; c.iy = q.iy; c.use = q.use; c.mini = !!q.mini; c.mg = q.mg || null; if (q.press){ c.press = true; q.press = false; } if (q.drop){ c.drop = true; q.drop = false; } }
    acc += dt * (devFast ? 3 : 1);
    let n = 0; while (acc >= STEP && n < 12){ SIM.step(G, STEP); acc -= STEP; n++; for (const c of G.crew) if (c.sfx && (c.id === ME || Math.random() < .3)){ playCrewSfx(c); } }
    if (NET.role === 'host') netHostTick(dt);
    if (G.over && !G.overShown){ G.overShown = true; if (NET.role === 'host') netSnap(true); gameOver(); }
  } else if (NET.role === 'guest' && !G.over){ netGuestTick(dt); }
  else if (NET.role === 'guest' && G.over && !G.overShown){ G.overShown = true; gameOver(); }
  // news from the ship
  for (const e of G.events) if (e.t > lastEv){ lastEv = e.t; toast(e.text); sfx(e.kind); if (e.kind === 'breach' || e.kind === 'fault') shake(.25); }
  const hits = G.rocks.hits; if (hits.length && hits[hits.length - 1].t !== frame.lastHit){ const h = hits[hits.length - 1]; frame.lastHit = h.t; if (G.t - h.t < .5){ sfx(h.shield ? 'shield' : 'hit'); if (!h.shield) shake(.5); } }
  if (G.script && !paused && !G.over) tutTick(dt);
  if (!paused) dogTick(G, dt);
  partStep(dt); hudTick(dt);
  draw(dt, now / 1000);
}
let csfxT = 0;
function playCrewSfx(c){ const k = c.sfx; c.sfx = null; if (k === 'done' || k === 'pick' || k === 'fuel') sfx(k); else { csfxT -= STEP; if (csfxT <= 0){ csfxT = .07; sfx(k); } } }
function shake(s){ rumble(Math.round(160 + s * 500), .5, Math.min(1, s * 1.6)); if (PREFS.shake && !RM) shakeT = Math.max(shakeT, s); }
function draw(dt, t){
  X = B; B.imageSmoothingEnabled = false;
  drawSpace(G, dt);
  const me = G.crew[ME];
  let tx = MW * TS / 2 - 8, ty = MH * TS / 2 + 4;
  if (follow && me){ tx = me.x * TS; ty = me.y * TS; }
  camX += (tx - camX) * Math.min(1, dt * 6); camY += (ty - camY) * Math.min(1, dt * 6);
  if (!follow){ camX = tx; camY = ty; }
  let sx = 0, sy = 0; if (shakeT > 0){ shakeT -= dt; sx = (Math.random() - .5) * 6 * shakeT * 4; sy = (Math.random() - .5) * 6 * shakeT * 4; }
  const ox = Math.round(BW / 2 - camX + sx), oy = Math.round(BH / 2 - camY + sy + (follow ? 0 : 8));
  drawWorld(G, ox, oy, t, ME);
  if (me && !me.down && MODE === 'play'){ drawClue(me, ox, oy, t); orderMark(me, ox, oy, t, dt); if (!MGO) prompt(me, ox, oy, t); }
  if (PREFS.arrows) edgeArrows(ox, oy, t);
  if (me && MODE === 'play') mgDraw(me, ox, oy, t);
  // red alarm wash
  const low = Math.min(G.alt, G.hull, G.o2);
  if (low < 25 && PREFS.flash && !G.over){ const k = (25 - low) / 25 * (.5 + .5 * Math.sin(t * 6)); B.fillStyle = `rgba(255,30,40,${k * .22})`; B.fillRect(0, 0, BW, BH); }
  if (paused){ B.fillStyle = 'rgba(0,0,0,.45)'; B.fillRect(0, 0, BW, BH); }
  ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(buf, 0, 0, BW, BH, 0, 0, BW * P * DPR, BH * P * DPR);
}
// what the local player can do right here
function prompt(me, ox, oy, t){
  const p = SIM.pick(G, me);
  let near = p;
  if (!near){ // nothing usable: say what's close and what it needs
    let best = null, bd = 1e9; for (const tg of SIM.targets(G)){ const d = Math.hypot(tg.x - me.x, tg.y - me.y); if (d < tg.reach + .3 && d < bd){ const n = SIM.need(G, me, tg); if (n){ bd = d; best = { t: tg, n }; } } }
    near = best;
  }
  if (!near) return;
  const n = near.n, game = PREFS.mini !== false && MG_FOR[near.t.kind] && (n.hold || n.act === 'deliver'), hold = n.hold && !game;
  const key = n.act ? (hold ? 'Hold ' : '') + useKey() : '';
  let txt = cvsTxt((key ? key + ': ' : '') + n.label);
  if (!n.act && n.tool && n.tool !== 'fuel') txt += ` (racks in ${TOOL_AT[n.tool].replace(/^the /, '')})`;
  const x = Math.round(near.t.x * TS + ox), y = Math.round(near.t.y * TS + oy - (near.t.st && near.t.st.big ? 30 : 16));
  B.save(); B.font = '8px Silkscreen, monospace'; B.textAlign = 'center'; B.textBaseline = 'middle';
  const w = Math.ceil(B.measureText(txt).width) + 8;
  const bx = Math.max(2, Math.min(BW - w - 2, x - w / 2));
  R(bx - 1, y - 7, w + 2, 14, '#1a120c'); R(bx, y - 6, w, 12, n.act ? '#ffb84a' : '#3a2a1e'); R(bx, y - 6, w, 1, n.act ? '#ffe0a0' : '#6a4a30'); R(bx, y + 5, w, 1, n.act ? '#b07020' : '#22180f');
  B.fillStyle = n.act ? '#2a1606' : '#f4e4c0'; B.fillText(txt, bx + w / 2, y + .5); B.restore();
}
function edgeArrows(ox, oy, t){
  const pts = [];
  for (const b of G.breaches) pts.push([b.x + .5, b.y + .5, '#8a96c8']);
  for (const f of G.fires) pts.push([f.x + .5, f.y + .5, '#ff7a3c']);
  for (const s of STATIONS) if (s.kind === 'sys' && G.sys[s.sys] < 50) pts.push([s.x + .5, s.y + .5, '#ffe45c']);
  if (G.heat > 80) pts.push([21.5, 4.5, '#ff4040']);
  const me = G.crew[ME], od = me && me.order; if (od && od.x !== undefined) pts.push([od.x, od.y, '#ffb84a', 1]);
  const cl = me && empathOf(G) === me ? clueNow() : null; if (cl) pts.push([cl.x, cl.y, '#c89aff']);
  for (const [x, y, c, big] of pts){
    const sx = x * TS + ox, sy = y * TS + oy; if (sx > 6 && sy > 30 && sx < BW - 6 && sy < BH - 40) continue;
    const ax = Math.max(8, Math.min(BW - 8, sx)), ay = Math.max(34, Math.min(BH - 44, sy));
    const a = Math.atan2(sy - ay, sx - ax), b = Math.floor(t * 4) % 2;
    const z = big ? 2 : 1; if (big){ disc(ax, ay, 7, 'rgba(26,18,12,.8)'); }
    for (let k = 0; k < 5; k++) R(ax + Math.cos(a) * (k - 2) * 1.5 * z - z, ay + Math.sin(a) * (k - 2) * 1.5 * z - z, (3 - Math.abs(k - 2) * .5 + b) * z, 3 * z, c);
  }
}

/* ---------------- orders: the job box up top, dots on the floor to the job, and a bracket on it ---------------- */
const ordEl = $('orders'), ordWho = $('ordWho'), ordTxt = $('ordTxt'), ordSkip = $('ordSkip');
const useKey = () => ({ pad: padN().use, key: 'E', touch: 'Use' })[ctl()];
const fillKeys = s => String(s || '').replace(/\{hold\}/g, PREFS.mini !== false ? 'press' : 'hold').replace(/\{Hold\}/g, PREFS.mini !== false ? 'Press' : 'Hold').replace(/\{game\}/g, PREFS.mini !== false ? ' A small welding game pops up: do what its last line says.' : '').replace(/\{use\}/g, useKey()).replace(/\{drop\}/g, ({ pad: padN().drop, key: 'Q', touch: 'Drop' })[ctl()]).replace(/\{move\}/g, ({ pad: 'the left stick', key: 'WASD or the arrow keys', touch: 'the stick' })[ctl()]);
let ordLast = '';
function ordersTick(){
  const me = G && G.crew[ME];
  if (!G || MODE !== 'play' || !me || G.over){ ordEl.hidden = true; return; }
  const tut = G.script && G.script.say;
  const text = tut ? fillKeys(G.script.say) : me.order ? fillKeys(me.order.text) : '';
  if (!text){ ordEl.hidden = true; document.documentElement.style.removeProperty('--tt'); return; }
  ordEl.hidden = false; ordSkip.hidden = !G.script;
  ordWho.textContent = tut ? 'Maggie, foreman' : me.down > 0 ? 'Out cold' : (me.order && me.order.x === undefined ? 'All clear' : 'Your job');
  ordEl.classList.toggle('calm', !tut && !!me.order && me.order.x === undefined);
  ordEl.classList.toggle('tut', !!tut);
  const hb = hud.getBoundingClientRect().bottom; ordEl.style.top = Math.round(hb + 6) + 'px';
  document.documentElement.style.setProperty('--tt', Math.round(ordEl.getBoundingClientRect().bottom + 8) + 'px');
  if (text !== ordLast){ ordLast = text; ordTxt.textContent = text; ordEl.classList.remove('fresh'); void ordEl.offsetWidth; ordEl.classList.add('fresh'); }
}
const OM = { t: 0, path: null, key: '' };
function orderMark(me, ox, oy, t, dt){
  const od = me.order; if (!od || od.x === undefined) { OM.path = null; return; }
  const k = od.x + ',' + od.y;
  OM.t -= dt;
  if (OM.t <= 0 || OM.key !== k){ OM.t = .35; OM.key = k; OM.path = SIM.bfs(Math.floor(me.x), Math.floor(me.y), (x, y) => Math.hypot(x + .5 - od.x, y + .5 - od.y) < 1.5); }
  const far = Math.hypot(me.x - od.x, me.y - od.y) > 2.2;
  // dots on the floor
  if (far && OM.path){
    const ph = Math.floor(t * 6);
    for (let i = 0; i < OM.path.length; i++){ const [x, y] = OM.path[i], px = Math.round((x + .5) * TS + ox), py = Math.round((y + .5) * TS + oy);
      if (i === OM.path.length - 1) break;
      const nx = OM.path[i + 1] ? OM.path[i + 1][0] - x : 0, ny = OM.path[i + 1] ? OM.path[i + 1][1] - y : 0, lit = ((i - ph) % 4 + 4) % 4 === 0, c = lit ? '#fff4c0' : '#ffb84a';
      // a little arrow on each tile, pointing the way
      R(px - 4, py - 4, 8, 8, 'rgba(26,12,4,.75)');
      for (let q = -2; q <= 2; q++){ const al = (1 - Math.abs(q)) * 1.6, cx = px + nx * al - ny * q * 1.3, cy = py + ny * al + nx * q * 1.3; R(cx - 1, cy - 1, 2, 2, c); } }
  }
  // corner brackets on the job
  const x = Math.round(od.x * TS + ox), y = Math.round(od.y * TS + oy), s = 15 + Math.round((Math.sin(t * 5) + 1) * 2);
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]){
    const cx = x + a * s, cy = y + b * s;
    R(cx - (a > 0 ? 5 : 0) - 1, cy - (b > 0 ? 1 : 0) - 1, 7, 4, '#1a0e06'); R(cx - (a > 0 ? 1 : 0) - 1, cy - (b > 0 ? 5 : 0) - 1, 4, 7, '#1a0e06');
    R(cx - (a > 0 ? 5 : 0), cy - (b > 0 ? 1 : 0), 6, 2, '#ffb84a'); R(cx - (a > 0 ? 1 : 0), cy - (b > 0 ? 5 : 0), 2, 6, '#ffb84a');
  }
  if (far){ const bob = Math.round(Math.sin(t * 6) * 2); R(x - 3, y - s - 12 + bob, 7, 3, '#ffb84a'); R(x - 2, y - s - 9 + bob, 5, 2, '#ffb84a'); R(x - 1, y - s - 7 + bob, 3, 2, '#ffb84a'); R(x - 3, y - s - 12 + bob, 7, 1, '#fff0b0'); }
}

/* ---------------- job mini games: every repair is a small hands-on game, shuffled each time ---------------- */
const rr = (a, b) => a + Math.random() * (b - a);
const ARW = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
const DIRS4 = ['U', 'D', 'L', 'R'];
const keyName = () => useKey();
const lrName = () => ctl() === 'key' ? '← →' : 'Stick';
const arrName = () => ({ pad: 'the stick', key: 'arrows', touch: 'the stick' })[ctl()];
function arrowGlyph(x, y, d, col, s){ // a chunky pixel arrow
  s = s || 1; const [dx, dy] = ARW[d];
  for (let k = 0; k < 4; k++){ const w = (4 - k) * 2 - 1; for (let q = -(w >> 1); q <= (w >> 1); q++){ const px = dx ? x + dx * (k - 1) * s : x + q * s, py = dy ? y + dy * (k - 1) * s : y + q * s; R(px, py, s, s, col); } }
  if (dx) R(x - dx * 3 * s - (dx > 0 ? 0 : 0), y - s, 2 * s, 2 * s + 1, col); else R(x - s, y - dy * 3 * s, 2 * s + 1, 2 * s, col);
}
function mtxt(s, x, y, col, al){ s = cvsTxt(s); B.save(); B.font = '8px Silkscreen, monospace'; B.textAlign = al || 'center'; B.textBaseline = 'middle'; const mw = mtxt.max || undefined; B.fillStyle = '#000'; B.fillText(s, x + 1, y + 1, mw); B.fillStyle = col || '#f6ead2'; B.fillText(s, x, y, mw); B.restore(); }

const MG = {
  // breach, take 1: sweep the torch along the seam and press on each red weak spot
  seam: { title: 'Weld the seam', hint: () => `${keyName()} when the torch is on red`,
    init(){ const n = 2 + Math.floor(Math.random() * 3), spots = [];
      for (let k = 0; k < 60 && spots.length < n; k++){ const x = rr(.08, .92); if (spots.every(s => Math.abs(s.x - x) > .16)) spots.push({ x, w: rr(.07, .11), ok: 0 }); }
      return { spots, pos: Math.random() < .5 ? 0 : 1, dir: Math.random() < .5 ? 1 : -1, sp: rr(.5, .8), bad: 0 }; },
    tick(S, dt, I, rep){
      S.pos += S.dir * S.sp * dt; if (S.pos > 1){ S.pos = 1; S.dir = -1; } if (S.pos < 0){ S.pos = 0; S.dir = 1; }
      S.bad = Math.max(0, S.bad - dt);
      if (I.press){ const s = S.spots.find(o => !o.ok && Math.abs(o.x - S.pos) <= o.w / 2 + .025);
        if (s){ s.ok = 1; S.flash = .25; rep(1 / S.spots.length, 'good'); } else { S.bad = .35; rep(0, 'bad'); } }
      if (S.spots.every(o => o.ok)) S.over = true;
    },
    draw(S, x, y, w, h, t){
      R(x, y + 10, w, 24, '#4a423c'); R(x, y + 10, w, 1, '#6a5e52'); R(x, y + 33, w, 1, '#2a2420');
      for (let i = 0; i < w; i += 3) R(x + i, y + 21 + ((i * 7) % 5 > 2 ? 1 : 0), 3, 1, '#1a1410'); // the crack
      for (const s of S.spots){ const sx = x + s.x * w, sw = Math.max(4, s.w * w);
        if (s.ok){ R(sx - sw / 2, y + 19, sw, 4, '#c8ccd4'); R(sx - sw / 2, y + 19, sw, 1, '#ffffff'); }
        else { const p = .6 + .4 * Math.sin(t * 8); X.globalAlpha = p; R(sx - sw / 2, y + 18, sw, 6, '#ff4a2a'); X.globalAlpha = 1; R(sx - sw / 2, y + 20, sw, 2, '#ffd0a0'); } }
      const tx = Math.round(x + S.pos * w);
      R(tx - 2, y + 1, 5, 9, '#ff8a2a'); R(tx - 1, y + 1, 3, 1, '#ffc080'); R(tx, y + 10, 1, 6, '#9ad8ff'); if (Math.floor(t * 20) % 2) R(tx - 1, y + 14, 3, 3, '#ffffff');
      if (S.bad) mtxt('Missed', x + w / 2, y + 42, '#ff8a7a');
    } },
  // breach, take 2: steer a patch plate over the hole and tack it down
  patch: { title: 'Patch the hole', hint: () => `${lrName()} to steer, ${keyName()} over the hole`,
    init(){ const S = { n: 3, done: 0, drift: 0, dT: 0, bad: 0 }; this.next(S); return S; },
    next(S){ S.hole = rr(.15, .85); S.pos = S.hole > .5 ? rr(.02, .25) : rr(.75, .98); S.drift = (Math.random() < .5 ? -1 : 1) * rr(.12, .3); S.tol = rr(.05, .075); },
    tick(S, dt, I, rep){
      S.dT -= dt; if (S.dT <= 0){ S.dT = rr(.5, 1.1); S.drift = (Math.random() < .5 ? -1 : 1) * rr(.1, .32); }
      S.pos = Math.max(0, Math.min(1, S.pos + (S.drift + I.hx * .75) * dt)); S.bad = Math.max(0, S.bad - dt);
      if (I.press){ if (Math.abs(S.pos - S.hole) < S.tol){ S.done++; rep(1 / S.n, 'good'); if (S.done >= S.n) S.over = true; else this.next(S); } else { S.bad = .35; rep(0, 'bad'); } }
    },
    draw(S, x, y, w, h, t){
      R(x, y + 4, w, 34, '#4f4740'); for (let i = 8; i < w; i += 16) R(x + i, y + 6, 1, 30, '#3e3832');
      const hx = Math.round(x + S.hole * w); disc(hx, y + 21, 7, '#05040a'); for (let k = 0; k < 4; k++) R(hx - 4 + k * 3, y + 17 + (k % 2) * 6, 1, 1, '#ffffff');
      const px = Math.round(x + S.pos * w), ok = Math.abs(S.pos - S.hole) < S.tol;
      R(px - 10, y + 11, 21, 21, ok ? '#c8a050' : '#a8783a'); R(px - 10, y + 11, 21, 1, '#e0b870'); R(px + 10, y + 12, 1, 20, '#6a4420');
      for (const [a, b] of [[-8, 13], [8, 13], [-8, 29], [8, 29]]) R(px + a, y + b, 1, 1, '#4a3018');
      if (ok){ R(px - 12, y + 9, 25, 1, '#7aff9a'); R(px - 12, y + 33, 25, 1, '#7aff9a'); }
      for (let i = 0; i < S.n; i++) R(x + w - 8 - i * 7, y - 2, 5, 3, i < S.done ? '#7aff9a' : '#3a3028');
      if (S.bad) mtxt('Not lined up', x + w / 2, y + 44, '#ff8a7a');
    } },
  // fire, take 1: three flames in a row, aim the hose and hold to spray; flames creep back
  hose: { title: 'Hose it down', hint: () => `${lrName()} to aim, hold ${keyName()} to spray`,
    init(){ return { f: [rr(.55, 1), rr(.55, 1), rr(.55, 1)], lane: 1, grow: rr(.1, .2), k: rr(.85, 1.2) }; },
    tick(S, dt, I, rep){
      if (I.dir === 'L') S.lane = Math.max(0, S.lane - 1); if (I.dir === 'R') S.lane = Math.min(2, S.lane + 1);
      for (let i = 0; i < 3; i++){ if (S.f[i] <= 0) continue;
        if (I.use && i === S.lane){ S.f[i] -= S.k * dt; if (S.f[i] <= 0){ S.f[i] = 0; rep(1 / 3, 'good'); } }
        else S.f[i] = Math.min(1, S.f[i] + S.grow * dt * (Math.random() < .02 ? 8 : 1)); }
      S.spray = I.use; if (S.f.every(v => v <= 0)) S.over = true;
    },
    draw(S, x, y, w, h, t){
      R(x, y + 34, w, 4, '#3a2e26');
      for (let i = 0; i < 3; i++){ const cx = Math.round(x + w * (i + .5) / 3), v = S.f[i];
        if (v <= 0){ for (let k = 0; k < 3; k++) R(cx - 4 + k * 3, y + 30 - ((t * 20 + k * 5) % 10), 2, 2, 'rgba(160,160,160,.6)'); continue; }
        const fh = Math.round(6 + v * 22), fl = Math.sin(t * 14 + i) * 1.5;
        ell(cx, y + 34 - fh / 2, 6 + v * 4, fh / 2, '#e8401a'); ell(cx + fl, y + 34 - fh / 2.5, 3 + v * 3, fh / 3, '#ff9a2a'); ell(cx - fl, y + 33 - fh / 4, 2 + v * 2, fh / 5, '#ffe45c'); }
      const nx = Math.round(x + w * (S.lane + .5) / 3); R(nx - 3, y + 40, 7, 6, '#e03a2a'); R(nx - 1, y + 37, 3, 3, '#2a2a2a');
      if (S.spray) for (let k = 0; k < 5; k++) R(nx - 3 + Math.random() * 7, y + 18 + Math.random() * 18, 2, 2, '#f0f8ff');
    } },
  // fire, take 2: flare-ups pop around the ember; stamp each one with its arrow before it spreads
  flare: { title: 'Stamp out flare-ups', hint: () => ctl() === 'key' ? 'Press the arrow toward each flare' : 'Flick the stick toward each flare',
    init(){ return { n: 6, made: 0, hit: 0, cur: null, gap: .25, life: rr(1.05, 1.4), bad: 0 }; },
    tick(S, dt, I, rep){
      S.bad = Math.max(0, S.bad - dt);
      if (!S.cur){ S.gap -= dt; if (S.gap <= 0){ if (S.made >= S.n){ S.over = true; return; } S.made++; S.cur = { d: DIRS4[Math.floor(Math.random() * 4)], t: S.life }; S.life = Math.max(.7, S.life * .94); } return; }
      S.cur.t -= dt;
      if (I.dir){ if (I.dir === S.cur.d){ S.hit++; rep(1 / S.n, 'good'); S.cur = null; S.gap = rr(.12, .35); return; } S.bad = .3; rep(0, 'bad'); }
      if (S.cur && S.cur.t <= 0){ S.cur = null; S.gap = .3; S.bad = .5; }
    },
    draw(S, x, y, w, h, t){
      const cx = Math.round(x + w / 2), cy = y + 22;
      disc(cx, cy, 4, '#7a2a10'); disc(cx, cy, 2, '#ff7a2a');
      for (const d of DIRS4){ const [dx, dy] = ARW[d], px = cx + dx * 26, py = cy + dy * 15; disc(px, py, 6, '#2a1e16'); arrowGlyph(px, py, d, '#a88a6a'); }
      if (S.cur){ const [dx, dy] = ARW[S.cur.d], px = cx + dx * 26, py = cy + dy * 15, k = Math.max(0, S.cur.t / S.life);
        ell(px, py - 2, 5, 7, '#e8401a'); ell(px, py - 1, 3, 4, '#ffd040'); ring(px, py, 9 * k + 2, '#ffe45c'); arrowGlyph(px + dx * 12, py + dy * 8, S.cur.d, '#fff4c0'); }
      for (let i = 0; i < S.n; i++) R(x + 2 + i * 6, y - 2, 4, 3, i < S.hit ? '#7aff9a' : i < S.made - (S.cur ? 1 : 0) ? '#ff6a4a' : '#3a3028');
      if (S.bad) mtxt('Missed', x + w / 2, y + 46, '#ff8a7a');
    } },
  // machine, take 1: undo the bolts in order; the arrow on each says which way the wrench turns
  bolts: { title: 'Turn the bolts', hint: () => ctl() === 'key' ? 'Press the arrow on each bolt' : 'Flick the stick like each arrow',
    init(){ const n = 4 + Math.floor(Math.random() * 3); return { seq: Array.from({ length: n }, () => DIRS4[Math.floor(Math.random() * 4)]), i: 0, bad: 0, spin: 0 }; },
    tick(S, dt, I, rep){
      S.bad = Math.max(0, S.bad - dt); S.spin = Math.max(0, S.spin - dt);
      if (I.dir){ if (I.dir === S.seq[S.i]){ S.i++; S.spin = .25; rep(1 / S.seq.length, 'good'); if (S.i >= S.seq.length) S.over = true; } else { S.bad = .35; rep(0, 'bad'); } }
    },
    draw(S, x, y, w, h, t){
      R(x, y + 6, w, 30, '#5a5e66'); R(x, y + 6, w, 1, '#7a808a'); R(x, y + 35, w, 1, '#3a3e44');
      const n = S.seq.length, gap = w / n;
      for (let k = 0; k < n; k++){ const bx = Math.round(x + gap * (k + .5)), by = y + 21, done = k < S.i, cur = k === S.i;
        disc(bx, by, 9, cur ? '#e8c060' : '#2a2c30'); disc(bx, by, 8, done ? '#4a8a5a' : '#9aa2ac'); disc(bx, by, 5, done ? '#5aa06a' : '#b8c0ca');
        if (done) { R(bx - 3, by, 2, 2, '#e8ffe8'); R(bx - 1, by + 2, 2, 2, '#e8ffe8'); R(bx + 1, by - 2, 2, 4, '#e8ffe8'); R(bx + 3, by - 4, 2, 2, '#e8ffe8'); }
        else arrowGlyph(bx, by, S.seq[k], cur ? '#2a1a10' : '#5a5e66'); }
      const wx = Math.round(x + gap * (Math.min(S.i, n - 1) + .5)) + (S.bad ? Math.round(Math.sin(t * 60) * 2) : 0);
      R(wx - 1, y - 4, 3, 8, '#b0bac6'); R(wx - 3, y - 6, 7, 3, '#b0bac6');
      if (S.bad) mtxt('The wrench slipped', x + w / 2, y + 44, '#ff8a7a');
    } },
  // machine, take 2: lock each swinging needle inside its green band
  gauge: { title: 'Tune the gauges', hint: () => `${keyName()} when the needle is green`,
    init(){ return { g: [0, 1, 2].map(() => ({ w: rr(1.7, 3.1), ph: rr(0, 6.28), c: rr(-.55, .55), z: rr(.2, .3), ok: 0, a: 0 })), i: 0, tt: 0, bad: 0 }; },
    tick(S, dt, I, rep){
      S.tt += dt; S.bad = Math.max(0, S.bad - dt);
      for (const g of S.g) if (!g.ok) g.a = Math.sin(S.tt * g.w + g.ph);
      if (I.press){ const g = S.g[S.i]; if (Math.abs(g.a - g.c) <= g.z / 2){ g.ok = 1; S.i++; rep(1 / 3, 'good'); if (S.i >= 3) S.over = true; } else { g.w *= 1.1; S.bad = .35; rep(0, 'bad'); } }
    },
    draw(S, x, y, w, h, t){
      for (let k = 0; k < 3; k++){ const g = S.g[k], cx = Math.round(x + w * (k + .5) / 3), cy = y + 26, r = 15, cur = k === S.i;
        disc(cx, cy, r + 2, cur ? '#e8c060' : g.ok ? '#5aa06a' : '#3a3028'); disc(cx, cy, r, '#f0ead8');
        for (let q = 0; q <= 20; q++){ const v = -1 + q / 10, an = -Math.PI / 2 + v * 1.25; const inZ = Math.abs(v - g.c) <= g.z / 2;
          R(cx + Math.cos(an) * (r - 3) - 1, cy + Math.sin(an) * (r - 3) - 1, 2, 2, inZ ? '#3aa04a' : q % 5 ? '#c8c0b0' : '#6a6050'); }
        const an = -Math.PI / 2 + g.a * 1.25; line(cx, cy, cx + Math.cos(an) * (r - 4), cy + Math.sin(an) * (r - 4), '#c8302a'); disc(cx, cy, 2, '#2a2a2a'); }
      if (S.bad) mtxt('Not quite', x + w / 2, y + 48, '#ff8a7a');
    } },
  // reactor: hold to bleed heat, but let go before the pipes rattle loose
  valve: { title: 'Bleed the reactor', hint: () => `Hold ${keyName()}, let go before red`,
    init(){ return { rattle: 0, jam: 0, rate: rr(.42, .7), spin: 0, acc: 0 }; },
    tick(S, dt, I, rep){
      if (S.jam > 0){ S.jam -= dt; S.rattle = Math.max(.55, S.rattle - dt * .2); return; }
      if (I.use){ S.rattle += S.rate * dt * (1 + .4 * Math.sin(S.spin * 3)); S.spin += dt * 6; S.acc += dt * .42; if (S.acc > .07){ rep(S.acc, 'vent'); S.acc = 0; }
        if (S.rattle >= 1){ S.jam = 1.3; S.rattle = 1; rep(0, 'bad'); } }
      else S.rattle = Math.max(0, S.rattle - dt * .85);
    },
    draw(S, x, y, w, h, t){
      const cx = Math.round(x + 30), cy = y + 22, sh = S.rattle > .7 ? Math.round((Math.random() - .5) * 4 * S.rattle) : 0;
      disc(cx + sh, cy, 15, '#7a1a14'); disc(cx + sh, cy, 13, '#c82a1e'); disc(cx + sh, cy, 4, '#5a1410');
      for (let k = 0; k < 4; k++){ const an = S.spin + k * Math.PI / 2; line(cx + sh, cy, cx + sh + Math.cos(an) * 12, cy + Math.sin(an) * 12, '#5a1410', 2); }
      const hx = x + 56, bw = w - 62;
      mtxt('Heat', hx, y + 4, '#f6ead2', 'left'); R(hx, y + 9, bw, 7, '#1a1410'); R(hx + 1, y + 10, Math.round((bw - 2) * Math.min(1, G.heat / 100)), 5, G.heat > 70 ? '#ff4a2a' : G.heat > 40 ? '#ffb84a' : '#6ad08a');
      mtxt('Rattle', hx, y + 24, '#f6ead2', 'left'); R(hx, y + 29, bw, 7, '#1a1410'); R(hx + Math.round(bw * .8), y + 29, Math.round(bw * .2), 7, '#5a1a14');
      R(hx + 1, y + 30, Math.round((bw - 2) * S.rattle), 5, S.rattle > .8 ? '#ff4a2a' : '#e8c060');
      if (S.jam > 0){ mtxt('Jammed! Wait...', x + w / 2, y + 46, '#ff8a7a'); for (let k = 0; k < 4; k++) R(cx - 14 + Math.random() * 28, cy - 18 - Math.random() * 6, 3, 3, 'rgba(230,230,230,.7)'); }
    } },
  // the wheel: weave the Gull between falling rocks
  dodge: { title: 'Steer through the rocks', hint: () => `${lrName()} to dodge the rocks`,
    init(){ return { lane: 1, rocks: [], next: .6, score: .5, sh: 0 }; },
    tick(S, dt, I, rep){
      if (I.dir === 'L') S.lane = Math.max(0, S.lane - 1); if (I.dir === 'R') S.lane = Math.min(2, S.lane + 1);
      S.sh = Math.max(0, S.sh - dt);
      S.next -= dt; if (S.next <= 0){ S.next = rr(.55, 1.05); const l = Math.floor(Math.random() * 3); S.rocks.push({ l, y: 0, v: rr(.55, .85), r: 3 + Math.floor(Math.random() * 3) }); if (Math.random() < .25) S.rocks.push({ l: (l + 1 + Math.floor(Math.random() * 2)) % 3, y: -.15, v: rr(.55, .75), r: 3 }); }
      for (const k of S.rocks){ k.y += k.v * dt; if (!k.done && k.y >= .82){ k.done = true; if (k.l === S.lane){ S.score = S.score * .65; S.sh = .3; k.hit = 1; rep(S.score, 'bad'); } else { S.score = S.score * .7 + .3; rep(S.score, 'dodge'); } } }
      S.rocks = S.rocks.filter(k => k.y < 1.1);
    },
    draw(S, x, y, w, h, t){
      R(x, y, w, 46, '#05060e'); for (let k = 0; k < 14; k++) R(x + hash(k, 3) * w, y + ((hash(k, 7) * 46 + t * 30) % 46), 1, 1, '#9aa0c0');
      for (let l = 1; l < 3; l++) for (let yy = 0; yy < 46; yy += 6) R(x + w * l / 3, y + yy, 1, 3, '#1a2030');
      for (const k of S.rocks){ const rx = Math.round(x + w * (k.l + .5) / 3), ry = Math.round(y + k.y * 46); if (ry < y || ry > y + 46) continue; disc(rx, ry, k.r, '#7a6a5a'); R(rx - 1, ry - 1, 2, 1, '#a89a88'); }
      const sx = Math.round(x + w * (S.lane + .5) / 3) + (S.sh ? Math.round(Math.sin(t * 60) * 2) : 0), sy = y + 40;
      R(sx - 4, sy - 5, 9, 7, '#a8783a'); R(sx - 2, sy - 8, 5, 3, '#c8a050'); R(sx - 1, sy - 6, 3, 1, '#9ad8ff'); R(sx - 3, sy + 2, 2, 2, '#ff8a2a'); R(sx + 2, sy + 2, 2, 2, '#ff8a2a');
      R(x + w - 34, y - 2, 32, 3, '#1a1410'); R(x + w - 33, y - 1, Math.round(30 * S.score), 1, '#7aff9a');
    } },
  // fuel intake: slide the canister into the latch as the slot lines up
  latch: { title: 'Seat the canister', hint: () => `${keyName()} when it lines up`,
    init(){ return { n: 2, done: 0, pos: 0, sp: rr(1.6, 2.4), zone: rr(.25, .75), zw: rr(.13, .18), bad: 0, tt: 0 }; },
    tick(S, dt, I, rep){
      S.tt += dt; S.pos = .5 + .5 * Math.sin(S.tt * S.sp); S.bad = Math.max(0, S.bad - dt);
      if (I.press){ if (Math.abs(S.pos - S.zone) < S.zw / 2){ S.done++; if (S.done >= S.n){ rep(1, 'fuel'); S.over = true; } else { rep(0, 'good'); S.zone = rr(.2, .8); S.sp *= 1.25; } } else { S.bad = .35; rep(0, 'bad'); } }
    },
    draw(S, x, y, w, h, t){
      const ty = y + 22; R(x + 4, ty - 2, w - 8, 5, '#2a2420');
      const zx = x + 4 + (w - 8) * (S.zone - S.zw / 2), zw = (w - 8) * S.zw; R(zx, ty - 8, zw, 17, '#3a5a3a'); R(zx, ty - 8, zw, 1, '#7aff9a'); R(zx, ty + 8, zw, 1, '#7aff9a');
      const cx = Math.round(x + 4 + (w - 8) * S.pos); R(cx - 5, ty - 9, 11, 18, '#ffb84a'); R(cx - 5, ty - 9, 11, 2, '#ffe0a0'); R(cx - 2, ty - 12, 5, 3, '#6a5a4a'); R(cx - 5, ty - 1, 11, 2, '#c8802a');
      for (let i = 0; i < S.n; i++) R(x + w - 8 - i * 7, y - 2, 5, 3, i < S.done ? '#7aff9a' : '#3a3028');
      if (S.bad) mtxt('Clunk. Try again', x + w / 2, y + 44, '#ff8a7a');
    } },
};
const MG_FOR = { breach: ['seam', 'patch'], fire: ['hose', 'flare'], sys: ['bolts', 'gauge'], vent: ['valve'], helm: ['dodge'], port: ['latch'] };
const MGL = {}; // the last game played for each job, so the next one differs
let MGO = null; // the game that's open right now
const MGI = { last: null };
function mgWant(me){
  if (PREFS.mini === false || !me || me.down > 0) return null;
  const p = SIM.pick(G, me); if (!p || !p.n.act) return null;
  if (!(p.n.hold || p.n.act === 'deliver')) return null;
  return MG_FOR[p.t.kind] ? p : null;
}
function mgOpen(p){
  const opts = MG_FOR[p.t.kind]; let id = opts[Math.floor(Math.random() * opts.length)];
  if (opts.length > 1 && id === MGL[p.t.kind]) id = opts[(opts.indexOf(id) + 1) % opts.length];
  MGL[p.t.kind] = id;
  const def = MG[id];
  MGO = { id, def, key: p.t.key, kind: p.t.kind, S: def.init(), end: 0, did: 0, tt: 0 };
  MGI.last = null; sfx('pick');
}
function mgClose(){ MGO = null; }
// read the controls the game's way: arrow taps, left/right held, Use tapped or held
function mgInput(inp){
  const m = Math.hypot(inp.ix, inp.iy); let d = null;
  if (m > .55) d = Math.abs(inp.ix) > Math.abs(inp.iy) ? (inp.ix < 0 ? 'L' : 'R') : (inp.iy < 0 ? 'U' : 'D');
  const dir = d && d !== MGI.last ? d : null; MGI.last = d;
  return { dir, hx: Math.abs(inp.ix) > .2 ? Math.sign(inp.ix) * Math.min(1, Math.abs(inp.ix) * 1.3) : 0, use: inp.use, press: inp.press };
}
// tell the ship what the game did. People in co-op send it to the host.
function mgReport(key, amt, kind){
  const me = G.crew.find(c => c.id === ME) || G.crew[ME];
  if (kind === 'good' || kind === 'dodge'){ sfx('mgok'); rumble(45, .35, 0); } else if (kind === 'bad'){ sfx('mgbad'); rumble(110, .2, .55); } else if (kind === 'vent') sfx('vent'); else if (kind === 'fuel') sfx('fuel');
  if (MGO && amt > 0 && kind !== 'dodge') MGO.did++;
  if (NET.role === 'guest'){ if (amt > 0 || key === 'helm') netWork(key, amt); return; }
  if (amt <= 0 && key !== 'helm') return;
  const r = SIM.work(G, me, key, amt);
  if (r === 'done') sfx('done');
}
// one frame of the open game; returns true while it holds the controls
function mgTick(dt, inp){
  if (!MGO) return false;
  const me = G.crew.find(c => c.id === ME) || G.crew[ME];
  if (!me || me.down > 0 || G.over){ mgClose(); return false; }
  MGO.tt += dt;
  if (MGO.end > 0){ MGO.end -= dt; if (MGO.end <= 0) mgClose(); return true; }
  if (inp.drop){ mgClose(); return true; } // Q / Drop backs out without dropping the tool
  const t = SIM.targets(G).find(o => o.key === MGO.key), n = t && SIM.need(G, me, t);
  if (!t || !n || !n.act || Math.hypot(t.x - me.x, t.y - me.y) > t.reach + .8){
    if (MGO.did || MGO.kind === 'helm' || MGO.kind === 'vent'){ MGO.end = .7; MGO.win = true; sfx('done'); return true; }
    mgClose(); return false;
  }
  const I = mgInput(inp);
  MGO.def.tick(MGO.S, dt, I, (amt, kind) => mgReport(MGO.key, amt, kind));
  if (MGO.S.over){ // a round done: a fresh, different round if the job still needs it
    if (MGO.kind === 'port'){ MGO.end = .6; MGO.win = true; }
    else MGO.S = MGO.def.init();
  }
  return true;
}
function mgDraw(me, ox, oy, t){
  if (!MGO) return;
  const w = Math.min(196, BW - 12), h = 86;
  const px = Math.round(me.x * TS + ox), py = Math.round(me.y * TS + oy);
  // tall phone screens: under you, clear of the job box up top; otherwise above you
  let x = Math.max(6, Math.min(BW - w - 6, px - (w >> 1))), y = BH > BW * 1.3 ? py + 24 : py - h - 30;
  const top = Math.ceil(((ordEl && !ordEl.hidden) ? ordEl.getBoundingClientRect().bottom : 60 * scr().ui) / P) + 4;
  if (y < top) y = Math.min(BH - h - 8, py + 22);
  if (y + h > BH - 4) y = Math.max(top, py - h - 30);
  R(x - 2, y - 2, w + 4, h + 4, '#0e0a08'); R(x, y, w, h, '#2a1e16'); R(x, y, w, 1, '#c89a5a'); R(x, y + h - 1, w, 1, '#5a3a22'); R(x, y, 1, h, '#7a5434'); R(x + w - 1, y, 1, h, '#7a5434');
  const L = lookOf(me), perkOn = { seam: 'weld', patch: 'weld', hose: 'spray', flare: 'spray', bolts: 'fix', gauge: 'fix', valve: 'vent', dodge: 'steer', latch: 'haul' }[MGO.id];
  const boosted = perkOn && SIM.CAST[me.cast] && SIM.CAST[me.cast].p[perkOn];
  mtxt(MGO.def.title, x + 6, y + 8, '#ffd890', 'left');
  if (boosted) mtxt(SIM.CAST[me.cast].role + ' bonus', x + w - 6, y + 8, '#7aff9a', 'right');
  if (MGO.end > 0 && MGO.win){ mtxt(MGO.kind === 'helm' ? 'Clear of the rocks!' : MGO.kind === 'vent' ? 'Reactor cooled!' : MGO.kind === 'port' ? 'Fuel loaded!' : 'Done!', x + w / 2, y + h / 2, '#7aff9a'); return; }
  X = B; MGO.def.draw(MGO.S, x + 8, y + 18, w - 16, h - 30, t);
  mtxt.max = w - 8; mtxt(MGO.def.hint(), x + w / 2, y + h - 7, '#c8b8a0'); mtxt.max = 0;
  void L;
}

/* ---------------- Biscuit the crew mutt: follows the empath and sniffs out trouble before it starts ---------------- */
const DOG = { x: 36.5, y: 16.5, fx: 1, walkT: 0, path: null, pT: 0, goal: null, sniff: 0, said: '' };
function clueOf(G){
  if (!G || !G.plan || G.over || G.script) return null;
  if (!(G.nextEv < 7.5)) return null;
  const P = G.plan;
  if ((P.kind === 'breach' || P.kind === 'fire') && P.at) return { x: P.at[0] + .5, y: P.at[1] + .5, kind: P.kind };
  if (P.kind === 'fault'){ const s = STATIONS.find(o => o.kind === 'sys' && o.sys === P.sys); return s ? { x: s.x + .5, y: s.y + .5, kind: 'fault', sys: P.sys } : null; }
  if (P.kind === 'rocks' && G.t > 40){ const s = STATIONS.find(o => o.id === 'helm'); return { x: s.x + .5, y: s.y + .5, kind: 'rocks' }; }
  return null;
}
const clueNow = () => NET.role === 'guest' ? (G && G.clue || null) : clueOf(G);
const empathOf = G => G.crew.find(c => SIM.CAST[c.cast] && SIM.CAST[c.cast].p.clue && !c.down);
function dogTick(G, dt){
  const emp = empathOf(G), me = G.crew.find(c => c.id === ME) || G.crew[ME];
  const clue = emp ? clueNow() : null, lead = emp || me;
  let gx, gy, near;
  if (clue){ gx = clue.x; gy = clue.y; near = 1.1; }
  else if (lead){ gx = lead.x - (lead.fx || 1) * .9; gy = lead.y + .4; near = 1.2; }
  else return;
  const d = Math.hypot(gx - DOG.x, gy - DOG.y);
  DOG.sniff = clue && d < 1.6 ? DOG.sniff + dt : 0;
  if (d > 14 && !clue){ DOG.x = gx; DOG.y = gy; DOG.path = null; }
  if (d <= near){ DOG.moving = false; return; }
  DOG.pT -= dt;
  if (DOG.pT <= 0 || !DOG.path){ DOG.pT = .4; DOG.path = SIM.bfs(Math.floor(DOG.x), Math.floor(DOG.y), (x, y) => Math.hypot(x + .5 - gx, y + .5 - gy) < near); }
  const p = DOG.path && DOG.path[0];
  let tx = gx, ty = gy; if (p){ tx = p[0] + .5; ty = p[1] + .5; if (Math.hypot(tx - DOG.x, ty - DOG.y) < .2) DOG.path.shift(); }
  const dx = tx - DOG.x, dy = ty - DOG.y, m = Math.hypot(dx, dy) || 1, sp = (clue ? 5.6 : 4.4) * dt;
  DOG.x += dx / m * Math.min(sp, m); DOG.y += dy / m * Math.min(sp, m); DOG.fx = Math.abs(dx) > .05 ? Math.sign(dx) : DOG.fx; DOG.walkT += dt; DOG.moving = true;
  // the empath hears about it once, in plain words
  const meEmp = me && emp === me;
  if (meEmp && clue){ const k = clue.kind + clue.x + clue.y; if (DOG.said !== k){ DOG.said = k; const where = (ROOMS.find(r => r.id === roomAt[I(Math.floor(clue.x), Math.floor(clue.y))]) || { at: 'in the corridor' }).at || 'in the corridor';
    toast(clue.kind === 'rocks' ? 'Biscuit is whining at the wheel. Rocks are coming.' : clue.kind === 'fault' ? `Biscuit is growling at the ${SYS_NAME[clue.sys].toLowerCase()}. It's about to break.` : `Biscuit is sniffing ${where}. A ${clue.kind === 'fire' ? 'fire' : 'breach'} is coming there.`, 3200); } }
}
function drawDog(ox, oy, t){
  const x = Math.round(DOG.x * TS + ox), y = Math.round(DOG.y * TS + oy) + 4, f = DOG.fx < 0 ? -1 : 1;
  const st = DOG.moving ? Math.floor(DOG.walkT * 10) % 2 : 0, wag = Math.round(Math.sin(t * (DOG.sniff ? 20 : 10)) * 1.5);
  const fur = '#c89a5a', dk = '#8a5a2a';
  ell(x, y + 5, 6, 1, 'rgba(0,0,0,.35)');
  R(x - 5, y - 3, 10, 5, fur); R(x - 5, y - 3, 10, 1, '#e0b878'); R(x - 2, y - 1, 4, 3, '#f0e0c0');
  R(x - 4 + (st ? 1 : 0), y + 2, 2, 3, dk); R(x + 3 - (st ? 1 : 0), y + 2, 2, 3, dk);
  R(x - f * 6 - (f > 0 ? 1 : 0), y - 5 + wag, 2, 3, fur); // tail
  const hx = x + f * 6, hy = y - 5 + (DOG.sniff ? 3 : 0);
  R(hx - 3, hy - 2, 6, 5, fur); R(hx + f * 3 - (f > 0 ? 0 : 1), hy + 1, 2, 2, '#e0b878'); R(hx + f * 4 - (f > 0 ? 0 : 0), hy + 1, 1, 1, '#1a1010');
  R(hx - f * 2 - 1, hy - 2, 2, 4, dk); R(hx + f, hy, 1, 1, '#1a1010'); R(hx - 2, hy + 3, 4, 1, '#d04a3a');
  if (DOG.sniff > 0){ const b = Math.floor(t * 4) % 2; if (Math.floor(t * 2) % 2) for (let k = 0; k < 2; k++) R(hx + f * 4 + k * f * 2, hy - 2 - k * 2 - b, 1, 1, '#e8dcc8'); }
}
// the empath sees a paw print on the spot where trouble is about to start
function drawClue(me, ox, oy, t){
  const emp = empathOf(G); if (!emp || emp !== me) return;
  const clue = clueNow(); if (!clue) return;
  const x = Math.round(clue.x * TS + ox), y = Math.round(clue.y * TS + oy), p = .55 + .45 * Math.sin(t * 5);
  X.globalAlpha = p; ring(x, y, 10, '#c89aff'); ring(x, y, 11, '#c89aff');
  disc(x, y + 2, 3, '#c89aff'); disc(x - 4, y - 2, 1, '#c89aff'); disc(x - 1, y - 4, 1, '#c89aff'); disc(x + 2, y - 4, 1, '#c89aff'); disc(x + 5, y - 2, 1, '#c89aff'); X.globalAlpha = 1;
}
// a portrait of a cast member, for the role card
function castPortrait(ci){
  const cv2 = document.createElement('canvas'); cv2.width = 40; cv2.height = 44; const p = cv2.getContext('2d'); p.imageSmoothingEnabled = false;
  const old = X; X = p; drawFigure({ cast: ci, id: ci }, 20, 30, performance.now() / 1000, { dir: 'down', st: 0, bob: 0 }); X = old;
  cv2.className = 'portrait'; return cv2;
}

/* ---------------- the first shift: Maggie the foreman walks you through each job ---------------- */
const TUT_K = 'sinking-ship-tutorial';
const tutSeen = () => { try { return localStorage.getItem(TUT_K) === '1'; } catch (e) { return false; } };
const tutMark = () => { try { localStorage.setItem(TUT_K, '1'); } catch (e) {} };
const ST = id => STATIONS.find(s => s.id === id), at = s => ({ x: s.x + .5, y: s.y + .5 });
const TUT = [
  { go: (G, me, S) => { S.sx = me.x; S.sy = me.y; },
    say: () => "Welcome aboard the Gull, deckhand. I'm Maggie, the foreman. Walk around with {move}.",
    done: (G, me, S) => Math.hypot(me.x - S.sx, me.y - S.sy) > 3 },
  { go: G => { G.events.length = 0; SIM.addBreach(G, [29, 12]); },
    say: (G, me) => me.hold === 'weld' ? 'Got it. Now stand by the hole in the corridor and {hold} {use} to weld it shut.{game}' : 'Hull breach! Air is leaking out. Follow the dots to the welder rack in the Workshop, then press {use} to take a welder.',
    to: (G, me) => me.hold === 'weld' ? (G.breaches[0] ? { x: G.breaches[0].x + .5, y: G.breaches[0].y + .5 } : null) : at(ST('rackW')),
    done: G => !G.breaches.length },
  { go: G => { SIM.addFire(G, [27, 8]); },
    say: (G, me) => me.hold === 'ext' ? '{Hold} {use} near the fire and put it out.' : 'Fire in the Workshop! You carry one thing at a time. Take an extinguisher from the middle rack and it swaps with your welder.',
    to: (G, me) => me.hold === 'ext' ? (G.fires[0] ? { x: G.fires[0].x + .5, y: G.fires[0].y + .5 } : null) : at(ST('rackE')),
    done: G => !G.fires.length },
  { go: G => { SIM.addFault(G, 'engA'); },
    say: (G, me) => me.hold === 'wrench' ? 'Now head aft to the Engine room and {hold} {use} on the top engine until it runs again.' : 'An engine broke down. Grab a wrench from the last rack in the Workshop.',
    to: (G, me) => me.hold === 'wrench' ? at(ST('engA')) : at(ST('rackR')),
    done: G => G.sys.engA >= 100 },
  { go: (G, me, S) => { G.fuel = 22; S.f0 = G.stats.fuel; },
    say: (G, me) => me.hold === 'fuel' ? 'Carry it to the fuel intake on the Engine room wall and press {use} to load it.' : 'Fuel is low, see the Fuel meter up top? Take a canister from the crates in the Cargo hold.',
    to: (G, me) => me.hold === 'fuel' ? at(ST('port')) : at(ST('crateA') || STATIONS.find(s => s.kind === 'crate')),
    done: (G, me, S) => G.stats.fuel > S.f0 },
  { go: G => { G.heat = 84; },
    say: () => 'The reactor is running hot. {Hold} {use} on the big red valve beside it until it cools down.',
    to: () => at(ST('vent')),
    done: G => G.heat < 12 },
  { go: G => { SIM.addRocks(G); G.rocks.left = 7; },
    say: () => 'Rocks ahead! Run forward to the Wheelhouse, take the wheel and {hold} {use} to steer us through.',
    to: () => at(ST('helm')),
    done: G => G.rocks.warn <= 0 && G.rocks.left <= 0 },
  { go: () => {}, say: () => "That's the job. Things break, you fix them, and the crew pitches in. The box up here always shows what matters most. Ready for a real shift?", done: () => false, end: true },
];
function startTutorial(){
  startRun(4); tutMark();
  Object.assign(G, { script: { i: -1, say: '' }, calm: true, botsIdle: true, god: true, breaches: [], fires: [], heat: 20 });
  tutGo(0);
}
function tutGo(i){
  const S = G.script, me = G.crew[ME]; S.i = i; S.wait = 0;
  const st = TUT[i]; st.go(G, me, S); sfx(i ? 'done' : 'pick');
  if (st.end){ setTimeout(() => { if (MODE === 'play' && G && G.script) ask('Shift done', 'Nice work. The real thing goes faster, and the crew will grab jobs too. Each of you has a knack, and you will meet yours when the shift starts. The job box and the dots always point to the most urgent thing for you.', [{ label: 'Start a real shift', fn: () => startRun(seatsPick) }, { label: 'Title screen', quiet: true, fn: () => toTitle() }]); }, 2600); }
}
function tutTick(dt){
  const S = G && G.script; if (!S) return;
  const me = G.crew[ME], st = TUT[S.i]; if (!me || !st) return;
  // keep the ship quiet around the lesson
  if (S.i < 5) G.heat = Math.min(G.heat, 40);
  if (S.i !== 4) G.fuel = Math.max(G.fuel, 45);
  if (G.fires.length > 1) G.fires.length = 1;
  for (const k in G.sys) if (G.sys[k] < 100 && !(S.i === 3 && k === 'engA')) G.sys[k] = Math.min(100, G.sys[k] + 40 * dt);
  me.hp = Math.max(me.hp, 60);
  S.say = st.say(G, me, S);
  const to = st.to ? st.to(G, me, S) : null;
  me.order = to ? { text: S.say, x: to.x, y: to.y } : { text: S.say };
  if (st.done(G, me, S)){ S.wait += dt; if (S.wait > .6) tutGo(S.i + 1); }
}
ordSkip.addEventListener('click', () => { if (G && G.script) ask('Skip the first shift?', 'You can play it again any time from the title screen.', [{ label: 'Start a real shift', fn: () => startRun(seatsPick) }, { label: 'Keep going', quiet: true }], true); });

/* ---------------- the title screen: the ship drifts behind the menu with a computer crew aboard ---------------- */
const tcv = $('titleArt'), tctx = tcv.getContext('2d');
let tScale = 1;
/* ---------------- main menu art: the Gull limping through space, straight into trouble ---------------- */
const TA = { rocks: [], bits: [], fx: [], bonkT: 3.2, bitT: 1.5, signT: 3.5, sign: null, shake: 0, sput: 0, sputT: 2.5, clank: null, stars: null, neb: null };
const TBIT = {
  bolt: [[' ## ', '####', ' ## ', ' ## ', ' ## '], { '#': '#b8bcc4' }],
  sock: [['  ww', '  rr', '  rr', 'rrrr', 'rrr '], { w: '#f4eee0', r: '#d8443a' }],
  mug: [['www ', 'wcww', 'wc w', 'wwww'], { w: '#f0ece0', c: '#6a3a20' }],
  duck: [[' yy ', 'yyko', ' yyy', 'yyyy'], { y: '#ffd84a', o: '#ff8a2a', k: '#1a120c' }],
  plate: [['pppppp', 'p.pp.p', 'pppppp'], { p: '#a85a32', '.': '#e8a878' }],
  wrench: [['g  g', 'gggg', ' g  ', ' g  ', ' g  '], { g: '#9aa0a8' }],
  pot: [['gg g', ' gg ', 'tttt', ' tt '], { g: '#5aa04a', t: '#b8603a' }]
};
const TBITK = Object.keys(TBIT);
function pxMap(map, pal, x, y, flip){ const w = map[0].length; for (let j = 0; j < map.length; j++) for (let i = 0; i < w; i++){ const ch = map[j][flip ? w - 1 - i : i]; if (pal[ch]) R(x + i, y + j, 1, 1, pal[ch]); } }
const GLYPH = { G: ['.##', '#..', '#.#', '#.#', '.##'], U: ['#.#', '#.#', '#.#', '#.#', '###'], L: ['#..', '#..', '#..', '#..', '###'] };
function taFx(x, y, vx, vy, life, kind, r){ if (TA.fx.length > 400) TA.fx.shift(); TA.fx.push({ x, y, vx, vy, life, max: life, kind, r: r || 1 }); }
// the ship, 112 x 46, drawn from its top left corner
function drawGull(sx, sy, t){
  const P_ = (x, y, w, h, c) => R(sx + x, sy + y, w, h, c);
  // engine flame, coughing now and then
  const on = TA.sput <= 0, fl = on ? 10 + Math.round((Math.sin(t * 31) + Math.sin(t * 17)) * 3 + 4) : 0;
  if (fl){ for (let k = 0; k < fl; k++){ const f = k / fl, hh = Math.max(1, Math.round(9 * (1 - f) + Math.sin(t * 40 + k) * 1.2)); P_(-1 - k, 26 - hh, 1, hh * 2, f < .35 ? '#fff6c0' : f < .65 ? '#ffd060' : '#ff7a2a'); }
    X.globalAlpha = .35; P_(-fl - 3, 22, 3, 8, '#ff7a2a'); X.globalAlpha = 1; }
  // engine block and nozzle
  P_(4, 18, 11, 17, '#4a4440'); P_(4, 18, 11, 1, '#7a7068'); P_(4, 34, 11, 1, '#2a2420'); for (let v = 21; v < 33; v += 3) P_(6, v, 7, 1, '#2e2824');
  P_(0, 15, 4, 22, '#2e2824'); P_(0, 15, 1, 22, '#8a7a6a'); P_(1, 17, 1, 18, '#5a4e44');
  // hull, with a pointed prow
  for (let y = 14; y <= 38; y++){
    const right = y < 21 ? 98 + (y - 14) * 2 : y > 32 ? 112 - (y - 32) * 2 : 112, left = y === 14 || y === 38 ? 16 : 14;
    const c = y === 14 ? '#d68a52' : y < 17 ? '#b8683e' : y > 36 ? '#4a2416' : y > 33 ? '#6e3420' : '#9a5232';
    P_(left, y, right - left, 1, c);
  }
  // hazard stripes along the belly
  for (let x = 18; x < 98; x++) for (let y = 31; y < 34; y++) P_(x, y, 1, 1, ((x + y) >> 2) % 2 ? '#1a1410' : '#e8b830');
  // plate seams, rivets and rust
  for (const sxm of [26, 40, 54, 68, 82, 96]){ P_(sxm, 15, 1, 16, '#5e2c1a'); P_(sxm - 1, 16, 1, 1, '#e8a878'); P_(sxm + 1, 29, 1, 1, '#e8a878');
    const rl = 2 + Math.floor(hash(sxm, 3) * 4); P_(sxm + 1, 17, 1, rl, '#7a3a1e'); if (hash(sxm, 7) > .5) P_(sxm - 2, 18, 1, rl - 1, '#c26a2a'); }
  // portholes, warm inside; a plant in one
  for (const [cx, k] of [[33, 0], [47, 1], [61, 2]]){ disc(sx + cx, sy + 23, 4, '#3a2a22'); disc(sx + cx, sy + 23, 3, '#ffcf7a'); P_(cx - 1, 21, 1, 1, '#fff2c0');
    if (k === 1){ P_(cx - 1, 24, 3, 2, '#b8603a'); P_(cx - 2, 22, 1, 2, '#4a8a3a'); P_(cx, 21, 1, 3, '#5aa04a'); P_(cx + 1, 22, 1, 1, '#4a8a3a'); }
    if (k === 2 && Math.sin(t * 1.7) > .6){ X.globalAlpha = .7; P_(cx - 1, 22, 2, 3, '#3a2a22'); X.globalAlpha = 1; } } // someone walks past
  // her name, stencilled and chipped
  let gx = 70; for (const ch of 'GULL'){ const g = GLYPH[ch]; for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j][i] === '#'){ P_(gx + i * 2, 19 + j * 2, 2, 2, '#ecd8a8'); const hc = hash(gx + i * 7, j * 13); if (hc < .22) P_(gx + i * 2 + (hc < .11 ? 1 : 0), 19 + j * 2 + (hc * 50 & 1), 1, 1, '#9a5232'); } gx += 7; }
  // a patch, and a fresh breach spitting air
  P_(20, 19, 7, 6, '#8a8478'); P_(20, 19, 7, 1, '#a8a296'); P_(20, 24, 7, 1, '#5a564e'); for (const [a, b] of [[21, 20], [25, 20], [21, 23], [25, 23]]) P_(a, b, 1, 1, '#2a2622');
  P_(100, 26, 4, 3, '#120c0a'); P_(101, 25, 2, 1, '#120c0a'); P_(99, 27, 1, 1, '#2a1410');
  // the prow: cockpit glass with Biscuit looking out
  for (let y = 17; y <= 23; y++){ const r = (y < 21 ? 98 + (y - 14) * 2 : 112) - 3, l = 99 + Math.max(0, 20 - y); if (r > l) P_(l, y, r - l, 1, y < 20 ? '#8fd0ec' : '#ffb84a'); }
  P_(100, 17, 1, 1, '#d8f4ff'); P_(101, 18, 1, 1, '#d8f4ff');
  const bob = Math.sin(t * 5) > 0 ? 0 : 1; P_(102, 20 + bob, 4, 3, '#d8a868'); P_(102, 19 + bob, 1, 2, '#8a5a32'); P_(105, 19 + bob, 1, 2, '#8a5a32'); P_(103, 21 + bob, 1, 1, '#1a120c'); P_(106, 22 + bob, 1, 1, '#1a120c');
  P_(110, 29, 2, 2, '#fff6c0');
  // cargo on deck: a teal box, a red box on fire, a crate on top
  P_(18, 4, 19, 10, '#2f7a78'); P_(18, 4, 19, 1, '#4aa09a'); for (let x = 20; x < 36; x += 2) P_(x, 5, 1, 8, '#245e5c'); P_(26, 6, 1, 7, '#1a4644');
  P_(22, -2, 8, 6, '#c8a040'); P_(22, -2, 8, 1, '#e8c060'); P_(22, 1, 8, 1, '#8a6a28'); P_(25, -2, 1, 6, '#8a6a28');
  P_(38, 6, 18, 8, '#a8402e'); P_(38, 6, 18, 1, '#c8604a'); for (let x = 40; x < 55; x += 2) P_(x, 7, 1, 6, '#7e2e22');
  // the fire
  for (let k = 0; k < 8; k++){ const hh = 4 + Math.round((Math.sin(t * 13 + k * 1.9) + 1) * 3 + (k > 1 && k < 6 ? 3 : 0)), fx = 40 + k * 2;
    P_(fx, 6 - hh, 2, hh, '#ff6a2a'); P_(fx, 6 - Math.round(hh * .65), 2, Math.round(hh * .65), '#ffb03a'); P_(fx, 6 - Math.round(hh * .3), 2, Math.round(hh * .3), '#fff0a0'); }
  // the deck rail with string lights
  P_(58, 9, 38, 1, '#6a5a4e'); for (let x = 58; x <= 94; x += 6) P_(x, 9, 1, 5, '#5a4a40');
  const LC = ['#ff6a5a', '#ffd86a', '#7ae08a', '#7ac8ff'];
  for (let x = 60, i = 0; x < 94; x += 4, i++) if ((Math.floor(t * 2) + i) % 3) P_(x, 11, 1, 1, LC[i % 4]);
  // the deckhand: suits up, climbs out of the roof hatch on a tether, sprays the fire, climbs back in
  const hp = t % 15, HX = 80, out = hp < 12.8;
  const hx = hp < 1.2 || hp >= 11.6 ? HX : hp < 2.4 ? HX - (hp - 1.2) / 1.2 * 10 : hp < 10.4 ? 70 : HX - (11.6 - hp) / 1.2 * 10;
  const hy = hp < 1.2 ? Math.round((1 - hp / 1.2) * 14) : hp >= 11.6 && hp < 12.8 ? Math.round((hp - 11.6) / 1.2 * 14) : 0;
  const walk = (hp >= 1.2 && hp < 2.4) || (hp >= 10.4 && hp < 11.6), step = walk && Math.floor(t * 8) % 2;
  TA.spray = hp >= 2.6 && hp < 10.2;
  const hatchOpen = hp < 1.6 || (hp >= 11.2 && hp < 13.2);
  if (hatchOpen){ P_(HX - 1, 13, 8, 1, '#120c0a'); P_(HX + 7, 8, 1, 6, '#6a6058'); P_(HX + 8, 8, 1, 6, '#4a4038'); }
  if (out){ B.save(); B.beginPath(); B.rect(0, 0, BW, sy + 14); B.clip();
    const x = Math.round(hx), y = hy;
    // tether from the backpack back to the hatch
    if (hx < HX - 1) for (let k = 1; k < 8; k++){ const a = k / 8, tx = x + 7 + (HX + 3 - x - 7) * a; P_(Math.round(tx), Math.round(y + 8 + (13 - 8 - y) * a + Math.sin(a * Math.PI) * 2), 1, 1, '#e8b830'); }
    // backpack
    P_(x + 6, y + 5, 2, 4, '#7a8698'); P_(x + 6, y + 5, 2, 1, '#a8b4c4');
    // legs and boots
    P_(x, y + 10, 2, step ? 2 : 3, '#d8dee6'); P_(x + 3, y + 10, 2, step ? 3 : 2, '#d8dee6');
    P_(x - 1, y + (step ? 12 : 13), 3, 1, '#3a3e48'); P_(x + 3, y + (step ? 13 : 12), 3, 1, '#3a3e48');
    // suit body: white with the crew's orange band and a red patch
    P_(x, y + 5, 6, 5, '#e8ecf0'); P_(x + 4, y + 5, 2, 5, '#b8c0cc'); P_(x, y + 7, 6, 1, '#e8a030'); P_(x + 1, y + 6, 1, 1, '#d84a2a');
    // bubble helmet with a face inside and a blinking antenna
    P_(x + 1, y, 4, 1, '#d8dee6'); P_(x, y + 1, 6, 3, '#d8dee6'); P_(x + 1, y + 4, 4, 1, '#d8dee6');
    P_(x + 1, y + 1, 4, 3, '#4a90c0'); P_(x + 1, y + 2, 2, 2, '#e8b088'); P_(x + 1, y + 2, 1, 1, '#1a120c'); P_(x + 4, y + 1, 1, 1, '#e8f8ff');
    P_(x + 4, y - 1, 1, 1, '#8a9aaa'); if (Math.sin(t * 6) > 0) P_(x + 4, y - 2, 1, 1, '#ff4a3a');
    // the extinguisher: raised to spray, carried low while walking
    const ey = TA.spray ? y + 6 : y + 8;
    P_(x - 5, ey, 4, 4, '#c83a2a'); P_(x - 5, ey, 4, 1, '#e86a5a'); P_(x - 1, ey + 1, 2, 1, '#d8dee6'); if (TA.spray) P_(x - 7, ey + 1, 2, 1, '#3a3430');
    B.restore(); }
  if (!hatchOpen){ P_(HX - 1, 13, 8, 1, '#5a5048'); P_(HX + 2, 12, 2, 1, '#8a7a6a'); }
  // the antenna, with a sock for a flag
  P_(92, -6, 1, 20, '#8a7a6a'); if (Math.sin(t * 4) > 0) P_(91, -8, 3, 2, '#ff4a3a'); else P_(92, -7, 1, 1, '#8a2a20');
  const wv = Math.round(Math.sin(t * 6)); P_(93, -5, 3, 2, '#f4eee0'); P_(96, -5 + wv, 2, 2, '#d8443a'); P_(98, -4 + wv, 1, 2, '#d8443a');
}
function drawRock(x, y, r, i){
  x = Math.round(x); y = Math.round(y);
  disc(x, y, r, '#4a3e38'); if (r > 1){ disc(x - 1, y - 1, Math.max(1, r - 1), '#6e5e52'); R(x - Math.floor(r / 2), y - Math.floor(r / 2), 1, 1, '#a08a76'); }
  if (r > 3){ R(x + 1, y, 2, 1, '#3a302a'); R(x - 2, y + 2, 1, 1, '#3a302a'); }
}
function titleArt(dt){
  const t = performance.now() / 1000, tall = BH > BW * 1.1;
  if (!TA.stars) TA.stars = Array.from({ length: 140 }, (_, i) => ({ x: hash(i, 21), y: hash(21, i), z: .15 + hash(i, 4) * .85, c: hash(i, 8) < .2 ? '#ffe4b0' : hash(i, 9) < .2 ? '#b0d8ff' : '#ffffff' }));
  // deep space, a little colour, stars sliding past
  const g = B.createLinearGradient(0, 0, 0, BH); g.addColorStop(0, '#05060e'); g.addColorStop(.6, '#0e0a1e'); g.addColorStop(1, '#1a0e1e'); B.fillStyle = g; B.fillRect(0, 0, BW, BH);
  for (const [nx, ny, nr, nc] of [[.2, .3, .45, '74,42,106'], [.78, .12, .3, '30,74,90'], [.45, .85, .4, '90,42,58'], [1, .45, .5, '200,90,40']]){ const r = Math.min(BW, BH) * nr, ng = B.createRadialGradient(BW * nx, BH * ny, 0, BW * nx, BH * ny, r); ng.addColorStop(0, `rgba(${nc},.22)`); ng.addColorStop(1, `rgba(${nc},0)`); B.fillStyle = ng; B.fillRect(0, 0, BW, BH); }
  for (const s of TA.stars){ s.x -= dt * s.z * .05; if (s.x < 0) s.x += 1; const sz = s.z > .85 ? 2 : 1; X.globalAlpha = .4 + s.z * .6; R(s.x * BW, s.y * BH, sz, sz, s.c); }
  X.globalAlpha = 1;
  // the gas giant waiting below, with its storm
  const pr = Math.round(tall ? BW * .62 : BH * .66), pcx = Math.round(tall ? BW * .92 : BW * .96), pcy = Math.round(tall ? BH * .5 : BH * 1.12);
  B.save(); B.beginPath(); B.arc(pcx, pcy, pr, 0, Math.PI * 2); B.clip(); B.imageSmoothingEnabled = false; B.fillStyle = '#a85a34'; B.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
  const ps = pr * 2 / planetC.height, pw = planetC.width * ps, po = -((t * 4) % pw);
  for (let x = pcx - pr + po; x < pcx + pr; x += pw) B.drawImage(planetC, Math.round(x), pcy - pr, Math.ceil(pw), pr * 2);
  const sh = B.createRadialGradient(pcx - pr * .35, pcy - pr * .45, pr * .2, pcx, pcy, pr); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(.75, 'rgba(10,4,16,.25)'); sh.addColorStop(1, 'rgba(10,4,16,.85)'); B.fillStyle = sh; B.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
  const ex = pcx - pr * .42, ey = pcy - pr * .52; ell(ex, ey, 9, 5, '#8a2a1e'); ell(ex, ey, 6, 3, '#c8442a'); ell(ex, ey, 3, 1, '#ff8a4a');
  if (Math.sin(t * 2.3) > .93){ X.globalAlpha = .8; line(ex - 14, ey - 10, ex - 8, ey - 4, '#fff6c0'); line(ex - 8, ey - 4, ex - 11, ey + 2, '#fff6c0'); X.globalAlpha = 1; }
  B.restore();
  X.globalAlpha = .25; ring(pcx, pcy, pr + 1, '#ffb070'); X.globalAlpha = 1;
  // where the ship sits
  const bx = tall ? BW * .5 : BW * .67, by = (tall ? BH * .23 : BH * .47) + Math.sin(t * 1.3) * 2;
  const pdx = pcx - bx, pdy = pcy - by, pl = Math.hypot(pdx, pdy) || 1, ux = pdx / pl, uy = pdy / pl;
  const SHIPPTS = [[-40, 18], [-10, 18], [20, 18], [44, 17], [54, 12], [56, 4], [42, -6]];
  const gap = d => { let m = 1e9, mx = 0, my = 0; const cx = bx + ux * d, cy = by + uy * d;
    for (const [qx, qy] of SHIPPTS){ const dd = Math.hypot(cx + qx - pcx, cy + qy - pcy) - pr; if (dd < m){ m = dd; mx = cx + qx; my = cy + qy; } } return [m, mx, my]; };
  if (TA.dim !== BW + 'x' + BH){ TA.dim = BW + 'x' + BH; TA.d = undefined; }
  if (TA.d === undefined){ TA.d = 0; TA.v = 0; let k = 0; while (gap(TA.d)[0] < 14 && k++ < 200) TA.d -= 1; }
  TA.v = Math.min(40, TA.v + 6 * dt); TA.d += TA.v * dt;
  const [gp, gx_, gy_] = gap(TA.d);
  if (gp < 0 && TA.v > 0){ TA.v = -(13 + Math.random() * 4); TA.shake = .3; TA.boink = { x: gx_, y: gy_, life: 1 };
    for (let k = 0; k < 10; k++) taFx(gx_, gy_, (Math.random() - .5) * 50, -10 - Math.random() * 30, .35 + Math.random() * .3, 'spark', 1);
    let k = 0; while (gap(TA.d)[0] < 0 && k++ < 200) TA.d -= 1; }
  const scx = Math.round(bx + ux * TA.d), scy = Math.round(by + uy * TA.d);
  let sx = scx - 56, sy = scy - 20; if (TA.shake > 0){ sx += Math.round((Math.random() - .5) * 3); sy += Math.round((Math.random() - .5) * 3); }
  // things happen
  TA.shake = Math.max(0, TA.shake - dt); TA.sput -= dt; TA.sputT -= dt;
  if (TA.sputT <= 0){ TA.sputT = 2 + Math.random() * 3; TA.sput = .28; for (let k = 0; k < 4; k++) taFx(sx - 2, sy + 26 + (Math.random() - .5) * 6, -20 - Math.random() * 20, (Math.random() - .5) * 8, 1.6, 'smoke', 2 + Math.random() * 2); }
  if (Math.random() < dt * 6) taFx(sx - 4, sy + 26 + (Math.random() - .5) * 4, -26 - Math.random() * 10, (Math.random() - .5) * 4, 2.2, 'trail', 1);
  if (Math.random() < dt * 9) taFx(sx + 41 + Math.random() * 14, sy - 6, -14 - Math.random() * 10, -10 - Math.random() * 8, 1.8, 'smoke', 1 + Math.random() * 2);
  if (TA.spray && Math.random() < dt * 22) taFx(sx + 63, sy + 7, -26 - Math.random() * 10, (Math.random() - .6) * 8, .5, 'spray', 1);
  if (Math.random() < dt * 8) taFx(sx + 101, sy + 27, -10 - Math.random() * 20, (Math.random() - .5) * 18, .35, 'spark', 1);
  if (Math.random() < dt * 5) taFx(sx + 100, sy + 27, -18 - Math.random() * 8, 4 + Math.random() * 6, .9, 'air', 1);
  TA.bitT -= dt; if (TA.bitT <= 0){ TA.bitT = 1.6 + Math.random() * 2.2; const k = TBITK[Math.floor(Math.random() * TBITK.length)]; TA.bits.push({ k, x: sx + 16 + Math.random() * 70, y: sy + (Math.random() < .5 ? 2 : 36), vx: -18 - Math.random() * 16, vy: (Math.random() - .5) * 14, sp: .15 + Math.random() * .3, a: 0 }); }
  if (Math.random() < dt * (tall ? 3 : 4.5)){ const r = 1 + Math.floor(Math.random() * 6); TA.rocks.push({ x: BW + 10, y: scy + (Math.random() - .5) * (Math.random() < .7 ? BH * .55 : BH * 1.1) * (tall ? .6 : 1), r, vx: -(30 + r * 11 + Math.random() * 20), vy: (Math.random() - .5) * 6 }); }
  TA.bonkT -= dt; if (TA.bonkT <= 0){ TA.bonkT = 4 + Math.random() * 3.5; TA.rocks.push({ x: BW + 8, y: sy + 24 + Math.random() * 10, r: 3, vx: -150, vy: 0, bonk: true }); }
  TA.signT -= dt; if (TA.signT <= 0 && !TA.sign){ TA.signT = 16; TA.sign = { x: BW + 40, y: tall ? scy + 48 : scy - 46 }; }
  // behind the ship: small rocks, the sign, junk, smoke
  for (const r of TA.rocks){ r.x += r.vx * dt; r.y += r.vy * dt; }
  TA.rocks = TA.rocks.filter(r => r.x > -12 && !r.gone);
  for (const r of TA.rocks) if (r.r < 4 && !r.bonk) drawRock(r.x, r.y, r.r);
  if (TA.sign){ const s = TA.sign; s.x -= 22 * dt; if (s.x < -80) TA.sign = null; else {
    const x = Math.round(s.x), y = Math.round(s.y + Math.sin(t * 1.1) * 2);
    R(x + 30, y + 14, 2, 18, '#6a6a72'); R(x + 26, y + 30, 10, 3, '#4a4a52'); if (Math.sin(t * 5) > 0) R(x + 30, y + 33, 2, 2, '#ff4a3a');
    R(x - 2, y - 2, 66, 18, '#1a1410'); R(x, y, 62, 14, '#e8e0d0'); R(x + 1, y + 1, 60, 12, '#c83a2a'); mtxt('TURN BACK', x + 31, y + 7, '#fff6e8'); } }
  for (const b of TA.bits){ b.x += b.vx * dt; b.y += b.vy * dt; b.a += dt; const [m, pal] = TBIT[b.k]; pxMap(m, pal, Math.round(b.x), Math.round(b.y), Math.floor(b.a / b.sp) % 2); }
  TA.bits = TA.bits.filter(b => b.x > -10);
  for (const f of TA.fx){ f.life -= dt; f.x += f.vx * dt; f.y += f.vy * dt; }
  TA.fx = TA.fx.filter(f => f.life > 0);
  for (const f of TA.fx){ const k = f.life / f.max;
    if (f.kind === 'smoke' || f.kind === 'trail'){ X.globalAlpha = (f.kind === 'trail' ? .35 : .6) * k; disc(f.x, f.y, Math.round(f.r + (1 - k) * (f.kind === 'trail' ? 3 : 4)), f.kind === 'trail' ? '#6a6070' : '#3a3438'); } }
  X.globalAlpha = 1;
  // headlight into the storm
  X.globalAlpha = .07; for (let i = 0; i < 46; i++){ const hh = Math.round(i * .28); R(sx + 112 + i, sy + 30 - hh, 1, hh * 2 + 1, '#fff6c0'); } X.globalAlpha = 1;
  drawGull(sx, sy, t);
  // in front: sparks, spray, air, the big rocks and the one with our name on it
  for (const f of TA.fx){ const k = f.life / f.max;
    if (f.kind === 'spark') R(f.x, f.y, 1, 1, k > .5 ? '#fff6c0' : '#ffb03a');
    else if (f.kind === 'spray'){ X.globalAlpha = .85 * k; R(f.x, f.y, 2, 1, '#f4f8ff'); X.globalAlpha = 1; }
    else if (f.kind === 'air'){ X.globalAlpha = .5 * k; R(f.x, f.y, 1, 1, '#d8ecff'); X.globalAlpha = 1; } }
  for (const r of TA.rocks){ if (r.bonk){ if (r.x <= sx + 108){ r.gone = true; TA.shake = .35; TA.clank = { x: sx + 104, y: sy + 8, life: 1 };
        for (let k = 0; k < 14; k++) taFx(sx + 108, sy + 28, -40 + Math.random() * 90, (Math.random() - .5) * 70, .4 + Math.random() * .3, 'spark', 1);
        TA.bits.push({ k: 'plate', x: sx + 98, y: sy + 30, vx: -12, vy: 18, sp: .12, a: 0 }); }
      else drawRock(r.x, r.y, r.r); }
    else if (r.r >= 4) drawRock(r.x, r.y, r.r); }
  TA.rocks = TA.rocks.filter(r => !r.gone);
  if (TA.boink){ const c = TA.boink; c.life -= dt; if (c.life <= 0) TA.boink = null; else { X.globalAlpha = Math.min(1, c.life * 2); mtxt('BOINK!', Math.round(c.x + 18), Math.round(c.y + 7 + (1 - c.life) * 6), '#ff9ad0'); X.globalAlpha = 1; } }
  if (TA.clank){ const c = TA.clank; c.life -= dt; if (c.life <= 0) TA.clank = null; else { X.globalAlpha = Math.min(1, c.life * 2); mtxt('CLANK!', c.x + 6, Math.round(c.y - (1 - c.life) * 10), '#ffd86a'); X.globalAlpha = 1; } }
}
function titleFrame(dt){
  dt = Math.min(dt, .05);
  const w = innerWidth, h = innerHeight, tall = h > w * 1.1;
  tScale = Math.max(2, Math.floor(tall ? w / 175 : Math.min(h / 165, w / 300)));
  const bw = Math.ceil(w / tScale), bh = Math.ceil(h / tScale);
  if (buf.width !== bw || buf.height !== bh){ buf.width = bw; buf.height = bh; }
  BW = bw; BH = bh; X = B;
  titleArt(dt);
  if (tcv.width !== Math.round(w) || tcv.height !== Math.round(h)){ tcv.width = Math.round(w); tcv.height = Math.round(h); }
  tctx.imageSmoothingEnabled = false; tctx.drawImage(buf, 0, 0, BW, BH, 0, 0, BW * tScale, BH * tScale);
}
function showBest(){
  const box = $('tSave'), dl = $('tSaveL'); dl.textContent = '';
  if (!BEST.length){ box.hidden = true; return; }
  box.hidden = false;
  BEST.slice(0, 3).forEach((r, i) => { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = `${i + 1}. ${r.co ? 'Co-op' : 'Solo'}, crew of ${r.crew}`; dd.textContent = `${fmtT(r.t)} · ${r.km.toLocaleString()} km`; dl.appendChild(dt); dl.appendChild(dd); });
}

/* ---------------- settings ---------------- */
const setEl = $('settings');
function openSettings(){ setEl.classList.toggle('fromtitle', MODE === 'title'); setEl.hidden = false; $('lobby').hidden = true; prefsShow(); $('btnSettings').setAttribute('aria-pressed', 'true'); if (INK === 'pad') navFocus($('setBack')); }
function closeSettings(){ const was = !setEl.hidden; setEl.hidden = true; $('btnSettings').setAttribute('aria-pressed', 'false'); if (was && MODE === 'play' && paused && G && !G.over && !askOn && !NET.role) pauseCard(); if (was && MODE === 'title' && INK === 'pad') navFocus($('tSet')); }
$('tSet').addEventListener('click', () => { audio(); openSettings(); });
// What's new: its own pop-up, with a New tag until you've seen this version's list
const NEW_K = 'sinking-ship-seen';
function newDot(){ let seen = ''; try { seen = localStorage.getItem(NEW_K) || ''; } catch (e) {} $('tNewDot').hidden = seen === GAME_VER; }
function newClose(){ $('whatsNew').hidden = true; if (INK === 'pad') navFocus($('tNew')); }
$('tNew').addEventListener('click', () => { audio(); closeSettings(); $('lobby').hidden = true; $('whatsNew').hidden = false; $('whatsNew').scrollTop = 0; try { localStorage.setItem(NEW_K, GAME_VER); } catch (e) {} newDot(); if (INK === 'pad') navFocus($('newBack')); });
$('newBack').addEventListener('click', newClose);
newDot();
$('setBack').addEventListener('click', closeSettings);
$('btnSettings').addEventListener('click', () => { if (setEl.hidden) openSettings(); else closeSettings(); });
$('btnPause').addEventListener('click', togglePause);
$('setQuit').addEventListener('click', () => { if (NET.role) netLeave(); toTitle(); });
$('setWipe').addEventListener('click', () => ask('Clear best runs?', 'Your best times on this computer will be erased.', [{ label: 'Clear', fn: () => { BEST = []; bestSave(); showBest(); toast('Best runs cleared.'); } }, { label: 'Cancel', quiet: true }], true));
function prefsApply(){
  document.body.classList.toggle('nooutline', !PREFS.outline); document.body.classList.toggle('nocrt', !PREFS.crt);
  document.documentElement.style.setProperty('--ui', String(Math.round((+PREFS.ui || 1) * scr().ui * 100) / 100));
  if (A) A.master.gain.setTargetAtTime(.8 * mVol(), A.ctx.currentTime, .05);
}
const TOG = [['pMus', 'mus'], ['pKlax', 'klax'], ['pBg', 'bg'], ['pShake', 'shake'], ['pArrows', 'arrows'], ['pCrt', 'crt'], ['pFlash', 'flash'], ['pOutline', 'outline'], ['pNames', 'names'], ['pMini', 'mini'], ['pRumble', 'rumble']];
const SELS = [['pRes', 'res', false], ['pFps', 'fps', true], ['pUi', 'ui', true], ['pCam', 'cam', false], ['pTouch', 'touch', false], ['pScreen', 'screen', false]];
function prefsShow(){
  const tg = (id, on) => { const b = $(id); b.textContent = on ? 'On' : 'Off'; b.setAttribute('aria-pressed', String(!!on)); };
  for (const [id, k] of TOG) tg(id, PREFS[k]); tg('pTitleMus', TM.on);
  for (const [id, k] of SELS) $(id).value = String(PREFS[k] == null && k === 'screen' ? 'pc' : PREFS[k]);
  $('pVol').value = PREFS.vol; $('pVolO').textContent = PREFS.vol + '%';
}
for (const [id, k] of TOG) $(id).addEventListener('click', () => { PREFS[k] = !PREFS[k]; prefsSave(); prefsShow(); prefsApply(); if (k === 'names') buildShip(); });
for (const [id, k, num] of SELS) $(id).addEventListener('change', e => { PREFS[k] = num ? +e.target.value : e.target.value; prefsSave(); prefsApply(); resize(); });
$('pVol').addEventListener('input', e => { PREFS.vol = +e.target.value; $('pVolO').textContent = PREFS.vol + '%'; prefsSave(); prefsApply(); });
const tMusic = $('tMusic');
function tmShow(){ tMusic.textContent = TM.on ? 'Music on' : 'Music off'; tMusic.setAttribute('aria-pressed', String(TM.on)); }
tMusic.addEventListener('click', e => { e.stopPropagation(); audio(); TM.on = !TM.on; PREFS.tmus = TM.on; prefsSave(); tmShow(); prefsShow(); });
$('pTitleMus').addEventListener('click', () => { audio(); TM.on = !TM.on; PREFS.tmus = TM.on; prefsSave(); tmShow(); prefsShow(); });
$('startBtn').addEventListener('click', () => { audio(); if (NET.role) netLeave();
  if (!tutSeen()) ask('First time aboard?', 'Maggie the foreman can walk you through one of each job first. It takes about three minutes.', [{ label: 'First shift', fn: () => startTutorial() }, { label: 'Straight to Endless', quiet: true, fn: () => { tutMark(); startRun(seatsPick); } }], true);
  else startRun(seatsPick); });
$('tTut').addEventListener('click', () => { audio(); if (NET.role) netLeave(); startTutorial(); });
document.addEventListener('pointerdown', () => audio(), { once: true });
document.addEventListener('visibilitychange', () => { if (!A) return; if (document.hidden && !PREFS.bg) A.ctx.suspend(); else A.ctx.resume(); });

/* ---------------- new versions: offer a reload ---------------- */
let verSeen = '';
function verCheck(){
  if (typeof fetch !== 'function' || !/^https?:/.test(location.protocol)) return;
  fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
    const v = j && typeof j.v === 'string' ? j.v.slice(0, 12) : ''; if (!v || v === GAME_VER || v === verSeen) return;
    if (MODE === 'title' && !NET.role){ location.reload(); return; }
    if (askOn) return; verSeen = v;
    ask(`Version ${v} is out`, `The ship got some changes. Reload to get them.${NET.role ? ' Your crew will need to join again, with the same room code.' : ' This run ends when you reload.'}`,
      [{ label: 'Reload now', fn: () => location.reload() }, { label: 'Later', quiet: true }]);
  }).catch(() => {});
}
try { setInterval(verCheck, 240000); document.addEventListener('visibilitychange', () => { if (!document.hidden) verCheck(); }); } catch (e) {}

/* ---------------- CO-OP: browser to browser with PeerJS, the host runs the ship ---------------- */
const NET = { role: null, peer: null, conns: [], host: null, members: [], inputs: {}, code: '', snapT: 0, sendT: 0, lastIn: '', log: [] };
const PEER_PREFIX = 'sinkingship-pbs-';
function nlog(s){ NET.log.push(new Date().toISOString().slice(11, 19) + ' ' + s); if (NET.log.length > 80) NET.log.shift(); const d = $('devLog'); if (d) d.textContent = NET.log.slice(-12).join('\n'); }
let peerLib = null;
function loadPeer(){
  if (peerLib) return peerLib;
  peerLib = new Promise((res, rej) => {
    if (window.Peer) return res(window.Peer);
    const urls = ['https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js', 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js'];
    const tryN = i => { if (i >= urls.length){ peerLib = null; return rej(new Error('load')); } const s = document.createElement('script'); s.src = urls[i]; s.onload = () => res(window.Peer); s.onerror = () => tryN(i + 1); document.head.appendChild(s); };
    tryN(0);
  });
  return peerLib;
}
const stEl = $('coopStatus');
function coopStatus(s){ stEl.textContent = s; nlog(s); }
function coopCode(code){ stEl.textContent = ''; const a = document.createElement('span'); a.textContent = 'Your room code:'; const b = document.createElement('b'); b.className = 'rcode'; b.textContent = code; const c = document.createElement('span'); c.textContent = 'Share it with your crew, then press Launch.'; stEl.append(a, b, c); nlog('Room code ' + code); }
function roomCode(){ let c = ''; try { c = localStorage.getItem(ROOM_K) || ''; } catch (e) {} if (!/^[A-Z]{5}$/.test(c)){ const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; c = ''; for (let i = 0; i < 5; i++) c += L[Math.floor(Math.random() * L.length)]; try { localStorage.setItem(ROOM_K, c); } catch (e) {} } return c; }
function crewShow(){
  const ul = $('crewList'); ul.textContent = '';
  const list = NET.role === 'host' ? [{ name: myName() || 'Host', me: 1 }].concat(NET.members) : NET.roster || [];
  list.forEach(m => { const li = document.createElement('li'); li.textContent = (m.name || 'Crew') + (m.me ? ' (you)' : ''); ul.appendChild(li); });
  const seats = Math.max(seatsPick, list.length); const bots = seats - list.length;
  if (bots > 0){ const li = document.createElement('li'); li.textContent = `${bots} computer crew${bots > 1 ? 'mates' : 'mate'} fill the empty seats`; li.style.color = 'var(--muted)'; ul.appendChild(li); }
  $('crewRow').hidden = !NET.role; $('coopLaunch').hidden = NET.role !== 'host';
}
$('tCoop').addEventListener('click', () => { audio(); $('lobby').hidden = false; closeSettings(); $('coopName').value = myName(); crewShow(); });
$('lobbyBack').addEventListener('click', () => { $('lobby').hidden = true; });
$('coopName').addEventListener('input', e => { try { localStorage.setItem(NAME_K, e.target.value.trim().slice(0, 14)); } catch (er) {} });
$('coopHost').addEventListener('click', () => netHost());
$('coopJoin').addEventListener('click', () => netJoin($('coopCode').value));
$('coopCode').addEventListener('keydown', e => { if (e.key === 'Enter') netJoin(e.target.value); });
$('coopLaunch').addEventListener('click', () => hostLaunch());
$('coopLeave').addEventListener('click', () => { netLeave(); crewShow(); coopStatus('Not connected.'); });
function netLeave(){
  try { for (const c of NET.conns) c.close(); if (NET.host) NET.host.close(); if (NET.peer) NET.peer.destroy(); } catch (e) {}
  Object.assign(NET, { role: null, peer: null, conns: [], host: null, members: [], inputs: {}, roster: null });
  showTags = false;
}
function netSend(m){ const s = JSON.stringify(m); for (const c of NET.conns) if (c.open) try { c.send(s); } catch (e) {} }
async function netHost(){
  if (NET.role) netLeave();
  coopStatus('Opening the room...');
  let Peer; try { Peer = await loadPeer(); } catch (e) { coopStatus('Could not load the co-op link. Check the connection.'); return; }
  NET.code = roomCode(); NET.role = 'host'; crewShow();
  const peer = new Peer(PEER_PREFIX + NET.code); NET.peer = peer;
  peer.on('open', () => { coopCode(NET.code); });
  peer.on('error', e => { coopStatus(e && e.type === 'unavailable-id' ? 'That room is already open in another tab.' : 'Co-op hiccup: ' + (e && e.type || 'unknown')); });
  peer.on('connection', conn => {
    conn.on('open', () => { NET.conns.push(conn); nlog('joined ' + conn.peer); });
    conn.on('data', d => hostData(conn, d));
    conn.on('close', () => hostDrop(conn));
    conn.on('error', () => hostDrop(conn));
  });
}
function hostData(conn, d){
  let m; try { m = typeof d === 'string' ? JSON.parse(d) : d; } catch (e) { return; }
  if (m.k === 'hi'){
    const name = String(m.name || 'Crew').slice(0, 14);
    const seatLimit = 10;
    if (NET.members.length + 1 >= seatLimit){ try { conn.send(JSON.stringify({ k: 'full' })); } catch (e) {} return; }
    NET.members = NET.members.filter(x => x.peer !== conn.peer); NET.members.push({ peer: conn.peer, name });
    crewShow(); toast(`${name} came aboard.`);
    lobbyCast();
    if (MODE === 'play' && G && !G.over) seatLate(conn.peer, name);
  } else if (m.k === 'in'){ const q = NET.inputs[conn.peer] || (NET.inputs[conn.peer] = { ix: 0, iy: 0, use: false, press: false, drop: false }); q.ix = +m.x || 0; q.iy = +m.y || 0; q.use = !!m.u; if (m.p) q.press = true; if (m.d) q.drop = true; q.mini = !!m.mi; q.mg = typeof m.g === 'string' ? m.g.slice(0, 12) : null; }
  else if (m.k === 'work' && G && !G.over){ const c = G.crew.find(o => o.peer === conn.peer); if (c && typeof m.key === 'string'){ const r = SIM.work(G, c, m.key.slice(0, 12), +m.a || 0); if (r) c.sfx = r; } }
}
function hostDrop(conn){
  NET.conns = NET.conns.filter(c => c !== conn);
  const m = NET.members.find(x => x.peer === conn.peer); NET.members = NET.members.filter(x => x.peer !== conn.peer);
  delete NET.inputs[conn.peer];
  if (G) for (const c of G.crew) if (c.peer === conn.peer){ c.peer = null; c.bot = true; c.mini = false; c.mg = null; c.name = SIM.CAST[c.cast].name; }
  if (m) toast(`${m.name} left. A computer crewmate took over.`);
  crewShow(); lobbyCast();
}
function lobbyCast(){ netSend({ k: 'lobby', roster: [{ name: myName() || 'Host' }].concat(NET.members.map(x => ({ name: x.name }))), seats: seatsPick }); }
function seatLate(peerId, name){
  // a late joiner takes over a computer crewmate's seat, or a new seat if all are taken
  let c = G.crew.find(o => o.bot && o.id !== ME);
  if (!c){ const n = SIM.newGame(G.crew.length + 1).crew[G.crew.length]; const used = new Set(G.crew.map(o => o.cast)); const free = SIM.CAST.findIndex((_, i) => !used.has(i)); if (free >= 0){ n.cast = free; n.role = SIM.CAST[free].role; } G.crew.push(n); c = n; }
  c.bot = false; c.peer = peerId; c.name = name; c.job = null;
  const conn = NET.conns.find(x => x.peer === peerId); if (conn) try { conn.send(JSON.stringify({ k: 'start', me: c.id })); } catch (e) {}
}
function hostLaunch(){
  if (NET.role !== 'host') return;
  const humans = [{ name: myName() || 'Host', peer: null }].concat(NET.members.map(m => ({ name: m.name, peer: m.peer })));
  startRun(Math.max(seatsPick, humans.length), humans, 0);
  showTags = true;
  for (const conn of NET.conns){ const c = G.crew.find(o => o.peer === conn.peer); try { conn.send(JSON.stringify({ k: 'start', me: c ? c.id : -1 })); } catch (e) {} }
  netSnap(true);
}
function snapOf(G){
  const r2 = v => Math.round(v * 100) / 100;
  return { t: r2(G.t), alt: r2(G.alt), hull: r2(G.hull), o2: r2(G.o2), heat: r2(G.heat), fuel: r2(G.fuel), power: r2(G.power), thrust: r2(G.thrust), dist: Math.round(G.dist),
    sys: G.sys, breaches: G.breaches.map(b => [b.id, b.x, b.y, r2(b.p)]), fires: G.fires.map(f => [f.id, f.x, f.y, r2(f.p)]),
    rocks: { warn: r2(G.rocks.warn), left: r2(G.rocks.left), hits: G.rocks.hits.slice(-4) },
    crew: G.crew.map(c => [c.id, c.name, c.color, r2(c.x), r2(c.y), r2(c.fx), r2(c.fy), c.hold, Math.round(c.hp), r2(c.down), c.work, r2(c.walkT), c.bot ? 1 : 0, r2(c.ix), r2(c.iy), c.sfx || 0, r2(c.hurtT), !c.bot && c.order ? [c.order.text, c.order.x === undefined ? null : r2(c.order.x), c.order.y === undefined ? null : r2(c.order.y)] : 0, c.cast]),
    clue: clueOf(G), over: G.over, stats: G.stats, events: G.events.slice(-5) };
}
function netSnap(force){ if (!G) return; netSend({ k: 'snap', s: snapOf(G) }); for (const c of G.crew) c.sfx = null; }
function netHostTick(dt){ NET.snapT -= dt; if (NET.snapT <= 0){ NET.snapT = 1 / 15; netSnap(); } }
async function netJoin(code){
  code = String(code || '').trim().toUpperCase(); if (!/^[A-Z]{5}$/.test(code)){ coopStatus('Room codes are 5 letters.'); return; }
  if (NET.role) netLeave();
  coopStatus('Looking for the ship...');
  let Peer; try { Peer = await loadPeer(); } catch (e) { coopStatus('Could not load the co-op link. Check the connection.'); return; }
  NET.role = 'guest'; NET.code = code; crewShow();
  const peer = new Peer(); NET.peer = peer;
  peer.on('error', e => coopStatus(e && e.type === 'peer-unavailable' ? 'No ship with that code. Check the letters, and that the host pressed Host.' : 'Co-op hiccup: ' + (e && e.type || 'unknown')));
  peer.on('open', () => {
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true }); NET.host = conn; NET.conns = [conn];
    const to = setTimeout(() => { if (!conn.open) coopStatus('Joining is taking a while. Some networks block browser-to-browser links; try another network if it keeps timing out.'); }, 9000);
    conn.on('open', () => { clearTimeout(to); coopStatus('Aboard. Waiting for the host to launch.'); conn.send(JSON.stringify({ k: 'hi', name: myName() || 'Crew' })); });
    conn.on('data', d => guestData(d));
    conn.on('close', () => { if (NET.role === 'guest'){ toast('The host closed the ship.'); netLeave(); if (MODE === 'play') toTitle(); coopStatus('Not connected.'); crewShow(); } });
  });
}
function guestData(d){
  let m; try { m = typeof d === 'string' ? JSON.parse(d) : d; } catch (e) { return; }
  if (m.k === 'lobby'){ NET.roster = m.roster; seatsPick = m.seats || seatsPick; crewShow(); }
  else if (m.k === 'full'){ coopStatus('That ship is full.'); netLeave(); }
  else if (m.k === 'start'){ if (MODE !== 'play' || !G || G.over){ startRun(4, null, 0); G.crew = []; } ME = m.me; showTags = true; NET.prev = null; }
  else if (m.k === 'snap' && MODE === 'play'){ guestApply(m.s); }
  else if (m.k === 'title'){ toast('The host went back to the title screen.'); toTitle(); }
}
function guestApply(s){
  if (!G) return;
  const was = G.crew;
  const crew = s.crew.map(a => { const o = was.find(c => c.id === a[0]);
    const c = { id: a[0], name: a[1], color: a[2], tx: a[3], ty: a[4], fx: a[5], fy: a[6], hold: a[7], hp: a[8], down: a[9], work: a[10], walkT: a[11], bot: !!a[12], ix: a[13], iy: a[14], sfx: a[15], hurtT: a[16], order: a[17] ? { text: a[17][0], x: a[17][1] === null ? undefined : a[17][1], y: a[17][2] === null ? undefined : a[17][2] } : null, cast: a[18] | 0 };
    c.role = SIM.CAST[c.cast] ? SIM.CAST[c.cast].role : '';
    c.x = o ? o.x : c.tx; c.y = o ? o.y : c.ty; if (Math.hypot(c.x - c.tx, c.y - c.ty) > 3){ c.x = c.tx; c.y = c.ty; } return c; });
  Object.assign(G, { t: s.t, alt: s.alt, hull: s.hull, o2: s.o2, heat: s.heat, fuel: s.fuel, power: s.power, thrust: s.thrust, dist: s.dist, sys: s.sys,
    breaches: s.breaches.map(a => ({ id: a[0], x: a[1], y: a[2], p: a[3] })), fires: s.fires.map(a => ({ id: a[0], x: a[1], y: a[2], p: a[3] })),
    rocks: s.rocks, crew, stats: s.stats, events: s.events, clue: s.clue || null });
  if (!G.roleShown && crew.some(c => c.id === ME)){ G.roleShown = true; roleCard(); }
  if (s.over && !G.over) G.over = s.over;
  for (const c of crew) if (c.sfx && c.id !== ME && Math.random() < .3) playCrewSfx(c);
}
function netGuestTick(dt){
  // smooth everyone toward where the host says they are
  for (const c of G.crew){ c.x += (c.tx - c.x) * Math.min(1, dt * 12); c.y += (c.ty - c.y) * Math.min(1, dt * 12); }
  const inp = readInput(); const me = G.crew.find(c => c.id === ME);
  let held = mgTick(dt, inp);
  if (!held && inp.press && me){ const p = mgWant(me); if (p){ mgOpen(p); held = true; } }
  if (held){ inp.ix = inp.iy = 0; inp.use = false; inp.press = false; inp.drop = false; }
  if (me){ me.x += inp.ix * 4.3 * dt * .5; me.y += inp.iy * 4.3 * dt * .5; }
  NET.sendT -= dt;
  const sig = [inp.ix.toFixed(2), inp.iy.toFixed(2), inp.use, MGO ? MGO.key : '', PREFS.mini !== false].join();
  if (inp.press || inp.drop || sig !== NET.lastIn || NET.sendT <= 0){ NET.lastIn = sig; NET.sendT = .25; if (NET.host && NET.host.open) try { NET.host.send(JSON.stringify({ k: 'in', x: +inp.ix.toFixed(2), y: +inp.iy.toFixed(2), u: inp.use ? 1 : 0, p: inp.press ? 1 : 0, d: inp.drop ? 1 : 0, mi: PREFS.mini !== false ? 1 : 0, g: MGO ? MGO.key : 0 })); } catch (e) {} }
}
function netWork(key, amt){ if (NET.host && NET.host.open) try { NET.host.send(JSON.stringify({ k: 'work', key, a: Math.round(amt * 1000) / 1000 })); } catch (e) {} }

/* ---------------- DEV MODE start (delete from here to "DEV MODE end" to take it out) ----------------
   The pass code is the same one as Meadow Mixer's. It only keeps casual players out: it is checked here in the page. */
const devHash = s => { let x = 5381; for (const ch of s) x = ((x << 5) + x + ch.charCodeAt(0)) | 0; return (x >>> 0).toString(36); };
const DEV_H = '1a3qfrd', DEV_K = 'sinkingDevKey';
const devRow = $('devRow'), devLock = $('devLock'), devCode = $('devCode');
const devOn = v => { devRow.hidden = !v; devLock.hidden = !!v; try { if (v) localStorage.setItem(DEV_K, DEV_H); else localStorage.removeItem(DEV_K); } catch (e) {} };
{ let ok = false; try { ok = localStorage.getItem(DEV_K) === DEV_H; } catch (e) {} devRow.hidden = !ok; devLock.hidden = ok; }
const devTry = () => { const code = devCode.value.trim(); devCode.value = ''; if (devHash('mm-dev:' + code) === DEV_H){ devOn(true); toast('Developer mode unlocked. It’s at the bottom of Settings.'); } else toast('That pass code isn’t right.'); };
$('devUnlock').addEventListener('click', devTry);
devCode.addEventListener('keydown', e => { if (e.key === 'Enter') devTry(); });
devRow.addEventListener('click', e => {
  const b = e.target.closest('[data-dev]'); if (!b) return;
  const k = b.dataset.dev;
  if (k === 'off'){ devOn(false); toast('Developer mode locked.'); return; }
  if (k === 'log'){ try { navigator.clipboard.writeText(NET.log.join('\n')); toast('Log copied.'); } catch (er) {} return; }
  if (k === 'seats'){ seatsPick = seatsPick >= 10 ? 2 : seatsPick + 1; toast(`Crew size ${seatsPick} for the next run.`); crewShow(); if (NET.role === 'host') lobbyCast(); return; }
  if (!G || MODE !== 'play' || NET.role === 'guest'){ toast('Start a run first (as the host in co-op).'); return; }
  const tog = () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); return on; };
  ({
    breach: () => SIM.addBreach(G), fire: () => SIM.addFire(G), fault: () => SIM.addFault(G), rocks: () => SIM.addRocks(G), heat: () => { G.heat = 92; },
    fill: () => Object.assign(G, { alt: 100, hull: 100, o2: 100, fuel: 100, heat: 0 }),
    calm: () => { G.breaches = []; G.fires = []; for (const s in G.sys) G.sys[s] = 100; G.rocks.warn = G.rocks.left = 0; },
    god: () => { G.god = tog(); }, fast: () => { devFast = tog(); }, skip: () => { G.t += 120; },
    botme: () => { botMe = tog(); if (!botMe && G.crew[ME]){ G.crew[ME].bot = false; G.crew[ME].job = null; } },
    sink: () => { G.alt = 0.01; G.god = false; },
  })[k]?.();
  toast('Done: ' + b.textContent);
});
/* ---------------- DEV MODE end ---------------- */

/* ---------------- start up ---------------- */
buildPlanet(); buildShip();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => buildShip());
prefsApply(); prefsShow(); tmShow(); showBest(); resize();
$('coopCode').value = ''; $('coopName').value = myName();
window.SINKING = { SIM, TA, get G(){ return G; }, get MGO(){ return MGO; }, MGL, DOG, start: () => startRun(seatsPick), get MODE(){ return MODE; }, get paused(){ return paused; }, get INK(){ return INK; }, get P(){ return P; }, get BW(){ return BW; }, padNames: () => padN() }; // for testing from the console
requestAnimationFrame(frame);
// first time on this device: what are they playing on? Remembered in this browser; change it in Settings.
function screenAsk(){
  const guess = matchMedia && matchMedia('(pointer:coarse)').matches && Math.min(innerWidth, innerHeight) < 820 ? 0 : 1;
  const pick = k => { PREFS.screen = k; prefsSave(); prefsApply(); resize(); prefsShow(); toast('Got it. Change it any time in Settings, under Screen.', 3000); if (INK === 'pad') navFocus($('startBtn')); };
  ask('What are you playing on?', 'Words, buttons and the ship get sized to fit, so you can read everything from where you sit.',
    [{ label: 'Phone or tablet', fn: () => pick('phone') }, { label: 'Computer', fn: () => pick('pc') }, { label: 'Big TV from the couch', fn: () => pick('tv') }], guess);
  try { $('askB').children[guess].focus({ preventScroll: true }); } catch (e) {}
}
if (!PREFS.screen) setTimeout(() => { if (MODE === 'title' && !askOn) screenAsk(); }, 400);
})();
