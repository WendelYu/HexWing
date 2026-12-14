import type {
  CCHappyGuide,
  CCHappyHeroData,
  DetectedAugmentChoice,
  FatedWeaponItemStat,
  HeroHexDetail,
  OpggHeroBuildData,
  PlaystyleOptionPayload,
  RichItemMeta,
  SingleItemStat,
  SkillKey,
} from './types.js';

export const FATED_WEAPON_AUGMENT_ID = '3081';
const UDYR_CHAMPION_ID = 77;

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

export type PlaystyleOption = PlaystyleOptionPayload;

export interface BuildPlaystylesConfig {
  preferDataFirst?: boolean;
  includeOpggReference?: boolean;
  championId?: number;
  ddragonVersion?: string;
}

/**
 * Strips Arena/Mayhem 6-digit variant prefixes (12xxxx/22xxxx/32xxxx -> base 4-digit ID)
 * so duplicate or mutually exclusive item variants are reliably recognized.
 */
export function normalizeBaseItemId(rawId: string | number): string {
  const s = String(rawId).trim();
  if (s.length === 6 && (s.startsWith('12') || s.startsWith('22') || s.startsWith('32'))) {
    return s.slice(2);
  }
  return s;
}

const BOOTS_IDS = new Set([
  '1001', '3005', '3006', '3008', '3009', '3010', '3020', '3047',
  '3111', '3117', '3158', '3168', '3170', '3171', '3172', '3173', '3174', '3175', '3176',
]);

const LAST_WHISPER_IDS = new Set(['3036', '3033', '6694', '3071', '3302', '3035']);
const BLIGHT_IDS = new Set(['3135', '3137', '4630', '8010']);
const SHEEN_IDS = new Set(['3078', '3508', '3100', '6662', '3057']);
const LIFELINE_IDS = new Set(['3053', '3156', '6673', '3040', '3155']);
const HYDRA_IDS = new Set(['3074', '3748', '6698', '6631']);
const QSS_IDS = new Set(['3139', '3140']);
const TEAR_IDS = new Set(['3004', '3042', '3003', '3040', '3119', '3121', '3070']);
const ANTIHEAL_IDS = new Set(['3033', '3165', '6609', '3075']);
const IMMOLATE_IDS = new Set(['3068', '6664']);
const LOST_CHAPTER_IDS = new Set(['6655', '2503', '3118', '3003', '3040']);

const ENCHANTER_IDS = new Set([
  '6616', '6617', '6620', '6621', '3504', '3107', '3222', '2065', '4005', '3011',
]);

const PURE_TANK_IDS = new Set([
  '2502', '2504', '3065', '3068', '3075', '3083', '3084', '3110',
  '3119', '3121', '3143', '3190', '3742', '4401', '6662', '6664', '6665', '8001', '8020',
]);

const SITUATIONAL_TECH_IDS = new Set([
  '3139', // 水银弯刀
  '3165', // 莫雷洛秘典
  '6609', // 炼金朋克链锯剑
  '3033', // 凡性的提醒
  '3102', // 女妖面纱
  '3814', // 夜之锋刃
  '3156', // 大饮魔刀
  '6695', // 巨蛇之牙
  '3026', // 守护天使
]);

const HYBRID_COMPATIBLE_IDS = new Set([
  '3430', // 123430 毁坏仪式 (AP + Crit shield, Mayhem meta on Yasuo/Yone/AP-Crit)
  '3146', // 海克斯科技枪刃
  '3124', // 鬼索的狂暴之刃
  '3115', // 纳什之牙
]);

const TACTICAL_TAGS: Record<string, string> = {
  '3033': '重伤',
  '3165': '重伤',
  '6609': '重伤',
  '3075': '反伤重伤',
  '3139': '解控',
  '3140': '解控',
  '3222': '解控',
  '3157': '保命',
  '3026': '复活',
  '6673': '保命护盾',
  '3053': '抗爆发',
  '3156': '魔抗盾',
  '3102': '法术护盾',
  '3814': '防先手',
  '2504': '强魔抗',
  '4401': '魔抗移速',
  '3065': '增疗魔抗',
  '3143': '抗暴击',
  '3110': '减攻速',
  '6333': '抗爆发',
  '3036': '破甲',
  '6694': '破甲减速',
  '3071': '团队破甲',
  '3135': '高法穿',
  '3137': '法穿治疗',
  '8010': '持续法穿',
  '3072': '吸血护盾',
  '3153': '切坦吸血',
  '2517': '全能吸血',
  '3116': '留人减速',
  '6695': '破盾',
};

export function isBootItem(rawId: string | number, types?: ReadonlyArray<string>): boolean {
  const base = normalizeBaseItemId(rawId);
  if (BOOTS_IDS.has(base)) return true;
  return Boolean(types?.includes('Boots'));
}

export function getItemTacticalTag(rawId: string | number): string | undefined {
  return TACTICAL_TAGS[normalizeBaseItemId(rawId)];
}

export function getItemExclusionGroups(
  rawId: string | number,
  types?: ReadonlyArray<string>,
): string[] {
  const base = normalizeBaseItemId(rawId);
  const groups: string[] = [];
  if (isBootItem(rawId, types)) groups.push('boots');
  if (LAST_WHISPER_IDS.has(base)) groups.push('last_whisper');
  if (BLIGHT_IDS.has(base)) groups.push('blight');
  if (SHEEN_IDS.has(base)) groups.push('sheen');
  if (LIFELINE_IDS.has(base)) groups.push('lifeline');
  if (HYDRA_IDS.has(base)) groups.push('hydra');
  if (QSS_IDS.has(base)) groups.push('qss');
  if (TEAR_IDS.has(base)) groups.push('tear');
  if (ANTIHEAL_IDS.has(base)) groups.push('antiheal');
  if (IMMOLATE_IDS.has(base)) groups.push('immolate');
  if (LOST_CHAPTER_IDS.has(base)) groups.push('lost_chapter');
  return groups;
}

