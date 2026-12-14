import type {
  AugmentCardCount,
  AugmentRarity,
  AugmentSlotIndex,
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
  dxH?: number;
  slotHint?: AugmentSlotIndex;
  layoutHint?: AugmentCardCount;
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
  descHints: string[];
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
 * Verified CN OCR misread aliases curated from real AramHex & HexWing user logs.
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
 * Name-keyed OCR misread aliases (independent of augment ID variants across patches).
 */
const AUGMENT_NAME_OCR_ALIASES: Record<string, string[]> = {
  罪恶快感: ['罪恶快', '罪恶快感'],
  下雪天: ['雪天'],
  升级献祭: ['级献祭'],
  杀意翻涌: ['意翻涌'],
  面包和果酱: ['面包和果', '面包果酱'],
  咏叹奏鸣: ['咏叹奏呜', '咏叹秦鸣'],
  会心治疗: ['会心治'],
  不动如山: ['动如山'],
};

/**
 * Unique description-line fingerprints for dense/short or bright-frame augment titles
 * that WinRT OCR can occasionally omit or clip while reading the description cleanly.
 */
const AUGMENT_DESCRIPTION_HINTS: Record<string, string[]> = {
  '1092': ['装备效果和持续伤害效果可以暴击'],
  '1308': ['自动施放火狐', '周期性发射狐火'],
  '1358': ['雪球获得技能急速', '雪球从墙体上反弹'],
  '1384': ['获得金币并赠送'],
  '2111': ['终极技能在命中时产生爆炸'],
  '2139': ['尖针迸发', '积攒一次尖针迸发', '承受来自英雄的伤害会积攒一次尖针'],
  '3039': ['生命值低于50%时会触发一道冲击波'],
};

const AUGMENT_NAME_DESCRIPTION_HINTS: Record<string, string[]> = {
  罪恶快感: ['将一个召唤师技能替换为罪恶快感', '替换为罪恶快感'],
  超强大脑: ['每拥有法术强度就会获得护盾值', '法术强度就会获得护盾'],
  鲨鱼诱饵: ['一头鲨鱼会啃噬', '阵亡之后的若干秒一头鲨鱼'],
  鼓声暴起低音轰鸣: ['施放技能后你的下一次攻击变得更快'],
  炽烈黎明: ['你的技能会标记敌人使其在被你的友军'],
  吸元秘术: ['你的下次攻击造成额外物理伤'],
  术士果汁盒: ['全能吸血'],
  吞噬灵魂: ['定身一个敌方英雄时会提供最大生命'],
  有始有终: ['获得先攻和黑暗收割基石符文', '先攻和黑暗收割'],
  神射法师: ['你的攻击造成相当于你法术强度的额'],
  无尽大杀四方: ['自动施放一次环形斧头', '在战斗状态下自动施放一次环形斧'],
  质变棱彩阶: ['获得个随机棱彩阶强化符文', '随机棱彩阶强化符文'],
  质变黄金阶: ['获得个随机黄金阶强化符文', '随机黄金阶强化符文'],
  质变白银阶: ['获得个随机白银阶强化符文', '随机白银阶强化符文'],
  杀意翻涌: ['在朝着低生命值的敌人时获得额外移动'],
  俯冲轰炸: ['在你阵亡时爆炸造成巨量真实伤害'],
  秘术卫士: ['魔法抗性随后你的额外魔法抗'],
  升级献祭: ['璀璨回响和日炎圣盾'],
  练腿日: ['获得移动速度和减速抗性'],
  下雪天: ['你的雪球获得技能急速'],
  物理转魔法: ['将额外攻击力转化为法术强度'],
  魔法转物理: ['将法术强度转化为额外攻击力'],
  炼狱龙魂: ['你获得炼狱龙魂'],
  山脉龙魂: ['你获得山脉龙魂'],
  海洋龙魂: ['你获得海洋龙魂'],
  云端龙魂: ['你获得云端龙魂'],
  海克斯科技龙魂: ['你获得海克斯科技龙魂'],
  炼金科技龙魂: ['你获得炼金科技龙魂'],
  牙仙子: ['爆裂敌人会掉落牙齿', '拾取牙齿会提供'],
  生机迸发: ['获得生机迸发作为一个召唤师技能'],
  魔法飞弹: ['造成技能伤害会发射个飞弹'],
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

  const attachAliases = (entry: DictionaryEntry, sourceId?: string) => {
    const idKey = sourceId ?? entry.augmentId;
    const extraById = AUGMENT_OCR_ALIASES[idKey];
    const extraByName = AUGMENT_NAME_OCR_ALIASES[entry.norm];
    for (const al of [...(extraById ?? []), ...(extraByName ?? [])]) {
      const n = normalizeCnText(al);
      if (n && n !== entry.norm && !entry.aliases.includes(n)) {
        entry.aliases.push(n);
      }
    }
    const hintsById = AUGMENT_DESCRIPTION_HINTS[idKey];
    const hintsByName = AUGMENT_NAME_DESCRIPTION_HINTS[entry.norm];
    for (const h of [...(hintsById ?? []), ...(hintsByName ?? [])]) {
      const n = normalizeCnText(h);
      if (n.length >= 4 && !entry.descHints.includes(n)) {
        entry.descHints.push(n);
      }
    }
  };

  const attachDescriptionClauses = (entry: DictionaryEntry, desc?: string) => {
    if (!desc) return;
    const clauses = desc
      .split(/[，。；;\n]+/)
      .map((c) => normalizeCnText(c))
      .filter((n) => n.length >= 8);
    for (const clause of clauses) {
      const sub = clause.slice(0, 14);
      if (sub.length >= 8 && !entry.descHints.includes(sub)) {
        entry.descHints.push(sub);
      }
      if (clause.length <= 18 && !entry.descHints.includes(clause)) {
        entry.descHints.push(clause);
      }
    }
  };

  // Priority 1: Current champion's real AramHex Hextech ARAM augment stats (ALWAYS canonical!).
  // Deduplicate by normalized name so same-name ID variants (e.g. 1322 vs 3004) never collide.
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
        attachAliases(existing, String(a.id));
        if ((a.games ?? 0) > (existing.games ?? 0)) {
          existing.augmentId = String(a.id);
          existing.name = a.name;
          existing.rarity = a.rarity;
          existing.winRate = a.winRate;
          existing.delta = a.delta;
          existing.games = a.games;
          existing.lowSample = a.lowSample;
          existing.tier = a.tier;
          existing.isMustPick = a.isMustPick;
          existing.isTrap = a.isTrap;
          byId.set(existing.augmentId, existing);
        }
      } else {
        const entry: DictionaryEntry = {
          augmentId: String(a.id),
          name: a.name,
          norm,
          prefixNorm: extractPrefixNorm(a.name),
          aliases: [],
          descHints: [],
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

  // Priority 2: CCHappy curated guides (attach notes/tags/descriptions onto canonical hero entries).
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
          attachAliases(existing, String(ca.id));
          attachDescriptionClauses(existing, ca.description);
        } else {
          const entry: DictionaryEntry = {
            augmentId: String(ca.id),
            name: ca.name,
            norm,
            prefixNorm: extractPrefixNorm(ca.name),
            aliases: [],
            descHints: [],
            rarity: ca.rarity,
            isMustPick: ca.isMustPick,
            isTrap: isTrapFlag,
            cchappyNote: note,
          };
          attachAliases(entry);
          attachDescriptionClauses(entry, ca.description);
          byId.set(entry.augmentId, entry);
          byNorm.set(norm, entry);
        }
      }
    }
  }

  // Priority 3: Global Hextech ARAM augment dictionary (for augments with no hero stats yet).
  // Sort Hextech ARAM IDs (>= 1000) ahead of legacy Arena IDs (< 1000) and NEVER duplicate byNorm!
  if (allAugments && allAugments.length > 0) {
    const sortedGlobal = [...allAugments].sort((a, b) => {
      const na = Number(a.id) || 0;
      const nb = Number(b.id) || 0;
      const aHex = na >= 1000 ? 1 : 0;
      const bHex = nb >= 1000 ? 1 : 0;
      if (bHex !== aHex) return bHex - aHex;
      return nb - na;
    });
    for (const a of sortedGlobal) {
      const norm = normalizeCnText(a.name);
      if (!norm) continue;
      const existing = byId.get(String(a.id)) ?? byNorm.get(norm);
      if (existing) {
        attachAliases(existing, String(a.id));
        continue;
      }
      const entry: DictionaryEntry = {
        augmentId: String(a.id),
        name: a.name,
        norm,
        prefixNorm: extractPrefixNorm(a.name),
        aliases: [],
        descHints: [],
        rarity: a.rarity,
      };
      attachAliases(entry);
      byId.set(entry.augmentId, entry);
      byNorm.set(norm, entry);
    }
  }

  // Return unique entries deduplicated by canonical norm (each norm appears at most once).
  return Array.from(byNorm.values());
}

