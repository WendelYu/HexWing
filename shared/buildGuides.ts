import type { CCHappyHeroData, HeroHexDetail } from './types.js';

export interface PlaystyleOption {
  id: string;
  name: string;
  source: 'cchappy' | 'aramhex';
  skillText: string;
  spells: Array<{ id: string | number; name: string; iconUrl: string }>;
  items: Array<{ id: string | number; name: string; iconUrl: string }>;
  augmentIds: string[];
}

/**
 * Combines CCHappy playstyle guides and AramHex top core builds into a unified,
 * deterministic list so users can switch playstyles in both PC overlay and mobile UI.
 */
export function buildPlaystyleOptions(
  aramhex: HeroHexDetail | null,
  cchappy: CCHappyHeroData | null,
): PlaystyleOption[] {
  const options: PlaystyleOption[] = [];
  const defaultAramSpells = aramhex?.spells[0]?.spells ?? [];

  if (cchappy?.guides?.length) {
    for (const guide of cchappy.guides) {
      const augmentIds = [
        ...guide.prismaticAugments,
        ...guide.goldAugments,
        ...guide.silverAugments,
      ].map((a) => String(a.id));

      const items =
        guide.coreItems.length > 0
          ? guide.coreItems.slice(0, 6)
          : guide.startingItems.slice(0, 6);

      options.push({
        id: `cc-${guide.id}`,
        name: guide.name,
        source: 'cchappy',
        skillText: guide.primarySkill
          ? `主${guide.primarySkill}副${guide.secondarySkill || '-'}`
          : '',
        spells: guide.summonerSpells.length > 0 ? guide.summonerSpells : defaultAramSpells,
        items,
        augmentIds,
      });
    }
  }

  if (aramhex?.coreBuilds?.length) {
    const maxAram = options.length > 0 ? 2 : 3;
    const validBuilds = aramhex.coreBuilds.filter((cb) => cb.items.length > 0).slice(0, maxAram);
    validBuilds.forEach((cb, idx) => {
      const wrPct = (cb.winRate * 100).toFixed(1);
      options.push({
        id: `ah-core-${idx + 1}`,
        name: `高胜率核心 #${idx + 1} (${wrPct}%)`,
        source: 'aramhex',
        skillText: '',
        spells: defaultAramSpells,
        items: cb.items.slice(0, 6),
        augmentIds: [],
      });
    });
  }

  return options;
}

export function resolveActivePlaystyleIndex(
  options: PlaystyleOption[],
  selectedGuideIndex: number | null,
  pickedAugmentIds: string[],
): number {
  if (options.length === 0) return 0;

  if (
    selectedGuideIndex !== null &&
    Number.isInteger(selectedGuideIndex) &&
    selectedGuideIndex >= 0 &&
    selectedGuideIndex < options.length
  ) {
    return selectedGuideIndex;
  }

  if (pickedAugmentIds.length === 0) {
    return 0;
  }

  const pickedSet = new Set(pickedAugmentIds.map(String));
  let bestIdx = 0;
  let bestHits = -1;

  options.forEach((opt, idx) => {
    if (opt.augmentIds.length === 0) return;
    let hits = 0;
    for (const id of opt.augmentIds) {
      if (pickedSet.has(id)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = idx;
    }
  });

  return bestIdx;
}

export function cyclePlaystyleIndex(total: number, currentIndex: number, step: 1 | -1): number {
  if (total <= 1) return 0;
  const safeCurrent = Math.max(0, Math.min(total - 1, Math.floor(currentIndex)));
  return (safeCurrent + step + total) % total;
}
