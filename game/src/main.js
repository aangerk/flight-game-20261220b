// Cinderline Skimmer — Hold the Canyon. An original water-bomber flight
// game: skim the Skimmer River to fill the belly tank, drop on eight fires
// climbing the Vermilion Canyon walls, ride their thermals, then land on
// mesa-top Runway 09. Canvas 2D, no libraries, no network, no asset files:
// the canyon, aircraft, lit panel and HUD are all painted in code.
import { RUNWAY, STATION, WATER_Y, riverX, terrainHeight, terrainColour, FIRES, buildProps }
  from './world.js';
import { initAudio, updateAudio, setMuted, sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angDiff(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }
const compass = (h) => ((Math.round(h * 180 / Math.PI) % 360) + 360) % 360;
const canvas = $('sky'), ctx = canvas.getContext('2d');
const W = 1280, H = 720;

const DIFFS = {
  ember:   { label: 'Ember',   dropR: 310, wind: 2.2, drain: 0.16, tankRate: 46 },
  blaze:   { label: 'Blaze',   dropR: 245, wind: 5.0, drain: 0.24, tankRate: 40 },
  inferno: { label: 'Inferno', dropR: 190, wind: 9.0, drain: 0.34, tankRate: 34 },
};
let diffKey = 'blaze';
const props = buildProps();
props.tower.y = terrainHeight(props.tower.x, props.tower.z);

// Precompute the terrain mesh once: height + colour per 200 m cell.
const CELL = 200, GRID = 27;
const mesh = [];
for (let iz = -GRID; iz <= GRID; iz++) for (let ix = -GRID; ix <= GRID; ix++) {
  const x = ix * CELL, z = iz * CELL;
  const h00 = terrainHeight(x, z), h10 = terrainHeight(x + CELL, z);
  const h01 = terrainHeight(x, z + CELL), h11 = terrainHeight(x + CELL, z + CELL);
  const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / CELL;
  const jitter = ((ix * 73856093 ^ iz * 19349663) >>> 0) / 4294967295;
  mesh.push({ x, z, hs: [h00, h10, h11, h01],
    colour: terrainColour((h00 + h10 + h01 + h11) / 4, slope, jitter) });
}

const S = {
  mode: 'menu', time: 0, runTime: 0, score: 0, drops: 0, scoops: 0,
  tank: 0, health: 100, cockpit: false, paused: false, muted: false,
  scooping: false, dropping: 0, warnAt: 0, shot: null, ended: false,
  fires: FIRES.map((f) => ({ ...f, intensity: 100, out: false })),
  particles: [],
};
const P = { x: 0, y: 0, z: 0, heading: Math.PI / 2, pitch: 0, bank: 0,
  speed: 0, throttle: 0, vy: 0, onGround: true };
const keys = new Set();
let mouse = null, toastTimer = null;

function toast(msg, secs = 2.8) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), secs * 1000);
}

function resetRun() {
  S.runTime = 0; S.score = 0; S.drops = 0; S.scoops = 0; S.tank = 0;
  S.health = 100; S.scooping = false; S.dropping = 0; S.ended = false;
  S.fires = FIRES.map((f) => ({ ...f, intensity: 100, out: false }));
  S.particles = [];
  Object.assign(P, { x: RUNWAY.x - 470, y: RUNWAY.elev + 4, z: RUNWAY.z,
    heading: Math.PI / 2, pitch: 0, bank: 0, speed: 0, throttle: 0, vy: 0, onGround: true });
}
const firesOut = () => S.fires.filter((f) => f.out).length;
const activeFire = () => S.fires.find((f) => !f.out) || null;

function endRun(won, title, story) {
  if (S.ended) return;
  S.ended = true; S.mode = 'end';
  if (won) {
    S.score += Math.round(S.health) * 12 + Math.max(0, 900 - Math.round(S.runTime) * 2);
    sfx.fanfare();
  } else sfx.thud();
  $('end-kicker').textContent = `Vermilion Canyon Fire Service · ${DIFFS[diffKey].label}`;
  $('end-title').textContent = title;
  $('end-story').textContent = story;
  $('end-pips').innerHTML = S.fires.map((f, i) =>
    `<i class="${f.out ? 'done' : ''}">${f.out ? '✓' : i + 1}</i>`).join('');
  const mm = String(Math.floor(S.runTime / 60)), ss = String(Math.floor(S.runTime % 60)).padStart(2, '0');
  $('end-stats').innerHTML =
    `<div><b>${S.score.toLocaleString('en-US')}</b><span>Score</span></div>` +
    `<div><b>${firesOut()} / 8</b><span>Fires out</span></div>` +
    `<div><b>${mm}:${ss}</b><span>Time on the line</span></div>` +
    `<div><b>${Math.max(0, Math.round(S.health))}%</b><span>Canyon saved</span></div>`;
  $('end').classList.remove('hidden');
  $('menu').classList.add('hidden');
}

function startRun() {
  initAudio(); resetRun();
  S.mode = 'fly'; S.paused = false;
  $('menu').classList.add('hidden'); $('end').classList.add('hidden');
  toast('🔥 Eight fires on the walls — take off east, then skim the river to fill your tank', 4.2);
}

// ---- input ---------------------------------------------------------------
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'enter' && S.mode !== 'fly') startRun();
  if (k === 'c') { S.cockpit = !S.cockpit; toast(S.cockpit ? '🛩 Cockpit view' : '🛩 Chase view', 1.4); }
  if (k === 'p' && S.mode === 'fly') { S.paused = !S.paused; $('paused').classList.toggle('hidden', !S.paused); }
  if (k === 'm') { S.muted = !S.muted; setMuted(S.muted); toast(S.muted ? '🔇 Sound off' : '🔊 Sound on', 1.4); }
  if (k === 'r' && S.mode === 'fly') startRun();
  if (k === ' ' && S.mode === 'fly' && !e.repeat) dropWater();
  keys.add(k);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
});
canvas.addEventListener('pointerleave', () => { mouse = null; });
canvas.addEventListener('pointerdown', () => { if (S.mode === 'fly') dropWater(); });
document.querySelectorAll('.diff').forEach((b) => b.addEventListener('click', () => {
  diffKey = b.dataset.diff;
  document.querySelectorAll('.diff').forEach((x) => x.classList.toggle('sel', x === b));
}));
$('start-btn').addEventListener('click', startRun);
$('again-btn').addEventListener('click', startRun);
$('menu-btn').addEventListener('click', () => {
  S.mode = 'menu'; $('end').classList.add('hidden'); $('menu').classList.remove('hidden');
  stageScenic();
});

function dropWater() {
  if (P.onGround || S.paused) return;
  if (S.tank < 25) { toast('💧 Tank too low — skim the river to scoop first', 2.2); return; }
  const load = S.tank; S.tank = 0; S.drops++; S.dropping = 1.1;
  sfx.drop();
  // The water curtain falls ahead of the belly; score it where it lands.
  const lead = P.speed * 1.15;
  const lx = P.x + Math.sin(P.heading) * lead, lz = P.z + Math.cos(P.heading) * lead;
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * TAU, r = Math.random() * 55;
    S.particles.push({ kind: 'drop', x: P.x + Math.cos(a) * r * 0.4, y: P.y - 6,
      z: P.z + Math.sin(a) * r * 0.4, vx: Math.sin(P.heading) * P.speed * 0.82,
      vy: -4 - Math.random() * 9, vz: Math.cos(P.heading) * P.speed * 0.82,
      life: 2.6, size: 2.5 + Math.random() * 4 });
  }
  let best = null, bestD = 1e9;
  for (const f of S.fires) {
    if (f.out) continue;
    const d = Math.hypot(lx - f.x, lz - f.z);
    if (d < bestD) { bestD = d; best = f; }
  }
  const R = DIFFS[diffKey].dropR;
  if (best && bestD < R) {
    const accuracy = 1 - bestD / R;
    const damage = (34 + accuracy * 86) * (load / 100);
    best.intensity -= damage;
    const gained = Math.round(120 + accuracy * 620 * (load / 100));
    S.score += gained;
    for (let i = 0; i < 46; i++) {
      S.particles.push({ kind: 'steam', x: best.x + (Math.random() - 0.5) * 190,
        y: best.y + 16 + Math.random() * 50, z: best.z + (Math.random() - 0.5) * 190,
        vx: (Math.random() - 0.5) * 9, vy: 17 + Math.random() * 22,
        vz: (Math.random() - 0.5) * 9, life: 2.4 + Math.random() * 1.6,
        size: 15 + Math.random() * 26 });
    }
    if (best.intensity <= 0) {
      best.out = true; best.intensity = 0; S.score += 500; sfx.extinguished();
      const left = 8 - firesOut();
      toast(left ? `💨 ${best.name} is OUT — ${left} fire${left > 1 ? 's' : ''} left, scoop again`
                 : '💨 Last fire OUT — bring her home to Runway 09', 3.6);
    } else {
      toast(`💦 Hit on ${best.name} — ${Math.round(best.intensity)}% still burning (+${gained})`, 3);
    }
  } else {
    sfx.splashMiss();
    toast('💦 Wide of the fire — lead the target ring and drop earlier', 2.8);
  }
}

