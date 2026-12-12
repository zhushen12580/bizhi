/** 浮光水母。以字符宽度为长度单位，在同一个空间里计算伞体、触手和水波。 */
import { code, Grid } from "./grid";
import { at, ramp } from "./scenes";
import { clamp, hash3, smoothstep, TAU } from "./sim/math";

const ICE = ramp([[7, 31, 72], [12, 90, 170], [26, 200, 242], [98, 255, 251], [234, 255, 255]]);
const IRIS = ramp([[11, 20, 61], [69, 66, 171], [137, 115, 254], [195, 176, 255], [244, 248, 255]]);
const PEARL = ramp([[36, 17, 62], [123, 57, 155], [244, 113, 185], [255, 178, 169], [255, 242, 208]]);
const GLYPHS = " .':;~+!ixoaX8%#@";
const SILK = ".:,~!|/\\(){}+*";
const { sin, cos, sqrt, abs, exp, pow } = Math;

interface Wave { x: number; y: number; age: number }

export class JellySea {
  private strength: Float32Array;
  private wake: Float32Array;
  private waves: Wave[] = [];
  private pointerX = 0;
  private pointerY = 0;
  private active = false;
  private width: number;
  private height: number;

  constructor(private g: Grid, private aspect: number) {
    this.width = g.cols;
    this.height = g.rows * aspect;
    this.strength = new Float32Array(g.cols * g.rows);
    this.wake = new Float32Array(g.cols * g.rows);
  }

  pointer(x: number, y: number, over: boolean, click: boolean) {
    if (over && click) {
      if (this.waves.length === 6) this.waves.shift();
      this.waves.push({ x, y, age: 0 });
    }
    if (over && this.active) {
      const dx = x - this.pointerX, dy = y - this.pointerY;
      const steps = Math.min(100, Math.ceil(Math.hypot(dx, dy)));
      for (let k = 1; k <= steps; k++) {
        const cx = Math.round(this.pointerX + dx * k / steps);
        const cy = Math.round((this.pointerY + dy * k / steps) / this.aspect);
        for (let r = Math.max(0, cy - 2); r <= Math.min(cy + 2, this.g.rows - 1); r++) {
          for (let c = Math.max(0, cx - 3); c <= Math.min(cx + 3, this.width - 1); c++) {
            const i = r * this.width + c;
            this.wake[i] = Math.max(this.wake[i], 1 - 0.1 * ((c - cx) ** 2 + 2 * (r - cy) ** 2));
          }
        }
      }
    }
    this.pointerX = x;
    this.pointerY = y;
    this.active = over;
  }

  draw(t: number, dt: number) {
    const w = this.width, h = this.height;
    const narrow = w < h * 1.1;
    const scale = Math.min(h, w * 1.04);
    this.strength.fill(0);
    this.waves = this.waves.filter(wave => (wave.age += dt) < 2.6);
    this.water(t, dt);
    // 远处的个体先画。窄屏留出一条对角线给长触手。
    if (w > h * 1.2) {
      this.jelly(t, 1, 0.34, 0.18, scale * 0.055, -0.32, 0.42, IRIS, ICE);
      this.jelly(t, 2, 0.89, 0.7, scale * 0.067, 0.28, 0.48, ICE, IRIS);
    }
    this.jelly(t, 3, 0.84, narrow ? 0.125 : 0.26, scale * 0.098, -0.26, 0.72, IRIS, PEARL);
    this.jelly(t, 4, 0.21, narrow ? 0.68 : 0.53, scale * 0.135, -0.3, 0.94, PEARL, IRIS);
    this.jelly(t, 5, 0.58, 0.37, scale * 0.235, narrow ? -0.16 : 0.34, 1, ICE, IRIS);
  }

