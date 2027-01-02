export interface KeepRules {
  /** How long an answer is good. */
  freshMs: number;
  /** How long past that it may still stand in when a new one can't be made. */
  staleMs: number;
  /** After a failed try, how long the old answer serves before the next one: an outage isn't asked about on every request. */
  retryMs: number;
  /** The most answers kept; the one unused for longest goes first. */
  max: number;
}

interface Kept<T> {
  value: T;
  /** Good until here; then a new one is made. */
  until: number;
  /** May stand in for a failed one until here. */
  staleUntil: number;
}

/**
 * What the server keeps per store (the sitemap, the journal's feed, whether it is a demo): made once for everyone asking
 * at the same moment, the old one again when a new one can't be made, and never more than `max` of them, since in hosted
 * mode one process answers for every store.
 */
export class KeptAnswers<T> {
  private readonly kept = new Map<string, Kept<T>>();
  private readonly making = new Map<string, Promise<T>>();

  constructor(
    private readonly rules: KeepRules,
    private readonly now: () => number = Date.now,
    /** Failures no old answer may cover (the store is gone). */
    private readonly final: (error: unknown) => boolean = () => false,
  ) {}

  async get(key: string, make: () => Promise<T>): Promise<T> {
    const hit = this.kept.get(key);
    if (hit) {
      // Used last: the newest in the map's order.
      this.kept.delete(key);
      this.kept.set(key, hit);
      if (hit.until > this.now()) return hit.value;
    }
    let making = this.making.get(key);
    if (!making) {
      making = this.renew(key, make).finally(() => this.making.delete(key));
      this.making.set(key, making);
    }
    return making;
  }

  private async renew(key: string, make: () => Promise<T>): Promise<T> {
    try {
      const value = await make();
      const until = this.now() + this.rules.freshMs;
      this.kept.delete(key);
      this.kept.set(key, { value, until, staleUntil: until + this.rules.staleMs });
      for (const oldest of this.kept.keys()) {
        if (this.kept.size <= this.rules.max) break;
        this.kept.delete(oldest);
      }
      return value;
    } catch (e) {
      const old = this.kept.get(key);
      if (!old) throw e;
      if (this.final(e) || old.staleUntil <= this.now()) {
        this.kept.delete(key);
        throw e;
      }
      old.until = this.now() + this.rules.retryMs;
      return old.value;
    }
  }
}
