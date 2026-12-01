import { EventEmitter } from 'node:events';
import type { ChampionRegistry } from '../champions.js';
import { localHttpsGetJson } from './localHttps.js';

export interface LiveClientSnapshot {
  connected: boolean;
  currentChampionId: number | null;
  allyChampionIds: number[];
  enemyChampionIds: number[];
  playerLevel: number | null;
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
    summonerName?: string;
    championName?: string;
    rawChampionName?: string;
    team?: string;
  }>;
}

export class LiveClientWatcher extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private wasConnected = false;
  private hasActiveChampion = false;

  constructor(private readonly registry: ChampionRegistry) {
    super();
  }

  start(): void {
    this.stopped = false;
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
    const delayMs = this.wasConnected && this.hasActiveChampion ? 5000 : 3000;
    this.timer = setTimeout(() => {
      void this.pollLoop();
    }, delayMs);
  }

  private async poll(): Promise<void> {
    if (this.stopped) return;
    try {
      const data = await localHttpsGetJson<AllGameDataResponse>(
        'https://127.0.0.1:2999/liveclientdata/allgamedata',
        {},
        1500,
      );
      const snapshot = this.parseAllGameData(data);
      if (!this.wasConnected && snapshot.connected) {
        console.log('[LiveClient] 检测到对局进行中 (127.0.0.1:2999)');
      }
      this.wasConnected = true;
      this.hasActiveChampion = snapshot.currentChampionId !== null;
      this.emit('update', snapshot);
    } catch {
      if (this.wasConnected) {
        this.wasConnected = false;
        this.hasActiveChampion = false;
        this.emit('update', {
          connected: false,
          currentChampionId: null,
          allyChampionIds: [],
          enemyChampionIds: [],
          playerLevel: null,
          gameTime: null,
        } satisfies LiveClientSnapshot);
      }
    }
  }

  private parseAllGameData(data: AllGameDataResponse): LiveClientSnapshot {
    const players = Array.isArray(data.allPlayers) ? data.allPlayers : [];
    const active = data.activePlayer;

    const matchActive = (p: NonNullable<AllGameDataResponse['allPlayers']>[number]): boolean => {
      if (!active) return false;
      if (active.riotId && p.riotId && p.riotId === active.riotId) return true;
      if (active.riotIdGameName && p.riotIdGameName && p.riotIdGameName === active.riotIdGameName) {
        return true;
      }
      if (active.summonerName && p.summonerName && p.summonerName === active.summonerName) {
        return true;
      }
      return false;
    };

    const me = players.find(matchActive) ?? players[0];
    const myChamp = me ? this.registry.resolveLivePlayer(me.rawChampionName, me.championName) : undefined;
    const myTeam = me?.team;

    const allyChampionIds: number[] = [];
    const enemyChampionIds: number[] = [];

    for (const p of players) {
      const champ = this.registry.resolveLivePlayer(p.rawChampionName, p.championName);
      if (!champ) continue;
      if (me && p === me) continue;
      if (myTeam && p.team === myTeam) {
        allyChampionIds.push(champ.id);
      } else if (myTeam && p.team && p.team !== myTeam) {
        enemyChampionIds.push(champ.id);
      }
    }

    return {
      connected: true,
      currentChampionId: myChamp?.id ?? null,
      allyChampionIds,
      enemyChampionIds,
      playerLevel: typeof active?.level === 'number' ? active.level : null,
      gameTime: typeof data.gameData?.gameTime === 'number' ? data.gameData.gameTime : null,
    };
  }
}
