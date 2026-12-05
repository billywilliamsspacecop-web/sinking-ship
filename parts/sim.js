/* ================= SIM: the ship, its troubles and its crew. No DOM here, so it also runs headless for balance tests.
   The host runs this; co-op guests only draw what the host sends. ================= */
const SIM = (() => {
'use strict';
const TS = 24;                 // pixels per tile when drawn
const MW = 50, MH = 26;        // map size in tiles
const CREW_SEATS = 4;          // default crew size; co-op can raise it (built for ~10)
const COLORS = ['#ff9a3c', '#5fe3ff', '#9cf05a', '#ff7ac8', '#ffe45c', '#b48cff', '#ff5a5a', '#e8ecff', '#3cd6a0', '#8fa6ff'];
const BOT_NAMES = ['Rook', 'Juno', 'Pip', 'Vega', 'Moss', 'Tal', 'Iko', 'Bram', 'Nell', 'Ozzy'];
// the cast: ten deckhands, each with a knack. Bots and people alike get one.
const CAST = [
  { key: 'dot',     name: 'Dot',     role: 'Mechanic',     perk: 'You fix machines faster.',                             p: { fix: 1.6 } },
  { key: 'brick',   name: 'Brick',   role: 'Welder',       perk: 'You weld breaches faster.',                            p: { weld: 1.6 } },
  { key: 'ash',     name: 'Ash',     role: 'Firefighter',  perk: 'You put out fires faster and fire barely burns you.',  p: { spray: 1.6, burn: .35 } },
  { key: 'skip',    name: 'Skip',    role: 'Pilot',        perk: 'You steer through rocks more cleanly.',                p: { steer: .25 } },
  { key: 'juniper', name: 'Juniper', role: 'Empath',       perk: 'Biscuit the crew mutt shows you where trouble starts next.', p: { clue: 1 } },
  { key: 'mo',      name: 'Mo',      role: 'Cook',         perk: 'Crew near you heal faster.',                           p: { aura: 6 } },
  { key: 'tank',    name: 'Tank',    role: 'Hauler',       perk: 'You carry fuel at full speed and each can holds more.', p: { haul: 1 } },
  { key: 'volt',    name: 'Volt',    role: 'Reactor tech', perk: 'You vent the reactor faster.',                         p: { vent: 1.6 } },
  { key: 'zip',     name: 'Zip',     role: 'Runner',       perk: 'You run faster.',                                      p: { speed: 1.18 } },
  { key: 'doc',     name: 'Doc',     role: 'Medic',        perk: 'You take less damage and get back up sooner.',         p: { tough: .6, downT: 4 } },
];
const perk = (c, k, d) => { const q = CAST[c.cast] && CAST[c.cast].p[k]; return q === undefined ? d : q; };

/* ---------- ship layout ---------- */
// rooms as rectangles of floor; walls grow around any floor automatically
// The Gull: a rusty old cargo hauler the crew has made homey
const ROOMS = [
  { id: 'engine', name: 'Engine room', at: 'in the Engine room', x: 3,  y: 6,  w: 8, h: 14 },
  { id: 'hall',   name: '',            at: 'in the corridor',    x: 11, y: 12, w: 30, h: 2, hall: true },
  { id: 'reactor',name: 'Reactor',     at: 'in the Reactor',     x: 13, y: 4,  w: 9, h: 7 },
  { id: 'tools',  name: 'Workshop',    at: 'in the Workshop',    x: 23, y: 5,  w: 8, h: 6 },
  { id: 'shield', name: 'Shield deck', at: 'on the Shield deck', x: 32, y: 6,  w: 7, h: 5 },
  { id: 'o2',     name: 'Greenhouse',  at: 'in the Greenhouse',  x: 13, y: 15, w: 9, h: 7 },
  { id: 'cargo',  name: 'Cargo hold',  at: 'in the Cargo hold',  x: 23, y: 15, w: 8, h: 6 },
  { id: 'med',    name: 'Bunk room',   at: 'in the Bunk room',   x: 32, y: 15, w: 7, h: 5 },
  { id: 'bridge', name: 'Wheelhouse',  at: 'in the Wheelhouse',  x: 41, y: 9,  w: 6, h: 8 },
];
const DOORS = [[17, 11], [26, 11], [35, 11], [17, 14], [26, 14], [35, 14]];
// 0 space, 1 floor, 2 wall
const grid = new Uint8Array(MW * MH), roomAt = new Array(MW * MH).fill(null);
const I = (x, y) => y * MW + x;
for (const r of ROOMS) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++){ grid[I(x, y)] = 1; roomAt[I(x, y)] = r.id; }
// the bridge narrows to a nose
for (const [x, y] of [[46, 9], [46, 10], [46, 15], [46, 16]]){ grid[I(x, y)] = 0; roomAt[I(x, y)] = null; }
for (const [x, y] of DOORS){ grid[I(x, y)] = 1; roomAt[I(x, y)] = 'hall'; }
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++){
  if (grid[I(x, y)]) continue;
  let n = false;
  for (let dy = -1; dy <= 1 && !n; dy++) for (let dx = -1; dx <= 1; dx++){ const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < MW && yy < MH && grid[I(xx, yy)] === 1){ n = true; break; } }
  if (n) grid[I(x, y)] = 2;
}
const walk = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH && grid[I(x, y)] === 1;
const room = id => ROOMS.find(r => r.id === id);
const floorTiles = id => { const out = []; for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (roomAt[I(x, y)] === id && walk(x, y)) out.push([x, y]); return out; };

