import type {
  AugmentCardCount,
  AugmentRarity,
  AugmentStage,
  DetectedAugmentChoice,
  HeroAugmentStat,
  HeroHexDetail,
  StageRarityMap,
} from './types.js';

export const AUGMENT_STAGE_META: ReadonlyArray<{
  stage: AugmentStage;
  label: string;
  shortLabel: string;
  levelHint: string;
  isBonus?: boolean;
}> = [
  { stage: 1, label: '一阶', shortLabel: '①', levelHint: '3级', isBonus: false },
  { stage: 2, label: '二阶', shortLabel: '②', levelHint: '7级', isBonus: false },
  { stage: 3, label: '三阶', shortLabel: '③', levelHint: '11级', isBonus: false },
  { stage: 4, label: '四阶', shortLabel: '④', levelHint: '15级', isBonus: false },
  { stage: 5, label: '额外', shortLabel: '⑤', levelHint: '21级/KDA', isBonus: true },
  { stage: 6, label: '额外2', shortLabel: '⑥', levelHint: '额外轮', isBonus: true },
];

export function resolveCurrentAugmentStage(
  playerLevel: number | null,
  pickedCount = 0,
): AugmentStage {
  if (playerLevel !== null && Number.isFinite(playerLevel)) {
    if (playerLevel >= 21) return 5;
    if (playerLevel >= 15) return 4;
    if (playerLevel >= 11) return 3;
    if (playerLevel >= 7) return 2;
    return 1;
  }
  const next = Math.max(1, Math.min(6, Math.floor(pickedCount) + 1));
  return next as AugmentStage;
}

export function getVisibleAugmentStages(
  currentStage: AugmentStage,
  stageRarities: StageRarityMap = {},
) {
  const showStage5 =
    currentStage >= 5 || Boolean(stageRarities[5]) || Boolean(stageRarities[6]);
  const showStage6 = currentStage >= 6 || Boolean(stageRarities[6]);
  return AUGMENT_STAGE_META.filter((st) => {
    if (st.stage <= 4) return true;
    if (st.stage === 5) return showStage5;
    if (st.stage === 6) return showStage6;
    return false;
  });
}

export function sortRarityAugments(list: HeroAugmentStat[]): HeroAugmentStat[] {
  return [...list].sort((a, b) => {
    if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
    if (b.winRate !== a.winRate) return b.winRate - a.winRate;
    return b.games - a.games;
  });
}

export function buildRarityTopAugments(
  aramhex: HeroHexDetail | null,
  rarity: AugmentRarity,
  limit = 20,
): HeroAugmentStat[] {
  if (!aramhex) return [];
  const list = aramhex.augments[rarity] ?? [];
  return sortRarityAugments(list).slice(0, Math.max(0, limit));
}

export function findRankInRarity(
  aramhex: HeroHexDetail | null,
  rarity: AugmentRarity,
  augmentId: string,
): { rank?: number; poolSize: number } {
  if (!aramhex) return { poolSize: 0 };
  const sorted = sortRarityAugments(aramhex.augments[rarity] ?? []);
  const poolSize = sorted.length;
  if (poolSize === 0) return { poolSize: 0 };
  const target = String(augmentId);
  const idx = sorted.findIndex((a) => String(a.id) === target);
  return idx >= 0 ? { rank: idx + 1, poolSize } : { poolSize };
}

export interface RerollAdvice {
  verdict: 'keep-great' | 'keep-good' | 'borderline' | 'reroll' | 'unknown';
  bestRank: number | null;
  bestName: string | null;
  poolSize: number;
  inTop20Count: number;
  summary: string;
}