// ---- flight model ----------------------------------------------------------
function update(dt) {
  S.time += dt;
  updateParticles(dt);
  if (S.mode !== 'fly' || S.paused) {
    updateAudio({ throttle: 0, speed: 0, scooping: false, flying: false });
    return;
  }
  S.runTime += dt;
  const diff = DIFFS[diffKey];
  // Steering: arrows or mouse offset from centre.
  let bankIn = (keys.has('arrowright') ? 1 : 0) - (keys.has('arrowleft') ? 1 : 0);
  let pitchIn = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  if (mouse && !bankIn && !pitchIn) {
    bankIn = clamp((mouse.x - 0.5) * 2.6, -1, 1);
    pitchIn = clamp((0.46 - mouse.y) * 2.4, -1, 1);
    if (Math.abs(bankIn) < 0.08) bankIn = 0;
    if (Math.abs(pitchIn) < 0.08) pitchIn = 0;
  }
  if (keys.has('w')) P.throttle = clamp(P.throttle + dt * 0.55, 0, 1);
  if (keys.has('s')) P.throttle = clamp(P.throttle - dt * 0.55, 0, 1);
  const boost = keys.has('shift') ? 1.35 : 1;
  const brake = keys.has('b') ? 0.55 : 1;
  const targetSpeed = (14 + P.throttle * 58) * boost * brake;
  P.speed += (targetSpeed - P.speed) * Math.min(1, dt * (P.onGround ? 0.5 : 0.32));
  P.bank += ((bankIn * 0.95) - P.bank) * Math.min(1, dt * 3.2);
  const rudder = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
  if (!P.onGround) {
    P.heading += (Math.tan(P.bank) * 9.8 / Math.max(26, P.speed) + rudder * 0.22) * dt;
    P.pitch = clamp(P.pitch + pitchIn * dt * 0.62, -0.48, 0.52);
    if (!pitchIn) P.pitch += (0 - P.pitch) * dt * 0.55;
  } else {
    P.pitch = 0; P.bank = 0;
    if (P.speed > 31 && pitchIn > 0) { P.onGround = false; P.pitch = 0.16;
      toast('🛫 Airborne — the river is north, fires on both walls', 3); }
  }
  // Wind: a steady push plus canyon gusts that grow with difficulty.
  const gust = Math.sin(S.time * 0.7) + Math.sin(S.time * 1.9 + 2) * 0.6;
  const windX = diff.wind * (0.7 + gust * 0.35), windZ = diff.wind * 0.3 * Math.cos(S.time * 0.5);
  // Thermals over burning fires shove the Skimmer upward — useful, and rough.
  let thermal = 0;
  for (const f of S.fires) {
    if (f.out) continue;
    const d = Math.hypot(P.x - f.x, P.z - f.z);
    if (d < 430 && P.y > f.y && P.y < f.y + 520) thermal = Math.max(thermal, (1 - d / 430) * 13);
  }
  const stalled = !P.onGround && P.speed < 27;
  P.vy = P.onGround ? 0 : Math.sin(P.pitch) * P.speed + thermal - (stalled ? 11 : 0)
    - (S.tank > 60 ? 1.6 : 0);
  if (stalled && S.time - S.warnAt > 1.1) { S.warnAt = S.time; sfx.warning(); }
  P.x += (Math.sin(P.heading) * P.speed + (P.onGround ? 0 : windX)) * dt;
  P.z += (Math.cos(P.heading) * P.speed + (P.onGround ? 0 : windZ)) * dt;
  P.y += P.vy * dt;
  P.x = clamp(P.x, -5600, 5600); P.z = clamp(P.z, -5600, 5600);
  P.y = Math.min(P.y, 1250);
  if (S.dropping > 0) S.dropping -= dt;

  // Scooping: low over the river with way on, probes down, tank filling.
  const overRiver = Math.abs(P.x - riverX(P.z)) < 105;
  const skimHeight = P.y - WATER_Y;
  S.scooping = !P.onGround && overRiver && skimHeight > 3 && skimHeight < 34 && P.speed > 34;
  if (S.scooping) {
    const was = S.tank;
    S.tank = clamp(S.tank + diff.tankRate * dt, 0, 100);
    if (was < 100 && S.tank >= 100) { S.scoops++; sfx.tankFull();
      toast('💧 Tank full — climb out and line up on the target ring', 2.8); }
    for (let i = 0; i < 3; i++) {
      S.particles.push({ kind: 'spray', x: P.x + (Math.random() - 0.5) * 14, y: WATER_Y + 2,
        z: P.z + (Math.random() - 0.5) * 14,
        vx: -Math.sin(P.heading) * 16 + (Math.random() - 0.5) * 12, vy: 13 + Math.random() * 17,
        vz: -Math.cos(P.heading) * 16 + (Math.random() - 0.5) * 12,
        life: 0.9, size: 3 + Math.random() * 5 });
    }
  }

  // The canyon burns while you work: health drains with every live fire.
  const burning = S.fires.reduce((sum, f) => sum + (f.out ? 0 : f.intensity / 100), 0);
  S.health -= burning * diff.drain * dt;
  if (S.health <= 0) {
    endRun(false, 'THE CANYON BURNED',
      'The fire line jumped the river while the tank was empty. The pinyons will ' +
      'need a generation — but the Skimmer crew flies again at first light.');
    return;
  }

  // Ground and water contact.
  const ground = terrainHeight(P.x, P.z);
  const onStrip = Math.abs(P.z - RUNWAY.z) < RUNWAY.width / 2 + 16 &&
    Math.abs(P.x - RUNWAY.x) < RUNWAY.length / 2;
  if (!P.onGround && overRiver && P.y <= WATER_Y + 4) {
    if (P.vy < -7 || P.speed > 78) {
      endRun(false, 'DITCHED IN THE RIVER',
        'Too steep, too fast: the floats dug in and the Skimmer slewed into the ' +
        'current. Skim flat and gentle, probes just kissing the surface.');
      return;
    }
    P.y = WATER_Y + 4; P.pitch = Math.max(P.pitch, 0.02);
  } else if (!P.onGround && P.y <= ground + 4) {
    if (onStrip) {
      const aligned = Math.abs(angDiff(P.heading, Math.PI / 2)) < 0.42 ||
        Math.abs(angDiff(P.heading, -Math.PI / 2)) < 0.42;
      if (aligned && P.speed < 46 && P.vy > -9) {
        P.onGround = true; P.y = RUNWAY.elev + 4; P.pitch = 0; P.bank = 0;
        if (!activeFire()) {
          endRun(true, 'CANYON HELD',
            'Eight fires out, tank empty, wheels — floats — down on Runway 09 as ' +
            'the last light leaves the rim. The canyon keeps its pinyons tonight.');
        } else {
          toast('🛬 Down safe — but fires still burn. Throttle up and go again', 3.4);
        }
      } else {
        endRun(false, 'HARD ARRIVAL',
          'The mesa strip is short and the drop beyond it is long. Land aligned ' +
          'with Runway 09, slow and shallow, or go around.');
        return;
      }
    } else {
      endRun(false, 'INTO THE WALL',
        'Red rock is unforgiving at flying speed. Give the canyon walls their ' +
        'respect and keep the river under you for the scoop.');
      return;
    }
  }
  if (P.onGround) { P.y = (onStrip ? RUNWAY.elev : ground) + 4;
    if (P.speed < 2 && P.throttle < 0.05) P.speed = 0; }
  updateAudio({ throttle: P.throttle, speed: P.speed, scooping: S.scooping, flying: true });
}