/* ---------- stations: things you use. Tile coords; a station's tile is not walkable. ---------- */
const STATIONS = [
  { id: 'rackW', kind: 'rack', tool: 'weld',   x: 24, y: 5, room: 'tools',  label: 'Welder rack' },
  { id: 'rackE', kind: 'rack', tool: 'ext',    x: 26, y: 5, room: 'tools',  label: 'Extinguisher rack' },
  { id: 'rackR', kind: 'rack', tool: 'wrench', x: 28, y: 5, room: 'tools',  label: 'Wrench rack' },
  { id: 'rackE2',kind: 'rack', tool: 'ext',    x: 9,  y: 6, room: 'engine', label: 'Extinguisher rack' },
  { id: 'rackW2',kind: 'rack', tool: 'weld',   x: 37, y: 19,room: 'med',    label: 'Welder rack' },
  { id: 'crate', kind: 'crate',                x: 24, y: 19, room: 'cargo', label: 'Fuel canisters' },
  { id: 'crate2',kind: 'crate',                x: 26, y: 19, room: 'cargo', label: 'Fuel canisters' },
  { id: 'port',  kind: 'port',                 x: 3,  y: 12, room: 'engine',label: 'Fuel intake' },
  { id: 'engA',  kind: 'sys', sys: 'engA',     x: 4,  y: 7,  room: 'engine',label: 'Port engine' },
  { id: 'engB',  kind: 'sys', sys: 'engB',     x: 4,  y: 18, room: 'engine',label: 'Starboard engine' },
  { id: 'core',  kind: 'sys', sys: 'reactor',  x: 17, y: 7,  room: 'reactor',label: 'Reactor', big: 1 },
  { id: 'vent',  kind: 'vent',                 x: 21, y: 4,  room: 'reactor',label: 'Coolant vent' },
  { id: 'o2p',   kind: 'sys', sys: 'o2',       x: 17, y: 18, room: 'o2',    label: 'Greenhouse', big: 1 },
  { id: 'shd',   kind: 'sys', sys: 'shield',   x: 35, y: 7,  room: 'shield',label: 'Shield generator' },
  { id: 'helm',  kind: 'helm',                 x: 45, y: 12, room: 'bridge',label: 'Helm' },
  { id: 'bed1',  kind: 'bed',                  x: 33, y: 16, room: 'med',   label: 'Hammock' },
  { id: 'bed2',  kind: 'bed',                  x: 33, y: 18, room: 'med',   label: 'Hammock' },
];
// clutter the crew brought aboard. Solid, so you walk around it.
const DECOR = [
  { kind: 'plant', x: 41, y: 9 }, { kind: 'plant', x: 41, y: 16 }, { kind: 'chart', x: 43, y: 9 }, { kind: 'stool', x: 44, y: 15 },
  { kind: 'plant', x: 38, y: 15 }, { kind: 'locker', x: 36, y: 15 }, { kind: 'lamp', x: 38, y: 17 },
  { kind: 'crate', x: 30, y: 15 }, { kind: 'crate', x: 30, y: 16 }, { kind: 'crate2', x: 29, y: 15 }, { kind: 'drum', x: 23, y: 20 }, { kind: 'drum', x: 30, y: 20 },
  { kind: 'bench', x: 30, y: 7 }, { kind: 'bench', x: 30, y: 8 }, { kind: 'plant', x: 23, y: 10 }, { kind: 'radio', x: 30, y: 5 },
  { kind: 'drum', x: 10, y: 19 }, { kind: 'drum', x: 9, y: 19 }, { kind: 'toolbox', x: 10, y: 9 },
  { kind: 'tray', x: 13, y: 21 }, { kind: 'tray', x: 21, y: 21 }, { kind: 'plant', x: 21, y: 15 }, { kind: 'plant', x: 13, y: 15 },
  { kind: 'crate', x: 38, y: 10 }, { kind: 'plant', x: 32, y: 10 }, { kind: 'cactus', x: 13, y: 10 },
];
const block = new Uint8Array(MW * MH);
for (const d of DECOR) block[I(d.x, d.y)] = 1;
for (const s of STATIONS){
  if (s.kind === 'bed') continue; // beds are walked onto
  const r = s.big ? 1 : 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) block[I(s.x + dx, s.y + dy)] = 1;
}
const open = (x, y) => walk(x, y) && !block[I(x, y)];
const SYS_ROOM = { engA: 'engine', engB: 'engine', reactor: 'reactor', o2: 'o2', shield: 'shield' };
const SYS_NAME = { engA: 'Port engine', engB: 'Starboard engine', reactor: 'Reactor', o2: 'Greenhouse', shield: 'Shields' };
const TOOL_NAME = { weld: 'welder', ext: 'extinguisher', wrench: 'wrench', fuel: 'fuel canister' };
const TOOL_AT = { weld: 'the Workshop or Bunk room', ext: 'the Workshop or Engine room', wrench: 'the Workshop' };
const SPAWN = [[36, 12], [37, 13], [38, 12], [39, 13], [35, 13], [34, 12], [33, 13], [40, 12], [32, 12], [31, 13]];

