import { World, type SharkSpec } from "./sim/world";
import { CELL_H, CELL_W, Creatures } from "./creatures";
import { Grid, GridRenderer, gridSize } from "./grid";
import { JellySea } from "./jelly";
import { Rotation } from "./rotation";
import { above, horizon, shootStar, side, surfaceToWorld } from "./scenes";

const STEP = 1 / 60;
const FRAME_MS = 33;
const OVERLAY_OPACITY = 0.25;
const OVERLAY_SHARK_COUNT = 2;
const PERIOD_MS = Number(new URLSearchParams(location.search).get("rotate")) || 10 * 60 * 1000;

type SharkView = "side" | "above" | "horizon";
type View = "jelly" | SharkView;
const SHARKS: Record<SharkView, SharkSpec[]> = {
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
type HostMessage = { next?: boolean; scene?: number; paused?: boolean; x?: number; y?: number; over?: boolean; click?: boolean };
type MacHost = { scene: number; paused: boolean; receive?: (data: HostMessage) => void };

// 宿主在覆盖层窗口里打开页面前会设置这个标记。?overlay 只用于在浏览器里调试。
const overlay = !!(window as unknown as { bizhiOverlay?: boolean }).bizhiOverlay || new URLSearchParams(location.search).has("overlay");
const bridge = (window as unknown as { chrome?: { webview?: WebViewBridge } }).chrome?.webview;
const mac = (window as unknown as { bizhiMac?: MacHost }).bizhiMac;
const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const views: View[] = overlay ? ["side", "above", "horizon"] : ["jelly", "side", "above", "horizon"];
const rotation = new Rotation(views.length, PERIOD_MS);
const initialScene = mac?.scene ?? Number(canvas.dataset.start);
if (initialScene >= 0 && initialScene < views.length) rotation.select(initialScene, true);
const preview = !bridge && !mac && !overlay;
const bar = document.querySelector("nav")!;
const buttons = Array.from(bar.querySelectorAll<HTMLButtonElement>("button[data-scene]"));
const worlds: Record<SharkView, World> = {
  side: new World(SHARKS.side.slice(0, overlay ? OVERLAY_SHARK_COUNT : undefined)),
  above: new World(SHARKS.above.slice(0, overlay ? OVERLAY_SHARK_COUNT : undefined)),
  horizon: new World(SHARKS.horizon.slice(0, overlay ? OVERLAY_SHARK_COUNT : undefined)),
};
worlds.side.flat = true;

if (overlay) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
}
const renderer = new GridRenderer(canvas, getComputedStyle(canvas).fontFamily, overlay ? OVERLAY_OPACITY : 0);
let grid: Grid;
let life: Creatures;
let sea: JellySea;
let cellW = 13, cellH = 19;
let shown: View;
let jellyTime = 0;
let last = 0, acc = 0, animation = 0;
let paused = mac?.paused ?? matchMedia("(prefers-reduced-motion: reduce)").matches;

function resize() {
  const width = Math.round(innerWidth * devicePixelRatio);
  const height = Math.round(innerHeight * devicePixelRatio);
  if (width < 1 || height < 1) return;
  shown = views[rotation.view];
  if (preview) updateControls();
  const cells = overlay ? 8400 : shown === "side" || shown === "above" ? 14400 : 21500;
  const size = gridSize(width, height, cells);
  cellW = size.cellW;
  cellH = size.cellH;
  grid = new Grid(size.cols, size.rows);
  renderer.resize(grid, cellW, cellH, width, height);
  if (shown === "jelly") {
    sea = new JellySea(grid, cellH / cellW);
  } else {
    const world = worlds[shown];
    life = new Creatures(size.cols, size.rows);
    world.pointer.active = false;
    world.resize(size.cols * CELL_W, size.rows * CELL_H, CELL_W, CELL_H);
    if (!world.time) for (let i = 0; i < 90; i++) world.step(STEP);
  }
}

function pointer(px: number, py: number, over: boolean, click: boolean) {
  if (paused || !grid) return;
  if (shown === "jelly") {
    sea.pointer(px / cellW, py / cellW, over, click);
    return;
  }
  const world = worlds[shown];
  const x = (px / cellW) * CELL_W, y = (py / cellH) * CELL_H;
  const at = shown === "horizon" ? surfaceToWorld(x, y, grid.cols * CELL_W, grid.rows * CELL_H) : { x, y };
  world.pointer.active = over && !!at;
  if (over && at) {
    world.pointer.x = at.x;
    world.pointer.y = at.y;
    if (click) world.click(at.x, at.y);
  } else if (over && click && shown === "horizon") {
    shootStar(Math.floor(px / cellW), Math.floor(py / cellH), world.time);
  }
}

