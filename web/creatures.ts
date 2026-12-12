/**
 * 把模拟世界画进字符格：鲨鱼逐格栅格化、鱼一格一条、尾迹在格子上扩散。
 * 俯视造型与栅格化算法改编自 stackedlol/ascii-sharks（MIT，见 sim/LICENSE）；侧视造型为新写。
 */
import { clamp, hash3, smoothstep } from "./sim/math";
import { SHARK_NODES, type Shark, type SharkKind, type World } from "./sim/world";
import { code, type Grid } from "./grid";

/** 模拟世界里每格占的单位，与屏幕分辨率无关。 */
export const CELL_W = 13;
export const CELL_H = 19;

const FISH_COLORS = [0x3c7098, 0x75bdbd, 0xffae76, 0xffda8f, 0xfff6db];
const ACCENTS = [0xe0892c, 0xe03a32, 0xb44ae0, 0x33c8cc, 0x3cb54a, 0x3150e8, 0xd9c14a];

// 亮皮肤用稀疏字符，暗部用密集字符，让字形本身强化明暗。
const SKIN_RAMP = ":;t%SX8#@";
const FIN_GLYPHS = "%;tS:";
const RIDGE_GLYPHS = "@8%";
const EDGE_HEAVY = ":;";
const EDGE_LIGHT = ".',`";
const MARK_GLYPHS = "#%@";

const FLAG_BODY = 1;
const FLAG_EDGE = 2;
const FLAG_FIN = 3;
const FLAG_RIDGE = 4;
const FLAG_EYE = 5;
const FLAG_MARK = 6;

const SUBSAMPLES = [0.25, 0.3, 0.75, 0.3, 0.25, 0.72, 0.75, 0.72];

const RING_SECONDS = 1.6;
const RING_SPEED = 300;
const BUBBLE_SECONDS = 3.5;
const BUBBLE_COUNT = 12;
const BUBBLE_COLOR = 0xaae1f0;

/** 一次点击留下的效果：俯瞰和夜海是扩散的涟漪，水下是一串气泡。 */
interface ClickMark {
  x: number;
  y: number;
  born: number;
}

function classicHalfWidth(s: number) {
  if (s < 0.13) return 0.09 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.95);
  if (s < 0.3) return 0.09 + 0.016 * smoothstep(0.13, 0.3, s);
  if (s < 0.84) return 0.019 + 0.087 * Math.pow(1 - (s - 0.3) / 0.54, 1.25);
  const k = (s - 0.84) / 0.16;
  return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
}

interface SharkShape {
  halfWidth: (s: number) => number;
  pectoral: [number, number, number, number];
  falcate: boolean;
  pelvic: [number, number, number, number];
  caudal: number;
  dorsal: [number, number];
  secondDorsal: [number, number];
  head?: { span: number; sweep: number; depth: number };
  eye: [number, number] | null;
  gills: [number, number];
  tint: [number, number, number];
}

