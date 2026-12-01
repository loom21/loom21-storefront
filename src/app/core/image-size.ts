import type { ProductImage } from './api/types';

export interface ImageSize {
  width: number;
  height: number;
}

/**
 * The width and height attributes for a product photo shown `width` pixels wide: the photo's own proportions from the
 * API, so the browser reserves the right space before it loads; `fallbackHeight` when the API gives no size.
 */
export function imageSize(
  image: Pick<ProductImage, 'width' | 'height'> | null | undefined,
  width: number,
  fallbackHeight = width,
): ImageSize {
  const w = image?.width;
  const h = image?.height;
  return w && h && w > 0 && h > 0 ? { width, height: Math.max(1, Math.round((width * h) / w)) } : { width, height: fallbackHeight };
}
