import { exec } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import { localHttpsGetJson } from './localHttps.js';

const execAsync = promisify(exec);

export interface LcuCredentials {
  port: number;
  token: string;
}

export interface LcuSnapshot {
  connected: boolean;
  gameflowPhase: string | null;
  queueId: number | null;
  currentChampionId: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
}

export function parseLcuCommandLine(stdout: string): LcuCredentials | null {
  const portMatch = stdout.match(/--app-port=["']?(\d+)["']?/i);
  const tokenMatch = stdout.match(/--remoting-auth-token=["']?([A-Za-z0-9_-]+)["']?/i);
  if (!portMatch || !tokenMatch) return null;
  const port = Number(portMatch[1]);
  if (!Number.isFinite(port) || port <= 0) return null;
  return { port, token: tokenMatch[1] };
}

export function parseLockfile(content: string): LcuCredentials | null {
  const trimmed = content.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(':');
  if (parts.length < 4) return null;
  const port = Number(parts[2]);
  const token = parts[3]?.trim();
  if (!Number.isFinite(port) || port <= 0 || !token) return null;
  return { port, token };
}

interface ChampSelectSession {
  localPlayerCellId?: number;
  benchEnabled?: boolean;
  benchChampions?: Array<{ championId?: number }>;
  myTeam?: Array<{
    cellId?: number;
    championId?: number;
    championPickIntent?: number;
  }>;
}

interface GameflowSession {
  gameData?: {
    queue?: {
      id?: number;
    };
  };
}

const WINDOWS_LOCKFILE_CANDIDATES = [
  'C:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'D:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'E:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'F:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'C:\\Program Files\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
  'D:\\Program Files\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
  'C:\\Riot Games\\League of Legends\\lockfile',
  'D:\\Riot Games\\League of Legends\\lockfile',
];

const MAC_LOCKFILE_CANDIDATES = [
  '/Applications/League of Legends.app/Contents/LoL/lockfile',
];

export class LcuWatcher extends EventEmitter {
  private ws: WebSocket | null = null;
  private credentials: LcuCredentials | null = null;
  private discoverTimer: NodeJS.Timeout | null = null;
  private safetyPollTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private paused = false;
  private warnedAdminHint = false;
  private lastSnapshot: LcuSnapshot = {
    connected: false,
    gameflowPhase: null,
    queueId: null,
    currentChampionId: null,
    benchChampionIds: [],
    allyChampionIds: [],
  };

  start(): void {
    this.stopped = false;
    void this.tick();
    this.discoverTimer = setInterval(() => {
      void this.tick();
    }, 8000);
  }

  setPaused(paused: boolean): void {
    const wasPaused = this.paused;
    this.paused = paused;
    if (wasPaused && !paused && !this.stopped) {
      void this.tick();
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.discoverTimer) clearInterval(this.discoverTimer);
    if (this.safetyPollTimer) clearInterval(this.safetyPollTimer);
    this.discoverTimer = null;
    this.safetyPollTimer = null;
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
  }

  private emitSnapshot(next: LcuSnapshot): void {
    this.lastSnapshot = next;
    this.emit('update', next);
  }

  private async tick(): Promise<void> {
    if (this.stopped || this.paused) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.credentials) {
      await this.syncFromRest(this.credentials);
      return;
    }

    const creds = await this.discoverCredentials();
    if (!creds) {
      if (this.lastSnapshot.connected) {
        this.emitSnapshot({
          connected: false,
          gameflowPhase: null,
          queueId: null,
          currentChampionId: null,
          benchChampionIds: [],
          allyChampionIds: [],
        });
      }
      return;
    }

    this.connectWs(creds);
  }

  private async discoverCredentials(): Promise<LcuCredentials | null> {
    if (process.platform === 'win32') {
      if (this.warnedAdminHint) {
        return this.scanLockfiles(WINDOWS_LOCKFILE_CANDIDATES);
      }

      try {
        const { stdout } = await execAsync(
          'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name=\'LeagueClientUx.exe\'\\" | Select-Object -ExpandProperty CommandLine"',
          { timeout: 3000 },
        );
        const parsed = parseLcuCommandLine(stdout);
        if (parsed) return parsed;
      } catch {
        // Fallback to wmic below.
      }

      try {
        const { stdout } = await execAsync(
          'wmic PROCESS WHERE name=\'LeagueClientUx.exe\' GET commandline',
          { timeout: 3000 },
        );
        const parsed = parseLcuCommandLine(stdout);
        if (parsed) return parsed;
      } catch {
        // Fallback to lockfile scan below.
      }

      const lockfileCreds = await this.scanLockfiles(WINDOWS_LOCKFILE_CANDIDATES);
      if (lockfileCreds) return lockfileCreds;

      await this.checkWindowsElevationHint();
      return null;
    }

    try {
      const { stdout } = await execAsync('ps -A -o args', { timeout: 2500 });
      const line = stdout
        .split('\n')
        .find((l) => l.includes('LeagueClientUx') && l.includes('--app-port='));
      if (line) {
        const parsed = parseLcuCommandLine(line);
        if (parsed) return parsed;
      }
    } catch {
      // Fallback to lockfile scan below.
    }

    return this.scanLockfiles(MAC_LOCKFILE_CANDIDATES);
  }

  private async scanLockfiles(candidates: string[]): Promise<LcuCredentials | null> {
    const paths = [process.env.LOL_LOCKFILE_PATH, ...candidates].filter(
      (p): p is string => Boolean(p && p.trim()),
    );
    for (const filePath of paths) {
      try {
        const content = await readFile(filePath, 'utf8');
        const parsed = parseLockfile(content);
        if (parsed) return parsed;
      } catch {
        // Ignore missing/unreadable paths.
      }
    }
    return null;
  }

  private async checkWindowsElevationHint(): Promise<void> {
    if (this.warnedAdminHint || process.platform !== 'win32') return;
    try {
      const { stdout } = await execAsync('tasklist /FI "IMAGENAME eq LeagueClientUx.exe" /NH', {
        timeout: 2000,
      });
      if (stdout.includes('LeagueClientUx.exe')) {
        this.warnedAdminHint = true;
        console.warn(
          '[LCU] 检测到国服客户端正在运行，但无法读取命令行参数（通常是因为 WeGame 以管理员权限启动）。' +
            '请右键“以管理员身份运行”本程序，或设置环境变量 LOL_LOCKFILE_PATH 指向 lockfile；' +
            '进入游戏对局后 Live Client API (2999 端口) 仍可无需管理员权限自动识别英雄。',
        );
      }
    } catch {
      // Ignore tasklist errors.
    }
  }

  private authHeader(creds: LcuCredentials): Record<string, string> {
    return {
      Authorization: `Basic ${Buffer.from(`riot:${creds.token}`).toString('base64')}`,
    };
  }

  private connectWs(creds: LcuCredentials): void {
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }

    this.credentials = creds;
    const ws = new WebSocket(`wss://127.0.0.1:${creds.port}/`, {
      headers: this.authHeader(creds),
      rejectUnauthorized: false,
    });
    this.ws = ws;

    ws.on('open', () => {
      console.log(`[LCU] 已连接到英雄联盟客户端 (127.0.0.1:${creds.port})`);
      ws.send(JSON.stringify([5, 'OnJsonApiEvent_lol-champ-select_v1_session']));
      ws.send(JSON.stringify([5, 'OnJsonApiEvent_lol-gameflow_v1_gameflow-phase']));
      void this.syncFromRest(creds);
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as [number, string, { data?: unknown }?];
        if (!Array.isArray(msg) || msg[0] !== 8) return;
        const [, eventName, payload] = msg;
        if (eventName === 'OnJsonApiEvent_lol-gameflow_v1_gameflow-phase') {
          const phase = typeof payload?.data === 'string' ? payload.data : null;
          if (phase !== 'ChampSelect') {
            this.emitSnapshot({
              ...this.lastSnapshot,
              connected: true,
              gameflowPhase: phase,
              currentChampionId: phase === 'InProgress' ? this.lastSnapshot.currentChampionId : null,
              benchChampionIds: [],
              allyChampionIds: phase === 'InProgress' ? this.lastSnapshot.allyChampionIds : [],
            });
          } else {
            void this.syncFromRest(creds);
          }
        } else if (eventName === 'OnJsonApiEvent_lol-champ-select_v1_session') {
          const session = payload?.data as ChampSelectSession | undefined;
          if (session) {
            this.applyChampSelectSession(session, this.lastSnapshot.queueId);
          } else {
            void this.syncFromRest(creds);
          }
        }
      } catch {
        // Ignore malformed event frames.
      }
    });

    ws.on('close', () => {
      this.ws = null;
      this.credentials = null;
      this.emitSnapshot({
        connected: false,
        gameflowPhase: null,
        queueId: null,
        currentChampionId: null,
        benchChampionIds: [],
        allyChampionIds: [],
      });
    });

    ws.on('error', () => {
      // Handled by close/reconnect loop.
    });
  }

  private async syncFromRest(creds: LcuCredentials): Promise<void> {
    const headers = this.authHeader(creds);
    try {
      const phase = await localHttpsGetJson<string>(
        `https://127.0.0.1:${creds.port}/lol-gameflow/v1/gameflow-phase`,
        headers,
        1500,
      );

      let queueId: number | null = this.lastSnapshot.queueId;
      try {
        const flowSession = await localHttpsGetJson<GameflowSession>(
          `https://127.0.0.1:${creds.port}/lol-gameflow/v1/session`,
          headers,
          1500,
        );
        queueId = flowSession?.gameData?.queue?.id ?? null;
      } catch {
        // Optional when in Lobby/None.
      }

      if (phase === 'ChampSelect') {
        const session = await localHttpsGetJson<ChampSelectSession>(
          `https://127.0.0.1:${creds.port}/lol-champ-select/v1/session`,
          headers,
          1500,
        );
        this.applyChampSelectSession(session, queueId);
      } else {
        this.emitSnapshot({
          connected: true,
          gameflowPhase: phase,
          queueId,
          currentChampionId: phase === 'InProgress' ? this.lastSnapshot.currentChampionId : null,
          benchChampionIds: [],
          allyChampionIds: phase === 'InProgress' ? this.lastSnapshot.allyChampionIds : [],
        });
      }
    } catch {
      // Client may be restarting or closing; WS close will handle reset.
    }
  }

  private applyChampSelectSession(session: ChampSelectSession, queueId: number | null): void {
    const myTeam = Array.isArray(session.myTeam) ? session.myTeam : [];
    const localCell = session.localPlayerCellId;
    const me = myTeam.find((p) => p.cellId === localCell);

    const pickId = me?.championId && me.championId > 0 ? me.championId : me?.championPickIntent;
    const currentChampionId = pickId && pickId > 0 ? pickId : null;

    const benchChampionIds =
      session.benchEnabled && Array.isArray(session.benchChampions)
        ? session.benchChampions
            .map((b) => b.championId ?? 0)
            .filter((id) => Number.isFinite(id) && id > 0)
        : [];

    const allyChampionIds = myTeam
      .filter((p) => p.cellId !== localCell)
      .map((p) => (p.championId && p.championId > 0 ? p.championId : p.championPickIntent ?? 0))
      .filter((id) => Number.isFinite(id) && id > 0);

    this.emitSnapshot({
      connected: true,
      gameflowPhase: 'ChampSelect',
      queueId,
      currentChampionId,
      benchChampionIds,
      allyChampionIds,
    });
  }
}
