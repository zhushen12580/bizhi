// 自检：npm run check。覆盖轮换时序、格子尺寸、各视角写格与长时间模拟的稳定性。
import assert from "node:assert/strict";
import { CELL_H, CELL_W, Creatures } from "./creatures";
import { Grid, gridSize } from "./grid";
import { rotationAt } from "./rotation";
import { above, horizon, shootStar, side, surfaceToWorld } from "./scenes";
import { clamp } from "./sim/math";
import { World } from "./sim/world";

const MIN = 60_000;
assert.equal(rotationAt(0, 10 * MIN, 1500, 3).view, 0);
assert.equal(rotationAt(0, 10 * MIN, 1500, 3).fade, 0);
assert.equal(rotationAt(5 * MIN, 10 * MIN, 1500, 3).fade, 1);
assert.equal(rotationAt(10 * MIN - 750, 10 * MIN, 1500, 3).fade, 0.5);
assert.equal(rotationAt(10 * MIN + 1, 10 * MIN, 1500, 3).view, 1);
assert.equal(rotationAt(30 * MIN + 1, 10 * MIN, 1500, 3).view, 0);

for (const [w, h] of [[1920, 1080], [2880, 1920], [3840, 2160], [5120, 1440]]) {
  const s = gridSize(w, h);
  assert.ok(s.cols * s.cellW >= w && s.rows * s.cellH >= h, "格子必须铺满画布");
  assert.ok(Math.abs(s.cols * s.rows - 8400) < 1500, `格数应与分辨率无关：${w}x${h} 得到 ${s.cols * s.rows}`);
}

const g = new Grid(4, 2);
g.put(-1, 0, 65, 0xffffff);
g.put(4, 0, 65, 0xffffff);
g.put(0, 2, 65, 0xffffff);
assert.ok(g.fg.every((v) => v === 0), "越界写入必须被忽略");
g.block(3, 1, 65, 0x010203, 0x040506);
assert.deepEqual([...g.fg.slice(28, 32)], [1, 2, 3, 65]);
assert.deepEqual([...g.bg.slice(28, 32)], [4, 5, 6, 255]);

const { cols, rows } = gridSize(1920, 1080);
const W = cols * CELL_W, H = rows * CELL_H;
const on = surfaceToWorld(W / 2, H, W, H);
assert.ok(on && Math.abs(on.x - W / 2) < 1e-6 && Math.abs(on.y - H) < 1e-6, "屏幕底部中央对应世界底部中央");
assert.equal(surfaceToWorld(W / 2, 0, W, H), null, "水平线以上不是水面");

