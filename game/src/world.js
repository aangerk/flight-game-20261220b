// Cinderline Skimmer — Vermilion Canyon: a deterministic red-rock gorge cut
// by the Skimmer River, with a mesa-top fire station and Runway 09.
// World axes: x = east, y = up, z = north, all in metres. River surface y = 26.
export const RUNWAY = { x: 1650, z: -3050, length: 1150, width: 66, heading: Math.PI / 2, elev: 268 };
export const STATION = { x: 1650, z: -3320 };
export const WATER_Y = 26;

// The river snakes north through the gorge; everything else keys off it.
export const riverX = (z) => 720 * Math.sin(z / 1650) + 290 * Math.sin(z / 690 + 1.3);

// Small seeded PRNG so the canyon, pines and fires are identical every visit.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Value noise over a hashed lattice, smoothed — the canyon's bones.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
function fbm(x, z) {
  return noise(x, z) * 0.55 + noise(x * 2.15 + 9, z * 2.15 + 4) * 0.28 +
    noise(x * 4.4 + 17, z * 4.4 + 11) * 0.17;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Terrain height: a high desert plateau, terraced mesas, and the gorge
// carved down to the river. Flattened where the runway and station sit.
export function terrainHeight(x, z) {
  const dRiver = Math.abs(x - riverX(z));
  // Plateau with mesa steps: quantise part of the height into benches.
  let plateau = 250 + Math.pow(fbm(x / 1900, z / 1900), 1.4) * 430;
  plateau += Math.pow(Math.max(0, fbm(x / 760 + 23, z / 760 + 8) - 0.45), 2) * 700;
  const bench = Math.floor(plateau / 85) * 85 + 42;
  plateau = plateau * 0.55 + bench * 0.45;
  // Gorge: steep walls down to a narrow floor either side of the water.
  const gorge = smooth(1150, 190, dRiver);
  let h = plateau * (1 - gorge) + (8 + fbm(x / 300, z / 300) * 10) * gorge;
  // Side washes bite into the walls so the rim is never a straight line.
  h -= smooth(0.62, 0.9, fbm(x / 980 + 41, z / 980 + 29)) * 120 * (1 - gorge);
  // Airfield shelf on the south mesa.
  const field = Math.hypot((x - RUNWAY.x) / 1.7, z - RUNWAY.z);
  const flat = smooth(1250, 640, field);
  h = h * (1 - flat) + RUNWAY.elev * flat;
  const town = Math.hypot(x - STATION.x, z - STATION.z);
  const tFlat = smooth(760, 340, town);
  h = h * (1 - tFlat) + (RUNWAY.elev + 4) * tFlat;
  return h;
}

// The eight fires, in the order the alarm board calls them: alternating
// walls up the gorge so every drop means a fresh scoop run on the river.
const FIRE_SPOTS = [
  [-620, -2050], [700, -1250], [-760, -420], [640, 380],
  [-680, 1180], [780, 1980], [-720, 2780], [560, 3520],
];
export const FIRES = FIRE_SPOTS.map(([off, z], i) => {
  const x = riverX(z) + off;
  return { x, z, y: terrainHeight(x, z), name: ['Juniper Bench', 'Slickrock', 'Heron Bend',
    'Coyote Shelf', 'Pinyon Ridge', 'Ember Wash', 'Lookout Slope', 'North Fork'][i] };
});

// Scattered props, generated once: pinyon pines on benches and the gorge
// floor, fire-station buildings, a lookout tower, smoke-red dusk clouds.
export function buildProps() {
  const rnd = mulberry32(20261220);
  const trees = [];
  for (let i = 0; i < 5200 && trees.length < 1100; i++) {
    const x = (rnd() - 0.5) * 9800, z = (rnd() - 0.5) * 9800;
    const h = terrainHeight(x, z);
    if (h < 34 || h > 560) continue;
    if (Math.abs(x - riverX(z)) < 150) continue;              // keep the water clear
    if (Math.hypot(x - STATION.x, z - STATION.z) < 480) continue;
    if (Math.abs(z - RUNWAY.z) < 240 && Math.abs(x - RUNWAY.x) < 900) continue;
    if (FIRES.some((f) => Math.hypot(x - f.x, z - f.z) < 210)) continue;
    trees.push({ x, y: h, z, s: 12 + rnd() * 16, tone: rnd() });
  }
  const houses = [];
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2, d = 90 + Math.pow(rnd(), 0.7) * 400;
    const x = STATION.x + Math.cos(a) * d, z = STATION.z + Math.sin(a) * d * 0.32 - 60;
    houses.push({ x, y: terrainHeight(x, z), z, w: 30 + rnd() * 34,
      h: 15 + rnd() * 22, rot: rnd() * Math.PI, tone: rnd() });
  }
  const clouds = [];
  for (let i = 0; i < 40; i++) {
    clouds.push({ x: (rnd() - 0.5) * 14000, y: 760 + rnd() * 480,
      z: (rnd() - 0.5) * 14000, s: 300 + rnd() * 560, tone: rnd() });
  }
  const birds = [];
  for (let i = 0; i < 18; i++) {
    const z = -2600 + rnd() * 6200;
    birds.push({ x: riverX(z) + (rnd() - 0.5) * 700, y: 190 + rnd() * 260,
      z, phase: rnd() * Math.PI * 2 });
  }
  return { trees, houses, clouds, birds,
    tower: { x: riverX(2780) - 980, z: 2780, y: 0 } };
}

// Terrain colour: river sand, sage floor, then banded strata — ochre,
// rust, vermilion, pale caprock — so the walls read as layered stone.
export function terrainColour(h, slope, jitter) {
  const stops = [
    [8, [196, 160, 104]], [30, [150, 132, 84]], [70, [122, 116, 72]],
    [130, [176, 104, 58]], [220, [198, 92, 48]], [330, [178, 74, 44]],
    [460, [150, 66, 48]], [600, [196, 138, 96]], [780, [226, 188, 148]],
  ];
  let c = stops[stops.length - 1][1];
  for (let i = 1; i < stops.length; i++) {
    if (h <= stops[i][0]) {
      const [h0, c0] = stops[i - 1], [h1, c1] = stops[i];
      const t = (h - h0) / (h1 - h0);
      c = c0.map((v, k) => v + (c1[k] - v) * t);
      break;
    }
  }
  // Strata banding: alternating benches with darker seams between them,
  // strong enough to read as layered stone from the air.
  const band = Math.floor(h / 52) % 2 ? 1.07 : 0.9;
  const seam = band * (0.86 + 0.14 * Math.sin(h / 7.3));
  const steep = clamp((slope - 0.5) * 1.5, 0, 0.7);
  c = c.map((v, k) => (v * (1 - steep) + [128, 58, 40][k] * steep) * seam);
  const j = 0.94 + jitter * 0.12;
  return [c[0] * j, c[1] * j, c[2] * j];
}
