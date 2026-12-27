// Renders the mountains, pine forest and lake used behind the hero.
// Runs offline on the CPU, with no dependencies. The site only loads the finished images.
//
//   node render.mjs <output folder> [width] [threads]
//
// Writes raw files: 0..4.rgb (dawn, day, sunset, moonlight, overcast) and masks.rgba
// (land, water, distance, where snow settles) and falls.gray (waterfall). pack.py turns them into web images.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const EYE = .032, HORIZON = .28, SPAN_X = 1.2, SPAN_Y = .5;   // units are roughly kilometres
const NEAR = .13, FAR = 25, TREE = .058, CELL = .0165;

/* ---------- Noise ---------- */
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function hash(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
let DX = 0, DY = 0;
function noise(x, y, slopes) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1), k = a - b - c + d;
  if (slopes) {
    DX = 30 * fx * fx * (fx * (fx - 2) + 1) * (b - a + k * v);
    DY = 30 * fy * fy * (fy * (fy - 2) + 1) * (c - a + k * u);
  }
  return a + (b - a) * u + (c - a) * v + k * u * v;
}
function fbm(x, y, n) {
  let v = 0, a = .5;
  for (let i = 0; i < n; i++) { v += a * noise(x, y); const t = (.8 * x + .6 * y) * 2.02; y = (-.6 * x + .8 * y) * 2.02; x = t; a *= .5; }
  return v;
}
function eroded(x, y, n) {   // steep places collect less detail, which looks like erosion
  let v = 0, b = 1, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const k = noise(x, y, true); dx += DX; dy += DY;
    v += b * k / (1 + dx * dx + dy * dy); b *= .5;
    const t = (.8 * x + .6 * y) * 2; y = (-.6 * x + .8 * y) * 2; x = t;
  }
  return v;
}
function ridged(x, y, n) {
  let v = 0, a = .5, w = 1;
  for (let i = 0; i < n; i++) {
    let k = 1 - Math.abs(2 * noise(x, y) - 1); k *= k; v += a * k * w; w = clamp(k * 1.6);
    const t = (.8 * x + .6 * y) * 2.03; y = (-.6 * x + .8 * y) * 2.03; x = t; a *= .5;
  }
  return v;
}

