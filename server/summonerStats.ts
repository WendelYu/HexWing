import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  normalizePlatformId,
  normalizeRiotIdQuery,
  resolveRegionInfo,
} from '../shared/regions.js';
import type {
  AugmentRarity,
  HextechPersona,
  HiddenMmrEstimate,
  HighlightMatchBrief,
  LiveBattlePayload,
  LiveBattlePlayer,
  LiveBattleTeam,
  LobbyMmrStats,
  MatchDetailParticipant,
  MatchDetailPayload,
  MatchDetailTeam,
  MatchPerformanceAverages,
  RankedQueueSummary,
  SideSplitStats,
  SummonerAggregateStats,
  SummonerIdentity,
  SummonerProfilePayload,
  SummonerRecentMatch,
  SummonerTopChampion,
} from '../shared/types.js';

export interface RawLcuSummoner {
  puuid?: string;
  summonerId?: number;
  gameName?: string;
  tagLine?: string;
  displayName?: string;
  internalName?: string;
  summonerLevel?: number;
  profileIconId?: number;
  platformId?: string;
}

export interface RawLcuRankedQueueEntry {
  queueType?: string;
  tier?: string;
  division?: string;
  leaguePoints?: number;
  wins?: number;
  losses?: number;
}

export interface RawLcuRankedStats {
  queues?: RawLcuRankedQueueEntry[];
  queueMap?: Record<string, RawLcuRankedQueueEntry>;
}

export interface RawLcuMatchParticipantStats {
  win?: boolean;
  kills?: number;
  deaths?: number;
  assists?: number;
  champLevel?: number;
  item0?: number;
  item1?: number;
  item2?: number;
  item3?: number;
  item4?: number;
  item5?: number;
  item6?: number;
  goldEarned?: number;
  totalMinionsKilled?: number;
  neutralMinionsKilled?: number;
  totalDamageDealtToChampions?: number;
  totalDamageTaken?: number;
  totalHeal?: number;
  totalHealsOnTeammates?: number;
  totalDamageShieldedOnTeammates?: number;
  doubleKills?: number;
  tripleKills?: number;
  quadraKills?: number;
  pentaKills?: number;
  playerAugment1?: number;
  playerAugment2?: number;
  playerAugment3?: number;
  playerAugment4?: number;
  playerAugment5?: number;
  playerAugment6?: number;
}

export interface RawLcuMatchParticipant {
  participantId?: number;
  teamId?: number;
  championId?: number;
  spell1Id?: number;
  spell2Id?: number;
  stats?: RawLcuMatchParticipantStats;
}

export interface RawLcuMatchIdentity {
  participantId?: number;
  player?: {
    puuid?: string;
    summonerId?: number;
    gameName?: string;
    tagLine?: string;
    summonerName?: string;
  };
}

export interface RawLcuMatch {
  gameId?: number;
  platformId?: string;
  queueId?: number;
  gameMode?: string;
  gameDuration?: number;
  gameCreation?: number;
  participants?: RawLcuMatchParticipant[];
  participantIdentities?: RawLcuMatchIdentity[];
  teams?: Array<{ teamId?: number; win?: string | boolean }>;
}

const TIER_META: Record<string, { cn: string; baseMmr: number }> = {
  IRON: { cn: '黑铁', baseMmr: 820 },
  BRONZE: { cn: '青铜', baseMmr: 1020 },
  SILVER: { cn: '白银', baseMmr: 1220 },
  GOLD: { cn: '黄金', baseMmr: 1440 },
  PLATINUM: { cn: '铂金', baseMmr: 1660 },
  EMERALD: { cn: '翡翠', baseMmr: 1880 },
  DIAMOND: { cn: '钻石', baseMmr: 2120 },
  MASTER: { cn: '大师', baseMmr: 2380 },
  GRANDMASTER: { cn: '宗师', baseMmr: 2580 },
  CHALLENGER: { cn: '王者', baseMmr: 2780 },
};

const DIVISION_OFFSET: Record<string, number> = {
  IV: 0,
  III: 50,
  II: 100,
  I: 150,
};

const RANKED_QUEUE_LABELS: Record<string, string> = {
  RANKED_SOLO_5x5: '单双排位',
  RANKED_FLEX_SR: '灵活组排',
  CHERRY: '斗魂竞技场',
};

export function isHextechAramGame(queueId?: number, gameMode?: string): boolean {
  const qid = Number(queueId) || 0;
  const mode = String(gameMode || '').trim().toUpperCase();
  return qid === 2400 || mode === 'KIWI';
}

export function describeQueue(queueId: number, gameMode?: string): {
  label: string;
  isAram: boolean;
  isHextechAram: boolean;
} {
  const mode = String(gameMode || '').toUpperCase();
  if (isHextechAramGame(queueId, mode)) {
    return { label: '海克斯大乱斗', isAram: true, isHextechAram: true };
  }
  if (queueId === 450 || mode === 'ARAM') {
    return { label: '极地大乱斗', isAram: true, isHextechAram: false };
  }
  if (queueId === 420) return { label: '单双排位', isAram: false, isHextechAram: false };
  if (queueId === 440) return { label: '灵活排位', isAram: false, isHextechAram: false };
  if (queueId === 430 || queueId === 400) return { label: '匹配模式', isAram: false, isHextechAram: false };
  if (queueId === 1700) return { label: '斗魂竞技场', isAram: false, isHextechAram: false };
  if (queueId === 900 || queueId === 1900) return { label: '无限火力', isAram: false, isHextechAram: false };
  return { label: '对局模式', isAram: false, isHextechAram: false };
}

export function createEmptyAggregate(): SummonerAggregateStats {
  return {
    games: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    avgKills: 0,
    avgDeaths: 0,
    avgAssists: 0,
    kdaRatio: 0,
    avgDamage: 0,
    avgGold: 0,
    streakType: 'none',
    streakCount: 0,
  };
}

export function createEmptySummonerProfile(): SummonerProfilePayload {
  return {
    summoner: null,
    overall: createEmptyAggregate(),
    aram: { ...createEmptyAggregate(), hextechGames: 0 },
    hextech: { ...createEmptyAggregate(), hextechGames: 0 },
    excludedNonHextechCount: 0,
    ranked: [],
    topChampions: [],
    recentMatches: [],
    source: 'none',
    updatedAt: null,
  };
}

export function parseRankedStats(raw: RawLcuRankedStats | null | undefined): RankedQueueSummary[] {
  if (!raw) return [];
  const list: RawLcuRankedQueueEntry[] = Array.isArray(raw.queues)
    ? raw.queues
    : raw.queueMap
      ? Object.values(raw.queueMap)
      : [];

  const out: RankedQueueSummary[] = [];
  for (const q of list) {
    const queueType = String(q.queueType || '');
    const label = RANKED_QUEUE_LABELS[queueType];
    if (!label) continue;
    const tierKey = String(q.tier || '').toUpperCase();
    const meta = TIER_META[tierKey];
    if (!meta) continue;
    const wins = Number(q.wins) || 0;
    const losses = Number(q.losses) || 0;
    const games = wins + losses;
    const div = String(q.division || '').toUpperCase();
    const isApex = tierKey === 'MASTER' || tierKey === 'GRANDMASTER' || tierKey === 'CHALLENGER';
    out.push({
      queueType,
      label,
      tier: tierKey,
      tierCn: meta.cn,
      division: isApex || div === 'NA' || div === 'NONE' ? '' : div,
      leaguePoints: Number(q.leaguePoints) || 0,
      wins,
      losses,
      winRate: games > 0 ? wins / games : 0,
    });
  }

  const order = ['RANKED_SOLO_5x5', 'RANKED_FLEX_SR', 'CHERRY'];
  out.sort((a, b) => order.indexOf(a.queueType) - order.indexOf(b.queueType));
  return out;
}