const SHAPES: Record<SharkKind, SharkShape> = {
  classic: {
    halfWidth: classicHalfWidth,
    pectoral: [0.15, 0.43, 0.55, 0.26],
    falcate: true,
    pelvic: [0.57, 0.65, 0.69, 0.085],
    caudal: 0.085,
    dorsal: [0.33, 0.47],
    secondDorsal: [0.71, 0.76],
    eye: [0.1, 0.14],
    gills: [0.19, 0.29],
    tint: [0.92, 0.97, 1.05],
  },
  hammerhead: {
    halfWidth: (s) => {
      if (s < 0.06) return 0.045;
      if (s < 0.3) return 0.045 + 0.061 * smoothstep(0.06, 0.3, s);
      return classicHalfWidth(s) * 0.92;
    },
    head: { span: 0.17, sweep: 0.035, depth: 0.09 },
    pectoral: [0.17, 0.4, 0.5, 0.22],
    falcate: true,
    pelvic: [0.56, 0.63, 0.67, 0.075],
    caudal: 0.11,
    dorsal: [0.28, 0.44],
    secondDorsal: [0.7, 0.74],
    eye: null,
    gills: [0.16, 0.26],
    tint: [0.96, 0.98, 0.9],
  },
  tiger: {
    halfWidth: (s) => {
      if (s < 0.13) return 0.1 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.45);
      if (s < 0.3) return 0.1 + 0.014 * smoothstep(0.13, 0.3, s);
      if (s < 0.84) return 0.019 + 0.095 * Math.pow(1 - (s - 0.3) / 0.54, 1.2);
      const k = (s - 0.84) / 0.16;
      return 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI);
    },
    pectoral: [0.15, 0.42, 0.53, 0.25],
    falcate: true,
    pelvic: [0.57, 0.65, 0.69, 0.085],
    caudal: 0.095,
    dorsal: [0.33, 0.46],
    secondDorsal: [0.71, 0.75],
    eye: [0.08, 0.12],
    gills: [0.19, 0.28],
    tint: [1.02, 0.95, 0.84],
  },
  mako: {
    halfWidth: (s) => {
      if (s < 0.17) return 0.088 * Math.pow(Math.sin(((s / 0.17) * Math.PI) / 2), 1.5);
      if (s < 0.32) return 0.088 + 0.012 * smoothstep(0.17, 0.32, s);
      if (s < 0.86) return 0.014 + 0.086 * Math.pow(1 - (s - 0.32) / 0.54, 1.45);
      const k = (s - 0.86) / 0.14;
      return 0.014 * (1 - k) + 0.01 * Math.sin(k * Math.PI);
    },
    pectoral: [0.18, 0.4, 0.5, 0.21],
    falcate: true,
    pelvic: [0.58, 0.64, 0.68, 0.06],
    caudal: 0.13,
    dorsal: [0.34, 0.45],
    secondDorsal: [0.76, 0.79],
    eye: [0.11, 0.15],
    gills: [0.2, 0.3],
    tint: [0.78, 0.9, 1.2],
  },
  thresher: {
    halfWidth: (s) => {
      if (s < 0.08) return 0.07 * Math.pow(Math.sin(((s / 0.08) * Math.PI) / 2), 0.75);
      if (s < 0.2) return 0.07 + 0.02 * smoothstep(0.08, 0.2, s);
      if (s < 0.48) return 0.012 + 0.078 * Math.pow(1 - (s - 0.2) / 0.28, 1.3);
      const k = (s - 0.48) / 0.52;
      return 0.012 * (1 - k) + 0.006 * Math.sin(k * Math.PI * 0.9) + 0.002;
    },
    pectoral: [0.12, 0.27, 0.36, 0.2],
    falcate: true,
    pelvic: [0.37, 0.41, 0.44, 0.045],
    caudal: 0,
    dorsal: [0.24, 0.32],
    secondDorsal: [0.45, 0.47],
    eye: [0.05, 0.1],
    gills: [0.11, 0.18],
    tint: [1.0, 0.9, 1.08],
  },
};

const KINDS = Object.keys(SHAPES) as SharkKind[];