/* ---------- Terrain ---------- */
const hill = (x, z, cx, cz, a, s) => { const p = (x - cx) / s, q = (z - cz) / s; return a * Math.exp(-p * p - q * q); };
const shoreAt = x => 2.25 + 1.1 * (noise(x * 1.1, 3) - .5) + .3 * noise(x * 3.7, 9);
// A cliff behind the shore, with a waterfall in a notch
const cliffAt = x => shoreAt(.3) + .42 + .22 * (noise(x * 2.6, 5) - .5) + .13 * (1 - Math.abs(2 * noise(x * 8.5, 6) - 1)) + .035 * noise(x * 31, 8);
const fallX = z => .30 + .010 * Math.sin(z * 11) + .006 * Math.sin(z * 31);
function fallsAt(x, z) {
  if (Math.abs(x - .3) > .09 || z < 1.6 || z > 4) return 0;
  const cliff = cliffAt(x), lip = cliff + .40;
  if (z < shoreAt(x) - .01 || z > lip) return 0;
  const width = .017 + .015 * smooth(lip, cliff, z) + .008 * (noise(z * 23, 4) - .5), d = Math.abs(x - fallX(z)) / width;
  return smooth(1, .62, d) * clamp(.62 + .6 * noise(x * 210, z * 7), 0, 1);
}
function ground(x, z, n) {
  const shore = shoreAt(x), inland = z - shore;
  let h;
  if (inland > -.1) {
    const env = hill(x, z, 1.35, 9.6, 2.35, 2.3) + hill(x, z, -1.7, 11, 1.35, 1.9) + hill(x, z, -5.4, 10.5, 1.95, 2.3)
      + hill(x, z, 6.6, 12.5, 1.9, 2.5) + .9 * smooth(13, 20, z);
    const wx = x + .35 * noise(x * .8, z * .8), wz = z + .35 * noise(x * .8 + 7, z * .8 + 7);
    h = env < .004 ? 0 : env * (.12 + .51 * eroded(wx * .62 + 4.3, wz * .62 + 4.3, n) + .87 * ridged(wx * .42 + 1.7, wz * .42 + 1.7, n));
    h += smooth(.1, 3.2, inland) * (.80 * ridged(wx * .55 + 9.2, wz * .55 + 3.1, n) * smooth(9, 5, z) + .3 * fbm(x * .9 + 2, z * .9 + 2, n));
    h *= smooth(-.1, 2.6, inland);
    if (z > 2 && z < 7 && Math.abs(x - .4) < 1.9) {
      const cliff = cliffAt(x), face = .56 * smooth(cliff, cliff + .10, z) + .44 * smooth(cliff + .26, cliff + .38, z), a = (x - .40) / .60;   // two drops with a wooded ledge between
      const top = .47 * Math.exp(-a * a) * (.45 + 1.0 * fbm(x * 3.4 + 5, z * 1.3, 5)) * smooth(6.8, 4.4, z);
      const rock = smooth(.05, .3, inland) * face * (top + .07 * (ridged(x * 7, z * 5 + 3, Math.min(n, 6)) - .5) * smooth(.05, .3, top));
      h = Math.max(h, rock);
      const d = (x - fallX(z)) / .05;
      h -= .05 * Math.exp(-d * d) * face * smooth(cliff + 1.2, cliff + .4, z);
    }
    h += inland > 0 ? .03 * Math.min(inland, 1) + .006 * fbm(x * 14, z * 14, 4) : .12 * inland;
  } else h = .12 * inland;
  if (z < 2.6) {   // wooded points of land at both sides, close to the viewer
    const side = Math.max(hill(x, z, .60, 1.05, .062, .22), hill(x, z, -.80, 1.25, .066, .26), hill(x, z, .335, .50, .040, .085));
    if (side > .012) h = Math.max(h, side - .02 + .004 * fbm(x * 40, z * 40, 4));
  }
  return h;
}
function normal(f, x, z, e, out) {
  const nx = f(x - e, z) - f(x + e, z), nz = f(x, z - e) - f(x, z + e), l = Math.hypot(nx, 2 * e, nz);
  out[0] = nx / l; out[1] = 2 * e / l; out[2] = nz / l; return out;
}

/* ---------- Trees ----------
   Beyond NEAR_TREES they are bumps on the ground, only a few pixels tall. Closer ones are drawn one by one. */
const NEAR_TREES = 4.6;
const tree = { h: 0, id: 0, top: 0 };
const stand = (x, z) => .6 * noise(x * 2.3, z * 2.3) + .4 * noise(x * 7.1 + 3, z * 7.1);      // patches of older forest
const density = (x, z, g) => smooth(1.1, .5, g + .4 * (noise(x * 3, z * 3) - .5)) * smooth(.30, .50, .62 * noise(x * 2.1 + 8, z * 2.1) + .38 * noise(x * 9, z * 9) + .10);
function treeIn(qx, qz) {   // the tree growing in one grid cell
  const r = hash(qx, qz), big = hash(qx + 91, qz);
  return { x: (qx + .05 + .9 * r) * CELL, z: (qz + .05 + .9 * hash(qx + 211, qz)) * CELL, r, chance: hash(qx + 57, qz), id: hash(qx + 13, qz),
    H: TREE * (.42 + .38 * big + .45 * big ** 6), kind: hash(qx + 401, qz + 77) };
}
const leafy = (t, g) => t.z > .8 && g < .34 && t.kind < .035 + .20 * smooth(.52, .72, noise(t.x * 4.3 + 40, t.z * 4.3));
function trees(x, z, g) {
  tree.h = 0;
  if (z < NEAR_TREES || g < .0025 || g > 1.12) return tree;
  const bx = Math.floor(x / CELL), bz = Math.floor(z / CELL), d = density(x, z, g), small = mix(1, .5, smooth(.7, 1.1, g));
  if (d < .02) return tree;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const t = treeIn(bx + i, bz + j);
    if (t.chance > d) continue;
    const round = leafy(t, g), H = t.H * small * (round ? .8 : 1), R = H * (round ? .36 : .17 + .09 * t.r), l = Math.hypot(x - t.x, z - t.z) / R;
    if (l >= 1) continue;
    const h = H * (round ? .35 + .65 * Math.sqrt(1 - l * l) : Math.pow(1 - l, .85));
    if (h > tree.h) { tree.h = h; tree.id = round ? -t.id : t.id; tree.top = h / H; }
  }
  return tree;
}
const tmp = [0, 0, 0];
function canopy(x, z) {   // ground plus trees
  const g = ground(x, z, 9), t = trees(x, z, g);
  if (t.h > 0 && normal((a, b) => ground(a, b, 5), x, z, .03, tmp)[1] < .57) t.h = 0;
  return g + t.h;
}

