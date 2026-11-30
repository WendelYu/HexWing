import type { AugmentRarity } from '../shared/types.js';

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  if (delta > 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / delta + 2);
    } else {
      h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;
  const v = max;
  return { h, s, v };
}

const CARD_X_BANDS: ReadonlyArray<[number, number]> = [
  [0.18, 0.36],
  [0.41, 0.59],
  [0.64, 0.82],
];

const BORDER_Y_BANDS: ReadonlyArray<[number, number]> = [
  [0.16, 0.35],
  [0.68, 0.8],
];

function classifyCard(
  bgra: Uint8Array,
  width: number,
  height: number,
  x0Frac: number,
  x1Frac: number,
): AugmentRarity | null {
  const xStart = Math.max(0, Math.floor(width * x0Frac));
  const xEnd = Math.min(width - 1, Math.ceil(width * x1Frac));

  let borderTotal = 0;
  let prismaticViolet = 0;
  let prismaticCyan = 0;
  let goldCount = 0;
  let silverCount = 0;

  for (const [y0Frac, y1Frac] of BORDER_Y_BANDS) {
    const yStart = Math.max(0, Math.floor(height * y0Frac));
    const yEnd = Math.min(height - 1, Math.ceil(height * y1Frac));

    for (let y = yStart; y <= yEnd; y++) {
      for (let x = xStart; x <= xEnd; x++) {
        const idx = (y * width + x) * 4;
        const b = bgra[idx];
        const g = bgra[idx + 1];
        const r = bgra[idx + 2];
        const { h, s, v } = rgbToHsv(r, g, b);
        borderTotal++;

        if (s >= 0.4 && v >= 0.38 && h >= 255 && h <= 345) {
          prismaticViolet++;
        } else if (s >= 0.4 && v >= 0.4 && h >= 165 && h <= 220) {
          prismaticCyan++;
        } else if (s >= 0.45 && v >= 0.4 && h >= 28 && h <= 56) {
          goldCount++;
        } else if (s >= 0.03 && s <= 0.3 && v >= 0.56 && v <= 0.96) {
          silverCount++;
        }
      }
    }
  }

  if (borderTotal === 0) return null;

  const violetRatio = prismaticViolet / borderTotal;
  const cyanRatio = prismaticCyan / borderTotal;
  const goldRatio = goldCount / borderTotal;
  const silverRatio = silverCount / borderTotal;

  if ((violetRatio >= 0.04 && cyanRatio >= 0.04) || (violetRatio >= 0.06 && cyanRatio >= 0.02)) {
    return 'prismatic';
  }

  if (goldRatio >= 0.07) {
    return 'gold';
  }

  // Verify dark card interior so bright silver/gray map geometry doesn't false-trigger.
  if (silverRatio >= 0.1 && goldRatio < 0.03 && violetRatio < 0.03) {
    const ixStart = Math.max(0, Math.floor(width * (x0Frac + 0.03)));
    const ixEnd = Math.min(width - 1, Math.ceil(width * (x1Frac - 0.03)));
    const iyStart = Math.max(0, Math.floor(height * 0.38));
    const iyEnd = Math.min(height - 1, Math.ceil(height * 0.65));

    let interiorTotal = 0;
    let darkInterior = 0;
    for (let y = iyStart; y <= iyEnd; y++) {
      for (let x = ixStart; x <= ixEnd; x++) {
        const idx = (y * width + x) * 4;
        const maxC = Math.max(bgra[idx], bgra[idx + 1], bgra[idx + 2]) / 255;
        interiorTotal++;
        if (maxC < 0.28) darkInterior++;
      }
    }

    if (interiorTotal > 0 && darkInterior / interiorTotal >= 0.15) {
      return 'silver';
    }
  }

  return null;
}

/**
 * Classifies an Electron screen thumbnail BGRA buffer into 'prismatic' | 'gold' | 'silver'
 * when all 3 ARAM Mayhem augment selection cards match the same rarity frame.
 */
export function classifyAugmentScreenColors(
  bgra: Uint8Array,
  width: number,
  height: number,
): AugmentRarity | null {
  if (width < 60 || height < 40 || bgra.length < width * height * 4) {
    return null;
  }

  let agreed: AugmentRarity | null = null;
  for (const [x0, x1] of CARD_X_BANDS) {
    const vote = classifyCard(bgra, width, height, x0, x1);
    if (!vote) return null;
    if (agreed === null) {
      agreed = vote;
    } else if (agreed !== vote) {
      return null;
    }
  }

  return agreed;
}
