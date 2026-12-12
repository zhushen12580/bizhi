/** 海洋场景只往字符格里写，由 GridRenderer 统一绘制。 */
import { clamp, hash3, smoothstep } from "./sim/math";
import type { World } from "./sim/world";
import { code, type Grid } from "./grid";
import { CELL_H, CELL_W, type Creatures } from "./creatures";

type RGB = [number, number, number];

const STEPS = 128;

export function ramp(stops: RGB[]) {
  return Int32Array.from({ length: STEPS }, (_, i) => {
    const p = (i / (STEPS - 1)) * (stops.length - 1);
    const a = Math.min(Math.floor(p), stops.length - 2);
    const k = p - a;
    const mix = (j: number) => Math.round(stops[a][j] + (stops[a + 1][j] - stops[a][j]) * k);
    return (mix(0) << 16) | (mix(1) << 8) | mix(2);
  });
}
export const at = (r: Int32Array, v: number) => r[Math.round(clamp(v, 0, 1) * (STEPS - 1))];

const UNDER = ramp([[4, 24, 52], [4, 89, 123], [10, 164, 191], [80, 234, 225], [245, 255, 248]]);
const ABOVE = ramp([[5, 18, 48], [20, 51, 128], [0, 153, 202], [37, 252, 239], [199, 252, 255]]);
const WATER = ramp([[10, 19, 50], [47, 76, 145], [75, 156, 194], [168, 236, 246]]);
const GLINT = ramp([[75, 56, 115], [244, 136, 113], [255, 219, 146], [255, 253, 223]]);
const SKY = ramp([[16, 24, 64], [136, 159, 236], [252, 247, 255]]);
const AURORA = ramp([[19, 29, 76], [101, 72, 186], [23, 151, 178], [36, 231, 187], [195, 255, 228]]);
const SAND = ramp([[12, 22, 56], [61, 62, 100], [183, 141, 136]]);
const WEED = ramp([[11, 40, 63], [16, 125, 119], [92, 216, 153]]);
const CORAL = ramp([[65, 26, 89], [178, 54, 115], [255, 128, 106], [255, 214, 153]]);

const WAVE = Uint8Array.from(" .,:-~=+*oO#@", code);
const SWELL = Uint8Array.from(" .:-~=+*#%", code);
const CURTAIN = Uint8Array.from(" .':;!i|+xX#", code);
const ROCK = Uint8Array.from(" .:;=o*%#", code);
const pick = (glyphs: Uint8Array, v: number) => glyphs[clamp(Math.floor(v * glyphs.length), 1, glyphs.length - 1)];

const DOT = code(".");
const TILDE = code("~");
const CARET = code("^");
const DASH = code("-");
const APOSTROPHE = code("'");
const STAR = code("*");
const HASH = code("#");
const PLUS = code("+");
const SMALL_O = code("o");

// 珊瑚沿固定的分枝长出，随水流轻摇。
function coral(g: Grid, x: number, y: number, length: number, angle: number, level: number, seed: number, t: number) {
  const dx = Math.sin(angle) * CELL_H / CELL_W, dy = -Math.cos(angle);
  const glyph = code(dx < -0.45 ? "\\" : dx > 0.45 ? "/" : "|");
  for (let n = 0; n < length; n += 0.55) {
    g.put(Math.round(x + dx * n), Math.round(y + dy * n), glyph, at(CORAL, 0.73 - level * 0.17 + 0.14 * n / length));
  }
  x += dx * length;
  y += dy * length;
  if (!level) {
    g.put(Math.round(x), Math.round(y), seed % 2 ? STAR : SMALL_O, at(CORAL, 0.78 + 0.2 * Math.sin(t + seed)));
    return;
  }
  for (const dir of [-1, 1]) {
    const k = hash3(level, seed, dir);
    coral(g, x, y, length * (0.52 + 0.34 * k), angle * 0.76 + dir * (0.25 + 0.68 * k), level - 1, seed * 2 + dir, t);
  }
}

