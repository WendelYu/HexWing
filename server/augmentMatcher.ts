import type {
  AugmentRarity,
  AugmentTier,
  CCHappyHeroData,
  DetectedAugmentChoice,
  HeroHexDetail,
} from '../shared/types.js';
import { findRankInRarity } from '../shared/augmentStages.js';

export interface OcrTextLine {
  text: string;
  cx: number;
  cy?: number;
  slotHint?: 0 | 1 | 2;
}

export interface GlobalAugmentMeta {
  id: string;
  name: string;
  rarity: AugmentRarity;
}

interface DictionaryEntry {
  augmentId: string;
  name: string;
  norm: string;
  prefixNorm?: string;
  aliases: string[];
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

/**
 * Verified CN OCR misread aliases curated from real AramHex logs
 * (czgreat/aramhex lolhex/data/augment_aliases.json).
 */
const AUGMENT_OCR_ALIASES: Record<string, string[]> = {
  '1005': ['喂鸣喂鸣', '鳴咿鳴咿', '呜鸣警报', '鸣鸣警报'],
  '1026': ['别乏眼'],
  '1063': ['侠盗恆毅', '侠盗恒毅'],
  '1136': ['扇巴学'],
  '1211': ['杀参時間', '杀参时间'],
  '1420': ['秦鳴曲', '秦鸣曲', '奏嗚曲', '奏呜曲'],
  '3058': ['喻喻怪兽'],
};

/**
 * Common Traditional -> Simplified Chinese characters frequently emitted by
 * Windows WinRT OCR on stylized LoL game fonts.
 */
const TRAD_TO_SIMP: Record<string, string> = {
  恆: '恒', 鳴: '鸣', 嗚: '呜', 時: '时', 間: '间', 劍: '剑', 護: '护', 術: '术',
  擊: '击', 傷: '伤', 殺: '杀', 強: '强', 雙: '双', 無: '无', 極: '极', 靈: '灵',
  風: '风', 電: '电', 龍: '龙', 戰: '战', 師: '师', 聖: '圣', 進: '进', 連: '连',
  衝: '冲', 閃: '闪', 現: '现', 絕: '绝', 對: '对', 變: '变', 體: '体', 頭: '头',
  發: '发', 動: '动', 機: '机', 運: '运', 氣: '气', 會: '会', 來: '来', 從: '从',
  與: '与', 為: '为', 點: '点', 開: '开', 關: '关', 門: '门', 號: '号', 響: '响',
  惡: '恶', 夢: '梦', 萬: '万', 億: '亿', 寶: '宝', 鐵: '铁', 銀: '银', 鑽: '钻',
  藥: '药', 書: '书', 學: '学', 覺: '觉', 視: '视', 見: '见', 說: '说', 話: '话',
  語: '语', 請: '请', 讓: '让', 該: '该', 試: '试', 識: '识', 讀: '读', 買: '买',
  賣: '卖', 質: '质', 賞: '赏', 贈: '赠', 贏: '赢', 轉: '转', 輕: '轻', 輪: '轮',
  輸: '输', 還: '还', 這: '这', 遠: '远', 遲: '迟', 選: '选',
  遺: '遗', 邊: '边', 長: '长', 問: '问', 隊: '队', 階: '阶', 陽: '阳', 陰: '阴',
  陣: '阵', 險: '险', 隱: '隐', 難: '难', 離: '离', 雲: '云', 靜: '静', 頁: '页',
  頂: '顶', 項: '项', 順: '顺', 須: '须', 預: '预', 領: '领', 額: '额', 題: '题',
  顏: '颜', 願: '愿', 類: '类', 飛: '飞', 飯: '饭', 飲: '饮', 飾: '饰', 餅: '饼',
  養: '养', 餘: '余', 馬: '马', 驅: '驱', 驗: '验', 驚: '惊', 髮: '发', 鬥: '斗',
  魚: '鱼', 鮮: '鲜', 鳥: '鸟', 鳳: '凤', 鷹: '鹰', 麥: '麦', 黃: '黄', 齊: '齐',
  齒: '齿', 齡: '龄', 龜: '龟',
};

function foldTraditional(text: string): string {
  let out = '';
  for (const ch of text) {
    out += TRAD_TO_SIMP[ch] ?? ch;
  }
  return out;
}

export function normalizeCnText(text: string): string {
  return foldTraditional(text.normalize('NFKC'))
    .trim()
    .replace(/[\s·•:：\-—_.,，。!！?？'"“”‘’()（）[\]【】/\\|<>《》「」『』+*=~`0-9]+/g, '')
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

function unigramDice(a: string, b: string): number {
  const counts = new Map<string, number>();
  for (const ch of a) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let matches = 0;
  for (const ch of b) {
    const c = counts.get(ch) ?? 0;
    if (c > 0) {
      matches++;
      counts.set(ch, c - 1);
    }
  }
  return (2 * matches) / (a.length + b.length);
}

export function similarityScore(aRaw: string, bRaw: string): number {
  const a = normalizeCnText(aRaw);
  const b = normalizeCnText(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Single-character names (like "邦!") must match exactly to avoid false hits.
  if (a.length < 2 || b.length < 2) {
    return 0;
  }

  const maxLen = Math.max(a.length, b.length);
  const minLen = Math.min(a.length, b.length);
  const levScore = 1 - levenshtein(a, b) / maxLen;
  const dice = bigramDice(a, b);
  const charDice = unigramDice(a, b);
  let score = 0.55 * levScore + 0.1 * dice + 0.35 * charDice;

  // Allow clean substring match ONLY when OCR includes a short prefix/suffix around an augment name >= 3 chars (e.g., "棱彩珠光护手")
  if (b.length >= 3 && a.length >= b.length && a.length - b.length <= 2 && a.includes(b)) {
    score = Math.max(score, 0.78 + (b.length / a.length) * 0.2);
  }

  return Math.min(1, Math.max(0, score));
}

function extractPrefixNorm(name: string): string | undefined {
  const sepIdx = name.search(/[:：]/);
  if (sepIdx <= 0) return undefined;
  const prefix = normalizeCnText(name.slice(0, sepIdx));
  return prefix.length >= 2 ? prefix : undefined;
}

function buildDictionary(
  aramhex: HeroHexDetail | null,
  cchappy: CCHappyHeroData | null,
  allAugments?: GlobalAugmentMeta[],
): DictionaryEntry[] {
  const byId = new Map<string, DictionaryEntry>();
  const byNorm = new Map<string, DictionaryEntry>();

  const attachAliases = (entry: DictionaryEntry) => {
    const extra = AUGMENT_OCR_ALIASES[entry.augmentId];
    if (!extra) return;
    for (const al of extra) {
      const n = normalizeCnText(al);
      if (n && !entry.aliases.includes(n)) {
        entry.aliases.push(n);
      }
    }
  };

  if (allAugments) {
    for (const a of allAugments) {
      const norm = normalizeCnText(a.name);
      if (!norm) continue;
      const entry: DictionaryEntry = {
        augmentId: String(a.id),
        name: a.name,
        norm,
        prefixNorm: extractPrefixNorm(a.name),
        aliases: [],
        rarity: a.rarity,
      };
      attachAliases(entry);
      byId.set(entry.augmentId, entry);
      byNorm.set(norm, entry);
    }
  }

  if (aramhex) {
    const all = [
      ...aramhex.augments.prismatic,
      ...aramhex.augments.gold,
      ...aramhex.augments.silver,
    ];
    for (const a of all) {
      const norm = normalizeCnText(a.name);
      if (!norm) continue;
      const existing = byId.get(String(a.id)) ?? byNorm.get(norm);
      if (existing) {
        existing.winRate = a.winRate;
        existing.delta = a.delta;
        existing.games = a.games;
        existing.lowSample = a.lowSample;
        existing.tier = a.tier;
        existing.isMustPick = a.isMustPick;
        existing.isTrap = a.isTrap;
      } else {
        const entry: DictionaryEntry = {
          augmentId: a.id,
          name: a.name,
          norm,
          prefixNorm: extractPrefixNorm(a.name),
          aliases: [],
          rarity: a.rarity,
          winRate: a.winRate,
          delta: a.delta,
          games: a.games,
          lowSample: a.lowSample,
          tier: a.tier,
          isMustPick: a.isMustPick,
          isTrap: a.isTrap,
        };
        attachAliases(entry);
        byId.set(entry.augmentId, entry);
        byNorm.set(norm, entry);
      }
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
        const existing = byId.get(String(ca.id)) ?? byNorm.get(norm);
        if (existing) {
          existing.cchappyNote = existing.cchappyNote ?? note;
          if (ca.isMustPick) existing.isMustPick = true;
          if (isTrapFlag) existing.isTrap = true;
        } else {
          const entry: DictionaryEntry = {
            augmentId: String(ca.id),
            name: ca.name,
            norm,
            prefixNorm: extractPrefixNorm(ca.name),
            aliases: [],
            rarity: ca.rarity,
            isMustPick: ca.isMustPick,
            isTrap: isTrapFlag,
            cchappyNote: note,
          };
          attachAliases(entry);
          byId.set(entry.augmentId, entry);
          byNorm.set(norm, entry);
        }
      }
    }
  }

  return Array.from(byId.values());
}

function slotOfLine(line: OcrTextLine): 0 | 1 | 2 {
  if (line.slotHint === 0 || line.slotHint === 1 || line.slotHint === 2) {
    return line.slotHint;
  }
  if (line.cx < 0.405) return 0;
  if (line.cx <= 0.595) return 1;
  return 2;
}

function scoreEntryAgainstRaw(normRaw: string, entry: DictionaryEntry): number {
  let best = similarityScore(normRaw, entry.norm);
  if (best >= 1) return 1;
  for (const al of entry.aliases) {
    const s = similarityScore(normRaw, al);
    if (s > best) best = s;
  }
  if (entry.prefixNorm && best > 0) {
    let hasPrefixChar = false;
    for (const ch of entry.prefixNorm) {
      if (normRaw.includes(ch)) {
        hasPrefixChar = true;
        break;
      }
    }
    if (!hasPrefixChar) {
      best *= 0.62;
    }
  }
  return best;
}

function isUiOrAnvilNoiseLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^\s*#\s*\d+/.test(trimmed)) return true;
  if (/[%％]\s*$/.test(trimmed)) return true;
  if (trimmed.includes('锻造器')) return true;
  const norm = normalizeCnText(trimmed);
  if (!norm || norm.endsWith('碎片')) return true;
  return false;
}

interface LineMatchCandidate {
  slot: 0 | 1 | 2;
  entry: DictionaryEntry;
  score: number;
  rawText: string;
  cy?: number;
}

function matchBestForSlot(
  lines: OcrTextLine[],
  slot: 0 | 1 | 2,
  dict: DictionaryEntry[],
  minConfidence: number,
  preferredRarity?: AugmentRarity,
): LineMatchCandidate | null {
  if (lines.length === 0) return null;

  const cleanLines = lines.filter((l) => !isUiOrAnvilNoiseLine(l.text));
  if (cleanLines.length === 0) return null;

  // Build individual lines and adjacent joined pairs (for wrapped 2-line titles).
  const probes: Array<{ raw: string; cy?: number }> = [];
  const seenProbe = new Set<string>();
  const addProbe = (raw: string, cy?: number) => {
    const norm = normalizeCnText(raw);
    if (!norm || norm.length > 16 || seenProbe.has(norm)) return;
    seenProbe.add(norm);
    probes.push({ raw, cy });
  };

  for (const l of cleanLines) {
    addProbe(l.text, l.cy);
  }
  for (let i = 0; i < cleanLines.length - 1; i++) {
    const a = cleanLines[i];
    const b = cleanLines[i + 1];
    const closeY = a.cy === undefined || b.cy === undefined || Math.abs(a.cy - b.cy) <= 0.14;
    if (closeY) {
      addProbe(`${a.text}${b.text}`, a.cy ?? b.cy);
    }
  }

  let bestCandidate: LineMatchCandidate | null = null;

  for (const probe of probes) {
    const normRaw = normalizeCnText(probe.raw);
    if (!normRaw) continue;

    let top1: { entry: DictionaryEntry; score: number } | null = null;
    let top2Score = 0;

    for (const entry of dict) {
      let s = scoreEntryAgainstRaw(normRaw, entry);
      if (s <= 0) continue;
      if (preferredRarity && entry.rarity === preferredRarity && s >= minConfidence - 0.04 && s < 1) {
        s = Math.min(0.99, s + 0.04);
      }
      if (!top1 || s > top1.score) {
        if (top1 && top1.entry.augmentId !== entry.augmentId) {
          top2Score = Math.max(top2Score, top1.score);
        }
        top1 = { entry, score: s };
      } else if (entry.augmentId !== top1.entry.augmentId && s > top2Score) {
        top2Score = s;
      }
    }

    if (!top1 || top1.score < minConfidence) continue;
    // Margin guard (like AramHex NameMatcher): avoid ambiguous fuzzy guesses.
    if (top1.score < 0.95 && top1.score - top2Score < 0.06) continue;

    if (!bestCandidate || top1.score > bestCandidate.score) {
      bestCandidate = {
        slot,
        entry: top1.entry,
        score: top1.score,
        rawText: probe.raw,
        cy: probe.cy,
      };
    }
  }

  return bestCandidate;
}

function formatChoiceReason(
  c: Omit<DetectedAugmentChoice, 'recommended' | 'reason'>,
  isTop: boolean,
): string {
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
  options?: { minConfidence?: number; allAugments?: GlobalAugmentMeta[] },
): { choices: DetectedAugmentChoice[]; inferredRarity: AugmentRarity | null } {
  const minConfidence = options?.minConfidence ?? 0.62;
  const dict = buildDictionary(aramhex, cchappy, options?.allAugments);
  if (dict.length === 0 || lines.length === 0) {
    return { choices: [], inferredRarity: null };
  }

  const slotLines: [OcrTextLine[], OcrTextLine[], OcrTextLine[]] = [[], [], []];
  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    slotLines[slotOfLine(line)].push({ ...line, text });
  }

  // Pass 1: find best candidate per slot.
  const initialMatches: Array<LineMatchCandidate | null> = [0, 1, 2].map((slot) =>
    matchBestForSlot(slotLines[slot as 0 | 1 | 2], slot as 0 | 1 | 2, dict, minConfidence),
  );

  // Determine majority rarity across matched slots to break ties on noisy 3rd card.
  const rarityCounts: Record<AugmentRarity, number> = { prismatic: 0, gold: 0, silver: 0 };
  for (const m of initialMatches) {
    if (m) rarityCounts[m.entry.rarity] += 1;
  }
  let majorityRarity: AugmentRarity | undefined;
  let majorityCount = 0;
  for (const r of ['prismatic', 'gold', 'silver'] as const) {
    if (rarityCounts[r] > majorityCount) {
      majorityCount = rarityCounts[r];
      majorityRarity = r;
    }
  }

  // Pass 2: if 2 slots agree on rarity, re-check any unmatched/disagreeing slot with rarity consensus.
  const refinedMatches: LineMatchCandidate[] = [];
  const usedIds = new Set<string>();
  for (const slot of [0, 1, 2] as const) {
    let m = initialMatches[slot];
    if (majorityRarity && majorityCount >= 2 && (!m || m.entry.rarity !== majorityRarity)) {
      const retry = matchBestForSlot(
        slotLines[slot],
        slot,
        dict,
        Math.max(0.56, minConfidence - 0.04),
        majorityRarity,
      );
      if (retry && retry.entry.rarity === majorityRarity) {
        m = retry;
      }
    }
    if (m && !usedIds.has(m.entry.augmentId)) {
      usedIds.add(m.entry.augmentId);
      refinedMatches.push(m);
    }
  }

  // Row-alignment sanity filter when cy coordinates are provided on >=2 non-slotHint matches:
  // drop extreme vertical outliers (>0.30 away from median cy) that came from non-title areas.
  const withCy = refinedMatches.filter((m) => m.cy !== undefined);
  let finalMatches = refinedMatches;
  if (withCy.length >= 2) {
    const sortedCy = withCy.map((m) => m.cy!).sort((a, b) => a - b);
    const medianCy = sortedCy[Math.floor(sortedCy.length / 2)];
    const aligned = refinedMatches.filter(
      (m) => m.cy === undefined || Math.abs(m.cy - medianCy) <= 0.28,
    );
    if (aligned.length > 0) {
      finalMatches = aligned;
    }
  }

  if (finalMatches.length === 0) {
    return { choices: [], inferredRarity: null };
  }

  const candidates: Array<Omit<DetectedAugmentChoice, 'recommended' | 'reason'>> = finalMatches.map(
    (m) => {
      const { rank, poolSize } = findRankInRarity(aramhex, m.entry.rarity, m.entry.augmentId);
      return {
        slot: m.slot,
        augmentId: m.entry.augmentId,
        name: m.entry.name,
        rarity: m.entry.rarity,
        rawText: m.rawText,
        confidence: Math.round(m.score * 100) / 100,
        winRate: m.entry.winRate,
        delta: m.entry.delta,
        games: m.entry.games,
        lowSample: m.entry.lowSample,
        tier: m.entry.tier,
        isMustPick: m.entry.isMustPick,
        isTrap: m.entry.isTrap,
        cchappyNote: m.entry.cchappyNote,
        rankInRarity: rank,
        rarityPoolSize: poolSize > 0 ? poolSize : undefined,
      };
    },
  );

  const scoreChoice = (c: Omit<DetectedAugmentChoice, 'recommended' | 'reason'>): number => {
    const base = c.winRate ?? 0.44;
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

  const finalRarityCounts: Record<AugmentRarity, number> = { prismatic: 0, gold: 0, silver: 0 };
  for (const c of choices) finalRarityCounts[c.rarity] += 1;
  let inferredRarity: AugmentRarity | null = null;
  let maxCount = 0;
  for (const r of ['prismatic', 'gold', 'silver'] as const) {
    if (finalRarityCounts[r] > maxCount) {
      maxCount = finalRarityCounts[r];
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
