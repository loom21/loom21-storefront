import { BusyError, RenderQueue, SharedRenders } from './page-renders';
import { isScannerAddress } from './scanners';

/** A render the test finishes by hand. */
function job(name: string, started: string[]) {
  let finish!: (value: string) => void;
  let fail!: (error: Error) => void;
  const result = new Promise<string>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return {
    render: () => {
      started.push(name);
      return result;
    },
    finish: () => finish(name),
    fail: () => fail(new Error(name)),
  };
}
const yes = () => true;
const settle = () => new Promise(resolve => setTimeout(resolve));
const limits = { running: 1, waiting: 10, waitingPerStore: 3, maxWaitMs: 60_000, maxRunMs: 60_000 };

describe('RenderQueue', () => {
  it('renders a few at once, the rest in turn, also after one that failed', async () => {
    const started: string[] = [];
    const queue = new RenderQueue({ ...limits, running: 2 });
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(name => job(name, started));
    const failed = expect(queue.run('s', yes, a.render)).rejects.toThrow('a');
    const others = [b, c, d].map(j => queue.run('s', yes, j.render));
    expect(started).toEqual(['a', 'b']);
    a.fail();
    await failed;
    await settle();
    expect(started).toEqual(['a', 'b', 'c']);
    for (const j of [b, c, d]) j.finish();
    expect(await Promise.all(others)).toEqual(['b', 'c', 'd']);
  });

  it('gives the stores turns, so a busy one does not hold up the others', async () => {
    const started: string[] = [];
    const queue = new RenderQueue(limits);
    const jobs = ['a0', 'a1', 'a2', 'a3', 'b1'].map(name => job(name, started));
    const all = jobs.map((j, i) => queue.run(i === 4 ? 'b' : 'a', yes, j.render));
    for (const j of jobs) j.finish();
    await Promise.all(all);
    expect(started).toEqual(['a0', 'a1', 'b1', 'a2', 'a3']);
  });

  it("refuses a page over its store's share, while another store still has room", async () => {
    const started: string[] = [];
    const queue = new RenderQueue(limits);
    const jobs = ['0', '1', '2', '3'].map(name => job(name, started));
    const all = jobs.map(j => queue.run('a', yes, j.render));
    await expect(queue.run('a', yes, async () => 'x')).rejects.toBeInstanceOf(BusyError);
    const other = queue.run('b', yes, async () => 'b');
    for (const j of jobs) j.finish();
    expect(await other).toBe('b');
    await Promise.all(all);
  });

  it('a full queue makes room for a store with fewer pages waiting, from the one with the most', async () => {
    const queue = new RenderQueue({ ...limits, waiting: 4 });
    const first = job('first', []);
    const running = queue.run('a', yes, first.render);
    const outcome = (store: string, name: string) =>
      queue.run(store, yes, async () => name).catch(e => (e instanceof BusyError ? `${name} busy` : e));
    const all = [outcome('a', 'a1'), outcome('a', 'a2'), outcome('a', 'a3'), outcome('b', 'b1')];
    all.push(outcome('quiet', 'q1')); // a3's place
    all.push(outcome('quiet', 'q2')); // no store has two more than this one: refused
    first.finish();
    await running;
    expect(await Promise.all(all)).toEqual(['a1', 'a2', 'a3 busy', 'b1', 'q1', 'q2 busy']);
  });

  it('never renders for a visitor who left, and gives their place to someone else', async () => {
    const started: string[] = [];
    const queue = new RenderQueue(limits);
    let here = true;
    const first = job('first', started);
    const running = queue.run('a', yes, first.render);
    const gone = ['1', '2', '3'].map(name =>
      queue.run(
        'a',
        () => here,
        async () => started.push(name),
      ),
    );
    here = false;
    const next = queue.run('a', yes, async () => 'next');
    expect(await Promise.all(gone)).toEqual([null, null, null]);
    first.finish();
    expect(await running).toBe('first');
    expect(await next).toBe('next');
    expect(started).toEqual(['first']);
  });

  it('tells a page that waited too long to try again, and goes on past a render that hangs', async () => {
    const waiting = new RenderQueue({ ...limits, maxWaitMs: 20 });
    void waiting.run('a', yes, () => new Promise(() => undefined));
    await expect(waiting.run('a', yes, async () => 'late')).rejects.toBeInstanceOf(BusyError);

    const hanging = new RenderQueue({ ...limits, maxRunMs: 20 });
    void hanging.run('a', yes, () => new Promise(() => undefined));
    expect(await hanging.run('a', yes, async () => 'next')).toBe('next');
  });
});

describe('SharedRenders', () => {
  it('makes a page once for everyone asking at the same time, and again afterwards', async () => {
    const started: string[] = [];
    const shared = new SharedRenders<string>();
    const page = job('page', started);
    const asks = [1, 2, 3].map(() => shared.get('/', yes, page.render));
    expect(asks.map(a => a.joined)).toEqual([false, true, true]);
    page.finish();
    expect(await Promise.all(asks.map(a => a.result))).toEqual(['page', 'page', 'page']);
    expect(started).toEqual(['page']);
    expect(shared.get('/', yes, async () => 'again').joined).toBe(false);
  });

  it('is still wanted while anyone waits, also after the first one left', () => {
    const shared = new SharedRenders<string>();
    let first = true;
    let second = true;
    let anyone = yes;
    const start = (anyoneWants: () => boolean) => {
      anyone = anyoneWants;
      return new Promise<string>(() => undefined);
    };
    shared.get('/', () => first, start);
    shared.get('/', () => second, start);
    first = false;
    expect(anyone()).toBe(true);
    second = false;
    expect(anyone()).toBe(false);
  });
});

describe('isScannerAddress', () => {
  it("knows other systems' files and hidden ones, and never a store's own address", () => {
    for (const path of [
      '/wp-login.php',
      '/index.php/',
      '/a/b.PHP',
      '/.env',
      '/.git/config',
      '/x/.env.local',
      '/wp-admin/',
      '/wp-json/wp/v2/users',
      '/backup.sql',
    ])
      expect(isScannerAddress(path), path).toBe(true);
    for (const path of [
      '/',
      '/p/raw-honey',
      '/c/wp-content',
      '/p/php-mug',
      '/pages/contact',
      '/journal/v1.5-notes',
      '/.well-known/security.txt',
      '/cart',
      '/wp-honey',
    ])
      expect(isScannerAddress(path), path).toBe(false);
  });
});