interface ItemTraitProfile {
  ad: boolean;
  ap: boolean;
  crit: boolean;
  onhit: boolean;
  enchanter: boolean;
  tank: boolean;
  bruiser: boolean;
  hybrid: boolean;
}

const KNOWN_AP_IDS = new Set([
  '3089', '3100', '3115', '3116', '3118', '3135', '3137', '3152', '3157', '3165',
  '4628', '4629', '4633', '4645', '4646', '6653', '6655', '6657', '2503', '3003', '3040', '3102', '8010',
]);
const KNOWN_AD_IDS = new Set([
  '3031', '3032', '3033', '3036', '3046', '3071', '3072', '3074', '3078', '3085',
  '3087', '3091', '3094', '3095', '3124', '3139', '3142', '3153', '3156', '3161',
  '3179', '3181', '3508', '3814', '6333', '6610', '6672', '6673', '6675', '6676',
  '6692', '6694', '6695', '6696', '6697', '6698', '6699', '2512', '2517', '2523', '3004', '3042', '3053', '3748', '6631',
]);
const KNOWN_CRIT_IDS = new Set([
  '3031', '3032', '3033', '3036', '3046', '3085', '3094', '3508', '6673', '6675', '6676', '2512', '2523', '3430',
]);

function classifyItemTraits(rawId: string | number, types?: ReadonlyArray<string>): ItemTraitProfile {
  const base = normalizeBaseItemId(rawId);
  const t = new Set(types ?? []);
  const enchanter = ENCHANTER_IDS.has(base) || t.has('HealAndShieldPower');
  const hybrid = HYBRID_COMPATIBLE_IDS.has(base);
  const crit = KNOWN_CRIT_IDS.has(base) || t.has('CriticalStrike');
  const ap =
    !enchanter &&
    (KNOWN_AP_IDS.has(base) || t.has('SpellDamage') || t.has('MagicPenetration'));
  const ad =
    KNOWN_AD_IDS.has(base) ||
    t.has('Damage') ||
    t.has('ArmorPenetration') ||
    t.has('LifeSteal') ||
    (t.has('CriticalStrike') && !ap);
  const onhit = t.has('OnHit') || t.has('AttackSpeed');
  const hasDefense = t.has('Armor') || t.has('SpellBlock') || t.has('Health');
  const tank =
    PURE_TANK_IDS.has(base) ||
    (hasDefense && !ad && !ap && !crit && !enchanter && !t.has('AttackSpeed'));
  const bruiser = hasDefense && (ad || ap) && !tank;

  return { ad, ap, crit, onhit, enchanter, tank, bruiser, hybrid };
}

interface CoreArchetype {
  adCount: number;
  apCount: number;
  critCount: number;
  enchanterCount: number;
  tankCount: number;
  bruiserCount: number;
}

function inferCoreArchetype(
  coreItems: ReadonlyArray<{ id: string | number; types?: string[] }>,
  itemMeta?: Record<string, RichItemMeta>,
): CoreArchetype {
  const arch: CoreArchetype = {
    adCount: 0,
    apCount: 0,
    critCount: 0,
    enchanterCount: 0,
    tankCount: 0,
    bruiserCount: 0,
  };
  for (const it of coreItems) {
    const types = it.types ?? itemMeta?.[String(it.id)]?.types;
    const tr = classifyItemTraits(it.id, types);
    if (tr.ad) arch.adCount += 1;
    if (tr.ap) arch.apCount += 1;
    if (tr.crit) arch.critCount += 1;
    if (tr.enchanter) arch.enchanterCount += 1;
    if (tr.tank) arch.tankCount += 1;
    if (tr.bruiser) arch.bruiserCount += 1;
  }
  return arch;
}

/**
 * Evaluates whether a candidate follow-up item coherently matches the core build archetype.
 * Returns a compatibility multiplier (0 = reject from core follow-ups, 0.5..1.15 = fit weight).
 */
export function evaluateArchetypeCompatibility(
  candidateId: string | number,
  candidateTypes: ReadonlyArray<string> | undefined,
  core: CoreArchetype,
): number {
  const tr = classifyItemTraits(candidateId, candidateTypes);

  // Enchanter support items ONLY belong in enchanter builds (prevents AP Burst Lux getting 流水法杖/月石)
  if (tr.enchanter) {
    return core.enchanterCount > 0 ? 1.12 : 0;
  }

  const isPureApCore = core.apCount >= 2 && core.adCount === 0 && core.critCount === 0;
  const isPureAdCore = core.adCount >= 2 && core.apCount === 0;
  const isCritCarryCore = core.critCount >= 2 && core.tankCount === 0;
  const isTankCore = core.tankCount >= 2 && core.adCount === 0 && core.apCount === 0;

  if (isPureApCore) {
    if (tr.ad && !tr.ap && !tr.hybrid) return 0;
    if (tr.tank) return 0;
    if (tr.ap) return 1.1;
    return 0.7;
  }

  if (isCritCarryCore) {
    if (tr.tank) return 0;
    if (tr.ap && !tr.ad && !tr.crit && !tr.hybrid) return 0;
    if (tr.crit || (tr.ad && !tr.tank)) return 1.12;
    return 0.75;
  }

  if (isPureAdCore) {
    if (tr.ap && !tr.ad && !tr.hybrid) return 0;
    if (tr.tank && core.bruiserCount === 0 && core.tankCount === 0) return 0;
    if (tr.ad || tr.bruiser) return 1.08;
    return 0.8;
  }

  if (isTankCore) {
    if (tr.tank || tr.bruiser) return 1.1;
    if (tr.crit) return 0;
    return 0.7;
  }

  // Hybrid / bruiser / fighter cores allow broader synergy (e.g. Yasuo 毁坏仪式+育恩塔尔+死舞)
  if (tr.tank && core.bruiserCount === 0 && core.tankCount === 0) {
    return 0.55;
  }
  return 1.0;
}