function updateParticles(dt) {
  for (const p of S.particles) {
    p.life -= dt;
    if (p.kind === 'drop' || p.kind === 'spray') p.vy -= 26 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  S.particles = S.particles.filter((p) => p.life > 0 && p.y > 4);
}

// ---- camera & projection ---------------------------------------------------
let cam = null;
function buildCamera() {
  const back = S.cockpit ? 2 : 118, up = S.cockpit ? 7 : 34;
  const fx = Math.sin(P.heading) * Math.cos(P.pitch);
  const fy = Math.sin(P.pitch), fz = Math.cos(P.heading) * Math.cos(P.pitch);
  const rx = Math.cos(P.heading), rz = -Math.sin(P.heading);
  // Camera up, rolled by the bank so the horizon tilts with the aircraft.
  const ux = -Math.sin(P.heading) * Math.sin(P.pitch), uy = Math.cos(P.pitch);
  const uz = -Math.cos(P.heading) * Math.sin(P.pitch);
  const cb = Math.cos(P.bank * 0.82), sb = Math.sin(P.bank * 0.82);
  cam = {
    x: P.x - fx * back + ux * up, y: P.y - fy * back + uy * up,
    z: P.z - fz * back + uz * up,
    fx, fy, fz,
    rx: rx * cb + ux * sb, ry: uy * sb, rz: rz * cb + uz * sb,
    ux: ux * cb - rx * sb, uy: uy * cb, uz: uz * cb - rz * sb,
    focal: 780,
  };
}
function project(x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const cz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  if (cz < 8) return null;
  const cx = dx * cam.rx + dy * cam.ry + dz * cam.rz;
  const cy = dx * cam.ux + dy * cam.uy + dz * cam.uz;
  return { x: W / 2 + cx / cz * cam.focal, y: H / 2 - cy / cz * cam.focal, z: cz,
    s: cam.focal / cz };
}
function poly(points, fill) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
function haze(c, dist) {
  const t = clamp((dist - 1400) / 5200, 0, 0.82);
  return [lerp(c[0], 232, t), lerp(c[1], 150, t), lerp(c[2], 110, t)];
}

// ---- world rendering ---------------------------------------------------------
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#241a3e'); g.addColorStop(0.34, '#5c2a4a');
  g.addColorStop(0.55, '#c65a3a'); g.addColorStop(0.68, '#f2a65a');
  g.addColorStop(0.74, '#8a4a34'); g.addColorStop(1, '#4a2418');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Early stars up top, and the low sun west over the rim.
  ctx.fillStyle = 'rgba(255,240,220,0.8)';
  for (let i = 0; i < 90; i++) {
    const sx = (i * 173.3) % W, sy = (i * 97.7) % 210;
    ctx.globalAlpha = 0.25 + ((i * 37) % 10) / 16;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;
  const sun = project(P.x - 6800, 900, P.z + 6800);
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 8, sun.x, sun.y, 340);
    glow.addColorStop(0, 'rgba(255,214,150,0.95)');
    glow.addColorStop(0.16, 'rgba(255,160,90,0.55)');
    glow.addColorStop(1, 'rgba(255,140,80,0)');
    ctx.fillStyle = glow; ctx.fillRect(sun.x - 340, sun.y - 340, 680, 680);
    ctx.beginPath(); ctx.arc(sun.x, sun.y, 34, 0, TAU);
    ctx.fillStyle = '#ffe9bd'; ctx.fill();
  }
  // Dusk clouds: flat-bottomed pink slabs drifting over the plateau.
  const clouds = props.clouds.map((c) => ({ c, p: project(c.x, c.y, c.z) }))
    .filter((o) => o.p && o.p.z < 12000).sort((a, b) => b.p.z - a.p.z);
  for (const { c, p } of clouds) {
    const w = c.s * p.s * 1.5, hgt = w * 0.13;
    if (w < 24 || w > 460) continue;
    // Overlapping puffs with a lit top and mauve belly, not a solid disc.
    for (let i = 0; i < 5; i++) {
      const px = p.x + (i - 2) * w * 0.19;
      const pr = w * (0.16 + 0.05 * Math.sin(c.tone * 9 + i * 2.1));
      ctx.beginPath(); ctx.ellipse(px, p.y + hgt * 0.4, pr, pr * 0.42, 0, 0, TAU);
      ctx.fillStyle = 'rgba(96,48,72,0.34)'; ctx.fill();
      ctx.beginPath(); ctx.ellipse(px, p.y, pr, pr * 0.46, 0, 0, TAU);
      ctx.fillStyle = `rgba(${214 + c.tone * 26},${122 + c.tone * 26},${112},0.36)`; ctx.fill();
    }
  }
}

function drawTerrainAndRiver() {
  const items = [];
  for (const cell of mesh) {
    const cx = cell.x + CELL / 2, cz = cell.z + CELL / 2;
    const dist = Math.hypot(cx - P.x, cz - P.z);
    if (dist > 6400) continue;
    const pts = [
      project(cell.x, cell.hs[0], cell.z), project(cell.x + CELL, cell.hs[1], cell.z),
      project(cell.x + CELL, cell.hs[2], cell.z + CELL), project(cell.x, cell.hs[3], cell.z + CELL),
    ];
    if (pts.some((p) => !p)) continue;
    if (pts.every((p) => p.x < -260 || p.x > W + 260 || p.y < -260 || p.y > H + 260)) continue;
    items.push({ dist, pts, fill: rgba(haze(cell.colour, dist)) });
  }
  // River ribbon segments join the same painter's sort so walls occlude water.
  for (let z = -5400; z < 5400; z += 200) {
    const dist = Math.hypot(riverX(z + 100) - P.x, z + 100 - P.z);
    if (dist > 6400) continue;
    const pts = [
      project(riverX(z) - 92, WATER_Y, z), project(riverX(z) + 92, WATER_Y, z),
      project(riverX(z + 200) + 92, WATER_Y, z + 200), project(riverX(z + 200) - 92, WATER_Y, z + 200),
    ];
    if (pts.some((p) => !p)) continue;
    const glint = 0.5 + 0.5 * Math.sin(z / 340 + S.time * 1.4);
    const base = [38 + glint * 30, 128 + glint * 34, 150 + glint * 30];
    items.push({ dist: dist - 30, pts, fill: rgba(haze(base, dist), 0.96) });
  }
  items.sort((a, b) => b.dist - a.dist);
  for (const item of items) poly(item.pts, item.fill);
}

function groundQuad(x, z, w, l, y, fill) {
  const pts = [project(x - w / 2, y, z - l / 2), project(x + w / 2, y, z - l / 2),
    project(x + w / 2, y, z + l / 2), project(x - w / 2, y, z + l / 2)];
  if (pts.every(Boolean)) poly(pts, fill);
}

