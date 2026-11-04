/** 三个视角的海。都只往字符格里写，由 GridRenderer 统一绘制。 */
import { hash3 } from "./sim/math";
import type { World } from "./sim/world";
import { code, type Grid } from "./grid";
import { CELL_H, CELL_W, type Creatures } from "./creatures";

type RGB = [number, number, number];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const STEPS = 24;

function ramp(stops: RGB[]) {
  return Int32Array.from({ length: STEPS }, (_, i) => {
    const p = (i / (STEPS - 1)) * (stops.length - 1);
    const a = Math.min(Math.floor(p), stops.length - 2);
    const k = p - a;
    const mix = (j: number) => Math.round(stops[a][j] + (stops[a + 1][j] - stops[a][j]) * k);
    return (mix(0) << 16) | (mix(1) << 8) | mix(2);
  });
}
const at = (r: Int32Array, v: number) => r[Math.round(clamp(v, 0, 1) * (STEPS - 1))];

const UNDER = ramp([[9, 34, 58], [16, 92, 122], [62, 170, 190], [176, 240, 245]]);
const ABOVE = ramp([[8, 34, 58], [14, 84, 112], [44, 150, 170], [170, 230, 236]]);
const WATER = ramp([[12, 44, 76], [26, 92, 132], [108, 178, 205], [205, 232, 240]]);
const GLINT = ramp([[60, 90, 110], [176, 165, 130], [250, 232, 186]]);
const SKY = ramp([[10, 16, 34], [120, 130, 165], [228, 234, 255]]);
const MOON = ramp([[40, 40, 44], [160, 150, 120], [248, 236, 200]]);
const SAND = ramp([[28, 32, 34], [78, 76, 62], [120, 112, 88]]);
const WEED = ramp([[14, 60, 48], [40, 130, 92], [90, 190, 130]]);

const WAVE = Uint8Array.from(" .,:-~=+*oO#@", code);
const SWELL = Uint8Array.from(" .-~=^", code);
const pick = (glyphs: Uint8Array, v: number) => glyphs[clamp(Math.floor(v * glyphs.length), 1, glyphs.length - 1)];

const DOT = code(".");
const COLON = code(":");
const UNDERLINE = code("_");
const TILDE = code("~");
const CARET = code("^");
const DASH = code("-");
const APOSTROPHE = code("'");
const STAR = code("*");
const HASH = code("#");
const PLUS = code("+");
const AT = code("@");
const BIG_O = code("O");
const SMALL_O = code("o");
const LEFT = code("(");
const RIGHT = code(")");

export function side(g: Grid, t: number, life: Creatures) {
  const { cols, rows } = g;
  const kx = 110 / cols, ky = 38 / rows;
  const bed = rows - 3;
  const energy = life.energy;
  for (let r = 0; r < rows; r++) {
    const fall = Math.pow(1 - r / rows, 1.3);
    const y = r * ky;
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (life.occupied(i)) continue;
      if (r >= bed) {
        const h = hash3(c, r, 3);
        g.put(c, r, h > 0.7 ? COLON : h > 0.35 ? DOT : UNDERLINE, at(SAND, h * 0.5 + (r - bed) * 0.2));
        continue;
      }
      const x = c * kx;
      const a = (x + y * 0.6) * 0.21 + Math.sin(t * 0.3) * 1.5 + Math.sin(x * 0.03 + t * 0.2) * 2;
      const b = (x + y * 0.9) * 0.11 - t * 0.25;
      const s = 0.5 + 0.5 * Math.sin(a);
      const ray = s * s * (0.5 + 0.5 * Math.sin(b));
      const v = fall * (0.12 + 0.62 * ray) + 0.09 + hash3(c, r, 1) * 0.035 + Math.max(0, energy[i] - 0.1) * 0.75;
      g.put(c, r, pick(WAVE, v), at(UNDER, v * 1.15));
    }
  }
  for (let c = 0; c < cols; c++) {
    const x = c * kx;
    const row = Math.sin(x * 0.18 + t * 1.4) + Math.sin(x * 0.07 - t * 0.9) > 0.6 ? 0 : 1;
    if (!life.occupied(row * cols + c)) g.put(c, row, TILDE, at(UNDER, 0.95));
  }
  const weeds = Math.round(cols / 11);
  for (let i = 0; i < weeds; i++) {
    const x0 = Math.round(((i + hash3(i, 3, 1) * 0.7) / weeds) * cols);
    const len = 5 + Math.floor(hash3(i, 7, 1) * rows * 0.22);
    for (let s = 0; s < len; s++) {
      const col = x0 + Math.round(Math.sin(t * 0.9 + i + s * 0.45) * s * 0.26);
      const row = bed - s;
      if (col >= 0 && col < cols && !life.occupied(row * cols + col)) g.put(col, row, s % 2 ? RIGHT : LEFT, at(WEED, 0.35 + (s / len) * 0.6));
    }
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
      if (life.occupied(i)) continue;
      // 用缓慢漂移的坐标扭曲和大尺度起伏打散规律，避免波峰排成格子。
      const warpX = Math.sin(r * 0.083 + t * 0.11) * 3.1 + Math.sin(c * 0.021 - t * 0.07) * 4.3;
      const warpY = Math.sin(c * 0.057 - t * 0.09) * 2.7 + Math.sin(r * 0.031 + t * 0.05) * 3.7;
      const X = c * 0.5 + warpX, Y = r + warpY;
      const w =
        Math.sin(X * 0.47 + Y * 0.23 + t * 0.9) +
        0.7 * Math.sin(X * 0.83 - Y * 0.41 - t * 0.7) +
        0.5 * Math.sin(X * 0.29 + Y * 0.97 + t * 1.3) +
        0.35 * Math.sin(X * 1.61 + Y * 1.27 - t * 1.6);
      const swell = 0.62 + 0.38 * Math.sin(c * 0.037 + t * 0.06) * Math.sin(r * 0.071 - t * 0.04 + 1.3);
      const n = ((w + 2.55) / 5.1) * swell;
      const v = Math.max(0.09, Math.pow(n, 1.3) * 1.05) + Math.max(0, energy[i] - 0.08) * 0.9;
      g.put(c, r, pick(WAVE, v), at(ABOVE, v * 1.05));
    }
  }
}