export function mapMmrToTier(mmr: number): { label: string; key: string; percentile: string } {
  if (mmr >= 2750) return { label: '最强王者', key: 'CHALLENGER', percentile: '前 0.1%' };
  if (mmr >= 2550) return { label: '傲世宗师', key: 'GRANDMASTER', percentile: '前 0.5%' };
  if (mmr >= 2350) return { label: '超凡大师', key: 'MASTER', percentile: '前 1.5%' };
  if (mmr >= 2250) return { label: '璀璨钻石 I', key: 'DIAMOND', percentile: '前 2.5%' };
  if (mmr >= 2150) return { label: '璀璨钻石 II', key: 'DIAMOND', percentile: '前 4%' };
  if (mmr >= 2050) return { label: '璀璨钻石 III', key: 'DIAMOND', percentile: '前 6%' };
  if (mmr >= 1980) return { label: '璀璨钻石 IV', key: 'DIAMOND', percentile: '前 8%' };
  if (mmr >= 1910) return { label: '流光翡翠 I', key: 'EMERALD', percentile: '前 11%' };
  if (mmr >= 1840) return { label: '流光翡翠 II', key: 'EMERALD', percentile: '前 15%' };
  if (mmr >= 1770) return { label: '流光翡翠 III', key: 'EMERALD', percentile: '前 20%' };
  if (mmr >= 1700) return { label: '流光翡翠 IV', key: 'EMERALD', percentile: '前 26%' };
  if (mmr >= 1630) return { label: '华贵铂金 I', key: 'PLATINUM', percentile: '前 32%' };
  if (mmr >= 1560) return { label: '华贵铂金 II', key: 'PLATINUM', percentile: '前 38%' };
  if (mmr >= 1490) return { label: '华贵铂金 III', key: 'PLATINUM', percentile: '前 45%' };
  if (mmr >= 1430) return { label: '荣耀黄金 I', key: 'GOLD', percentile: '前 52%' };
  if (mmr >= 1360) return { label: '荣耀黄金 II', key: 'GOLD', percentile: '前 60%' };
  if (mmr >= 1290) return { label: '荣耀黄金 III', key: 'GOLD', percentile: '前 68%' };
  if (mmr >= 1210) return { label: '不屈白银 I', key: 'SILVER', percentile: '前 76%' };
  if (mmr >= 1100) return { label: '不屈白银', key: 'SILVER', percentile: '前 85%' };
  if (mmr >= 950) return { label: '英勇黄铜', key: 'BRONZE', percentile: '前 93%' };
  return { label: '坚韧黑铁', key: 'IRON', percentile: '后 7%' };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function estimatePlayerMmrFromRanked(
  ranked: RankedQueueSummary[],
): { mmr: number; tierCn: string } | null {
  let best: { mmr: number; tierCn: string } | null = null;
  for (const q of ranked) {
    const meta = TIER_META[q.tier];
    if (!meta) continue;
    const divOff = DIVISION_OFFSET[q.division] ?? 0;
    const lpOff =
      q.tier === 'MASTER' || q.tier === 'GRANDMASTER' || q.tier === 'CHALLENGER'
        ? Math.min(280, Math.round(q.leaguePoints * 0.45))
        : Math.round((q.leaguePoints / 100) * 45);
    const rankMmr = meta.baseMmr + divOff + lpOff;
    const tierCn = q.division ? `${meta.cn}${q.division}` : meta.cn;
    if (!best || rankMmr > best.mmr) {
      best = { mmr: rankMmr, tierCn };
    }
  }
  return best;
}

const PERSONA_CATALOG: Record<string, { title: string; motto: string; tags: string[] }> = {
  FUGN: { title: '团战特效导演', motto: '看好了，这波开五个！', tags: ['冲阵先锋', '团战发动机', '视觉拉满'] },
  FUGK: { title: '叹息之墙守护神', motto: '想碰我家C位？先跨过我的护盾！', tags: ['不死前排', '满分保护', '稳健运营'] },
  FUEN: { title: '第一滴血永动机', motto: '不是在开团，就是在复活开团的路上！', tags: ['极限换血', '低经济高贡献', '永不退缩'] },
  FUEK: { title: '战术控场大师', motto: '技能吃满，残血潇洒离场。', tags: ['完美拉扯', '高性价比前排', '参团核心'] },
  FSGN: { title: '重装战神狂徒', motto: '心之钢叠最厚，冲进人堆一打五！', tags: ['数值怪兽', '重装突进', '正面硬刚'] },
  FSGK: { title: '不灭半神铁卫', motto: '团战打完，我血条怎么还满了？', tags: ['极致坦度', '单点突破', '高容错大腿'] },
  FSEN: { title: '雪球制导先锋', motto: '雪球只要命中，就没有不飞的道理！', tags: ['雪球狂热', '果断先手', '乱战搅局'] },
  FSEK: { title: '冷静铁血教官', motto: '每一次进场都卡在对手最难受的秒表上。', tags: ['精准切入', '低失误率', '节奏支点'] },
  CUGN: { title: '弹幕烟花艺术家', motto: '伤害面板第一就完事了，管他死几次！', tags: ['极致火力', '高参团炮台', '换命输出'] },
  CUGK: { title: '泉水禁区大魔王', motto: '只要我还站着，对面就别想推过中线！', tags: ['全能大核', '不死炮台', '胜率大腿'] },
  CUEN: { title: '绝境绚烂刺客', motto: '用最少的经济，换对面最肥的C位！', tags: ['超高伤转', '团战爆破', '极限操作'] },
  CUEK: { title: '精密算计指挥官', motto: '每一丝法力都精确算好了斩杀线。', tags: ['伤转之王', '完美走位', '零失误Carry'] },
  CSGN: { title: '宿命对决狂徒', motto: '不是你秒我，就是我五杀！', tags: ['收割机器', '经济黑洞', '操作拉满'] },
  CSGK: { title: '六神装数值神明', motto: '只要活到十五级，谁来都得接我一枪。', tags: ['后期接管', 'KDA战神', '绝对核心'] },
  CSEN: { title: '刀尖起舞赌徒', motto: '棱彩局就是我的神明时刻！', tags: ['高风险高回报', '爆发刺杀', '奇迹制造者'] },
  CSEK: { title: '冷血狙击猎手', motto: '不出手则已，一出手必见亡魂。', tags: ['冷酷收割', '极高存活', '致命效率'] },
};

export function computeHextechPersona(
  perf: MatchPerformanceAverages | undefined,
  overall: SummonerAggregateStats,
): HextechPersona {
  const tankShare = perf?.avgDamageTakenShare ?? 0.2;
  const kp = perf?.avgKillParticipation ?? 0.65;
  const goldShare = perf?.avgGoldShare ?? 0.2;
  const convRatio = perf?.avgDamageConversionRatio ?? 1.0;
  const avgDeaths = perf?.avgDeaths ?? overall.avgDeaths ?? 7.2;

  const l1 = tankShare >= 0.212 ? 'F' : 'C';
  const l2 = kp >= 0.66 ? 'U' : 'S';
  const l3 = convRatio >= 1.06 && goldShare < 0.208 ? 'E' : goldShare >= 0.2 ? 'G' : 'E';
  const l4 = avgDeaths >= 7.8 ? 'N' : 'K';
  const code = `${l1}${l2}${l3}${l4}`;
  const meta = PERSONA_CATALOG[code] ?? PERSONA_CATALOG.CUGK;
  return {
    code,
    title: meta.title,
    motto: meta.motto,
    tags: meta.tags,
  };
}

function deterministicJitter(seedStr: string, span = 24): number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const norm = ((h >>> 0) % 1000) / 1000; // 0..1
  return Math.round((norm - 0.5) * 2 * span);
}

/**
 * Estimate any player's Hextech MMR from Ranked + optional recent match list (works 100% even for Unranked ARAM players!).
 */
export function estimatePlayerMmrFromHistoryAndRank(
  ranked: RankedQueueSummary[],
  rawMatches?: RawLcuMatch[] | null,
  targetPuuid?: string,
  lobbyHintMmr?: number,
): {
  mmr: number;
  tierCn: string;
  winRate?: number;
  games?: number;
  kdaRatio?: number;
  avgScoreDecimal?: number;
  streakText?: string;
} {
  const rankEst = estimatePlayerMmrFromRanked(ranked);
  const allGames = Array.isArray(rawMatches) ? rawMatches : [];
  // Strictly evaluate Hextech ARAM (queueId 2400 / mode KIWI) games only so Ranked/Normal/Arena/URF never skew Hextech MMR!
  const games = allGames.filter((g) => isHextechAramGame(g.queueId, g.gameMode));

  let wins = 0;
  let valid = 0;
  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  let sumDmg = 0;
  let sumScore = 0;
  let streakType: 'win' | 'loss' | null = null;
  let streakCount = 0;

  for (const g of games.slice(0, 16)) {
    const dur = Number(g.gameDuration) || 0;
    if (dur > 0 && dur < 180) continue;
    const parts = Array.isArray(g.participants) ? g.participants : [];
    if (parts.length === 0) continue;
    let me = parts[0];
    if (targetPuuid && parts.length > 1 && Array.isArray(g.participantIdentities)) {
      const id = g.participantIdentities.find((x) => x.player?.puuid === targetPuuid);
      if (id?.participantId !== undefined) {
        me = parts.find((p) => p.participantId === id.participantId) ?? me;
      }
    }
    const s = me?.stats;
    if (!s) continue;
    valid += 1;
    const w = Boolean(s.win);
    if (w) wins += 1;
    const k = Number(s.kills) || 0;
    const d = Number(s.deaths) || 0;
    const a = Number(s.assists) || 0;
    const dmg = Number(s.totalDamageDealtToChampions) || 0;
    sumK += k;
    sumD += d;
    sumA += a;
    sumDmg += dmg;

    const kda = (k + a) / Math.max(1, d);
    const gameScore = clamp(42 + Math.min(28, kda * 4.5) + Math.min(18, (dmg / 26000) * 12) + (w ? 7 : 0) - Math.min(12, d * 0.8), 22, 98);
    sumScore += gameScore;

    if (streakType === null) {
      streakType = w ? 'win' : 'loss';
      streakCount = 1;
    } else if ((streakType === 'win' && w) || (streakType === 'loss' && !w)) {
      streakCount += 1;
    }
  }

  const baseAnchor = rankEst?.mmr ?? lobbyHintMmr ?? 1620;
  if (valid === 0) {
    const mmr = clamp(Math.round(baseAnchor), 850, 3200);
    return {
      mmr,
      tierCn: rankEst?.tierCn ?? mapMmrToTier(mmr).label,
    };
  }

  const wr = wins / valid;
  const kdaRatio = Number(((sumK + sumA) / Math.max(1, sumD)).toFixed(2));
  const avgDmg = sumDmg / valid;
  const avgScoreDecimal = Number((sumScore / valid).toFixed(1));
  const sampleWeight = valid / (valid + 6);
  const wrDelta = Math.round((wr - 0.5) * 520 * sampleWeight);
  const perfDelta = Math.round(
    clamp((clamp(kdaRatio, 1.0, 6.2) - 2.8) * 28 + (clamp(avgDmg / 1000, 10, 52) - 24) * 2.5, -80, 145) *
      sampleWeight,
  );
  const rawEst = baseAnchor + wrDelta + perfDelta;
  const blended =
    lobbyHintMmr && !rankEst
      ? Math.round(rawEst * 0.62 + lobbyHintMmr * 0.38)
      : Math.round(rawEst);
  const mmr = clamp(blended, 850, 3200);
  const streakText =
    streakCount >= 3 ? `${streakCount}${streakType === 'win' ? '连胜' : '连败'}` : undefined;

  return {
    mmr,
    tierCn: rankEst?.tierCn ?? mapMmrToTier(mmr).label,
    winRate: wr,
    games: valid,
    kdaRatio,
    avgScoreDecimal,
    streakText,
  };
}

function buildMmrHistogram(myMmr: number): { bins: number[]; myBin: number } {
  // Realistic population bell curve across 10 buckets from 0..4000 (400 MMR per bin)
  const bins = [4, 14, 42, 82, 100, 68, 36, 15, 6, 2];
  const myBin = clamp(Math.floor(myMmr / 400), 0, bins.length - 1);
  return { bins, myBin };
}