// Every nearby tree, listed once per worker
function plant() {
  const list = [];
  for (let qz = Math.floor(.3 / CELL); qz < NEAR_TREES / CELL; qz++) {
    const reach = (qz + 1) * CELL * SPAN_X * .52 + .05;
    for (let qx = Math.floor(-reach / CELL); qx <= reach / CELL; qx++) {
      const t = treeIn(qx, qz), g = ground(t.x, t.z, 9);
      if (g < .0035 || g > 1.12 || t.z >= NEAR_TREES) continue;
      const lakeside = t.z < 2.6 ? .75 : 0;
      if (t.chance > Math.max(lakeside * smooth(.2, .45, noise(t.x * 13, t.z * 13)), density(t.x, t.z, g))) continue;
      if (Math.abs(t.x - fallX(t.z)) < .062 + .03 * t.r && t.z < cliffAt(t.x) + .5 && t.z > 1.7) continue;
      if (normal((a, b) => ground(a, b, 6), t.x, t.z, .02, tmp)[1] < .60) continue;
      t.y = g - .001; t.round = leafy(t, g); t.H *= mix(1, .5, smooth(.7, 1.1, g)) * (t.round ? .78 : 1);
      t.R = t.H * (t.round ? .36 : .15 + .11 * t.r); t.lean = (hash(qx + 5, qz) - .5) * .05; t.stand = stand(t.x, t.z);
      t.gold = t.round ? hash(qx + 19, qz) < (t.z < 2 ? .12 : .26) : t.id > .985; t.sun = [];
      list.push(t);
    }
  }
  return list.sort((a, b) => a.z - b.z);
}
// One tree seen from the side. Returns false where you can see past it.
const leaf = { nx: 0, ny: 0, light: 0, snow: 0, bark: false };
function silhouette(t, lx, ly, fine) {
  const q = ly / t.H; if (q < 0 || q > 1) return false;
  lx -= t.lean * ly;
  const seed = t.id * 977, side = lx < 0 ? 1 : 0, r = Math.abs(lx), trunk = t.H * .017 * (1 - q * .85);
  leaf.bark = false;
  if (t.round) {   // broadleaf: a crown of overlapping clumps
    let best = -1;
    for (let i = 0; i < 20; i++) {
      const a = hash(i, seed) * 6.283, m = Math.sqrt(hash(i + 31, seed)) * .62, cx = Math.cos(a) * m * t.R, cy = t.H * (.62 + .30 * Math.sin(a) * m), s = t.R * (.26 + .22 * hash(i + 67, seed));
      const px = (lx - cx) / s, py = (ly - cy) / s, d = Math.hypot(px, py) + fine * .55 * (noise(lx / t.H * 60 + seed, ly / t.H * 60) - .5);
      const front = hash(i + 7, seed) + 1 - d;
      if (d < 1 && front > best) { best = front; leaf.nx = px; leaf.ny = py; leaf.light = (.38 + .55 * clamp(.5 + .5 * py) - .22 * smooth(.7, 1, d)) * (1 + fine * .7 * (noise(lx / t.H * 130 + seed, ly / t.H * 130) - .5)); leaf.snow = smooth(.0, .7, py); }
    }
    if (best >= 0) { leaf.nx = .6 * leaf.nx + .4 * lx / t.R; return !fine || noise(lx / t.H * 95, ly / t.H * 95 + seed) > .07; }
  } else if (q > .05) {   // conifer: whorls of drooping branches, each a little different
    const full = t.R * Math.pow(1 - q, .80) * smooth(.04, .16, q) * (.86 + .28 * noise(q * 7 + seed, side * 9));
    const gap = t.H / (15 + 7 * t.r), droop = .30 + .35 * t.id, lift = ly + droop * r - .22 * r * r / Math.max(full, 1e-5);
    const row = lift / gap + side * .43 + seed, k = Math.floor(row), f = row - k;
    const reach = full * (.62 + .50 * hash(k, side + 3)) + gap * .10;
    const needles = fine * (noise(lx / t.H * 150 + seed, ly / t.H * 110) - .5);
    const u = r / Math.max(reach, 1e-5) + needles * .45;
    const body = 1 - .62 * u;   // foliage hangs below each branch and thins out to the tip
    if (u < 1 && (f > 1 - body + needles * .5 || u < .34)) {
      leaf.nx = clamp(lx / Math.max(full, 1e-5), -1, 1); leaf.ny = .15 + .5 * f;
      leaf.light = (.34 + .66 * f * f) * (.62 + .38 * u) * (.9 + .5 * needles); leaf.snow = smooth(.60, .92, f) * (.5 + .5 * u);
      return true;
    }
  }
  if (r < trunk && q < .93) { leaf.bark = true; leaf.nx = lx / trunk; leaf.ny = .1; leaf.light = .55; leaf.snow = 0; return true; }
  return false;
}

