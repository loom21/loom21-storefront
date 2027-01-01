import { KeptAnswers } from './kept-answers';

const RULES = { freshMs: 100, staleMs: 1000, retryMs: 50, max: 2 };

describe('KeptAnswers', () => {
  it('makes an answer once for everyone asking at the same moment, and again when it is too old', async () => {
    let now = 0;
    let made = 0;
    const kept = new KeptAnswers<number>(RULES, () => now);
    const make = async () => ++made;
    expect(await Promise.all([kept.get('a', make), kept.get('a', make), kept.get('a', make)])).toEqual([1, 1, 1]);
    now = 99;
    expect(await kept.get('a', make)).toBe(1);
    now = 100;
    expect(await kept.get('a', make)).toBe(2);
  });

  it('gives the old answer while a new one fails, asking again only after retryMs, and not for ever', async () => {
    let now = 0;
    let tries = 0;
    const kept = new KeptAnswers<string>(RULES, () => now);
    const fail = async (): Promise<string> => {
      tries++;
      throw new Error('down');
    };
    await expect(kept.get('a', fail)).rejects.toThrow('down');
    await kept.get('a', async () => 'old');
    tries = 0;
    now = 200;
    expect(await kept.get('a', fail)).toBe('old');
    now = 249;
    expect(await kept.get('a', fail)).toBe('old');
    expect(tries).toBe(1);
    now = 250;
    expect(await kept.get('a', fail)).toBe('old');
    expect(tries).toBe(2);
    // Past freshMs + staleMs of the day it was made, however often it was given since.
    now = 1100;
    await expect(kept.get('a', fail)).rejects.toThrow('down');
  });

  it('gives no old answer after a final failure', async () => {
    let now = 0;
    const kept = new KeptAnswers<string>(
      RULES,
      () => now,
      e => (e as Error).message === 'gone',
    );
    await kept.get('a', async () => 'old');
    now = 200;
    await expect(kept.get('a', () => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
    await expect(kept.get('a', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
  });

  it('keeps at most max answers: the one unused for longest goes', async () => {
    const made: string[] = [];
    const kept = new KeptAnswers<string>(RULES, () => 0);
    const get = (key: string) =>
      kept.get(key, async () => {
        made.push(key);
        return key;
      });
    await get('a');
    await get('b');
    await get('a');
    await get('c');
    await get('a');
    await get('b');
    expect(made).toEqual(['a', 'b', 'c', 'b']);
  });
});
