import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AugmentRarity,
  HiddenMmrEstimate,
  MatchDetailParticipant,
  MatchDetailPayload,
  MatchDetailTeam,
  RankedQueueSummary,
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

export function describeQueue(queueId: number, gameMode?: string): {
  label: string;
  isAram: boolean;
  isHextechAram: boolean;
} {
  const mode = String(gameMode || '').toUpperCase();
  if (queueId === 2400 || mode === 'KIWI') {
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

function mapMmrToTier(mmr: number): { label: string; key: string; percentile: string } {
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

export function estimateHiddenMmr(
  ranked: RankedQueueSummary[],
  aram: SummonerAggregateStats,
  overall: SummonerAggregateStats,
): HiddenMmrEstimate | undefined {
  if (ranked.length === 0 && overall.games === 0) return undefined;

  let baseFromRank = 1480;
  let hasRankBase = false;
  for (const q of ranked) {
    const meta = TIER_META[q.tier];
    if (!meta) continue;
    const divOff = DIVISION_OFFSET[q.division] ?? 0;
    const lpOff =
      q.tier === 'MASTER' || q.tier === 'GRANDMASTER' || q.tier === 'CHALLENGER'
        ? Math.min(280, Math.round(q.leaguePoints * 0.45))
        : Math.round((q.leaguePoints / 100) * 45);
    const rankMmr = meta.baseMmr + divOff + lpOff;
    if (!hasRankBase || rankMmr > baseFromRank) {
      baseFromRank = rankMmr;
      hasRankBase = true;
    }
  }

  const focus = aram.games >= 4 ? aram : overall;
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

  const mmr = Math.round(clamp(baseFromRank + winRateDelta + performanceDelta + streakDelta, 750, 3100));
  const tierInfo = mapMmrToTier(mmr);

  const confidence: HiddenMmrEstimate['confidence'] =
    focus.games >= 12 ? 'high' : focus.games >= 5 || hasRankBase ? 'medium' : 'low';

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

  const summaryNote = hasRankBase
    ? `基于排位基准 (${baseFromRank}) + 近 ${focus.games} 场胜率与 KDA/输出综合评估`
    : `暂无排位段位，基于近 ${focus.games} 场大乱斗胜率与场均表现综合评估`;

  return {
    mmr,
    equivalentTier: tierInfo.label,
    equivalentTierKey: tierInfo.key,
    percentileText: tierInfo.percentile,
    confidence,
    breakdown: {
      baseFromRank,
      winRateDelta,
      performanceDelta,
      streakDelta,
    },
    radar,
    summaryNote,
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
  const gameName =
    rawSummoner.gameName?.trim() ||
    rawSummoner.displayName?.trim() ||
    rawSummoner.internalName?.trim() ||
    '召唤师';
  const tagLine = rawSummoner.tagLine?.trim() || undefined;
  const displayName = tagLine ? `${gameName}#${tagLine}` : gameName;

  const summoner: SummonerIdentity = {
    puuid: rawSummoner.puuid,
    summonerId: rawSummoner.summonerId,
    gameName,
    tagLine,
    displayName,
    summonerLevel: Number(rawSummoner.summonerLevel) || 0,
    profileIconId,
    profileIconUrl: `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/profileicon/${profileIconId}.png`,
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
  const capped = recentMatches.slice(0, 20);
  const aramMatches = capped.filter((m) => m.isAram);

  const champMap = new Map<
    number,
    { games: number; wins: number; k: number; d: number; a: number }
  >();
  for (const m of capped) {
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
  const ranked = parseRankedStats(rawRanked);
  const mmrEstimate = estimateHiddenMmr(ranked, aram, overall);

  return {
    summoner,
    overall,
    aram,
    ranked,
    mmrEstimate,
    topChampions,
    recentMatches: capped,
    source: 'lcu',
    updatedAt: Date.now(),
  };
}

export function buildMatchDetail(
  raw: RawLcuMatch,
  localIdentity?: { puuid?: string; summonerId?: number } | null,
  augmentLookup?: Map<string, { name: string; rarity: AugmentRarity }>,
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
    let teamWin = false;

    for (const p of list) {
      const s = p.stats ?? {};
      totalKills += Number(s.kills) || 0;
      totalDeaths += Number(s.deaths) || 0;
      totalAssists += Number(s.assists) || 0;
      totalDamage += Number(s.totalDamageDealtToChampions) || 0;
      totalDamageTaken += Number(s.totalDamageTaken) || 0;
      totalGold += Number(s.goldEarned) || 0;
      if (s.win) teamWin = true;
    }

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
      const cs = (Number(s.totalMinionsKilled) || 0) + (Number(s.neutralMinionsKilled) || 0);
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

      const augments: Array<{ id: string; name: string; rarity?: AugmentRarity }> = [];
      for (const aid of rawAugIds) {
        const meta = augmentLookup?.get(String(aid));
        if (meta) {
          augments.push({ id: String(aid), name: meta.name, rarity: meta.rarity });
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
        cs,
        items,
        augments,
        score,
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
    teams,
    localParticipantId,
    source: 'lcu',
  };
}

export class SummonerStatsStore {
  private readonly cachePath: string;
  private readonly matchesCacheDir: string;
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
  }

  async init(): Promise<void> {
    try {
      const raw = await readFile(this.cachePath, 'utf8');
      const parsed = JSON.parse(raw) as SummonerProfilePayload;
      if (parsed && parsed.summoner) {
        this.profile = { ...parsed, source: 'cache' };
      }
    } catch {
      // No cached profile yet.
    }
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
  ): Promise<SummonerProfilePayload> {
    if (!rawSummoner) {
      return this.profile;
    }
    const next = buildSummonerProfile(rawSummoner, rawMatches, ddragonVersion, rawRanked);
    this.profile = next;
    try {
      await mkdir(this.cacheDir, { recursive: true });
      await writeFile(this.cachePath, JSON.stringify(next, null, 2), 'utf8');
    } catch {
      // Non-fatal cache write failure.
    }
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