const SLOT_SPACING_H = 0.342;
const CENTERS_3: readonly number[] = [-SLOT_SPACING_H, 0, SLOT_SPACING_H];
const CENTERS_4: readonly number[] = [
  -1.5 * SLOT_SPACING_H,
  -0.5 * SLOT_SPACING_H,
  0.5 * SLOT_SPACING_H,
  1.5 * SLOT_SPACING_H,
];

function lineDxH(line: OcrTextLine, aspectRatio: number): number {
  if (typeof line.dxH === 'number' && Number.isFinite(line.dxH)) {
    return line.dxH;
  }
  return (line.cx - 0.5) * aspectRatio;
}

function nearestSlotForDxH(dxH: number, centers: readonly number[]): AugmentSlotIndex {
  let bestSlot = 0;
  let bestDist = Infinity;
  for (let i = 0; i < centers.length; i++) {
    const d = Math.abs(dxH - centers[i]);
    if (d < bestDist) {
      bestDist = d;
      bestSlot = i;
    }
  }
  return bestSlot as AugmentSlotIndex;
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
  slot: AugmentSlotIndex;
  entry: DictionaryEntry;
  score: number;
  rawText: string;
  cy?: number;
  dxH: number;
  fromSlotCrop: boolean;
  explicitLayout?: AugmentCardCount;
}