/* ---------- a new run ---------- */
function newGame(seats, humans, castOrder){
  seats = Math.max(1, Math.min(10, seats || CREW_SEATS));
  // shuffle the cast into the seats (a fixed order can be passed in, e.g. for tests or a chosen character)
  let order = castOrder ? castOrder.slice() : [];
  const left = CAST.map((_, i) => i).filter(i => !order.includes(i));
  for (let i = left.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  order = order.concat(left);
  const G = {
    t: 0, alt: 72, hull: 100, o2: 100, heat: 25, fuel: 75, power: 1, thrust: 1, dist: 0,
    sys: { engA: 100, engB: 100, reactor: 100, o2: 100, shield: 100 },
    broke: {}, breaches: [], fires: [], rocks: { warn: 0, left: 0, next: 0, hits: [] },
    crew: [], over: null, seq: 1, nextEv: 14, god: false, calm: false, botsIdle: false, events: [], seen: {}, faultT: {},
    stats: { weld: 0, fires: 0, fixes: 0, fuel: 0, vents: 0, hits: 0, blocked: 0 },
    plan: null,
  };
  for (let i = 0; i < seats; i++){
    const h = humans && humans[i];
    const [x, y] = SPAWN[i % SPAWN.length];
    const ci = order[i % CAST.length];
    G.crew.push({ id: i, cast: ci, role: CAST[ci].role, name: h && h.name ? h.name : CAST[ci].name, color: COLORS[i % COLORS.length], bot: !h, peer: h ? h.peer : null, mini: false, mg: null, steer: .5,
      x: x + .5, y: y + .5, fx: 1, fy: 0, hold: null, hp: 100, down: 0, ix: 0, iy: 0, use: false, press: false, drop: false,
      job: null, path: [], think: Math.random() * .4, work: null, walkT: 0, hurtT: 0, helm: false, stuck: 0, order: null, orderT: 0, orderCd: 0 });
  }
  G.plan = planEv(G);
  return G;
}
// swap a crew member's character with whoever has the one they want (before or during a run)
function setCast(G, c, ci){
  const o = G.crew.find(x => x !== c && x.cast === ci);
  if (o){ o.cast = c.cast; o.role = CAST[o.cast].role; if (o.bot) o.name = CAST[o.cast].name; }
  const wasCastName = CAST[c.cast] && c.name === CAST[c.cast].name;
  c.cast = ci; c.role = CAST[ci].role; if (c.bot || wasCastName) c.name = CAST[ci].name;
}
const say = (G, text, kind) => { G.events.push({ text, kind: kind || 'info', t: G.t }); if (G.events.length > 30) G.events.shift(); };

/* ---------- troubles ---------- */
function rndFloor(G, roomId, avoid){
  const rooms = roomId ? [roomId] : ROOMS.filter(r => !r.hall || Math.random() < .25).map(r => r.id);
  for (let k = 0; k < 40; k++){
    const rid = rooms[Math.floor(Math.random() * rooms.length)], tiles = floorTiles(rid);
    const [x, y] = tiles[Math.floor(Math.random() * tiles.length)];
    if (!open(x, y)) continue;
    if (G.breaches.some(b => b.x === x && b.y === y) || G.fires.some(f => f.x === x && f.y === y)) continue;
    if (avoid && G.crew.some(c => Math.floor(c.x) === x && Math.floor(c.y) === y)) continue;
    return [x, y, rid];
  }
  return null;
}
function addBreach(G, at){
  const p = at || rndFloor(G); if (!p) return;
  G.breaches.push({ id: G.seq++, x: p[0], y: p[1], p: 0, born: G.t });
  say(G, `Hull breach ${room(roomAt[I(p[0], p[1])]).at}!`, 'breach');
}
function addFire(G, at, quiet){
  const p = at || rndFloor(G, null, true); if (!p) return;
  G.fires.push({ id: G.seq++, x: p[0], y: p[1], p: 0, age: 0, born: G.t, spread: 5 + Math.random() * 4 });
  if (!quiet) say(G, `Fire ${room(roomAt[I(p[0], p[1])]).at}!`, 'fire');
}
function addFault(G, which){
  const opts = ['engA', 'engB', 'o2', 'shield', 'engA', 'engB', 'o2'];
  if (G.t > 150) opts.push('reactor');
  const s = which || opts[Math.floor(Math.random() * opts.length)];
  G.sys[s] = Math.min(G.sys[s], 15 + Math.random() * 35); G.broke[s] = true; G.faultT[s] = G.t;
  say(G, `${SYS_NAME[s]} broke down!`, 'fault');
}
function addRocks(G){
  if (G.rocks.warn > 0 || G.rocks.left > 0) return;
  G.rocks.warn = 7; G.rocks.left = 14 + Math.min(14, G.t / 30);
  say(G, 'Asteroid field ahead! Someone take the wheel.', 'rocks');
}
function planEv(G){
  const r = Math.random() * 100;
  if (r < 32) return { kind: 'breach', at: rndFloor(G) };
  if (r < 54) return { kind: 'fire', at: rndFloor(G, null, true) };
  if (r < 86){ const opts = ['engA', 'engB', 'o2', 'shield', 'engA', 'engB', 'o2']; if (G.t > 150) opts.push('reactor'); return { kind: 'fault', sys: opts[Math.floor(Math.random() * opts.length)] }; }
  return { kind: 'rocks' };
}
function runPlan(G, P){
  const freeAt = at => at && open(at[0], at[1]) && !G.breaches.some(b => b.x === at[0] && b.y === at[1]) && !G.fires.some(f => f.x === at[0] && f.y === at[1]) ? at : null;
  if (P.kind === 'breach') addBreach(G, freeAt(P.at));
  else if (P.kind === 'fire') addFire(G, freeAt(P.at));
  else if (P.kind === 'fault') addFault(G, P.sys);
  else if (G.t > 40) addRocks(G); else addBreach(G);
}
function difficulty(G){ return Math.min(1, G.t / 720); } // 0 at launch, 1 after twelve minutes

/* ---------- one tick ---------- */
function step(G, dt){
  if (G.over) return;
  G.t += dt;
  const D = difficulty(G);

  // power and engines
  const reactorUp = G.sys.reactor > 0 ? G.sys.reactor / 100 : 0;
  G.power += ((reactorUp) - G.power) * Math.min(1, dt * 2);
  const pw = Math.max(0, Math.min(1, G.power * 1.15));
  G.thrust = ((G.sys.engA + G.sys.engB) / 200) * (pw > .3 ? Math.min(1, pw + .1) : pw * .5) * (G.fuel > 0 ? 1 : 0);
  const grav = 1.0 + D * 1.15;
  G.alt += (G.thrust * 2.6 - grav) * dt;
  G.fuel = Math.max(0, G.fuel - G.thrust * (0.85 + D * .35) * dt);
  G.dist += G.thrust * dt * 40;

  // reactor heat
  if (G.sys.reactor > 0){
    G.heat += (1.0 + D * 1.3) * dt;
    if (G.heat >= 100){ G.sys.reactor = 0; G.broke.reactor = true; G.heat = 60; say(G, 'The reactor overheated and shut down! Fix it with a wrench.', 'fault'); }
  } else G.heat = Math.max(0, G.heat - 3 * dt);

  // oxygen
  const crewUp = G.crew.filter(c => !c.down).length;
  G.o2 += (G.sys.o2 / 100) * pw * 2.1 * dt;
  G.o2 -= (0.35 * crewUp / Math.max(1, G.crew.length) * Math.max(1, G.crew.length / 4) + G.breaches.length * 1.15 + G.fires.length * .22) * dt;

  // hull
  if (G.breaches.length) G.hull -= G.breaches.length * (.36 + D * .2) * dt;
  else G.hull += .3 * dt;

  // fires spread and burn whatever is in their room
  for (const f of G.fires.slice()){
    f.age += dt; f.spread -= dt;
    if (f.spread <= 0){
      f.spread = 6 + Math.random() * 4 - D * 2;
      const rid = roomAt[I(f.x, f.y)], inRoom = G.fires.filter(o => roomAt[I(o.x, o.y)] === rid).length;
      if (Math.random() < .42 + D * .2 && inRoom < 7){
        const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [f.x + dx, f.y + dy]).filter(([x, y]) => open(x, y) && roomAt[I(x, y)] === rid && !G.fires.some(o => o.x === x && o.y === y) && !G.breaches.some(o => o.x === x && o.y === y));
        if (n.length) addFire(G, n[Math.floor(Math.random() * n.length)], true);
      }
    }
  }
  for (const s in SYS_ROOM){
    const n = G.fires.filter(f => roomAt[I(f.x, f.y)] === SYS_ROOM[s]).length;
    if (n) G.sys[s] = Math.max(s === 'reactor' ? 0 : 5, G.sys[s] - n * 1.1 * dt);
  }
  if (G.sys.reactor <= 0 && G.heat > 60) G.heat = 60;

  // asteroids
  const R = G.rocks;
  if (R.warn > 0){ R.warn -= dt; if (R.warn <= 0) R.next = .8; }
  else if (R.left > 0){
    R.left -= dt; R.next -= dt;
    if (R.next <= 0){
      R.next = 1.1 + Math.random() * 1.1 - D * .4;
      let steer = 0;
      for (const c of G.crew) if (c.helm && !c.down){ const base = c.mg === 'helm' ? .2 + .7 * c.steer : .55; steer = Math.max(steer, Math.min(.95, base + perk(c, 'steer', 0))); }
      if (Math.random() < steer){ R.dodged = (R.dodged || 0) + 1; /* steered around it */ }
      else if (G.sys.shield > 45 && pw > .45){ G.sys.shield = Math.max(0, G.sys.shield - (5 + D * 4)); G.stats.blocked++; R.hits.push({ t: G.t, shield: 1, x: 10 + Math.random() * 34, y: Math.random() < .5 ? 2 : MH - 3 }); }
      else {
        G.hull -= 6 + D * 3; G.stats.hits++;
        const at = rndFloor(G); R.hits.push({ t: G.t, shield: 0, x: at ? at[0] : 25, y: at ? at[1] : 12 });
        if (at && Math.random() < .6) addBreach(G, at);
        if (Math.random() < .15) addFire(G);
      }
      if (R.hits.length > 12) R.hits.shift();
    }
    if (R.left <= 0) say(G, 'Out of the asteroid field.', 'info');
  }

  // new trouble, faster as you last
  if (!G.calm) G.nextEv -= dt;
  if (G.nextEv <= 0){
    G.nextEv = Math.max(3.4, 13 - D * 8.5) * (.7 + Math.random() * .6) * Math.sqrt(4 / Math.max(2, G.crew.length)) * (G.t < 90 ? 1.35 : 1);
    runPlan(G, G.plan || planEv(G));
    G.plan = planEv(G);
  }

  // crew
  for (const c of G.crew) crewStep(G, c, dt);
  // every person aboard gets orders: the job that suits them best right now
  for (const c of G.crew) if (!c.bot){ c.orderT += dt; c.orderCd -= dt; if (c.orderCd <= 0){ c.orderCd = .4; giveOrders(G, c); } }
  if (G.calm){ G.alt = Math.max(G.alt, 45); G.hull = Math.max(G.hull, 40); G.o2 = Math.max(G.o2, 40); G.fuel = Math.max(G.fuel, 5); }

  // limits and the end
  G.alt = Math.min(100, G.alt); G.hull = Math.min(100, G.hull); G.o2 = Math.max(0, Math.min(100, G.o2)); G.fuel = Math.min(100, G.fuel); G.heat = Math.max(0, G.heat);
  if (G.god){ G.alt = Math.max(G.alt, 5); G.hull = Math.max(G.hull, 5); }
  if (G.alt <= 0) end(G, 'alt', 'The ship sank into the gas giant.');
  else if (G.hull <= 0) end(G, 'hull', 'The hull gave way.');
  else if (G.crew.every(c => c.down) && !G.god) end(G, 'crew', 'The whole crew passed out.');
}
function end(G, why, text){ G.over = { why, text, t: G.t }; G.alt = Math.max(0, G.alt); G.hull = Math.max(0, G.hull); }