function inTriangle(
  px: number, py: number,
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

export class Creatures {
  /** 尾迹强度，场景据此提亮海面。 */
  energy: Float32Array;
  private energyTmp: Float32Array;
  private heat: Float32Array;
  private flag: Uint8Array;
  private shade: Float32Array;
  private key: Uint32Array;
  private depth: Float32Array;
  private kind: Uint8Array;
  private fishStamp: Uint32Array;
  private fishGlyph: Uint8Array;
  private frameId = 0;
  private fishBuckets: number[][] = FISH_COLORS.map(() => []);
  private rings: ClickMark[] = [];
  private bubbles: ClickMark[] = [];
  private pointerX = 0;
  private pointerY = 0;
  private pointerWasActive = false;

  private spine = new Float32Array(SHARK_NODES * 2);
  private arc = new Float32Array(SHARK_NODES);
  private arcTotal = 1;
  private shapeNow = SHAPES.classic;
  private finTipLeft = 0;
  private finTipRight = 0;
  private hitFlag = 0;
  private hitShade = 0;
  private hitS = 0;
  private hitV = 0;
  private hitDist = 0;

  constructor(private cols: number, private rows: number) {
    const n = cols * rows;
    this.energy = new Float32Array(n);
    this.energyTmp = new Float32Array(n);
    this.heat = new Float32Array(n);
    this.flag = new Uint8Array(n);
    this.shade = new Float32Array(n);
    this.key = new Uint32Array(n);
    this.depth = new Float32Array(n);
    this.kind = new Uint8Array(n);
    this.fishStamp = new Uint32Array(n);
    this.fishGlyph = new Uint8Array(n);
  }

  /** surfaceOnly：夜海视角只要尾迹，鲨鱼和鱼由场景按透视自己画。 */
  update(world: World, dt: number, sideView: boolean, surfaceOnly: boolean) {
    this.consumeEvents(world, sideView);
    this.flag.fill(0);
    if (!surfaceOnly) this.rasterizeSharks(world.sharks, world.time, sideView);
    this.depositWake(world);
    this.growRings(world.time);
    this.diffuse(dt);
    this.frameId++;
    if (!surfaceOnly) this.markFish(world);
  }

  occupied(i: number) {
    return this.flag[i] !== 0 || this.fishStamp[i] === this.frameId;
  }

  paint(grid: Grid, t: number) {
    this.paintHeat(grid);
    this.paintFish(grid);
    this.paintSharks(grid, t);
    this.paintBubbles(grid, t);
  }

  private cellIndex(x: number, y: number) {
    const c = Math.floor(x / CELL_W);
    const r = Math.floor(y / CELL_H);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  private stamp(field: Float32Array, x: number, y: number, radius: number, amount: number) {
    const c0 = Math.floor(x / CELL_W);
    const r0 = Math.floor(y / CELL_H);
    for (let r = r0 - radius; r <= r0 + radius; r++) {
      for (let c = c0 - radius; c <= c0 + radius; c++) {
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
        const d = Math.hypot(c - c0, (r - r0) * 1.4);
        if (d > radius + 0.5) continue;
        const i = r * this.cols + c;
        field[i] = Math.min(1.6, field[i] + amount * (1 - d / (radius + 1)));
      }
    }
  }

  private consumeEvents(world: World, sideView: boolean) {
    for (const e of world.events) {
      if (e.kind === "eat") {
        this.stamp(this.heat, e.x, e.y, 2, 1);
        this.stamp(this.energy, e.x, e.y, 3, 0.9);
      } else if (sideView) {
        this.bubbles = [...this.bubbles, { x: e.x, y: e.y, born: world.time }];
      } else {
        this.stamp(this.energy, e.x, e.y, 2, 1);
        this.rings = [...this.rings, { x: e.x, y: e.y, born: world.time }];
      }
    }
    world.events.length = 0;
  }

  private growRings(now: number) {
    this.rings = this.rings.filter((ring) => now - ring.born < RING_SECONDS);
    for (const ring of this.rings) {
      const age = now - ring.born;
      const radius = age * RING_SPEED;
      const amount = (1 - age / RING_SECONDS) * 0.55;
      const steps = Math.max(8, Math.round((Math.PI * 2 * radius) / CELL_W));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * Math.PI * 2;
        const i = this.cellIndex(ring.x + Math.cos(a) * radius, ring.y + Math.sin(a) * radius);
        if (i >= 0) this.energy[i] = Math.min(1.6, this.energy[i] + amount);
      }
    }
  }

  private paintBubbles(grid: Grid, now: number) {
    this.bubbles = this.bubbles.filter((b) => now - b.born < BUBBLE_SECONDS);
    for (const b of this.bubbles) {
      const seed = Math.floor(b.born * 60);
      for (let i = 0; i < BUBBLE_COUNT; i++) {
        // 错开出发时间，看起来是一串而不是一团。
        const age = now - b.born - i * 0.09;
        if (age < 0) continue;
        const h = hash3(i, seed, 11);
        const x = b.x + (h - 0.5) * 70 + Math.sin(age * 3 + i) * 12;
        const y = b.y - age * (70 + h * 70);
        const col = Math.floor(x / CELL_W), row = Math.floor(y / CELL_H);
        grid.put(col, row, code(h > 0.7 ? "O" : h > 0.25 ? "o" : "."), BUBBLE_COLOR);
      }
    }
  }

  private depositWake(world: World) {
    const { energy } = this;
    for (const f of world.fish) {
      if (!f.alive) continue;
      const i = this.cellIndex(f.x, f.y);
      if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.012 + f.alarm * 0.03);
    }
    for (const sh of world.sharks) {
      for (let k = SHARK_NODES - 6; k < SHARK_NODES; k++) {
        const i = this.cellIndex(sh.nodes[k * 2], sh.nodes[k * 2 + 1]);
        if (i >= 0) energy[i] = Math.min(1.6, energy[i] + 0.05 + sh.speed * 0.0012);
      }
    }
    this.depositPointerRipple(world);
  }

  /** 沿鼠标移动的轨迹留涟漪，划得越快越明显；鼠标不动就没有。 */
  private depositPointerRipple(world: World) {
    const { active, x, y } = world.pointer;
    if (active && this.pointerWasActive) {
      const moved = Math.hypot(x - this.pointerX, y - this.pointerY);
      if (moved > 1) {
        const amount = clamp(moved * 0.004, 0.08, 0.35);
        const steps = Math.min(40, Math.ceil(moved / CELL_W));
        for (let k = 1; k <= steps; k++) {
          const f = k / steps;
          this.stamp(this.energy, this.pointerX + (x - this.pointerX) * f, this.pointerY + (y - this.pointerY) * f, 1, amount);
        }
      }
    }
    this.pointerWasActive = active;
    this.pointerX = x;
    this.pointerY = y;
  }

  private diffuse(dt: number) {
    const { cols, rows, energy, energyTmp: tmp, heat } = this;
    const decay = Math.exp(-dt * 1.5);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const l = c > 0 ? energy[i - 1] : energy[i];
        const rt = c < cols - 1 ? energy[i + 1] : energy[i];
        const u = r > 0 ? energy[i - cols] : energy[i];
        const d = r < rows - 1 ? energy[i + cols] : energy[i];
        tmp[i] = (energy[i] * 4 + l + rt + u + d) * 0.125 * decay;
      }
    }
    this.energy = tmp;
    this.energyTmp = energy;
    const heatDecay = Math.exp(-dt * 2.2);
    for (let i = 0; i < heat.length; i++) heat[i] *= heatDecay;
  }

  private sampleShark(px: number, py: number, L: number, sideView: boolean) {
    const { spine, arc } = this;
    const N = SHARK_NODES;
    let best = Infinity;
    let bestS = 0;
    let bestSign = 1;
    let bestNx = 0;
    let bestNy = 0;
    for (let k = 0; k < N - 1; k++) {
      const ax = spine[k * 2];
      const ay = spine[k * 2 + 1];
      const sx = spine[(k + 1) * 2] - ax;
      const sy = spine[(k + 1) * 2 + 1] - ay;
      const len2 = sx * sx + sy * sy || 1;
      const u = clamp(((px - ax) * sx + (py - ay) * sy) / len2, 0, 1);
      const qx = ax + sx * u;
      const qy = ay + sy * u;
      const d2 = (px - qx) ** 2 + (py - qy) ** 2;
      if (d2 < best) {
        best = d2;
        const len = Math.sqrt(len2);
        bestS = (arc[k] + u * len) / this.arcTotal;
        bestSign = sx * (py - ay) - sy * (px - ax) >= 0 ? 1 : -1;
        bestNx = (-sy / len) * bestSign;
        bestNy = (sx / len) * bestSign;
      }
    }

    const a = Math.sqrt(best);
    const s = bestS;
    const u = s * L;
    const shape = this.shapeNow;
    this.hitDist = a;
    this.hitS = s;
    this.hitV = a * bestSign;
    if (sideView) return this.sampleSide(a, s, bestNy < 0, L);

    const w = shape.halfWidth(s) * L;
    const head = shape.head;
    if (head && u < L * (head.sweep + head.depth)) {
      const span = L * head.span;
      const r = a / span;
      const front = L * head.sweep * r * r;
      const depth = L * head.depth * (1 - 0.2 * r * r * r * r);
      if (r <= 1 && u >= front && u <= front + depth) {
        this.hitFlag = r > 0.84 ? FLAG_EYE : FLAG_BODY;
        this.hitShade = r > 0.84 ? 0 : 0.62 - 0.2 * r + (u < front + L * 0.012 ? 0.1 : 0);
        return true;
      }
    }

    if (a <= w) {
      const across = a / (w || 1);
      const facing = (bestNx * -0.6 + bestNy * -0.8) * across;
      let shade = 0.58 - across * across * 0.42 + facing * 0.26;
      let flag = FLAG_BODY;
      if (s > shape.dorsal[0] && s < shape.dorsal[1] && across < 0.3) {
        flag = FLAG_RIDGE;
        shade = 1;
      } else if (s > shape.secondDorsal[0] && s < shape.secondDorsal[1] && across < 0.4) {
        shade = Math.max(shade, 0.82);
      } else if (shape.eye && s > shape.eye[0] && s < shape.eye[1] && across > 0.6) {
        flag = FLAG_EYE;
        shade = 0;
      } else if (s > shape.gills[0] && s < shape.gills[1] && across > 0.58) {
        if (Math.floor(((s - shape.gills[0]) / (shape.gills[1] - shape.gills[0])) * 5) % 2 === 0) shade *= 0.45;
      } else if (s < 0.05) {
        shade = Math.max(shade, 0.7);
      } else if (this.marked(s, a * bestSign, L, across)) {
        flag = FLAG_MARK;
      }
      this.hitFlag = flag;
      this.hitShade = shade;
      return true;
    }

    const tip = bestSign > 0 ? this.finTipRight : this.finTipLeft;
    const [p0, p1, p2] = shape.pectoral;
    if (
      inTriangle(u, a, L * p0, 0, L * p1, 0, L * p2, tip) &&
      !(shape.falcate && inTriangle(u, a, L * p1, 0, L * (p1 + (p2 - p1) * 0.33), tip * 0.55, L * p2, tip))
    ) {
      this.hitFlag = this.marked(s, a * bestSign, L, 0) ? FLAG_MARK : FLAG_FIN;
      this.hitShade = 0.38 + 0.22 * (1 - clamp(a / tip, 0, 1));
      return true;
    }
    const [v0, v1, v2, vr] = shape.pelvic;
    if (
      inTriangle(u, a, L * v0, 0, L * v1, 0, L * v2, L * vr) ||
      (shape.caudal > 0 && inTriangle(u, a, L * 0.86, 0, L * 0.95, 0, L, L * shape.caudal))
    ) {
      this.hitFlag = FLAG_FIN;
      this.hitShade = 0.36;
      return true;
    }
    return false;
  }

  /** 侧视：背深腹浅，背鳍朝上，胸鳍朝下，尾鳍上叶更长。 */
  private sampleSide(a: number, s: number, above: boolean, L: number) {
    const shape = this.shapeNow;
    const u = s * L;
    const w = shape.halfWidth(s) * L * (above ? 1 : 1.15);
    if (a <= w) {
      const across = a / (w || 1);
      let flag = FLAG_BODY;
      let shade = above ? 0.34 - across * 0.16 : 0.62 + across * 0.3;
      if (shape.eye && above && s > shape.eye[0] && s < shape.eye[1] && across > 0.2 && across < 0.65) {
        flag = FLAG_EYE;
        shade = 0;
      } else if (s > shape.gills[0] && s < shape.gills[1] && across < 0.6) {
        if (Math.floor(((s - shape.gills[0]) / (shape.gills[1] - shape.gills[0])) * 5) % 2 === 0) shade *= 0.5;
      } else if (this.marked(s, a * (above ? 1 : -1), L, across)) {
        flag = FLAG_MARK;
      }
      this.hitFlag = flag;
      this.hitShade = shade;
      return true;
    }
    this.hitFlag = FLAG_FIN;
    this.hitShade = 0.28;
    if (above) {
      const [d0, d1] = shape.dorsal;
      const [e0, e1] = shape.secondDorsal;
      return (
        inTriangle(u, a, L * (d0 - 0.07), 0, L * d1, 0, L * (d1 + 0.015), L * 0.21) ||
        inTriangle(u, a, L * e0, 0, L * e1, 0, L * (e1 + 0.01), L * 0.05) ||
        inTriangle(u, a, L * 0.86, 0, L * 0.96, 0, L, L * 0.17)
      );
    }
    const [p0, p1, p2, reach] = shape.pectoral;
    const [v0, v1, v2, vr] = shape.pelvic;
    return (
      inTriangle(u, a, L * p0, 0, L * (p0 + (p1 - p0) * 0.7), 0, L * p2, L * reach * 0.62) ||
      inTriangle(u, a, L * v0, 0, L * v1, 0, L * v2, L * vr * 0.7) ||
      inTriangle(u, a, L * 0.9, 0, L * 0.98, 0, L * 0.97, L * 0.09)
    );
  }

  /** 虎鲨身上的波浪形横纹。 */
  private marked(s: number, v: number, L: number, across: number) {
    if (this.shapeNow !== SHAPES.tiger || s < 0.2 || s > 0.9 || across > 0.85) return false;
    const wobble = 0.35 * Math.sin((v / L) * 25 + s * 5);
    const bar = Math.sin(s * Math.PI * 2 * 9 + wobble);
    return bar > 0.65 - 0.5 * smoothstep(0.2, 0.42, s) + 0.4 * smoothstep(0.8, 0.9, s);
  }

  private rasterizeSharks(sharks: Shark[], t: number, sideView: boolean) {
    const { flag, shade, key, depth, kind, spine, arc, cols, rows } = this;
    for (const sh of sharks) {
      const L = sh.length;
      const N = SHARK_NODES;
      const n = sh.nodes;
      const swim = clamp(sh.speed / 60, 0.4, 1.4);
      this.shapeNow = SHAPES[sh.kind];
      const kindIndex = KINDS.indexOf(sh.kind);

      // 沿身体传播的摆动波，越靠近尾巴幅度越大。
      for (let k = 0; k < N; k++) {
        const s = k / (N - 1);
        const a = Math.max(0, k - 1);
        const b = Math.min(N - 1, k + 1);
        let tx = n[a * 2] - n[b * 2];
        let ty = n[a * 2 + 1] - n[b * 2 + 1];
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        const amp = L * 0.05 * (0.1 + 0.9 * Math.pow(s, 1.8)) * swim;
        const off = amp * Math.sin(sh.phase - s * 5.2);
        spine[k * 2] = n[k * 2] - ty * off;
        spine[k * 2 + 1] = n[k * 2 + 1] + tx * off;
      }
      arc[0] = 0;
      for (let k = 1; k < N; k++) {
        arc[k] = arc[k - 1] + Math.hypot(spine[k * 2] - spine[(k - 1) * 2], spine[k * 2 + 1] - spine[(k - 1) * 2 + 1]);
      }
      this.arcTotal = arc[N - 1] || 1;

      // 转弯时身体倾斜：内侧胸鳍收短，外侧张开。
      const bank = clamp(sh.turn * 0.45, -0.35, 0.35);
      const flex = 1 + 0.06 * Math.sin(sh.phase * 0.5);
      const reachFin = this.shapeNow.pectoral[3];
      this.finTipRight = L * reachFin * flex * (1 - bank);
      this.finTipLeft = L * reachFin * flex * (1 + bank);

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < N; k++) {
        minX = Math.min(minX, spine[k * 2]);
        maxX = Math.max(maxX, spine[k * 2]);
        minY = Math.min(minY, spine[k * 2 + 1]);
        maxY = Math.max(maxY, spine[k * 2 + 1]);
      }
      // 只在最长的鳍能够到的范围内做子采样。转弯时两侧胸鳍的伸展不对称。
      const reach = sideView ? L * 0.21 : Math.max(L * 0.17, this.finTipLeft, this.finTipRight);
      const c0 = Math.max(0, Math.floor((minX - reach) / CELL_W));
      const c1 = Math.min(cols - 1, Math.floor((maxX + reach) / CELL_W));
      const r0 = Math.max(0, Math.floor((minY - reach) / CELL_H));
      const r1 = Math.min(rows - 1, Math.floor((maxY + reach) / CELL_H));
      if (c0 > c1 || r0 > r1) continue;
      const skipBeyond = reach + Math.hypot(CELL_W, CELL_H) / 2;

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * CELL_W;
          const y = r * CELL_H;
          const centerHit = this.sampleShark(x + CELL_W / 2, y + CELL_H / 2, L, sideView);
          if (!centerHit && this.hitDist > skipBeyond) continue;
          const hitFlag = this.hitFlag;
          const hitShade = this.hitShade;
          const s = this.hitS;
          const v = this.hitV;

          let hits = centerHit ? 1 : 0;
          for (let k = 0; k < SUBSAMPLES.length; k += 2) {
            if (this.sampleShark(x + SUBSAMPLES[k] * CELL_W, y + SUBSAMPLES[k + 1] * CELL_H, L, sideView)) hits++;
          }
          if (hits === 0) continue;
          const coverage = hits / 5;

          const i = r * cols + c;
          // 字形绑定身体坐标，随皮肤一起移动，而不是在屏幕上闪烁。
          key[i] = (hash3(Math.round(s * 52), Math.round(v / (CELL_W * 0.9)), sh.id) * 4294967295) >>> 0;
          depth[i] = sh.depth;
          kind[i] = kindIndex;
          if (centerHit && coverage >= 0.6) {
            flag[i] = hitFlag;
            shade[i] = clamp(hitShade + (hash3(c, r, Math.floor(t * 6)) - 0.5) * 0.06, 0, 1);
          } else {
            flag[i] = FLAG_EDGE;
            shade[i] = coverage;
          }
        }
      }
    }
  }

  paintSharks(grid: Grid, t: number, overlay = false) {
    const { cols, flag, shade, key, depth, kind } = this;
    const rgb = (r: number, g: number, b: number) =>
      (Math.min(255, Math.round(r)) << 16) | (Math.min(255, Math.round(g)) << 8) | Math.min(255, Math.round(b));
    for (let i = 0; i < flag.length; i++) {
      const f = flag[i];
      if (!f) continue;
      const col = i % cols;
      const row = (i / cols) | 0;
      const k = key[i];
      const sh = shade[i];
      const dim = 0.7 + 0.3 * depth[i];
      const [tr, tg, tb] = SHAPES[KINDS[kind[i]]].tint;
      if (!overlay) {
        // 以字形密度塑造银蓝色鱼身，背鳍和边缘接住水面透下的光。
        const v = f === FLAG_EDGE ? sh * 0.96 : f === FLAG_MARK ? 0.18 : f === FLAG_FIN ? 0.54 + sh * 0.31 : 0.34 + sh * 0.68;
        const light = clamp((v + (k % 17 - 8) * 0.009) * dim, 0, 1);
        const glyphs = " .:;i+oXS8%#@";
        const ch = f === FLAG_EYE ? "o" : glyphs[Math.max(1, Math.round(light * (glyphs.length - 1)))];
        const ink = f === FLAG_EYE ? 0xffb15e : rgb(270 * light * tr, (65 + 202 * light) * tg, (118 + 151 * light) * tb);
        grid.put(col, row, code(ch), ink);
        continue;
      }
      // 颜色错开节奏随机变化，皮肤会微微闪烁。
      const roll = hash3(k, Math.floor(t * 2.4 + (k % 997) / 97), 7);

      if (f === FLAG_EDGE) {
        const set = sh >= 0.5 ? EDGE_HEAVY : EDGE_LIGHT;
        const g = (70 + sh * 80) * dim;
        grid.put(col, row, code(set[(k >>> 8) % set.length]), roll < 0.07 ? ACCENTS[k % ACCENTS.length] : rgb(g * tr, g * tg, g * tb + 6));
        continue;
      }

      let level: number;
      let glyph: string;
      if (f === FLAG_RIDGE) {
        level = 226;
        glyph = RIDGE_GLYPHS[(k >>> 8) % RIDGE_GLYPHS.length];
      } else if (f === FLAG_EYE) {
        level = 12;
        glyph = "o";
      } else if (f === FLAG_MARK) {
        level = 24 + sh * 22;
        glyph = MARK_GLYPHS[(k >>> 8) % MARK_GLYPHS.length];
      } else if (f === FLAG_FIN) {
        level = 40 + sh * 120;
        glyph = FIN_GLYPHS[(k >>> 8) % FIN_GLYPHS.length];
      } else {
        level = 46 + sh * 160;
        const jitter = ((k >>> 4) % 3) - 1;
        glyph = SKIN_RAMP[clamp(Math.floor((1 - sh) * 8.99) + jitter, 0, SKIN_RAMP.length - 1)];
      }
      level *= dim;

      let ink: number;
      if (f === FLAG_EYE) ink = 0x9aa0ad;
      else if (f === FLAG_MARK) ink = rgb(70 * tr, 70 * tg, 70 * tb);
      else if (roll < 0.09) ink = ACCENTS[k % ACCENTS.length];
      else if (roll < 0.13) ink = 0xffffff;
      else ink = sh > 0.55 ? 0x0e0f13 : 0x1b1d24;
      grid.block(col, row, code(glyph), ink, rgb(level * tr, level * tg, level * tb + 4));
    }
  }

  /** 近处的鱼先占格；转弯或受惊的鱼会闪亮。 */
  private markFish(world: World) {
    const { fishStamp, fishBuckets, flag, frameId } = this;
    for (const bucket of fishBuckets) bucket.length = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (const f of world.fish) {
        if (!f.alive || (f.depth > 0.78 ? 0 : 1) !== pass) continue;
        const i = this.cellIndex(f.x, f.y);
        if (i < 0 || fishStamp[i] === frameId || flag[i]) continue;
        fishStamp[i] = frameId;
        this.fishGlyph[i] = code(f.depth < 0.72 ? "-" : f.vx > 0 ? ">" : "<");
        const glint = clamp(Math.abs(f.turn) / 3.5, 0, 1);
        const v = 0.3 + (0.4 * (f.depth - 0.55)) / 0.45 + 0.3 * Math.max(glint, f.alarm);
        fishBuckets[clamp(Math.floor(v * FISH_COLORS.length), 0, FISH_COLORS.length - 1)].push(i);
      }
    }
  }

  private paintFish(grid: Grid) {
    const { cols, fishBuckets } = this;
    fishBuckets.forEach((bucket, b) => {
      for (const i of bucket) grid.put(i % cols, (i / cols) | 0, this.fishGlyph[i], FISH_COLORS[b]);
    });
  }

  private paintHeat(grid: Grid) {
    const { heat, cols } = this;
    for (let i = 0; i < heat.length; i++) {
      const h = heat[i];
      if (h < 0.08) continue;
      const level = Math.min(1, h * 1.6);
      const rgb = h > 0.5 ? (255 << 16) | (Math.round(120 * level) << 8) | Math.round(60 * level) : (Math.round(220 * level) << 16) | (Math.round(40 * level) << 8) | Math.round(40 * level);
      grid.put(i % cols, (i / cols) | 0, code(h > 0.6 ? "*" : "."), rgb);
    }
  }
}