const HORIZON = 0.34;
const farScale = (p: number) => 0.25 + 0.95 * p;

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
      const level = rim ? 176 : Math.round(84 + 44 * k);
      const key = hash3(i, j, Math.floor(t * 2));
      g.block(from + dir * j, row, key > 0.66 ? HASH : key > 0.33 ? STAR : PLUS, 0x0e0f13, (level << 16) | ((level + 5) << 8) | (level + 12));
    }
  }
}

let shadow = new Uint8Array(0);

const STAR_SECONDS = 0.9;
const STAR_SPEED = 70;
const STAR_TAIL = 12;
let star: { col: number; row: number; born: number } | null = null;

/** 夜海点天空时划过的流星。 */
export function shootStar(col: number, row: number, t: number) {
  star = { col, row, born: t };
}

function paintStar(g: Grid, t: number, hRow: number) {
  if (!star) return;
  const age = t - star.born;
  if (age < 0 || age > STAR_SECONDS) return;
  const fade = 1 - age / STAR_SECONDS;
  for (let k = 0; k <= STAR_TAIL; k++) {
    const travelled = Math.max(0, age * STAR_SPEED - k);
    const row = star.row + Math.round(travelled * 0.32);
    if (row < hRow) g.put(star.col - Math.round(travelled), row, k === 0 ? STAR : k < 4 ? PLUS : DOT, at(SKY, fade * (1 - k / (STAR_TAIL + 1))));
  }
}

export function horizon(g: Grid, t: number, life: Creatures, world: World) {
  const { cols, rows } = g;
  const W = cols * CELL_W, H = rows * CELL_H;
  const energy = life.energy;
  const hRow = Math.round(rows * HORIZON);
  const mx = Math.round(cols * 0.72), my = Math.round(hRow * 0.46), mr = Math.max(3, hRow * 0.3);
  for (let r = 0; r < hRow; r++) {
    for (let c = 0; c < cols; c++) {
      const d = Math.hypot((c - mx) * 0.5, r - my);
      if (d < mr) g.put(c, r, hash3(c, r, 9) > 0.78 ? BIG_O : AT, at(MOON, 1 - (d / mr) * 0.15));
      else if (d < mr + 3) g.put(c, r, DOT, at(MOON, 0.45 * (1 - (d - mr) / 3)));
      else if (hash3(c, r, 5) > 0.975) g.put(c, r, hash3(r, c, 6) > 0.85 ? STAR : DOT, at(SKY, 0.35 + 0.65 * Math.abs(Math.sin(t * 0.8 + c * r))));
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
    const spread = 1.5 + p * cols * 0.06;
    for (let c = 0; c < cols; c++) {
      if (shadow[r * cols + c]) continue;
      // 波峰沿水平方向拉长，并随透视在近处变宽。
      const near = c / (0.25 + p);
      const w =
        Math.sin(z * 2.6 + t * 1.1 + Math.sin(near * 0.045 + t * 0.2) * 1.6) +
        0.6 * Math.sin(z * 4.7 - t * 0.9 + Math.sin(near * 0.08 - t * 0.15) * 2) +
        0.45 * Math.sin(near * 0.21 + z * 1.3 + t * 0.7);
      let v = Math.max(0.2, ((w + 2.05) / 4.1) * (0.35 + 0.65 * p));
      const on = surfaceToWorld((c + 0.5) * CELL_W, py, W, H);
      if (on) {
        const ec = Math.floor(on.x / CELL_W), er = Math.floor(on.y / CELL_H);
        if (ec >= 0 && er >= 0 && ec < cols && er < rows) v += Math.max(0, energy[er * cols + ec] - 0.08) * 1.1;
      }
      const dist = Math.abs(c - mx);
      const gv = dist < spread ? (1 - dist / spread) * (0.45 + 0.55 * Math.sin(hash3(c, r, 4) * 6.28 + t * 2.4)) : 0;
      g.put(c, r, pick(SWELL, Math.min(1, v + gv * 0.6)), gv > 0.2 ? at(GLINT, gv + 0.35) : at(WATER, v * 1.05));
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
