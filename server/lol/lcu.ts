import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import type { ChampSelectTeamSlot } from '../../shared/types.js';
import { resolveRegionInfo } from '../../shared/regions.js';
import { diagLogger } from '../logger.js';
import { isHextechAramGame, type RawLcuMatch, type RawLcuRankedStats, type RawLcuSummoner } from '../summonerStats.js';
import { localHttpsGetBuffer, localHttpsGetJson } from './localHttps.js';

export interface RawCherryAugment {
  id: number;
  augmentNameId?: string;
  nameTRA?: string;
  rarity?: string;
  augmentSmallIconPath?: string;
  augmentLargeIconPath?: string;
}

const execFileAsync = promisify(execFile);

export interface LcuCredentials {
  port: number;
  token: string;
}

export interface LcuRosterMember {
  teamId: 100 | 200;
  isLocal: boolean;
  puuid?: string;
  summonerId?: number;
  summonerName?: string;
  championId: number;
  spell1Id?: number;
  spell2Id?: number;
}

export interface LcuSnapshot {
  connected: boolean;
  platformId?: string | null;
  regionName?: string | null;
  gameflowPhase: string | null;
  queueId: number | null;
  currentChampionId: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
  myTeamSlots?: ChampSelectTeamSlot[];
  rosterMembers?: LcuRosterMember[];
  equippedSpellIds?: number[];
  hint?: string;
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
    puuid?: string;
    summonerId?: number;
    gameName?: string;
    tagLine?: string;
    summonerName?: string;
    championId?: number;
    championPickIntent?: number;
    spell1Id?: number;
    spell2Id?: number;
  }>;
}

interface GameflowTeamEntry {
  puuid?: string;
  summonerId?: number;
  summonerName?: string;
  gameName?: string;
  tagLine?: string;
  riotId?: string;
  championId?: number;
  spell1Id?: number;
  spell2Id?: number;
}

interface GameflowSession {
  gameData?: {
    queue?: {
      id?: number;
    };
    teamOne?: GameflowTeamEntry[];
    teamTwo?: GameflowTeamEntry[];
    playerChampionSelections?: Array<{
      puuid?: string;
      summonerId?: number;
      summonerInternalName?: string;
      championId?: number;
      spell1Id?: number;
      spell2Id?: number;
    }>;
  };
}

interface CurrentSummoner {
  puuid?: string;
  summonerId?: number;
  displayName?: string;
  internalName?: string;
}

const WINDOWS_LOCKFILE_CANDIDATES = [
  'C:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'D:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'E:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'F:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'G:\\WeGameApps\\英雄联盟\\LeagueClient\\lockfile',
  'C:\\Program Files\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
  'D:\\Program Files\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
  'E:\\Program Files\\腾讯游戏\\英雄联盟\\LeagueClient\\lockfile',
  'C:\\Riot Games\\League of Legends\\lockfile',
  'D:\\Riot Games\\League of Legends\\lockfile',
];

const MAC_LOCKFILE_CANDIDATES = [
  '/Applications/League of Legends.app/Contents/LoL/lockfile',
];

