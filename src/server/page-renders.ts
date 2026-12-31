/**
 * Keeps a burst of requests from jamming the server (loom21.com was down for about 10 minutes that way on 2026-12-31).
 * Rendering a page is work for the one thread that serves every store, and it goes on after its visitor has left. So:
 * the same page asked for many times at once is rendered once (`SharedRenders`), only a few pages render at the same
 * time, and the rest wait their turn or are told to try again (`RenderQueue`).
 */

/** Too many pages are waiting: answered with a 503 and Retry-After. */
export class BusyError extends Error {
  constructor() {
    super('Too many pages are waiting to be rendered');
  }
}

export interface RenderLimits {
  /** Pages rendering at once. Most of a render's time is spent waiting for the API, so more than one is faster. */
  running: number;
  /** Pages waiting, of all stores. */
  waiting: number;
  /** Pages waiting, of one store. */
  waitingPerStore: number;
  /** The longest a page waits for its turn. */
  maxWaitMs: number;
  /** After this a render no longer counts as running: a hanging API must not stop every other page. */
  maxRunMs: number;
}

export const RENDER_LIMITS: RenderLimits = { running: 24, waiting: 300, waitingPerStore: 100, maxWaitMs: 8_000, maxRunMs: 10_000 };

interface Waiting {
  wanted: () => boolean;
  start: () => void;
  leave: (error?: Error) => void;
}

export class RenderQueue {
  private running = 0;
  /** The waiting pages by store, the store whose turn is next first. */
  private readonly stores = new Map<string, Waiting[]>();

  constructor(private readonly limits: RenderLimits = RENDER_LIMITS) {}

  /**
   * Renders when it is this page's turn; the stores take turns. Null when nobody waits for the page any more
   * (`wanted`), so it isn't rendered at all. Throws BusyError when too many pages wait, or this one waited too long.
   */
  run<T>(store: string, wanted: () => boolean, render: () => Promise<T>): Promise<T | null> {
    if (this.running < this.limits.running && this.stores.size === 0) return this.start(render);
    if (!this.hasRoom(store)) {
      this.dropUnwanted();
      if (!this.hasRoom(store) && !this.makeRoom(store)) return Promise.reject(new BusyError());
    }
    return new Promise<T | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.remove(store, entry);
        entry.leave(new BusyError());
      }, this.limits.maxWaitMs);
      const entry: Waiting = {
        wanted,
        start: () => {
          clearTimeout(timer);
          this.start(render).then(resolve, reject);
        },
        leave: error => {
          clearTimeout(timer);
          if (error) reject(error);
          else resolve(null);
        },
      };
      const waiting = this.stores.get(store);
      if (waiting) waiting.push(entry);
      else this.stores.set(store, [entry]);
      this.next();
    });
  }

  private hasRoom(store: string): boolean {
    let all = 0;
    for (const waiting of this.stores.values()) all += waiting.length;
    return all < this.limits.waiting && this.waitingOf(store) < this.limits.waitingPerStore;
  }

  private waitingOf(store: string): number {
    return this.stores.get(store)?.length ?? 0;
  }

  /**
   * The queue is full: the store with the most pages waiting gives up its last one for a store with fewer, so a few busy
   * stores can't shut out a quiet one. False when this store has as many as any other.
   */
  private makeRoom(store: string): boolean {
    let most = store;
    for (const other of this.stores.keys()) if (this.waitingOf(other) > this.waitingOf(most)) most = other;
    if (this.waitingOf(store) >= this.limits.waitingPerStore || this.waitingOf(most) <= this.waitingOf(store) + 1) return false;
    const last = this.stores.get(most)!.at(-1)!;
    this.remove(most, last);
    last.leave(new BusyError());
    return true;
  }

  private async start<T>(render: () => Promise<T>): Promise<T> {
    this.running++;
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      this.running--;
      this.next();
    };
    const timer = setTimeout(release, this.limits.maxRunMs);
    try {
      return await render();
    } finally {
      release();
    }
  }

  private next(): void {
    while (this.running < this.limits.running) {
      const turn = this.stores.entries().next().value;
      if (!turn) return;
      const [store, waiting] = turn;
      const entry = waiting.shift()!;
      // To the back of the line, so a store with many pages waiting doesn't hold up the others.
      this.stores.delete(store);
      if (waiting.length) this.stores.set(store, waiting);
      if (entry.wanted()) entry.start();
      else entry.leave();
    }
  }

  private remove(store: string, entry: Waiting): void {
    const waiting = this.stores.get(store);
    const at = waiting?.indexOf(entry) ?? -1;
    if (!waiting || at < 0) return;
    waiting.splice(at, 1);
    if (!waiting.length) this.stores.delete(store);
  }

  private dropUnwanted(): void {
    for (const [store, waiting] of [...this.stores])
      for (const entry of [...waiting])
        if (!entry.wanted()) {
          this.remove(store, entry);
          entry.leave();
        }
  }
}

/** One render for everyone who asks for the same page while it is being made. */
export class SharedRenders<T> {
  private readonly current = new Map<string, { result: Promise<T>; wanted: (() => boolean)[] }>();

  /** `start` gets whether anyone at all still waits for the page. `joined`: the page is another request's render. */
  get(key: string, wanted: () => boolean, start: (anyoneWants: () => boolean) => Promise<T>): { result: Promise<T>; joined: boolean } {
    const making = this.current.get(key);
    if (making) {
      making.wanted.push(wanted);
      return { result: making.result, joined: true };
    }
    const all = [wanted];
    const result = start(() => all.some(w => w())).finally(() => this.current.delete(key));
    this.current.set(key, { result, wanted: all });
    return { result, joined: false };
  }
}
