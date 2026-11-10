// 所有上游请求共用的单并发闸门：同一时刻最多 1 个请求，相邻请求至少间隔 interval 毫秒。没有重试。
export class Gate {
  constructor(interval = 1000) { this.interval = interval; this.queue = Promise.resolve(); this.next = 0; this.blockedUntil = 0; }
  /** 当前任务没有真正访问网络（命中本地缓存）时调用：不占用下一次请求的间隔。 */
  refund() { this.next = 0; }
  block(ms = 1800000) { this.blockedUntil = Date.now() + ms; }
  get blocked() { return Date.now() < this.blockedUntil; }
  run(fn) {
    const job = this.queue.then(async () => {
      if (this.blocked) throw Error('上游访问受限，冷却30分钟；不会自动重试。');
      await new Promise(r => setTimeout(r, Math.max(0, this.next - Date.now())));
      this.next = Date.now() + this.interval;
      return fn();
    });
    this.queue = job.catch(() => {});
    return job;
  }
}
