/** 字符格缓冲与 WebGL 绘制：场景只写数组，整屏字符只需一次绘制调用。 */

// 无论分辨率多高都保持这个格数，CPU 开销和画面比例都不随屏幕变化。
const CELL_ASPECT = 1.45;
const SEA: [number, number, number] = [2 / 255, 7 / 255, 13 / 255];

export function gridSize(width: number, height: number, target = 8400) {
  const cellW = Math.max(6, Math.round(Math.sqrt((width * height) / target / CELL_ASPECT)));
  const cellH = Math.round(cellW * CELL_ASPECT);
  return { cellW, cellH, cols: Math.ceil(width / cellW), rows: Math.ceil(height / cellH) };
}

export const code = (c: string) => c.charCodeAt(0);

export class Grid {
  /** 每格 RGBA：字符颜色 + A 通道存字符码。 */
  readonly fg: Uint8Array;
  /** 每格 RGBA：环境光，A 为 255 时改用有硬边的色块（覆盖层）。 */
  readonly bg: Uint8Array;

  constructor(readonly cols: number, readonly rows: number) {
    this.fg = new Uint8Array(cols * rows * 4);
    this.bg = new Uint8Array(cols * rows * 4);
  }

  clear() {
    this.fg.fill(0);
    this.bg.fill(0);
  }

  put(col: number, row: number, ch: number, rgb: number) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    const i = (row * this.cols + col) * 4;
    this.fg[i] = rgb >> 16;
    this.fg[i + 1] = (rgb >> 8) & 255;
    this.fg[i + 2] = rgb & 255;
    this.fg[i + 3] = ch;
  }

  light(i: number, r: number, g: number, b: number) {
    this.bg[4 * i] = r;
    this.bg[4 * i + 1] = g;
    this.bg[4 * i + 2] = b;
  }

  block(col: number, row: number, ch: number, rgb: number, back: number) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return;
    this.put(col, row, ch, rgb);
    const i = (row * this.cols + col) * 4;
    this.bg[i] = back >> 16;
    this.bg[i + 1] = (back >> 8) & 255;
    this.bg[i + 2] = back & 255;
    this.bg[i + 3] = 255;
  }
}

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uFg, uBg, uAtlas;
uniform ivec2 uCell;
uniform int uHeight;
uniform float uFade;
uniform float uOpacity;
uniform vec3 uSea;
out vec4 color;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  p.y = uHeight - 1 - p.y;
  ivec2 cell = p / uCell;
  ivec2 local = p - cell * uCell;
  vec4 fg = texelFetch(uFg, cell, 0);
  vec4 bg = texelFetch(uBg, cell, 0);
  int ch = int(fg.a * 255.0 + 0.5);
  float mask = ch > 32 ? texelFetch(uAtlas, ivec2((ch - 32) * uCell.x + local.x, local.y), 0).a : 0.0;
  bool hasBack = bg.a > 0.5 && local.x > 0 && local.y > 0;
  if (uOpacity > 0.0) {
    vec3 ink = mix(hasBack ? bg.rgb : uSea, fg.rgb, mask);
    // 覆盖层：只有字符和鲨鱼身体有颜色，其余完全透明（输出预乘 alpha）。
    // 同一个颜色要在深色和浅色软件上都看得见，所以把海提亮到中间亮度，鲨鱼再稍微实一点。
    float peak = max(max(ink.r, ink.g), ink.b);
    vec3 tone = hasBack ? ink : ink / max(peak, 0.001) * max(peak, 0.7);
    float alpha = (hasBack ? 1.6 : mask) * uOpacity * uFade;
    color = vec4(tone * alpha, alpha);
  } else {
    // 只在格子分辨率下生成两种尺度的光晕，字形本身始终逐像素采样。
    vec2 uv = (vec2(p) + 0.5) / vec2(uCell * textureSize(uFg, 0));
    vec3 glow = textureLod(uFg, uv, 1.1).rgb * 0.24 + textureLod(uFg, uv, 3.35).rgb * 0.16;
    vec3 base = uSea + texture(uBg, uv).rgb + glow * glow * 1.7 + glow * 0.24;
    vec3 ink = mix(base, max(base, fg.rgb), mask);
    color = vec4(mix(uSea, ink, uFade), 1.0);
  }
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("无法创建着色器");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "着色器编译失败");
  return shader;
}

export class GridRenderer {
  private gl: WebGL2RenderingContext;
  private textures: WebGLTexture[];
  private uFade: WebGLUniformLocation | null;
  private uCell: WebGLUniformLocation | null;
  private uHeight: WebGLUniformLocation | null;

  /** opacity 为 0 时是不透明的壁纸，大于 0 时背景全透明、字符按此不透明度叠在下层之上。 */
  constructor(private canvas: HTMLCanvasElement, private fontFamily: string, private opacity = 0) {
    const gl = canvas.getContext("webgl2", { alpha: opacity > 0, antialias: false, depth: false, powerPreference: "low-power" });
    if (!gl) throw new Error("需要 WebGL2");
    this.gl = gl;
    const program = gl.createProgram();
    if (!program) throw new Error("无法创建着色器程序");
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "着色器链接失败");
    gl.useProgram(program);
    gl.bindVertexArray(gl.createVertexArray());
    this.uFade = gl.getUniformLocation(program, "uFade");
    this.uCell = gl.getUniformLocation(program, "uCell");
    this.uHeight = gl.getUniformLocation(program, "uHeight");
    gl.uniform3fv(gl.getUniformLocation(program, "uSea"), SEA);
    gl.uniform1f(gl.getUniformLocation(program, "uOpacity"), opacity);
    this.textures = ["uFg", "uBg", "uAtlas"].map((name, unit) => {
      const texture = gl.createTexture();
      if (!texture) throw new Error("无法创建纹理");
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const filter = unit === 2 ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, !opacity && unit === 0 ? gl.LINEAR_MIPMAP_LINEAR : filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
      return texture;
    });
  }

  resize(grid: Grid, cellW: number, cellH: number, width: number, height: number) {
    const { gl, canvas } = this;
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2i(this.uCell, cellW, cellH);
    gl.uniform1i(this.uHeight, height);
    for (const unit of [0, 1]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, grid.cols, grid.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas(cellW, cellH));
  }

  /** 把 ASCII 可见字符画成一行，着色器按字符码取用。 */
  private atlas(cellW: number, cellH: number) {
    const sheet = document.createElement("canvas");
    sheet.width = cellW * 95;
    sheet.height = cellH;
    const g = sheet.getContext("2d");
    if (!g) throw new Error("无法创建字符图集");
    g.font = `600 ${Math.round(cellH * (this.opacity ? 0.74 : 0.9))}px ${this.fontFamily}`;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillStyle = "#fff";
    const baseline = Math.round((cellH + g.measureText("M").actualBoundingBoxAscent) / 2);
    for (let i = 1; i < 95; i++) g.fillText(String.fromCharCode(32 + i), i * cellW + cellW / 2, baseline, cellW);
    return sheet;
  }

  draw(grid: Grid, fade: number) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, grid.cols, grid.rows, gl.RGBA, gl.UNSIGNED_BYTE, grid.fg);
    if (!this.opacity) gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, grid.cols, grid.rows, gl.RGBA, gl.UNSIGNED_BYTE, grid.bg);
    gl.uniform1f(this.uFade, fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
