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
  RichItemMeta,
  SingleItemStat,
  SpellComboStat,
} from '../shared/types.js';
import { fetchAramHexJson, fetchJsonWithTimeout } from './aramhexFetch.js';
import type { RawCherryAugment } from './lol/lcu.js';

const HEXDATA_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_SCHEMA_VERSION = 6;
const CDRAGON_CHERRY_AUGMENTS_URLS = [
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/cherry-augments.json',
  'https://cdn.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/zh_cn/v1/cherry-augments.json',
];

const STARTER_ITEM_IDS = new Set([
  '3177', // 守护者之刃
  '3112', // 守护者法球
  '2051', // 守护者号角
  '3184', // 守护者战锤
  '3802', // 遗失的章节
  '3070', // 女神之泪
  '3057', // 耀光
  '1038', // 暴风之剑
  '3145', // 海克斯科技发电机
  '3134', // 锯齿短匕
  '3133', // 考尔菲德的战锤
  '3044', // 净蚀
  '6670', // 箭袋
]);

export function mapCherryRarity(raw?: string): AugmentRarity {
  const s = String(raw || '').toLowerCase();
  if (s.includes('prismatic')) return 'prismatic';
  if (s.includes('silver')) return 'silver';
  return 'gold';
}

export function buildCommunityDragonAugmentIconUrl(rawPath?: string): string | undefined {
  if (!rawPath) return undefined;
  const trimmed = rawPath.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  const sub = trimmed.replace(/^\/lol-game-data\/assets\//i, '').replace(/^\/+/, '').toLowerCase();
  if (!sub) return undefined;
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${sub}`;
}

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

/**
 * Bayesian-smoothed + log-pick-rate-weighted item score so mainstream high-WR items
 * reliably outrank tiny-sample survivorship-bias anomalies (e.g. 0.3% pick-rate cheese items).
 */
export function computeItemRecommendationScore(
  winRate: number,
  games: number,
  heroBaseWr: number,
  heroEquipGames: number,
): number {
  const priorGames = Math.max(4000, heroEquipGames * 0.025);
  const wins = winRate * games;
  const shrunkWr = (wins + priorGames * heroBaseWr) / (games + priorGames);
  const pickRate = heroEquipGames > 0 ? games / heroEquipGames : Math.min(0.2, games / 50000);
  const pickBonus = 0.018 * Math.min(1, Math.log10(Math.max(1, pickRate * 100 + 1)) / Math.log10(30));
  return shrunkWr + pickBonus;
}

interface AugmentMetaRaw {
  name: string;
  rarity: AugmentRarity;
  iconUrl?: string;
  lcuAssetPath?: string;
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
  total?: number;
  types?: string[];
  category?: string;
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

interface HeroEquipSummaryRaw {
  games: number;
  wins: number;
  win_rate: number;
  low_sample?: boolean;
}

interface CompactHoldingItem {
  id: string;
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

interface AramHexLatestManifest {
  path: string;
  patch?: string;
  snapshot_at?: string;
  matches?: number;
}

interface CachedHexDataFile {
  schemaVersion: number;
  patch: string;
  snapshotAt?: string;
  totalMatches?: number;
  fetchedAt: number;
  augments: Record<string, AugmentMetaRaw>;
  heroAugments: Record<string, Record<string, HeroAugmentRaw>>;
  coreBuilds: Record<string, CoreBuildRaw[]>;
  itemMetadata: Record<string, ItemMetaRaw>;
  heroSpells: Record<string, Record<string, HeroSpellRaw>>;
  heroItems: Record<string, Record<string, HeroItemRaw>>;
  heroEquipTotals?: Record<string, HeroEquipSummaryRaw>;
  heroBoots?: Record<string, CompactHoldingItem[]>;
  heroStarters?: Record<string, CompactHoldingItem[]>;
  heroAugmentItems?: Record<string, Record<string, HeroAugmentItemsBundleRaw>>;
}

export function extractCompactBootsAndStarters(
  holdings: Record<string, Record<string, HeroItemRaw>>,
  itemMetadata: Record<string, ItemMetaRaw>,
): {
  heroBoots: Record<string, CompactHoldingItem[]>;
  heroStarters: Record<string, CompactHoldingItem[]>;
} {
  const heroBoots: Record<string, CompactHoldingItem[]> = {};
  const heroStarters: Record<string, CompactHoldingItem[]> = {};

  for (const [heroId, map] of Object.entries(holdings)) {
    if (!map || typeof map !== 'object') continue;
    const boots: CompactHoldingItem[] = [];
    const starters: CompactHoldingItem[] = [];

    for (const [itemId, stat] of Object.entries(map)) {
      if (!stat || stat.games <= 0) continue;
      const meta = itemMetadata[itemId];
      const types = meta?.types ?? [];
      const price = meta?.total ?? 0;

      if (types.includes('Boots') && price >= 900) {
        boots.push({
          id: itemId,
          games: stat.games,
          wins: stat.wins,
          win_rate: stat.win_rate,
          low_sample: stat.low_sample,
        });
      } else if (STARTER_ITEM_IDS.has(itemId)) {
        starters.push({
          id: itemId,
          games: stat.games,
          wins: stat.wins,
          win_rate: stat.win_rate,
          low_sample: stat.low_sample,
        });
      }
    }

    if (boots.length > 0) {
      boots.sort((a, b) => b.games - a.games);
      heroBoots[heroId] = boots.slice(0, 6);
    }
    if (starters.length > 0) {
      starters.sort((a, b) => b.games - a.games);
      heroStarters[heroId] = starters.slice(0, 5);
    }
  }

  return { heroBoots, heroStarters };
}

export class HexDataStore {
  private readonly cacheDir: string;
  private readonly cachePath: string;
  private patch = '';
  private snapshotAt = '';
  private totalMatches = 0;
  private augments: Record<string, AugmentMetaRaw> = {};
  private heroAugments: Record<string, Record<string, HeroAugmentRaw>> = {};
  private coreBuilds: Record<string, CoreBuildRaw[]> = {};
  private itemMetadata: Record<string, ItemMetaRaw> = {};
  private heroSpells: Record<string, Record<string, HeroSpellRaw>> = {};
  private heroItems: Record<string, Record<string, HeroItemRaw>> = {};
  private heroEquipTotals: Record<string, HeroEquipSummaryRaw> = {};
  private heroBoots: Record<string, CompactHoldingItem[]> = {};
  private heroStarters: Record<string, CompactHoldingItem[]> = {};
  private heroAugmentItems: Record<string, Record<string, HeroAugmentItemsBundleRaw>> = {};
  private lcuAssetByLowerUrl = new Map<string, string>();
  private offlineMode = false;
  private updateListeners = new Set<(info: { patch: string; snapshotAt: string }) => void>();

  onUpdated(listener: (info: { patch: string; snapshotAt: string }) => void): () => void {
    this.updateListeners.add(listener);
    return () => {
      this.updateListeners.delete(listener);
    };
  }

  private emitUpdated(): void {
    const info = { patch: this.patch, snapshotAt: this.snapshotAt };
    for (const listener of this.updateListeners) {
      try {
        listener(info);
      } catch {
        // Ignore listener failure.
      }
    }
  }

  private rebuildLcuAssetIndex(): void {
    this.lcuAssetByLowerUrl.clear();
    for (const meta of Object.values(this.augments)) {
      if (meta.iconUrl && meta.lcuAssetPath) {
        this.lcuAssetByLowerUrl.set(meta.iconUrl.toLowerCase(), meta.lcuAssetPath);
      }
    }
  }

  findLcuAssetPathForCdragonUrl(url: string): string | undefined {
    const clean = url.trim().toLowerCase();
    const direct = this.lcuAssetByLowerUrl.get(clean);
    if (direct) return direct;
    const match = url.match(/\/plugins\/rcp-be-lol-game-data\/global\/default\/(.+)$/i);
    if (match?.[1]) {
      return `/lol-game-data/assets/${match[1]}`;
    }
    return undefined;
  }

  private normalizeAugmentKey(name: string): string {
    return String(name || '')
      .normalize('NFKC')
      .trim()
      .replace(/[\s·•:：\-—_.,，。!！?？'"“”‘’()（）[\]【】/\\|<>《》「」『』+*=~`0-9]+/g, '')
      .toLowerCase();
  }

  private getHeroStatAugmentIdSet(): Set<string> {
    const set = new Set<string>();
    for (const heroMap of Object.values(this.heroAugments)) {
      if (!heroMap || typeof heroMap !== 'object') continue;
      for (const augId of Object.keys(heroMap)) {
        set.add(augId);
      }
    }
    return set;
  }

  private pruneLegacyArenaAugments(): number {
    const heroStatIds = this.getHeroStatAugmentIdSet();
    let removed = 0;
    for (const id of Object.keys(this.augments)) {
      const idNum = Number(id);
      if (Number.isFinite(idNum) && idNum > 0 && idNum < 1000 && !heroStatIds.has(id)) {
        delete this.augments[id];
        removed += 1;
      }
    }
    return removed;
  }

  mergeCherryAugments(items: RawCherryAugment[]): number {
    if (!Array.isArray(items) || items.length === 0) return 0;

    // CommunityDragon cherry-augments.json mixes Arena IDs (< 1000) and Hextech ARAM / KIWI IDs (>= 1000).
    // Index icon assets by normalized Chinese name as fallback, while ONLY storing Hextech ARAM IDs (>= 1000)
    // or IDs already present in AramHex datasets so Arena IDs NEVER shadow Hextech ARAM win rates during OCR!
    const fallbackIconByNorm = new Map<string, { iconUrl?: string; lcuAssetPath?: string }>();
    for (const raw of items) {
      const name = String(raw?.nameTRA || '').trim();
      if (!name) continue;
      const key = this.normalizeAugmentKey(name);
      if (!key) continue;
      const lcuAssetPath =
        (raw.augmentSmallIconPath || raw.augmentLargeIconPath || '').trim() || undefined;
      const iconUrl = buildCommunityDragonAugmentIconUrl(lcuAssetPath);
      if (iconUrl || lcuAssetPath) {
        const prev = fallbackIconByNorm.get(key);
        if (!prev || Number(raw.id) >= 1000) {
          fallbackIconByNorm.set(key, { iconUrl, lcuAssetPath });
        }
      }
    }

    let updated = 0;
    for (const raw of items) {
      const idNum = Number(raw?.id);
      if (!Number.isFinite(idNum) || idNum <= 0) continue;
      const id = String(Math.floor(idNum));
      const existing = this.augments[id];
      if (idNum < 1000 && !existing) {
        continue;
      }
      const name = String(raw.nameTRA || '').trim();
      if (!name) continue;
      const rarity = mapCherryRarity(raw.rarity);
      const normKey = this.normalizeAugmentKey(name);
      const fb = normKey ? fallbackIconByNorm.get(normKey) : undefined;
      const lcuAssetPath =
        (raw.augmentSmallIconPath || raw.augmentLargeIconPath || '').trim() || fb?.lcuAssetPath || undefined;
      const iconUrl = buildCommunityDragonAugmentIconUrl(lcuAssetPath) ?? fb?.iconUrl;
      if (
        !existing ||
        existing.name !== name ||
        existing.rarity !== rarity ||
        (iconUrl && existing.iconUrl !== iconUrl) ||
        (lcuAssetPath && existing.lcuAssetPath !== lcuAssetPath)
      ) {
        this.augments[id] = {
          name,
          rarity,
          iconUrl: iconUrl ?? existing?.iconUrl,
          lcuAssetPath: lcuAssetPath ?? existing?.lcuAssetPath,
        };
        updated += 1;
      }
    }
    const pruned = this.pruneLegacyArenaAugments();
    if (updated > 0 || pruned > 0) {
      this.rebuildLcuAssetIndex();
    }
    return updated;
  }

  async persistCache(): Promise<void> {
    try {
      await mkdir(this.cacheDir, { recursive: true });
      await writeFile(
        this.cachePath,
        JSON.stringify({
          schemaVersion: CACHE_SCHEMA_VERSION,
          patch: this.patch,
          snapshotAt: this.snapshotAt || undefined,
          totalMatches: this.totalMatches || undefined,
          fetchedAt: Date.now(),
          augments: this.augments,
          heroAugments: this.heroAugments,
          coreBuilds: this.coreBuilds,
          itemMetadata: this.itemMetadata,
          heroSpells: this.heroSpells,
          heroItems: this.heroItems,
          heroEquipTotals: this.heroEquipTotals,
          heroBoots: this.heroBoots,
          heroStarters: this.heroStarters,
          heroAugmentItems: this.heroAugmentItems,
        } satisfies CachedHexDataFile),
        'utf8',
      );
    } catch {
      // Non-fatal persistence error.
    }
  }

  private async fetchOnlineCherryAugments(): Promise<RawCherryAugment[] | null> {
    for (const url of CDRAGON_CHERRY_AUGMENTS_URLS) {
      try {
        const list = await fetchJsonWithTimeout<RawCherryAugment[]>(url, 10000);
        if (Array.isArray(list) && list.length > 50) return list;
      } catch {
        // Try next mirror.
      }
    }
    return null;
  }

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
        this.snapshotAt = parsed.snapshotAt || '';
        this.totalMatches = parsed.totalMatches || 0;
        this.augments = parsed.augments;
        this.heroAugments = parsed.heroAugments;
        this.coreBuilds = parsed.coreBuilds || {};
        this.itemMetadata = parsed.itemMetadata || {};
        this.heroSpells = parsed.heroSpells || {};
        this.heroItems = parsed.heroItems || {};
        this.heroEquipTotals = parsed.heroEquipTotals || {};
        this.heroBoots = parsed.heroBoots || {};
        this.heroStarters = parsed.heroStarters || {};
        this.heroAugmentItems = parsed.heroAugmentItems || {};
        const prunedLegacy = this.pruneLegacyArenaAugments();
        this.rebuildLcuAssetIndex();
        if (prunedLegacy > 0) {
          void this.persistCache();
        }
        const withIcons = Object.values(this.augments).filter((a) => Boolean(a.iconUrl)).length;
        const hasBoots = Object.keys(this.heroBoots).length >= 50;
        loadedFresh =
          parsed.schemaVersion === CACHE_SCHEMA_VERSION &&
          withIcons >= 100 &&
          hasBoots &&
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

  /**
   * Lightweight manifest check (~1 KB) used by the periodic auto-patch watcher.
   * Only downloads full datasets when remote patch or snapshot timestamp has changed.
   */
  async checkAndRefreshIfNewer(): Promise<{ updated: boolean; patch: string }> {
    if (this.offlineMode) return { updated: false, patch: this.patch };
    const { data: latest } = await fetchAramHexJson<AramHexLatestManifest>('latest.json', 8000);
    if (!latest?.path) return { updated: false, patch: this.patch };
    const patchMatch = latest.path.match(/patches\/([^/]+)/);
    const remotePatch = latest.patch || patchMatch?.[1] || latest.path;
    const remoteSnap = latest.snapshot_at || '';

    const needsUpdate =
      remotePatch !== this.patch ||
      (Boolean(remoteSnap) && remoteSnap !== this.snapshotAt) ||
      Object.keys(this.heroBoots).length < 50;

    if (!needsUpdate) {
      return { updated: false, patch: this.patch };
    }
    const res = await this.refresh();
    return { updated: true, patch: res.patch };
  }

  async refresh(): Promise<{ patch: string; augmentCount: number }> {
    const { data: latest } = await fetchAramHexJson<AramHexLatestManifest>('latest.json', 10000);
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
      heroEquipTotalsRes,
      heroHoldingsRes,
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
      fetchAramHexJson<Record<string, HeroEquipSummaryRaw>>(
        `${prefix}/equipment_recommendation_heroes.json`,
        10000,
      ).catch(() => ({ data: {} as Record<string, HeroEquipSummaryRaw>, baseUsed: '' })),
      fetchAramHexJson<Record<string, Record<string, HeroItemRaw>>>(
        `${prefix}/hero_item_holdings.json`,
        20000,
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
    const heroEquipTotals = heroEquipTotalsRes.data;
    const heroHoldings = heroHoldingsRes.data;
    const heroAugmentItems = heroAugmentItemsRes.data;

    const patchMatch = latest.path.match(/patches\/([^/]+)/);
    const patch = latest.patch || patchMatch?.[1] || latest.path;

    this.patch = patch;
    this.snapshotAt = latest.snapshot_at || '';
    this.totalMatches = typeof latest.matches === 'number' ? latest.matches : 0;

    // Preserve any existing icon/lcuAssetPath metadata before overlaying fresh aramhex & CommunityDragon entries
    const prevAugments = this.augments;
    const mergedAugments: Record<string, AugmentMetaRaw> = {};
    for (const [id, prev] of Object.entries(prevAugments)) {
      const idNum = Number(id);
      if (Number.isFinite(idNum) && idNum > 0 && idNum < 1000 && !augments[id]) {
        continue;
      }
      mergedAugments[id] = { ...prev };
    }
    for (const [id, meta] of Object.entries(augments)) {
      mergedAugments[id] = {
        ...mergedAugments[id],
        name: meta.name,
        rarity: meta.rarity,
      };
    }
    this.augments = mergedAugments;
    this.heroAugments = heroAugments;
    const cherryList = await this.fetchOnlineCherryAugments();
    if (cherryList) {
      this.mergeCherryAugments(cherryList);
    } else {
      this.pruneLegacyArenaAugments();
      this.rebuildLcuAssetIndex();
    }
    this.coreBuilds = coreBuilds;
    this.itemMetadata = itemMetadata;
    this.heroSpells = heroSpells;
    this.heroItems = heroItems;
    this.heroEquipTotals = heroEquipTotals;
    const extracted = extractCompactBootsAndStarters(heroHoldings, itemMetadata);
    if (Object.keys(extracted.heroBoots).length > 0) {
      this.heroBoots = extracted.heroBoots;
    }
    if (Object.keys(extracted.heroStarters).length > 0) {
      this.heroStarters = extracted.heroStarters;
    }
    this.heroAugmentItems = heroAugmentItems;

    await this.persistCache();
    this.emitUpdated();

    const augmentCount = Object.keys(this.augments).length;
    console.log(
      `[HexData] 已缓存 ${patch} 完整海克斯强化与装备数据 (${augmentCount} 条强化 · ${Object.keys(this.heroBoots).length} 英雄鞋子)`,
    );
    return { patch, augmentCount };
  }

  getPatch(): string {
    return this.patch;
  }

  getSnapshotAt(): string {
    return this.snapshotAt;
  }

  getTotalMatches(): number {
    return this.totalMatches;
  }

  getAugmentCount(): number {
    return Object.keys(this.augments).length;
  }

  getFatedWeaponHeroCount(): number {
    return Object.values(this.heroAugmentItems).filter(
      (entry) => Array.isArray(entry?.['3081']?.items) && entry['3081'].items.length > 0,
    ).length;
  }

  getItemMetadata(itemId: string): ItemMetaRaw | undefined {
    return this.itemMetadata[itemId];
  }

  getAllAugmentMeta(): Array<{
    id: string;
    name: string;
    rarity: AugmentRarity;
    iconUrl?: string;
    lcuAssetPath?: string;
  }> {
    const heroStatIds = this.getHeroStatAugmentIdSet();
    const list = Object.entries(this.augments)
      .filter(([id]) => {
        const n = Number(id);
        return !Number.isFinite(n) || n >= 1000 || heroStatIds.has(id);
      })
      .map(([id, meta]) => ({
        id,
        name: meta.name,
        rarity: meta.rarity,
        iconUrl: meta.iconUrl,
        lcuAssetPath: meta.lcuAssetPath,
        _hasStats: heroStatIds.has(id) ? 1 : 0,
        _numId: Number(id) || 0,
      }));
    list.sort((a, b) => {
      if (b._hasStats !== a._hasStats) return b._hasStats - a._hasStats;
      return b._numId - a._numId;
    });
    return list.map(({ id, name, rarity, iconUrl, lcuAssetPath }) => ({
      id,
      name,
      rarity,
      iconUrl,
      lcuAssetPath,
    }));
  }

  getHeroDetail(
    champion: ChampionInfo,
    ddragonVersion = '16.24.1',
    getRichItemMeta?: (id: string) => RichItemMeta | undefined,
  ): HeroHexDetail | null {
    const heroId = String(champion.id);
    const heroMap = this.heroAugments[heroId];
    if (!heroMap && Object.keys(this.augments).length === 0) {
      return null;
    }

    const equipSummary = this.heroEquipTotals[heroId];
    const equipGames = equipSummary?.games || champion.games || 0;
    const baseWr = champion.winRate ?? equipSummary?.win_rate ?? 0.5;
    const equipBaseWr = equipSummary?.win_rate ?? baseWr;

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

    const resolveItemIcon = (itemId: string, customIcon?: string) => {
      const dd = getRichItemMeta?.(itemId);
      return (
        customIcon ||
        dd?.iconUrl ||
        `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/item/${itemId}.png`
      );
    };

    const resolveItemEnrichment = (itemId: string) => {
      const meta = this.itemMetadata[itemId];
      const dd = getRichItemMeta?.(itemId);
      return {
        name: meta?.name || dd?.name || `装备 ${itemId}`,
        iconUrl: resolveItemIcon(itemId, meta?.icon),
        price: meta?.total ?? dd?.price,
        types: meta?.types?.length ? meta.types : dd?.types,
        description: dd?.statsText
          ? dd.description
            ? `${dd.statsText}\n${dd.description}`
            : dd.statsText
          : dd?.description,
      };
    };

    const rawBuilds = this.coreBuilds[heroId] ?? [];
    const coreBuilds: CoreBuildStat[] = rawBuilds.slice(0, 6).map((b) => ({
      items: b.items.map((itemId) => {
        const info = resolveItemEnrichment(itemId);
        return {
          id: itemId,
          name: info.name,
          iconUrl: info.iconUrl,
          price: info.price,
          types: info.types,
          description: info.description,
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
        const info = resolveItemEnrichment(itemId);
        const pickRate = equipGames > 0 ? stat.games / equipGames : undefined;
        const score = computeItemRecommendationScore(
          stat.win_rate,
          stat.games,
          equipBaseWr,
          equipGames,
        );
        return {
          id: itemId,
          name: info.name,
          iconUrl: info.iconUrl,
          winRate: stat.win_rate,
          delta: stat.win_rate - equipBaseWr,
          games: stat.games,
          pickRate,
          score,
          price: info.price,
          types: info.types,
          description: info.description,
          lowSample: Boolean(stat.low_sample),
        };
      })
      .filter((it) => it.games > 0)
      .sort((a, b) => {
        if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
        return (b.score ?? b.winRate) - (a.score ?? a.winRate);
      })
      .slice(0, 24);

    const rawBoots = this.heroBoots[heroId] ?? [];
    const totalBootGames = rawBoots.reduce((s, b) => s + b.games, 0);
    const boots: SingleItemStat[] = rawBoots
      .filter((b) => b.games >= 500 || (totalBootGames > 0 && b.games / totalBootGames >= 0.04))
      .map((b) => {
        const info = resolveItemEnrichment(b.id);
        const pickRate = totalBootGames > 0 ? b.games / totalBootGames : undefined;
        const score = computeItemRecommendationScore(
          b.win_rate,
          b.games,
          equipBaseWr,
          Math.max(totalBootGames, 10000),
        );
        return {
          id: b.id,
          name: info.name,
          iconUrl: info.iconUrl,
          winRate: b.win_rate,
          delta: b.win_rate - equipBaseWr,
          games: b.games,
          pickRate,
          score,
          price: info.price,
          types: info.types,
          description: info.description,
          lowSample: Boolean(b.low_sample),
        };
      })
      .sort((a, b) => (b.score ?? b.winRate) - (a.score ?? a.winRate))
      .slice(0, 4);

    const rawStarters = this.heroStarters[heroId] ?? [];
    const starterItems: SingleItemStat[] = rawStarters
      .filter((s) => s.games >= 300)
      .map((s) => {
        const info = resolveItemEnrichment(s.id);
        return {
          id: s.id,
          name: info.name,
          iconUrl: info.iconUrl,
          winRate: s.win_rate,
          delta: s.win_rate - equipBaseWr,
          games: s.games,
          pickRate: equipGames > 0 ? s.games / equipGames : undefined,
          price: info.price,
          types: info.types,
          description: info.description,
          lowSample: Boolean(s.low_sample),
        };
      })
      .slice(0, 4);

    const rawFated = this.heroAugmentItems[heroId]?.['3081'];
    const fatedBaselineWr =
      rawFated?.baseline && rawFated.baseline.games > 0
        ? rawFated.baseline.wins / rawFated.baseline.games
        : baseWr;
    const fatedWeaponItems: FatedWeaponItemStat[] = (rawFated?.items ?? [])
      .map((entry) => {
        const itemId = String(entry.item);
        const info = resolveItemEnrichment(itemId);
        const winRate = entry.games > 0 ? entry.wins / entry.games : 0;
        const controlWinRate =
          entry.control && entry.control.games > 0
            ? entry.control.wins / entry.control.games
            : fatedBaselineWr;
        return {
          id: itemId,
          name: entry.name || info.name,
          iconUrl: info.iconUrl,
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
      snapshotAt: this.snapshotAt || undefined,
      totalMatches: this.totalMatches || undefined,
      equipGames: equipGames || undefined,
      heroWinRate: champion.winRate,
      heroRank: champion.rank,
      heroGames: champion.games,
      augments: buckets,
      coreBuilds,
      spells,
      topItems,
      boots: boots.length > 0 ? boots : undefined,
      starterItems: starterItems.length > 0 ? starterItems : undefined,
      fatedWeaponItems: fatedWeaponItems.length > 0 ? fatedWeaponItems : undefined,
    };
  }
}
