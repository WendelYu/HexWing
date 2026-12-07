import { EventEmitter } from 'node:events';
import type { ChampionRegistry } from '../champions.js';
import { diagLogger } from '../logger.js';
import { localHttpsGetJson } from './localHttps.js';

export interface LiveClientPlayerBrief {
  isSelf: boolean;
  teamId: 100 | 200;
  summonerName: string;
  riotId?: string;
  championId: number;
  level?: number;
  kills: number;
  deaths: number;
  assists: number;
}

export interface LiveClientSnapshot {
  connected: boolean;
  currentChampionId: number | null;
  allyChampionIds: number[];
  enemyChampionIds: number[];
  livePlayers?: LiveClientPlayerBrief[];
  playerLevel: number | null;
  playerTakedowns?: number | null;
  gameTime: number | null;
}

interface AllGameDataResponse {
  activePlayer?: {
    riotId?: string;
    riotIdGameName?: string;
    summonerName?: string;
    level?: number;
  };
  gameData?: {
    gameTime?: number;
  };
  allPlayers?: Array<{
    riotId?: string;
    riotIdGameName?: string;
    riotIdTagLine?: string;
    summonerName?: string;
    championName?: string;
    rawChampionName?: string;
    team?: string;
    level?: number;
    scores?: {
      kills?: number;
      deaths?: number;
      assists?: number;
    };
  }>;
}

const DISCONNECT_THRESHOLD = 3;