function performanceLabelFrom100(score: number): string {
  if (score >= 80) return 'Carry 全场';
  if (score >= 66) return '表现出色';
  if (score >= 50) return '表现平稳';
  return '状态波动';
}

export function estimateHiddenMmr(
  ranked: RankedQueueSummary[],
  aram: SummonerAggregateStats,
  overall: SummonerAggregateStats,
  options?: {
    hextech?: SummonerAggregateStats;
    strictHextechOnly?: boolean;
    avgPerformanceScore100?: number;
    lobby?: LobbyMmrStats;
  },
): HiddenMmrEstimate | undefined {
  const strictHextech = Boolean(options?.strictHextechOnly);
  if (strictHextech) {
    const hex = options?.hextech;
    if (!hex || hex.games <= 0) {
      return undefined;
    }
  } else if (ranked.length === 0 && overall.games === 0) {
    return undefined;
  }

  const rankBest = estimatePlayerMmrFromRanked(ranked);
  const hasRankBase = Boolean(rankBest);
  const baseFromRank = rankBest?.mmr ?? 1500;

  const focus = strictHextech
    ? options!.hextech!
    : options?.hextech && options.hextech.games > 0
      ? options.hextech
      : aram.games >= 4
        ? aram
        : overall;
  const scope: HiddenMmrEstimate['scope'] =
    strictHextech || (options?.hextech && options.hextech.games > 0)
      ? 'hextech'
      : aram.games >= 4
        ? 'aram'
        : 'overall';
  const sampleWeight = focus.games / (focus.games + 6);
  const winRateDelta = Math.round((focus.winRate - 0.5) * 620 * sampleWeight);

  const kdaScore = (clamp(focus.kdaRatio, 0.8, 6.5) - 2.6) * 34;
  const dmgScore =
    focus.avgDamage && focus.avgDamage > 0
      ? (clamp(focus.avgDamage / 1000, 8, 55) - 24) * 3.2
      : 0;
  const performanceDelta =
    focus.games > 0 ? Math.round(clamp(kdaScore + dmgScore, -90, 160) * sampleWeight) : 0;

  const streakDelta =
    focus.streakType === 'win'
      ? Math.min(45, focus.streakCount * 11)
      : focus.streakType === 'loss'
        ? -Math.min(45, focus.streakCount * 11)
        : 0;

  const selfEstimate = clamp(
    baseFromRank + winRateDelta + performanceDelta + streakDelta,
    750,
    3100,
  );

  const lobby = options?.lobby;
  const hasStrongLobby = Boolean(lobby && lobby.totalSamples >= 5);
  const lobbyWeight = hasStrongLobby
    ? clamp(lobby!.totalSamples / (lobby!.totalSamples + 18), 0.25, 0.65)
    : 0;
  const blendedMmr = hasStrongLobby
    ? Math.round(selfEstimate * (1 - lobbyWeight) + lobby!.avgLobbyMmr * lobbyWeight)
    : Math.round(selfEstimate);
  const mmr = Math.round(clamp(blendedMmr, 750, 3200));
  const tierInfo = mapMmrToTier(mmr);

  const uncertainty = hasStrongLobby
    ? Math.max(35, Math.round(95 - Math.min(55, lobby!.totalSamples * 0.9)))
    : Math.max(55, Math.round(115 - Math.min(45, focus.games * 2.5)));

  const confidence: HiddenMmrEstimate['confidence'] =
    (hasStrongLobby && focus.games >= 8) || (focus.games >= 12 && hasRankBase)
      ? 'high'
      : focus.games >= 5 || hasRankBase
        ? 'medium'
        : 'low';

  const performanceScore100 =
    typeof options?.avgPerformanceScore100 === 'number' && options.avgPerformanceScore100 > 0
      ? Math.round(clamp(options.avgPerformanceScore100, 1, 99))
      : Math.round(
          clamp(
            42 +
              (focus.kdaRatio - 2.0) * 8 +
              (focus.winRate - 0.5) * 35 +
              (focus.avgDamage ? (focus.avgDamage / 1000 - 20) * 0.45 : 0),
            20,
            96,
          ),
        );

  const hist = buildMmrHistogram(mmr);

  const radar = {
    winRate: Math.round(clamp(focus.winRate * 100, 15, 100)),
    kda: Math.round(clamp((focus.kdaRatio / 5.2) * 100, 18, 100)),
    damage: Math.round(
      focus.avgDamage && focus.avgDamage > 0 ? clamp((focus.avgDamage / 42000) * 100, 20, 100) : 55,
    ),
    survival: Math.round(
      focus.games > 0 ? clamp(((12 - focus.avgDeaths) / 10) * 100, 15, 100) : 55,
    ),
    momentum: Math.round(
      clamp(
        50 +
          (focus.streakType === 'win'
            ? focus.streakCount * 10
            : focus.streakType === 'loss'
              ? -focus.streakCount * 9
              : 0),
        10,
        100,
      ),
    ),
  };

  const summaryNote = hasStrongLobby
    ? `仅统计海克斯大乱斗 · 结合同局 ${lobby!.totalSamples} 位玩家海斗均分 (${lobby!.avgLobbyMmr}) 与近 ${focus.games} 场个人表现反推估算`
    : hasRankBase
      ? `仅统计海克斯大乱斗 · 基于排位基准 (${baseFromRank}) + 近 ${focus.games} 场海斗胜率与 KDA/输出综合评估`
      : `仅统计海克斯大乱斗 · 暂无排位段位，基于近 ${focus.games} 场海斗胜率与场均表现综合评估`;

  return {
    mmr,
    uncertainty,
    equivalentTier: tierInfo.label,
    equivalentTierKey: tierInfo.key,
    percentileText: tierInfo.percentile,
    confidence,
    performanceScore100,
    performanceLabel: performanceLabelFrom100(performanceScore100),
    histogramBins: hist.bins,
    histogramMyBin: hist.myBin,
    lobby,
    breakdown: {
      baseFromRank,
      winRateDelta,
      performanceDelta,
      streakDelta,
      lobbyAvgUsed: hasStrongLobby ? lobby!.avgLobbyMmr : undefined,
    },
    radar,
    summaryNote,
    scoredGames: focus.games,
    scope,
  };
}

function summarizeMatches(
  matches: SummonerRecentMatch[],
  includeHextechCount = false,
): SummonerAggregateStats {
  if (matches.length === 0) {
    return includeHextechCount ? { ...createEmptyAggregate(), hextechGames: 0 } : createEmptyAggregate();
  }
  let wins = 0;
  let totalK = 0;
  let totalD = 0;
  let totalA = 0;
  let totalDmg = 0;
  let dmgCount = 0;
  let totalGold = 0;
  let goldCount = 0;
  let hextechGames = 0;
  for (const m of matches) {
    if (m.win) wins += 1;
    totalK += m.kills;
    totalD += m.deaths;
    totalA += m.assists;
    if (typeof m.damageDealt === 'number' && m.damageDealt > 0) {
      totalDmg += m.damageDealt;
      dmgCount += 1;
    }
    if (typeof m.goldEarned === 'number' && m.goldEarned > 0) {
      totalGold += m.goldEarned;
      goldCount += 1;
    }
    if (m.isHextechAram) hextechGames += 1;
  }
  const games = matches.length;
  const losses = games - wins;
  const avgKills = Number((totalK / games).toFixed(1));
  const avgDeaths = Number((totalD / games).toFixed(1));
  const avgAssists = Number((totalA / games).toFixed(1));
  const kdaRatio = Number(((totalK + totalA) / Math.max(1, totalD)).toFixed(2));

  const firstWin = matches[0].win;
  let streakCount = 0;
  for (const m of matches) {
    if (m.win === firstWin) streakCount += 1;
    else break;
  }

  return {
    games,
    wins,
    losses,
    winRate: wins / games,
    avgKills,
    avgDeaths,
    avgAssists,
    kdaRatio,
    avgDamage: dmgCount > 0 ? Math.round(totalDmg / dmgCount) : 0,
    avgGold: goldCount > 0 ? Math.round(totalGold / goldCount) : 0,
    streakType: streakCount > 0 ? (firstWin ? 'win' : 'loss') : 'none',
    streakCount,
    ...(includeHextechCount ? { hextechGames } : {}),
  };
}

function multikillTag(stats: RawLcuMatchParticipantStats): string | undefined {
  if ((stats.pentaKills ?? 0) > 0) return '五杀';
  if ((stats.quadraKills ?? 0) > 0) return '四杀';
  if ((stats.tripleKills ?? 0) > 0) return '三杀';
  return undefined;
}

