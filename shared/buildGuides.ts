import type {
  CCHappyGuide,
  CCHappyHeroData,
  DetectedAugmentChoice,
  FatedWeaponItemStat,
  HeroHexDetail,
} from './types.js';

export const FATED_WEAPON_AUGMENT_ID = '3081';

export interface FatedWeaponState {
  active: boolean;
  source: 'offered' | 'picked' | 'none';
}

export function isFatedWeaponName(name?: string | null): boolean {
  if (!name) return false;
  const clean = name.replace(/\s+/g, '');
  return clean.includes('命运之武器') || clean.includes('命定武器');
}

export function isFatedWeaponActive(
  detectedChoices: ReadonlyArray<Pick<DetectedAugmentChoice, 'augmentId' | 'name'>> | undefined,
  pickedAugmentIds: ReadonlyArray<string> | undefined,
): FatedWeaponState {
  if (
    Array.isArray(pickedAugmentIds) &&
    pickedAugmentIds.some((id) => String(id) === FATED_WEAPON_AUGMENT_ID)
  ) {
    return { active: true, source: 'picked' };
  }
  if (
    Array.isArray(detectedChoices) &&
    detectedChoices.some(
      (c) => String(c.augmentId) === FATED_WEAPON_AUGMENT_ID || isFatedWeaponName(c.name),
    )
  ) {
    return { active: true, source: 'offered' };
  }
  return { active: false, source: 'none' };
}

export function selectFatedWeaponRecommendations(
  items: ReadonlyArray<FatedWeaponItemStat> | undefined,
  limit = 4,
): FatedWeaponItemStat[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const sorted = [...items].sort((a, b) => {
    if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
    if (b.winRate !== a.winRate) return b.winRate - a.winRate;
    return b.games - a.games;
  });

  const distinctStyles = Array.from(new Set(sorted.map((it) => it.style).filter(Boolean)));
  if (distinctStyles.length > 1) {
    const out: FatedWeaponItemStat[] = [];
    const seenIds = new Set<string>();
    for (const style of distinctStyles) {
      const best = sorted.find((it) => it.style === style && !seenIds.has(it.id));
      if (best) {
        out.push(best);
        seenIds.add(best.id);
      }
      if (out.length >= limit) break;
    }
    for (const it of sorted) {
      if (out.length >= limit) break;
      if (seenIds.has(it.id)) continue;
      out.push(it);
      seenIds.add(it.id);
    }
    return out;
  }

  return sorted.slice(0, Math.max(1, limit));
}

export interface PlaystyleOption {
  id: string;
  name: string;
  source: 'cchappy' | 'aramhex';
  skillText: string;
  pentakillText?: string;
  enhanceFirstSkill?: string;
  enhanceSecondSkill?: string;
  enhanceFromFallback?: boolean;
  startingTip?: string;
  groupTitle?: string;
  coreCount?: number;
  spells: Array<{ id: string | number; name: string; iconUrl: string }>;
  items: Array<{ id: string | number; name: string; iconUrl: string }>;
  optionalItems?: Array<{ id: string | number; name: string; iconUrl: string }>;
  startingItems?: Array<{ id: string | number; name: string; iconUrl: string }>;
  augmentIds: string[];
}

function parseSkillPair(text: string): { first?: string; second?: string } {
  const m = text.match(/主\s*([QWER])\s*副\s*([QWER])/i);
  if (!m) return {};
  return { first: m[1].toUpperCase(), second: m[2].toUpperCase() };
}

function extractSkillFromTitle(title: string): string {
  const { first, second } = parseSkillPair(title);
  if (!first || !second) return '';
  return `主${first}副${second}`;
}