function matchBestForSlot(
  lines: OcrTextLine[],
  slot: AugmentSlotIndex,
  slotCenterDxH: number,
  aspectRatio: number,
  dict: DictionaryEntry[],
  minConfidence: number,
  preferredRarity?: AugmentRarity,
): LineMatchCandidate | null {
  if (lines.length === 0) return null;

  const cleanLines = lines.filter((l) => !isUiOrAnvilNoiseLine(l.text));
  if (cleanLines.length === 0) return null;

  // Build individual lines and adjacent joined pairs (for wrapped 2-line titles).
  const probes: Array<{
    raw: string;
    cy?: number;
    dxH: number;
    fromSlotCrop: boolean;
    explicitLayout?: AugmentCardCount;
  }> = [];
  const probeIdxByNorm = new Map<string, number>();
  const addProbe = (
    raw: string,
    cy: number | undefined,
    dxH: number,
    fromSlotCrop: boolean,
    explicitLayout?: AugmentCardCount,
  ) => {
    const norm = normalizeCnText(raw);
    if (!norm || norm.length > 16) return;
    const existingIdx = probeIdxByNorm.get(norm);
    if (existingIdx !== undefined) {
      const existing = probes[existingIdx];
      if (existing.fromSlotCrop && !fromSlotCrop) {
        probes[existingIdx] = {
          raw,
          cy: cy ?? existing.cy,
          dxH,
          fromSlotCrop: false,
          explicitLayout: existing.explicitLayout ?? explicitLayout,
        };
      } else if (!existing.explicitLayout && explicitLayout) {
        existing.explicitLayout = explicitLayout;
      }
      return;
    }
    probeIdxByNorm.set(norm, probes.length);
    probes.push({ raw, cy, dxH, fromSlotCrop, explicitLayout });
  };

  for (const l of cleanLines) {
    const fromSlotCrop = l.slotHint !== undefined || l.layoutHint !== undefined;
    addProbe(l.text, l.cy, lineDxH(l, aspectRatio), fromSlotCrop, l.layoutHint);
  }
  for (let i = 0; i < cleanLines.length - 1; i++) {
    const a = cleanLines[i];
    const b = cleanLines[i + 1];
    const closeY = a.cy === undefined || b.cy === undefined || Math.abs(a.cy - b.cy) <= 0.14;
    if (closeY) {
      const aCrop = a.slotHint !== undefined || a.layoutHint !== undefined;
      const bCrop = b.slotHint !== undefined || b.layoutHint !== undefined;
      const dxH = (lineDxH(a, aspectRatio) + lineDxH(b, aspectRatio)) / 2;
      addProbe(
        `${a.text}${b.text}`,
        a.cy ?? b.cy,
        dxH,
        aCrop || bCrop,
        a.layoutHint ?? b.layoutHint,
      );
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
      const beatsTie =
        top1 &&
        s === top1.score &&
        ((entry.winRate !== undefined && top1.entry.winRate === undefined) ||
          (entry.winRate === top1.entry.winRate &&
            (Number(entry.augmentId) || 0) >= 1000 &&
            (Number(top1.entry.augmentId) || 0) < 1000));
      if (!top1 || s > top1.score || beatsTie) {
        if (top1 && top1.entry.augmentId !== entry.augmentId && top1.entry.norm !== entry.norm) {
          top2Score = Math.max(top2Score, top1.score);
        }
        top1 = { entry, score: s };
      } else if (entry.augmentId !== top1.entry.augmentId && entry.norm !== top1.entry.norm && s > top2Score) {
        top2Score = s;
      }
    }

    if (!top1 || top1.score < minConfidence) continue;
    // Margin guard (like AramHex NameMatcher): avoid ambiguous fuzzy guesses.
    if (top1.score < 0.95 && top1.score - top2Score < 0.06) continue;

    const betterCandidate =
      !bestCandidate ||
      top1.score > bestCandidate.score ||
      (top1.score === bestCandidate.score &&
        ((!probe.fromSlotCrop && bestCandidate.fromSlotCrop) ||
          (probe.fromSlotCrop === bestCandidate.fromSlotCrop &&
            Math.abs(probe.dxH - slotCenterDxH) < Math.abs(bestCandidate.dxH - slotCenterDxH))));

    if (betterCandidate) {
      bestCandidate = {
        slot,
        entry: top1.entry,
        score: top1.score,
        rawText: probe.raw,
        cy: probe.cy,
        dxH: probe.dxH,
        fromSlotCrop: probe.fromSlotCrop,
        explicitLayout: probe.explicitLayout,
      };
    }
  }

  return bestCandidate;
}