const scenes = [
  ["side", side, { flat: true }],
  ["above", above, {}],
  ["horizon", horizon, {}],
] as const;
for (const [name, paint, options] of scenes) {
  const grid = new Grid(cols, rows);
  const life = new Creatures(cols, rows);
  const world = new World([{ kind: "classic", size: 1.5 }, { kind: "hammerhead", size: 0.8 }, { kind: "tiger", size: 0.85 }, { kind: "mako", size: 1.1 }, { kind: "thresher", size: 0.7 }]);
  const offScreen = new Map<number, number>();
  Object.assign(world, options);
  world.resize(W, H, CELL_W, CELL_H);
  if (name === "side") assert.ok(world.sharks.every((sh) => Math.abs(Math.sin(sh.heading)) < 1e-9), "水下视角的鲨鱼必须水平起步");
  // 模拟 10 分钟（一场的时长），鲨鱼和鱼都不能飞出画面或出现 NaN。
  for (let i = 0; i < 36000; i++) {
    world.step(1 / 60);
    // 鲨鱼可以短暂探出画面，但必须很快回来，否则海里会长时间没有鲨鱼。
    for (const sh of world.sharks) {
      const x = sh.nodes[0], y = sh.nodes[1];
      assert.ok(Math.max(-x, x - W, -y, y - H) < 500, `${name}: ${sh.kind} 游出画面太远 (${x.toFixed(0)}, ${y.toFixed(0)})`);
      let visible = false;
      for (let k = 0; k < sh.nodes.length && !visible; k += 2) {
        visible = sh.nodes[k] >= 0 && sh.nodes[k] <= W && sh.nodes[k + 1] >= 0 && sh.nodes[k + 1] <= H;
      }
      const away = visible ? 0 : (offScreen.get(sh.id) ?? 0) + 1 / 60;
      offScreen.set(sh.id, away);
      assert.ok(away < 15, `${name}: ${sh.kind} 整条在画面外超过 15 秒`);
    }
    if (i % 600 === 0) {
      life.update(world, 1 / 30, name === "side", name === "horizon");
      grid.clear();
      paint(grid, world.time, life, world);
      if (name !== "horizon") life.paint(grid, world.time);
      for (const sh of world.sharks) {
        assert.ok(Number.isFinite(sh.nodes[0]) && Number.isFinite(sh.nodes[1]), `${name}: 鲨鱼坐标无效`);
      }
      assert.ok(world.fish.every((f) => Number.isFinite(f.x) && Number.isFinite(f.y)), `${name}: 鱼坐标无效`);
      assert.ok(world.fish.some((f) => f.alive), `${name}: 鱼被吃光且没有补充`);
    }
  }
  let filled = 0;
  for (let i = 3; i < grid.fg.length; i += 4) if (grid.fg[i] > 32) filled++;
  const minFill = name === "horizon" ? 0.5 : 0.8;
  assert.ok(filled / (cols * rows) > minFill, `${name}: 字符覆盖率只有 ${(filled / (cols * rows)).toFixed(2)}`);
}

// 交互：物理过程带随机，每种情形跑多轮，偶尔失败也会被发现。
const nearestNode = (nodes: Float32Array, x: number, y: number) => {
  let best = Infinity;
  for (let k = 0; k < nodes.length; k += 2) best = Math.min(best, Math.hypot(nodes[k] - x, nodes[k + 1] - y));
  return best;
};
for (const flat of [false, true]) {
  for (let round = 0; round < 20; round++) {
    const lone = new World([{ kind: "classic", size: 1 }], 0);
    lone.flat = flat;
    lone.resize(W, H, CELL_W, CELL_H);
    for (let i = 0; i < 240; i++) lone.step(1 / 60);
    const sh = lone.sharks[0];

    // 点水面：鲨鱼游过来查看，到达后不再被吸引。
    const candidates = [[300, 0], [-300, 0], [0, 300], [0, -300]].map(([dx, dy]) => ({
      x: clamp(sh.nodes[0] + dx, 60, W - 60),
      y: clamp(sh.nodes[1] + dy, 60, H - 60),
    }));
    const food = candidates.reduce((a, b) => (nearestNode(sh.nodes, a.x, a.y) >= nearestNode(sh.nodes, b.x, b.y) ? a : b));
    const foodX = food.x, foodY = food.y;
    assert.equal(lone.click(foodX, foodY), "water", "离鲨鱼很远的点击算点水面");
    const start = Math.hypot(sh.nodes[0] - foodX, sh.nodes[1] - foodY);
    let closest = start;
    for (let i = 0; i < 480; i++) {
      lone.step(1 / 60);
      closest = Math.min(closest, Math.hypot(sh.nodes[0] - foodX, sh.nodes[1] - foodY));
    }
    assert.ok(closest < start * 0.5, `flat=${flat}: 鲨鱼应该游向点击处，起点 ${start.toFixed(0)}，最近 ${closest.toFixed(0)}`);

    // 点鲨鱼：立刻加速，并且离开点击处。
    const hitX = sh.nodes[20], hitY = sh.nodes[21];
    const before = sh.speed;
    assert.equal(lone.click(hitX, hitY), "shark", "点在鲨鱼身上算点鲨鱼");
    assert.ok(sh.speed > before && sh.speed > 60, `flat=${flat}: 受惊要立刻加速，速度 ${sh.speed.toFixed(0)}`);
    for (let i = 0; i < 150; i++) lone.step(1 / 60);
    assert.ok(nearestNode(sh.nodes, hitX, hitY) > 40, `flat=${flat}: 受惊后要游离点击处`);
  }
}