function drawRunway() {
  const y = RUNWAY.elev + 1.5;
  // Apron, strip, threshold keys, centreline, edge lights, PAPI, windsock.
  groundQuad(RUNWAY.x, RUNWAY.z - 150, RUNWAY.length * 0.7, 150, y - 0.4, '#7a5a44');
  groundQuad(RUNWAY.x, RUNWAY.z, RUNWAY.length, RUNWAY.width, y, '#3c3436');
  groundQuad(RUNWAY.x, RUNWAY.z, RUNWAY.length, 4, y + 0.3, 'rgba(255,244,220,0.85)');
  for (let i = -8; i <= 8; i++) {
    if (!i) continue;
    groundQuad(RUNWAY.x + i * 62, RUNWAY.z, 34, 4.5, y + 0.35, 'rgba(255,244,220,0.75)');
  }
  for (const end of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      groundQuad(RUNWAY.x + end * (RUNWAY.length / 2 - 42), RUNWAY.z + i * 12, 62, 6,
        y + 0.35, 'rgba(255,248,230,0.92)');
    }
    // Runway number painted at each threshold.
    const np = project(RUNWAY.x + end * (RUNWAY.length / 2 - 120), y + 1, RUNWAY.z);
    if (np && np.z < 2600) {
      ctx.save(); ctx.translate(np.x, np.y);
      ctx.scale(clamp(np.s * 5, 0.3, 1.7), clamp(np.s * 7, 0.45, 2.4));
      ctx.rotate(end > 0 ? Math.PI / 2 : -Math.PI / 2);
      ctx.fillStyle = 'rgba(255,248,230,0.92)'; ctx.font = '800 10px sans-serif';
      ctx.textAlign = 'center'; ctx.fillText(end > 0 ? '27' : '09', 0, 3.5); ctx.restore();
    }
  }
  for (let i = -9; i <= 9; i++) {
    for (const side of [-1, 1]) {
      const p = project(RUNWAY.x + i * 60, y + 2, RUNWAY.z + side * (RUNWAY.width / 2 + 7));
      if (!p) continue;
      const r = clamp(p.s * 3.2, 1.2, 5);
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, TAU);
      ctx.fillStyle = 'rgba(255,205,120,0.28)'; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fillStyle = '#ffd98a'; ctx.fill();
    }
  }
  // PAPI glidepath lights beside the Runway 09 threshold.
  const papi = ['#fff6e0', '#fff6e0', '#ff4a3a', '#ff4a3a'];
  papi.forEach((colour, i) => {
    const p = project(RUNWAY.x - RUNWAY.length / 2 + 90, y + 3, RUNWAY.z - RUNWAY.width / 2 - 26 - i * 13);
    if (!p) return;
    ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 4, 1.6, 6), 0, TAU);
    ctx.fillStyle = colour; ctx.fill();
  });
}

function box(x, y, z, w, h, d, wall, roof) {
  const c = [
    [x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2],
  ];
  const base = c.map(([cx, cz]) => project(cx, y, cz));
  const top = c.map(([cx, cz]) => project(cx, y + h, cz));
  if (base.some((p) => !p) || top.some((p) => !p)) return;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    poly([base[i], base[j], top[j], top[i]], i % 2 ? wall : shade(wall, 0.78));
  }
  poly(top, roof);
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) * f | 0},${(n >> 8 & 255) * f | 0},${(n & 255) * f | 0})`;
}

function drawProps() {
  // Fire-station buildings with lit windows, hangars, water tower, lookout.
  const buildings = [...props.houses].sort((a, b) =>
    Math.hypot(b.x - P.x, b.z - P.z) - Math.hypot(a.x - P.x, a.z - P.z));
  for (const hse of buildings) {
    if (Math.hypot(hse.x - P.x, hse.z - P.z) > 4200) continue;
    box(hse.x, hse.y, hse.z, hse.w, hse.h, hse.w * 0.8,
      hse.tone > 0.5 ? '#c98a5e' : '#b87a52', '#6e3428');
    const p = project(hse.x, hse.y + hse.h * 0.55, hse.z);
    if (p && p.z < 2400) {
      ctx.fillStyle = 'rgba(255,214,140,0.95)';
      const s = clamp(p.s * 5, 1, 5);
      ctx.fillRect(p.x - s, p.y - s / 2, s, s);
      ctx.fillRect(p.x + s * 0.6, p.y - s / 2, s, s);
    }
  }
  box(STATION.x - 260, RUNWAY.elev + 4, STATION.z + 130, 170, 42, 110, '#a85f3e', '#5c2c20');
  box(STATION.x + 300, RUNWAY.elev + 4, STATION.z + 120, 150, 38, 100, '#b06a42', '#653224');
  // Water tower on stilts beside the station.
  const wt = { x: STATION.x + 90, z: STATION.z - 40 };
  box(wt.x, RUNWAY.elev + 62, wt.z, 56, 44, 56, '#8a4a34', '#c65a3a');
  for (const [dx, dz] of [[-22, -22], [22, -22], [-22, 22], [22, 22]]) {
    const a = project(wt.x + dx, RUNWAY.elev + 4, wt.z + dz);
    const b = project(wt.x + dx * 0.7, RUNWAY.elev + 64, wt.z + dz * 0.7);
    if (a && b) { ctx.strokeStyle = '#4a2a20'; ctx.lineWidth = clamp(a.s * 3, 1, 4);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  // Lookout tower on the north rim.
  const tw = props.tower;
  box(tw.x, tw.y + 58, tw.z, 34, 26, 34, '#c98a5e', '#7a3a26');
  for (const [dx, dz] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
    const a = project(tw.x + dx, tw.y, tw.z + dz);
    const b = project(tw.x + dx * 0.6, tw.y + 60, tw.z + dz * 0.6);
    if (a && b) { ctx.strokeStyle = '#3c2418'; ctx.lineWidth = clamp(a.s * 3, 1, 4);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  // Pinyon pines: dark cones with a warm rim side, far to near.
  const trees = props.trees
    .map((t) => ({ t, d: Math.hypot(t.x - P.x, t.z - P.z) }))
    .filter((o) => o.d < 4000).sort((a, b) => b.d - a.d);
  for (const { t } of trees) {
    const base = project(t.x, t.y, t.z), tip = project(t.x, t.y + t.s, t.z);
    if (!base || !tip) continue;
    const w = t.s * 0.42 * base.s;
    if (w < 0.7) continue;
    poly([{ x: base.x - w, y: base.y }, { x: base.x + w, y: base.y }, tip],
      t.tone > 0.5 ? '#2e4a2c' : '#243e28');
    poly([{ x: base.x, y: base.y }, { x: base.x + w, y: base.y }, tip], '#3d5c34');
  }
  // Canyon swifts circling the river.
  ctx.strokeStyle = 'rgba(30,18,24,0.85)'; ctx.lineWidth = 2;
  for (const b of props.birds) {
    const bx = b.x + Math.sin(S.time * 0.4 + b.phase) * 90;
    const bz = b.z + Math.cos(S.time * 0.4 + b.phase) * 90;
    const p = project(bx, b.y + Math.sin(S.time * 1.3 + b.phase) * 12, bz);
    if (!p || p.z > 2600) continue;
    const flap = Math.sin(S.time * 9 + b.phase) * 5 * p.s;
    const w = clamp(9 * p.s, 2, 13);
    ctx.beginPath();
    ctx.moveTo(p.x - w, p.y + flap); ctx.quadraticCurveTo(p.x, p.y - 3, p.x + w, p.y + flap);
    ctx.stroke();
  }
}

function drawFires() {
  const active = activeFire();
  const sorted = [...S.fires].sort((a, b) =>
    Math.hypot(b.x - P.x, b.z - P.z) - Math.hypot(a.x - P.x, a.z - P.z));
  for (const f of sorted) {
    const dist = Math.hypot(f.x - P.x, f.z - P.z);
    if (dist > 6800) continue;
    // Scorched ground disc.
    const disc = [];
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * TAU;
      const px = f.x + Math.cos(a) * 175, pz = f.z + Math.sin(a) * 175;
      disc.push(project(px, terrainHeight(px, pz) + 3, pz));
    }
    if (disc.every(Boolean)) poly(disc, f.out ? 'rgba(40,36,34,0.55)' : 'rgba(26,16,14,0.62)');
    if (!f.out) {
      const base = project(f.x, f.y, f.z);
      if (base) {
        const scale = base.s * (f.intensity / 100);
        // Glow, then layered flame tongues flickering on seeded phases.
        const glowR = clamp(230 * scale, 6, 300);
        const glow = ctx.createRadialGradient(base.x, base.y, 2, base.x, base.y, glowR);
        glow.addColorStop(0, 'rgba(255,170,70,0.55)');
        glow.addColorStop(1, 'rgba(255,110,40,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(base.x - glowR, base.y - glowR, glowR * 2, glowR * 2);
        for (let i = 0; i < 16; i++) {
          const seed = i * 37.7 + f.x * 0.01;
          const fx = base.x + Math.sin(seed) * 130 * scale;
          const fh = (52 + ((i * 53) % 70)) * scale *
            (0.82 + 0.3 * Math.sin(S.time * 7 + seed * 3));
          const fw = 26 * scale;
          if (fw < 0.8) continue;
          const lean = Math.sin(S.time * 2.2 + seed) * 14 * scale;
          poly([{ x: fx - fw, y: base.y }, { x: fx + fw, y: base.y },
            { x: fx + lean, y: base.y - fh }], i % 3 ? 'rgba(240,96,32,0.88)' : 'rgba(255,150,44,0.9)');
          poly([{ x: fx - fw * 0.45, y: base.y }, { x: fx + fw * 0.45, y: base.y },
            { x: fx + lean * 0.7, y: base.y - fh * 0.62 }], 'rgba(255,214,110,0.92)');
        }
        // Smoke column: puffs rising and drifting downwind, seeded by index.
        for (let i = 0; i < 13; i++) {
          const rise = ((S.time * 0.055 + i / 13 + (f.z % 97) / 400) % 1);
          const sp = project(f.x + rise * 330, f.y + 60 + rise * 620, f.z + rise * 90);
          if (!sp) continue;
          const r = (26 + rise * 120) * sp.s;
          ctx.beginPath(); ctx.arc(sp.x, sp.y, Math.max(2, r), 0, TAU);
          ctx.fillStyle = `rgba(62,48,52,${0.2 * (1 - rise)})`; ctx.fill();
        }
      }
    }
    // Target ring over the active fire: ground ring + hovering ring + label.
    if (f === active) {
      const ringPts = [];
      for (let i = 0; i < 28; i++) {
        const a = i / 28 * TAU;
        const px = f.x + Math.cos(a) * DIFFS[diffKey].dropR * 0.62;
        const pz = f.z + Math.sin(a) * DIFFS[diffKey].dropR * 0.62;
        ringPts.push(project(px, terrainHeight(px, pz) + 6, pz));
      }
      if (ringPts.every(Boolean)) {
        ctx.beginPath();
        ringPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath(); ctx.strokeStyle = 'rgba(120,235,255,0.9)';
        ctx.lineWidth = 3; ctx.setLineDash([14, 9]); ctx.lineDashOffset = -S.time * 46;
        ctx.stroke(); ctx.setLineDash([]);
      }
      const centre = project(f.x, f.y + 190, f.z);
      if (centre && centre.z < 5200) {
        const r = clamp(120 * centre.s, 12, 150);
        ctx.beginPath(); ctx.ellipse(centre.x, centre.y, r, r * 0.82, 0, 0, TAU);
        ctx.strokeStyle = 'rgba(150,240,255,0.95)'; ctx.lineWidth = clamp(r * 0.07, 2, 8);
        ctx.setLineDash([r * 0.34, r * 0.2]); ctx.lineDashOffset = S.time * 60;
        ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.ellipse(centre.x, centre.y, r * 0.72, r * 0.59, 0, 0, TAU);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2; ctx.stroke();
        if (r > 26) {
          ctx.fillStyle = '#dff8ff'; ctx.font = `800 ${clamp(r * 0.3, 13, 30)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`DROP ${S.fires.indexOf(f) + 1}`, centre.x, centre.y + r * 0.11);
        }
      }
    }
  }
}