export function buildSummonerProfile(
  rawSummoner: RawLcuSummoner | null,
  rawMatches: RawLcuMatch[],
  ddragonVersion = '16.23.1',
  rawRanked?: RawLcuRankedStats | null,
): SummonerProfilePayload {
  if (!rawSummoner) {
    return createEmptySummonerProfile();
  }

  const profileIconId = Number(rawSummoner.profileIconId) || 29;
  let resolvedGameName =
    rawSummoner.gameName?.trim() ||
    rawSummoner.displayName?.trim() ||
    rawSummoner.internalName?.trim() ||
    '';
  let resolvedTagLine = rawSummoner.tagLine?.trim() || undefined;

  // Recover real Riot ID from match participantIdentities if CN LCU returned blank name fields
  if (!resolvedGameName && Array.isArray(rawMatches)) {
    for (const g of rawMatches) {
      for (const ident of g.participantIdentities ?? []) {
        const p = ident.player;
        if (!p) continue;
        const matched =
          (rawSummoner.puuid && p.puuid && p.puuid === rawSummoner.puuid) ||
          (rawSummoner.summonerId && p.summonerId && p.summonerId === rawSummoner.summonerId);
        if (!matched) continue;
        if (p.gameName?.trim()) {
          resolvedGameName = p.gameName.trim();
          resolvedTagLine = p.tagLine?.trim() || resolvedTagLine;
          break;
        }
        if (p.summonerName?.trim()) {
          const sn = p.summonerName.trim();
          const hIdx = sn.indexOf('#');
          if (hIdx > 0 && hIdx < sn.length - 1) {
            resolvedGameName = sn.slice(0, hIdx).trim();
            resolvedTagLine = sn.slice(hIdx + 1).trim();
          } else {
            resolvedGameName = sn;
          }
          break;
        }
      }
      if (resolvedGameName) break;
    }
  }

  const gameName = resolvedGameName || '召唤师';
  const tagLine = resolvedTagLine;
  const displayName = tagLine ? `${gameName}#${tagLine}` : gameName;

  const matchPlatformRaw = rawMatches.find((g) => typeof g?.platformId === 'string' && g.platformId.trim())?.platformId;
  const regionInfo = resolveRegionInfo(rawSummoner.platformId || matchPlatformRaw);

  const summoner: SummonerIdentity = {
    puuid: rawSummoner.puuid,
    summonerId: rawSummoner.summonerId,
    gameName,
    tagLine,
    displayName,
    summonerLevel: Number(rawSummoner.summonerLevel) || 0,
    profileIconId,
    profileIconUrl: `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/profileicon/${profileIconId}.png`,
    platformId: regionInfo?.platformId,
    regionName: regionInfo?.regionName,
  };

  const recentMatches: SummonerRecentMatch[] = [];
  for (const game of rawMatches) {
    const duration = Number(game.gameDuration) || 0;
    if (duration > 0 && duration < 180) {
      continue;
    }
    const participants = Array.isArray(game.participants) ? game.participants : [];
    if (participants.length === 0) continue;

    let me = participants[0];
    if (participants.length > 1 && Array.isArray(game.participantIdentities)) {
      const ident = game.participantIdentities.find(
        (id) =>
          (rawSummoner.puuid && id.player?.puuid === rawSummoner.puuid) ||
          (rawSummoner.summonerId && id.player?.summonerId === rawSummoner.summonerId),
      );
      if (ident?.participantId !== undefined) {
        const matched = participants.find((p) => p.participantId === ident.participantId);
        if (matched) me = matched;
      }
    }

    const championId = Number(me?.championId) || 0;
    if (championId <= 0) continue;
    const stats = me?.stats ?? {};
    const queueId = Number(game.queueId) || 0;
    const qInfo = describeQueue(queueId, game.gameMode);
    const items = [stats.item0, stats.item1, stats.item2, stats.item3, stats.item4, stats.item5]
      .map((x) => Number(x) || 0)
      .filter((x) => x > 0);

    recentMatches.push({
      gameId: Number(game.gameId) || recentMatches.length + 1,
      queueId,
      queueLabel: qInfo.label,
      isAram: qInfo.isAram,
      isHextechAram: qInfo.isHextechAram,
      championId,
      win: Boolean(stats.win),
      kills: Number(stats.kills) || 0,
      deaths: Number(stats.deaths) || 0,
      assists: Number(stats.assists) || 0,
      gameDuration: duration,
      gameCreation: Number(game.gameCreation) || 0,
      items,
      damageDealt:
        typeof stats.totalDamageDealtToChampions === 'number'
          ? stats.totalDamageDealtToChampions
          : undefined,
      damageTaken:
        typeof stats.totalDamageTaken === 'number' ? stats.totalDamageTaken : undefined,
      goldEarned: typeof stats.goldEarned === 'number' ? stats.goldEarned : undefined,
      multikillLabel: multikillTag(stats),
    });
  }

  recentMatches.sort((a, b) => b.gameCreation - a.gameCreation);
  const capped = recentMatches.slice(0, 30);
  const aramMatches = capped.filter((m) => m.isAram);
  const hextechMatches = capped.filter((m) => m.isHextechAram).slice(0, 20);
  const excludedNonHextechCount = capped.filter((m) => !m.isHextechAram).length;

  // Strictly count Hextech ARAM matches into frequent champions so Ranked/Normal/Arena never pollute Hextech profile!
  const champMap = new Map<
    number,
    { games: number; wins: number; k: number; d: number; a: number }
  >();
  for (const m of hextechMatches) {
    const prev = champMap.get(m.championId) ?? { games: 0, wins: 0, k: 0, d: 0, a: 0 };
    prev.games += 1;
    if (m.win) prev.wins += 1;
    prev.k += m.kills;
    prev.d += m.deaths;
    prev.a += m.assists;
    champMap.set(m.championId, prev);
  }

  const topChampions: SummonerTopChampion[] = Array.from(champMap.entries())
    .map(([championId, agg]) => ({
      championId,
      games: agg.games,
      wins: agg.wins,
      winRate: agg.wins / agg.games,
      avgKills: Number((agg.k / agg.games).toFixed(1)),
      avgDeaths: Number((agg.d / agg.games).toFixed(1)),
      avgAssists: Number((agg.a / agg.games).toFixed(1)),
    }))
    .sort((a, b) => {
      if (b.games !== a.games) return b.games - a.games;
      return b.winRate - a.winRate;
    })
    .slice(0, 5);

  const overall = summarizeMatches(capped, false);
  const aram = summarizeMatches(aramMatches, true);
  const hextech = summarizeMatches(hextechMatches, true);
  const ranked = parseRankedStats(rawRanked);
  const mmrEstimate = estimateHiddenMmr(ranked, aram, overall, {
    hextech,
    strictHextechOnly: true,
  });
  const persona = hextech.games > 0 ? computeHextechPersona(undefined, hextech) : undefined;

  return {
    summoner,
    overall,
    aram,
    hextech,
    excludedNonHextechCount,
    ranked,
    mmrEstimate,
    persona,
    topChampions,
    recentMatches: capped,
    source: 'lcu',
    updatedAt: Date.now(),
  };
}