function resolveEnhancedSkills(
  guide: CCHappyGuide | undefined,
  fallbackGuide: CCHappyGuide | undefined,
  overrideSkillText = '',
): {
  enhanceFirstSkill?: string;
  enhanceSecondSkill?: string;
  enhanceFromFallback?: boolean;
  pentakillText?: string;
} {
  let first = guide?.pentakillFirstSkill?.trim().toUpperCase() || '';
  let second = guide?.pentakillSecondSkill?.trim().toUpperCase() || '';
  let fromFallback = false;

  if (!first && !second && fallbackGuide && fallbackGuide !== guide) {
    first = fallbackGuide.pentakillFirstSkill?.trim().toUpperCase() || '';
    second = fallbackGuide.pentakillSecondSkill?.trim().toUpperCase() || '';
  }

  if (!first && !second) {
    const parsedOverride = parseSkillPair(overrideSkillText);
    const basePrimary =
      parsedOverride.first ||
      guide?.primarySkill?.trim().toUpperCase() ||
      fallbackGuide?.primarySkill?.trim().toUpperCase() ||
      '';
    const baseSecondary =
      parsedOverride.second ||
      guide?.secondarySkill?.trim().toUpperCase() ||
      fallbackGuide?.secondarySkill?.trim().toUpperCase() ||
      '';
    if (basePrimary || baseSecondary) {
      first = basePrimary;
      second = baseSecondary;
      fromFallback = true;
    }
  }

  if (!first && !second) return {};
  const parts: string[] = [];
  if (first) parts.push(`1级${first}`);
  if (second) parts.push(`18级${second}`);
  const prefix = fromFallback ? '强化参考' : '五杀';
  return {
    enhanceFirstSkill: first || undefined,
    enhanceSecondSkill: second || undefined,
    enhanceFromFallback: fromFallback || undefined,
    pentakillText: `${prefix} ${parts.join('/')}`,
  };
}

/**
 * Combines CCHappy playstyle guides (including multi-group sub-builds like AP vs Crit)
 * and AramHex top core builds (padded with top single completed items up to 6 slots)
 * into a unified, deterministic list so users can switch playstyles across PC and mobile.
 */
