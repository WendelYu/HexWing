import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AugmentRarity,
  AugmentTier,
  ChampionInfo,
  CoreBuildStat,
  FatedWeaponItemStat,
  HeroAugmentStat,
  HeroHexDetail,
  SingleItemStat,
  SpellComboStat,
} from '../shared/types.js';
import { fetchAramHexJson } from './aramhexFetch.js';

const HEXDATA_TTL_MS = 12 * 60 * 60 * 1000;
const CACHE_SCHEMA_VERSION = 3;

const SPELL_MAP: Record<string, { key: string; name: string }> = {
  '1': { key: 'SummonerBoost', name: '净化' },
  '3': { key: 'SummonerExhaust', name: '虚弱' },
  '4': { key: 'SummonerFlash', name: '闪现' },
  '6': { key: 'SummonerHaste', name: '疾跑' },
  '7': { key: 'SummonerHeal', name: '治疗' },
  '13': { key: 'SummonerMana', name: '清晰' },
  '14': { key: 'SummonerDot', name: '引燃' },
  '21': { key: 'SummonerBarrier', name: '屏障' },
  '32': { key: 'SummonerSnowball', name: '雪球' },
};

export function computeAugmentTier(delta: number): AugmentTier {
  if (delta >= 0.04) return 'S+';
  if (delta >= 0.02) return 'S';
  if (delta >= 0) return 'A';
  if (delta >= -0.025) return 'B';
  return 'C';
}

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

interface HeroSpellRaw {
  games: number;
  wins: number;
  win_rate?: number;
  low_sample?: boolean;
}

interface HeroItemRaw {
  games: number;
  wins: number;
  win_rate: number;
  low_sample?: boolean;
}

interface HeroAugmentItemEntryRaw {
  item: string;
  name?: string;
  style?: string;
  games: number;
  wins: number;
  low_sample?: boolean;
  control?: { games: number; wins: number };
}

interface HeroAugmentItemsBundleRaw {
  baseline?: { games: number; wins: number };
  items?: HeroAugmentItemEntryRaw[];
}

interface CachedHexDataFile {
  schemaVersion: number;
  patch: string;
  fetchedAt: number;
  augments: Record<string, AugmentMetaRaw>;
  heroAugments: Record<string, Record<string, HeroAugmentRaw>>;
  coreBuilds: Record<string, CoreBuildRaw[]>;
  itemMetadata: Record<string, ItemMetaRaw>;
  heroSpells: Record<string, Record<string, HeroSpellRaw>>;
  heroItems: Record<string, Record<string, HeroItemRaw>>;
  heroAugmentItems?: Record<string, Record<string, HeroAugmentItemsBundleRaw>>;
}