export class LiveClientWatcher extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private polling = false;
  private wasConnected = false;
  private hasActiveChampion = false;
  private consecutiveFailures = 0;
  private lastResolvedChampId: number | null = null;
  private lastPollErrLogAt = 0;

  constructor(private readonly registry: ChampionRegistry) {
    super();
  }

  start(): void {
    this.stopped = false;
    void this.pollLoop();
  }

  forceRefresh(): void {
    if (this.stopped) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    void this.pollLoop();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async pollLoop(): Promise<void> {
    if (this.stopped) return;
    await this.poll();
    if (this.stopped) return;
    const delayMs = this.wasConnected && this.hasActiveChampion ? 4000 : 2500;
    this.timer = setTimeout(() => {
      void this.pollLoop();
    }, delayMs);
  }

  private async poll(): Promise<void> {
    if (this.stopped || this.polling) return;
    this.polling = true;
    try {
      const data = await localHttpsGetJson<AllGameDataResponse>(
        'https://127.0.0.1:2999/liveclientdata/allgamedata',
        {},
        3000,
      );
      const snapshot = this.parseAllGameData(data);
      this.consecutiveFailures = 0;
      if (!this.wasConnected && snapshot.connected) {
        diagLogger.info('LiveClient', '已连接 Live Client API (127.0.0.1:2999)', {
          currentChampionId: snapshot.currentChampionId,
          playerLevel: snapshot.playerLevel,
          allyCount: snapshot.allyChampionIds.length,
          enemyCount: snapshot.enemyChampionIds.length,
        });
        console.log('[LiveClient] 检测到对局进行中 (127.0.0.1:2999)');
      } else if (
        this.wasConnected &&
        snapshot.currentChampionId !== null &&
        snapshot.currentChampionId !== this.lastResolvedChampId
      ) {
        diagLogger.info('LiveClient', '更新对局当前英雄', {
          currentChampionId: snapshot.currentChampionId,
          playerLevel: snapshot.playerLevel,
        });
      }
      this.wasConnected = true;
      if (snapshot.currentChampionId !== null) {
        this.lastResolvedChampId = snapshot.currentChampionId;
      } else if (this.lastResolvedChampId !== null) {
        snapshot.currentChampionId = this.lastResolvedChampId;
      }
      this.hasActiveChampion = snapshot.currentChampionId !== null;
      this.emit('update', snapshot);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const now = Date.now();
      if (now - this.lastPollErrLogAt >= 30000) {
        this.lastPollErrLogAt = now;
        if (this.wasConnected || !msg.includes('ECONNREFUSED')) {
          diagLogger.warn('LiveClient', '轮询 127.0.0.1:2999 失败', {
            wasConnected: this.wasConnected,
            consecutiveFailures: this.consecutiveFailures + 1,
            error: msg,
          });
        }
      }
      if (this.wasConnected) {
        this.consecutiveFailures += 1;
        // Require consecutive failures before dropping InGame so 1 slow response never ends a match.
        if (this.consecutiveFailures >= DISCONNECT_THRESHOLD) {
          diagLogger.info('LiveClient', '对局接口连续失败达阈值，判定对局结束或断开');
          this.wasConnected = false;
          this.hasActiveChampion = false;
          this.lastResolvedChampId = null;
          this.consecutiveFailures = 0;
          this.emit('update', {
            connected: false,
            currentChampionId: null,
            allyChampionIds: [],
            enemyChampionIds: [],
            playerLevel: null,
            playerTakedowns: null,
            gameTime: null,
          } satisfies LiveClientSnapshot);
        }
      }
    } finally {
      this.polling = false;
    }
  }

  private parseAllGameData(data: AllGameDataResponse): LiveClientSnapshot {
    const players = Array.isArray(data.allPlayers) ? data.allPlayers : [];
    const active = data.activePlayer;

    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const activeRiotId = norm(active?.riotId);
    const activeGameName = norm(active?.riotIdGameName);
    const activeSummoner = norm(active?.summonerName);

    const matchActive = (p: NonNullable<AllGameDataResponse['allPlayers']>[number]): boolean => {
      if (!active) return false;
      const pRiotId = norm(p.riotId);
      const pGameName = norm(p.riotIdGameName);
      const pSummoner = norm(p.summonerName);

      if (activeRiotId && pRiotId && pRiotId === activeRiotId) return true;
      if (activeGameName && pGameName && pGameName === activeGameName) return true;
      if (activeSummoner && pSummoner && pSummoner === activeSummoner) return true;
      if (activeGameName && pRiotId && pRiotId.startsWith(`${activeGameName}#`)) return true;
      if (activeSummoner && pRiotId && pRiotId.startsWith(`${activeSummoner}#`)) return true;
      if (activeRiotId && pGameName && activeRiotId.startsWith(`${pGameName}#`)) return true;
      return false;
    };

    const me = players.find(matchActive) ?? players[0];
    const myChamp = me ? this.registry.resolveLivePlayer(me.rawChampionName, me.championName) : undefined;
    if (me && !myChamp) {
      diagLogger.warn('LiveClient', '未能在英雄库匹配当前玩家英雄', {
        rawChampionName: me.rawChampionName,
        championName: me.championName,
      });
    }
    const myTeam = me?.team;

    const allyChampionIds: number[] = [];
    const enemyChampionIds: number[] = [];
    const livePlayers: LiveClientPlayerBrief[] = [];

    for (const p of players) {
      const champ = this.registry.resolveLivePlayer(p.rawChampionName, p.championName);
      const isSelf = Boolean(me && p === me);
      const teamId: 100 | 200 = p.team === 'CHAOS' ? 200 : 100;
      const riotId =
        p.riotId?.trim() ||
        (p.riotIdGameName?.trim()
          ? p.riotIdTagLine?.trim()
            ? `${p.riotIdGameName.trim()}#${p.riotIdTagLine.trim()}`
            : p.riotIdGameName.trim()
          : undefined);
      const summonerName = riotId || p.summonerName?.trim() || '召唤师';
      if (champ) {
        livePlayers.push({
          isSelf,
          teamId,
          summonerName,
          riotId,
          championId: champ.id,
          level: typeof p.level === 'number' ? p.level : undefined,
          kills: Number(p.scores?.kills ?? 0),
          deaths: Number(p.scores?.deaths ?? 0),
          assists: Number(p.scores?.assists ?? 0),
        });
      }
      if (!champ || isSelf) continue;
      if (myTeam && p.team === myTeam) {
        allyChampionIds.push(champ.id);
      } else if (myTeam && p.team && p.team !== myTeam) {
        enemyChampionIds.push(champ.id);
      }
    }

    const playerTakedowns =
      me?.scores !== undefined
        ? Number(me.scores.kills ?? 0) + Number(me.scores.assists ?? 0)
        : null;

    return {
      connected: true,
      currentChampionId: myChamp?.id ?? null,
      allyChampionIds,
      enemyChampionIds,
      livePlayers,
      playerLevel: typeof active?.level === 'number' ? active.level : null,
      playerTakedowns:
        playerTakedowns !== null && Number.isFinite(playerTakedowns) ? playerTakedowns : null,
      gameTime: typeof data.gameData?.gameTime === 'number' ? data.gameData.gameTime : null,
    };
  }
}