const emptyWorld = () => {
  const w = new World([], 0);
  w.resize(W, H, CELL_W, CELL_H);
  return w;
};
const energySum = (life: Creatures) => life.energy.reduce((a, b) => a + b, 0);

// 鼠标不动不起涟漪，划过才有。
{
  const w = emptyWorld();
  const life = new Creatures(cols, rows);
  w.pointer.active = true;
  w.pointer.x = 500;
  w.pointer.y = 400;
  for (let i = 0; i < 30; i++) life.update(w, 1 / 30, false, false);
  assert.ok(energySum(life) < 1e-6, "鼠标静止不应产生涟漪");
  for (let i = 0; i < 10; i++) {
    w.pointer.x += 40;
    life.update(w, 1 / 30, false, false);
  }
  assert.ok(energySum(life) > 1, "鼠标划过应该留下涟漪");
}

// 俯瞰和夜海点击后涟漪向外扩散；水下改成气泡且不起涟漪。
{
  const w = emptyWorld();
  const life = new Creatures(cols, rows);
  w.click(800, 600);
  for (let i = 0; i < 15; i++) {
    w.step(1 / 30);
    life.update(w, 1 / 30, false, false);
  }
  const ringRow = Math.floor(600 / CELL_H);
  let outer = 0;
  for (let x = 800 + 80; x < 800 + 200; x += CELL_W) outer = Math.max(outer, life.energy[ringRow * cols + Math.floor(x / CELL_W)]);
  assert.ok(outer > 0.1, `0.5 秒后涟漪应已扩散到外圈，最大值 ${outer.toFixed(3)}`);

  const bubbleWorld = emptyWorld();
  const bubbleLife = new Creatures(cols, rows);
  bubbleWorld.click(800, 600);
  for (let i = 0; i < 15; i++) {
    bubbleWorld.step(1 / 30);
    bubbleLife.update(bubbleWorld, 1 / 30, true, false);
  }
  const bubbleGrid = new Grid(cols, rows);
  bubbleLife.paint(bubbleGrid, bubbleWorld.time);
  let bubbles = 0;
  for (let i = 3; i < bubbleGrid.fg.length; i += 4) if ("oO.".includes(String.fromCharCode(bubbleGrid.fg[i]))) bubbles++;
  assert.ok(bubbles >= 3, `水下点击应冒出气泡，只有 ${bubbles} 个`);
  for (let i = 0; i < 300; i++) {
    bubbleWorld.step(1 / 30);
    bubbleLife.update(bubbleWorld, 1 / 30, true, false);
  }
  bubbleGrid.clear();
  bubbleLife.paint(bubbleGrid, bubbleWorld.time);
  assert.ok(bubbleGrid.fg.every((v) => v === 0), "气泡应在几秒后消失");
}

// 夜海点天空：流星只存在一小会儿。
{
  const w = emptyWorld();
  const life = new Creatures(cols, rows);
  life.update(w, 1 / 30, false, true);
  const cells = (t: number) => {
    const g2 = new Grid(cols, rows);
    horizon(g2, t, life, w);
    let n = 0;
    for (let i = 3; i < g2.fg.length; i += 4) if (g2.fg[i] > 32) n++;
    return n;
  };
  // 星星亮度随时间变化但字符不变，所以字符格数可以直接比较。
  const quiet = cells(100.3);
  shootStar(Math.floor(cols * 0.5), 2, 100);
  assert.ok(cells(100.3) > quiet, "流星应该多画出字符");
  assert.equal(cells(105), quiet, "流星应该很快消失");
}

console.log("check ok");
