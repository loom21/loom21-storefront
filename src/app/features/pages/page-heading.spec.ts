import { describe, expect, it } from 'vitest';
import { pageHeading } from './legal.page';

describe('pageHeading', () => {
  it('takes the leading # heading out of the body', () => {
    expect(pageHeading('About us', '# About\n\nFlowers from my own garden.')).toEqual({
      title: 'About',
      body: 'Flowers from my own garden.',
    });
  });

  it("uses the page's title when the Markdown starts without one", () => {
    expect(pageHeading('Terms', 'Some text.\n\n# Later heading')).toEqual({ title: 'Terms', body: 'Some text.\n\n# Later heading' });
    expect(pageHeading('Terms', '## Not a title\n\nText')).toEqual({ title: 'Terms', body: '## Not a title\n\nText' });
  });

  it('handles closing hashes, CRLF and a heading with nothing under it', () => {
    expect(pageHeading('X', '  # Contact ##\r\nWrite to me.')).toEqual({ title: 'Contact', body: 'Write to me.' });
    expect(pageHeading('X', '# Only a title')).toEqual({ title: 'Only a title', body: '' });
  });
});
