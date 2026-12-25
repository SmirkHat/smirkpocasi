import { useEffect } from 'react';
import { PLACE_THEME_KEY } from '@/lib/earlyHero';
import { uiThemeFromDominant } from '../utils/imagePalette';
import { locationKey } from '../utils/homeBundles';

const THEME_KEYS = [
  '--primary',
  '--primary-foreground',
  '--ring',
  '--accent',
  '--accent-foreground',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
];

/** For the head script, which colours the page before the first paint of the next visit. */
function rememberTheme(place, colors) {
  try {
    if (colors) localStorage.setItem(PLACE_THEME_KEY, JSON.stringify({ place, colors }));
    else localStorage.removeItem(PLACE_THEME_KEY);
  } catch {
    // Then the next visit starts in amber.
  }
}

/** Apply Material You–style primary tokens from a place-photo seed. Amber stays as CSS fallback. */
export function usePlaceTheme(seedRgb, location) {
  // Without a place nothing is known yet, and the colours the head script has set stay.
  const place = locationKey(location);
  const seedKey = Array.isArray(seedRgb)
    ? seedRgb.map((channel) => Math.round(channel)).join(',')
    : '';

  useEffect(() => {
    if (!place) return undefined;

    const root = document.documentElement;
    const theme = seedKey && Array.isArray(seedRgb) ? uiThemeFromDominant(seedRgb) : null;
    rememberTheme(place, theme);

    if (!theme) {
      for (const key of THEME_KEYS) {
        root.style.removeProperty(key);
      }
      return undefined;
    }

    for (const [key, value] of Object.entries(theme)) {
      root.style.setProperty(key, value);
    }

    return () => {
      for (const key of THEME_KEYS) {
        root.style.removeProperty(key);
      }
    };
    // seedRgb is mirrored by seedKey for stable identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey, place]);
}