/* ---------- what a crew member can use right now ---------- */
function targets(G){
  const out = [];
  for (const s of STATIONS) out.push({ key: s.id, kind: s.kind, x: s.x + .5, y: s.y + .5, reach: s.big ? 2.15 : s.kind === 'helm' ? 1.9 : 1.35, st: s });
  for (const b of G.breaches) out.push({ key: 'b' + b.id, kind: 'breach', x: b.x + .5, y: b.y + .5, reach: 1.2, ref: b });
  for (const f of G.fires) out.push({ key: 'f' + f.id, kind: 'fire', x: f.x + .5, y: f.y + .5, reach: 1.7, ref: f });
  return out;
}
// what using a target needs and does; null when it does nothing
function need(G, c, t){
  switch (t.kind){
    case 'rack': return c.hold === t.st.tool ? null : { act: 'take', label: `Take the ${TOOL_NAME[t.st.tool]}` };
    case 'crate': return c.hold === 'fuel' ? null : { act: 'fuel', label: 'Take a fuel canister' };
    case 'port': return c.hold === 'fuel' ? { act: 'deliver', label: 'Load the fuel canister' } : (G.fuel < 99 ? { tool: 'fuel', label: 'Needs a fuel canister from the Cargo hold' } : null);
    case 'breach': return c.hold === 'weld' ? { act: 'weld', hold: 1, label: 'Weld the breach' } : { tool: 'weld', label: 'Needs a welder' };
    case 'fire': return c.hold === 'ext' ? { act: 'spray', hold: 1, label: 'Put out the fire' } : { tool: 'ext', label: 'Needs an extinguisher' };
    case 'sys': { const v = G.sys[t.st.sys]; if (v >= 100) return null; return c.hold === 'wrench' ? { act: 'fix', hold: 1, label: `Fix the ${SYS_NAME[t.st.sys].toLowerCase()}` } : { tool: 'wrench', label: `${SYS_NAME[t.st.sys]} needs a wrench` }; }
    case 'vent': return G.heat > 3 && G.sys.reactor > 0 ? { act: 'vent', hold: 1, label: 'Turn the valve to vent' } : null;
    case 'helm': return G.rocks.warn > 0 || G.rocks.left > 0 ? { act: 'helm', hold: 1, label: 'Take the wheel' } : { label: 'The wheel. No rocks to steer around yet' };
    default: return null;
  }
}
function pick(G, c){
  let best = null, bs = 1e9;
  for (const t of targets(G)){
    const d = Math.hypot(t.x - c.x, t.y - c.y); if (d > t.reach) continue;
    const n = need(G, c, t); if (!n) continue;
    const s = d + (n.act ? 0 : 3) + (t.kind === 'fire' || t.kind === 'breach' ? -.3 : 0);
    if (s < bs){ bs = s; best = { t, n }; }
  }
  return best;
}
function apply(G, c, t, n, dt, pressed){
  c.work = null; dt *= c.bot ? .72 : 1; // computer crew work a bit slower than people
  if (c.mini && (n.hold || n.act === 'deliver')) return null; // people play a small game for these instead (see work)
  switch (n.act){
    case 'take': if (pressed){ c.hold = t.st.tool; return 'pick'; } break;
    case 'fuel': if (pressed){ c.hold = 'fuel'; return 'pick'; } break;
    case 'deliver': if (pressed){ c.hold = null; G.fuel = Math.min(100, G.fuel + (perk(c, 'haul', 0) ? 45 : 32)); G.stats.fuel++; return 'fuel'; } break;
    case 'weld': t.ref.p += dt / 2.4 * perk(c, 'weld', 1); c.work = t.key; if (t.ref.p >= 1){ G.breaches = G.breaches.filter(b => b !== t.ref); G.stats.weld++; return 'done'; } return 'weld';
    case 'spray': t.ref.p += dt / 1.0 * perk(c, 'spray', 1); c.work = t.key; if (t.ref.p >= 1){ G.fires = G.fires.filter(f => f !== t.ref); G.stats.fires++; return 'done'; } return 'spray';
    case 'fix': { const s = t.st.sys, was = G.sys[s]; G.sys[s] = Math.min(100, G.sys[s] + 30 * dt * perk(c, 'fix', 1)); c.work = t.key; if (was < 100 && G.sys[s] >= 100){ if (G.broke[s]){ G.stats.fixes++; G.broke[s] = false; } if (s === 'reactor') G.heat = Math.min(G.heat, 30); return 'done'; } return 'fix'; }
    case 'vent': { const was = G.heat; G.heat = Math.max(0, G.heat - 42 * dt * perk(c, 'vent', 1)); c.work = t.key; if (was >= 12 && G.heat < 12) G.stats.vents++; return 'vent'; }
    case 'helm': c.helm = true; c.work = t.key; return 'helm';
  }
  return null;
}

