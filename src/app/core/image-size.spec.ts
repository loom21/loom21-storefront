import { describe, expect, it } from 'vitest';
import { imageSize } from './image-size';

describe('imageSize', () => {
  it('keeps the photo proportions at the given width', () => {
    expect(imageSize({ width: 1200, height: 1500 }, 400)).toEqual({ width: 400, height: 500 });
    expect(imageSize({ width: 1800, height: 1200 }, 800)).toEqual({ width: 800, height: 533 });
    expect(imageSize({ width: 800, height: 800 }, 80)).toEqual({ width: 80, height: 80 });
  });

  it('falls back when the API gives no size', () => {
    expect(imageSize({ width: null, height: null }, 400)).toEqual({ width: 400, height: 400 });
    expect(imageSize({ width: 1200, height: null }, 400, 500)).toEqual({ width: 400, height: 500 });
    expect(imageSize({ width: 0, height: 900 }, 80, 100)).toEqual({ width: 80, height: 100 });
    expect(imageSize(null, 800, 1000)).toEqual({ width: 800, height: 1000 });
  });
});
