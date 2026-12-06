import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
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

export interface RawLcuMatchParticipantStats {
  win?: boolean;
  kills?: number;
  deaths?: number;
  assists?: number;
  item0?: number;
  item1?: number;
  item2?: number;
  item3?: number;
  item4?: number;
  item5?: number;
  totalDamageDealtToChampions?: number;
}

export interface RawLcuMatchParticipant {
  participantId?: number;
  championId?: number;
  stats?: RawLcuMatchParticipantStats;
}

export interface RawLcuMatchIdentity {
  participantId?: number;
  player?: {
    puuid?: string;
    summonerId?: number;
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
}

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
    streakType: 'none',
    streakCount: 0,
  };
}

export function createEmptySummonerProfile(): SummonerProfilePayload {
  return {
    summoner: null,
    overall: createEmptyAggregate(),
    aram: { ...createEmptyAggregate(), hextechGames: 0 },
    topChampions: [],
    recentMatches: [],
    source: 'none',
    updatedAt: null,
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
  let hextechGames = 0;
  for (const m of matches) {
    if (m.win) wins += 1;
    totalK += m.kills;
    totalD += m.deaths;
    totalA += m.assists;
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
    streakType: streakCount > 0 ? (firstWin ? 'win' : 'loss') : 'none',
    streakCount,
    ...(includeHextechCount ? { hextechGames } : {}),
  };
}

export function buildSummonerProfile(
  rawSummoner: RawLcuSummoner | null,
  rawMatches: RawLcuMatch[],
  ddragonVersion = '16.23.1',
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
      // Skip early remakes so win rate isn't skewed.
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

  return {
    summoner,
    overall: summarizeMatches(capped, false),
    aram: summarizeMatches(aramMatches, true),
    topChampions,
    recentMatches: capped,
    source: 'lcu',
    updatedAt: Date.now(),
  };
}

export class SummonerStatsStore {
  private readonly cachePath: string;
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
  ): Promise<SummonerProfilePayload> {
    if (!rawSummoner) {
      return this.profile;
    }
    const next = buildSummonerProfile(rawSummoner, rawMatches, ddragonVersion);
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
}