function resolveWindowsPowerShell5(): string {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function lockfileCandidatesFromExe(exePath: string): string[] {
  const clean = exePath.trim();
  if (!clean) return [];
  const dir = path.win32.dirname(clean);
  const parent = path.win32.dirname(dir);
  return [path.win32.join(dir, 'lockfile'), path.win32.join(parent, 'lockfile')];
}

export class LcuWatcher extends EventEmitter {
  private ws: WebSocket | null = null;
  private credentials: LcuCredentials | null = null;
  private discoverTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private paused = false;
  private ticking = false;
  private warnedAdminHint = false;
  private lastProcessQueryAt = 0;
  private discoveredLockfiles = new Set<string>();
  private cachedRegion: { platformId: string; regionName: string } | null = null;
  private lastSnapshot: LcuSnapshot = {
    connected: false,
    platformId: null,
    regionName: null,
    gameflowPhase: null,
    queueId: null,
    currentChampionId: null,
    benchChampionIds: [],
    allyChampionIds: [],
    myTeamSlots: [],
    equippedSpellIds: [],
  };

  getCurrentRegion(): { platformId: string; regionName: string } | null {
    return this.cachedRegion ? { ...this.cachedRegion } : null;
  }

  private setDetectedRegion(rawPlatformId?: string | null): { platformId: string; regionName: string } | null {
    const info = resolveRegionInfo(rawPlatformId);
    if (!info) return this.cachedRegion;
    const changed =
      !this.cachedRegion ||
      this.cachedRegion.platformId !== info.platformId ||
      this.cachedRegion.regionName !== info.regionName;
    this.cachedRegion = info;
    if (changed && this.lastSnapshot.connected) {
      this.emitSnapshot({
        ...this.lastSnapshot,
        platformId: info.platformId,
        regionName: info.regionName,
      });
    }
    return info;
  }

  private async detectRegionFromLcu(creds: LcuCredentials): Promise<{ platformId: string; regionName: string } | null> {
    if (this.cachedRegion) return this.cachedRegion;
    const headers = this.authHeader(creds);

    // 1. Gold-standard LCU shard endpoint on Tencent CN & Riot clients (e.g. HN1, TJ100, NJ100, BGP2, KR, NA1)
    try {
      const env = await localHttpsGetJson<{ environment?: string; serverName?: string }>(
        `https://127.0.0.1:${creds.port}/riotclient/v1/crash-reporting/environment`,
        headers,
        1800,
      );
      const resolved = this.setDetectedRegion(env?.environment || env?.serverName);
      if (resolved) return resolved;
    } catch {
      // Fallback below.
    }

    // 2. Chat identity endpoint often includes platformId or pid "...@hn1.pvp.net"
    try {
      const me = await localHttpsGetJson<{ platformId?: string; pid?: string }>(
        `https://127.0.0.1:${creds.port}/lol-chat/v1/me`,
        headers,
        1800,
      );
      let candidate = me?.platformId;
      if (!candidate && typeof me?.pid === 'string') {
        const m = me.pid.match(/@([a-z0-9_]+)\.pvp\.net/i);
        if (m?.[1]) candidate = m[1];
      }
      const resolved = this.setDetectedRegion(candidate);
      if (resolved) return resolved;
    } catch {
      // Fallback below.
    }

    // 3. Riot region-locale (works well on global Riot servers; CN may return generic "TENCENT" which is ignored)
    try {
      const rl = await localHttpsGetJson<{ webRegion?: string; region?: string }>(
        `https://127.0.0.1:${creds.port}/riotclient/region-locale`,
        headers,
        1800,
      );
      const resolved = this.setDetectedRegion(rl?.webRegion || rl?.region);
      if (resolved) return resolved;
    } catch {
      // Fallback to match history platformId later.
    }

    return this.cachedRegion;
  }

  start(): void {
    this.stopped = false;
    void this.tick(true);
    this.discoverTimer = setInterval(() => {
      void this.tick(false);
    }, 6000);
  }

  forceRefresh(): void {
    if (this.stopped) return;
    this.lastProcessQueryAt = 0;
    void this.tick(true);
  }

  async tryQuickReconnect(timeoutMs = 2000): Promise<boolean> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.credentials) {
      return true;
    }
    if (this.stopped) return false;
    this.lastProcessQueryAt = 0;
    await this.tick(true);
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.credentials) {
      return true;
    }
    if (!this.credentials) return false;
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.off('update', onUpdate);
          resolve(Boolean(this.ws && this.ws.readyState === WebSocket.OPEN));
        }
      }, timeoutMs);
      const onUpdate = (snap: LcuSnapshot) => {
        if (!settled && snap.connected) {
          settled = true;
          clearTimeout(timer);
          this.off('update', onUpdate);
          resolve(true);
        }
      };
      this.on('update', onUpdate);
    });
  }

  setPaused(paused: boolean): void {
    const wasPaused = this.paused;
    this.paused = paused;
    if (wasPaused && !paused && !this.stopped) {
      void this.tick(true);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.discoverTimer) clearInterval(this.discoverTimer);
    this.discoverTimer = null;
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

  private async tick(forceProcessQuery: boolean): Promise<void> {
    if (this.stopped || this.paused || this.ticking) return;
    this.ticking = true;
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.credentials) {
        await this.syncFromRest(this.credentials);
        return;
      }

      const creds = await this.discoverCredentials(forceProcessQuery);
      if (!creds) {
        if (this.lastSnapshot.connected) {
          this.emitSnapshot({
            connected: false,
            gameflowPhase: null,
            queueId: null,
            currentChampionId: null,
            benchChampionIds: [],
            allyChampionIds: [],
            equippedSpellIds: [],
          });
        }
        return;
      }

      this.connectWs(creds);
    } finally {
      this.ticking = false;
    }
  }

  private async discoverCredentials(forceProcessQuery: boolean): Promise<LcuCredentials | null> {
    if (process.platform === 'win32') {
      // 1) Fast zero-spawn check: previously discovered lockfile + common paths + Riot metadata yaml
      const quickCreds = await this.scanWindowsLockfiles();
      if (quickCreds) return quickCreds;

      // 2) Rate-limit PowerShell process queries (every 12s, or immediately on forceRefresh)
      const now = Date.now();
      if (!forceProcessQuery && now - this.lastProcessQueryAt < 12000) {
        return null;
      }
      this.lastProcessQueryAt = now;

      // 3) Query both CommandLine AND ExecutablePath via PowerShell 5.1 (8s timeout, windowsHide)
      const procResult = await this.queryWindowsLeagueProcesses();
      if (procResult.credentials) {
        diagLogger.info('LCU', '通过进程命令行获取客户端凭据', {
          exePathsCount: procResult.exePaths.length,
        });
        return procResult.credentials;
      }

      if (procResult.exePaths.length > 0) {
        const extraLockfiles: string[] = [];
        for (const exe of procResult.exePaths) {
          for (const lf of lockfileCandidatesFromExe(exe)) {
            this.discoveredLockfiles.add(lf);
            extraLockfiles.push(lf);
          }
        }
        const fromExe = await this.scanLockfiles(extraLockfiles);
        if (fromExe) {
          diagLogger.info('LCU', '通过进程路径推导出 lockfile 成功连接');
          return fromExe;
        }
      }

      if (procResult.foundProcess) {
        if (!this.warnedAdminHint) {
          this.warnedAdminHint = true;
          diagLogger.warn('LCU', '发现联盟客户端进程但权限隔离无法读取命令行与 lockfile（疑因 WeGame 管理员启动）', {
            exePathsCount: procResult.exePaths.length,
          });
          console.warn(
            '[LCU] 检测到英雄联盟客户端正在运行，但无法读取命令行参数或 lockfile（通常因 WeGame 以管理员权限启动）。' +
              '请右键“以管理员身份运行” HexWing；进入游戏对局后 Live Client API (2999 端口) 仍可无需管理员权限自动识别英雄。',
          );
        }
        if (!this.lastSnapshot.connected && this.lastSnapshot.hint !== 'admin-needed') {
          this.emitSnapshot({
            ...this.lastSnapshot,
            hint: '检测到国服客户端但被权限隔离（选人阶段需管理员运行 HexWing；进入对局后自动切 Live API）',
          });
        }
      }
      return null;
    }

    try {
      const { stdout } = await execFileAsync('ps', ['-A', '-o', 'args'], { timeout: 3000 });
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

  private async queryWindowsLeagueProcesses(): Promise<{
    credentials: LcuCredentials | null;
    exePaths: string[];
    foundProcess: boolean;
  }> {
    const ps = resolveWindowsPowerShell5();
    const exePaths: string[] = [];
    let foundProcess = false;

    const cimScript =
      "$ErrorActionPreference='SilentlyContinue'; " +
      "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe' OR Name='LeagueClient.exe'\" | " +
      'Select-Object CommandLine,ExecutablePath | ConvertTo-Json -Compress';

    try {
      const { stdout } = await execFileAsync(
        ps,
        ['-NoProfile', '-NonInteractive', '-Command', cimScript],
        { timeout: 8000, maxBuffer: 256 * 1024, windowsHide: true },
      );
      const trimmed = stdout.trim();
      if (trimmed) {
        const parsed = JSON.parse(trimmed) as
          | { CommandLine?: string | null; ExecutablePath?: string | null }
          | Array<{ CommandLine?: string | null; ExecutablePath?: string | null }>;
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          if (!item) continue;
          foundProcess = true;
          if (typeof item.CommandLine === 'string') {
            const creds = parseLcuCommandLine(item.CommandLine);
            if (creds) return { credentials: creds, exePaths, foundProcess: true };
          }
          if (typeof item.ExecutablePath === 'string' && item.ExecutablePath.trim()) {
            exePaths.push(item.ExecutablePath.trim());
          }
        }
      }
    } catch (err) {
      diagLogger.warn('LCU', 'PowerShell Get-CimInstance 查询客户端失败', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (!foundProcess || exePaths.length === 0) {
      const gpScript =
        "$ErrorActionPreference='SilentlyContinue'; " +
        '@(Get-Process -Name LeagueClientUx,LeagueClient) | Select-Object -ExpandProperty Path';
      try {
        const { stdout } = await execFileAsync(
          ps,
          ['-NoProfile', '-NonInteractive', '-Command', gpScript],
          { timeout: 5000, maxBuffer: 128 * 1024, windowsHide: true },
        );
        for (const line of stdout.split(/\r?\n/)) {
          const p = line.trim();
          if (p) {
            foundProcess = true;
            exePaths.push(p);
          }
        }
      } catch (err) {
        diagLogger.warn('LCU', 'PowerShell Get-Process 查询客户端失败', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { credentials: null, exePaths, foundProcess };
  }

  private async scanWindowsLockfiles(): Promise<LcuCredentials | null> {
    const candidates = [...this.discoveredLockfiles, ...WINDOWS_LOCKFILE_CANDIDATES];
    try {
      const yaml = await readFile(
        'C:\\ProgramData\\Riot Games\\Metadata\\league_of_legends.live\\league_of_legends.live.product_settings.yaml',
        'utf8',
      );
      const match = yaml.match(/product_install_full_path:\s*"?([^"\r\n]+)"?/);
      if (match?.[1]) {
        const lf = path.win32.join(match[1].trim(), 'lockfile');
        candidates.unshift(lf);
      }
    } catch {
      // Riot metadata file may not exist on CN WeGame installs.
    }
    return this.scanLockfiles(candidates);
  }

  private async scanLockfiles(candidates: string[]): Promise<LcuCredentials | null> {
    const seen = new Set<string>();
    const paths = [process.env.LOL_LOCKFILE_PATH, ...candidates].filter((p): p is string => {
      if (!p || !p.trim()) return false;
      const key = p.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    for (const filePath of paths) {
      try {
        const content = await readFile(filePath, 'utf8');
        const parsed = parseLockfile(content);
        if (parsed) {
          this.discoveredLockfiles.add(filePath);
          return parsed;
        }
      } catch {
        // Ignore missing/unreadable paths.
      }
    }
    return null;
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
      diagLogger.info('LCU', `已连接客户端 WebSocket (127.0.0.1:${creds.port})`);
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
          if (phase === 'ChampSelect') {
            void this.syncFromRest(creds);
          } else if (phase === 'InProgress' || phase === 'GameStart' || phase === 'Reconnect') {
            this.emitSnapshot({
              ...this.lastSnapshot,
              connected: true,
              gameflowPhase: phase,
              benchChampionIds: [],
              equippedSpellIds: [],
              hint: undefined,
            });
            if (!this.lastSnapshot.currentChampionId) {
              void this.syncFromRest(creds);
            }
          } else {
            this.emitSnapshot({
              ...this.lastSnapshot,
              connected: true,
              gameflowPhase: phase,
              currentChampionId: null,
              benchChampionIds: [],
              allyChampionIds: [],
              equippedSpellIds: [],
              hint: undefined,
            });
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
      diagLogger.info('LCU', '客户端 WebSocket 已断开');
      this.ws = null;
      this.credentials = null;
      this.cachedRegion = null;
      this.emitSnapshot({
        connected: false,
        platformId: null,
        regionName: null,
        gameflowPhase: null,
        queueId: null,
        currentChampionId: null,
        benchChampionIds: [],
        allyChampionIds: [],
        equippedSpellIds: [],
      });
    });

    ws.on('error', () => {
      // Handled by close/reconnect loop.
    });
  }

  private async resolveInGameChampionFromLcu(
    creds: LcuCredentials,
    flowSession: GameflowSession | null,
  ): Promise<number | null> {
    if (this.lastSnapshot.currentChampionId) {
      return this.lastSnapshot.currentChampionId;
    }
    const headers = this.authHeader(creds);
    try {
      const champId = await localHttpsGetJson<number>(
        `https://127.0.0.1:${creds.port}/lol-champ-select/v1/current-champion`,
        headers,
        1500,
      );
      if (typeof champId === 'number' && Number.isFinite(champId) && champId > 0) {
        return champId;
      }
    } catch {
      // Not available once champ select session closes.
    }

    const selections = flowSession?.gameData?.playerChampionSelections;
    if (Array.isArray(selections) && selections.length > 0) {
      try {
        const me = await localHttpsGetJson<CurrentSummoner>(
          `https://127.0.0.1:${creds.port}/lol-summoner/v1/current-summoner`,
          headers,
          1500,
        );
        const match = selections.find(
          (s) =>
            (me.puuid && s.puuid && s.puuid === me.puuid) ||
            (me.summonerId && s.summonerId && s.summonerId === me.summonerId) ||
            (me.internalName &&
              s.summonerInternalName &&
              s.summonerInternalName.toLowerCase() === me.internalName.toLowerCase()),
        );
        if (match?.championId && match.championId > 0) {
          return match.championId;
        }
      } catch {
        // Ignore summoner lookup failure.
      }
    }
    return null;
  }

  private async syncFromRest(creds: LcuCredentials): Promise<void> {
    const headers = this.authHeader(creds);
    try {
      const [phase, region] = await Promise.all([
        localHttpsGetJson<string>(
          `https://127.0.0.1:${creds.port}/lol-gameflow/v1/gameflow-phase`,
          headers,
          2000,
        ),
        this.detectRegionFromLcu(creds),
      ]);

      let flowSession: GameflowSession | null = null;
      let queueId: number | null = this.lastSnapshot.queueId;
      try {
        flowSession = await localHttpsGetJson<GameflowSession>(
          `https://127.0.0.1:${creds.port}/lol-gameflow/v1/session`,
          headers,
          2000,
        );
        queueId = flowSession?.gameData?.queue?.id ?? null;
      } catch {
        // Optional when in Lobby/None.
      }

      if (phase === 'ChampSelect') {
        const session = await localHttpsGetJson<ChampSelectSession>(
          `https://127.0.0.1:${creds.port}/lol-champ-select/v1/session`,
          headers,
          2000,
        );
        this.applyChampSelectSession(session, queueId);
      } else if (phase === 'InProgress' || phase === 'GameStart' || phase === 'Reconnect') {
        const champId = await this.resolveInGameChampionFromLcu(creds, flowSession);
        const rosterMembers = await this.extractGameflowRoster(creds, flowSession);
        this.emitSnapshot({
          connected: true,
          platformId: region?.platformId ?? this.cachedRegion?.platformId ?? null,
          regionName: region?.regionName ?? this.cachedRegion?.regionName ?? null,
          gameflowPhase: phase,
          queueId,
          currentChampionId: champId,
          benchChampionIds: [],
          allyChampionIds: this.lastSnapshot.allyChampionIds,
          rosterMembers,
          equippedSpellIds: [],
          hint: undefined,
        });
      } else {
        this.emitSnapshot({
          connected: true,
          platformId: region?.platformId ?? this.cachedRegion?.platformId ?? null,
          regionName: region?.regionName ?? this.cachedRegion?.regionName ?? null,
          gameflowPhase: phase,
          queueId,
          currentChampionId: null,
          benchChampionIds: [],
          allyChampionIds: [],
          equippedSpellIds: [],
          hint: undefined,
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

    const myTeamSlots: ChampSelectTeamSlot[] = [...myTeam]
      .sort((a, b) => (a.cellId ?? 0) - (b.cellId ?? 0))
      .map((p, idx) => {
        const resolvedChamp =
          p.championId && p.championId > 0 ? p.championId : (p.championPickIntent ?? 0);
        return {
          cellId: typeof p.cellId === 'number' ? p.cellId : idx,
          championId: Number.isFinite(resolvedChamp) && resolvedChamp > 0 ? resolvedChamp : 0,
          isLocal: p.cellId === localCell,
        };
      })
      .filter((slot) => slot.championId > 0);

    const rosterMembers: LcuRosterMember[] = [...myTeam]
      .sort((a, b) => (a.cellId ?? 0) - (b.cellId ?? 0))
      .map((p) => {
        const resolvedChamp =
          p.championId && p.championId > 0 ? p.championId : (p.championPickIntent ?? 0);
        const gName = p.gameName?.trim();
        const tLine = p.tagLine?.trim();
        const summonerName =
          (gName ? (tLine ? `${gName}#${tLine}` : gName) : p.summonerName?.trim()) || undefined;
        return {
          teamId: 100 as const,
          isLocal: p.cellId === localCell,
          puuid: p.puuid || undefined,
          summonerId: p.summonerId || undefined,
          summonerName,
          championId: Number.isFinite(resolvedChamp) && resolvedChamp > 0 ? resolvedChamp : 0,
          spell1Id: p.spell1Id,
          spell2Id: p.spell2Id,
        };
      })
      .filter((m) => m.championId > 0 || Boolean(m.puuid));

    const equippedSpellIds = [me?.spell1Id, me?.spell2Id]
      .filter((id): id is number => typeof id === 'number' && Number.isFinite(id) && id > 0 && id < 1000);

    this.emitSnapshot({
      connected: true,
      platformId: this.cachedRegion?.platformId ?? null,
      regionName: this.cachedRegion?.regionName ?? null,
      gameflowPhase: 'ChampSelect',
      queueId,
      currentChampionId,
      benchChampionIds,
      allyChampionIds,
      myTeamSlots,
      rosterMembers,
      equippedSpellIds,
      hint: undefined,
    });
  }

  private async extractGameflowRoster(
    creds: LcuCredentials,
    flowSession: GameflowSession | null,
  ): Promise<LcuRosterMember[]> {
    const t1 = Array.isArray(flowSession?.gameData?.teamOne) ? flowSession!.gameData!.teamOne! : [];
    const t2 = Array.isArray(flowSession?.gameData?.teamTwo) ? flowSession!.gameData!.teamTwo! : [];
    if (t1.length === 0 && t2.length === 0) return [];

    let myPuuid = '';
    let mySummonerId = 0;
    try {
      const me = await localHttpsGetJson<CurrentSummoner>(
        `https://127.0.0.1:${creds.port}/lol-summoner/v1/current-summoner`,
        this.authHeader(creds),
        1800,
      );
      myPuuid = me?.puuid || '';
      mySummonerId = me?.summonerId || 0;
    } catch {
      // Optional
    }

    const selByPuuid = new Map<string, { championId: number; spell1Id?: number; spell2Id?: number }>();
    for (const sel of flowSession?.gameData?.playerChampionSelections ?? []) {
      if (sel.puuid && sel.championId) {
        selByPuuid.set(sel.puuid, {
          championId: sel.championId,
          spell1Id: sel.spell1Id,
          spell2Id: sel.spell2Id,
        });
      }
    }

    const mapSide = (entries: GameflowTeamEntry[], teamId: 100 | 200): LcuRosterMember[] =>
      entries
        .map((e) => {
          const sel = e.puuid ? selByPuuid.get(e.puuid) : undefined;
          const championId = Number(e.championId || sel?.championId || 0);
          const gName = e.gameName?.trim();
          const tLine = e.tagLine?.trim();
          const summonerName =
            e.riotId?.trim() ||
            (gName ? (tLine ? `${gName}#${tLine}` : gName) : e.summonerName?.trim()) ||
            undefined;
          const isLocal = Boolean(
            (myPuuid && e.puuid && e.puuid === myPuuid) ||
              (mySummonerId && e.summonerId && e.summonerId === mySummonerId),
          );
          return {
            teamId,
            isLocal,
            puuid: e.puuid || undefined,
            summonerId: e.summonerId || undefined,
            summonerName,
            championId,
            spell1Id: e.spell1Id ?? sel?.spell1Id,
            spell2Id: e.spell2Id ?? sel?.spell2Id,
          };
        })
        .filter((m) => m.championId > 0 || Boolean(m.puuid) || Boolean(m.summonerName));

    return [...mapSide(t1, 100), ...mapSide(t2, 200)];
  }

  private async fetchPagedMatchHistory(
    creds: LcuCredentials,
    pathPrefix: string,
    headers: Record<string, string>,
  ): Promise<RawLcuMatch[]> {
    const extractGames = (payload: unknown): RawLcuMatch[] => {
      if (!payload) return [];
      if (Array.isArray(payload)) return payload as RawLcuMatch[];
      const obj = payload as { games?: { games?: RawLcuMatch[] } | RawLcuMatch[] };
      if (Array.isArray(obj.games)) return obj.games;
      if (obj.games && Array.isArray(obj.games.games)) return obj.games.games;
      return [];
    };

    const page1Payload = await localHttpsGetJson<unknown>(
      `https://127.0.0.1:${creds.port}${pathPrefix}?begIndex=0&endIndex=19`,
      headers,
      4500,
    );
    const page1 = extractGames(page1Payload);
    const hexCount = page1.filter((g) => isHextechAramGame(g.queueId, g.gameMode)).length;

    // If player recently played other modes (Ranked/Normal/Arena/URF), pull a second page (20..39)
    // so we still capture a rich sample of pure Hextech ARAM games!
    if (page1.length >= 18 && hexCount < 15) {
      try {
        const page2Payload = await localHttpsGetJson<unknown>(
          `https://127.0.0.1:${creds.port}${pathPrefix}?begIndex=20&endIndex=39`,
          headers,
          4500,
        );
        const page2 = extractGames(page2Payload);
        const seen = new Set(page1.map((g) => Number(g.gameId) || 0).filter((id) => id > 0));
        for (const g of page2) {
          const gid = Number(g.gameId) || 0;
          if (gid > 0 && seen.has(gid)) continue;
          if (gid > 0) seen.add(gid);
          page1.push(g);
        }
      } catch {
        // Page 2 is best-effort.
      }
    }
    return page1;
  }

  async fetchSummonerAndMatches(): Promise<{
    summoner: RawLcuSummoner;
    matches: RawLcuMatch[];
    ranked: RawLcuRankedStats | null;
  } | null> {
    const creds = this.credentials;
    if (!creds) return null;
    const headers = this.authHeader(creds);
    try {
      const [summoner, ranked, detectedRegion] = await Promise.all([
        localHttpsGetJson<RawLcuSummoner>(
          `https://127.0.0.1:${creds.port}/lol-summoner/v1/current-summoner`,
          headers,
          3000,
        ),
        localHttpsGetJson<RawLcuRankedStats>(
          `https://127.0.0.1:${creds.port}/lol-ranked/v1/current-ranked-stats`,
          headers,
          3000,
        ).catch(() => null),
        this.detectRegionFromLcu(creds),
      ]);
      if (!summoner) return null;

      let matches: RawLcuMatch[] = [];
      try {
        matches = await this.fetchPagedMatchHistory(
          creds,
          '/lol-match-history/v1/products/lol/current-summoner/matches',
          headers,
        );
      } catch {
        // Fallback to puuid endpoint below.
      }

      if (matches.length === 0 && summoner.puuid) {
        try {
          matches = await this.fetchPagedMatchHistory(
            creds,
            `/lol-match-history/v1/products/lol/${encodeURIComponent(summoner.puuid)}/matches`,
            headers,
          );
        } catch {
          // Ignore if match history service is temporarily unavailable.
        }
      }

      const matchPlat = matches.find((m) => m.platformId)?.platformId;
      const finalRegion = detectedRegion ?? (matchPlat ? this.setDetectedRegion(matchPlat) : null);
      const enrichedSummoner: RawLcuSummoner = {
        ...summoner,
        platformId: summoner.platformId || finalRegion?.platformId || matchPlat,
      };

      return { summoner: enrichedSummoner, matches, ranked };
    } catch {
      return null;
    }
  }

  private rankedByPuuidCache = new Map<string, { fetchedAt: number; data: RawLcuRankedStats | null }>();
  private matchesBriefCache = new Map<string, { fetchedAt: number; data: RawLcuMatch[] }>();

  async fetchRecentMatchesBriefByPuuid(puuid: string): Promise<RawLcuMatch[]> {
    const creds = this.credentials;
    if (!creds || !puuid) return [];
    const cached = this.matchesBriefCache.get(puuid);
    if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) {
      return cached.data;
    }
    const headers = this.authHeader(creds);
    try {
      const payload = await localHttpsGetJson<unknown>(
        `https://127.0.0.1:${creds.port}/lol-match-history/v1/products/lol/${encodeURIComponent(puuid)}/matches?begIndex=0&endIndex=19`,
        headers,
        3500,
      );
      let games: RawLcuMatch[] = [];
      if (Array.isArray(payload)) {
        games = payload as RawLcuMatch[];
      } else if (payload && typeof payload === 'object') {
        const obj = payload as { games?: { games?: RawLcuMatch[] } | RawLcuMatch[] };
        if (Array.isArray(obj.games)) games = obj.games;
        else if (obj.games && Array.isArray(obj.games.games)) games = obj.games.games;
      }
      this.matchesBriefCache.set(puuid, { fetchedAt: Date.now(), data: games });
      return games;
    } catch {
      this.matchesBriefCache.set(puuid, { fetchedAt: Date.now(), data: [] });
      return [];
    }
  }

  async fetchRankedStatsByPuuid(puuid: string): Promise<RawLcuRankedStats | null> {
    const creds = this.credentials;
    if (!creds || !puuid) return null;
    const cached = this.rankedByPuuidCache.get(puuid);
    if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) {
      return cached.data;
    }
    const headers = this.authHeader(creds);
    try {
      const data = await localHttpsGetJson<RawLcuRankedStats>(
        `https://127.0.0.1:${creds.port}/lol-ranked/v1/stats/${encodeURIComponent(puuid)}`,
        headers,
        2500,
      );
      this.rankedByPuuidCache.set(puuid, { fetchedAt: Date.now(), data });
      return data;
    } catch {
      this.rankedByPuuidCache.set(puuid, { fetchedAt: Date.now(), data: null });
      return null;
    }
  }

  async lookupSummoner(query: string): Promise<RawLcuSummoner | null> {
    const creds = this.credentials;
    const clean = query.trim();
    if (!creds || !clean) return null;
    const headers = this.authHeader(creds);

    // Support Riot ID "gameName#tagLine"
    const hashIdx = clean.indexOf('#');
    if (hashIdx > 0 && hashIdx < clean.length - 1) {
      const gameName = clean.slice(0, hashIdx).trim();
      const tagLine = clean.slice(hashIdx + 1).trim();
      try {
        const res = await localHttpsGetJson<RawLcuSummoner>(
          `https://127.0.0.1:${creds.port}/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(gameName)}&tagLine=${encodeURIComponent(tagLine)}`,
          headers,
          3500,
        );
        if (res && (res.puuid || res.summonerId)) {
          return {
            ...res,
            gameName: res.gameName?.trim() || gameName,
            tagLine: res.tagLine?.trim() || tagLine,
            displayName: res.displayName?.trim() || `${gameName}#${tagLine}`,
          };
        }
      } catch {
        // Fallback below.
      }
    }

    try {
      const res = await localHttpsGetJson<RawLcuSummoner>(
        `https://127.0.0.1:${creds.port}/lol-summoner/v1/summoners?name=${encodeURIComponent(clean)}`,
        headers,
        3500,
      );
      if (res && (res.puuid || res.summonerId)) {
        return {
          ...res,
          gameName: res.gameName?.trim() || clean,
          displayName: res.displayName?.trim() || clean,
        };
      }
    } catch {
      // Fallback below.
    }

    return null;
  }

  async fetchSummonerByPuuid(puuid: string): Promise<RawLcuSummoner | null> {
    const creds = this.credentials;
    if (!creds || !puuid) return null;
    const headers = this.authHeader(creds);
    try {
      const res = await localHttpsGetJson<RawLcuSummoner>(
        `https://127.0.0.1:${creds.port}/lol-summoner/v2/summoners/puuid/${encodeURIComponent(puuid)}`,
        headers,
        3500,
      );
      return res && (res.puuid || res.summonerId) ? res : null;
    } catch {
      return null;
    }
  }

  async fetchMatchesAndRankedForSummoner(summoner: RawLcuSummoner): Promise<{
    summoner: RawLcuSummoner;
    matches: RawLcuMatch[];
    ranked: RawLcuRankedStats | null;
  } | null> {
    const creds = this.credentials;
    if (!creds || !summoner.puuid) return null;
    const headers = this.authHeader(creds);

    const [matches, ranked, detectedRegion] = await Promise.all([
      this.fetchPagedMatchHistory(
        creds,
        `/lol-match-history/v1/products/lol/${encodeURIComponent(summoner.puuid)}/matches`,
        headers,
      ).catch(() => [] as RawLcuMatch[]),
      this.fetchRankedStatsByPuuid(summoner.puuid),
      this.detectRegionFromLcu(creds),
    ]);

    const matchPlat = matches.find((m) => m.platformId)?.platformId;
    const finalRegion = detectedRegion ?? (matchPlat ? this.setDetectedRegion(matchPlat) : null);

    return {
      summoner: {
        ...summoner,
        platformId: summoner.platformId || finalRegion?.platformId || matchPlat,
      },
      matches,
      ranked,
    };
  }

  async fetchMatchDetail(gameId: number): Promise<RawLcuMatch | null> {
    const creds = this.credentials;
    if (!creds || !Number.isFinite(gameId) || gameId <= 0) return null;
    const headers = this.authHeader(creds);
    try {
      return await localHttpsGetJson<RawLcuMatch>(
        `https://127.0.0.1:${creds.port}/lol-match-history/v1/games/${Math.floor(gameId)}`,
        headers,
        4500,
      );
    } catch {
      return null;
    }
  }

  async fetchCherryAugments(): Promise<RawCherryAugment[] | null> {
    const creds = this.credentials;
    if (!creds) return null;
    const headers = this.authHeader(creds);
    try {
      const data = await localHttpsGetJson<RawCherryAugment[]>(
        `https://127.0.0.1:${creds.port}/lol-game-data/assets/v1/cherry-augments.json`,
        headers,
        3500,
      );
      return Array.isArray(data) && data.length > 0 ? data : null;
    } catch {
      return null;
    }
  }

  async fetchGameDataAsset(assetPath: string): Promise<{ buf: Buffer; contentType: string } | null> {
    const creds = this.credentials;
    if (!creds || !assetPath) return null;
    const clean = assetPath.trim();
    if (!clean.startsWith('/lol-game-data/assets/') || clean.includes('..')) {
      return null;
    }
    const headers = this.authHeader(creds);
    try {
      return await localHttpsGetBuffer(
        `https://127.0.0.1:${creds.port}${clean}`,
        headers,
        2500,
      );
    } catch {
      return null;
    }
  }
}
