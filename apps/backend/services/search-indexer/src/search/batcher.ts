/**
 * Collects items and hands them to `flush` in one call, when `maxSize` items
 * are waiting or `maxWaitMs` after the first one arrived, whichever is first.
 * Each add() resolves when its batch was written, so the queue acks a message
 * only once its document is stored (and redelivers it if the write fails).
 */
export class Batcher<T> {
  private items: T[] = [];
  private waiters: { resolve: () => void; reject: (error: unknown) => void }[] = [];
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly flush: (items: T[]) => Promise<void>,
    private readonly maxSize = 25,
    private readonly maxWaitMs = 500,
    private readonly onSizeChange: (size: number) => void = () => undefined,
  ) {}

  get size() {
    return this.items.length;
  }

  add(item: T): Promise<void> {
    const done = new Promise<void>((resolve, reject) => this.waiters.push({ resolve, reject }));
    this.items.push(item);
    this.onSizeChange(this.items.length);
    if (this.items.length >= this.maxSize) void this.drain();
    else this.timer ??= setTimeout(() => void this.drain(), this.maxWaitMs);
    return done;
  }

  async drain() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const items = this.items;
    const waiters = this.waiters;
    this.items = [];
    this.waiters = [];
    this.onSizeChange(0);
    if (!items.length) return;
    try {
      await this.flush(items);
      waiters.forEach((waiter) => waiter.resolve());
    } catch (error) {
      waiters.forEach((waiter) => waiter.reject(error));
    }
  }
}
