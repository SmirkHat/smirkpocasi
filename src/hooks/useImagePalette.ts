import { useEffect, useState } from 'react';
import { extractImagePalette, HERO_COVER_ASPECT, PALETTE_VERSION } from '../utils/imagePalette';

const STORAGE_KEY = 'smirkpocasi:palettes';
const MAX_STORED = 30;

const cache = new Map<string, any>(readStoredPalettes());

function readStoredPalettes(): Array<[string, any]> {
  try {
    return Object.entries(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    return [];
  }
}

/** A known place gets its colors with the first numbers, without downloading and sampling the photo again. */
function rememberPalette(key: string, colors: number[][]) {
  cache.delete(key);
  cache.set(key, colors);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries([...cache].slice(-MAX_STORED))));
  } catch {
    // Without storage the palette is simply extracted again next time.
  }
}

function cacheKey(imageUrl, count, aspectRatio) {
  return `${PALETTE_VERSION}:${count}:${aspectRatio}:${imageUrl}`;
}

export function useImagePalette(imageUrl, { count = 5, aspectRatio = HERO_COVER_ASPECT } = {}) {
  const key = imageUrl ? cacheKey(imageUrl, count, aspectRatio) : null;
  const [extracted, setExtracted] = useState<{ key: string; colors: any } | null>(null);

  useEffect(() => {
    if (!key || cache.has(key)) return undefined;

    let cancelled = false;

    extractImagePalette(imageUrl, { count, aspectRatio })
      .then((colors) => {
        if (cancelled) return;
        if (colors) rememberPalette(key, colors.map((rgb) => rgb.map(Math.round)));
        setExtracted({ key, colors });
      })
      .catch(() => {
        if (!cancelled) setExtracted({ key, colors: null });
      });

    return () => {
      cancelled = true;
    };
  }, [key, imageUrl, count, aspectRatio]);

  // Decided while rendering so the previous place's colors never tint the new one.
  if (!key) return null;
  if (cache.has(key)) return cache.get(key);
  return extracted?.key === key ? extracted.colors : null;
}
