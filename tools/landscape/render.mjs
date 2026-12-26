// Renders the mountains, pine forest and lake used behind the hero.
// Runs offline on the CPU, with no dependencies. The site only loads the finished images.
//
//   node render.mjs <output folder> [width] [threads]
//
// Writes raw files: 0..4.rgb (dawn, day, sunset, moonlight, overcast) and masks.rgba
// (land, water, distance, where snow settles). pack.py turns them into web images.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const EYE = .032, HORIZON = .28, SPAN_X = 1.2, SPAN_Y = .5;   // units are roughly kilometres
const NEAR = .13, FAR = 25, TREE = .052, CELL = .0175;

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
function ground(x, z, n) {
  const shore = 2.25 + 1.1 * (noise(x * 1.1, 3) - .5) + .3 * noise(x * 3.7, 9), inland = z - shore;
  let h;
  if (inland > -.1) {
    const env = hill(x, z, 1.35, 9.6, 2.35, 2.3) + hill(x, z, -1.7, 11, 1.35, 1.9) + hill(x, z, -5.4, 10.5, 1.95, 2.3)
      + hill(x, z, 6.6, 12.5, 1.9, 2.5) + .9 * smooth(13, 20, z);
    const wx = x + .35 * noise(x * .8, z * .8), wz = z + .35 * noise(x * .8 + 7, z * .8 + 7);
    h = env < .004 ? 0 : env * (.12 + .51 * eroded(wx * .62 + 4.3, wz * .62 + 4.3, n) + .87 * ridged(wx * .42 + 1.7, wz * .42 + 1.7, n));
    h += smooth(.1, 3.2, inland) * (.80 * ridged(wx * .55 + 9.2, wz * .55 + 3.1, n) * smooth(9, 5, z) + .3 * fbm(x * .9 + 2, z * .9 + 2, n));
    h *= smooth(-.1, 2.6, inland);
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

/* ---------- Pines: tiered cones on a jittered grid ---------- */
const tree = { h: 0, id: 0, top: 0 };
function trees(x, z, g, detail) {
  tree.h = 0;
  if (g < .0025 || g > 1.12) return tree;
  const bx = Math.floor(x / CELL), bz = Math.floor(z / CELL), thin = smooth(1.1, .55, g + .35 * (noise(x * 3, z * 3) - .5));
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const qx = bx + i, qz = bz + j, r = hash(qx, qz), cx = (qx + .1 + .8 * r) * CELL, cz = (qz + .1 + .8 * hash(qx + 211, qz)) * CELL;
    const H = TREE * (.45 + .55 * hash(qx + 91, qz)), R = H * .21, dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz);
    if (l > R * 1.25 || hash(qx + 57, qz) > thin * (.35 + .75 * smooth(.3, .55, noise(cx * 5, cz * 5)))) continue;
    const k = 1 - l / (R * (1 + (detail ? .22 * detail * Math.sin(Math.atan2(dz, dx) * 7 + r * 20) : 0)));
    if (k <= 0) continue;
    const tier = Math.floor(k * 9) / 9, h = H * mix(k, tier + Math.pow(k * 9 % 1, 2.5) / 9, .4 * detail);
    if (h > tree.h) { tree.h = h; tree.id = hash(qx + 13, qz); tree.top = h / H; }
  }
  return tree;
}
const tmp = [0, 0, 0], detailAt = z => smooth(5, 1.5, z);
function canopy(x, z, dist) {   // ground plus trees
  const g = ground(x, z, 9), t = trees(x, z, g, detailAt(dist));
  if (t.h > 0 && normal((a, b) => ground(a, b, 5), x, z, .03, tmp)[1] < .57) t.h = 0;
  return g + t.h;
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
    const gap = py - (s < .1 ? canopy(px, pz, 9) : ground(px, pz, 6));
    r = Math.min(r, 14 * gap / s + .02);
    if (r < .02) return 0;
    s += clamp(gap * .6, .004 + .012 * s, .4);
  }
  return smooth(0, 1, r);
}