export class HexDataStore {
  private readonly cacheDir: string;
  private readonly cachePath: string;
  private patch = '';
  private augments: Record<string, AugmentMetaRaw> = {};
  private heroAugments: Record<string, Record<string, HeroAugmentRaw>> = {};
  private coreBuilds: Record<string, CoreBuildRaw[]> = {};
  private itemMetadata: Record<string, ItemMetaRaw> = {};
  private heroSpells: Record<string, Record<string, HeroSpellRaw>> = {};
  private heroItems: Record<string, Record<string, HeroItemRaw>> = {};
  private heroAugmentItems: Record<string, Record<string, HeroAugmentItemsBundleRaw>> = {};
  private offlineMode = false;

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(resolvedDir, 'cache');
    this.cachePath = path.join(this.cacheDir, 'hexdata.json');
  }

  setOfflineMode(enabled: boolean): void {
    this.offlineMode = Boolean(enabled);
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
        this.heroSpells = parsed.heroSpells || {};
        this.heroItems = parsed.heroItems || {};
        this.heroAugmentItems = parsed.heroAugmentItems || {};
        loadedFresh =
          parsed.schemaVersion === CACHE_SCHEMA_VERSION &&
          Date.now() - (parsed.fetchedAt || 0) < HEXDATA_TTL_MS;
      }
    } catch {
      // Cache miss on first run.
    }

    if (!loadedFresh && !this.offlineMode) {
      const hasCached = Object.keys(this.augments).length > 0;
      if (hasCached) {
        void this.refresh().catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[HexData] 后台刷新海克斯数据失败（继续使用本地缓存）: ${msg}`);
        });
      } else {
        await this.refresh().catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[HexData] 拉取完整海克斯数据失败（将使用缓存/外站视图）: ${msg}`);
        });
      }
    }
  }

  async refresh(): Promise<{ patch: string; augmentCount: number }> {
    const { data: latest } = await fetchAramHexJson<{ path: string; patch?: string }>(
      'latest.json',
      10000,
    );
    if (!latest?.path) {
      throw new Error('latest.json missing path');
    }

    const prefix = latest.path.replace(/^\/+/, '');
    const [
      augmentsRes,
      heroAugmentsRes,
      coreBuildsRes,
      itemMetadataRes,
      heroSpellsRes,
      heroItemsRes,
      heroAugmentItemsRes,
    ] = await Promise.all([
      fetchAramHexJson<Record<string, AugmentMetaRaw>>(`${prefix}/augments.json`, 12000),
      fetchAramHexJson<Record<string, Record<string, HeroAugmentRaw>>>(
        `${prefix}/hero_augments.json`,
        18000,
      ),
      fetchAramHexJson<Record<string, CoreBuildRaw[]>>(`${prefix}/core_builds.json`, 12000).catch(
        () => ({ data: {} as Record<string, CoreBuildRaw[]>, baseUsed: '' }),
      ),
      fetchAramHexJson<Record<string, ItemMetaRaw>>(`${prefix}/item_metadata.json`, 12000).catch(
        () => ({ data: {} as Record<string, ItemMetaRaw>, baseUsed: '' }),
      ),
      fetchAramHexJson<Record<string, Record<string, HeroSpellRaw>>>(
        `${prefix}/hero_spells.json`,
        14000,
      ).catch(() => ({ data: {} as Record<string, Record<string, HeroSpellRaw>>, baseUsed: '' })),
      fetchAramHexJson<Record<string, Record<string, HeroItemRaw>>>(
        `${prefix}/hero_items.json`,
        18000,
      ).catch(() => ({ data: {} as Record<string, Record<string, HeroItemRaw>>, baseUsed: '' })),
      fetchAramHexJson<Record<string, Record<string, HeroAugmentItemsBundleRaw>>>(
        `${prefix}/hero_augment_items.json`,
        14000,
      ).catch(() => ({
        data: {} as Record<string, Record<string, HeroAugmentItemsBundleRaw>>,
        baseUsed: '',
      })),
    ]);
    const augments = augmentsRes.data;
    const heroAugments = heroAugmentsRes.data;
    const coreBuilds = coreBuildsRes.data;
    const itemMetadata = itemMetadataRes.data;
    const heroSpells = heroSpellsRes.data;
    const heroItems = heroItemsRes.data;
    const heroAugmentItems = heroAugmentItemsRes.data;

    const patchMatch = latest.path.match(/patches\/([^/]+)/);
    const patch = latest.patch || patchMatch?.[1] || latest.path;

    this.patch = patch;
    this.augments = augments;
    this.heroAugments = heroAugments;
    this.coreBuilds = coreBuilds;
    this.itemMetadata = itemMetadata;
    this.heroSpells = heroSpells;
    this.heroItems = heroItems;
    this.heroAugmentItems = heroAugmentItems;

    await mkdir(this.cacheDir, { recursive: true });
    await writeFile(
      this.cachePath,
      JSON.stringify(
        {
          schemaVersion: CACHE_SCHEMA_VERSION,
          patch,
          fetchedAt: Date.now(),
          augments,
          heroAugments,
          coreBuilds,
          itemMetadata,
          heroSpells,
          heroItems,
          heroAugmentItems,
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

  getAugmentCount(): number {
    return Object.keys(this.augments).length;
  }

  getFatedWeaponHeroCount(): number {
    return Object.values(this.heroAugmentItems).filter(
      (entry) => Array.isArray(entry?.['3081']?.items) && entry['3081'].items.length > 0,
    ).length;
  }

  getAllAugmentMeta(): Array<{ id: string; name: string; rarity: AugmentRarity }> {
    return Object.entries(this.augments).map(([id, meta]) => ({
      id,
      name: meta.name,
      rarity: meta.rarity,
    }));
  }

  getHeroDetail(champion: ChampionInfo, ddragonVersion = '16.23.1'): HeroHexDetail | null {
    const heroId = String(champion.id);
    const heroMap = this.heroAugments[heroId];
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
        const delta = stat.win_rate - baseWr;
        const lowSample = Boolean(stat.low_sample);
        const tier = computeAugmentTier(delta);
        const entry: HeroAugmentStat = {
          id: augId,
          name: meta.name,
          rarity: meta.rarity,
          winRate: stat.win_rate,
          delta,
          games: stat.games,
          lowSample,
          tier,
          isMustPick: !lowSample && tier === 'S+',
          isTrap: !lowSample && tier === 'C',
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

    const resolveItemIcon = (itemId: string, customIcon?: string) =>
      customIcon || `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${itemId}.png`;

    const rawBuilds = this.coreBuilds[heroId] ?? [];
    const coreBuilds: CoreBuildStat[] = rawBuilds.slice(0, 5).map((b) => ({
      items: b.items.map((itemId) => {
        const meta = this.itemMetadata[itemId];
        return {
          id: itemId,
          name: meta?.name || `装备 ${itemId}`,
          iconUrl: resolveItemIcon(itemId, meta?.icon),
        };
      }),
      winRate: b.win,
      pickRate: b.pick,
      games: b.games,
    }));

    const rawSpells = this.heroSpells[heroId] ?? {};
    const spells: SpellComboStat[] = Object.entries(rawSpells)
      .map(([comboKey, stat]) => {
        const ids = comboKey.split('+').map((s) => s.trim()).filter(Boolean);
        const mapped = ids.map((id) => {
          const info = SPELL_MAP[id];
          return {
            id,
            name: info?.name || `技能${id}`,
            iconUrl: info
              ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/spell/${info.key}.png`
              : '',
          };
        });
        const winRate =
          typeof stat.win_rate === 'number'
            ? stat.win_rate
            : stat.games > 0
              ? stat.wins / stat.games
              : 0;
        return {
          spells: mapped,
          winRate,
          games: stat.games,
          lowSample: Boolean(stat.low_sample) || stat.games < 50,
        };
      })
      .filter((s) => s.spells.length > 0 && s.games > 0)
      .sort((a, b) => {
        if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
        return b.games - a.games;
      })
      .slice(0, 3)
      .map(({ spells: sp, winRate, games }) => ({ spells: sp, winRate, games }));

    const rawItems = this.heroItems[heroId] ?? {};
    const topItems: SingleItemStat[] = Object.entries(rawItems)
      .map(([itemId, stat]) => {
        const meta = this.itemMetadata[itemId];
        return {
          id: itemId,
          name: meta?.name || `装备 ${itemId}`,
          iconUrl: resolveItemIcon(itemId, meta?.icon),
          winRate: stat.win_rate,
          delta: stat.win_rate - baseWr,
          games: stat.games,
          lowSample: Boolean(stat.low_sample),
        };
      })
      .filter((it) => it.games > 0)
      .sort((a, b) => {
        if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
        return b.winRate - a.winRate;
      })
      .slice(0, 12);

    const rawFated = this.heroAugmentItems[heroId]?.['3081'];
    const fatedBaselineWr =
      rawFated?.baseline && rawFated.baseline.games > 0
        ? rawFated.baseline.wins / rawFated.baseline.games
        : baseWr;
    const fatedWeaponItems: FatedWeaponItemStat[] = (rawFated?.items ?? [])
      .map((entry) => {
        const itemId = String(entry.item);
        const meta = this.itemMetadata[itemId];
        const winRate = entry.games > 0 ? entry.wins / entry.games : 0;
        const controlWinRate =
          entry.control && entry.control.games > 0
            ? entry.control.wins / entry.control.games
            : fatedBaselineWr;
        return {
          id: itemId,
          name: entry.name || meta?.name || `装备 ${itemId}`,
          iconUrl: resolveItemIcon(itemId, meta?.icon),
          style: entry.style && entry.style !== '不拆' ? entry.style : '通用',
          winRate,
          controlWinRate,
          delta: winRate - controlWinRate,
          games: entry.games,
          lowSample: Boolean(entry.low_sample),
        };
      })
      .filter((it) => it.games > 0)
      .sort((a, b) => {
        if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
        if (b.winRate !== a.winRate) return b.winRate - a.winRate;
        return b.games - a.games;
      });

    return {
      championId: champion.id,
      patch: this.patch,
      heroWinRate: champion.winRate,
      heroRank: champion.rank,
      heroGames: champion.games,
      augments: buckets,
      coreBuilds,
      spells,
      topItems,
      fatedWeaponItems: fatedWeaponItems.length > 0 ? fatedWeaponItems : undefined,
    };
  }
}
