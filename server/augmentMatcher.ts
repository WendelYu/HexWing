import type {
  AugmentRarity,
  AugmentTier,
  CCHappyHeroData,
  DetectedAugmentChoice,
  HeroHexDetail,
} from '../shared/types.js';

export interface OcrTextLine {
  text: string;
  cx: number;
}

interface DictionaryEntry {
  augmentId: string;
  name: string;
  norm: string;
  rarity: AugmentRarity;
  winRate?: number;
  delta?: number;
  games?: number;
  lowSample?: boolean;
  tier?: AugmentTier;
  isMustPick?: boolean;
  isTrap?: boolean;
  cchappyNote?: string;
}

export function normalizeCnText(text: string): string {
  return text
    .trim()
    .replace(/[\s·•:：\-—_.,，。!！?？'"“”‘’()（）[\]【】/\\|0-9]+/g, '')
    .toLowerCase();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function bigramDice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) {
    return a === b ? 1 : 0;
  }
  const counts = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const c = counts.get(bg) ?? 0;
    if (c > 0) {
      matches++;
      counts.set(bg, c - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

export function similarityScore(aRaw: string, bRaw: string): number {
  const a = normalizeCnText(aRaw);
  const b = normalizeCnText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const maxLen = Math.max(a.length, b.length);
  const minLen = Math.min(a.length, b.length);
  const levScore = 1 - levenshtein(a, b) / maxLen;
  const dice = bigramDice(a, b);
  let score = 0.65 * levScore + 0.35 * dice;

  if (minLen >= 2 && (a.includes(b) || b.includes(a))) {
    score = Math.max(score, 0.72 + (minLen / maxLen) * 0.25);
  }

  return Math.min(1, Math.max(0, score));
}

function buildDictionary(
  aramhex: HeroHexDetail | null,
  cchappy: CCHappyHeroData | null,
): DictionaryEntry[] {
  const byNorm = new Map<string, DictionaryEntry>();

  if (aramhex) {
    const all = [
      ...aramhex.augments.prismatic,
      ...aramhex.augments.gold,
      ...aramhex.augments.silver,
    ];
    for (const a of all) {
      const norm = normalizeCnText(a.name);
      if (!norm) continue;
      byNorm.set(norm, {
        augmentId: a.id,
        name: a.name,
        norm,
        rarity: a.rarity,
        winRate: a.winRate,
        delta: a.delta,
        games: a.games,
        lowSample: a.lowSample,
        tier: a.tier,
        isMustPick: a.isMustPick,
        isTrap: a.isTrap,
      });
    }
  }

  if (cchappy && cchappy.guides.length > 0) {
    for (const g of cchappy.guides) {
      const lists = [
        ...g.prismaticAugments,
        ...g.goldAugments,
        ...g.silverAugments,
        ...g.trapAugments,
      ];
      for (const ca of lists) {
        const norm = normalizeCnText(ca.name);
        if (!norm) continue;
        const note = ca.gameplay || ca.description;
        const isTrapFlag = g.trapAugments.some((t) => t.id === ca.id);
        const existing = byNorm.get(norm);
        if (existing) {
          existing.cchappyNote = existing.cchappyNote ?? note;
          if (ca.isMustPick) existing.isMustPick = true;
          if (isTrapFlag) existing.isTrap = true;
        } else {
          byNorm.set(norm, {
            augmentId: String(ca.id),
            name: ca.name,
            norm,
            rarity: ca.rarity,
            isMustPick: ca.isMustPick,
            isTrap: isTrapFlag,
            cchappyNote: note,
          });
        }
      }
    }
  }

  return Array.from(byNorm.values());
}

function slotOfCx(cx: number): 0 | 1 | 2 {
  if (cx < 0.38) return 0;
  if (cx <= 0.62) return 1;
  return 2;
}

function formatChoiceReason(c: Omit<DetectedAugmentChoice, 'recommended' | 'reason'>, isTop: boolean): string {
  const parts: string[] = [];
  if (isTop) {
    parts.push(c.winRate !== undefined ? `推荐首选 ${(c.winRate * 100).toFixed(1)}%` : '推荐首选');
  } else if (c.winRate !== undefined) {
    parts.push(`${(c.winRate * 100).toFixed(1)}%`);
  }
  if (c.delta !== undefined) {
    const pct = (c.delta * 100).toFixed(1);
    parts.push(`(${c.delta >= 0 ? `+${pct}%` : `${pct}%`})`);
  }
  if (c.isMustPick) parts.push('· 必拿');
  else if (c.isTrap) parts.push('· 避坑');
  else if (c.lowSample) parts.push('· 样本少');
  return parts.join(' ') || '已识别';
}

export function matchAugmentChoices(
  lines: OcrTextLine[],
  aramhex: HeroHexDetail | null,
  cchappy: CCHappyHeroData | null,
  options?: { minConfidence?: number },
): { choices: DetectedAugmentChoice[]; inferredRarity: AugmentRarity | null } {
  const minConfidence = options?.minConfidence ?? 0.52;
  const dict = buildDictionary(aramhex, cchappy);
  if (dict.length === 0 || lines.length === 0) {
    return { choices: [], inferredRarity: null };
  }

  const slotLines: [string[], string[], string[]] = [[], [], []];
  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    slotLines[slotOfCx(line.cx)].push(text);
  }

  const candidates: Array<Omit<DetectedAugmentChoice, 'recommended' | 'reason'>> = [];

  for (const slot of [0, 1, 2] as const) {
    const texts = slotLines[slot];
    if (texts.length === 0) continue;

    // Evaluate individual lines and adjacent joined pairs (for wrapped augment titles).
    const probeStrings = new Set<string>(texts);
    for (let i = 0; i < texts.length - 1; i++) {
      probeStrings.add(`${texts[i]}${texts[i + 1]}`);
    }

    let bestEntry: DictionaryEntry | null = null;
    let bestScore = 0;
    let bestRaw = texts[0];

    for (const raw of probeStrings) {
      const normRaw = normalizeCnText(raw);
      if (normRaw.length < 2) continue;
      for (const entry of dict) {
        const s = similarityScore(normRaw, entry.norm);
        if (s > bestScore) {
          bestScore = s;
          bestEntry = entry;
          bestRaw = raw;
        }
      }
    }

    if (bestEntry && bestScore >= minConfidence) {
      candidates.push({
        slot,
        augmentId: bestEntry.augmentId,
        name: bestEntry.name,
        rarity: bestEntry.rarity,
        rawText: bestRaw,
        confidence: Math.round(bestScore * 100) / 100,
        winRate: bestEntry.winRate,
        delta: bestEntry.delta,
        games: bestEntry.games,
        lowSample: bestEntry.lowSample,
        tier: bestEntry.tier,
        isMustPick: bestEntry.isMustPick,
        isTrap: bestEntry.isTrap,
        cchappyNote: bestEntry.cchappyNote,
      });
    }
  }

  if (candidates.length === 0) {
    return { choices: [], inferredRarity: null };
  }

  const scoreChoice = (c: Omit<DetectedAugmentChoice, 'recommended' | 'reason'>): number => {
    const base = c.winRate ?? 0.5;
    const mustBonus = c.isMustPick ? 0.025 : 0;
    const lowPenalty = c.lowSample ? 0.025 : 0;
    const trapPenalty = c.isTrap ? 0.08 : 0;
    return base + mustBonus - lowPenalty - trapPenalty;
  };

  let topIdx = 0;
  let topScore = -Infinity;
  candidates.forEach((c, i) => {
    const sc = scoreChoice(c);
    if (sc > topScore) {
      topScore = sc;
      topIdx = i;
    }
  });

  const choices: DetectedAugmentChoice[] = candidates.map((c, idx) => {
    const recommended = idx === topIdx;
    return {
      ...c,
      recommended,
      reason: formatChoiceReason(c, recommended),
    };
  });

  const rarityCounts: Record<AugmentRarity, number> = { prismatic: 0, gold: 0, silver: 0 };
  for (const c of choices) rarityCounts[c.rarity] += 1;
  let inferredRarity: AugmentRarity | null = null;
  let maxCount = 0;
  for (const r of ['prismatic', 'gold', 'silver'] as const) {
    if (rarityCounts[r] > maxCount) {
      maxCount = rarityCounts[r];
      inferredRarity = r;
    }
  }

  return { choices, inferredRarity };
}

export function selectBestGuideForAugments(
  cchappy: CCHappyHeroData | null,
  pickedAugmentIds: string[],
): number {
  if (!cchappy || cchappy.guides.length <= 1 || pickedAugmentIds.length === 0) {
    return 0;
  }

  const pickedSet = new Set(pickedAugmentIds.map(String));
  let bestIdx = 0;
  let bestMatches = -1;

  cchappy.guides.forEach((guide, idx) => {
    const allAugIds = [
      ...guide.prismaticAugments,
      ...guide.goldAugments,
      ...guide.silverAugments,
    ].map((a) => String(a.id));

    let matches = 0;
    for (const id of allAugIds) {
      if (pickedSet.has(id)) matches += 1;
    }
    if (matches > bestMatches) {
      bestMatches = matches;
      bestIdx = idx;
    }
  });

  return bestIdx;
}