function draw(dt: number) {
  if (!grid || shown !== views[rotation.view]) resize();
  if (!grid) return;
  grid.clear();
  if (shown === "jelly") {
    jellyTime += dt;
    sea.draw(jellyTime, dt);
  } else {
    const world = worlds[shown];
    acc += dt;
    while (acc >= STEP) {
      world.step(STEP);
      acc -= STEP;
    }
    const surface = shown === "horizon" && !overlay;
    life.update(world, dt, shown === "side", surface);
    if (overlay) life.paintSharks(grid, world.time, true);
    else {
      if (shown === "side") side(grid, world.time, life);
      else if (shown === "above") above(grid, world.time, life);
      else horizon(grid, world.time, life, world);
      if (!surface) life.paint(grid, world.time);
    }
  }
  renderer.draw(grid, rotation.fade);
}

function frame(now: number) {
  animation = requestAnimationFrame(frame);
  if (now - last < FRAME_MS - 4) return;
  // 限幅后暂停期间不累计时间，恢复时不会突然换场或快进。
  const dt = Math.min(0.1, last ? (now - last) / 1000 : STEP);
  last = now;
  rotation.tick(dt * 1000);
  draw(dt);
}

function select(scene?: number) {
  if (scene === undefined) rotation.next(paused);
  else rotation.select(scene, paused);
  if (paused) draw(0);
  if (preview) updateControls();
}

function setPaused(value: boolean) {
  if (value === paused) return;
  paused = value;
  if (paused) {
    cancelAnimationFrame(animation);
    if (rotation.fade < 1 || views[rotation.target] !== shown) {
      rotation.finish();
      draw(0);
    }
  } else {
    last = 0;
    animation = requestAnimationFrame(frame);
  }
}

function receive(data: HostMessage) {
  if (data.paused !== undefined) setPaused(data.paused);
  if (data.next || data.scene !== undefined) select(data.scene);
  if (data.x !== undefined && data.y !== undefined) pointer(data.x, data.y, !!data.over, !!data.click);
}
bridge?.addEventListener("message", ({ data }) => receive(data));
canvas.addEventListener("pointermove", (e) => pointer(e.clientX * devicePixelRatio, e.clientY * devicePixelRatio, true, false), { passive: true });
canvas.addEventListener("pointerdown", (e) => pointer(e.clientX * devicePixelRatio, e.clientY * devicePixelRatio, true, true));
canvas.addEventListener("pointerleave", () => pointer(0, 0, false, false));
addEventListener("resize", () => {
  resize();
  if (paused) draw(0);
});

function updateControls() {
  for (const button of buttons) {
    const index = Number(button.dataset.scene);
    button.classList.toggle("current", index === rotation.target);
    button.setAttribute("aria-pressed", String(index === (rotation.fixed ? rotation.target : -1)));
  }
  const play = document.querySelector("#play") as HTMLButtonElement;
  play.title = paused ? "播放 (空格)" : "暂停 (空格)";
  play.setAttribute("aria-label", play.title);
  play.querySelector("path")!.setAttribute("d", paused ? "M7 4l12 8-12 8Z" : "M8 5v14M16 5v14");
}

// 只有单独打开网页预览时显示控制栏，桌面模式交给宿主。
if (preview) {
  let hideTimer: number;
  function reveal() {
    bar.classList.add("visible");
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => bar.classList.remove("visible"), 3600);
  }
  function togglePlay() {
    setPaused(!paused);
    updateControls();
    reveal();
  }
  bar.hidden = false;
  reveal();
  bar.addEventListener("pointermove", reveal);
  canvas.addEventListener("pointermove", e => { if (e.clientY > innerHeight - 100) reveal(); });
  canvas.addEventListener("pointerdown", e => { if (e.pointerType === "touch") reveal(); });
  for (const button of buttons) button.onclick = () => select(Number(button.dataset.scene));
  document.querySelector("#play")!.addEventListener("click", togglePlay);
  const fullscreen = document.querySelector("#fullscreen") as HTMLButtonElement;
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  addEventListener("keydown", e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (e.key === " " && !(e.target instanceof HTMLButtonElement)) togglePlay();
    else if (e.key === "n") select();
    else if (/^[0-4]$/.test(e.key)) select(Number(e.key) - 1);
    else return;
    reveal();
  });
}
if (overlay && !bridge) addEventListener("keydown", e => { if (e.key === "n") select(); });

draw(0);
if (mac) mac.receive = receive;
if (!paused) animation = requestAnimationFrame(frame);
