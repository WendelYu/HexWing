import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ChampionInfo, ChampionsPayload } from '../shared/types.js';
import { toKebabSlug } from '../shared/urlBuilder.js';
import { fetchAramHexJson, fetchJsonWithTimeout } from './aramhexFetch.js';

const DDRAGON_TTL_MS = 12 * 60 * 60 * 1000;
const WINRATES_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedChampionsFile {
  version: string;
  fetchedAt: number;
  champions: ChampionInfo[];
}

interface WinRateEntry {
  win_rate?: number;
  rank?: number;
  games?: number;
  pick_rate?: number;
}

interface CachedWinRatesFile {
  patch: string;
  fetchedAt: number;
  entries: Record<string, WinRateEntry>;
}

interface DDragonChampionRaw {
  key: string;
  id: string;
  name: string;
  title: string;
}

const FALLBACK_VERSION = '16.24.1';
const FALLBACK_SEED: Array<[number, string, string, string]> = [
  [901, 'Smolder', '斯莫德', '炽炎雏龙'],
  [62, 'MonkeyKing', '孙悟空', '齐天大圣'],
  [136, 'AurelionSol', '奥瑞利安·索尔', '铸星龙王'],
  [157, 'Yasuo', '亚索', '疾风剑豪'],
  [777, 'Yone', '永恩', '封魔剑魂'],
  [81, 'Ezreal', '伊泽瑞尔', '探险家'],
  [202, 'Jhin', '烬', '戏命师'],
  [222, 'Jinx', '金克丝', '暴走萝莉'],
  [145, 'Kaisa', '卡莎', '虚空之女'],
  [99, 'Lux', '拉克丝', '光辉女郎'],
  [10, 'Kayle', '凯尔', '正义天使'],
  [236, 'Lucian', '卢锡安', '圣枪游侠'],
  [51, 'Caitlyn', '凯特琳', '皮城女警'],
  [25, 'Morgana', '莫甘娜', '堕落天使'],
  [64, 'LeeSin', '李青', '盲僧'],
  [897, 'KSante', '奎桑提', '纳祖芒荣耀'],
  [22, 'Ashe', '艾希', '寒冰射手'],
  [18, 'Tristana', '崔丝塔娜', '麦林炮手'],
  [103, 'Ahri', '阿狸', '九尾妖狐'],
  [112, 'Viktor', '维克托', '机械先驱'],
];

function buildFallbackChampions(): ChampionInfo[] {
  return FALLBACK_SEED.map(([id, alias, zhName, zhTitle]) => ({
    id,
    alias,
    slug: alias.toLowerCase(),
    kebab: toKebabSlug(alias),
    zhName,
    zhTitle,
    iconUrl: `https://ddragon.leagueoflegends.com/cdn/${FALLBACK_VERSION}/img/champion/${alias}.png`,
  }));
}

export class ChampionRegistry {
  private version = FALLBACK_VERSION;
  private winRatePatch = '';
  private hasWinRateData = false;
  private champions: ChampionInfo[] = buildFallbackChampions();
  private byId = new Map<number, ChampionInfo>();
  private winRateEntries: Record<string, WinRateEntry> = {};

  private readonly cacheDir: string;
  private readonly championsCachePath: string;
  private readonly winRatesCachePath: string;
  private offlineMode = false;
  private updateListeners = new Set<() => void>();

  onUpdated(listener: () => void): () => void {
    this.updateListeners.add(listener);
    return () => {
      this.updateListeners.delete(listener);
    };
  }

  private emitUpdated(): void {
    for (const listener of this.updateListeners) {
      try {
        listener();
      } catch {
        // Ignore listener errors.
      }
    }
  }

  constructor(options?: ChampionInfo[] | { dataDir?: string; initialChampions?: ChampionInfo[] }) {
    const resolvedOptions = Array.isArray(options) ? { initialChampions: options } : options ?? {};
    const dataDir =
      resolvedOptions.dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(dataDir, 'cache');
    this.championsCachePath = path.join(this.cacheDir, 'champions.json');
    this.winRatesCachePath = path.join(this.cacheDir, 'winrates.json');

    if (resolvedOptions.initialChampions) {
      this.champions = resolvedOptions.initialChampions;
    }
    this.rebuildIndex();
  }

  private rebuildIndex(): void {
    this.byId.clear();
    for (const champ of this.champions) {
      const wr = this.winRateEntries[String(champ.id)];
      if (wr) {
        champ.winRate = wr.win_rate;
        champ.rank = wr.rank;
        champ.games = wr.games;
        champ.pickRate = wr.pick_rate;
      }
      this.byId.set(champ.id, champ);
    }
    this.hasWinRateData = Object.keys(this.winRateEntries).length > 0;
  }