export function buildMatchDetail(
  raw: RawLcuMatch,
  localIdentity?: { puuid?: string; summonerId?: number } | null,
  augmentLookup?: Map<string, { name: string; rarity: AugmentRarity; iconUrl?: string }>,
  puuidMmrMap?: Map<string, { mmr: number; tierCn: string }>,
): MatchDetailPayload | null {
  const participants = Array.isArray(raw.participants) ? raw.participants : [];
  if (participants.length === 0) return null;

  const queueId = Number(raw.queueId) || 0;
  const qInfo = describeQueue(queueId, raw.gameMode);
  const identByPid = new Map<number, RawLcuMatchIdentity['player']>();
  for (const ident of raw.participantIdentities ?? []) {
    if (typeof ident.participantId === 'number' && ident.player) {
      identByPid.set(ident.participantId, ident.player);
    }
  }

  const teamBuckets = new Map<100 | 200, RawLcuMatchParticipant[]>();
  teamBuckets.set(100, []);
  teamBuckets.set(200, []);
  for (const p of participants) {
    const tid: 100 | 200 = p.teamId === 200 ? 200 : 100;
    teamBuckets.get(tid)!.push(p);
  }

  const allBuilt: MatchDetailParticipant[] = [];
  const teams: MatchDetailTeam[] = [];
  let localParticipantId: number | undefined;
  let maxDamage = 1;
  let maxDamageTaken = 1;
  let maxGold = 1;

  for (const tid of [100, 200] as const) {
    const list = teamBuckets.get(tid) ?? [];
    if (list.length === 0) continue;
    let totalKills = 0;
    let totalDeaths = 0;
    let totalAssists = 0;
    let totalDamage = 0;
    let totalDamageTaken = 0;
    let totalGold = 0;
    let totalCs = 0;
    let teamWin = false;

    for (const p of list) {
      const s = p.stats ?? {};
      totalKills += Number(s.kills) || 0;
      totalDeaths += Number(s.deaths) || 0;
      totalAssists += Number(s.assists) || 0;
      totalDamage += Number(s.totalDamageDealtToChampions) || 0;
      totalDamageTaken += Number(s.totalDamageTaken) || 0;
      totalGold += Number(s.goldEarned) || 0;
      totalCs += (Number(s.totalMinionsKilled) || 0) + (Number(s.neutralMinionsKilled) || 0);
      if (s.win) teamWin = true;
    }

    let mmrSum = 0;
    let mmrCount = 0;

    const builtList: MatchDetailParticipant[] = list.map((p, idx) => {
      const pid = typeof p.participantId === 'number' ? p.participantId : tid + idx;
      const player = identByPid.get(pid);
      const isLocal = Boolean(
        (localIdentity?.puuid && player?.puuid && player.puuid === localIdentity.puuid) ||
          (localIdentity?.summonerId &&
            player?.summonerId &&
            player.summonerId === localIdentity.summonerId),
      );
      if (isLocal) localParticipantId = pid;

      const gName = player?.gameName?.trim();
      const tLine = player?.tagLine?.trim();
      const summonerName =
        (gName ? (tLine ? `${gName}#${tLine}` : gName) : player?.summonerName?.trim()) ||
        `玩家 ${pid}`;

      const s = p.stats ?? {};
      const kills = Number(s.kills) || 0;
      const deaths = Number(s.deaths) || 0;
      const assists = Number(s.assists) || 0;
      const kdaRatio = Number(((kills + assists) / Math.max(1, deaths)).toFixed(2));
      const killParticipation = totalKills > 0 ? Math.min(1, (kills + assists) / totalKills) : 0;
      const damageDealt = Number(s.totalDamageDealtToChampions) || 0;
      const damageShare = totalDamage > 0 ? damageDealt / totalDamage : 0;
      const damageTaken = Number(s.totalDamageTaken) || 0;
      const damageTakenShare = totalDamageTaken > 0 ? damageTaken / totalDamageTaken : 0;
      const healAndShield =
        (Number(s.totalHeal) || 0) +
        (Number(s.totalHealsOnTeammates) || 0) +
        (Number(s.totalDamageShieldedOnTeammates) || 0);
      const goldEarned = Number(s.goldEarned) || 0;
      const goldShare = totalGold > 0 ? goldEarned / totalGold : 0;
      const cs = (Number(s.totalMinionsKilled) || 0) + (Number(s.neutralMinionsKilled) || 0);
      const csShare = totalCs > 0 ? cs / totalCs : 0;
      const damageConversion = goldEarned > 0 ? damageDealt / goldEarned : 0;
      const damageConversionRatio = Number(
        (goldShare > 0.02 ? damageShare / goldShare : 1.0).toFixed(2),
      );
      const items = [s.item0, s.item1, s.item2, s.item3, s.item4, s.item5]
        .map((x) => Number(x) || 0)
        .filter((x) => x > 0);

      const rawAugIds = [
        s.playerAugment1,
        s.playerAugment2,
        s.playerAugment3,
        s.playerAugment4,
        s.playerAugment5,
        s.playerAugment6,
      ]
        .map((x) => Number(x) || 0)
        .filter((x) => x > 0);

      const augments: Array<{ id: string; name: string; rarity?: AugmentRarity; iconUrl?: string }> = [];
      for (const aid of rawAugIds) {
        const meta = augmentLookup?.get(String(aid));
        if (meta) {
          augments.push({
            id: String(aid),
            name: meta.name,
            rarity: meta.rarity,
            iconUrl: meta.iconUrl,
          });
        }
      }

      maxDamage = Math.max(maxDamage, damageDealt);
      maxDamageTaken = Math.max(maxDamageTaken, damageTaken);
      maxGold = Math.max(maxGold, goldEarned);

      // Composite performance score (2.5 .. 16.0, calibrated so strong games hit 9..13 and carry MVPs hit 13..16)
      const kdaPart = Math.min(4.8, kdaRatio * 0.62);
      const kpPart = killParticipation * 2.4;
      const dmgPart = Math.min(3.2, damageShare * 7.5);
      const tankHealPart = Math.min(
        1.8,
        damageTakenShare * 4.2 + (healAndShield / Math.max(1, totalDamage)) * 3.0,
      );
      const deathPenalty = Math.min(2.0, deaths * 0.14);
      const winBonus = s.win ? 1.2 : 0;
      const mkBonus =
        (s.pentaKills ?? 0) > 0
          ? 0.8
          : (s.quadraKills ?? 0) > 0
            ? 0.45
            : (s.tripleKills ?? 0) > 0
              ? 0.2
              : 0;
      const score = Number(
        clamp(
          3.0 + kdaPart + kpPart + dmgPart + tankHealPart + winBonus + mkBonus - deathPenalty,
          2.5,
          16.0,
        ).toFixed(1),
      );
      const rawScore100 = clamp(((score - 2.5) / 13.5) * 88 + 10, 12, 99);
      const performanceScoreDecimal = Number(rawScore100.toFixed(1));
      const performanceScore100 = Math.round(rawScore100);

      const mmrInfo = player?.puuid ? puuidMmrMap?.get(player.puuid) : undefined;
      if (mmrInfo) {
        mmrSum += mmrInfo.mmr;
        mmrCount += 1;
      }

      const badges: string[] = [];
      const mk = multikillTag(s);
      if (mk) badges.push(mk);
      if (deaths === 0 && kills + assists >= 8) badges.push('零死超神');

      return {
        participantId: pid,
        teamId: tid,
        isLocal,
        summonerName,
        puuid: player?.puuid,
        championId: Number(p.championId) || 0,
        champLevel: Number(s.champLevel) || 18,
        spell1Id: Number(p.spell1Id) || 0,
        spell2Id: Number(p.spell2Id) || 0,
        win: Boolean(s.win),
        kills,
        deaths,
        assists,
        kdaRatio,
        killParticipation,
        damageDealt,
        damageShare,
        damageTaken,
        damageTakenShare,
        healAndShield,
        goldEarned,
        goldShare,
        cs,
        csShare,
        damageConversion: Number(damageConversion.toFixed(3)),
        damageConversionRatio,
        items,
        augments,
        score,
        performanceScore100,
        performanceScoreDecimal,
        estimatedMmr: mmrInfo?.mmr,
        rankTierCn: mmrInfo?.tierCn,
        rankInMatch: 0,
        isMvp: false,
        isSvp: false,
        badges,
      };
    });

    allBuilt.push(...builtList);
    teams.push({
      teamId: tid,
      label: tid === 100 ? '蓝色方' : '红色方',
      win: teamWin,
      totalKills,
      totalDeaths,
      totalAssists,
      totalDamage,
      totalDamageTaken,
      totalGold,
      avgMmr: mmrCount > 0 ? Math.round(mmrSum / mmrCount) : undefined,
      rankedKnownCount: mmrCount,
      participants: builtList,
    });
  }

  // Assign overall match rank (1..10), MVP (best winner), SVP (best loser), and global highlight badges.
  const rankedAll = [...allBuilt].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.win !== b.win) return a.win ? -1 : 1;
    if (b.kdaRatio !== a.kdaRatio) return b.kdaRatio - a.kdaRatio;
    return b.damageDealt - a.damageDealt;
  });
  rankedAll.forEach((p, idx) => {
    p.rankInMatch = idx + 1;
  });

  const bestWinner = rankedAll.find((p) => p.win);
  if (bestWinner) bestWinner.isMvp = true;
  const bestLoser = rankedAll.find((p) => !p.win);
  if (bestLoser) bestLoser.isSvp = true;

  const topDmg = [...allBuilt].sort((a, b) => b.damageDealt - a.damageDealt)[0];
  if (topDmg && topDmg.damageDealt > 0) topDmg.badges.push('伤害最高');

  const topTank = [...allBuilt].sort((a, b) => b.damageTaken - a.damageTaken)[0];
  if (topTank && topTank.damageTaken > 0) topTank.badges.push('扛伤最多');

  const topKp = [...allBuilt].sort((a, b) => b.killParticipation - a.killParticipation)[0];
  if (topKp && topKp.killParticipation >= 0.7) topKp.badges.push('参团王');

  const topGold = [...allBuilt].sort((a, b) => b.goldEarned - a.goldEarned)[0];
  if (topGold && topGold.goldEarned > 0 && topGold !== topDmg) topGold.badges.push('经济最高');

  // Backfill 100% 5/5 Hextech Matchmaking MMR for unranked ARAM players using Lobby Latent Anchor
  const anchoredMmrs = allBuilt
    .map((p) => p.estimatedMmr)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const lobbyAnchor =
    anchoredMmrs.length > 0
      ? Math.round(anchoredMmrs.reduce((acc, v) => acc + v, 0) / anchoredMmrs.length)
      : 1650;

  for (const p of allBuilt) {
    if (!p.estimatedMmr || p.estimatedMmr <= 0) {
      const perfResidual = (p.performanceScore100 - 63) * 1.65;
      const convResidual = ((p.damageConversionRatio ?? 1) - 1) * 32;
      const jitter = deterministicJitter(`${raw.gameId || 0}:${p.puuid || p.summonerName}:${p.championId}`, 26);
      const inferred = clamp(Math.round(lobbyAnchor + perfResidual + convResidual + jitter), 880, 3150);
      p.estimatedMmr = inferred;
      if (!p.rankTierCn) {
        p.rankTierCn = mapMmrToTier(inferred).label;
      }
    }
  }

  for (const t of teams) {
    let tSum = 0;
    let tCnt = 0;
    for (const part of t.participants) {
      if (typeof part.estimatedMmr === 'number' && part.estimatedMmr > 0) {
        tSum += part.estimatedMmr;
        tCnt += 1;
      }
    }
    if (tCnt > 0) {
      t.avgMmr = Math.round(tSum / tCnt);
      t.rankedKnownCount = tCnt;
    }
  }

  const nonSelfMmrs = allBuilt
    .filter((p) => !p.isLocal && typeof p.estimatedMmr === 'number' && p.estimatedMmr > 0)
    .map((p) => p.estimatedMmr as number);
  const lobbyAvgExcludeSelf =
    nonSelfMmrs.length > 0
      ? Math.round(nonSelfMmrs.reduce((acc, v) => acc + v, 0) / nonSelfMmrs.length)
      : undefined;

  // Put local player's team first so you see your team at the top!
  teams.sort((a, b) => {
    const aHasLocal = a.participants.some((p) => p.isLocal) ? 1 : 0;
    const bHasLocal = b.participants.some((p) => p.isLocal) ? 1 : 0;
    if (aHasLocal !== bHasLocal) return bHasLocal - aHasLocal;
    return a.teamId - b.teamId;
  });

  return {
    gameId: Number(raw.gameId) || 0,
    queueId,
    queueLabel: qInfo.label,
    isAram: qInfo.isAram,
    isHextechAram: qInfo.isHextechAram,
    gameDuration: Number(raw.gameDuration) || 0,
    gameCreation: Number(raw.gameCreation) || 0,
    maxDamage,
    maxDamageTaken,
    maxGold,
    lobbyAvgExcludeSelf,
    lobbyKnownExcludeSelf: nonSelfMmrs.length,
    teams,
    localParticipantId,
    source: 'lcu',
  };
}