/* ---------- Light ---------- */
const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
const LIGHTS = [
  { dir: unit([.92, .22, -.28]), sun: [2.6, 1.45, 1.05], sky: [.36, .40, .62], bounce: [.16, .11, .12] },   // dawn
  { dir: unit([.62, .62, -.5]), sun: [2.5, 2.35, 2.05], sky: [.42, .60, .88], bounce: [.13, .14, .11] },    // day
  { dir: unit([.93, .19, -.2]), sun: [3.2, 1.30, .62], sky: [.40, .28, .50], bounce: [.22, .10, .10] },     // sunset
  { dir: unit([.55, .60, -.5]), sun: [.95, 1.05, 1.25], sky: [.16, .22, .38], bounce: [.03, .04, .06] },    // moonlight
  { dir: unit([.2, .9, -.4]), sun: [.32, .33, .35], sky: [.92, .98, 1.06], bounce: [.12, .12, .12] }        // overcast
];
function shadow(x, y, z, l, dist) {
  let r = 1, s = .004 + .0015 * dist;
  for (let i = 0; i < 90; i++) {
    const px = x + l[0] * s, py = y + l[1] * s, pz = z + l[2] * s;
    if (py > 3.6 || s > 8) break;
    const gap = py - (s < .1 && pz > NEAR_TREES ? canopy(px, pz) : ground(px, pz, 6));
    r = Math.min(r, 14 * gap / s + .02);
    if (r < .02) return 0;
    s += clamp(gap * .6, .004 + .012 * s, .4);
  }
  return smooth(0, 1, r);
}