const n = [0, 0, 0], broad = [0, 0, 0], alb = [0, 0, 0];
const lerpTo = (c, t) => { for (let i = 0; i < 3; i++) alb[i] = mix(alb[i], c[i], t); };
function shade(x, z, dist, out, at) {   // writes 5 colours, returns how well snow settles
  const g = ground(x, z, 12), t = trees(x, z, g, detailAt(dist));
  if (t.h > 0 && normal((a, b) => ground(a, b, 5), x, z, .03, tmp)[1] < .57) t.h = 0;
  const th = t.h, id = t.id, top = t.top, y = g + th;
  normal((a, b) => ground(a, b, 12), x, z, .001 + .0008 * dist, n);
  normal((a, b) => ground(a, b, 7), x, z, .05, broad);
  const around = (ground(x + .07, z + .07, 6) + ground(x - .07, z - .07, 6) + ground(x + .07, z - .07, 6) + ground(x - .07, z + .07, 6)) / 4;
  let ao = (.55 + .45 * n[1]) * mix(.6, 1, smooth(-.045, .02, g - around)), glow = 0, snow;
  if (th > .0008) {
    const e = .0006 + .0002 * dist;
    normal((a, b) => canopy(a, b, dist), x, z, e, tmp);
    const m = [0, 1, 2].map(i => mix(tmp[i], broad[i], .4)), l = Math.hypot(...m);
    for (let i = 0; i < 3; i++) n[i] = m[i] / l;
    const v = id * id, k = .55 + .9 * noise(x * 420 + y * 900, z * 420 - y * 1300);
    const stand = noise(x * 2.3, z * 2.3);   // patches of older, darker forest
    alb[0] = mix(.016, .044, v * .5 + stand * .5) * k; alb[1] = mix(.030, .060, v * .5 + stand * .5) * k; alb[2] = mix(.022, .028, v) * k;
    if (id > .975) { alb[0] = .15 * k; alb[1] = .11 * k; alb[2] = .025 * k; }   // a few golden larches
    ao = mix(.22, 1, top) * (.7 + .3 * broad[1]); glow = .22 * top; snow = .8 * smooth(.1, .75, top);
  } else {
    const grain = fbm(x * 22, z * 22, 6), strata = noise(y * 26 + 4 * noise(x * 3, z * 3), 2), k = mix(.75, 1.12, noise(x * 4, z * 4));
    const r = clamp(.3 * strata + .9 * grain - .12);
    alb[0] = mix(.105, .21, r) * k; alb[1] = mix(.098, .19, r) * k; alb[2] = mix(.095, .17, r) * k;
    const q = fbm(x * 9, z * 9, 5);
    lerpTo([mix(.055, .12, q), mix(.075, .11, q), mix(.022, .04, q)], smooth(.72, .88, n[1]) * smooth(1.35, .8, y + .25 * grain));
    if (g < .008 && z < 4) lerpTo([.085, .078, .066], smooth(.008, .002, g));
    const line = 1.02 + .5 * (fbm(x * 1.6, z * 1.6, 5) - .5);
    lerpTo([.80, .84, .90], smooth(line - .12, line + .22, y) * smooth(.46, .64, n[1] + .30 * (grain - .5) + .20 * smooth(1.3, 2.1, y)));
    snow = smooth(.55, .8, n[1] + .15 * (grain - .5));
  }
  for (let m = 0; m < 5; m++) {
    const L = LIGHTS[m], d = n[0] * L.dir[0] + n[1] * L.dir[1] + n[2] * L.dir[2];
    const dif = Math.max(0, d) + glow, sh = m === 4 ? 1 : dif > 0 ? shadow(x + n[0] * .002, y + n[1] * .002, z + n[2] * .002, L.dir, dist) : 0;
    for (let i = 0; i < 3; i++) {
      const c = alb[i] * (L.sun[i] * dif * sh + L.sky[i] * ao * (.6 + .4 * n[1]) + L.bounce[i] * ao * clamp(.5 - .5 * d));
      const f = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
      out[at + m * 3 + i] = 255 * Math.pow(clamp(f), 1 / 2.2);
    }
  }
  return snow;
}