export function evaluateRerollAdvice(
  choices: DetectedAugmentChoice[],
  aramhex: HeroHexDetail | null,
  rarity: AugmentRarity | null,
  topLimit = 20,
): RerollAdvice {
  if (!choices || choices.length === 0) {
    return {
      verdict: 'unknown',
      bestRank: null,
      bestName: null,
      poolSize: 0,
      inTop20Count: 0,
      summary: '',
    };
  }

  let bestRank: number | null = null;
  let bestName: string | null = null;
  let maxPoolSize = 0;
  let inTop20Count = 0;

  for (const ch of choices) {
    const targetRarity = rarity ?? ch.rarity;
    let rank = typeof ch.rankInRarity === 'number' && ch.rankInRarity > 0 ? ch.rankInRarity : undefined;
    let poolSize = typeof ch.rarityPoolSize === 'number' && ch.rarityPoolSize > 0 ? ch.rarityPoolSize : 0;

    if (rank === undefined || poolSize === 0) {
      const lookup = findRankInRarity(aramhex, ch.rarity ?? targetRarity, ch.augmentId);
      if (rank === undefined) rank = lookup.rank;
      if (poolSize === 0) poolSize = lookup.poolSize;
    }

    if (poolSize > maxPoolSize) maxPoolSize = poolSize;
    if (rank !== undefined && rank > 0) {
      if (rank <= topLimit) inTop20Count += 1;
      if (bestRank === null || rank < bestRank) {
        bestRank = rank;
        bestName = ch.name;
      }
    }
  }

  if (bestRank === null || !bestName) {
    return {
      verdict: 'unknown',
      bestRank: null,
      bestName: null,
      poolSize: maxPoolSize,
      inTop20Count: 0,
      summary: '暂无当前英雄该颜色海克斯胜率样本，可参考 Top 20 榜单',
    };
  }

  if (bestRank <= 5) {
    return {
      verdict: 'keep-great',
      bestRank,
      bestName,
      poolSize: maxPoolSize,
      inTop20Count,
      summary: `必留 ·「${bestName}」同色第 ${bestRank} 名（前5顶级）`,
    };
  }
  if (bestRank <= 12) {
    return {
      verdict: 'keep-good',
      bestRank,
      bestName,
      poolSize: maxPoolSize,
      inTop20Count,
      summary: `推荐留 ·「${bestName}」同色第 ${bestRank} 名（前12优质）`,
    };
  }
  if (bestRank <= topLimit) {
    return {
      verdict: 'borderline',
      bestRank,
      bestName,
      poolSize: maxPoolSize,
      inTop20Count,
      summary: `前${topLimit}内 ·「${bestName}」同色第 ${bestRank} 名，可结合流派决定是否刷新`,
    };
  }
  return {
    verdict: 'reroll',
    bestRank,
    bestName,
    poolSize: maxPoolSize,
    inTop20Count,
    summary: `建议考虑刷新 · 当前均未进同色前${topLimit}（最优第 ${bestRank} 名）`,
  };
}

export interface CardBadgeStripLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  cardWidthPx: number;
  slotWidthPct: number;
}

export function computeCardBadgeStripLayout(
  gameDipRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  },
  cardCount: AugmentCardCount = 3,
): CardBadgeStripLayout {
  const h = Math.max(320, Math.round(gameDipRect.height));
  const gameW = Math.max(480, Math.round(gameDipRect.width));
  const slotSpacing = h * 0.342;
  const cardWidthPx = Math.max(150, Math.round(h * 0.26));
  const rawWidth = Math.round(slotSpacing * (cardCount - 1) + cardWidthPx);
  const width = Math.max(320, Math.min(gameW, rawWidth));
  const x = Math.round(gameDipRect.x + (gameW - width) / 2);
  const bottomY = Math.round(gameDipRect.y + h * 0.204);
  const desiredHeight = Math.min(206, Math.max(138, Math.round(h * 0.194)));
  const y = Math.max(Math.round(gameDipRect.y + 6), bottomY - desiredHeight);
  const height = Math.max(64, bottomY - y);
  const slotWidthPct = Number(((cardWidthPx / width) * 100).toFixed(2));
  return { x, y, width, height, cardWidthPx, slotWidthPct };
}

export interface ChampSelectBadgeAnchor {
  index: number;
  leftPct: number;
  topPct: number;
  widthPct: number;
}

export interface ChampSelectOverlayLayout {
  teamSlots: ChampSelectBadgeAnchor[];
  benchSlots: ChampSelectBadgeAnchor[];
}

/**
 * Computes resolution-independent percentage badge anchors inside the League of Legends
 * ARAM ChampSelect client window (Riot CEF UI locks to 16:9 proportional scaling across
 * 1024x576, 1280x720, 1600x900, and all Windows DPI scales once physical pixels are mapped).
 * - Left column: up to 5 player/ally circular portraits stacked vertically (center X = 6.85%).
 * - Top bench bar: up to 10 square portraits LEFT-ALIGNED after the "可用" label (start center X = 30.9%, step = 4.79%).
 */
export function computeChampSelectOverlayLayout(
  teamCount: number,
  benchCount: number,
): ChampSelectOverlayLayout {
  const safeTeam = Math.max(0, Math.min(5, Math.floor(teamCount)));
  const safeBench = Math.max(0, Math.min(10, Math.floor(benchCount)));

  const teamSlots: ChampSelectBadgeAnchor[] = [];
  for (let i = 0; i < safeTeam; i++) {
    teamSlots.push({
      index: i,
      leftPct: 6.85,
      topPct: Number((23.2 + i * 11.42).toFixed(2)),
      widthPct: 6.2,
    });
  }

  const benchSlots: ChampSelectBadgeAnchor[] = [];
  if (safeBench > 0) {
    const startCenterPct = 30.9;
    const stepPct = 4.79;
    const slotWidthPct = 4.35;
    for (let i = 0; i < safeBench; i++) {
      benchSlots.push({
        index: i,
        leftPct: Number((startCenterPct + i * stepPct).toFixed(2)),
        topPct: 7.9,
        widthPct: slotWidthPct,
      });
    }
  }

  return { teamSlots, benchSlots };
}