// a person finished a round of a job's mini game: amt is how much of the job it did (1 = all of it)
// helm is different: amt is how well they're steering right now (0 to 1)
function work(G, c, key, amt){
  if (!c || c.down > 0) return null;
  amt = Math.max(0, Math.min(1.2, +amt || 0));
  const t = targets(G).find(o => o.key === key); if (!t) return null;
  if (Math.hypot(t.x - c.x, t.y - c.y) > t.reach + .8) return null;
  const n = need(G, c, t); if (!n || !n.act) return null;
  switch (n.act){
    case 'weld': t.ref.p += amt * perk(c, 'weld', 1); if (t.ref.p >= .999){ G.breaches = G.breaches.filter(b => b !== t.ref); G.stats.weld++; return 'done'; } return 'weld';
    case 'spray': t.ref.p += amt * perk(c, 'spray', 1); if (t.ref.p >= .999){ G.fires = G.fires.filter(f => f !== t.ref); G.stats.fires++; return 'done'; } return 'spray';
    case 'fix': { const s = t.st.sys, was = G.sys[s]; G.sys[s] = Math.min(100, G.sys[s] + amt * 100 * perk(c, 'fix', 1)); if (G.sys[s] > 99.5) G.sys[s] = 100; if (was < 100 && G.sys[s] >= 100){ if (G.broke[s]){ G.stats.fixes++; G.broke[s] = false; } if (s === 'reactor') G.heat = Math.min(G.heat, 30); return 'done'; } return 'fix'; }
    case 'vent': { const was = G.heat; G.heat = Math.max(0, G.heat - amt * 100 * perk(c, 'vent', 1)); if (was >= 12 && G.heat < 12) G.stats.vents++; return 'vent'; }
    case 'deliver': if (amt > 0){ c.hold = null; G.fuel = Math.min(100, G.fuel + (perk(c, 'haul', 0) ? 45 : 32)); G.stats.fuel++; return 'fuel'; } return null;
    case 'helm': c.steer = amt; return null;
  }
  return null;
}