function matchSlotByDescriptionFallback(
  lines: OcrTextLine[],
  slot: AugmentSlotIndex,
  aspectRatio: number,
  dict: DictionaryEntry[],
  preferredRarity: AugmentRarity | undefined,
  usedIds: Set<string>,
): LineMatchCandidate | null {
  if (lines.length === 0) return null;
  const cleanLines = lines.filter((l) => !isUiOrAnvilNoiseLine(l.text));
  let best: {
    entry: DictionaryEntry;
    hintLen: number;
    rarityMatch: number;
    dxH: number;
    rawHint: string;
    explicitLayout?: AugmentCardCount;
  } | null = null;

  for (const line of cleanLines) {
    const normLine = normalizeCnText(line.text);
    if (normLine.length < 6) continue;
    const dxH = lineDxH(line, aspectRatio);
    for (const entry of dict) {
      if (usedIds.has(entry.augmentId) || entry.descHints.length === 0) continue;
      const rarityMatch = preferredRarity && entry.rarity === preferredRarity ? 1 : 0;
      for (const hint of entry.descHints) {
        if (hint.length < 4 || !normLine.includes(hint)) continue;
        if (
          !best ||
          rarityMatch > best.rarityMatch ||
          (rarityMatch === best.rarityMatch && hint.length > best.hintLen)
        ) {
          best = {
            entry,
            hintLen: hint.length,
            rarityMatch,
            dxH,
            rawHint: hint,
            explicitLayout: line.layoutHint,
          };
        }
      }
    }
  }

  if (!best) return null;
  if (preferredRarity && best.rarityMatch === 0 && best.hintLen < 10) {
    return null;
  }
  return {
    slot,
    entry: best.entry,
    score: 0.92,
    rawText: `desc:${best.rawHint}`,
    cy: undefined,
    dxH: best.dxH,
    fromSlotCrop: false,
    explicitLayout: best.explicitLayout,
  };
}