function drawParticles() {
  for (const p of S.particles) {
    const s = project(p.x, p.y, p.z);
    if (!s) continue;
    const r = clamp(p.size * s.s, 0.8, 42);
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU);
    if (p.kind === 'steam') ctx.fillStyle = `rgba(235,245,248,${clamp(p.life * 0.22, 0, 0.5)})`;
    else if (p.kind === 'drop') ctx.fillStyle = 'rgba(140,220,255,0.75)';
    else ctx.fillStyle = 'rgba(210,240,255,0.8)';
    ctx.fill();
  }
  // Exhaust wisps and the scoop spray sheet behind the floats.
  if (S.mode === 'fly' && !P.onGround && !S.cockpit) {
    ctx.fillStyle = 'rgba(255,240,225,0.16)';
    for (let i = 1; i <= 5; i++) {
      ctx.beginPath();
      ctx.ellipse(W / 2 - Math.sin(P.bank) * i * 9, 472 + i * 17 - P.pitch * 130,
        12 + i * 9, 6 + i * 4, 0, 0, TAU);
      ctx.fill();
    }
  }
}

function drawShadow() {
  const gy = Math.max(terrainHeight(P.x, P.z), Math.abs(P.x - riverX(P.z)) < 105 ? WATER_Y : 0);
  const p = project(P.x, gy + 2, P.z);
  if (!p) return;
  const alt = clamp(P.y - gy, 0, 700);
  const r = clamp(95 * p.s * (1 - alt / 1600), 4, 120);
  ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.34, 0, 0, TAU);
  ctx.fillStyle = `rgba(20,10,10,${clamp(0.42 - alt / 2200, 0.05, 0.42)})`;
  ctx.fill();
}