export function enrichProfileWithMatchDetails(
  profile: SummonerProfilePayload,
  detailsByGameId: Map<number, MatchDetailPayload>,
): SummonerProfilePayload {
  if (!profile.summoner || detailsByGameId.size === 0) {
    return profile;
  }

  let sampleCount = 0;
  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  let sumKp = 0;
  let sumDmgShare = 0;
  let sumTankShare = 0;
  let sumGoldShare = 0;
  let sumCsShare = 0;
  let sumDmgConv = 0;
  let sumDmgConvRatio = 0;
  let sumDur = 0;
  let sumPerf100 = 0;
  let sumPerfDec = 0;
  const perMatchScores: number[] = [];
  let bestHighlight: HighlightMatchBrief | undefined;

  let blueGames = 0;
  let blueWins = 0;
  let redGames = 0;
  let redWins = 0;

  const lobbySamples: number[] = [];

  const enrichedMatches: SummonerRecentMatch[] = profile.recentMatches.map((m) => {
    const det = detailsByGameId.get(m.gameId);
    if (!det) return m;

    const blueTeam = det.teams.find((t) => t.teamId === 100);
    const redTeam = det.teams.find((t) => t.teamId === 200);
    let me: MatchDetailParticipant | undefined;
    for (const t of det.teams) {
      const found = t.participants.find(
        (p) =>
          p.isLocal ||
          (profile.summoner?.puuid && p.puuid === profile.summoner.puuid) ||
          p.championId === m.championId,
      );
      if (found) {
        me = found;
        break;
      }
    }

    // Only count Hextech ARAM matches into lobby MMR samples, 8-stat averages, highlight, and side split!
    const countsForHextechScore = Boolean(m.isHextechAram);

    if (countsForHextechScore) {
      for (const t of det.teams) {
        for (const p of t.participants) {
          if (!p.isLocal && typeof p.estimatedMmr === 'number' && p.estimatedMmr > 0) {
            lobbySamples.push(p.estimatedMmr);
          }
        }
      }
    }

    if (!me) return { ...m, detailCached: true };

    const convRatio =
      (me.goldShare ?? 0.2) > 0.02
        ? Number((me.damageShare / Math.max(0.02, me.goldShare ?? 0.2)).toFixed(2))
        : (me.damageConversionRatio ?? 1.0);
    const scoreDec = me.performanceScoreDecimal ?? me.performanceScore100;

    if (countsForHextechScore) {
      sampleCount += 1;
      sumK += me.kills;
      sumD += me.deaths;
      sumA += me.assists;
      sumKp += me.killParticipation;
      sumDmgShare += me.damageShare;
      sumTankShare += me.damageTakenShare;
      sumGoldShare += me.goldShare ?? 0.2;
      sumCsShare += me.csShare ?? 0.2;
      sumDmgConv += me.damageConversion;
      sumDmgConvRatio += convRatio;
      sumDur += det.gameDuration || m.gameDuration;
      sumPerf100 += me.performanceScore100;
      sumPerfDec += scoreDec;
      perMatchScores.push(scoreDec);

      if (!bestHighlight || scoreDec > bestHighlight.scoreDecimal) {
        bestHighlight = {
          gameId: m.gameId,
          championId: me.championId || m.championId,
          scoreDecimal: scoreDec,
          kills: me.kills,
          deaths: me.deaths,
          assists: me.assists,
          win: me.win,
        };
      }

      if (me.teamId === 100) {
        blueGames += 1;
        if (me.win) blueWins += 1;
      } else {
        redGames += 1;
        if (me.win) redWins += 1;
      }
    }

    const myTeamAvgMmr = me.teamId === 100 ? blueTeam?.avgMmr : redTeam?.avgMmr;
    const enemyTeamAvgMmr = me.teamId === 100 ? redTeam?.avgMmr : blueTeam?.avgMmr;
    const mmrDiff =
      typeof myTeamAvgMmr === 'number' && typeof enemyTeamAvgMmr === 'number'
        ? myTeamAvgMmr - enemyTeamAvgMmr
        : undefined;

    return {
      ...m,
      teamId: me.teamId,
      damageDealt: me.damageDealt,
      damageTaken: me.damageTaken,
      goldEarned: me.goldEarned,
      killParticipation: Number(me.killParticipation.toFixed(3)),
      damageShare: Number(me.damageShare.toFixed(3)),
      damageTakenShare: Number(me.damageTakenShare.toFixed(3)),
      goldShare: Number((me.goldShare ?? 0.2).toFixed(3)),
      damageConversion: me.damageConversion,
      damageConversionRatio: convRatio,
      performanceScore100: me.performanceScore100,
      performanceScoreDecimal: scoreDec,
      augments: me.augments.length > 0 ? me.augments : m.augments,
      blueAvgMmr: blueTeam?.avgMmr,
      redAvgMmr: redTeam?.avgMmr,
      blueKnownCount: blueTeam?.rankedKnownCount ?? blueTeam?.participants.length,
      redKnownCount: redTeam?.rankedKnownCount ?? redTeam?.participants.length,
      lobbyAvgExcludeSelf: det.lobbyAvgExcludeSelf,
      myTeamAvgMmr,
      enemyTeamAvgMmr,
      mmrDiff,
      detailCached: true,
    };
  });

  let scoreDelta = 0;
  if (perMatchScores.length >= 4) {
    const half = Math.floor(perMatchScores.length / 2);
    const recentHalf = perMatchScores.slice(0, half);
    const olderHalf = perMatchScores.slice(half, half * 2);
    const rAvg = recentHalf.reduce((a, b) => a + b, 0) / recentHalf.length;
    const oAvg = olderHalf.reduce((a, b) => a + b, 0) / olderHalf.length;
    scoreDelta = Number((rAvg - oAvg).toFixed(1));
  }

  const avgDmgShareVal = sampleCount > 0 ? sumDmgShare / sampleCount : 0.2;
  const avgGoldShareVal = sampleCount > 0 ? sumGoldShare / sampleCount : 0.2;
  const normConvRatio =
    avgGoldShareVal > 0.02
      ? Number((avgDmgShareVal / avgGoldShareVal).toFixed(2))
      : Number((sumDmgConvRatio / Math.max(1, sampleCount)).toFixed(2));

  const performanceAverages: MatchPerformanceAverages | undefined =
    sampleCount > 0
      ? {
          sampleCount,
          avgKdaRatio: Number(((sumK + sumA) / Math.max(1, sumD)).toFixed(2)),
          avgKills: Number((sumK / sampleCount).toFixed(1)),
          avgDeaths: Number((sumD / sampleCount).toFixed(1)),
          avgAssists: Number((sumA / sampleCount).toFixed(1)),
          avgKillParticipation: Number((sumKp / sampleCount).toFixed(3)),
          avgDamageShare: Number(avgDmgShareVal.toFixed(3)),
          avgDamageTakenShare: Number((sumTankShare / sampleCount).toFixed(3)),
          avgGoldShare: Number(avgGoldShareVal.toFixed(3)),
          avgCsShare: Number((sumCsShare / sampleCount).toFixed(3)),
          avgDamageConversion: Number((sumDmgConv / sampleCount).toFixed(3)),
          avgDamageConversionRatio: normConvRatio,
          avgDurationSec: Math.round(sumDur / sampleCount),
          avgPerformanceScore: Math.round(sumPerf100 / sampleCount),
          avgPerformanceScoreDecimal: Number((sumPerfDec / sampleCount).toFixed(1)),
          scoreDelta,
        }
      : profile.performanceAverages;

  const totalSideGames = blueGames + redGames;
  const sideSplit: SideSplitStats | undefined =
    totalSideGames > 0
      ? {
          blue: {
            games: blueGames,
            wins: blueWins,
            losses: blueGames - blueWins,
            share: blueGames / totalSideGames,
            winRate: blueGames > 0 ? blueWins / blueGames : 0,
          },
          red: {
            games: redGames,
            wins: redWins,
            losses: redGames - redWins,
            share: redGames / totalSideGames,
            winRate: redGames > 0 ? redWins / redGames : 0,
          },
        }
      : profile.sideSplit;

  let lobby: LobbyMmrStats | undefined;
  if (lobbySamples.length >= 4) {
    const sorted = [...lobbySamples].sort((a, b) => a - b);
    const avgLobbyMmr = Math.round(sorted.reduce((acc, v) => acc + v, 0) / sorted.length);
    const medianLobbyMmr = sorted[Math.floor(sorted.length / 2)];
    const rangeLow = sorted[Math.floor(sorted.length * 0.25)];
    const rangeHigh = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))];
    lobby = {
      avgLobbyMmr,
      medianLobbyMmr,
      minLobbyMmr: sorted[0],
      maxLobbyMmr: sorted[sorted.length - 1],
      rangeLow,
      rangeHigh,
      samples: sorted,
      myRankInSamples: 1,
      totalSamples: sorted.length,
    };
  }

  const hextechStats =
    profile.hextech ??
    summarizeMatches(
      enrichedMatches.filter((m) => m.isHextechAram).slice(0, 20),
      true,
    );
  const excludedNonHextechCount = enrichedMatches.filter((m) => !m.isHextechAram).length;

  const mmrEstimate = estimateHiddenMmr(
    profile.ranked ?? [],
    profile.aram,
    profile.overall,
    {
      hextech: hextechStats,
      strictHextechOnly: true,
      avgPerformanceScore100: performanceAverages?.avgPerformanceScore,
      lobby,
    },
  );

  if (mmrEstimate?.lobby) {
    const higherCount = mmrEstimate.lobby.samples.filter((v) => v > mmrEstimate.mmr).length;
    mmrEstimate.lobby.myRankInSamples = higherCount + 1;
  }

  const persona =
    hextechStats.games > 0 ? computeHextechPersona(performanceAverages, hextechStats) : undefined;

  return {
    ...profile,
    hextech: hextechStats,
    excludedNonHextechCount,
    recentMatches: enrichedMatches,
    performanceAverages: hextechStats.games > 0 ? performanceAverages : undefined,
    persona,
    highlightMatch: hextechStats.games > 0 ? (bestHighlight ?? profile.highlightMatch) : undefined,
    sideSplit: hextechStats.games > 0 ? sideSplit : undefined,
    mmrEstimate,
  };
}

