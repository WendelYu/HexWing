import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AugmentRarity,
  CCHappyAugment,
  CCHappyGuide,
  CCHappyHeroData,
  CCHappyItem,
  CCHappyItemGroup,
  CCHappySpell,
  ChampionInfo,
} from '../shared/types.js';

const CCHAPPY_TTL_MS = 6 * 60 * 60 * 1000;
const CCHAPPY_SCHEMA_VERSION = 3;
const WRAPPER_TAGS = new Set(['ShallowReactive', 'Reactive', 'Ref', 'Set']);

/**
 * Decodes Nuxt 3 flat-index `_payload.json` arrays into plain JS objects.
 */
export function decodeNuxtPayload(raw: unknown[]): unknown {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cache = new Map<number, unknown>();

  const decodeAt = (idx: unknown): unknown => {
    if (typeof idx !== 'number') return idx;
    if (idx < 0 || idx >= raw.length) return undefined;
    if (cache.has(idx)) return cache.get(idx);

    const val = raw[idx];
    if (val === null || typeof val !== 'object') {
      return val;
    }

    if (Array.isArray(val)) {
      if (typeof val[0] === 'string' && WRAPPER_TAGS.has(val[0])) {
        if (val[0] === 'Set') {
          const outSet: unknown[] = [];
          cache.set(idx, outSet);
          for (let i = 1; i < val.length; i++) {
            outSet.push(decodeAt(val[i]));
          }
          return outSet;
        }
        const resolved = decodeAt(val[1]);
        cache.set(idx, resolved);
        return resolved;
      }

      const outArr: unknown[] = [];
      cache.set(idx, outArr);
      for (const item of val) {
        outArr.push(decodeAt(item));
      }
      return outArr;
    }

    const outObj: Record<string, unknown> = {};
    cache.set(idx, outObj);
    for (const [k, v] of Object.entries(val)) {
      outObj[k] = decodeAt(v);
    }
    return outObj;
  };

  return decodeAt(0);
}

function normalizeRarity(raw: unknown): AugmentRarity {
  const s = String(raw || '').toLowerCase();
  if (s.includes('prismatic')) return 'prismatic';
  if (s.includes('gold')) return 'gold';
  return 'silver';
}

function mapItems(list: unknown): CCHappyItem[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const o = (item ?? {}) as Record<string, unknown>;
      return {
        id: Number(o.id) || 0,
        name: String(o.name ?? ''),
        iconUrl: String(o.iconUrl ?? ''),
        price: typeof o.price === 'number' ? o.price : undefined,
        description: typeof o.description === 'string' ? o.description : undefined,
        tip: typeof o.tip === 'string' && o.tip.trim() ? o.tip.trim() : undefined,
      };
    })
    .filter((i) => i.name.length > 0);
}

function mapItemGroups(list: unknown): CCHappyItemGroup[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((raw, idx) => {
      const o = (raw ?? {}) as Record<string, unknown>;
      const opt = (o.optionalGroup ?? {}) as Record<string, unknown>;
      const optionalItems = mapItems(opt.items ?? o.optionalItems);
      return {
        id: String(o.id ?? `group-${idx}`),
        title: String(o.title ?? '推荐出装').trim() || '推荐出装',
        items: mapItems(o.items),
        optionalTitle:
          typeof opt.title === 'string' && opt.title.trim() ? opt.title.trim() : undefined,
        optionalItems,
      };
    })
    .filter((grp) => grp.items.length > 0);
}

function mapSpells(list: unknown): CCHappySpell[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((sp) => {
      const o = (sp ?? {}) as Record<string, unknown>;
      return {
        id: Number(o.id) || 0,
        key: String(o.key ?? ''),
        name: String(o.name ?? ''),
        iconUrl: String(o.iconUrl ?? ''),
      };
    })
    .filter((s) => s.name.length > 0);
}

function mapAugments(list: unknown, fallbackRarity?: AugmentRarity): CCHappyAugment[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((aug) => {
      const o = (aug ?? {}) as Record<string, unknown>;
      return {
        id: Number(o.id) || 0,
        name: String(o.name ?? ''),
        iconUrl: String(o.iconUrl ?? ''),
        rarity: o.rarity ? normalizeRarity(o.rarity) : (fallbackRarity ?? 'silver'),
        description: typeof o.description === 'string' ? o.description : undefined,
        gameplay: typeof o.gameplay === 'string' && o.gameplay.trim() ? o.gameplay.trim() : undefined,
        hasGameplay: Boolean(o.hasGameplay),
        isMustPick: Boolean(o.isMustPick || o.mustPick || o.recommended),
      };
    })
    .filter((a) => a.name.length > 0);
}

interface CachedCCHappyFile {
  schemaVersion?: number;
  patch?: string;
  fetchedAt: number;
  data: CCHappyHeroData;
}

