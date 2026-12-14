import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { LocalDataStatus, LocalDataSyncStage } from '../shared/types.js';
import { formatFetchError } from './aramhexFetch.js';
import type { ChampionRegistry } from './champions.js';
import type { CCHappyStore } from './cchappy.js';
import type { DDragonMetaStore } from './ddragonMeta.js';
import type { HexDataStore } from './hexData.js';
import { diagLogger } from './logger.js';
import type { OpggBuildStore } from './opgg.js';

export interface LocalDataManagerExtras {
  opggStore?: OpggBuildStore;
  ddragonMeta?: DDragonMetaStore;
  getLastPatchCheckAt?: () => number | null;
  autoRefreshIntervalMin?: number;
}

interface PersistedLocalDataConfig {
  offlineMode: boolean;
  lastFullSyncAt: number | null;
}

async function computeDirSizeBytes(dirPath: string): Promise<number> {
  let total = 0;
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += await computeDirSizeBytes(full);
      } else if (entry.isFile()) {
        try {
          const s = await stat(full);
          total += s.size;
        } catch {
          // Ignore transient file race.
        }
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export class LocalDataManager {
  private readonly dataDir: string;
  private readonly cacheDir: string;
  private readonly configPath: string;
  private offlineMode = false;
  private lastFullSyncAt: number | null = null;
  private syncing = false;
  private cancelRequested = false;
  private syncStage: LocalDataSyncStage = 'idle';
  private syncDone = 0;
  private syncTotal = 0;
  private syncFailedCount = 0;
  private syncError?: string;
  private syncWarning?: string;
  private listeners = new Set<(status: LocalDataStatus) => void>();

  constructor(
    private readonly registry: ChampionRegistry,
    private readonly hexDataStore: HexDataStore,
    private readonly cchappyStore: CCHappyStore,
    dataDir?: string,
    private readonly extras: LocalDataManagerExtras = {},
  ) {
    this.dataDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(this.dataDir, 'cache');
    this.configPath = path.join(this.dataDir, 'local-data-config.json');
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getCacheDir(): string {
    return this.cacheDir;
  }

  isOfflineMode(): boolean {
    return this.offlineMode;
  }

  async init(): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true });
    try {
      const raw = await readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedLocalDataConfig>;
      this.offlineMode = Boolean(parsed.offlineMode);
      this.lastFullSyncAt =
        typeof parsed.lastFullSyncAt === 'number' && Number.isFinite(parsed.lastFullSyncAt)
          ? parsed.lastFullSyncAt
          : null;
    } catch {
      this.offlineMode = false;
      this.lastFullSyncAt = null;
    }
    this.applyOfflineModeToStores();
  }

  private applyOfflineModeToStores(): void {
    this.registry.setOfflineMode(this.offlineMode);
    this.hexDataStore.setOfflineMode(this.offlineMode);
    this.cchappyStore.setOfflineMode(this.offlineMode);
    this.extras.opggStore?.setOfflineMode(this.offlineMode);
    this.extras.ddragonMeta?.setOfflineMode(this.offlineMode);
  }

  private async persistConfig(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    const payload: PersistedLocalDataConfig = {
      offlineMode: this.offlineMode,
      lastFullSyncAt: this.lastFullSyncAt,
    };
    await writeFile(this.configPath, JSON.stringify(payload, null, 2), 'utf8');
  }

  subscribe(listener: (status: LocalDataStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async notify(): Promise<LocalDataStatus> {
    const status = await this.getStatus();
    for (const listener of this.listeners) {
      listener(status);
    }
    return status;
  }

  async setOfflineMode(enabled: boolean): Promise<LocalDataStatus> {
    this.offlineMode = Boolean(enabled);
    this.applyOfflineModeToStores();
    await this.persistConfig();
    diagLogger.info('LocalData', this.offlineMode ? '已开启纯本地离线模式' : '已切换为在线优先+本地缓存模式');
    return this.notify();
  }

  async getStatus(): Promise<LocalDataStatus> {
    const [cchappyCachedCount, opggCachedCount, totalSizeBytes] = await Promise.all([
      this.cchappyStore.getCachedCount(),
      this.extras.opggStore ? this.extras.opggStore.getCachedCount() : Promise.resolve(0),
      computeDirSizeBytes(this.cacheDir),
    ]);
    return {
      offlineMode: this.offlineMode,
      dataDir: this.dataDir,
      logDir: path.join(this.dataDir, 'logs'),
      championsCount: this.registry.getAll().length,
      ddragonVersion: this.registry.getVersion(),
      winRatePatch: this.registry.getWinRatePatch(),
      aramhexPatch: this.hexDataStore.getPatch(),
      aramhexSnapshotAt: this.hexDataStore.getSnapshotAt() || undefined,
      aramhexMatches: this.hexDataStore.getTotalMatches() || undefined,
      aramhexAugmentCount: this.hexDataStore.getAugmentCount(),
      fatedWeaponHeroCount: this.hexDataStore.getFatedWeaponHeroCount(),
      cchappyCachedCount,
      cchappyTotalCount: this.registry.getAll().length,
      opggCachedCount,
      opggPatch: this.extras.opggStore?.getLatestPatch() || undefined,
      lastPatchCheckAt: this.extras.getLastPatchCheckAt?.() ?? null,
      autoRefreshIntervalMin: this.extras.autoRefreshIntervalMin ?? 30,
      totalSizeBytes,
      lastFullSyncAt: this.lastFullSyncAt,
      syncing: this.syncing,
      syncStage: this.syncStage,
      syncDone: this.syncDone,
      syncTotal: this.syncTotal,
      syncFailedCount: this.syncFailedCount,
      syncError: this.syncError,
      syncWarning: this.syncWarning,
    };
  }

  async broadcastStatus(): Promise<LocalDataStatus> {
    return this.notify();
  }

  cancelSync(): void {
    if (this.syncing) {
      this.cancelRequested = true;
    }
  }

  async startFullSync(onChampionsUpdated?: () => void): Promise<LocalDataStatus> {
    if (this.syncing) {
      return this.getStatus();
    }
    this.syncing = true;
    this.cancelRequested = false;
    this.syncStage = 'champions';
    this.syncDone = 0;
    this.syncTotal = 0;
    this.syncFailedCount = 0;
    this.syncError = undefined;
    this.syncWarning = undefined;
    const status = await this.notify();

    void this.runSyncInternal(onChampionsUpdated);
    return status;
  }

  private async runSyncInternal(onChampionsUpdated?: () => void): Promise<void> {
    const warnings: string[] = [];
    try {
      diagLogger.info('LocalData', '开始全量数据本地化同步');
      this.syncStage = 'champions';
      await this.notify();

      await Promise.all([
        this.registry.refreshChampions().catch((err) => {
          const msg = formatFetchError(err);
          warnings.push(`英雄列表未更新（继续使用本地）`);
          diagLogger.warn('LocalData', '同步 Data Dragon 英雄列表失败，保留本地列表', { error: msg });
        }),
        this.registry.refreshWinRates().catch((err) => {
          const msg = formatFetchError(err);
          warnings.push(`胜率榜未更新（继续使用本地）`);
          diagLogger.warn('LocalData', '同步胜率榜失败，保留本地数据', { error: msg });
        }),
      ]);
      if (this.extras.ddragonMeta) {
        await this.extras.ddragonMeta.refreshItems(this.registry.getVersion()).catch((err) => {
          diagLogger.warn('LocalData', '同步 DDragon 装备词条库失败', { error: formatFetchError(err) });
        });
      }
      const activePatch = this.registry.getWinRatePatch() || this.registry.getVersion();
      this.cchappyStore.setExpectedPatch(activePatch);
      this.extras.opggStore?.setExpectedPatch(activePatch);
      onChampionsUpdated?.();

      if (this.cancelRequested) {
        this.syncStage = 'idle';
        this.syncing = false;
        await this.notify();
        return;
      }

      this.syncStage = 'aramhex';
      await this.notify();
      try {
        await this.hexDataStore.refresh();
      } catch (err) {
        const msg = formatFetchError(err);
        warnings.push(`AramHex 数据未更新（继续使用本地缓存）`);
        diagLogger.warn('LocalData', '同步 AramHex 海克斯与命定武器数据失败，继续同步 CCHappy', {
          error: msg,
        });
      }

      if (this.cancelRequested) {
        this.syncStage = 'idle';
        this.syncing = false;
        await this.notify();
        return;
      }

      const allChampions = this.registry.getAll();
      this.syncStage = 'cchappy';
      this.syncDone = 0;
      this.syncTotal = allChampions.length;
      this.syncFailedCount = 0;
      await this.notify();

      const concurrency = 6;
      let cursor = 0;
      let lastNotifyAt = Date.now();

      const worker = async () => {
        while (cursor < allChampions.length && !this.cancelRequested) {
          const idx = cursor++;
          const champ = allChampions[idx];
          if (!champ) break;
          const ok = await this.cchappyStore.syncHero(champ);
          this.syncDone += 1;
          if (!ok) this.syncFailedCount += 1;
          const now = Date.now();
          if (now - lastNotifyAt >= 350 || this.syncDone === this.syncTotal) {
            lastNotifyAt = now;
            await this.notify();
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, allChampions.length) }, () => worker()));

      if (this.cancelRequested) {
        this.syncStage = 'idle';
        this.syncing = false;
        diagLogger.info('LocalData', '用户取消了全量同步', {
          done: this.syncDone,
          total: this.syncTotal,
        });
        await this.notify();
        return;
      }

      if (this.extras.opggStore) {
        this.syncStage = 'opgg';
        this.syncDone = 0;
        this.syncTotal = allChampions.length;
        await this.notify();

        let opCursor = 0;
        let lastOpNotifyAt = Date.now();
        const opWorker = async () => {
          while (opCursor < allChampions.length && !this.cancelRequested) {
            const idx = opCursor++;
            const champ = allChampions[idx];
            if (!champ) break;
            await this.extras.opggStore!.syncHero(champ);
            this.syncDone += 1;
            const now = Date.now();
            if (now - lastOpNotifyAt >= 350 || this.syncDone === this.syncTotal) {
              lastOpNotifyAt = now;
              await this.notify();
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(6, allChampions.length) }, () => opWorker()));
      }

      if (this.cancelRequested) {
        this.syncStage = 'idle';
        this.syncing = false;
        diagLogger.info('LocalData', '用户取消了全量同步', {
          done: this.syncDone,
          total: this.syncTotal,
        });
        await this.notify();
        return;
      }

      this.lastFullSyncAt = Date.now();
      await this.persistConfig();
      this.syncWarning = warnings.length > 0 ? warnings.join('；') : undefined;
      this.syncStage = 'done';
      this.syncing = false;
      diagLogger.info('LocalData', '全量数据本地化同步完成', {
        total: this.syncTotal,
        failed: this.syncFailedCount,
        warning: this.syncWarning,
      });
      await this.notify();
    } catch (err) {
      this.syncStage = 'error';
      this.syncing = false;
      this.syncError = formatFetchError(err);
      diagLogger.error('LocalData', '全量数据本地化同步失败', { error: this.syncError });
      await this.notify();
    }
  }
}