// ---- the Skimmer ---------------------------------------------------------------
function drawPlane() {
  if (S.cockpit) { drawCockpitFrame(); return; }
  const cx = W / 2 + (S.mode === 'menu' ? 300 : 0);
  const cy = 452 - P.pitch * 150 + Math.sin(S.time * 2.1) * 2.5;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-P.bank * 0.9);
  const hull = '#f4ede0', orange = '#e85d1e', dark = '#33302e', teal = '#1f7a8c';
  // Tailplane and tall fin with the canyon-sun roundel.
  poly([{ x: -118, y: -58 }, { x: 118, y: -58 }, { x: 88, y: -40 }, { x: -88, y: -40 }], orange);
  poly([{ x: -13, y: -46 }, { x: 13, y: -46 }, { x: 9, y: -118 }, { x: -16, y: -104 }], orange);
  ctx.beginPath(); ctx.arc(0, -82, 13, 0, TAU); ctx.fillStyle = '#ffd98a'; ctx.fill();
  ctx.beginPath(); ctx.arc(0, -82, 7, 0, TAU); ctx.fillStyle = orange; ctx.fill();
  // Floats on struts — she lands on water as happily as on the strip.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = dark; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(side * 34, 26); ctx.lineTo(side * 92, 78); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 20, 44); ctx.lineTo(side * 92, 78); ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(side * 96, 88, 58, 13, side * 0.04, 0, TAU);
    ctx.fillStyle = teal; ctx.fill();
    ctx.beginPath(); ctx.ellipse(side * 96, 82, 52, 7, side * 0.04, 0, TAU);
    ctx.fillStyle = '#2e9db8'; ctx.fill();
  }
  // Fuselage: deep boat hull with the belly tank doors amidships.
  const body = ctx.createLinearGradient(0, -78, 0, 62);
  body.addColorStop(0, '#fffaf0'); body.addColorStop(0.55, hull); body.addColorStop(1, '#cbb99e');
  ctx.beginPath();
  ctx.moveTo(0, -84);
  ctx.bezierCurveTo(46, -78, 58, -30, 54, 8);
  ctx.bezierCurveTo(50, 44, 30, 62, 0, 64);
  ctx.bezierCurveTo(-30, 62, -50, 44, -54, 8);
  ctx.bezierCurveTo(-58, -30, -46, -78, 0, -84);
  ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = 'rgba(90,50,30,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  // Orange cheatline and tank doors (open while a drop is falling).
  poly([{ x: -54, y: 16 }, { x: 54, y: 16 }, { x: 48, y: 34 }, { x: -48, y: 34 }], orange);
  const doorOpen = S.dropping > 0 ? 15 : 0;
  poly([{ x: -30 - doorOpen, y: 40 }, { x: -2, y: 40 }, { x: -4, y: 60 }, { x: -26 - doorOpen, y: 58 }], teal);
  poly([{ x: 30 + doorOpen, y: 40 }, { x: 2, y: 40 }, { x: 4, y: 60 }, { x: 26 + doorOpen, y: 58 }], teal);
  if (S.dropping > 0) {
    const fall = ctx.createLinearGradient(0, 58, 0, 210);
    fall.addColorStop(0, 'rgba(150,225,255,0.85)'); fall.addColorStop(1, 'rgba(150,225,255,0)');
    ctx.fillStyle = fall;
    ctx.beginPath(); ctx.moveTo(-24, 58); ctx.lineTo(24, 58);
    ctx.lineTo(52, 215); ctx.lineTo(-52, 215); ctx.closePath(); ctx.fill();
  }
  // Canopy glass with dusk glint.
  ctx.beginPath(); ctx.ellipse(0, -56, 34, 25, 0, Math.PI, TAU);
  ctx.fillStyle = '#274b5e'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(-11, -66, 15, 7, -0.5, 0, TAU);
  ctx.fillStyle = 'rgba(190,235,255,0.75)'; ctx.fill();
  // High wing, lettering, and the twin nacelles with blurred props.
  const wing = ctx.createLinearGradient(0, -104, 0, -66);
  wing.addColorStop(0, '#fff6e6'); wing.addColorStop(1, '#e3d3b8');
  poly([{ x: -262, y: -88 }, { x: 262, y: -88 }, { x: 238, y: -64 }, { x: -238, y: -64 }], wing);
  poly([{ x: -262, y: -88 }, { x: -196, y: -88 }, { x: -188, y: -64 }, { x: -238, y: -64 }], orange);
  poly([{ x: 262, y: -88 }, { x: 196, y: -88 }, { x: 188, y: -64 }, { x: 238, y: -64 }], orange);
  ctx.fillStyle = '#8a3a1a'; ctx.font = '800 19px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SKIMMER', -128, -70); ctx.fillText('FIRE 7', 128, -70);
  for (const side of [-1, 1]) {
    const nx = side * 148;
    ctx.beginPath(); ctx.ellipse(nx, -58, 27, 34, 0, 0, TAU);
    ctx.fillStyle = dark; ctx.fill();
    ctx.beginPath(); ctx.ellipse(nx, -66, 20, 24, 0, 0, TAU);
    ctx.fillStyle = '#4c463f'; ctx.fill();
    // Prop blur disc, spinning faster with throttle.
    const spin = S.time * (6 + P.throttle * 46) + side;
    ctx.beginPath(); ctx.ellipse(nx, -58, 13, 58, 0, 0, TAU);
    ctx.fillStyle = 'rgba(40,34,30,0.30)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,220,0.5)'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(nx + Math.sin(spin) * 10, -58 - Math.cos(spin) * 56);
    ctx.lineTo(nx - Math.sin(spin) * 10, -58 + Math.cos(spin) * 56);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(nx, -58, 7, 0, TAU); ctx.fillStyle = '#ffd98a'; ctx.fill();
  }
  // Nav lights and the dusk rim along the wing leading edge.
  const blink = Math.sin(S.time * 5) > 0.2;
  ctx.beginPath(); ctx.arc(-258, -80, 6, 0, TAU);
  ctx.fillStyle = blink ? '#ff5040' : '#8a2c22'; ctx.fill();
  ctx.beginPath(); ctx.arc(258, -80, 6, 0, TAU);
  ctx.fillStyle = blink ? '#52ff8a' : '#2c7a44'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,120,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-262, -88); ctx.lineTo(262, -88); ctx.stroke();
  // Scoop spray sheet streaming off the floats.
  if (S.scooping) {
    ctx.fillStyle = 'rgba(215,245,255,0.55)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 70, 92); ctx.lineTo(side * 190, 150); ctx.lineTo(side * 96, 112);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

function drawCockpitFrame() {
  // Nose and engine cowlings low in frame, pillars either side.
  ctx.fillStyle = '#241a18';
  poly([{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 210, y: H }, { x: 0, y: H }], '#241a18');
  poly([{ x: W, y: 0 }, { x: W - 150, y: 0 }, { x: W - 210, y: H }, { x: W, y: H }], '#241a18');
  poly([{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W - 150, y: 54 }, { x: 150, y: 54 }], '#2c1e1a');
  ctx.strokeStyle = 'rgba(255,170,100,0.35)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(150, 0); ctx.lineTo(210, H); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W - 150, 0); ctx.lineTo(W - 210, H); ctx.stroke();
  // Twin cowlings with spinning prop arcs at the frame edges.
  for (const side of [-1, 1]) {
    const nx = W / 2 + side * 345, ny = 584 - P.pitch * 90;
    ctx.beginPath(); ctx.ellipse(nx, ny, 54, 26, 0, 0, TAU);
    ctx.fillStyle = '#4c3a30'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(nx, ny - 9, 42, 16, 0, 0, TAU);
    ctx.fillStyle = '#e9dcc4'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(nx, ny - 4, 42, 7, 0, 0, TAU);
    ctx.fillStyle = '#e85d1e'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(nx, ny - 16, 12, 74, 0, 0, TAU);
    ctx.fillStyle = 'rgba(40,34,30,0.28)'; ctx.fill();
  }
  // Centre nose with the orange cheatline running away from the pilot.
  poly([{ x: W / 2 - 64, y: 620 }, { x: W / 2 + 64, y: 620 },
    { x: W / 2 + 20, y: 492 - P.pitch * 90 }, { x: W / 2 - 20, y: 492 - P.pitch * 90 }], '#e9dcc4');
  poly([{ x: W / 2 - 11, y: 620 }, { x: W / 2 + 11, y: 620 },
    { x: W / 2 + 4, y: 492 - P.pitch * 90 }, { x: W / 2 - 4, y: 492 - P.pitch * 90 }], '#e85d1e');
}

// ---- HUD & lit instrument panel ---------------------------------------------
function pill(x, y, w, label, value, accent = '#ffb37a') {
  ctx.beginPath(); ctx.roundRect(x, y, w, 46, 10);
  ctx.fillStyle = 'rgba(26,12,16,0.72)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,100,0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = accent; ctx.font = '700 10px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(label, x + 12, y + 16);
  ctx.fillStyle = '#fff6e8'; ctx.font = '800 19px sans-serif';
  ctx.fillText(value, x + 12, y + 38);
}
function gauge(x, y, r, label, drawFace) {
  ctx.beginPath(); ctx.arc(x, y, r + 5, 0, TAU);
  ctx.fillStyle = '#17100f'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,120,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  ctx.fillStyle = '#241a16'; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  drawFace(x, y, r);
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fillStyle = '#ffd98a'; ctx.fill();
  ctx.fillStyle = '#ffcf9e'; ctx.font = '700 9px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r + 16);
}
function needle(x, y, r, angle, colour = '#ffd98a') {
  ctx.strokeStyle = colour; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - Math.cos(angle) * r * 0.18, y - Math.sin(angle) * r * 0.18);
  ctx.lineTo(x + Math.cos(angle) * r * 0.82, y + Math.sin(angle) * r * 0.82); ctx.stroke();
  ctx.lineCap = 'butt';
}
function ticks(x, y, r, n, from, to) {
  ctx.strokeStyle = 'rgba(255,230,200,0.8)'; ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const a = from + (to - from) * i / (n - 1);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    ctx.lineTo(x + Math.cos(a) * r * 0.94, y + Math.sin(a) * r * 0.94);
    ctx.stroke();
  }
}