interface LayoutEvaluation {
  layoutCount: AugmentCardCount;
  matches: LineMatchCandidate[];
  avgErr: number;
  avgConf: number;
  hasExplicitLayoutMatch: boolean;
}

function evaluateLayout(
  layoutCount: AugmentCardCount,
  lines: OcrTextLine[],
  dict: DictionaryEntry[],
  minConfidence: number,
  aspectRatio: number,
  inferredLegacyLayout: AugmentCardCount,
): LayoutEvaluation {
  const centers = layoutCount === 4 ? CENTERS_4 : CENTERS_3;
  const slotLines: OcrTextLine[][] = Array.from({ length: layoutCount }, () => []);

  for (const line of lines) {
    const text = line.text.trim();
    if (!text) continue;
    if (line.layoutHint !== undefined) {
      if (line.layoutHint !== layoutCount) continue;
    } else if (line.slotHint !== undefined) {
      if (layoutCount !== inferredLegacyLayout || line.slotHint >= layoutCount) continue;
    }
    const slot: AugmentSlotIndex =
      line.slotHint !== undefined && line.slotHint < layoutCount
        ? line.slotHint
        : nearestSlotForDxH(lineDxH(line, aspectRatio), centers);
    slotLines[slot].push({ ...line, text });
  }

  // Pass 1: find best candidate per slot.
  const initialMatches: Array<LineMatchCandidate | null> = centers.map((center, slot) =>
    matchBestForSlot(
      slotLines[slot],
      slot as AugmentSlotIndex,
      center,
      aspectRatio,
      dict,
      minConfidence,
    ),
  );

  // Determine majority rarity across matched slots to break ties on noisy cards.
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

  // Pass 2: if >= 2 slots agree on rarity, re-check any unmatched/disagreeing slot with rarity consensus.
  const dedupById = new Map<string, LineMatchCandidate>();
  for (let slot = 0; slot < layoutCount; slot++) {
    let m = initialMatches[slot];
    if (majorityRarity && majorityCount >= 2 && (!m || m.entry.rarity !== majorityRarity)) {
      const retry = matchBestForSlot(
        slotLines[slot],
        slot as AugmentSlotIndex,
        centers[slot],
        aspectRatio,
        dict,
        Math.max(0.56, minConfidence - 0.04),
        majorityRarity,
      );
      if (retry && retry.entry.rarity === majorityRarity) {
        m = retry;
      }
    }
    if (!m) continue;
    const prev = dedupById.get(m.entry.augmentId);
    if (
      !prev ||
      m.score > prev.score ||
      (m.score === prev.score &&
        Math.abs(m.dxH - centers[m.slot]) < Math.abs(prev.dxH - centers[prev.slot]))
    ) {
      dedupById.set(m.entry.augmentId, m);
    }
  }

  // Description-snippet fallback for dense 2-char titles (e.g. "豪猪") or clipped/garbled titles
  // (e.g. "罪恶快，！") when at least one peer slot already confirmed a real augment title.
  const matchedEntries = Array.from(dedupById.values());
  if (matchedEntries.some((m) => m.score >= 0.78)) {
    const filledSlots = new Set(matchedEntries.map((m) => m.slot));
    const usedIds = new Set(matchedEntries.map((m) => m.entry.augmentId));
    const consensusRarity = majorityCount >= 1 ? majorityRarity : undefined;
    for (let slot = 0; slot < layoutCount; slot++) {
      const sIdx = slot as AugmentSlotIndex;
      if (filledSlots.has(sIdx)) continue;
      const recovered = matchSlotByDescriptionFallback(
        slotLines[sIdx],
        sIdx,
        aspectRatio,
        dict,
        consensusRarity,
        usedIds,
      );
      if (recovered) {
        dedupById.set(recovered.entry.augmentId, recovered);
        usedIds.add(recovered.entry.augmentId);
      }
    }
  }

  const refinedMatches = Array.from(dedupById.values()).sort((a, b) => a.slot - b.slot);

  // Row-alignment sanity filter when cy coordinates are provided on >=2 matches:
  // drop extreme vertical outliers (>0.28 away from median cy) that came from non-title areas.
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

  const avgErr =
    finalMatches.length > 0
      ? finalMatches.reduce((acc, m) => acc + Math.abs(m.dxH - centers[m.slot]), 0) /
        finalMatches.length
      : 0;
  const avgConf =
    finalMatches.length > 0
      ? finalMatches.reduce((acc, m) => acc + m.score, 0) / finalMatches.length
      : 0;
  const hasExplicitLayoutMatch = finalMatches.some(
    (m) => m.explicitLayout === layoutCount || (layoutCount === 4 && m.slot === 3),
  );

  return {
    layoutCount,
    matches: finalMatches,
    avgErr,
    avgConf,
    hasExplicitLayoutMatch,
  };
}