export function side(g: Grid, t: number, life: Creatures) {
  const { cols, rows } = g;
  const bed = rows - 3;
  for (let c = 0; c < cols; c++) {
    const u = c / cols;
    const floor = rows * (0.94 - 0.08 * Math.cos(u * 6.28) + 0.028 * Math.sin(u * 35) + 0.012 * Math.sin(u * 88));
    const wave = Math.sin(u * 25 + t) + Math.sin(u * 55 - t * 1.4) * 0.6;
    for (let r = 0; r < rows; r++) {
      const i = r * cols + c;
      const v = r / rows;
      const h = hash3(c, r, 3);
      const x = u + v * (0.35 - 0.22 * u);
      const stripe = Math.sin(x * 47 - t * 0.22) + 0.65 * Math.sin(x * 92 + t * 0.38) + 0.36 * Math.sin(x * 185 + t * 0.54);
      const rays = (0.4 + 0.26 * stripe) ** 2 * (0.62 + 0.38 * Math.cos(13 * x + 0.25 * t));
      const light = (0.21 + 0.75 * rays) * (1 - v) ** 1.8;
      g.light(i, 0, 6 + light * 86, 12 + light * 103);
      if (r >= floor - h * 2) {
        const shade = (0.4 + 0.6 * h) * Math.exp(-0.23 * (r - floor));
        g.put(c, r, pick(ROCK, shade), at(SAND, shade));
        continue;
      }
      const surface = Math.exp(-v * 24) * (0.65 + 0.5 * Math.sin(3 * r + wave * 2 + 0.9 * t));
      const value = light * (0.22 + h * 0.52) + surface + life.energy[i] * 0.85;
      g.put(c, r, pick(WAVE, value), at(UNDER, 0.038 + value * 1.22));
    }
  }
  for (let i = 0; i < cols / 2; i++) {
    const x0 = hash3(i, 3, 1) * cols;
    const size = (0.09 + 0.24 * Math.cos(x0 / cols * Math.PI) ** 4) * hash3(i, 7, 1);
    const length = 2 + Math.floor(size * rows);
    for (let s = 0; s < length; s++) {
      const k = s / length;
      const x = x0 + Math.sin(t * 0.74 + x0 * 0.12 + s * 0.37) * s * 0.19;
      const ch = code(k > 0.9 ? "'" : s % 2 ? ")" : "(");
      g.put(Math.round(x), rows - s - 1, ch, at(WEED, (0.15 + k * 0.73) * (0.4 + 0.6 * hash3(i, 2, 2))));
    }
  }
  for (const u of [0.065, 0.13, 0.29, 0.74, 0.87, 0.96]) {
    const seed = Math.round(u * 100);
    const length = rows * (0.024 + 0.061 * Math.cos(u * Math.PI) ** 4) * (0.6 + hash3(seed, 2, 3) * 0.54);
    coral(g, u * cols, rows - 2, length, 0.16 * Math.sin(t * 0.55 + seed), 3, seed, t);
  }
  const bubbles = Math.round(cols / 6);
  for (let i = 0; i < bubbles; i++) {
    const rise = 1.5 + hash3(i, 1, 2) * 3;
    const row = bed - (((t * rise + hash3(i, 2, 2) * bed) % bed) | 0);
    const col = Math.round(hash3(i, 5, 2) * cols + Math.sin(t + i) * 1.5);
    if (col >= 0 && col < cols && !life.occupied(row * cols + col)) g.put(col, row, row % 3 ? SMALL_O : DOT, at(UNDER, 0.8));
  }
}

export function above(g: Grid, t: number, life: Creatures) {
  const { cols, rows } = g;
  const energy = life.energy;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      // 用缓慢漂移的坐标扭曲和大尺度起伏打散规律，避免波峰排成格子。
      const warpX = Math.sin(r * 0.083 + t * 0.11) * 3.1 + Math.sin(c * 0.021 - t * 0.07) * 4.3;
      const warpY = Math.sin(c * 0.057 - t * 0.09) * 2.7 + Math.sin(r * 0.031 + t * 0.05) * 3.7;
      const X = c * 0.5 + warpX, Y = r + warpY;
      const w =
        Math.sin(X * 0.47 + Y * 0.23 + t * 0.9) +
        0.7 * Math.sin(X * 0.83 - Y * 0.41 - t * 0.7) +
        0.5 * Math.sin(X * 0.29 + Y * 0.97 + t * 1.3) +
        0.35 * Math.sin(X * 1.61 + Y * 1.27 - t * 1.6);
      // 海流在深浅水交界处形成弯曲的亮带，尾迹会沿波峰亮起来。
      const channel = Math.sin(X * 0.059 + Y * 0.074 + t * 0.06) + 0.66 * Math.sin(Y * 0.127 - X * 0.041 - t * 0.08);
      const n = Math.max(0, (w + 2.55) / 5.1);
      const current = Math.exp(-3.2 * (channel + w * 0.11) ** 2);
      const crest = Math.exp(-11 * (channel - 0.38 + w * 0.13) ** 2);
      const v = (0.18 + current * 0.63) * n ** 1.85 + 0.2 * crest + energy[i] * 1.15;
      const light = n * (0.16 + current * 0.84);
      g.light(i, 1 + 5 * n, 2 + 54 * light, 12 + 58 * light + 12 * crest);
      g.put(c, r, pick(WAVE, v), at(ABOVE, v * 1.12));
    }
  }
}