function parseSkillPair(text: string): { first?: SkillKey; second?: SkillKey } {
  const m = text.match(/主\s*([QWER])\s*副\s*([QWER])/i);
  if (!m) return {};
  return { first: m[1].toUpperCase() as SkillKey, second: m[2].toUpperCase() as SkillKey };
}

function extractSkillFromTitle(title: string): string {
  const { first, second } = parseSkillPair(title);
  if (!first || !second) return '';
  return `主${first}副${second}`;
}

function sanitizeSkillKey(raw: string | undefined, allowR: boolean): SkillKey | undefined {
  if (!raw) return undefined;
  const up = raw.trim().toUpperCase();
  if (up === 'Q' || up === 'W' || up === 'E') return up;
  if (allowR && up === 'R') return 'R';
  return undefined;
}

/**
 * Synthesizes a clean legal 15-level skill order when only a Q/W/E priority is known.
 */
export function synthesizeSkillOrder(priority: ReadonlyArray<SkillKey>): SkillKey[] {
  const validBasic: SkillKey[] = [];
  for (const k of priority) {
    if ((k === 'Q' || k === 'W' || k === 'E') && !validBasic.includes(k)) {
      validBasic.push(k);
    }
  }
  for (const fallback of ['Q', 'W', 'E'] as SkillKey[]) {
    if (!validBasic.includes(fallback)) validBasic.push(fallback);
  }
  const [p, s, t] = validBasic;
  // Standard LoL leveling curve Lv.1..15:
  // 1:p 2:s 3:t 4:p 5:p 6:R 7:p 8:s 9:p 10:s 11:R 12:s 13:s 14:t 15:t
  return [p, s, t, p, p, 'R', p, s, p, s, 'R', s, s, t, t];
}

/**
 * Returns the recommended skill key to upgrade at the player's current or next level.
 */
export function getNextLevelSkillHint(
  skillOrder: ReadonlyArray<SkillKey> | undefined,
  playerLevel: number | null | undefined,
): { level: number; key: SkillKey } | null {
  if (!Array.isArray(skillOrder) || skillOrder.length === 0) return null;
  const lvl = typeof playerLevel === 'number' && Number.isFinite(playerLevel) ? Math.floor(playerLevel) : 1;
  const idx = Math.max(0, Math.min(skillOrder.length - 1, lvl - 1));
  const key = skillOrder[idx];
  return key ? { level: idx + 1, key } : null;
}

function isStandardGuideName(name?: string): boolean {
  if (!name) return true;
  const clean = name.trim();
  return clean === '常规出装' || clean === '常规' || clean === '推荐出装' || clean === '出装';
}

export interface ResolvedSkillInfo {
  skillText: string;
  skillPriority?: SkillKey[];
  skillOrder?: SkillKey[];
  skillWinRate?: number;
  skillPickRate?: number;
  skillSource?: 'opgg' | 'cchappy' | 'merged';
  skillEvolve?: SkillKey[];
  skillCorrectionNote?: string;
}

/**
 * Resolves verified skill priority & 1-15 leveling matrix by combining OP.GG live telemetry
 * with CCHappy playstyle overrides, rejecting invalid R-secondaries (except Udyr) and
 * auto-calibrating typos on default guides against high-confidence telemetry.
 */
