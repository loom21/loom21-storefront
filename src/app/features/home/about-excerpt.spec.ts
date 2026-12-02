import { describe, expect, it } from 'vitest';
import { paymentKey } from '../../core/gallery';
import { aboutExcerpt } from './about-excerpt';

describe('aboutExcerpt', () => {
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
    expect(aboutExcerpt(md)).toEqual({
      paragraph: 'I press **flowers** from my garden.',
      image: { src: 'https://cdn.example/portrait.jpg', alt: 'Portrait' },
    });
  });

  it('skips images from http:, data: or another host without https', () => {
    const md = 'Text.\n\n![a](http://x.example/a.jpg)\n\n![b](data:image/png;base64,AA)\n\n![c](//x.example/c.jpg)\n\n![d](/img/d.jpg)';
    expect(aboutExcerpt(md).image).toEqual({ src: '/img/d.jpg', alt: 'd' });
  });

  it('is empty for an empty page', () => {
    expect(aboutExcerpt('')).toEqual({ paragraph: null, image: null });
    expect(aboutExcerpt('# Only a title')).toEqual({ paragraph: null, image: null });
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
});