const n = [0, 0, 0], broad = [0, 0, 0], alb = [0, 0, 0];
const lerpTo = (c, t) => { for (let i = 0; i < 3; i++) alb[i] = mix(alb[i], c[i], t); };
let falls = 0;
function leafColour(round, gold, v, k) {
  const [a, b] = gold ? [[.17, .105, .018], [.26, .17, .03]] : round ? [[.045, .075, .018], [.085, .115, .028]] : [[.015, .029, .020], [.042, .062, .028]];
  for (let i = 0; i < 3; i++) alb[i] = mix(a[i], b[i], v) * k;
}
function tone(m, i, c, out, at) { out[at + m * 3 + i] = 255 * Math.pow(clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14)), 1 / 2.2); }
function shadeTree(t, ly, out, at) {
  const q = ly / t.H, k = .8 + .4 * hash(Math.floor(ly / t.H * 90), t.id * 999);
  if (leaf.bark) { const w = t.round && t.gold ? 3.2 : 1; alb[0] = .075 * w; alb[1] = .058 * w; alb[2] = .043 * w; }
  else leafColour(t.round, t.gold, clamp(.45 * t.id + .55 * t.stand), k);
  const nz = -Math.sqrt(Math.max(.05, 1 - leaf.nx * leaf.nx)), l = Math.hypot(leaf.nx, leaf.ny, nz), ao = leaf.light * mix(.34, 1, smooth(0, .75, q));
  for (let m = 0; m < 5; m++) {
    const L = LIGHTS[m], d = (leaf.nx * L.dir[0] + leaf.ny * L.dir[1] + nz * L.dir[2]) / l;
    const sh = m === 4 ? 1 : t.sun[m] ??= shadow(t.x, t.y + t.H * .6, t.z, L.dir, t.z);
    for (let i = 0; i < 3; i++) tone(m, i, alb[i] * (L.sun[i] * (.75 * Math.max(0, d) + .16) * sh * mix(.35, 1, smooth(0, .6, q)) * (.45 + .55 * leaf.light) * 1.25 + L.sky[i] * ao + L.bounce[i] * ao * .5), out, at);
  }
  return leaf.bark ? 0 : leaf.snow * .95;
}
function shade(x, z, dist, out, at) {   // writes 5 colours, returns how well snow settles
  const g = ground(x, z, 12), t = trees(x, z, g);
  if (t.h > 0 && normal((a, b) => ground(a, b, 5), x, z, .03, tmp)[1] < .57) t.h = 0;
  const th = t.h, id = t.id, top = t.top, y = g + th;
  normal((a, b) => ground(a, b, 12), x, z, .001 + .0008 * dist, n);
  normal((a, b) => ground(a, b, 7), x, z, .05, broad);
  const around = (ground(x + .07, z + .07, 6) + ground(x - .07, z - .07, 6) + ground(x + .07, z - .07, 6) + ground(x - .07, z + .07, 6)) / 4;
  falls = 0;
  let ao = (.55 + .45 * n[1]) * mix(.6, 1, smooth(-.045, .02, g - around)), glow = 0, snow;
  if (th > .0008) {
    const e = .0006 + .0002 * dist;
    normal(canopy, x, z, e, tmp);
    const m = [0, 1, 2].map(i => mix(tmp[i], broad[i], .4)), l = Math.hypot(...m);
    for (let i = 0; i < 3; i++) n[i] = m[i] / l;
    const round = id < 0, v = id * id, k = .55 + .9 * noise(x * 420 + y * 900, z * 420 - y * 1300);
    leafColour(round, round ? -id < .26 : id > .985, .5 * v + .5 * stand(x, z), k);
    ao = mix(.22, 1, top) * (.7 + .3 * broad[1]); glow = .22 * top; snow = .8 * smooth(.1, .75, top);
  } else {
    const steep = smooth(.62, .35, n[1]) * smooth(7, 4.5, z);
    if (steep > 0) {   // cracks and ledges, mapped along the face
      const f = (a, b) => ridged(a * 17, b * 11, 5) + .5 * fbm(a * 60, b * 34, 3), e = .0012, c = f(x, y);
      n[0] += steep * .012 * (f(x - e, y) - f(x + e, y)) / e; n[1] += steep * .010 * (f(x, y - e) - f(x, y + e)) / e;
      const l = Math.hypot(...n); for (let i = 0; i < 3; i++) n[i] /= l;
      ao *= mix(1, .45 + .75 * smooth(.25, .75, c), steep);
    }
    const grain = steep > .5 ? fbm(x * 30, y * 22, 6) : fbm(x * 22, z * 22, 6), strata = noise(y * 26 + 4 * noise(x * 3, z * 3), 2), k = mix(.75, 1.12, noise(x * 4, z * 4));
    const r = clamp(.3 * strata + .9 * grain - .12);
    alb[0] = mix(.105, .21, r) * k; alb[1] = mix(.098, .19, r) * k; alb[2] = mix(.095, .17, r) * k;
    const q = fbm(x * 9, z * 9, 5);
    lerpTo([mix(.055, .12, q), mix(.075, .11, q), mix(.022, .04, q)], smooth(.72, .88, n[1]) * smooth(1.35, .8, y + .25 * grain));
    if (g < .008 && z < 4) lerpTo([.085, .078, .066], smooth(.008, .002, g));
    const line = 1.02 + .5 * (fbm(x * 1.6, z * 1.6, 5) - .5);
    lerpTo([.80, .84, .90], smooth(line - .12, line + .22, y) * smooth(.46, .64, n[1] + .30 * (grain - .5) + .20 * smooth(1.3, 2.1, y)));
    snow = smooth(.55, .8, n[1] + .15 * (grain - .5));
    if (z < NEAR_TREES && g > .004) {   // shade under the trees
      const d = density(x, z, g); ao *= 1 - .5 * d;
      lerpTo([.030, .034, .016], .6 * d * smooth(.55, .8, n[1]));
    }
    falls = fallsAt(x, z);
    if (falls > 0) {
      lerpTo([.74, .82, .87], falls); ao = mix(ao, .95, falls); snow *= 1 - falls;
      n[0] *= 1 - .8 * falls; n[1] = mix(n[1], .62, falls); n[2] = mix(n[2], -.76, falls);
    }
  }
  for (let m = 0; m < 5; m++) {
    const L = LIGHTS[m], d = n[0] * L.dir[0] + n[1] * L.dir[1] + n[2] * L.dir[2];
    const dif = Math.max(0, d) + glow, sh = m === 4 ? 1 : dif > 0 ? shadow(x + n[0] * .002, y + n[1] * .002, z + n[2] * .002, L.dir, dist) : 0;
    for (let i = 0; i < 3; i++) {
      const c = alb[i] * (L.sun[i] * dif * sh + L.sky[i] * ao * (.6 + .4 * n[1]) + L.bounce[i] * ao * clamp(.5 - .5 * d));
      tone(m, i, c, out, at);
    }
  }
  return snow;
}