function drawPanel() {
  const top = H - 118;
  const g = ctx.createLinearGradient(0, top, 0, H);
  g.addColorStop(0, '#3a2620'); g.addColorStop(0.12, '#2a1a16'); g.addColorStop(1, '#1c110e');
  ctx.fillStyle = g; ctx.fillRect(0, top, W, 118);
  ctx.fillStyle = 'rgba(255,180,110,0.5)'; ctx.fillRect(0, top, W, 2);
  const cy = top + 52, r = 38;
  const kt = P.speed * 1.944, altFt = Math.max(0, (P.y - WATER_Y) * 3.281);
  gauge(300, cy, r, 'AIRSPEED KT', (x, y) => {
    ticks(x, y, r, 9, Math.PI * 0.75, Math.PI * 2.25);
    needle(x, y, r, Math.PI * 0.75 + clamp(kt / 170, 0, 1) * Math.PI * 1.5);
  });
  gauge(410, cy, r, 'HORIZON', (x, y) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(P.bank);
    ctx.fillStyle = '#7a4a5e'; ctx.fillRect(-r, -r + P.pitch * 60, r * 2, r * 2);
    ctx.fillStyle = '#c65a3a'; ctx.fillRect(-r, P.pitch * 60, r * 2, r * 2);
    ctx.fillStyle = '#fff6e8'; ctx.fillRect(-r, P.pitch * 60 - 1, r * 2, 2);
    ctx.restore();
    ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 20, y); ctx.lineTo(x - 6, y);
    ctx.moveTo(x + 6, y); ctx.lineTo(x + 20, y); ctx.stroke();
  });
  gauge(520, cy, r, 'ALTIMETER FT', (x, y) => {
    ticks(x, y, r, 10, -Math.PI / 2, Math.PI * 1.5);
    needle(x, y, r, -Math.PI / 2 + (altFt % 1000) / 1000 * TAU);
    needle(x, y, r * 0.55, -Math.PI / 2 + (altFt % 10000) / 10000 * TAU, '#ffb37a');
  });
  gauge(630, cy, r, 'HEADING', (x, y) => {
    ctx.fillStyle = '#fff6e8'; ctx.font = '800 13px sans-serif'; ctx.textAlign = 'center';
    const pts = ['N', 'E', 'S', 'W'];
    pts.forEach((t, i) => {
      const a = i * Math.PI / 2 - P.heading - Math.PI / 2;
      ctx.fillText(t, x + Math.cos(a) * r * 0.68, y + Math.sin(a) * r * 0.68 + 5);
    });
    poly([{ x, y: y - r * 0.9 }, { x: x - 6, y: y - r * 0.62 }, { x: x + 6, y: y - r * 0.62 }], '#ffd98a');
  });
  gauge(740, cy, r, 'TANK', (x, y) => {
    ticks(x, y, r, 6, Math.PI * 0.75, Math.PI * 2.25);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.86, Math.PI * 0.75,
      Math.PI * 0.75 + clamp(S.tank / 100, 0, 1) * Math.PI * 1.5);
    ctx.strokeStyle = '#52c8e8'; ctx.lineWidth = 6; ctx.stroke();
    needle(x, y, r, Math.PI * 0.75 + clamp(S.tank / 100, 0, 1) * Math.PI * 1.5, '#aee9f5');
  });
  gauge(850, cy, r, 'RPM ×100', (x, y) => {
    ticks(x, y, r, 8, Math.PI * 0.75, Math.PI * 2.25);
    needle(x, y, r, Math.PI * 0.75 + clamp(P.throttle, 0, 1) * Math.PI * 1.5);
  });
  // Panel lamps: scoop, drop-ready, stall, fire alarm.
  const lamps = [
    ['SCOOP', S.scooping, '#52c8e8'], ['DROP', S.tank >= 25, '#52ff8a'],
    ['STALL', !P.onGround && P.speed < 27, '#ff5040'],
    ['FIRE', !!activeFire(), '#ffb03a'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const x = 960 + i * 72, y = top + 34;
    ctx.beginPath(); ctx.arc(x, y, 11, 0, TAU);
    ctx.fillStyle = on ? colour : 'rgba(255,220,190,0.14)'; ctx.fill();
    if (on) { ctx.save(); ctx.globalAlpha = 0.22; ctx.beginPath(); ctx.arc(x, y, 18, 0, TAU);
      ctx.fillStyle = colour; ctx.fill(); ctx.restore(); }
    ctx.fillStyle = '#ffcf9e'; ctx.font = '700 9px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, x, y + 28);
  });
  ctx.fillStyle = '#ffd9a8'; ctx.font = '800 15px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('CINDERLINE SKIMMER · FIRE 7', 34, top + 42);
  ctx.font = '600 12px sans-serif'; ctx.fillStyle = '#ffcf9e';
  ctx.fillText(S.cockpit ? 'C chase view · Space drop' : 'C cockpit · Space drop · B airbrake', 34, top + 66);
  ctx.fillText(`Wind ${DIFFS[diffKey].wind.toFixed(0)} kt canyon gusts`, 34, top + 86);
}

function objective() {
  const fire = activeFire();
  if (!fire) return { x: RUNWAY.x - 300, y: RUNWAY.elev + 60, z: RUNWAY.z,
    label: 'RUNWAY 09', colour: '#ffd98a' };
  if (S.tank >= 45) return { x: fire.x, y: fire.y + 190, z: fire.z,
    label: `DROP ${S.fires.indexOf(fire) + 1} · ${fire.name}`, colour: '#8ae8ff' };
  const aheadZ = clamp(P.z + 850, -4200, 4600);
  return { x: riverX(aheadZ), y: WATER_Y + 26, z: aheadZ,
    label: 'SCOOP THE RIVER', colour: '#52c8e8' };
}

