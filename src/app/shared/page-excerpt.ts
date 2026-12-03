import { Marked, type Token, type Tokens } from 'marked';
import { isSafeImageUrl } from './markdown.pipe';

export interface PageExcerpt {
  /** The first paragraph's own Markdown (render it with MarkdownPipe), or null. */
  paragraph: string | null;
  /** The first image the page may load (https: or relative to the store), or null. */
  image: { src: string; alt: string } | null;
}

const lexer = new Marked({ gfm: true, breaks: true });

/**
 * A page's first paragraph (the first with text in it, not one that is only an image) and its first image the page
 * may load: the About page's for the gallery home's About block, the shipping page's for the product page's Delivery
 * section. Not in core/gallery.ts, so marked stays out of the main bundle.
 */
export function pageExcerpt(markdown: string | null | undefined): PageExcerpt {
  const tokens = lexer.lexer(markdown ?? '');
  const hasText = (p: Tokens.Paragraph) => p.tokens.some(t => t.type !== 'image' && t.type !== 'br' && t.raw.trim() !== '');
  const first = tokens.find((t): t is Tokens.Paragraph => t.type === 'paragraph' && hasText(t as Tokens.Paragraph));
  let image: PageExcerpt['image'] = null;
  lexer.walkTokens(tokens, (t: Token) => {
    if (!image && t.type === 'image' && isSafeImageUrl(t.href)) image = { src: t.href.trim(), alt: t.text };
  });
  return { paragraph: first?.raw.trim() || null, image };
}
