import { THEMES, lineageOf, renderable, resolveTheme, settingValue, themeAttributes } from './registry';
import { SETTINGS } from './settings';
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
    // As the backend's registry: the paper grain is rosha's default, not the public gallery's.
    expect({ ...rosha.settings, paperTexture: false }).toEqual(gallery.settings);
    expect(rosha.settings['paperTexture']).toBe(true);
    expect(gallery.settings['paperTexture']).toBe(false);
    expect(resolveTheme('default').slots).toEqual({});
  });

  it("applies a store's settings over the defaults, only the ones the theme offers", () => {
    const resolved = resolveTheme('rosha', { tileRatio: '4/5', unknown: 1 });
    expect(resolved.settings['tileRatio']).toBe('4/5');
    expect(resolved.settings['accent']).toBe('#24456E');
    expect('unknown' in resolved.settings).toBe(false);
    expect('tileRatio' in resolveTheme('default', { tileRatio: '4/5' }).settings).toBe(false);
  });

  it('keeps the default for a value of the wrong type or outside the enum', () => {
    const resolved = resolveTheme('gallery', {
      accent: 'red',
      fontPairing: 'comic',
      tileRatio: 1,
      paperTexture: 'yes',
      colorScheme: 'light',
    });
    expect(resolved.settings).toEqual({ ...resolveTheme('gallery').settings, colorScheme: 'light' });
    expect(settingValue(SETTINGS.accent, ' #7A1F2B ')).toBe('#7A1F2B');
    expect(settingValue(SETTINGS.accent, '#7a1f2')).toBeNull();
    expect(settingValue(SETTINGS.paperTexture, false)).toBe(false);
    expect(settingValue(SETTINGS.cardStyle, 'bordered')).toBe('bordered');
    expect(settingValue(SETTINGS.cardStyle, null)).toBeNull();
  });

  it('makes cardStyle the card switch, where the theme offers it', () => {
    expect(resolveTheme('gallery').layout.card).toBe('mat');
    expect(resolveTheme('gallery', { cardStyle: 'plain' }).layout.card).toBe('plain');
    expect(resolveTheme('rosha', { cardStyle: 'bordered' }).layout.card).toBe('bordered');
    expect(resolveTheme('default', { cardStyle: 'mat' }).layout.card).toBe('plain');
  });

  it("puts the settings on <html> as data-* attributes, the gallery family's own only for it", () => {
    expect(themeAttributes(resolveTheme('default'))).toEqual({
      'data-fonts': 'modern',
      'data-scheme': null,
      'data-tile-ratio': null,
      'data-card': null,
      'data-paper': null,
    });
    expect(themeAttributes(resolveTheme('default', { fontPairing: 'classic', colorScheme: 'light', tileRatio: '3/4' }))).toEqual({
      'data-fonts': 'classic',
      'data-scheme': 'light',
      'data-tile-ratio': null,
      'data-card': null,
      'data-paper': null,
    });
    expect(themeAttributes(resolveTheme('rosha'))).toEqual({
      'data-fonts': 'classic',
      'data-scheme': null,
      'data-tile-ratio': '1/1',
      'data-card': 'mat',
      'data-paper': '',
    });
    expect(
      themeAttributes(resolveTheme('gallery', { fontPairing: 'modern', tileRatio: '4/5', cardStyle: 'bordered', colorScheme: 'auto' })),
    ).toEqual({
      'data-fonts': 'modern',
      'data-scheme': null,
      'data-tile-ratio': '4/5',
      'data-card': 'bordered',
      'data-paper': null,
    });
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
    expect(shown.header).toBe('compact-search');
    expect(shown.hero).toBe('full');
    expect(shown.home).toEqual(['collections-grid', 'new', 'collections-bar', 'available']);
    expect(shown.card).toBe('bordered');
    // Built in M4.
    expect(shown.cardAction).toBe('quick-add');
    expect(shown.collectionFilters).toBe('sidebar');
  });

  it('keeps the existing themes as they were (M3 adds blocks, switched on by no existing manifest)', () => {
    const d = resolveTheme('default').layout;
    expect([d.header, d.card, d.newCount, d.home]).toEqual(['split', 'plain', 12, ['collections-bar', 'spotlights', 'new']]);
    expect(d.showSatsInGrid).toBe(true);
    expect([d.cardAction, d.collectionFilters]).toEqual(['none', 'chips']);
    for (const id of ['gallery', 'rosha']) {
      const g = resolveTheme(id).layout;
      expect([g.header, g.card, g.showSatsInGrid, g.home], id).toEqual([
        'centered',
        'mat',
        false,
        ['collections-bar', 'spotlights', 'available', 'about', 'promise'],
      ]);
      expect([g.cardAction, g.collectionFilters], id).toEqual(['none', 'toggle']);
    }
  });

  it('resolves the test-only building-blocks theme, which merchants cannot pick', () => {
    expect('test-blocks' in THEMES).toBe(false);
    const t = resolveTheme('test-blocks');
    expect(t.id).toBe('test-blocks');
    expect(t.stylesheet).toBe('theme-default');
    expect(t.layout.header).toBe('compact-search');
    expect(t.layout.home).toEqual(['collections-grid', 'new']);
    expect(t.layout.card).toBe('bordered');
    expect(t.layout.grid).toEqual({ desktop: 4, tablet: 3, phone: 2, density: 'compact' });
    expect(t.layout.newCount).toBe(8);
    expect(t.layout.cardAction).toBe('quick-add');
    expect(t.layout.collectionFilters).toBe('sidebar');
    expect(t.settings['accent']).toBe('#0F766E');
  });
});
