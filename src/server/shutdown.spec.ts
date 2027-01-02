import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { stopOnSignal } from './shutdown';

describe('stopOnSignal', () => {
  it('lets the request in progress finish, takes no new ones, then ends', async () => {
    let answer = () => {};
    let arrived = () => {};
    const inProgress = new Promise<void>(resolve => (arrived = resolve));
    const server = createServer((_req, res) => {
      answer = () => res.end('done');
      arrived();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const codes: number[] = [];
    const ended = new Promise<void>(resolve => {
      const stop = stopOnSignal(server, code => {
        codes.push(code);
        resolve();
      });
      void (async () => {
        const first = fetch(url).then(r => r.text());
        await inProgress;
        stop();
        await expect(fetch(url)).rejects.toThrow();
        expect(codes).toEqual([]);
        answer();
        expect(await first).toBe('done');
      })();
      cleanup = () => {
        process.off('SIGTERM', stop);
        process.off('SIGINT', stop);
      };
    });
    await ended;
    expect(codes).toEqual([0]);
  });

  let cleanup = () => {};
  afterEach(() => cleanup());
});