export function resolveVerifiedSkills(params: {
  championId?: number;
  opgg?: OpggHeroBuildData | null;
  preferredPrimary?: string;
  preferredSecondary?: string;
  isAlternatePlaystyle?: boolean;
  isApBuild?: boolean;
}): ResolvedSkillInfo {
  const allowR = params.championId === UDYR_CHAMPION_ID;
  const opgg = params.opgg ?? null;
  const topMastery = opgg?.skillMasteries?.[0];
  const topOrder = topMastery?.builds?.[0] ?? opgg?.skillOrders?.[0];
  const topEvolve = opgg?.skillEvolves?.[0]?.ids;

  const rawPrimary = params.preferredPrimary?.trim().toUpperCase();
  const rawSecondary = params.preferredSecondary?.trim().toUpperCase();
  const cleanPrimary = sanitizeSkillKey(rawPrimary, allowR);
  const cleanSecondary = sanitizeSkillKey(rawSecondary, allowR);
  const hadInvalidR =
    !allowR &&
    ((rawPrimary === 'R' && !cleanPrimary) || (rawSecondary === 'R' && !cleanSecondary));

  // Case 1: Alternate playstyle with valid explicit primary+secondary (e.g. AP Ezreal 主Q副W, 贴膜流 LeeSin 主W副E)
  if (
    params.isAlternatePlaystyle &&
    cleanPrimary &&
    cleanSecondary &&
    cleanPrimary !== cleanSecondary
  ) {
    const matchedMastery = opgg?.skillMasteries?.find(
      (m) => m.ids[0] === cleanPrimary && m.ids[1] === cleanSecondary,
    );
    const priority: SkillKey[] = matchedMastery?.ids?.length
      ? matchedMastery.ids
      : ([
          cleanPrimary,
          cleanSecondary,
          ...(['Q', 'W', 'E'] as SkillKey[]).filter(
            (k) => k !== cleanPrimary && k !== cleanSecondary,
          ),
        ] as SkillKey[]);
    const order =
      matchedMastery?.builds?.[0]?.order ?? synthesizeSkillOrder(priority);

    return {
      skillText: `主${cleanPrimary}副${cleanSecondary}`,
      skillPriority: priority,
      skillOrder: order,
      skillWinRate: matchedMastery?.winRate,
      skillPickRate: matchedMastery?.pickRate,
      skillSource: matchedMastery ? 'merged' : 'cchappy',
      skillEvolve: topEvolve,
    };
  }

  // Case 2: OP.GG telemetry available — use as statistical ground truth!
  if (topMastery && topMastery.ids.length >= 2) {
    // If an AP alternate build has a matching OP.GG mastery, prefer it
    let chosenMastery = topMastery;
    if (
      cleanPrimary &&
      cleanSecondary &&
      cleanPrimary !== cleanSecondary &&
      !hadInvalidR
    ) {
      const exact = opgg?.skillMasteries?.find(
        (m) => m.ids[0] === cleanPrimary && m.ids[1] === cleanSecondary,
      );
      // Only let default CCHappy guide override OP.GG #1 when OP.GG #1 isn't overwhelmingly dominant (< 55% pick)
      // and the CCHappy pair actually has solid pick rate (>= 15%) in telemetry!
      if (exact && topMastery.pickRate < 0.55 && exact.pickRate >= 0.15) {
        chosenMastery = exact;
      }
    }

    const p1 = chosenMastery.ids[0];
    const p2 = chosenMastery.ids[1];
    const order = chosenMastery.builds?.[0]?.order ?? topOrder?.order ?? synthesizeSkillOrder(chosenMastery.ids);
    const cchappyRawPair =
      rawPrimary && rawSecondary ? `主${rawPrimary}副${rawSecondary}` : '';
    const verifiedPair = `主${p1}副${p2}`;

    let skillCorrectionNote: string | undefined;
    if (hadInvalidR) {
      skillCorrectionNote = `已自动修正异常加点（${cchappyRawPair} → ${verifiedPair}）`;
    } else if (
      cleanPrimary &&
      cleanSecondary &&
      (cleanPrimary !== p1 || cleanSecondary !== p2) &&
      chosenMastery.pickRate >= 0.55
    ) {
      skillCorrectionNote = `已按 ${opgg?.patch || '最新'} 实测校准（${cchappyRawPair} → ${verifiedPair} · ${(chosenMastery.pickRate * 100).toFixed(0)}%选用）`;
    }

    return {
      skillText: verifiedPair,
      skillPriority: chosenMastery.ids,
      skillOrder: order,
      skillWinRate: chosenMastery.winRate,
      skillPickRate: chosenMastery.pickRate,
      skillSource: cleanPrimary && !skillCorrectionNote ? 'merged' : 'opgg',
      skillEvolve: topEvolve,
      skillCorrectionNote,
    };
  }

  // Case 3: No OP.GG data (offline or unit test) — use sanitized CCHappy pair cleanly
  if (cleanPrimary) {
    const fallbackSecond =
      cleanSecondary && cleanSecondary !== cleanPrimary
        ? cleanSecondary
        : (['Q', 'W', 'E'] as SkillKey[]).find((k) => k !== cleanPrimary);
    const priority: SkillKey[] = [
      cleanPrimary,
      ...(fallbackSecond ? [fallbackSecond] : []),
      ...(['Q', 'W', 'E'] as SkillKey[]).filter(
        (k) => k !== cleanPrimary && k !== fallbackSecond,
      ),
    ];
    return {
      skillText: cleanSecondary
        ? `主${cleanPrimary}副${cleanSecondary}`
        : `主${cleanPrimary}副${hadInvalidR && fallbackSecond ? fallbackSecond : '-'}`,
      skillPriority: priority,
      skillOrder: synthesizeSkillOrder(priority),
      skillSource: 'cchappy',
      skillCorrectionNote: hadInvalidR
        ? `已修正异常副R加点（原 主${rawPrimary}副${rawSecondary}）`
        : undefined,
    };
  }

  return { skillText: '' };
}

function resolveEnhancedSkills(
  guide: CCHappyGuide | undefined,
  fallbackGuide: CCHappyGuide | undefined,
): {
  enhanceFirstSkill?: string;
  enhanceSecondSkill?: string;
  enhanceFromFallback?: boolean;
  pentakillText?: string;
} {
  let first = guide?.pentakillFirstSkill?.trim().toUpperCase() || '';
  let second = guide?.pentakillSecondSkill?.trim().toUpperCase() || '';

  if (!first && !second && fallbackGuide && fallbackGuide !== guide) {
    first = fallbackGuide.pentakillFirstSkill?.trim().toUpperCase() || '';
    second = fallbackGuide.pentakillSecondSkill?.trim().toUpperCase() || '';
  }

  // Only show verified CCHappy Pentakill (五杀摇滚) skill enhancements — never fabricate
  // fake 1级/18级 skill enhancements from regular primarySkill/secondarySkill leveling order.
  if (!first && !second) return {};
  const parts: string[] = [];
  if (first) parts.push(`1级${first}`);
  if (second) parts.push(`18级${second}`);
  return {
    enhanceFirstSkill: first || undefined,
    enhanceSecondSkill: second || undefined,
    enhanceFromFallback: false,
    pentakillText: `五杀 ${parts.join('/')}`,
  };
}

function buildBootsList(
  aramhex: HeroHexDetail | null,
  opgg: OpggHeroBuildData | null | undefined,
  itemMeta: Record<string, RichItemMeta> | undefined,
  ddragonVersion: string,
  preferredBoot?: { id: string | number; name: string; iconUrl: string; price?: number; description?: string },
): NonNullable<PlaystyleOption['boots']> {
  const out: NonNullable<PlaystyleOption['boots']> = [];
  const seen = new Set<string>();

  const pushBoot = (b: {
    id: string | number;
    name: string;
    iconUrl: string;
    winRate?: number;
    pickRate?: number;
    games?: number;
    price?: number;
    description?: string;
  }) => {
    const base = normalizeBaseItemId(b.id);
    if (seen.has(base)) return;
    seen.add(base);
    const meta = itemMeta?.[String(b.id)] ?? itemMeta?.[base];
    out.push({
      id: b.id,
      name: b.name || meta?.name || `鞋子 ${b.id}`,
      iconUrl:
        b.iconUrl ||
        meta?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${base}.png`,
      winRate: b.winRate,
      pickRate: b.pickRate,
      games: b.games,
      price: b.price ?? meta?.price,
      description:
        b.description ??
        (meta?.statsText
          ? meta.description
            ? `${meta.statsText}\n${meta.description}`
            : meta.statsText
          : meta?.description),
    });
  };

  if (preferredBoot) {
    const aramMatch = aramhex?.boots?.find(
      (b) => normalizeBaseItemId(b.id) === normalizeBaseItemId(preferredBoot.id),
    );
    pushBoot({
      ...preferredBoot,
      winRate: aramMatch?.winRate,
      pickRate: aramMatch?.pickRate,
      games: aramMatch?.games,
    });
  }

  for (const ab of aramhex?.boots ?? []) {
    if (out.length >= 3) break;
    pushBoot(ab);
  }

  for (const ob of opgg?.boots ?? []) {
    if (out.length >= 3) break;
    const meta = itemMeta?.[ob.id];
    pushBoot({
      id: ob.id,
      name: meta?.name || `鞋子 ${ob.id}`,
      iconUrl:
        meta?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${ob.id}.png`,
      winRate: ob.winRate,
      pickRate: ob.pickRate,
      games: ob.play,
      price: meta?.price,
    });
  }

  return out;
}

