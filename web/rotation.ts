/** 按累计运行时间算当前视角和淡入淡出亮度（换场时先暗到底再亮起）。 */
export function rotationAt(runMs: number, periodMs: number, fadeMs: number, views: number) {
  const round = Math.floor(runMs / periodMs);
  const into = runMs - round * periodMs;
  return { view: round % views, fade: Math.min(1, into / fadeMs, (periodMs - into) / fadeMs) };
}
