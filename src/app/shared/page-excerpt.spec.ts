import { describe, expect, it } from 'vitest';
import { paymentKey } from '../core/gallery';
import { pageExcerpt } from './page-excerpt';

describe('pageExcerpt', () => {
  it('takes the first paragraph with text and the first image the page may load', () => {
    const md = [
      '# About me',
      '',
      '![Portrait](https://cdn.example/portrait.jpg)',
      '',
      'I press **flowers** from my garden.',
      '',
      'Second paragraph.',
    ].join('\n');
    expect(pageExcerpt(md)).toEqual({
      paragraph: 'I press **flowers** from my garden.',
      image: { src: 'https://cdn.example/portrait.jpg', alt: 'Portrait' },
    });
  });

  it('skips images from http:, data: or another host without https', () => {
    const md = 'Text.\n\n![a](http://x.example/a.jpg)\n\n![b](data:image/png;base64,AA)\n\n![c](//x.example/c.jpg)\n\n![d](/img/d.jpg)';
    expect(pageExcerpt(md).image).toEqual({ src: '/img/d.jpg', alt: 'd' });
  });

  it('is empty for an empty page', () => {
    expect(pageExcerpt('')).toEqual({ paragraph: null, image: null });
    expect(pageExcerpt('# Only a title')).toEqual({ paragraph: null, image: null });
  });
});

describe('paymentKey', () => {
  it('names card and Lightning, one of them, or nothing', () => {
    expect(paymentKey(['lightning', 'onchain', 'card'])).toBe('home.payCardOrBitcoin');
    expect(paymentKey(['card'])).toBe('home.payCard');
    expect(paymentKey(['onchain', 'card'])).toBe('home.payCard');
    expect(paymentKey(['lightning'])).toBe('home.payBitcoin');
    expect(paymentKey(['onchain'])).toBeNull();
  });

  it('adds cash on delivery when the store offers it', () => {
    expect(paymentKey(['lightning', 'card'], true)).toBe('home.payCardBitcoinOrCod');
    expect(paymentKey(['card'], true)).toBe('home.payCardOrCod');
    expect(paymentKey(['lightning'], true)).toBe('home.payBitcoinOrCod');
    expect(paymentKey([], true)).toBe('home.payCod');
  });
});