function buildStarterItemsFallback(
  aramhex: HeroHexDetail | null,
  opgg: OpggHeroBuildData | null | undefined,
  itemMeta: Record<string, RichItemMeta> | undefined,
  ddragonVersion: string,
): NonNullable<PlaystyleOption['startingItems']> {
  if (aramhex?.starterItems?.length) {
    return aramhex.starterItems.slice(0, 2).map((s) => ({
      id: s.id,
      name: s.name,
      iconUrl: s.iconUrl,
      price: s.price,
      description: s.description,
    }));
  }
  const opStarter = opgg?.starterItems?.[0];
  if (opStarter?.ids?.length) {
    // Deduplicate health potions visually while keeping distinct starter items
    const uniqueIds: string[] = [];
    for (const id of opStarter.ids) {
      if (id === '2003' && uniqueIds.includes('2003')) continue;
      uniqueIds.push(id);
    }
    return uniqueIds.slice(0, 3).map((id) => {
      const meta = itemMeta?.[id];
      return {
        id,
        name: meta?.name || `装备 ${id}`,
        iconUrl:
          meta?.iconUrl ||
          `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${id}.png`,
        price: meta?.price,
        description: meta?.statsText || meta?.description,
      };
    });
  }
  return [];
}

/**
 * Combines AramHex (15M+ Chinese Hextech ARAM matches), OP.GG (live patch skill & ARAM telemetry),
 * and CCHappy (curated Mayhem playstyle guides & Pentakill skill enhancements) into a unified,
 * archetype-coherent, mutual-exclusion-safe list of playstyles.
 */
