import { THEMES, lineageOf, renderable, resolveTheme, storeThemeId } from './registry';
import type { LayoutSwitches } from './types';

describe('themes', () => {
  it('knows default, gallery and rosha; an unknown id, null or a wrong case is the default', () => {
    expect(Object.keys(THEMES).sort()).toEqual(['default', 'gallery', 'rosha']);
    for (const id of ['default', 'Gallery', '', 'nope', null, undefined]) expect(resolveTheme(id).id, String(id)).toBe('default');
    expect(resolveTheme('gallery').id).toBe('gallery');
  });

  it('follows extends: rosha has the gallery switches and settings, and its own slots', () => {
    expect(lineageOf('rosha').map(t => t.id)).toEqual(['rosha', 'gallery']);
    const rosha = resolveTheme('rosha');
    const gallery = resolveTheme('gallery');
    expect(rosha.lineage).toEqual(['rosha', 'gallery']);
    expect(rosha.stylesheet).toBe('theme-rosha');
    expect(rosha.layout).toEqual(gallery.layout);
    expect(Object.keys(rosha.slots).sort()).toEqual(['footer-art', 'section-divider']);
    expect(gallery.slots).toEqual({});
    expect(rosha.settings).toEqual(gallery.settings);
    expect(resolveTheme('default').slots).toEqual({});
  });

  it("applies a store's settings over the defaults, only the ones the theme offers", () => {
    const resolved = resolveTheme('rosha', { tileRatio: '4/5', unknown: 1 });
    expect(resolved.settings['tileRatio']).toBe('4/5');
    expect(resolved.settings['accent']).toBe('#24456E');
    expect('unknown' in resolved.settings).toBe(false);
    expect('tileRatio' in resolveTheme('default', { tileRatio: '4/5' }).settings).toBe(false);
  });

  it('maps the API\'s "gallery" through the override only', () => {
    expect(storeThemeId('gallery', 'rosha')).toBe('rosha');
    expect(storeThemeId('gallery', null)).toBe('gallery');
    expect(storeThemeId('default', 'rosha')).toBe('default');
    expect(storeThemeId('gallery', 'no-such-theme')).toBe('gallery');
    expect(storeThemeId('rosha')).toBe('rosha');
  });

  it('renders values reserved for later as the nearest built one', () => {
    const later: LayoutSwitches = {
      ...resolveTheme('default').layout,
      header: 'compact-search',
      hero: 'split',
      home: ['collections-grid', 'new', 'collections-bar', 'journal', 'available'],
      card: 'bordered',
      cardAction: 'quick-add',
      collectionFilters: 'sidebar',
    };
    const shown = renderable(later);
    expect(shown.header).toBe('split');
    expect(shown.hero).toBe('full');
    expect(shown.home).toEqual(['collections-bar', 'new', 'available']);
    expect(shown.card).toBe('plain');
    expect(shown.cardAction).toBe('none');
    expect(shown.collectionFilters).toBe('chips');
  });
});