/* ---------- One screen column at a time: scan outward, keep what rises above everything nearer ---------- */
const STEP = 1.0007, COUNT = Math.ceil(Math.log(FAR / NEAR) / Math.log(STEP));
const zs = Float64Array.from({ length: COUNT }, (_, i) => NEAR * STEP ** i);
let forest = null, bins = null;
function treesAt(u) {   // trees whose crown can touch this screen column, nearest first
  if (!forest) {
    forest = plant(); bins = Array.from({ length: 256 }, () => []);
    for (const t of forest) {
      const a = (t.x - t.R * 1.4) / t.z / SPAN_X + .5, b = (t.x + t.R * 1.4) / t.z / SPAN_X + .5;
      for (let i = Math.max(0, Math.floor(a * 256)); i <= Math.min(255, Math.floor(b * 256)); i++) bins[i].push(t);
    }
  }
  return bins[Math.min(255, Math.floor(u * 256))];
}
function column(u, H, rgb, masks, fall) {
  const kx = (u - .5) * SPAN_X, hs = new Float64Array(COUNT), hit = new Float64Array(H).fill(-1);
  const near = treesAt(u).filter(t => Math.abs(kx * t.z - t.x) < t.R * 1.4);
  let next = 0, before = -9;   // lowest pixel still open, and the slope of the sample before
  const slope = j => ((j + .5) / H - HORIZON) * SPAN_Y;
  // Exact spot between two samples, so steep rock and trees stay sharp
  const between = (i, sl, s0, s1) => s0 < sl && s1 > s0 ? zs[i - 1] + (zs[i] - zs[i - 1]) * (sl - s0) / (s1 - s0) : zs[i];
  for (let i = 0; i < COUNT && next < H; i++) {
    const z = zs[i], h = hs[i] = canopy(kx * z, z), s = (h - EYE) / z;
    if (h > 0) while (next < H && slope(next) <= s) {
      const sl = slope(next), zw = sl < 0 ? -EYE / sl : Infinity;
      hit[next++] = zw < z ? -zw : between(i, sl, before, s);   // negative: the ray met the lake first
    }
    before = s;
  }
  for (; next < H && slope(next) < 0; next++) hit[next] = -Math.min(FAR, -EYE / slope(next));
  for (let j = 0; j < H; j++) {
    let z = hit[j], dist = z, water = 0, eye = EYE, from = 0, s = slope(j);
    if (z < 0 && s < 0) {   // follow the reflected ray, which starts from a mirrored eye below the lake
      water = 1; const zw = from = -hit[j]; s = -s; eye = -EYE; dist = zw; z = -1;
      for (let i = Math.max(1, Math.ceil(Math.log(zw / NEAR) / Math.log(STEP)) + 2); i < COUNT; i++)
        if (hs[i] > 0 && (hs[i] + EYE) / zs[i] >= s) { z = dist = between(i, s, (hs[i - 1] + EYE) / zs[i - 1], (hs[i] + EYE) / zs[i]); break; }
    }
    let picked = null, ly = 0;
    for (const t of near) {
      if (z > 0 && t.z >= z) break;
      if (t.z <= from) continue;
      if (water === 0 && hit[j] < 0 && s < 0 && t.z > -hit[j]) break;
      ly = eye + s * t.z - t.y;
      if (ly >= 0 && ly <= t.H && silhouette(t, kx * t.z - t.x, ly, smooth(4.5, 2.2, t.z))) { picked = t; break; }
    }
    let snow = 0; falls = 0;
    if (picked) { snow = shadeTree(picked, ly, rgb, j * 15); dist = picked.z; } else if (z > 0) snow = shade(kx * z, z, dist, rgb, j * 15);
    const o = j * 4;
    masks[o] = picked || z > 0 ? 255 : 0; masks[o + 1] = 255 * water; masks[o + 2] = 255 * clamp(dist / 16); masks[o + 3] = 255 * snow;
    fall[j] = 255 * falls;
  }
}