function chooseBestLayout(res3: LayoutEvaluation, res4: LayoutEvaluation): LayoutEvaluation {
  if (res4.matches.length === 0) return res3;
  if (res3.matches.length === 0) return res4;
  if (res4.matches.length > res3.matches.length) return res4;
  if (res3.matches.length > res4.matches.length) return res3;

  if (res4.matches.length === 1) {
    return res4.hasExplicitLayoutMatch && !res3.hasExplicitLayoutMatch ? res4 : res3;
  }

  if (
    res4.avgErr + 0.03 < res3.avgErr ||
    (res4.hasExplicitLayoutMatch && !res3.hasExplicitLayoutMatch && res4.avgErr <= res3.avgErr + 0.03)
  ) {
    return res4;
  }
  return res3;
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
  options?: {
    minConfidence?: number;
    allAugments?: GlobalAugmentMeta[];
    windowRect?: { x: number; y: number; w: number; h: number };
  },
): {
  choices: DetectedAugmentChoice[];
  inferredRarity: AugmentRarity | null;
  cardCount: AugmentCardCount;
} {
  const minConfidence = options?.minConfidence ?? 0.62;
  const dict = buildDictionary(aramhex, cchappy, options?.allAugments);
  if (dict.length === 0 || lines.length === 0) {
    return { choices: [], inferredRarity: null, cardCount: 3 };
  }

  const aspectRatio =
    options?.windowRect && options.windowRect.w > 0 && options.windowRect.h > 0
      ? options.windowRect.w / options.windowRect.h
      : 16 / 9;
  const inferredLegacyLayout: AugmentCardCount = lines.some((l) => l.slotHint === 3) ? 4 : 3;

  const res3 = evaluateLayout(3, lines, dict, minConfidence, aspectRatio, inferredLegacyLayout);
  const res4 = evaluateLayout(4, lines, dict, minConfidence, aspectRatio, inferredLegacyLayout);
  const chosen = chooseBestLayout(res3, res4);
  const finalMatches = chosen.matches;

  if (finalMatches.length === 0) {
    return { choices: [], inferredRarity: null, cardCount: 3 };
  }

  const candidates: Array<Omit<DetectedAugmentChoice, 'recommended' | 'reason'>> = finalMatches.map(
    (m) => {
      let { rank, poolSize } = findRankInRarity(aramhex, m.entry.rarity, m.entry.augmentId);
      if (rank === undefined && aramhex) {
        const pool = aramhex.augments[m.entry.rarity] ?? [];
        const byNameIdx = pool.findIndex((a) => normalizeCnText(a.name) === m.entry.norm);
        if (byNameIdx >= 0) {
          rank = byNameIdx + 1;
          poolSize = pool.length;
        }
      }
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

  return { choices, inferredRarity, cardCount: chosen.layoutCount };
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