/* ---------- moving ---------- */
function solid(x, y){ return !open(Math.floor(x), Math.floor(y)); }
function moveCrew(c, dx, dy){
  const r = .28;
  const tryX = c.x + dx;
  if (!solid(tryX + Math.sign(dx) * r, c.y - r * .9) && !solid(tryX + Math.sign(dx) * r, c.y + r * .9)) c.x = tryX;
  const tryY = c.y + dy;
  if (!solid(c.x - r * .9, tryY + Math.sign(dy) * r) && !solid(c.x + r * .9, tryY + Math.sign(dy) * r)) c.y = tryY;
}
function crewStep(G, c, dt){
  c.helm = false; c.sfx = null;
  if (c.down > 0){
    c.down -= dt; c.ix = c.iy = 0;
    if (c.down <= 0){ const bed = Math.random() < .5 ? [33, 16] : [33, 18]; c.x = bed[0] + .5; c.y = bed[1] + .5; c.hp = 60; c.down = 0; c.job = null; c.path = []; }
    return;
  }
  if (c.bot) botThink(G, c, dt);
  // health: fire, thin air, the med bed
  const tx = Math.floor(c.x), ty = Math.floor(c.y);
  let hurt = 0;
  for (const f of G.fires) if (Math.abs(f.x + .5 - c.x) < .9 && Math.abs(f.y + .5 - c.y) < .9) hurt += 9 * perk(c, 'burn', 1);
  if (G.o2 <= 0) hurt += 7; else if (G.o2 < 12) hurt += 2.5;
  hurt *= perk(c, 'tough', 1);
  if (hurt){ c.hp -= hurt * dt; c.hurtT = .3; } else c.hurtT = Math.max(0, c.hurtT - dt);
  const onBed = STATIONS.some(s => s.kind === 'bed' && s.x === tx && s.y === ty);
  let aura = 0; for (const o of G.crew) if (o !== c && !o.down && perk(o, 'aura', 0) && Math.hypot(o.x - c.x, o.y - c.y) < 4) aura = Math.max(aura, perk(o, 'aura', 0));
  if (onBed) c.hp = Math.min(100, c.hp + 30 * dt); else if (!hurt) c.hp = Math.min(100, c.hp + (2 + aura) * dt); else if (aura) c.hp = Math.min(100, c.hp + aura * .5 * dt);
  if (c.hp <= 0){ c.hp = 0; c.down = perk(c, 'downT', 8); c.mg = null; c.hold = null; c.work = null; say(G, `${c.name} passed out!`, 'down'); return; }
  // walking
  // a mini game keeps you at the job
  if (c.mg){ const t = targets(G).find(o => o.key === c.mg); if (!t || Math.hypot(t.x - c.x, t.y - c.y) > t.reach + .8) c.mg = null; }
  let ix = c.mg ? 0 : c.ix, iy = c.mg ? 0 : c.iy; const m = Math.hypot(ix, iy); if (m > 1){ ix /= m; iy /= m; }
  const sp = (c.hold === 'fuel' && !perk(c, 'haul', 0) ? 3.4 : 4.3) * perk(c, 'speed', 1) * (G.o2 < 20 ? .7 : 1) * (c.bot ? .74 : 1);
  if (m > .1){ c.fx = ix; c.fy = iy; c.walkT += dt * sp; moveCrew(c, ix * sp * dt, iy * sp * dt); }
  // dropping
  if (c.drop){ c.drop = false; c.hold = null; }
  // using
  const pressed = c.press; c.press = false; c.work = null;
  if (c.mg){ c.work = c.mg; if (c.mg === 'helm') c.helm = true; c.use = false; }
  else if (c.use || pressed){
    const p = pick(G, c);
    if (p){ const r = apply(G, c, p.t, p.n, dt, pressed); if (r) c.sfx = r; }
  }
}