  setOfflineMode(enabled: boolean): void {
    this.offlineMode = Boolean(enabled);
  }

  async refreshChampions(): Promise<{ version: string; count: number }> {
    await this.fetchDDragonChampions();
    return { version: this.version, count: this.champions.length };
  }

  async init(): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true });

    let loadedFreshChampions = false;
    let cachedChampions: CachedChampionsFile | null = null;
    try {
      const raw = await readFile(this.championsCachePath, 'utf8');
      cachedChampions = JSON.parse(raw) as CachedChampionsFile;
      if (Array.isArray(cachedChampions.champions) && cachedChampions.champions.length > 0) {
        this.version = cachedChampions.version || FALLBACK_VERSION;
        this.champions = cachedChampions.champions;
        loadedFreshChampions = Date.now() - (cachedChampions.fetchedAt || 0) < DDRAGON_TTL_MS;
      }
    } catch {
      // Cache miss is expected on first launch.
    }

    let loadedFreshWinRates = false;
    try {
      const raw = await readFile(this.winRatesCachePath, 'utf8');
      const cachedWr = JSON.parse(raw) as CachedWinRatesFile;
      if (cachedWr.entries && Object.keys(cachedWr.entries).length > 0) {
        this.winRatePatch = cachedWr.patch || '';
        this.winRateEntries = cachedWr.entries;
        loadedFreshWinRates = Date.now() - (cachedWr.fetchedAt || 0) < WINRATES_TTL_MS;
      }
    } catch {
      // Cache miss is expected on first launch.
    }

    this.rebuildIndex();

    if (!loadedFreshChampions && !this.offlineMode) {
      if (cachedChampions) {
        void this.fetchDDragonChampions().catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[Champions] 后台刷新 Data Dragon 失败（继续使用本地缓存）: ${msg}`);
        });
      } else {
        try {
          await this.fetchDDragonChampions();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[Champions] 拉取 Data Dragon 英雄列表失败，使用内置兜底数据: ${msg}`);
        }
      }
    }

    if (!loadedFreshWinRates && !this.offlineMode) {
      if (this.hasWinRateData) {
        void this.refreshWinRates().catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[WinRates] 后台刷新胜率失败（继续使用本地缓存）: ${msg}`);
        });
      } else {
        await this.refreshWinRates().catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[WinRates] 拉取 aramhex-data 胜率失败（不影响自动换英雄）: ${msg}`);
        });
      }
    }
  }

  private async fetchDDragonChampions(): Promise<void> {
    const versions = await fetchJsonWithTimeout<string[]>(
      'https://ddragon.leagueoflegends.com/api/versions.json',
      8000,
    );
    const latestVersion = versions[0];
    if (!latestVersion) {
      throw new Error('Empty versions array from Data Dragon');
    }

    const payload = await fetchJsonWithTimeout<{ data: Record<string, DDragonChampionRaw> }>(
      `https://ddragon.leagueoflegends.com/cdn/${latestVersion}/data/zh_CN/champion.json`,
      8000,
    );

    const list: ChampionInfo[] = Object.values(payload.data)
      .map((entry) => {
        const id = Number(entry.key);
        const alias = entry.id;
        return {
          id,
          alias,
          slug: alias.toLowerCase(),
          kebab: toKebabSlug(alias),
          // In zh_CN Data Dragon: entry.title is the Chinese champion name (斯莫德),
          // entry.name is the Chinese epithet (炽炎雏龙).
          zhName: entry.title || entry.name,
          zhTitle: entry.name || entry.title,
          iconUrl: `https://ddragon.leagueoflegends.com/cdn/${latestVersion}/img/champion/${alias}.png`,
        };
      })
      .filter((c) => Number.isFinite(c.id) && c.id > 0)
      .sort((a, b) => a.zhName.localeCompare(b.zhName, 'zh-CN'));

    this.version = latestVersion;
    this.champions = list;
    this.rebuildIndex();

    await writeFile(
      this.championsCachePath,
      JSON.stringify({ version: latestVersion, fetchedAt: Date.now(), champions: list }, null, 2),
      'utf8',
    );
    console.log(`[Champions] 已同步 Data Dragon ${latestVersion} 共 ${list.length} 个英雄`);
    this.emitUpdated();
  }

  /**
   * Lightweight check against Data Dragon versions.json & AramHex latest.json.
   * Only downloads full files if remote patch/version actually advanced.
   */
  async checkAndRefreshIfNewer(): Promise<{
    championsUpdated: boolean;
    winRatesUpdated: boolean;
    version: string;
    winRatePatch: string;
  }> {
    let championsUpdated = false;
    let winRatesUpdated = false;
    if (this.offlineMode) {
      return {
        championsUpdated,
        winRatesUpdated,
        version: this.version,
        winRatePatch: this.winRatePatch,
      };
    }

    try {
      const versions = await fetchJsonWithTimeout<string[]>(
        'https://ddragon.leagueoflegends.com/api/versions.json',
        8000,
      );
      if (versions[0] && versions[0] !== this.version) {
        await this.fetchDDragonChampions();
        championsUpdated = true;
      }
    } catch {
      // Non-fatal check failure.
    }

    try {
      const { data: latest } = await fetchAramHexJson<{ path: string; patch?: string }>(
        'latest.json',
        8000,
      );
      if (latest?.path) {
        const patchMatch = latest.path.match(/patches\/([^/]+)/);
        const remotePatch = latest.patch || patchMatch?.[1] || latest.path;
        if (remotePatch && remotePatch !== this.winRatePatch) {
          await this.refreshWinRates();
          winRatesUpdated = true;
        }
      }
    } catch {
      // Non-fatal check failure.
    }

    return {
      championsUpdated,
      winRatesUpdated,
      version: this.version,
      winRatePatch: this.winRatePatch,
    };
  }

  async refreshWinRates(): Promise<{ patch: string; count: number }> {
    const { data: latest } = await fetchAramHexJson<{ path: string; patch?: string }>(
      'latest.json',
      8000,
    );
    if (!latest?.path) {
      throw new Error('latest.json missing path');
    }

    const { data: heroes } = await fetchAramHexJson<Record<string, WinRateEntry>>(
      `${latest.path.replace(/^\/+/, '')}/heroes.json`,
      12000,
    );

    const patchMatch = latest.path.match(/patches\/([^/]+)/);
    const patch = latest.patch || patchMatch?.[1] || latest.path;

    this.winRateEntries = heroes;
    this.winRatePatch = patch;
    this.rebuildIndex();

    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(
      this.winRatesCachePath,
      JSON.stringify({ patch, fetchedAt: Date.now(), entries: heroes }, null, 2),
      'utf8',
    );
    const count = Object.keys(heroes).length;
    console.log(`[WinRates] 已同步 aramhex-data (${patch}) 共 ${count} 条海克斯胜率`);
    this.emitUpdated();
    return { patch, count };
  }

  getAll(): ChampionInfo[] {
    return this.champions;
  }

  getById(id: number): ChampionInfo | undefined {
    return this.byId.get(id);
  }

  getVersion(): string {
    return this.version;
  }

  hasWinRates(): boolean {
    return this.hasWinRateData;
  }

  getWinRatePatch(): string {
    return this.winRatePatch;
  }

  getPayload(): ChampionsPayload {
    return {
      version: this.version,
      hasWinRates: this.hasWinRateData,
      winRatePatch: this.winRatePatch || undefined,
      champions: this.champions,
    };
  }

  resolveLivePlayer(rawChampionName?: string, championName?: string): ChampionInfo | undefined {
    const normalizeKey = (v: string) =>
      v
        .trim()
        .toLowerCase()
        .replace(/[\s·•.\-_''’]+/g, '');

    if (rawChampionName) {
      const cleaned = rawChampionName.replace(/^game_character_displayname_/i, '').trim().toLowerCase();
      const normRaw = normalizeKey(cleaned);
      const aliased = normRaw === 'wukong' ? 'monkeyking' : normRaw;
      const byRaw = this.champions.find(
        (c) =>
          c.slug === cleaned ||
          c.alias.toLowerCase() === cleaned ||
          c.kebab === cleaned ||
          normalizeKey(c.alias) === aliased ||
          normalizeKey(c.slug) === aliased,
      );
      if (byRaw) return byRaw;
    }

    if (championName) {
      const target = championName.trim().toLowerCase();
      const normTarget = normalizeKey(championName);
      return this.champions.find(
        (c) =>
          c.zhName.toLowerCase() === target ||
          c.zhTitle.toLowerCase() === target ||
          c.alias.toLowerCase() === target ||
          c.slug === target ||
          normalizeKey(c.zhName) === normTarget ||
          normalizeKey(c.zhTitle) === normTarget,
      );
    }

    return undefined;
  }
}
