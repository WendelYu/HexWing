import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AugmentRarity,
  ChampionInfo,
  CoreBuildStat,
  HeroAugmentStat,
  HeroHexDetail,
} from '../shared/types.js';

const HEXDATA_TTL_MS = 12 * 60 * 60 * 1000;

interface AugmentMetaRaw {
  name: string;
  rarity: AugmentRarity;
}

interface HeroAugmentRaw {
  games: number;
  wins: number;
  win_rate: number;
  low_sample?: boolean;
}

interface CoreBuildRaw {
  items: string[];
  games: number;
  win: number;
  pick: number;
}

interface ItemMetaRaw {
  name: string;
  icon?: string;
}

interface CachedHexDataFile {
  patch: string;
  fetchedAt: number;
  augments: Record<string, AugmentMetaRaw>;
  heroAugments: Record<string, Record<string, HeroAugmentRaw>>;
  coreBuilds: Record<string, CoreBuildRaw[]>;
  itemMetadata: Record<string, ItemMetaRaw>;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 10000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export class HexDataStore {
  private readonly cacheDir: string;
  private readonly cachePath: string;
  private patch = '';
  private augments: Record<string, AugmentMetaRaw> = {};
  private heroAugments: Record<string, Record<string, HeroAugmentRaw>> = {};
  private coreBuilds: Record<string, CoreBuildRaw[]> = {};
  private itemMetadata: Record<string, ItemMetaRaw> = {};

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(resolvedDir, 'cache');
    this.cachePath = path.join(this.cacheDir, 'hexdata.json');
  }

  async init(): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true });
    let loadedFresh = false;
    try {
      const raw = await readFile(this.cachePath, 'utf8');
      const parsed = JSON.parse(raw) as CachedHexDataFile;
      if (parsed.augments && parsed.heroAugments) {
        this.patch = parsed.patch || '';
        this.augments = parsed.augments;
        this.heroAugments = parsed.heroAugments;
        this.coreBuilds = parsed.coreBuilds || {};
        this.itemMetadata = parsed.itemMetadata || {};
        loadedFresh = Date.now() - (parsed.fetchedAt || 0) < HEXDATA_TTL_MS;
      }
    } catch {
      // Cache miss on first run.
    }

    if (!loadedFresh) {
      await this.refresh().catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[HexData] 拉取完整海克斯数据失败（将使用缓存/外站视图）: ${msg}`);
      });
    }
  }

  async refresh(): Promise<{ patch: string; augmentCount: number }> {
    const base = (
      process.env.GITHUB_RAW_BASE || 'https://raw.githubusercontent.com/czgreat/aramhex-data/main'
    ).replace(/\/+$/, '');

    const latest = await fetchJsonWithTimeout<{ path: string; patch?: string }>(
      `${base}/latest.json`,
      8000,
    );
    if (!latest?.path) {
      throw new Error('latest.json missing path');
    }

    const prefix = `${base}/${latest.path.replace(/^\/+/, '')}`;
    const [augments, heroAugments, coreBuilds, itemMetadata] = await Promise.all([
      fetchJsonWithTimeout<Record<string, AugmentMetaRaw>>(`${prefix}/augments.json`, 10000),
      fetchJsonWithTimeout<Record<string, Record<string, HeroAugmentRaw>>>(
        `${prefix}/hero_augments.json`,
        15000,
      ),
      fetchJsonWithTimeout<Record<string, CoreBuildRaw[]>>(`${prefix}/core_builds.json`, 10000).catch(
        () => ({}),
      ),
      fetchJsonWithTimeout<Record<string, ItemMetaRaw>>(`${prefix}/item_metadata.json`, 10000).catch(
        () => ({}),
      ),
    ]);

    const patchMatch = latest.path.match(/patches\/([^/]+)/);
    const patch = latest.patch || patchMatch?.[1] || latest.path;

    this.patch = patch;
    this.augments = augments;
    this.heroAugments = heroAugments;
    this.coreBuilds = coreBuilds;
    this.itemMetadata = itemMetadata;

    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(
      this.cachePath,
      JSON.stringify(
        {
          patch,
          fetchedAt: Date.now(),
          augments,
          heroAugments,
          coreBuilds,
          itemMetadata,
        } satisfies CachedHexDataFile,
        null,
        2,
      ),
      'utf8',
    );

    const augmentCount = Object.keys(augments).length;
    console.log(`[HexData] 已缓存 ${patch} 完整海克斯强化数据 (${augmentCount} 条)`);
    return { patch, augmentCount };
  }

  getPatch(): string {
    return this.patch;
  }

  getHeroDetail(champion: ChampionInfo, ddragonVersion = '16.23.1'): HeroHexDetail | null {
    const heroMap = this.heroAugments[String(champion.id)];
    if (!heroMap && Object.keys(this.augments).length === 0) {
      return null;
    }

    const baseWr = champion.winRate ?? 0.5;
    const buckets: {
      prismatic: HeroAugmentStat[];
      gold: HeroAugmentStat[];
      silver: HeroAugmentStat[];
    } = {
      prismatic: [],
      gold: [],
      silver: [],
    };

    if (heroMap) {
      for (const [augId, stat] of Object.entries(heroMap)) {
        const meta = this.augments[augId];
        if (!meta) continue;
        const entry: HeroAugmentStat = {
          id: augId,
          name: meta.name,
          rarity: meta.rarity,
          winRate: stat.win_rate,
          delta: stat.win_rate - baseWr,
          games: stat.games,
          lowSample: Boolean(stat.low_sample),
        };
        if (meta.rarity === 'prismatic') buckets.prismatic.push(entry);
        else if (meta.rarity === 'gold') buckets.gold.push(entry);
        else buckets.silver.push(entry);
      }
    }

    const sortBucket = (arr: HeroAugmentStat[]) =>
      arr.sort((a, b) => {
        if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
        return b.winRate - a.winRate;
      });

    sortBucket(buckets.prismatic);
    sortBucket(buckets.gold);
    sortBucket(buckets.silver);

    const rawBuilds = this.coreBuilds[String(champion.id)] ?? [];
    const coreBuilds: CoreBuildStat[] = rawBuilds.slice(0, 5).map((b) => ({
      items: b.items.map((itemId) => {
        const meta = this.itemMetadata[itemId];
        return {
          id: itemId,
          name: meta?.name || `装备 ${itemId}`,
          iconUrl:
            meta?.icon ||
            `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${itemId}.png`,
        };
      }),
      winRate: b.win,
      pickRate: b.pick,
      games: b.games,
    }));

    return {
      championId: champion.id,
      patch: this.patch,
      heroWinRate: champion.winRate,
      heroRank: champion.rank,
      heroGames: champion.games,
      augments: buckets,
      coreBuilds,
    };
  }
}
