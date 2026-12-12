/** 自动轮换按运行时间计时。手动切换也在全暗处换场，连续选择只执行最后一次。 */
export class Rotation {
  view = 0;
  fade = 1;
  fixed = false;
  private pending = -1;
  private elapsed = 0;
  private fadeMs = 1500;

  constructor(private count: number, private period: number) {}

  get target() {
    return this.pending < 0 ? this.view : this.pending;
  }

  finish() {
    this.elapsed = 0;
    this.view = this.target;
    this.pending = -1;
    this.fade = 1;
  }

  select(index: number, immediate = false) {
    this.fixed = index >= 0;
    this.elapsed = 0;
    this.pending = index === this.view ? -1 : index;
    this.fadeMs = 460;
    if (immediate) this.finish();
  }

  next(immediate = false) {
    this.select((this.target + 1) % this.count, immediate);
    this.fixed = false;
  }

  tick(ms: number) {
    this.elapsed += ms;
    const autoFade = Math.min(1500, this.period / 2);
    if (!this.fixed && this.pending < 0 && this.elapsed >= this.period - autoFade) {
      this.pending = (this.view + 1) % this.count;
      this.fadeMs = autoFade;
      ms = this.elapsed - (this.period - autoFade);
    }
    if (this.pending < 0) {
      this.fade = Math.min(1, this.fade + ms / this.fadeMs);
    } else {
      this.fade -= ms / this.fadeMs;
      if (this.fade <= 0) {
        this.view = this.pending;
        this.pending = -1;
        this.elapsed = 0;
        this.fade = 0;
      }
    }
  }
}
