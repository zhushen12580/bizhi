import { World, type SharkSpec } from "./sim/world";
import { CELL_H, CELL_W, Creatures } from "./creatures";
import { Grid, GridRenderer, gridSize } from "./grid";
import { rotationAt } from "./rotation";
import { above, horizon, shootStar, side, surfaceToWorld } from "./scenes";

const STEP = 1 / 60;
const FRAME_MS = 33;
const FADE_MS = 1500;
const OVERLAY_OPACITY = 0.25;
const PERIOD_MS = Number(new URLSearchParams(location.search).get("rotate")) || 10 * 60 * 1000;

type View = "side" | "above" | "horizon";
const VIEWS: View[] = ["side", "above", "horizon"];

const SHARKS: Record<View, SharkSpec[]> = {
  side: [
    { kind: "classic", size: 1.5 },
    { kind: "mako", size: 1.1 },
    { kind: "tiger", size: 0.85 },
  ],
  above: [
    { kind: "classic", size: 1 },
    { kind: "hammerhead", size: 0.85 },
    { kind: "tiger", size: 0.72 },
    { kind: "thresher", size: 0.8 },
  ],
  horizon: [
    { kind: "classic", size: 1 },
    { kind: "classic", size: 0.8 },
    { kind: "classic", size: 0.65 },
  ],
};

interface WebViewBridge {
  addEventListener(type: "message", listener: (e: { data: HostMessage }) => void): void;
}
type HostMessage = { next?: boolean; x?: number; y?: number; over?: boolean; click?: boolean };

const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const worlds: Record<View, World> = {
  side: new World(SHARKS.side),
  above: new World(SHARKS.above),
  horizon: new World(SHARKS.horizon),
};
worlds.side.flat = true;

// 宿主在覆盖层窗口里打开页面前会设置这个标记。?overlay 只用于在浏览器里调试。
const overlay = !!(window as unknown as { bizhiOverlay?: boolean }).bizhiOverlay || new URLSearchParams(location.search).has("overlay");
if (overlay) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
}
const renderer = new GridRenderer(canvas, getComputedStyle(canvas).fontFamily, overlay ? OVERLAY_OPACITY : 0);
let grid: Grid;
let life: Creatures;
let cellW = 13, cellH = 19;
let runMs = 0;

function resize() {
  const width = Math.round(innerWidth * devicePixelRatio);
  const height = Math.round(innerHeight * devicePixelRatio);
  if (width < 1 || height < 1) return;
  const size = gridSize(width, height);
  cellW = size.cellW;
  cellH = size.cellH;
  grid = new Grid(size.cols, size.rows);
  life = new Creatures(size.cols, size.rows);
  renderer.resize(grid, cellW, cellH, width, height);
  for (const view of VIEWS) {
    const first = worlds[view].width === 0;
    worlds[view].resize(size.cols * CELL_W, size.rows * CELL_H, CELL_W, CELL_H);
    if (first) for (let i = 0; i < 240; i++) worlds[view].step(STEP);
  }
}

const currentView = () => VIEWS[rotationAt(runMs, PERIOD_MS, FADE_MS, VIEWS.length).view];

/** 设备像素坐标转成当前视角的模拟世界坐标。 */
function toWorld(px: number, py: number) {
  const x = (px / cellW) * CELL_W, y = (py / cellH) * CELL_H;
  return currentView() === "horizon" ? surfaceToWorld(x, y, grid.cols * CELL_W, grid.rows * CELL_H) : { x, y };
}

function pointer(px: number, py: number, over: boolean, click: boolean) {
  const view = currentView();
  const world = worlds[view];
  const at = over ? toWorld(px, py) : null;
  world.pointer.active = !!at;
  if (at) {
    world.pointer.x = at.x;
    world.pointer.y = at.y;
    if (click) world.click(at.x, at.y);
  } else if (over && click && view === "horizon") {
    shootStar(Math.floor(px / cellW), Math.floor(py / cellH), world.time);
  }
}

/** 跳到下一场：直接进入本场淡出阶段，换场动画与自动轮换一致。 */
function next() {
  const round = Math.floor(runMs / PERIOD_MS);
  runMs = Math.max(runMs, (round + 1) * PERIOD_MS - FADE_MS);
}

const bridge = (window as unknown as { chrome?: { webview?: WebViewBridge } }).chrome?.webview;
bridge?.addEventListener("message", ({ data }) => {
  if (data.next) next();
  if (data.x !== undefined && data.y !== undefined) pointer(data.x, data.y, !!data.over, !!data.click);
});
// 桌面上由宿主转发鼠标；这些事件只在普通浏览器里调试时才会触发。
addEventListener("pointermove", (e) => pointer(e.clientX * devicePixelRatio, e.clientY * devicePixelRatio, true, false), { passive: true });
addEventListener("pointerdown", (e) => pointer(e.clientX * devicePixelRatio, e.clientY * devicePixelRatio, true, true));
addEventListener("keydown", (e) => { if (e.key === "n") next(); });
addEventListener("resize", resize);

function draw(view: View, world: World, dt: number, fade: number) {
  // 覆盖层只画鲨鱼，不画海和小鱼；夜海的鲨鱼平时由场景按透视画，这里改成和俯视一样直接画。
  const surface = view === "horizon" && !overlay;
  life.update(world, dt, view === "side", surface);
  grid.clear();
  if (overlay) life.paintSharks(grid, world.time);
  else {
    if (view === "side") side(grid, world.time, life);
    else if (view === "above") above(grid, world.time, life);
    else horizon(grid, world.time, life, world);
    if (!surface) life.paint(grid, world.time);
  }
  renderer.draw(grid, fade);
}

let last = 0, acc = 0, lastFrame = 0;
let shownView: View = VIEWS[0];
function frame(now: number) {
  requestAnimationFrame(frame);
  if (now - lastFrame < FRAME_MS - 4) return;
  lastFrame = now;
  // 限幅后暂停期间不累计时间，恢复时不会突然换场或快进。
  const dt = Math.min(0.1, last ? (now - last) / 1000 : STEP);
  last = now;
  runMs += dt * 1000;
  acc += dt;
  const { view: index, fade } = rotationAt(runMs, PERIOD_MS, FADE_MS, VIEWS.length);
  const view = VIEWS[index];
  const world = worlds[view];
  // 各视角时钟独立，尾迹、涟漪和气泡不能带到下一场；此刻正好淡到全黑，清空看不出来。
  if (view !== shownView) life = new Creatures(grid.cols, grid.rows);
  shownView = view;
  while (acc >= STEP) {
    world.step(STEP);
    acc -= STEP;
  }
  draw(view, world, dt, fade);
}

function still() {
  const view = VIEWS[Math.floor(Date.now() / PERIOD_MS) % VIEWS.length];
  draw(view, worlds[view], STEP, 1);
  setTimeout(still, 60 * 1000);
}

resize();
if (matchMedia("(prefers-reduced-motion: reduce)").matches) still();
else requestAnimationFrame(frame);
