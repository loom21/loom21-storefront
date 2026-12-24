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

  it('shows the title without its formatting, and keeps a # and a number that belong to it', () => {
    expect(pageHeading('X', '# **About** [me](/pages/about)\n\nText').title).toBe('About me');
    expect(pageHeading('X', '# Learn C#\n').title).toBe('Learn C#');
    expect(pageHeading('X', '# 1. Terms #').title).toBe('1. Terms');
  });

  it('handles closing hashes, CRLF and a heading with nothing under it', () => {
    expect(pageHeading('X', '  # Contact ##\r\nWrite to me.')).toEqual({ title: 'Contact', body: 'Write to me.' });
    expect(pageHeading('X', '# Only a title')).toEqual({ title: 'Only a title', body: '' });
  });
});