const HORIZON = 0.5;
const farScale = (p: number) => 1 + 0.18 * p;

/** 把水面当成一张平面：屏幕坐标（世界单位）转成模拟世界坐标，水平线以上返回 null。 */
export function surfaceToWorld(x: number, y: number, W: number, H: number) {
  const h = H * HORIZON;
  if (y <= h) return null;
  const p = (y - h) / (H - h);
  return { x: W / 2 + (x - W / 2) / farScale(p), y: H * Math.pow(p, 1.4) };
}

function worldToSurface(x: number, y: number, W: number, H: number) {
  const h = H * HORIZON;
  const p = Math.pow(clamp(y / H, 0, 1), 1 / 1.4);
  return { p, x: W / 2 + (x - W / 2) * farScale(p), y: h + p * (H - h) };
}

/** 背鳍：前缘外凸、后缘内凹、鳍尖向后掠。 */
function fin(g: Grid, cx: number, baseRow: number, size: number, span: number, dir: number, t: number) {
  const rear = cx - dir * Math.round(span / 2);
  for (let i = 0; i < size; i++) {
    const row = baseRow - i;
    const k = size > 1 ? i / (size - 1) : 1;
    const lead = span * (1 - Math.pow(k, 1.6)) - span * 0.12 * k;
    const trail = span * 0.16 * Math.sin(k * Math.PI) - span * 0.12 * k;
    const width = Math.max(1, Math.round(lead - trail));
    const from = rear + dir * Math.round(trail);
    for (let j = 0; j < width; j++) {
      const rim = j === width - 1 || i === size - 1;
      const key = hash3(i, j, 2);
      g.put(from + dir * j, row, rim ? HASH : key > 0.5 ? STAR : PLUS,
        at(SKY, rim ? 0.92 : 0.28 + 0.36 * k + 0.07 * Math.sin(t + key * 5)));
    }
  }
}

let shadow = new Uint8Array(0);

const STAR_SECONDS = 1.35;
const STAR_TAIL = 26;
const stars: { col: number; row: number; born: number }[] = [];

/** 连续点击可以同时划出几道流星。 */
export function shootStar(col: number, row: number, t: number) {
  if (stars.length === 5) stars.shift();
  stars.push({ col, row, born: t });
}

function paintStar(g: Grid, t: number, hRow: number) {
  for (const star of stars) {
    const age = (t - star.born) / STAR_SECONDS;
    if (age < 0 || age >= 1) continue;
    const fade = 1 - smoothstep(0.55, 1, age);
    const dir = star.col < g.cols / 2 ? 1 : -1;
    const fall = Math.max(0, hRow - star.row - 1);
    const travel = Math.round(age * Math.min(g.cols * 0.49, 106));
    for (let k = 0; k <= Math.min(STAR_TAIL, travel); k++) {
      const d = travel - k;
      const c = star.col + dir * d;
      const r = star.row + Math.round(Math.min(d * 0.3, fall * d / (d + 15)));
      const light = fade * (1 - k / (STAR_TAIL + 1));
      g.put(c, r, k === 0 ? STAR : k < 4 ? HASH : k < 11 ? PLUS : DASH, at(k < 5 ? GLINT : SKY, light));
      if (k < 3 || k % 4 === 0) {
        g.put(c, r - 1, k === 0 ? PLUS : DOT, at(GLINT, light * 0.94));
        if (r + 1 < hRow) g.put(c, r + 1, k === 0 ? PLUS : DOT, at(SKY, light * 0.9));
      }
    }
  }
}