/* ---------- One screen column at a time: scan outward, keep what rises above everything nearer ---------- */
const STEP = 1.0007, COUNT = Math.ceil(Math.log(FAR / NEAR) / Math.log(STEP));
const zs = Float64Array.from({ length: COUNT }, (_, i) => NEAR * STEP ** i);
function column(u, H, rgb, masks) {
  const kx = (u - .5) * SPAN_X, hs = new Float64Array(COUNT), hit = new Float64Array(H).fill(-1);
  let next = 0;   // lowest pixel still open
  const slope = j => ((j + .5) / H - HORIZON) * SPAN_Y;
  for (let i = 0; i < COUNT && next < H; i++) {
    const z = zs[i], h = hs[i] = canopy(kx * z, z, z);
    if (h <= 0) continue;
    const s = (h - EYE) / z;
    while (next < H && slope(next) <= s) {
      const sl = slope(next), zw = sl < 0 ? -EYE / sl : Infinity;
      if (zw < z) { hit[next++] = -zw; continue; }   // the ray met the lake first
      hit[next++] = z;
    }
  }
  for (; next < H && slope(next) < 0; next++) hit[next] = -Math.min(FAR, -EYE / slope(next));
  for (let j = 0; j < H; j++) {
    let z = hit[j], dist = z, water = 0;
    if (z < 0 && slope(j) < 0) {   // follow the reflected ray, which starts from a mirrored eye below the lake
      water = 1; const zw = -hit[j], s = -slope(j); dist = zw; z = -1;
      for (let i = Math.max(0, Math.ceil(Math.log(zw / NEAR) / Math.log(STEP)) + 2); i < COUNT; i++)
        if (hs[i] > 0 && (hs[i] + EYE) / zs[i] >= s) { z = dist = zs[i]; break; }
    }
    const land = z > 0 ? 1 : 0, snow = land ? shade(kx * z, z, dist, rgb, j * 15) : 0, o = j * 4;
    masks[o] = 255 * land; masks[o + 1] = 255 * water; masks[o + 2] = 255 * clamp(dist / 16); masks[o + 3] = 255 * snow;
  }
}

if (isMainThread) {
  const [out, w = '1200', threads = '10'] = process.argv.slice(2), W = +w, H = Math.round(W / 2.4), start = Date.now();
  const rgb = Array.from({ length: 5 }, () => Buffer.alloc(W * H * 3)), masks = Buffer.alloc(W * H * 4);
  let sent = 0, done = 0;
  for (let k = 0; k < +threads; k++) {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { W, H } });
    const more = () => sent < W ? worker.postMessage(sent++) : worker.postMessage(-1);
    worker.on('message', ({ x, c, m }) => {
      for (let j = 0; j < H; j++) {
        const o = (H - 1 - j) * W + x;
        for (let l = 0; l < 5; l++) for (let i = 0; i < 3; i++) rgb[l][o * 3 + i] = c[j * 15 + l * 3 + i];
        for (let i = 0; i < 4; i++) masks[o * 4 + i] = m[j * 4 + i];
      }
      if (++done === W) {
        fs.mkdirSync(out, { recursive: true });
        rgb.forEach((b, l) => fs.writeFileSync(path.join(out, `${l}.rgb`), b));
        fs.writeFileSync(path.join(out, 'masks.rgba'), masks);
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
    const c = new Uint8ClampedArray(H * 15), m = new Uint8ClampedArray(H * 4);
    column((x + .5) / W, H, c, m);
    parentPort.postMessage({ x, c, m });
  });
}