export function buildPlaystyleOptions(
  aramhex: HeroHexDetail | null,
  cchappy: CCHappyHeroData | null,
  opgg?: OpggHeroBuildData | null,
  itemMeta?: Record<string, RichItemMeta>,
  config: BuildPlaystylesConfig = {},
): PlaystyleOption[] {
  const championId = config.championId ?? aramhex?.championId ?? opgg?.championId;
  const ddragonVersion = config.ddragonVersion || '16.24.1';
  const defaultAramSpells = aramhex?.spells[0]?.spells ?? [];
  const defaultGuide = cchappy?.guides?.[0];
  const fallbackStarters = buildStarterItemsFallback(aramhex, opgg, itemMeta, ddragonVersion);
  const defaultStartingItems =
    defaultGuide?.startingItems?.length
      ? defaultGuide.startingItems.slice(0, 3)
      : fallbackStarters;
  const defaultEnh = resolveEnhancedSkills(defaultGuide, undefined);

  const opggLastByBaseId = new Map<string, { winRate: number; pickRate: number; play: number }>();
  for (const li of opgg?.lastItems ?? []) {
    opggLastByBaseId.set(normalizeBaseItemId(li.id), {
      winRate: li.winRate,
      pickRate: li.pickRate,
      play: li.play,
    });
  }

  const enrichItem = (it: {
    id: string | number;
    name: string;
    iconUrl: string;
    price?: number;
    description?: string;
    tip?: string;
    winRate?: number;
    pickRate?: number;
    tag?: string;
  }) => {
    const meta = itemMeta?.[String(it.id)] ?? itemMeta?.[normalizeBaseItemId(it.id)];
    const mergedDesc =
      it.description ||
      (meta?.statsText
        ? meta.description
          ? `${meta.statsText}\n${meta.description}`
          : meta.statsText
        : meta?.description);
    return {
      ...it,
      name: it.name || meta?.name || `装备 ${it.id}`,
      iconUrl:
        it.iconUrl ||
        meta?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${normalizeBaseItemId(it.id)}.png`,
      price: it.price ?? meta?.price,
      description: mergedDesc,
      tag: it.tag ?? getItemTacticalTag(it.id),
    };
  };

  // --- 1. Build CCHappy Curated Options (with verified skills & boots separation) ---
  const ccOptions: PlaystyleOption[] = [];
  if (cchappy?.guides?.length) {
    for (let gIdx = 0; gIdx < cchappy.guides.length; gIdx++) {
      const guide = cchappy.guides[gIdx];
      const augmentIds = [
        ...guide.prismaticAugments,
        ...guide.goldAugments,
        ...guide.silverAugments,
      ].map((a) => String(a.id));

      const spells = guide.summonerSpells.length > 0 ? guide.summonerSpells : defaultAramSpells;
      const startingItems = (
        guide.startingItems.length > 0 ? guide.startingItems.slice(0, 3) : defaultStartingItems
      ).map((it) => enrichItem(it));
      const groups = guide.itemGroups?.filter((grp) => grp.items.length > 0) ?? [];
      const isAltGuide = gIdx > 0 || !isStandardGuideName(guide.name);

      const processItemList = (
        rawItems: typeof guide.coreItems,
        rawOptionals: typeof guide.optionalItems,
      ) => {
        const foundBoot = rawItems.find((it) =>
          isBootItem(it.id, itemMeta?.[String(it.id)]?.types),
        );
        // Keep exact items list in legacy 2-arg mode; separate boots cleanly into boots[] too
        const items = rawItems.slice(0, 6).map((it) => enrichItem(it));
        const optionalItems = rawOptionals.slice(0, 4).map((it) => enrichItem(it));
        const boots = buildBootsList(aramhex, opgg, itemMeta, ddragonVersion, foundBoot);
        return { items, optionalItems, boots };
      };

      if (groups.length > 1) {
        for (let k = 0; k < groups.length; k++) {
          const grp = groups[k];
          const overridePair = parseSkillPair(grp.title);
          const cleanTitle =
            grp.title.replace(/[（(]\s*主\s*[QWER]\s*副\s*[QWER]\s*[）)]/gi, '').trim() ||
            grp.title;
          const displayName =
            guide.name === '常规出装' ? cleanTitle : `${guide.name}·${cleanTitle}`;
          const startingTip = grp.items.find((it) => it.tip && it.tip.includes('出门'))?.tip;
          const enh = resolveEnhancedSkills(guide, defaultGuide);
          const isAltGroup = isAltGuide || k > 0 || Boolean(overridePair.first);
          const skillInfo = resolveVerifiedSkills({
            championId,
            opgg,
            preferredPrimary: overridePair.first || guide.primarySkill,
            preferredSecondary: overridePair.second || guide.secondarySkill,
            isAlternatePlaystyle: isAltGroup,
          });
          const { items, optionalItems, boots } = processItemList(grp.items, grp.optionalItems);

          ccOptions.push({
            id: `cc-${guide.id}-${grp.id}`,
            name: displayName,
            source: 'cchappy',
            sourceLabel: '高玩流派',
            badgeText: cleanTitle !== guide.name ? cleanTitle : undefined,
            skillText: skillInfo.skillText,
            skillPriority: skillInfo.skillPriority,
            skillOrder: skillInfo.skillOrder,
            skillWinRate: skillInfo.skillWinRate,
            skillPickRate: skillInfo.skillPickRate,
            skillSource: skillInfo.skillSource,
            skillEvolve: skillInfo.skillEvolve,
            skillCorrectionNote: skillInfo.skillCorrectionNote,
            pentakillText: enh.pentakillText,
            enhanceFirstSkill: enh.enhanceFirstSkill,
            enhanceSecondSkill: enh.enhanceSecondSkill,
            enhanceFromFallback: enh.enhanceFromFallback,
            startingTip,
            notes: guide.notes,
            groupTitle: grp.title,
            spells,
            boots: boots.length > 0 ? boots : undefined,
            items,
            optionalItems,
            startingItems,
            augmentIds,
          });
        }
        continue;
      }

      const singleGroup = groups[0];
      const groupSourceItems = singleGroup?.items.length ? singleGroup.items : guide.coreItems;
      const startingTip = groupSourceItems.find((it) => it.tip && it.tip.includes('出门'))?.tip;
      const rawItems =
        groupSourceItems.length > 0 ? groupSourceItems : guide.startingItems;
      const rawOptionals =
        singleGroup?.optionalItems.length ? singleGroup.optionalItems : guide.optionalItems;
      const overridePair = singleGroup ? parseSkillPair(singleGroup.title) : {};
      const skillInfo = resolveVerifiedSkills({
        championId,
        opgg,
        preferredPrimary: overridePair.first || guide.primarySkill,
        preferredSecondary: overridePair.second || guide.secondarySkill,
        isAlternatePlaystyle: isAltGuide || Boolean(overridePair.first),
      });
      const enh = resolveEnhancedSkills(guide, defaultGuide);
      const { items, optionalItems, boots } = processItemList(rawItems, rawOptionals);

      ccOptions.push({
        id: `cc-${guide.id}`,
        name: guide.name,
        source: 'cchappy',
        sourceLabel: '高玩流派',
        skillText: skillInfo.skillText,
        skillPriority: skillInfo.skillPriority,
        skillOrder: skillInfo.skillOrder,
        skillWinRate: skillInfo.skillWinRate,
        skillPickRate: skillInfo.skillPickRate,
        skillSource: skillInfo.skillSource,
        skillEvolve: skillInfo.skillEvolve,
        skillCorrectionNote: skillInfo.skillCorrectionNote,
        pentakillText: enh.pentakillText,
        enhanceFirstSkill: enh.enhanceFirstSkill,
        enhanceSecondSkill: enh.enhanceSecondSkill,
        enhanceFromFallback: enh.enhanceFromFallback,
        startingTip,
        notes: guide.notes,
        groupTitle: singleGroup?.title,
        spells,
        boots: boots.length > 0 ? boots : undefined,
        items,
        optionalItems,
        startingItems,
        augmentIds,
      });
    }
  }

  // --- 2. Build AramHex Big-Data Coherent Options (Mutual-Exclusion & Archetype Safe!) ---
  const aramOptions: PlaystyleOption[] = [];
  if (aramhex?.coreBuilds?.length) {
    const maxAram = ccOptions.length > 0 ? 2 : 3;
    // Deduplicate identical unordered 3-item cores (e.g. A+B+C vs A+C+B) so #2 showcases a genuinely distinct core build!
    const distinctBuilds: typeof aramhex.coreBuilds = [];
    const seenCoreSets = new Set<string>();
    for (const cb of aramhex.coreBuilds) {
      if (cb.items.length === 0) continue;
      const setSig = cb.items
        .map((it) => normalizeBaseItemId(it.id))
        .sort()
        .join(',');
      if (seenCoreSets.has(setSig)) continue;
      seenCoreSets.add(setSig);
      distinctBuilds.push(cb);
      if (distinctBuilds.length >= maxAram) break;
    }
    const validBuilds = distinctBuilds;
    const heroEquipGames = aramhex.equipGames ?? aramhex.heroGames ?? 0;

    validBuilds.forEach((cb, idx) => {
      const wrPct = (cb.winRate * 100).toFixed(1);
      const core = cb.items.slice(0, 6).map((it) => enrichItem(it));
      const coreArch = inferCoreArchetype(cb.items, itemMeta);

      const seenBaseIds = new Set<string>();
      const seenNames = new Set<string>();
      const usedGroups = new Set<string>();
      const merged: PlaystyleOption['items'] = [];
      const aramOptional: NonNullable<PlaystyleOption['optionalItems']> = [];

      for (const item of core) {
        const base = normalizeBaseItemId(item.id);
        seenBaseIds.add(base);
        seenNames.add(item.name);
        for (const grp of getItemExclusionGroups(item.id, itemMeta?.[String(item.id)]?.types)) {
          usedGroups.add(grp);
        }
        merged.push(item);
      }

      // Score candidate follow-ups by: Bayesian/score + archetype compatibility + OP.GG corroboration
      const candidates: Array<{
        stat: SingleItemStat;
        fitScore: number;
        isSituationalTech: boolean;
      }> = [];

      for (const extra of aramhex.topItems ?? []) {
        const base = normalizeBaseItemId(extra.id);
        if (seenBaseIds.has(base) || seenNames.has(extra.name)) continue;
        const extraTypes = extra.types ?? itemMeta?.[String(extra.id)]?.types ?? itemMeta?.[base]?.types;
        if (isBootItem(extra.id, extraTypes)) continue;

        const compat = evaluateArchetypeCompatibility(extra.id, extraTypes, coreArch);
        if (compat <= 0) continue;

        const pickRate =
          typeof extra.pickRate === 'number'
            ? extra.pickRate
            : heroEquipGames > 0
              ? extra.games / heroEquipGames
              : 0.05;
        const opMatch = opggLastByBaseId.get(base);
        const opBonus = opMatch && opMatch.pickRate >= 0.05 ? 0.012 : 0;
        const lowPickPenalty =
          heroEquipGames >= 50000 && pickRate < 0.015 ? -0.025 : 0;
        const baseScore = extra.score ?? extra.winRate;
        const fitScore = baseScore * compat + opBonus + lowPickPenalty;

        const isSituationalTech =
          SITUATIONAL_TECH_IDS.has(base) ||
          (heroEquipGames >= 50000 && pickRate < 0.015);

        candidates.push({ stat: extra, fitScore, isSituationalTech });
      }

      candidates.sort((a, b) => {
        if (a.stat.lowSample !== b.stat.lowSample) return a.stat.lowSample ? 1 : -1;
        if (a.isSituationalTech !== b.isSituationalTech) return a.isSituationalTech ? 1 : -1;
        return b.fitScore - a.fitScore;
      });

      const canAddToMerged = (extra: SingleItemStat): boolean => {
        const extraTypes = extra.types ?? itemMeta?.[String(extra.id)]?.types;
        const groups = getItemExclusionGroups(extra.id, extraTypes);
        for (const g of groups) {
          if (usedGroups.has(g)) return false;
        }
        return true;
      };

      const markUsed = (extra: SingleItemStat) => {
        const base = normalizeBaseItemId(extra.id);
        seenBaseIds.add(base);
        seenNames.add(extra.name);
        const extraTypes = extra.types ?? itemMeta?.[String(extra.id)]?.types;
        for (const g of getItemExclusionGroups(extra.id, extraTypes)) {
          usedGroups.add(g);
        }
      };

      // Fill slots 4..6 with coherent, non-conflicting mainstream items
      for (const c of candidates) {
        if (merged.length >= 6) break;
        if (c.isSituationalTech && candidates.filter((x) => !x.isSituationalTech).length >= 3) {
          continue;
        }
        if (!canAddToMerged(c.stat)) continue;
        markUsed(c.stat);
        merged.push(
          enrichItem({
            id: c.stat.id,
            name: c.stat.name,
            iconUrl: c.stat.iconUrl,
            price: c.stat.price,
            description: c.stat.description,
            winRate: c.stat.winRate,
            pickRate: c.stat.pickRate,
          }),
        );
      }

      // If still < 6 slots (e.g. small mock dataset), relax situational filter while still respecting exclusions
      for (const c of candidates) {
        if (merged.length >= 6) break;
        const base = normalizeBaseItemId(c.stat.id);
        if (seenBaseIds.has(base) || seenNames.has(c.stat.name)) continue;
        if (!canAddToMerged(c.stat)) continue;
        markUsed(c.stat);
        merged.push(
          enrichItem({
            id: c.stat.id,
            name: c.stat.name,
            iconUrl: c.stat.iconUrl,
            price: c.stat.price,
            description: c.stat.description,
            winRate: c.stat.winRate,
            pickRate: c.stat.pickRate,
          }),
        );
      }

      // Fill situational/optional counters (up to 4)
      for (const c of candidates) {
        if (aramOptional.length >= 4) break;
        const base = normalizeBaseItemId(c.stat.id);
        if (seenBaseIds.has(base) || seenNames.has(c.stat.name)) continue;
        seenBaseIds.add(base);
        seenNames.add(c.stat.name);
        aramOptional.push(
          enrichItem({
            id: c.stat.id,
            name: c.stat.name,
            iconUrl: c.stat.iconUrl,
            price: c.stat.price,
            description: c.stat.description,
            winRate: c.stat.winRate,
          }),
        );
      }

      const boots = buildBootsList(aramhex, opgg, itemMeta, ddragonVersion);
      const skillInfo = resolveVerifiedSkills({
        championId,
        opgg,
        isApBuild: coreArch.apCount >= 2 && coreArch.adCount === 0,
      });

      const extraCount = Math.max(0, merged.length - core.length);
      aramOptions.push({
        id: `ah-core-${idx + 1}`,
        name:
          extraCount > 0
            ? `核心${core.length}件+${extraCount}补装 #${idx + 1} (${wrPct}%)`
            : `高胜率核心 #${idx + 1} (${wrPct}%)`,
        source: 'aramhex',
        sourceLabel: '国服海克斯大数据',
        badgeText: idx === 0 ? '大数据推荐' : `方案 #${idx + 1}`,
        winRate: cb.winRate,
        pickRate: cb.pickRate,
        games: cb.games,
        skillText: skillInfo.skillText,
        skillPriority: skillInfo.skillPriority,
        skillOrder: skillInfo.skillOrder,
        skillWinRate: skillInfo.skillWinRate,
        skillPickRate: skillInfo.skillPickRate,
        skillSource: skillInfo.skillSource,
        skillEvolve: skillInfo.skillEvolve,
        pentakillText: defaultEnh.pentakillText,
        enhanceFirstSkill: defaultEnh.enhanceFirstSkill,
        enhanceSecondSkill: defaultEnh.enhanceSecondSkill,
        enhanceFromFallback: defaultEnh.enhanceFromFallback,
        coreCount: core.length,
        spells: defaultAramSpells,
        boots: boots.length > 0 ? boots : undefined,
        items: merged,
        optionalItems: aramOptional,
        startingItems: defaultStartingItems.map((it) => enrichItem(it)),
        augmentIds: [],
      });
    });
  }

  // --- 3. Optional OP.GG Classic ARAM Reference Option (when requested & distinct) ---
  const opggOptions: PlaystyleOption[] = [];
  if (config.includeOpggReference && opgg?.coreItems?.length) {
    const topOp = opgg.coreItems[0];
    const cleanCoreIds = topOp.ids.filter((id) => !isBootItem(id, itemMeta?.[id]?.types));
    if (cleanCoreIds.length >= 2) {
      const coreSig = cleanCoreIds.slice(0, 3).map(normalizeBaseItemId).sort().join(',');
      const alreadyExists = [...aramOptions, ...ccOptions].some((opt) => {
        const sig = opt.items
          .filter((x) => !isBootItem(x.id, itemMeta?.[String(x.id)]?.types))
          .slice(0, 3)
          .map((x) => normalizeBaseItemId(x.id))
          .sort()
          .join(',');
        return sig === coreSig;
      });

      if (!alreadyExists) {
        const seen = new Set<string>();
        const usedGroups = new Set<string>();
        const items: PlaystyleOption['items'] = [];
        for (const id of cleanCoreIds.slice(0, 4)) {
          const base = normalizeBaseItemId(id);
          if (seen.has(base)) continue;
          seen.add(base);
          for (const g of getItemExclusionGroups(id, itemMeta?.[id]?.types)) usedGroups.add(g);
          items.push(enrichItem({ id, name: itemMeta?.[id]?.name || `装备 ${id}`, iconUrl: '' }));
        }
        const coreArch = inferCoreArchetype(items, itemMeta);
        const optItems: NonNullable<PlaystyleOption['optionalItems']> = [];

        for (const li of opgg.lastItems) {
          const base = normalizeBaseItemId(li.id);
          const meta = itemMeta?.[li.id] ?? itemMeta?.[base];
          // Skip incomplete component items (e.g. B.F. Sword 1038, Tear 3070) in late-game slots
          if (meta?.price !== undefined && meta.price < 2000) continue;
          if (seen.has(base) || isBootItem(li.id, meta?.types)) continue;
          const compat = evaluateArchetypeCompatibility(li.id, meta?.types, coreArch);
          if (compat <= 0) continue;
          const groups = getItemExclusionGroups(li.id, meta?.types);
          const conflict = groups.some((g) => usedGroups.has(g));
          if (items.length < 6 && !conflict) {
            seen.add(base);
            for (const g of groups) usedGroups.add(g);
            items.push(
              enrichItem({
                id: li.id,
                name: meta?.name || `装备 ${li.id}`,
                iconUrl: '',
                winRate: li.winRate,
                pickRate: li.pickRate,
              }),
            );
          } else if (optItems.length < 4) {
            seen.add(base);
            optItems.push(
              enrichItem({
                id: li.id,
                name: meta?.name || `装备 ${li.id}`,
                iconUrl: '',
                winRate: li.winRate,
              }),
            );
          }
        }

        const skillInfo = resolveVerifiedSkills({ championId, opgg });
        const boots = buildBootsList(null, opgg, itemMeta, ddragonVersion);
        const opStarters = buildStarterItemsFallback(null, opgg, itemMeta, ddragonVersion);
        opggOptions.push({
          id: 'opgg-aram-1',
          name: `OP.GG 经典参考 (${(topOp.winRate * 100).toFixed(1)}%)`,
          source: 'opgg',
          sourceLabel: `OP.GG ${opgg.patch || '实时'}`,
          badgeText: '国际服参考',
          winRate: topOp.winRate,
          pickRate: topOp.pickRate,
          games: topOp.play,
          skillText: skillInfo.skillText,
          skillPriority: skillInfo.skillPriority,
          skillOrder: skillInfo.skillOrder,
          skillWinRate: skillInfo.skillWinRate,
          skillPickRate: skillInfo.skillPickRate,
          skillSource: 'opgg',
          skillEvolve: skillInfo.skillEvolve,
          pentakillText: defaultEnh.pentakillText,
          enhanceFirstSkill: defaultEnh.enhanceFirstSkill,
          enhanceSecondSkill: defaultEnh.enhanceSecondSkill,
          enhanceFromFallback: defaultEnh.enhanceFromFallback,
          coreCount: Math.min(3, cleanCoreIds.length),
          spells: defaultAramSpells,
          boots: boots.length > 0 ? boots : undefined,
          items,
          optionalItems: optItems,
          startingItems: opStarters,
          augmentIds: [],
        });
      }
    }
  }

  // When preferDataFirst is enabled (Desktop / Web / Overlay live mode), lead with the
  // highest-confidence Chinese-server 15M+ match AramHex core build, followed by curated CCHappy playstyles!
  if (config.preferDataFirst && aramOptions.length > 0) {
    return [...aramOptions, ...ccOptions, ...opggOptions];
  }

  return [...ccOptions, ...aramOptions, ...opggOptions];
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