export function horizon(g: Grid, t: number, life: Creatures, world: World) {
  const { cols, rows } = g;
  const W = cols * CELL_W, H = rows * CELL_H;
  const energy = life.energy;
  const hRow = Math.round(rows * HORIZON);
  const mx = Math.round(cols * 0.71), my = hRow * 0.45, mr = Math.min(hRow * 0.32, cols * 0.14);
  for (let c = 0; c < cols; c++) {
    const u = c / cols;
    const ridge = 0.5 + 0.21 * Math.sin(u * 8.6 + t * 0.17) + 0.075 * Math.sin(19 * u - t * 0.14);
    const fold = Math.sin(116 * u + t * 0.67 + 4 * Math.sin(25 * u + t * 0.21));
    const edge = ridge + 0.022 * fold;
    const rays = (0.78 + 0.18 * fold + 0.08 * Math.sin(230 * u - t * 0.4)) * (1 - smoothstep(0.38, 0.72, u));
    const rock = 0.48 + 0.22 * Math.sin(u * 24) + 0.15 * Math.sin(u * 69) + 0.08 * Math.sin(u * 138);
    const island = 1 - rock * (0.48 * (1 - smoothstep(0, 0.38, u)) + 0.24 * smoothstep(0.78, 1, u));
    for (let r = 0; r < hRow; r++) {
      const v = r / hRow;
      const noise = hash3(c, r, 9);
      const x = (c - mx) * CELL_W / CELL_H / mr, y = (r - my) / mr;
      const d = Math.sqrt(x * x + y * y);
      const halo = Math.exp(-0.8 * d * d);
      const dusk = v ** 5 * (1 - 0.62 * u);
      const aurora = rays * Math.exp(-Math.abs(v - edge) * (v > edge ? 30 : 4.7));
      const i = r * cols + c;
      if (v > island - noise * 0.022) {
        const rim = Math.max(0, 1 - (v - island) * 9);
        g.light(i, 4 * rim, 6 * rim, 12 + 21 * rim);
        g.put(c, r, pick(ROCK, rim * noise), at(SKY, 0.24 * rim));
        continue;
      }
      g.light(i, 3 + 111 * halo + 45 * dusk, 2 + 68 * halo + 19 * dusk + 68 * aurora, 14 + v * 22 + 45 * halo + 51 * aurora);
      if (d < 1) {
        const relief = Math.sin(9 * x + Math.sin(y * 7)) + Math.cos(14 * y - x * 7) + 0.45 * Math.sin(21 * x - y * 9);
        const light = 0.84 - x * 0.14 - y * 0.15 + 0.08 * noise - Math.max(0, relief) * 0.095;
        g.put(c, r, pick(ROCK, light), at(GLINT, light + 0.12));
      } else if (hash3(c, r, 5) > 0.962) {
        g.put(c, r, noise > 0.94 ? STAR : noise > 0.8 ? PLUS : DOT, at(SKY, 0.33 + 0.64 * Math.abs(Math.sin(t * 0.8 + c * r))));
      } else if (aurora > 0.066) {
        const value = aurora * (0.72 + 0.38 * noise);
        g.put(c, r, pick(CURTAIN, value), at(AURORA, value));
      } else if (d < 1.25) {
        g.put(c, r, DOT, at(GLINT, 0.65 - 2.4 * (d - 1)));
      }
    }
  }

  paintStar(g, t, hRow);

  // 水下的鲨鱼身影：沿脊柱留出暗区，让背鳍下面看得出一整条鱼。
  if (shadow.length !== cols * rows) shadow = new Uint8Array(cols * rows);
  else shadow.fill(0);
  for (const sh of world.sharks) {
    for (let k = 0; k < 20; k++) {
      const s = worldToSurface(sh.nodes[k * 2], sh.nodes[k * 2 + 1], W, H);
      const body = sh.length * 0.09 * Math.sin(Math.PI * Math.min(1, (k + 2) / 16)) * s.p;
      const rad = Math.round(body / CELL_H);
      const col = Math.floor(s.x / CELL_W), row = Math.floor(s.y / CELL_H);
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad * 2; dc <= rad * 2; dc++) {
          const c = col + dc, r = row + dr;
          if (c >= 0 && r >= hRow && c < cols && r < rows) shadow[r * cols + c] = 1;
        }
      }
    }
  }

  for (let r = hRow; r < rows; r++) {
    const p = (r - hRow) / (rows - hRow);
    const z = 1 / (p + 0.09);
    const py = (r + 0.5) * CELL_H;
    const spread = mr * (0.55 + p * 1.46);
    for (let c = 0; c < cols; c++) {
      if (shadow[r * cols + c]) continue;
      // 波峰沿水平方向拉长，并随透视在近处变宽。
      const near = c / (0.25 + p);
      const w =
        Math.sin(z * 2.6 + t * 1.1 + Math.sin(near * 0.045 + t * 0.2) * 1.6) +
        0.6 * Math.sin(z * 4.7 - t * 0.9 + Math.sin(near * 0.08 - t * 0.15) * 2) +
        0.45 * Math.sin(near * 0.21 + z * 1.3 + t * 0.7);
      const noise = hash3(c, r, 4);
      const wave = clamp(0.45 + 0.22 * w + 0.18 * (noise - 0.5), 0, 1);
      let v = wave ** 1.5 * (0.54 + 0.33 * p) + 0.12 * (1 - p);
      const on = surfaceToWorld((c + 0.5) * CELL_W, py, W, H);
      if (on) {
        const ec = Math.floor(on.x / CELL_W), er = Math.floor(on.y / CELL_H);
        if (ec >= 0 && er >= 0 && ec < cols && er < rows) v += energy[er * cols + ec] * 1.4;
      }
      const dist = (c - mx + spread * (0.28 * Math.sin(r * 4 + t * 1.6) + (noise - 0.5) * 0.52)) / spread;
      const gv = Math.exp(-2 * dist ** 2) * (0.26 + wave + 0.19 * Math.sin(noise * 6.28 + t * 2.4));
      const reflection = (0.5 + 0.5 * Math.sin(c / cols * 12 + 0.5 * t + wave * 2)) * (1 - p) * (1 - c / cols);
      g.light(r * cols + c, 5 + 61 * gv, 6 + 23 * gv + 31 * reflection, 17 + (1 - p) * 28);
      g.put(c, r, pick(SWELL, v + gv * 0.92), gv > 0.18 ? at(GLINT, gv + 0.08) : at(reflection > 0.32 ? AURORA : WATER, v * 1.16));
    }
  }

  for (const f of world.fish) {
    if (!f.alive) continue;
    const s = worldToSurface(f.x, f.y, W, H);
    if (s.p < 0.2) continue;
    const c = Math.floor(s.x / CELL_W), r = Math.floor(s.y / CELL_H);
    if (f.alarm > 0.3) g.put(c, r, f.alarm > 0.65 ? CARET : APOSTROPHE, at(WATER, 0.75 + f.alarm * 0.25));
    else g.put(c, r, DASH, at(WATER, 0.05));
  }

  const order = world.sharks
    .map((sh) => ({ sh, s: worldToSurface(sh.nodes[14], sh.nodes[15], W, H) }))
    .sort((a, b) => a.s.y - b.s.y);
  for (const { sh, s } of order) {
    const cos = Math.cos(sh.heading);
    const dir = cos >= 0 ? 1 : -1;
    const size = Math.round(2 + 5 * s.p * (sh.length / 430));
    const span = Math.max(1, Math.round(size * 1.7 * Math.max(0.35, Math.abs(cos))));
    const row = Math.floor(s.y / CELL_H), col = Math.floor(s.x / CELL_W);
    const tail = worldToSurface(sh.nodes[36], sh.nodes[37], W, H);
    const tailCol = Math.floor(tail.x / CELL_W), tailRow = Math.floor(tail.y / CELL_H);
    if (Math.abs(tailCol - col) > size * 2 || Math.abs(tailRow - row) > size * 1.5) {
      fin(g, tailCol, tailRow, Math.max(1, Math.round(size * 0.4)), Math.max(1, Math.round(span * 0.4)), dir, t);
    }
    fin(g, col, row, size, span, dir, t);
    for (let j = -span; j <= span; j++) g.put(col + j, row + 1, j % 2 ? TILDE : CARET, at(WATER, 0.95));
  }
}