  private water(t: number, dt: number) {
    const { g, width: w, height: h, aspect, wake } = this;
    const decay = exp(-dt * 2.5);
    for (let r = 0; r < g.rows; r++) {
      const y = (r + 0.5) * aspect, v = y / h;
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        const u = (c + y * 0.45) / w;
        const ray = sin(u * 27 + t * 0.17) + 0.6 * sin(u * 52 - t * 0.26) + 0.45 * sin(u * 104 + t * 0.19);
        const light = (1 - v) ** 2 * exp(-9 * (u - 0.63) ** 2) * (1.2 + ray * 0.55);
        const noise = hash3(c, r, 8);
        let energy = wake[i] * (0.2 + noise * 0.8);
        wake[i] *= decay;
        for (const wave of this.waves) {
          const d = sqrt((c + 0.5 - wave.x) ** 2 + (y - wave.y) ** 2);
          const offset = d - wave.age * h * 0.31;
          if (abs(offset) < 13) {
            const peak = exp(-0.25 * offset ** 2) + 0.36 * exp(-0.2 * (offset + 6) ** 2);
            energy += peak * (1 - wave.age / 2.6) * (0.48 + 0.65 * noise);
          }
        }
        g.light(i, 1 + light, 1 + light * 18, 7 + light * 29);
        if (energy > 0.08) {
          this.plot(c, r, energy, ICE);
        } else if (noise < light * 0.21 + 0.06) {
          g.put(c, r, code(noise < 0.06 ? "." : "'"), at(ICE, light * 0.12));
        }
      }
    }
    // 不同深度的浮游生物缓慢上升、闪烁。
    for (let k = 0; k < w * g.rows / 46; k++) {
      const depth = hash3(k, 7, 8);
      const c = Math.floor(hash3(k, 5, 1) * w + 2 * sin(t * 0.45 + k));
      const r = g.rows - 1 - Math.floor((hash3(k, 2, 3) * g.rows + t * (0.23 + depth)) % g.rows);
      const glint = (0.55 + 0.45 * sin(t * (0.8 + depth) + k)) * depth;
      g.put(c, r, code(glint > 0.89 ? "+" : glint > 0.68 ? "o" : "."), at(k % 5 ? ICE : IRIS, 0.12 + glint * 0.74));
    }
  }

  private plot(c: number, r: number, value: number, palette: Int32Array, glyph?: string) {
    if (c < 0 || c >= this.width || r < 0 || r >= this.g.rows) return;
    const i = r * this.width + c;
    if (value <= this.strength[i] || value < 0.055) return;
    this.strength[i] = value;
    const ch = glyph ?? GLYPHS[clamp(Math.round(value * (GLYPHS.length - 1)), 1, GLYPHS.length - 1)];
    this.g.put(c, r, code(ch), at(palette, value * 1.12));
  }

  private jelly(t: number, id: number, u: number, v: number, size: number, tilt: number, depth: number,
    bell: Int32Array, silk: Int32Array) {
    const { width: w, height: h, aspect } = this;
    const phase = t * (1.4 + 0.16 * id) + id * 3;
    // 快速收缩、缓慢舒张，伞顶先行，伞缘和口腕随后跟上。
    const pulse = (0.5 + 0.5 * sin(phase)) ** 2;
    const radius = size * (1 - 0.115 * pulse);
    const tall = 0.8 + 0.14 * pulse;
    const cx = w * u + Math.min(w, h) * 0.04 * sin(t * 0.16 + id * 4);
    let cy = h * (v + 0.045 * sin(t * 0.22 + id * 3)) + size * cos(phase) * 0.05;
    let angle = tilt + 0.13 * sin(t * 0.36 + id);
    let flash = 0;
    for (const wave of this.waves) {
      const d = Math.hypot(cx - wave.x, cy - wave.y);
      const age = wave.age - Math.max(0, d - radius) / (h * 0.31);
      if (age < 0) continue;
      const force = sin(Math.min(Math.PI, age * 3.4)) * (1 - wave.age / 2.6);
      flash = Math.min(1, flash + force);
    }
    angle += flash * 0.19;
    cy -= size * flash * 0.16;
    const s = sin(angle), a = cos(angle);

    // 触手从伞缘垂下，口腕从中央伸出。沿长度延迟水流的相位，末端随流卷曲。
    for (let j = -4; j < 16; j++) {
      const arm = j < 0;
      const seed = hash3(j, id, 7);
      const start = arm ? (j + 2.5) * 0.2 : sin((j / 15 - 0.5) * 2.8) * 0.92;
      const len = (arm ? 1.1 + seed * 0.94 : 1.44 + seed * 1.7) * size;
      const base = radius * start;
      const phi = seed * TAU;
      const palette = arm ? (j % 2 ? silk : bell) : (j % 3 ? bell : silk);
      for (let d = 0; d < len; d += 0.52) {
        const f = d / len, y = d / size;
        const sway = sin(y * 3.1 - t * 0.86 + id) * 0.14 + sin(y * 4.4 - t * 1.11 + phi) * 0.125;
        const curl = y * (arm ? 11 : 7) - t * 1.64 + phi;
        const x = base * (1 - 0.58 * smoothstep(0, 1.3, y)) + size * (sway * y + sin(curl) * (arm ? 0.082 : 0.05));
        let px = cx + a * x - s * d;
        let py = cy + s * x + a * d;
        if (this.active) {
          const dx = px - this.pointerX, dy = py - this.pointerY;
          const push = exp(-(dx * dx + dy * dy) / (h * h * 0.012)) * smoothstep(0, 0.4, y);
          px += dx * push;
          py += dy * push;
        }
        const fade = (1 - smoothstep(0.58, 1, f)) * depth;
        const bead = pow(0.5 + 0.5 * cos(y * 14 - phase * 2 + phi), 7);
        const value = fade * ((arm ? 0.63 : 0.44) + 0.19 * sin(curl) + 0.32 * bead + flash * 0.32);
        // 口腕两侧是起伏的褶边，中间半透明。
        const spread = arm ? (0.035 + 0.085 * abs(cos(curl))) * size * (1 - f) : 0;
        const col = px - 0.5, row = Math.floor(py / aspect);
        for (let c = Math.floor(col - spread); c <= Math.ceil(col + spread); c++) {
          const delta = abs(c - col) - spread;
          const weight = delta > 0 ? 1 - delta * 0.9 : 0.6 + 0.4 * exp(delta * 2);
          const glyph = arm || bead > 0.8 ? undefined : SILK[Math.floor(hash3(c, row, j) * SILK.length)];
          this.plot(c, row, value * weight, palette, glyph);
        }
      }
    }

    // 在倾斜的局部坐标系里投影半透明的伞。经线绕向两侧，伞缘分成前后两层。
    const reach = radius * 1.8;
    for (let r = Math.max(0, Math.floor((cy - reach) / aspect)); r <= Math.min(this.g.rows - 1, (cy + reach) / aspect); r++) {
      for (let c = Math.max(0, Math.floor(cx - reach)); c <= Math.min(w - 1, cx + reach); c++) {
        const dx = c + 0.5 - cx, dy = (r + 0.5) * aspect - cy;
        const x = (a * dx + s * dy) / radius, y = (a * dy - s * dx) / radius;
        const halo = exp(-1.52 * (x * x + (y + 0.22) ** 2)) * depth * (0.76 + pulse * 0.24 + flash);
        const i = (r * w + c) * 4;
        this.g.bg[i] += halo * (bell === PEARL ? 65 : bell === IRIS ? 32 : 0);
        this.g.bg[i + 1] += halo * (bell === ICE ? 48 : 9);
        this.g.bg[i + 2] += halo * 70;
        const dist = sqrt(x * x + (Math.min(0, y) / tall) ** 2);
        if (dist > 1.03) continue;
        const z = sqrt(Math.max(0, 1 - x * x));
        const theta = Math.atan2(x, sqrt(Math.max(0, 1 - dist * dist)));
        const rib = theta * 16 + sin(phase - y * 5) * 0.45;
        const lip = 0.17 * z + 0.052 * cos(rib) + 0.025 * sin(2 * rib + phase);
        if (y > lip + 0.045) continue;
        const vein = pow(0.5 + 0.5 * cos(rib), 4);
        const rim = exp(-35 * abs(dist - 0.98));
        const hem = exp(-22 * abs(y - lip)) + 0.54 * exp(-30 * abs(y + 0.17 * z));
        const lace = sin(x * 17 + y * 8 + phase * 0.44);
        const core = exp(-10 * (x * x + (y + 0.2) ** 2)) * (0.6 + 0.4 * lace);
        const grain = hash3(c, r, id);
        let value = 0.12 + 0.29 * dist + 0.15 * (-y - x) + 0.36 * vein + 0.63 * rim + 0.86 * hem + 0.58 * core;
        value += 0.14 * (grain - 0.5) + 0.09 * pulse + flash * (0.14 + 0.25 * vein);
        value *= (1 - smoothstep(0.99, 1.03, dist)) * (1 - smoothstep(lip, lip + 0.045, y));
        this.plot(c, r, depth * value, y > -0.09 + 0.052 * lace || core > 0.46 ? silk : bell);
      }
    }
  }
}
