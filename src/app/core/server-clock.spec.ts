import { TestBed } from '@angular/core/testing';
import { ServerClock } from './server-clock';

describe('ServerClock', () => {
  const answer = (date: string | null) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, date ? { headers: { Date: date } } : undefined));
  const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toUTCString();

  afterEach(() => vi.restoreAllMocks());

  it("follows the server's time when the device's clock is off", async () => {
    const clock = TestBed.inject(ServerClock);
    expect(clock.offset()).toBeNull();
    answer(inMinutes(-6));
    await clock.sync();
    expect(Math.round((clock.now() - Date.now()) / 60_000)).toBe(-6);
  });

  it('keeps the device clock when they agree, or the server says no time', async () => {
    const clock = TestBed.inject(ServerClock);
    answer(inMinutes(0));
    await clock.sync();
    expect(clock.offset()).toBe(0);
    answer(null);
    await clock.sync();
    expect(clock.offset()).toBe(0);
  });

  it('without an answer keeps what it knew', async () => {
    const clock = TestBed.inject(ServerClock);
    answer(inMinutes(10));
    await clock.sync();
    const known = clock.offset();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await clock.sync();
    expect(clock.offset()).toBe(known);
  });
});