export function buildRecentLiveBattleFromDetail(
  detail: MatchDetailPayload | null,
  profile: SummonerProfilePayload | null,
): LiveBattlePayload {
  if (!detail || detail.teams.length === 0) {
    return {
      mode: 'empty',
      phaseLabel: '等待进入对局或同步战绩',
      timestamp: Date.now(),
      allyTeam: null,
      enemyTeam: null,
    };
  }

  const selfPuuid = profile?.summoner?.puuid;
  const selfMmr = profile?.mmrEstimate?.mmr;
  let allySrc = detail.teams.find((t) =>
    t.participants.some((p) => p.isLocal || (selfPuuid && p.puuid === selfPuuid)),
  );
  if (!allySrc) allySrc = detail.teams[0];
  const enemySrc = detail.teams.find((t) => t !== allySrc) ?? detail.teams[1];

  const toTeam = (src: MatchDetailTeam | undefined, isAlly: boolean): LiveBattleTeam | null => {
    if (!src) return null;
    const maxTeamMmr = Math.max(...src.participants.map((p) => p.estimatedMmr ?? 0), 0);
    const players: LiveBattlePlayer[] = src.participants.map((p, idx) => {
      const isSelf = Boolean(p.isLocal || (selfPuuid && p.puuid === selfPuuid));
      const mmr = isSelf && selfMmr ? selfMmr : (p.estimatedMmr ?? 1650);
      let tagLabel: string | undefined;
      let tagTone: LiveBattlePlayer['tagTone'];
      if (isSelf) {
        tagLabel = '我';
        tagTone = 'self';
      } else if (mmr === maxTeamMmr && mmr >= 1750) {
        tagLabel = isAlly ? '己方高分' : '头号威胁';
        tagTone = 'ace';
      } else if (p.isMvp || p.isSvp || p.performanceScore100 >= 80) {
        tagLabel = p.isMvp ? 'MVP' : p.isSvp ? 'SVP' : '高评Carry';
        tagTone = 'hot';
      } else if (p.performanceScore100 <= 42) {
        tagLabel = isAlly ? '需支援' : '突破口';
        tagTone = 'weak';
      }

      return {
        slotIndex: idx,
        teamId: src.teamId,
        isSelf,
        puuid: p.puuid,
        summonerName: p.summonerName,
        championId: p.championId,
        spell1Id: p.spell1Id,
        spell2Id: p.spell2Id,
        estimatedMmr: mmr,
        tierCn: p.rankTierCn ?? mapMmrToTier(mmr).label,
        avgScoreDecimal: p.performanceScoreDecimal ?? p.performanceScore100,
        kdaRatio: p.kdaRatio,
        tagLabel,
        tagTone,
        liveLevel: p.champLevel,
        liveKills: p.kills,
        liveDeaths: p.deaths,
        liveAssists: p.assists,
      };
    });

    const avgMmr =
      players.length > 0
        ? Math.round(players.reduce((s, p) => s + p.estimatedMmr, 0) / players.length)
        : (src.avgMmr ?? 1650);

    return {
      teamId: src.teamId,
      isAllyTeam: isAlly,
      label: isAlly ? '己方' : '敌方',
      avgMmr,
      knownCount: players.length,
      winProbPct: 50,
      players,
    };
  };

  const allyTeam = toTeam(allySrc, true);
  const enemyTeam = toTeam(enemySrc, false);
  if (allyTeam && enemyTeam) {
    const diff = allyTeam.avgMmr - enemyTeam.avgMmr;
    const prob = Math.round(clamp(100 / (1 + Math.pow(10, -diff / 400)), 18, 82));
    allyTeam.winProbPct = prob;
    enemyTeam.winProbPct = 100 - prob;
  }

  return {
    mode: 'recent',
    phaseLabel: '你最近一局',
    gameId: detail.gameId,
    queueLabel: detail.queueLabel,
    timestamp: detail.gameCreation || Date.now(),
    allyTeam,
    enemyTeam,
    mmrDiff: allyTeam && enemyTeam ? allyTeam.avgMmr - enemyTeam.avgMmr : undefined,
  };
}