export function buildPlaystyleOptions(
  aramhex: HeroHexDetail | null,
  cchappy: CCHappyHeroData | null,
): PlaystyleOption[] {
  const options: PlaystyleOption[] = [];
  const defaultAramSpells = aramhex?.spells[0]?.spells ?? [];
  const defaultGuide = cchappy?.guides?.[0];
  const defaultStartingItems = defaultGuide?.startingItems?.slice(0, 3) ?? [];
  const defaultEnh = resolveEnhancedSkills(defaultGuide, undefined);

  if (cchappy?.guides?.length) {
    for (const guide of cchappy.guides) {
      const augmentIds = [
        ...guide.prismaticAugments,
        ...guide.goldAugments,
        ...guide.silverAugments,
      ].map((a) => String(a.id));

      const baseSkillText = guide.primarySkill
        ? `主${guide.primarySkill}副${guide.secondarySkill || '-'}`
        : '';
      const spells = guide.summonerSpells.length > 0 ? guide.summonerSpells : defaultAramSpells;
      const startingItems =
        guide.startingItems.length > 0 ? guide.startingItems.slice(0, 3) : defaultStartingItems;
      const groups = guide.itemGroups?.filter((grp) => grp.items.length > 0) ?? [];

      if (groups.length > 1) {
        for (const grp of groups) {
          const overrideSkill = extractSkillFromTitle(grp.title);
          const cleanTitle = grp.title.replace(/[（(]\s*主\s*[QWER]\s*副\s*[QWER]\s*[）)]/gi, '').trim() || grp.title;
          const displayName =
            guide.name === '常规出装' ? cleanTitle : `${guide.name}·${cleanTitle}`;
          const startingTip = grp.items.find((it) => it.tip && it.tip.includes('出门'))?.tip;
          const enh = resolveEnhancedSkills(guide, defaultGuide, overrideSkill || baseSkillText);
          options.push({
            id: `cc-${guide.id}-${grp.id}`,
            name: displayName,
            source: 'cchappy',
            skillText: overrideSkill || baseSkillText,
            pentakillText: enh.pentakillText,
            enhanceFirstSkill: enh.enhanceFirstSkill,
            enhanceSecondSkill: enh.enhanceSecondSkill,
            enhanceFromFallback: enh.enhanceFromFallback,
            startingTip,
            groupTitle: grp.title,
            spells,
            items: grp.items.slice(0, 6),
            optionalItems: grp.optionalItems.slice(0, 4),
            startingItems,
            augmentIds,
          });
        }
        continue;
      }

      const singleGroup = groups[0];
      const groupSourceItems = singleGroup?.items.length ? singleGroup.items : guide.coreItems;
      const startingTip = groupSourceItems.find((it) => it.tip && it.tip.includes('出门'))?.tip;
      const items =
        groupSourceItems.length > 0
          ? groupSourceItems.slice(0, 6)
          : guide.startingItems.slice(0, 6);
      const optionalItems =
        singleGroup?.optionalItems.length
          ? singleGroup.optionalItems.slice(0, 4)
          : guide.optionalItems.slice(0, 4);
      const resolvedSkillText = (singleGroup ? extractSkillFromTitle(singleGroup.title) : '') || baseSkillText;
      const enh = resolveEnhancedSkills(guide, defaultGuide, resolvedSkillText);

      options.push({
        id: `cc-${guide.id}`,
        name: guide.name,
        source: 'cchappy',
        skillText: resolvedSkillText,
        pentakillText: enh.pentakillText,
        enhanceFirstSkill: enh.enhanceFirstSkill,
        enhanceSecondSkill: enh.enhanceSecondSkill,
        enhanceFromFallback: enh.enhanceFromFallback,
        startingTip,
        groupTitle: singleGroup?.title,
        spells,
        items,
        optionalItems,
        startingItems,
        augmentIds,
      });
    }
  }

  if (aramhex?.coreBuilds?.length) {
    const maxAram = options.length > 0 ? 2 : 3;
    const validBuilds = aramhex.coreBuilds.filter((cb) => cb.items.length > 0).slice(0, maxAram);
    const rankedFollowUps = [...(aramhex.topItems ?? [])].sort((a, b) => {
      if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
      return b.winRate - a.winRate;
    });

    validBuilds.forEach((cb, idx) => {
      const wrPct = (cb.winRate * 100).toFixed(1);
      const core = cb.items.slice(0, 6);
      const seenIds = new Set(core.map((it) => String(it.id)));
      const seenNames = new Set(core.map((it) => it.name));
      const merged = [...core];
      const aramOptional: Array<{ id: string | number; name: string; iconUrl: string }> = [];

      for (const extra of rankedFollowUps) {
        if (seenIds.has(String(extra.id)) || seenNames.has(extra.name)) continue;
        seenIds.add(String(extra.id));
        seenNames.add(extra.name);
        if (merged.length < 6) {
          merged.push({
            id: extra.id,
            name: extra.name,
            iconUrl: extra.iconUrl,
          });
        } else if (aramOptional.length < 3) {
          aramOptional.push({
            id: extra.id,
            name: extra.name,
            iconUrl: extra.iconUrl,
          });
        } else {
          break;
        }
      }

      const extraCount = Math.max(0, merged.length - core.length);
      options.push({
        id: `ah-core-${idx + 1}`,
        name:
          extraCount > 0
            ? `核心${core.length}件+${extraCount}补装 #${idx + 1} (${wrPct}%)`
            : `高胜率核心 #${idx + 1} (${wrPct}%)`,
        source: 'aramhex',
        skillText: '',
        pentakillText: defaultEnh.pentakillText,
        enhanceFirstSkill: defaultEnh.enhanceFirstSkill,
        enhanceSecondSkill: defaultEnh.enhanceSecondSkill,
        enhanceFromFallback: defaultEnh.enhanceFromFallback,
        coreCount: core.length,
        spells: defaultAramSpells,
        items: merged,
        optionalItems: aramOptional,
        startingItems: defaultStartingItems,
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
