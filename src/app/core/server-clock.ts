import { Injectable, signal } from '@angular/core';

/** The Date header has whole seconds: a smaller difference is no difference. */
const TOLERANCE_MS = 2000;

/**
 * The real time, for the ends the API gives (a payment's expiresAt): a device's own clock may be minutes off, which would
 * drop a good invoice at once or keep a dead one. Read from the Date header of the store's own server (/healthz): the
 * API's isn't readable from another origin.
 */
@Injectable({ providedIn: 'root' })
export class ServerClock {
  /** How far the server's clock is ahead of the device's (ms); null until it was asked. 0 when it can't say. */
  readonly offset = signal<number | null>(null);

  now(): number {
    return Date.now() + (this.offset() ?? 0);
  }

  async sync(): Promise<void> {
    // No answer: what an earlier one said, else the device's clock is all there is.
    let offset = this.offset() ?? 0;
    try {
      const sent = Date.now();
      const response = await fetch('/healthz', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const server = Date.parse(response.headers.get('Date') ?? '');
      const difference = server - (sent + Date.now()) / 2;
      if (!Number.isNaN(difference)) offset = Math.abs(difference) > TOLERANCE_MS ? difference : 0;
    } catch {
      // As above.
    }
    this.offset.set(offset);
  }
}