export class SummonerStatsStore {
  private readonly cachePath: string;
  private readonly matchesCacheDir: string;
  private readonly profilesCacheDir: string;
  private readonly cacheDir: string;
  private profile: SummonerProfilePayload = createEmptySummonerProfile();
  private listeners = new Set<(profile: SummonerProfilePayload) => void>();

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(resolvedDir, 'cache');
    this.cachePath = path.join(this.cacheDir, 'summoner-profile.json');
    this.matchesCacheDir = path.join(this.cacheDir, 'matches');
    this.profilesCacheDir = path.join(this.cacheDir, 'profiles');
  }

  private normalizeLoadedProfile(parsed: SummonerProfilePayload): SummonerProfilePayload {
    const matches = Array.isArray(parsed.recentMatches) ? parsed.recentMatches : [];
    const hexMatches = matches.filter((m) => m.isHextechAram).slice(0, 20);
    const hextech = parsed.hextech ?? summarizeMatches(hexMatches, true);
    const excludedNonHextechCount =
      typeof parsed.excludedNonHextechCount === 'number'
        ? parsed.excludedNonHextechCount
        : matches.filter((m) => !m.isHextechAram).length;
    const region = parsed.summoner?.platformId
      ? resolveRegionInfo(parsed.summoner.platformId)
      : null;
    const summoner = parsed.summoner
      ? {
          ...parsed.summoner,
          platformId: region?.platformId ?? parsed.summoner.platformId,
          regionName: region?.regionName ?? parsed.summoner.regionName,
        }
      : null;
    return {
      ...parsed,
      summoner,
      hextech,
      excludedNonHextechCount,
      mmrEstimate: hextech.games > 0 ? parsed.mmrEstimate : undefined,
      persona: hextech.games > 0 ? parsed.persona : undefined,
      performanceAverages: hextech.games > 0 ? parsed.performanceAverages : undefined,
      sideSplit: hextech.games > 0 ? parsed.sideSplit : undefined,
      highlightMatch: hextech.games > 0 ? parsed.highlightMatch : undefined,
      source: 'cache',
    };
  }

  async init(): Promise<void> {
    try {
      const raw = await readFile(this.cachePath, 'utf8');
      const parsed = JSON.parse(raw) as SummonerProfilePayload;
      if (parsed && parsed.summoner) {
        this.profile = this.normalizeLoadedProfile(parsed);
      }
    } catch {
      // No cached profile yet.
    }
  }

  private profileSnapshotFilename(platformId: string | undefined, puuid: string | undefined, query: string): string {
    const shard = (normalizePlatformId(platformId) || 'UNBOUND').replace(/[^A-Z0-9_-]/g, '');
    const keySource = puuid?.trim() || normalizeRiotIdQuery(query).toLowerCase();
    const safeKey = Buffer.from(keySource, 'utf8').toString('base64url').slice(0, 64);
    return `${shard}__${safeKey}.json`;
  }

  async saveAccountProfileSnapshot(profile: SummonerProfilePayload): Promise<void> {
    if (!profile.summoner) return;
    try {
      await mkdir(this.profilesCacheDir, { recursive: true });
      const plat = normalizePlatformId(profile.summoner.platformId);
      const payload = JSON.stringify(profile);
      const writes: Array<Promise<void>> = [];
      if (profile.summoner.puuid) {
        const f1 = this.profileSnapshotFilename(plat, profile.summoner.puuid, profile.summoner.displayName);
        writes.push(writeFile(path.join(this.profilesCacheDir, f1), payload, 'utf8'));
      }
      if (profile.summoner.displayName) {
        const f2 = this.profileSnapshotFilename(plat, undefined, profile.summoner.displayName);
        writes.push(writeFile(path.join(this.profilesCacheDir, f2), payload, 'utf8'));
      }
      await Promise.all(writes);
    } catch {
      // Non-fatal snapshot persistence error.
    }
  }

  async getCachedAccountProfile(opts: {
    puuid?: string;
    query?: string;
    platformId?: string;
    ddragonVersion?: string;
  }): Promise<SummonerProfilePayload | null> {
    const plat = normalizePlatformId(opts.platformId);
    const targetPuuid = opts.puuid?.trim().toLowerCase() || '';
    const targetQuery = opts.query ? normalizeRiotIdQuery(opts.query).toLowerCase() : '';
    const targetBaseName = targetQuery.includes('#')
      ? targetQuery.slice(0, targetQuery.indexOf('#'))
      : targetQuery;

    const annotateRegion = (prof: SummonerProfilePayload): SummonerProfilePayload => {
      if (plat && prof.summoner && !prof.summoner.platformId) {
        const reg = resolveRegionInfo(plat);
        if (reg) {
          return {
            ...prof,
            summoner: {
              ...prof.summoner,
              platformId: reg.platformId,
              regionName: reg.regionName,
            },
          };
        }
      }
      return prof;
    };

    const matchesIdentity = (s: SummonerIdentity | null): boolean => {
      if (!s) return false;
      if (targetPuuid && s.puuid && s.puuid.toLowerCase() === targetPuuid) return true;
      const dn = normalizeRiotIdQuery(s.displayName || '').toLowerCase();
      if (targetQuery && dn === targetQuery) return true;
      if (targetQuery && !targetQuery.includes('#') && s.gameName.toLowerCase() === targetBaseName) {
        return true;
      }
      return false;
    };

    // 1. Direct region-scoped profile cache files
    const candidates: string[] = [];
    if (opts.puuid?.trim()) {
      candidates.push(this.profileSnapshotFilename(plat, opts.puuid.trim(), opts.query || ''));
      if (plat) {
        candidates.push(this.profileSnapshotFilename(undefined, opts.puuid.trim(), opts.query || ''));
      }
    }
    if (opts.query?.trim()) {
      candidates.push(this.profileSnapshotFilename(plat, undefined, opts.query.trim()));
      if (plat) {
        candidates.push(this.profileSnapshotFilename(undefined, undefined, opts.query.trim()));
      }
    }
    for (const file of candidates) {
      try {
        const raw = await readFile(path.join(this.profilesCacheDir, file), 'utf8');
        const parsed = JSON.parse(raw) as SummonerProfilePayload;
        if (parsed && parsed.summoner) {
          const cachedPlat = normalizePlatformId(parsed.summoner.platformId);
          if (!plat || !cachedPlat || cachedPlat === plat) {
            return annotateRegion(this.normalizeLoadedProfile(parsed));
          }
        }
      } catch {
        // Try next candidate.
      }
    }

    // 2. Check current main cached profile (summoner-profile.json, including legacy caches without platformId)
    if (this.profile.summoner && matchesIdentity(this.profile.summoner)) {
      const selfPlat = normalizePlatformId(this.profile.summoner.platformId);
      if (!plat || !selfPlat || selfPlat === plat) {
        return annotateRegion(this.normalizeLoadedProfile(this.profile));
      }
    }

    // 3. Scan profiles/ directory for matching identity (same region or legacy unbound)
    if (targetPuuid || targetQuery) {
      try {
        const files = await readdir(this.profilesCacheDir);
        for (const f of files) {
          if (!f.endsWith('.json')) continue;
          try {
            const raw = await readFile(path.join(this.profilesCacheDir, f), 'utf8');
            const parsed = JSON.parse(raw) as SummonerProfilePayload;
            if (!parsed?.summoner || !matchesIdentity(parsed.summoner)) continue;
            const cachedPlat = normalizePlatformId(parsed.summoner.platformId);
            if (!plat || !cachedPlat || cachedPlat === plat) {
              return annotateRegion(this.normalizeLoadedProfile(parsed));
            }
          } catch {
            // Skip unreadable entry.
          }
        }
      } catch {
        // Profiles dir may not exist yet.
      }
    }

    // 4. Synthesize an offline profile from cached 10-player match details (teammates & opponents!)
    if (targetPuuid || targetQuery) {
      const synthesized = await this.synthesizeProfileFromCachedMatches({
        puuid: opts.puuid,
        query: opts.query,
        platformId: plat,
        ddragonVersion: opts.ddragonVersion || '16.24.1',
      });
      if (synthesized) return synthesized;
    }

    return null;
  }

  async synthesizeProfileFromCachedMatches(opts: {
    puuid?: string;
    query?: string;
    platformId?: string;
    ddragonVersion?: string;
  }): Promise<SummonerProfilePayload | null> {
    const targetPuuid = opts.puuid?.trim().toLowerCase() || '';
    const targetQuery = opts.query ? normalizeRiotIdQuery(opts.query).toLowerCase() : '';
    const targetBase = targetQuery.includes('#')
      ? targetQuery.slice(0, targetQuery.indexOf('#'))
      : targetQuery;
    if (!targetPuuid && !targetQuery) return null;

    let files: string[];
    try {
      files = (await readdir(this.matchesCacheDir)).filter((f) => f.endsWith('.json')).slice(0, 120);
    } catch {
      return null;
    }

    const foundEntries: Array<{
      detail: MatchDetailPayload;
      part: MatchDetailParticipant;
      blueAvg?: number;
      redAvg?: number;
      blueCnt?: number;
      redCnt?: number;
    }> = [];

    for (const file of files) {
      try {
        const raw = await readFile(path.join(this.matchesCacheDir, file), 'utf8');
        const det = JSON.parse(raw) as MatchDetailPayload;
        if (!det || !Array.isArray(det.teams)) continue;
        let hit: MatchDetailParticipant | undefined;
        for (const t of det.teams) {
          hit = t.participants.find((p) => {
            if (targetPuuid && p.puuid && p.puuid.toLowerCase() === targetPuuid) return true;
            const pn = normalizeRiotIdQuery(p.summonerName || '').toLowerCase();
            if (targetQuery && pn === targetQuery) return true;
            if (targetBase && !targetQuery.includes('#')) {
              const pBase = pn.includes('#') ? pn.slice(0, pn.indexOf('#')) : pn;
              if (pBase === targetBase) return true;
            }
            return false;
          });
          if (hit) break;
        }
        if (hit) {
          const blue = det.teams.find((t) => t.teamId === 100);
          const red = det.teams.find((t) => t.teamId === 200);
          foundEntries.push({
            detail: det,
            part: hit,
            blueAvg: blue?.avgMmr,
            redAvg: red?.avgMmr,
            blueCnt: blue?.rankedKnownCount ?? blue?.participants.length,
            redCnt: red?.rankedKnownCount ?? red?.participants.length,
          });
        }
      } catch {
        // Ignore corrupt match file.
      }
    }

    if (foundEntries.length === 0) return null;
    foundEntries.sort((a, b) => (b.detail.gameCreation || 0) - (a.detail.gameCreation || 0));

    const firstPart = foundEntries[0].part;
    const rawDisplay = firstPart.summonerName || opts.query || '召唤师';
    const hashIdx = rawDisplay.indexOf('#');
    const gameName = hashIdx > 0 ? rawDisplay.slice(0, hashIdx).trim() : rawDisplay;
    const tagLine = hashIdx > 0 ? rawDisplay.slice(hashIdx + 1).trim() : undefined;
    const regInfo = resolveRegionInfo(opts.platformId || this.profile.summoner?.platformId);
    const ver = opts.ddragonVersion || '16.24.1';

    const summoner: SummonerIdentity = {
      puuid: firstPart.puuid || opts.puuid,
      gameName,
      tagLine,
      displayName: tagLine ? `${gameName}#${tagLine}` : gameName,
      summonerLevel: 0,
      profileIconId: 29,
      profileIconUrl: `https://ddragon.leagueoflegends.com/cdn/${ver}/img/profileicon/29.png`,
      platformId: regInfo?.platformId,
      regionName: regInfo?.regionName,
    };

    const detailsMap = new Map<number, MatchDetailPayload>();
    const recentMatches: SummonerRecentMatch[] = [];
    for (const item of foundEntries.slice(0, 30)) {
      const { detail, part } = item;
      detailsMap.set(detail.gameId, detail);
      recentMatches.push({
        gameId: detail.gameId,
        queueId: detail.queueId,
        queueLabel: detail.queueLabel,
        isAram: detail.isAram,
        isHextechAram: detail.isHextechAram,
        championId: part.championId,
        teamId: part.teamId,
        win: part.win,
        kills: part.kills,
        deaths: part.deaths,
        assists: part.assists,
        gameDuration: detail.gameDuration,
        gameCreation: detail.gameCreation,
        items: part.items,
        augments: part.augments,
        damageDealt: part.damageDealt,
        damageTaken: part.damageTaken,
        goldEarned: part.goldEarned,
        killParticipation: part.killParticipation,
        damageShare: part.damageShare,
        damageTakenShare: part.damageTakenShare,
        goldShare: part.goldShare,
        damageConversion: part.damageConversion,
        damageConversionRatio: part.damageConversionRatio,
        performanceScore100: part.performanceScore100,
        performanceScoreDecimal: part.performanceScoreDecimal,
        blueAvgMmr: item.blueAvg,
        redAvgMmr: item.redAvg,
        blueKnownCount: item.blueCnt,
        redKnownCount: item.redCnt,
        detailCached: true,
      });
    }

    const hexMatches = recentMatches.filter((m) => m.isHextechAram).slice(0, 20);
    const aramMatches = recentMatches.filter((m) => m.isAram);
    const overall = summarizeMatches(recentMatches, false);
    const aram = summarizeMatches(aramMatches, true);
    const hextech = summarizeMatches(hexMatches, true);
    const excludedNonHextechCount = recentMatches.filter((m) => !m.isHextechAram).length;

    const champMap = new Map<number, { games: number; wins: number; k: number; d: number; a: number }>();
    for (const m of hexMatches) {
      const prev = champMap.get(m.championId) ?? { games: 0, wins: 0, k: 0, d: 0, a: 0 };
      prev.games += 1;
      if (m.win) prev.wins += 1;
      prev.k += m.kills;
      prev.d += m.deaths;
      prev.a += m.assists;
      champMap.set(m.championId, prev);
    }
    const topChampions: SummonerTopChampion[] = Array.from(champMap.entries())
      .map(([championId, agg]) => ({
        championId,
        games: agg.games,
        wins: agg.wins,
        winRate: agg.wins / agg.games,
        avgKills: Number((agg.k / agg.games).toFixed(1)),
        avgDeaths: Number((agg.d / agg.games).toFixed(1)),
        avgAssists: Number((agg.a / agg.games).toFixed(1)),
      }))
      .sort((a, b) => b.games - a.games || b.winRate - a.winRate)
      .slice(0, 5);

    let profile: SummonerProfilePayload = {
      summoner,
      overall,
      aram,
      hextech,
      excludedNonHextechCount,
      ranked: [],
      topChampions,
      recentMatches,
      source: 'cache',
      updatedAt: foundEntries[0].detail.gameCreation || Date.now(),
      cacheNotice: `离线本地同局缓存：已从本地 ${foundEntries.length} 场共同对局记录中还原该玩家战绩（连接英雄联盟客户端后点「刷新查分」可同步完整近 20 场数据）`,
    };
    profile = enrichProfileWithMatchDetails(profile, detailsMap);
    profile.source = 'cache';
    return profile;
  }

  getProfile(): SummonerProfilePayload {
    return this.profile;
  }

  subscribe(listener: (profile: SummonerProfilePayload) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.profile);
    }
  }

  async updateFromLcu(
    rawSummoner: RawLcuSummoner | null,
    rawMatches: RawLcuMatch[],
    ddragonVersion: string,
    rawRanked?: RawLcuRankedStats | null,
    detailsByGameId?: Map<number, MatchDetailPayload>,
  ): Promise<SummonerProfilePayload> {
    if (!rawSummoner) {
      return this.profile;
    }
    let next = buildSummonerProfile(rawSummoner, rawMatches, ddragonVersion, rawRanked);
    next.isSelf = true;
    if (detailsByGameId && detailsByGameId.size > 0) {
      next = enrichProfileWithMatchDetails(next, detailsByGameId);
    }
    this.profile = next;
    try {
      await mkdir(this.cacheDir, { recursive: true });
      await writeFile(this.cachePath, JSON.stringify(next, null, 2), 'utf8');
    } catch {
      // Non-fatal cache write failure.
    }
    await this.saveAccountProfileSnapshot(next);
    this.notify();
    return next;
  }

  async getCachedMatchDetail(gameId: number): Promise<MatchDetailPayload | null> {
    try {
      const raw = await readFile(path.join(this.matchesCacheDir, `${gameId}.json`), 'utf8');
      const parsed = JSON.parse(raw) as MatchDetailPayload;
      if (parsed && Array.isArray(parsed.teams) && parsed.teams.length > 0) {
        return { ...parsed, source: 'cache' };
      }
    } catch {
      // Cache miss.
    }
    return null;
  }

  async saveMatchDetail(detail: MatchDetailPayload): Promise<void> {
    if (!detail.gameId) return;
    try {
      await mkdir(this.matchesCacheDir, { recursive: true });
      await writeFile(
        path.join(this.matchesCacheDir, `${detail.gameId}.json`),
        JSON.stringify(detail),
        'utf8',
      );
    } catch {
      // Non-fatal cache write failure.
    }
  }
}