function drawHUD() {
  if (S.mode !== 'fly') return;
  const mm = String(Math.floor(S.runTime / 60)), ss = String(Math.floor(S.runTime % 60)).padStart(2, '0');
  pill(22, 18, 130, 'SCORE', S.score.toLocaleString('en-US'));
  pill(162, 18, 130, 'FIRES OUT', `${firesOut()} / 8`, '#8ae8ff');
  pill(302, 18, 130, 'TIME', `${mm}:${ss}`);
  pill(W - 172, 18, 150, 'CANYON SAVED', `${Math.max(0, Math.round(S.health))}%`,
    S.health < 30 ? '#ff7a5e' : '#a8e8a0');
  // Tank bar under the score pills.
  ctx.beginPath(); ctx.roundRect(22, 74, 410, 20, 9);
  ctx.fillStyle = 'rgba(26,12,16,0.72)'; ctx.fill();
  ctx.strokeStyle = 'rgba(120,220,255,0.5)'; ctx.stroke();
  if (S.tank > 0) {
    ctx.beginPath(); ctx.roundRect(24, 76, 406 * S.tank / 100, 16, 8);
    ctx.fillStyle = S.tank >= 95 ? '#52ff8a' : '#2e9db8'; ctx.fill();
  }
  ctx.fillStyle = '#eafcff'; ctx.font = '800 12px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(S.scooping ? `SCOOPING… TANK ${Math.round(S.tank)}%`
    : `BELLY TANK ${Math.round(S.tank)}%${S.tank >= 25 ? ' — SPACE TO DROP' : ' — SKIM THE RIVER'}`,
    227, 89);
  // Compass tape.
  const cx = W / 2, cyTop = 26;
  ctx.beginPath(); ctx.roundRect(cx - 190, cyTop - 8, 380, 40, 10);
  ctx.fillStyle = 'rgba(26,12,16,0.66)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,100,0.4)'; ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.roundRect(cx - 190, cyTop - 8, 380, 40, 10); ctx.clip();
  const hdg = compass(P.heading);
  for (let k = -4; k <= 4; k++) {
    const val = ((Math.round(hdg / 15) + k) * 15 % 360 + 360) % 360;
    const d = ((val - hdg + 540) % 360) - 180;
    const x = cx + d * 3.1;
    ctx.fillStyle = '#ffe9d2'; ctx.font = '700 13px sans-serif'; ctx.textAlign = 'center';
    const label = val === 0 ? 'N' : val === 90 ? 'E' : val === 180 ? 'S' : val === 270 ? 'W'
      : String(Math.round(val / 10) % 36).padStart(2, '0');
    ctx.fillText(label, x, cyTop + 16);
    ctx.fillRect(x - 1, cyTop + 20, 2, 6);
  }
  ctx.restore();
  poly([{ x: cx, y: cyTop + 30 }, { x: cx - 8, y: cyTop + 42 }, { x: cx + 8, y: cyTop + 42 }], '#ffd98a');
  ctx.fillStyle = '#fff6e8'; ctx.font = '800 17px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`HDG ${String(hdg).padStart(3, '0')}°`, cx, cyTop + 62);
  // Speed and altitude tapes.
  const kt = Math.round(P.speed * 1.944);
  const altFt = Math.round(Math.max(0, (P.y - WATER_Y) * 3.281));
  tape(46, 300, 'KT', kt, 10); tape(W - 46, 300, 'FT', altFt, 200);
  // Reticle + vertical speed.
  ctx.strokeStyle = 'rgba(255,240,220,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, 330, 17, 0, TAU); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 34, 330); ctx.lineTo(cx - 20, 330);
  ctx.moveTo(cx + 20, 330); ctx.lineTo(cx + 34, 330);
  ctx.moveTo(cx, 296); ctx.lineTo(cx, 310); ctx.stroke();
  ctx.fillStyle = '#ffe9d2'; ctx.font = '700 13px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`VS ${P.vy >= 0 ? '+' : ''}${Math.round(P.vy * 197)} fpm`, cx, 372);
  // Objective diamond with distance, clamped to the frame edges.
  const obj = objective();
  const op = project(obj.x, obj.y, obj.z);
  const dist = Math.hypot(obj.x - P.x, obj.z - P.z);
  let mx = cx, my = 150;
  if (op) { mx = clamp(op.x, 70, W - 70); my = clamp(op.y, 120, H - 190); }
  else {
    const rel = angDiff(Math.atan2(obj.x - P.x, obj.z - P.z), P.heading);
    mx = rel > 0 ? W - 80 : 80; my = 300;
  }
  ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = obj.colour; ctx.lineWidth = 3;
  ctx.strokeRect(-13, -13, 26, 26); ctx.restore();
  ctx.fillStyle = obj.colour; ctx.font = '800 14px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`${obj.label} · ${(dist / 1000).toFixed(1)} km`, mx, my - 26);
  // Warnings.
  const warnings = [];
  if (!P.onGround && P.speed < 27) warnings.push(['STALL — NOSE DOWN, ADD POWER', '#ff6a55']);
  if (S.health < 30 && activeFire()) warnings.push(['FIRE LINE JUMPING THE RIVER', '#ffb03a']);
  if (S.scooping) warnings.push(['PROBES DOWN — HOLD HER FLAT', '#8ae8ff']);
  warnings.forEach(([text, colour], i) => {
    if (Math.sin(S.time * 6) < -0.55 && i === 0) return;
    ctx.fillStyle = colour; ctx.font = '800 19px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(text, cx, 118 + i * 26);
  });
}
function tape(x, y, label, value, step) {
  ctx.beginPath(); ctx.roundRect(x - 34, y - 104, 68, 208, 10);
  ctx.fillStyle = 'rgba(26,12,16,0.6)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,100,0.35)'; ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.roundRect(x - 34, y - 104, 68, 208, 10); ctx.clip();
  ctx.fillStyle = '#ffe9d2'; ctx.font = '600 12px sans-serif'; ctx.textAlign = 'center';
  const base = Math.round(value / step) * step;
  for (let i = -4; i <= 4; i++) {
    const v = base + i * step;
    if (v < 0) continue;
    ctx.fillText(String(v), x, y - i * 24 + 4);
  }
  ctx.restore();
  ctx.beginPath(); ctx.roundRect(x - 38, y - 17, 76, 34, 8);
  ctx.fillStyle = '#e85d1e'; ctx.fill();
  ctx.fillStyle = '#fff8ee'; ctx.font = '800 17px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`${value}`, x, y + 2);
  ctx.font = '700 10px sans-serif'; ctx.fillText(label, x, y + 14);
}

// ---- render loop & screenshot staging -----------------------------------------
function render() {
  buildCamera();
  drawSky();
  drawTerrainAndRiver();
  drawRunway();
  drawProps();
  drawFires();
  drawShadow();
  drawParticles();
  drawPlane();
  drawHUD();
  drawPanel();
}
let lastTs = 0;
function frame(ts) {
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  if (!S.shot) update(dt);
  else { S.time += dt; updateParticles(dt); }
  render();
  requestAnimationFrame(frame);
}

function stageScenic() {
  // Menu backdrop: banking over the gorge with fires and the river in frame.
  Object.assign(P, { x: riverX(-2100) - 420, y: 430, z: -2150,
    heading: 0.42, pitch: 0.03, bank: 0.38, speed: 52, throttle: 0.72, vy: 2, onGround: false });
  S.tank = 68; S.score = 0; S.runTime = 0; S.health = 100;
  S.fires = FIRES.map((f) => ({ ...f, intensity: 100, out: false }));
}

function stageShot(name) {
  S.shot = name;
  $('menu').classList.add('hidden'); $('end').classList.add('hidden');
  if (name === 'title') {
    S.mode = 'menu'; stageScenic();
    $('menu').classList.remove('hidden');
  } else if (name === 'flight') {
    // Chase view, tank full, lining up on DROP 4 with the river below.
    S.mode = 'fly'; S.cockpit = false;
    S.fires = FIRES.map((f, i) => ({ ...f, intensity: i < 3 ? 0 : 100, out: i < 3 }));
    const f = S.fires[3];
    Object.assign(P, { x: f.x - 400, y: f.y + 145, z: f.z - 920,
      heading: Math.atan2(400, 920),
      pitch: 0.02, bank: 0.18, speed: 54, throttle: 0.78, vy: -3, onGround: false });
    S.tank = 58; S.score = 4875; S.runTime = 214; S.health = 86; S.dropping = 0.9;
  } else if (name === 'runway') {
    // Cockpit final approach to Runway 09, all fires out, strip ahead.
    S.mode = 'fly'; S.cockpit = true;
    S.fires = FIRES.map((f) => ({ ...f, intensity: 0, out: true }));
    Object.assign(P, { x: RUNWAY.x - 1180, y: RUNWAY.elev + 138, z: RUNWAY.z + 14,
      heading: Math.PI / 2 - 0.015, pitch: -0.09, bank: 0.03, speed: 37,
      throttle: 0.34, vy: -4.5, onGround: false });
    S.tank = 14; S.score = 9640; S.runTime = 402; S.health = 81;
  } else if (name === 'win') {
    S.mode = 'fly'; S.cockpit = false; stageScenic();
    S.fires = FIRES.map((f) => ({ ...f, intensity: 0, out: true }));
    S.score = 9640; S.runTime = 402; S.health = 81; S.tank = 0; S.drops = 9; S.scoops = 8;
    S.ended = false;
    endRun(true, 'CANYON HELD',
      'Eight fires out, tank empty, floats down on Runway 09 as the last light ' +
      'leaves the rim. The canyon keeps its pinyons tonight.');
    S.score = 9640; // endRun added bonuses; show the staged total in the panel
    $('end-stats').firstElementChild.querySelector('b').textContent = '9,640';
  }
}

resetRun();
stageScenic();
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageShot(shotParam);
requestAnimationFrame(frame);