/* ---------- computer crew ---------- */
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function bfs(sx, sy, goal){
  if (!open(sx, sy)){ // nudged into a corner: start from the nearest open tile
    let b = null, bd = 9; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (open(sx + dx, sy + dy) && Math.abs(dx) + Math.abs(dy) < bd){ bd = Math.abs(dx) + Math.abs(dy); b = [sx + dx, sy + dy]; }
    if (!b) return null; [sx, sy] = b;
  }
  const prev = new Int32Array(MW * MH).fill(-1), q = [I(sx, sy)]; prev[I(sx, sy)] = I(sx, sy);
  for (let h = 0; h < q.length; h++){
    const k = q[h], x = k % MW, y = (k / MW) | 0;
    if (goal(x, y)){ const path = []; let j = k; while (j !== I(sx, sy)){ path.push([j % MW, (j / MW) | 0]); j = prev[j]; } path.reverse(); return path; }
    for (const [dx, dy] of DIRS){ const nx = x + dx, ny = y + dy; if (open(nx, ny) && prev[I(nx, ny)] < 0){ prev[I(nx, ny)] = k; q.push(I(nx, ny)); } }
  }
  return null;
}
function jobsFor(G){
  const J = [], rocks = G.rocks.warn > 0 || G.rocks.left > 0;
  for (const b of G.breaches) J.push({ key: 'b' + b.id, x: b.x + .5, y: b.y + .5, reach: 1.2, tool: 'weld', pri: 62 + (100 - G.hull) * .4 + (100 - G.o2) * .15 });
  for (const f of G.fires) J.push({ key: 'f' + f.id, x: f.x + .5, y: f.y + .5, reach: 1.6, tool: 'ext', pri: 58 + (roomAt[I(f.x, f.y)] !== 'hall' ? 6 : 0), fire: 1 });
  for (const s of STATIONS) if (s.kind === 'sys' && G.sys[s.sys] < 100){
    const v = G.sys[s.sys]; if (v > 88 && !rocks) continue;
    let p = 40;
    if (s.sys === 'reactor') p = 95; else if (s.sys === 'o2') p = 42 + (100 - G.o2) * .5; else if (s.sys === 'shield') p = 26 + (rocks ? 45 : 0); else p = 46 + (100 - G.alt) * .45;
    J.push({ key: s.id, x: s.x + .5, y: s.y + .5, reach: s.big ? 2.15 : 1.35, tool: 'wrench', pri: p + (100 - v) * .1 });
  }
  const venting = G.crew.some(c => !c.down && (c.work === 'vent' || (c.job && c.job.key === 'vent')));
  if ((G.heat > 50 || (venting && G.heat > 6)) && G.sys.reactor > 0){ const s = STATIONS.find(o => o.id === 'vent'); J.push({ key: 'vent', x: s.x + .5, y: s.y + .5, reach: 1.35, tool: null, pri: 30 + (G.heat - 50) * 1.6, until: () => G.heat < 6 }); }
  if (G.fuel < 62){ J.push({ key: 'fuel', fuel: 1, pri: 26 + (62 - G.fuel) * 1.3 }); }
  if (rocks){ const s = STATIONS.find(o => o.id === 'helm'); J.push({ key: 'helm', x: s.x + .5, y: s.y + .5, reach: 1.35, tool: null, pri: 72, until: () => !(G.rocks.warn > 0 || G.rocks.left > 0) }); }
  // remember when each job showed up, so the computer crew can take a moment before they react
  const now = {}; for (const j of J){ now[j.key] = 1; if (G.seen[j.key] === undefined) G.seen[j.key] = G.t; j.age = G.t - G.seen[j.key]; }
  for (const k in G.seen) if (!now[k]) delete G.seen[k];
  return J;
}
const near = (a, x, y) => Math.abs(a.x - x) + Math.abs(a.y - y);
const roomOf = (x, y) => room(roomAt[I(Math.floor(x), Math.floor(y))]) || room('hall');
function nearestRack(c, tool){ let b = null, bd = 1e9; for (const s of STATIONS) if (s.kind === 'rack' && s.tool === tool){ const d = near(c, s.x + .5, s.y + .5); if (d < bd){ bd = d; b = s; } } return b; }
// orders for a person: one clear job, with the next step spelled out. {use} becomes the Use key on screen.
function giveOrders(G, c){
  if (c.down > 0){ c.order = { key: null, text: 'You passed out. You wake up in a hammock in a moment.' }; return; }
  if (G.script){ return; } // the first shift writes its own orders
  const J = jobsFor(G);
  const others = new Set(); for (const o of G.crew) if (o !== c && !o.bot && o.order && o.order.key && !o.down) others.add(o.order.key);
  const busy = new Set(); for (const o of G.crew) if (o.bot && o.job && !o.down && (o.work === o.job.key || (o.job.x !== undefined && Math.hypot(o.job.x - o.x, o.job.y - o.y) < 3))) busy.add(o.job.key);
  let best = null, bs = -1e9;
  if (c.hp < 35) best = { key: 'heal' };
  else for (const j of J){
    if (others.has(j.key) || busy.has(j.key)) continue;
    const tx = j.fuel ? 25 : j.x, ty = j.fuel ? 18 : j.y;
    let sc = j.pri - near(c, tx, ty) * .7;
    if (j.tool && c.hold === j.tool) sc += 10;
    if (j.fuel && c.hold === 'fuel') sc += 40;
    if (c.order && c.order.key === j.key) sc += 25;
    if (sc > bs){ bs = sc; best = j; }
  }
  if (!best && c.hold === 'fuel' && G.fuel < 99) best = { key: 'fuel', fuel: 1 };
  if (!best){ c.order = { key: null, text: 'All quiet for now. Catch your breath.' }; c.orderT = 0; return; }
  if (!c.order || c.order.key !== best.key) c.orderT = 0;
  const o = { key: best.key };
  if (best.key === 'heal'){ o.text = "You're hurt. Lie down in a hammock in the Bunk room."; o.x = 33.5; o.y = 16.5; }
  else if (best.fuel){
    const port = STATIONS.find(s => s.id === 'port');
    o.jx = port.x + .5; o.jy = port.y + .5;
    if (c.hold === 'fuel'){ o.text = 'Load the fuel canister into the intake in the Engine room'; o.x = o.jx; o.y = o.jy; }
    else { const cr = STATIONS.filter(s => s.kind === 'crate').sort((a, b) => near(c, a.x, a.y) - near(c, b.x, b.y))[0]; o.text = 'Fuel is low. Carry a canister from the Cargo hold to the Engine room'; o.x = cr.x + .5; o.y = cr.y + .5; }
  } else {
    o.jx = best.x; o.jy = best.y;
    const at = roomOf(best.x, best.y).at, k = best.key;
    let what;
    if (k[0] === 'b') what = 'weld the hull breach ' + at;
    else if (k[0] === 'f') what = 'put out the fire ' + at;
    else if (k === 'vent') what = c.mini ? 'vent the reactor: press {use} at the red valve' : 'vent the reactor: hold {use} on the red valve';
    else if (k === 'helm') what = c.mini ? 'take the wheel: press {use} at the helm to steer around the rocks' : 'take the wheel and hold {use} to steer around the rocks';
    else { const st = STATIONS.find(s => s.id === k); what = 'fix the ' + SYS_NAME[st.sys].toLowerCase() + ' ' + roomOf(st.x, st.y).at; }
    if (best.tool && c.hold !== best.tool){
      const r = nearestRack(c, best.tool);
      o.text = `Grab ${best.tool === 'ext' ? 'an' : 'a'} ${TOOL_NAME[best.tool]} ${roomOf(r.x, r.y).at}, then ${what}`; o.x = r.x + .5; o.y = r.y + .5;
    } else { o.text = what[0].toUpperCase() + what.slice(1); o.x = best.x; o.y = best.y; }
  }
  c.order = o;
}
function nearestStation(c, kind, tool){
  let b = null, bd = 1e9;
  for (const s of STATIONS) if (s.kind === kind && (!tool || s.tool === tool)){ const d = Math.abs(s.x - c.x) + Math.abs(s.y - c.y); if (d < bd){ bd = d; b = s; } }
  return b;
}
function goTo(c, x, y, reach){
  const tx = Math.floor(c.x), ty = Math.floor(c.y);
  const ok = (gx, gy) => Math.hypot(gx + .5 - x, gy + .5 - y) <= reach - .12;
  const p = bfs(tx, ty, ok);
  c.path = p || []; c.goal = [x, y, reach]; c.noPath = !p;
  c.dest = p && p.length ? p[p.length - 1] : (p ? [tx, ty] : null);
}
// walk the path; the last step snaps to the tile's middle so the job is in reach
function follow(c, speed){
  let tgt = c.path.length ? c.path[0] : c.dest; if (!tgt) return false;
  const last = c.path.length <= 1;
  const dx = tgt[0] + .5 - c.x, dy = tgt[1] + .5 - c.y, d = Math.hypot(dx, dy);
  if (d < (last ? .06 : .2)){ if (c.path.length) c.path.shift(); if (!c.path.length && d < .06) return false; return true; }
  const sp = Math.min(1, last ? Math.max(.25, d * 3) : 1) * speed; c.ix = dx / d * sp; c.iy = dy / d * sp; return true;
}
function botThink(G, c, dt){
  c.think -= dt;
  if (c.think <= 0){
    c.think = .6 + Math.random() * .35;
    const J = G.botsIdle ? [] : jobsFor(G);
    // what are people (and other bots) already doing? A person's orders are theirs for a while.
    const taken = new Set(), people = [];
    for (const o of G.crew) if (o !== c && !o.down){
      if (o.bot && o.job) taken.add(o.job.key);
      if (!o.bot){ people.push(o); if (o.work) taken.add(o.work); }
    }
    const reservedFor = key => { for (const o of people) if (o.order && o.order.key === key) return o.orderT; return -1; };
    let best = null, bs = -1e9;
    if (c.hp < 35 && !G.fires.some(f => Math.hypot(f.x - c.x, f.y - c.y) < 1.2)) best = { key: 'heal', heal: 1, pri: 99 };
    else for (const j of J){
      if (taken.has(j.key)) continue;
      const mine = c.job && c.job.key === j.key;
      if (!mine && j.age < (j.pri >= 90 ? 1.5 : 3.5)) continue; // a beat to react
      const res = reservedFor(j.key);
      if (!mine && res >= 0 && res < (j.pri >= 90 ? 12 : 30)) continue; // someone's orders
      const tx = j.fuel ? 25 : j.x, ty = j.fuel ? 18 : j.y;
      let s = j.pri - (Math.abs(tx - c.x) + Math.abs(ty - c.y)) * .9;
      for (const o of people) if (Math.abs(tx - o.x) + Math.abs(ty - o.y) < 6) s -= 18; // leave the close ones to people
      if (j.tool && c.hold !== j.tool) s -= 6;
      if (j.fuel && c.hold === 'fuel') s += 30;
      if (c.job && c.job.key === j.key) s += 14;
      if (s > bs){ bs = s; best = j; }
    }
    if (!best && c.hold === 'fuel') best = { key: 'fuel', fuel: 1, pri: 1 };
    if (!c.job || !best || best.key !== c.job.key){ c.job = best; c.path = []; c.goal = null; c.stage = null; }
  }
  c.ix = c.iy = 0; c.use = false;
  const j = c.job;
  if (!j){ idle(G, c, dt); return; }
  // what to walk to right now
  let gx, gy, reach, act = false;
  if (j.heal){ const busy = G.crew.some(o => o !== c && Math.floor(o.x) === 33 && Math.floor(o.y) === 16); gx = 33.5; gy = busy ? 18.5 : 16.5; reach = .4; if (c.hp >= 95){ c.job = null; return; } }
  else if (j.fuel){
    if (c.hold !== 'fuel'){ const s = nearestStation(c, 'crate'); gx = s.x + .5; gy = s.y + .5; reach = 1.35; act = 'press'; }
    else { const s = STATIONS.find(o => o.id === 'port'); gx = s.x + .5; gy = s.y + .5; reach = 1.35; act = 'press'; }
  } else if (j.tool && c.hold !== j.tool){ const s = nearestStation(c, 'rack', j.tool); gx = s.x + .5; gy = s.y + .5; reach = 1.35; act = 'press'; }
  else { gx = j.x; gy = j.y; reach = j.reach; act = 'hold'; }
  if (!c.goal || c.goal[0] !== gx || c.goal[1] !== gy) goTo(c, gx, gy, reach);
  const there = Math.hypot(gx - c.x, gy - c.y) <= reach - .04;
  if (!there){
    if (c.noPath){ c.job = null; c.goal = null; c.think = .5; return; }
    const moving = follow(c, 1);
    c.stuck = (c.stuck || 0) + dt; if (c.stuck > 5 || !moving){ c.stuck = 0; c.goal = null; }
  }
  else {
    c.stuck = 0;
    // face the job
    const dx = gx - c.x, dy = gy - c.y, d = Math.hypot(dx, dy) || 1; c.fx = dx / d; c.fy = dy / d;
    if (j.heal) return;
    if (act === 'press'){ if (!c.pressCd || c.pressCd <= 0){ c.press = true; c.pressCd = .3; } }
    else c.use = true;
    if (j.until && j.until()){ c.job = null; }
  }
  if (c.pressCd > 0) c.pressCd -= dt;
}
function idle(G, c, dt){
  c.idleT = (c.idleT || 0) - dt;
  if (c.idleT <= 0 || !c.idleGoal){
    c.idleT = 4 + Math.random() * 5;
    const spots = [[36, 12.5], [30, 13], [26, 8], [27, 17], [20, 13], [44, 13], [35, 17]];
    const s = spots[Math.floor(Math.random() * spots.length)]; c.idleGoal = [s[0] + .5, s[1] + .5];
    c.goal = null;
  }
  const [gx, gy] = c.idleGoal;
  if (Math.hypot(gx - c.x, gy - c.y) < 1) return;
  if (!c.goal) goTo(c, gx, gy, 1);
  follow(c, .6);
}

return { CAST, perk, setCast, work, planEv, TS, MW, MH, CREW_SEATS, COLORS, BOT_NAMES, ROOMS, DOORS, STATIONS, DECOR, SYS_NAME, TOOL_NAME, TOOL_AT, grid, roomAt, I, walk, open, block, bfs, giveOrders,
  newGame, step, pick, need, targets, addBreach, addFire, addFault, addRocks, botThink, jobsFor };
})();
if (typeof module !== 'undefined') module.exports = SIM;