export class CCHappyStore {
  private readonly cacheDir: string;
  private readonly memory = new Map<string, CachedCCHappyFile>();
  private readonly inFlight = new Map<string, Promise<CCHappyHeroData | null>>();
  private offlineMode = false;
  private expectedPatch = '';

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(resolvedDir, 'cache', 'cchappy');
  }

  setOfflineMode(enabled: boolean): void {
    this.offlineMode = Boolean(enabled);
  }

  setExpectedPatch(patch: string): void {
    const m = String(patch || '').trim().match(/^(\d+\.\d+)/);
    const norm = m ? m[1] : String(patch || '').trim();
    if (norm) this.expectedPatch = norm;
  }

  private isEntryFresh(entry: CachedCCHappyFile): boolean {
    if (entry.schemaVersion !== CCHAPPY_SCHEMA_VERSION) return false;
    if (Date.now() - (entry.fetchedAt || 0) >= CCHAPPY_TTL_MS) return false;
    if (this.expectedPatch && entry.patch && entry.patch !== this.expectedPatch) {
      return false;
    }
    return true;
  }

  getCacheDir(): string {
    return this.cacheDir;
  }

  async getCachedCount(): Promise<number> {
    try {
      const files = await readdir(this.cacheDir);
      return files.filter((f) => f.endsWith('.json')).length;
    } catch {
      return 0;
    }
  }

  async getHeroData(champion: ChampionInfo): Promise<CCHappyHeroData | null> {
    const slug = champion.slug;
    const mem = this.memory.get(slug);
    if (mem && (this.offlineMode || this.isEntryFresh(mem))) {
      return mem.data;
    }

    let staleData: CCHappyHeroData | null = mem?.data ?? null;
    if (!staleData) {
      try {
        const raw = await readFile(path.join(this.cacheDir, `${slug}.json`), 'utf8');
        const parsed = JSON.parse(raw) as CachedCCHappyFile;
        if (parsed?.data) {
          this.memory.set(slug, parsed);
          if (this.offlineMode || this.isEntryFresh(parsed)) {
            return parsed.data;
          }
          staleData = parsed.data;
        }
      } catch {
        // Disk cache miss.
      }
    }

    if (this.offlineMode) {
      return staleData;
    }

    const existing = this.inFlight.get(slug);
    if (existing) {
      return staleData ?? existing;
    }

    const promise = this.fetchAndCache(champion)
      .then((fresh) => fresh ?? staleData)
      .catch(() => staleData)
      .finally(() => {
        this.inFlight.delete(slug);
      });
    this.inFlight.set(slug, promise);

    // Local-first stale-while-revalidate: serve disk cache immediately and refresh silently.
    if (staleData) {
      return staleData;
    }
    return promise;
  }

  async syncHero(champion: ChampionInfo): Promise<boolean> {
    try {
      const res = await this.fetchAndCache(champion);
      return Boolean(res);
    } catch {
      return false;
    }
  }

  private async fetchAndCache(champion: ChampionInfo): Promise<CCHappyHeroData | null> {
    const slug = champion.slug;
    const url = `https://cchappy.top/heroes/${encodeURIComponent(slug)}/_payload.json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'HexWing/1.3.0',
        },
      });
      if (!res.ok) return null;
      const rawArr = (await res.json()) as unknown[];
      const decoded = decodeNuxtPayload(rawArr) as { data?: Record<string, unknown> } | null;
      const dataMap = decoded?.data;
      if (!dataMap) return null;

      const exactKey = `hero-detail-${slug}`;
      const detailEntry =
        (dataMap[exactKey] as { data?: Record<string, unknown> } | undefined) ??
        (Object.entries(dataMap).find(([k]) => k.startsWith('hero-detail-'))?.[1] as
          | { data?: Record<string, unknown> }
          | undefined);

      const heroObj = detailEntry?.data;
      const config = (heroObj?.config ?? {}) as Record<string, unknown>;
      const rawGuides = Array.isArray(config.buildGuides) ? config.buildGuides : [];

      const guides: CCHappyGuide[] = rawGuides.map((g, idx) => {
        const go = (g ?? {}) as Record<string, unknown>;
        const itemGroups = mapItemGroups(go.itemGroups);
        return {
          id: String(go.id ?? `guide-${idx}`),
          name: String(go.name ?? '常规出装'),
          primarySkill: typeof go.primarySkill === 'string' ? go.primarySkill : undefined,
          secondarySkill: typeof go.secondarySkill === 'string' ? go.secondarySkill : undefined,
          pentakillFirstSkill:
            typeof go.pentakillFirstSkill === 'string' && go.pentakillFirstSkill.trim()
              ? go.pentakillFirstSkill.trim()
              : undefined,
          pentakillSecondSkill:
            typeof go.pentakillSecondSkill === 'string' && go.pentakillSecondSkill.trim()
              ? go.pentakillSecondSkill.trim()
              : undefined,
          notes:
            typeof go.notes === 'string' && go.notes.trim() ? go.notes.trim() : undefined,
          startingItems: mapItems(go.startingItems),
          summonerSpells: mapSpells(go.summonerSpells),
          coreItems: mapItems(go.coreItems),
          optionalItems: mapItems(go.optionalItems),
          itemGroups: itemGroups.length > 0 ? itemGroups : undefined,
          prismaticAugments: mapAugments(go.prismaticAugments, 'prismatic'),
          goldAugments: mapAugments(go.goldAugments, 'gold'),
          silverAugments: mapAugments(go.silverAugments, 'silver'),
          trapAugments: mapAugments(go.trapAugments),
        };
      });

      const result: CCHappyHeroData = {
        championId: String(heroObj?.championId ?? champion.alias),
        slug,
        rank: typeof config.rank === 'number' ? config.rank : undefined,
        winRate: typeof config.winRate === 'number' ? config.winRate : undefined,
        tier: typeof config.tier === 'string' ? config.tier : undefined,
        statsUpdateTime:
          typeof config.statsUpdateTime === 'string' ? config.statsUpdateTime : undefined,
        guides,
      };

      const entry: CachedCCHappyFile = {
        schemaVersion: CCHAPPY_SCHEMA_VERSION,
        patch: this.expectedPatch || undefined,
        fetchedAt: Date.now(),
        data: result,
      };
      this.memory.set(slug, entry);
      await mkdir(this.cacheDir, { recursive: true });
      await writeFile(
        path.join(this.cacheDir, `${slug}.json`),
        JSON.stringify(entry),
        'utf8',
      );
      return result;
    } finally {
      clearTimeout(timer);
    }
  }
}