if (isMainThread) {
  const [out, w = '1200', threads = '10'] = process.argv.slice(2), W = +w, H = Math.round(W / 2.4), start = Date.now();
  const rgb = Array.from({ length: 5 }, () => Buffer.alloc(W * H * 3)), masks = Buffer.alloc(W * H * 4), fall = Buffer.alloc(W * H);
  let sent = 0, done = 0;
  for (let k = 0; k < +threads; k++) {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { W, H } });
    const more = () => sent < W ? worker.postMessage(sent++) : worker.postMessage(-1);
    worker.on('message', ({ x, c, m, f }) => {
      for (let j = 0; j < H; j++) {
        const o = (H - 1 - j) * W + x;
        for (let l = 0; l < 5; l++) for (let i = 0; i < 3; i++) rgb[l][o * 3 + i] = c[j * 15 + l * 3 + i];
        for (let i = 0; i < 4; i++) masks[o * 4 + i] = m[j * 4 + i];
        fall[o] = f[j];
      }
      if (++done === W) {
        fs.mkdirSync(out, { recursive: true });
        rgb.forEach((b, l) => fs.writeFileSync(path.join(out, `${l}.rgb`), b));
        fs.writeFileSync(path.join(out, 'masks.rgba'), masks);
        fs.writeFileSync(path.join(out, 'falls.gray'), fall);
        console.log(`${W} x ${H} in ${Math.round((Date.now() - start) / 1000)} s`);
      }
      more();
    });
    worker.on('error', e => { console.error(e); process.exit(1); });
    more();
  }
} else {
  const { W, H } = workerData;
  parentPort.on('message', x => {
    if (x < 0) return parentPort.close();
    const c = new Uint8ClampedArray(H * 15), m = new Uint8ClampedArray(H * 4), f = new Uint8ClampedArray(H);
    column((x + .5) / W, H, c, m, f);
    parentPort.postMessage({ x, c, m, f });
  });
}
