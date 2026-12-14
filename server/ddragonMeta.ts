import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ChampionInfo, ChampionSpellMeta, RichItemMeta, SkillKey } from '../shared/types.js';
import { fetchJsonWithTimeout } from './aramhexFetch.js';

const ITEMS_TTL_MS = 24 * 60 * 60 * 1000;
const SPELLS_TTL_MS = 24 * 60 * 60 * 1000;
const ITEMS_SCHEMA_VERSION = 1;
const SPELLS_SCHEMA_VERSION = 1;

const SKILL_KEYS: SkillKey[] = ['Q', 'W', 'E', 'R'];

/**
 * Strips Riot DDragon HTML/XML markup into readable plain Chinese text.
 */
export function cleanRiotRichText(raw?: string): { statsText?: string; description?: string } {
  if (!raw || typeof raw !== 'string') return {};
  const statsMatch = raw.match(/<stats>([\s\S]*?)<\/stats>/i);
  const stripHtml = (s: string) =>
    s
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<passive>([^<]*)<\/passive>/gi, '【$1】')
      .replace(/<active>([^<]*)<\/active>/gi, '【主动·$1】')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+/g, ' ')
      .trim();

  const statsText = statsMatch
    ? stripHtml(statsMatch[1])
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' · ')
    : undefined;

  const restRaw = statsMatch ? raw.replace(statsMatch[0], '') : raw;
  const description = stripHtml(restRaw) || undefined;

  return {
    statsText: statsText || undefined,
    description,
  };
}

interface CachedItemsFile {
  schemaVersion: number;
  version: string;
  fetchedAt: number;
  items: Record<string, RichItemMeta>;
}

interface CachedChampionSpellsFile {
  schemaVersion: number;
  version: string;
  fetchedAt: number;
  spells: ChampionSpellMeta[];
}

interface DDragonItemRaw {
  name?: string;
  plaintext?: string;
  description?: string;
  tags?: string[];
  gold?: { total?: number };
  image?: { full?: string };
}

interface DDragonChampionDetailRaw {
  data?: Record<
    string,
    {
      spells?: Array<{
        id?: string;
        name?: string;
        description?: string;
        cooldownBurn?: string;
        image?: { full?: string };
      }>;
    }
  >;
}

export class DDragonMetaStore {
  private readonly cacheDir: string;
  private readonly itemsCachePath: string;
  private readonly spellsCacheDir: string;
  private itemsVersion = '';
  private items: Record<string, RichItemMeta> = {};
  private itemsRefreshPromise: Promise<void> | null = null;
  private spellsMemory = new Map<string, CachedChampionSpellsFile>();
  private spellsInFlight = new Map<string, Promise<ChampionSpellMeta[]>>();
  private offlineMode = false;

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(resolvedDir, 'cache');
    this.itemsCachePath = path.join(this.cacheDir, 'ddragon-items.json');
    this.spellsCacheDir = path.join(this.cacheDir, 'spells');
  }

  setOfflineMode(enabled: boolean): void {
    this.offlineMode = Boolean(enabled);
  }

  async init(targetVersion: string): Promise<void> {
    await mkdir(this.cacheDir, { recursive: true });
    let loadedFresh = false;
    try {
      const raw = await readFile(this.itemsCachePath, 'utf8');
      const parsed = JSON.parse(raw) as CachedItemsFile;
      if (parsed?.items && Object.keys(parsed.items).length > 100) {
        this.itemsVersion = parsed.version || '';
        this.items = parsed.items;
        loadedFresh =
          parsed.schemaVersion === ITEMS_SCHEMA_VERSION &&
          (!targetVersion || parsed.version === targetVersion) &&
          Date.now() - (parsed.fetchedAt || 0) < ITEMS_TTL_MS;
      }
    } catch {
      // Cache miss on first run.
    }

    if (!loadedFresh && !this.offlineMode && targetVersion) {
      void this.refreshItems(targetVersion).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[DDragonMeta] 后台同步装备词条失败（继续使用缓存）: ${msg}`);
      });
    }
  }

  async refreshItems(version: string): Promise<number> {
    if (!version) return Object.keys(this.items).length;
    if (this.itemsRefreshPromise) {
      await this.itemsRefreshPromise;
      return Object.keys(this.items).length;
    }

    this.itemsRefreshPromise = (async () => {
      const url = `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(version)}/data/zh_CN/item.json`;
      const raw = await fetchJsonWithTimeout<{ data?: Record<string, DDragonItemRaw> }>(url, 12000);
      const dataMap = raw?.data;
      if (!dataMap || Object.keys(dataMap).length < 100) {
        throw new Error('DDragon item.json returned empty data');
      }

      const next: Record<string, RichItemMeta> = {};
      for (const [id, entry] of Object.entries(dataMap)) {
        const name = String(entry.name ?? '').trim();
        if (!name) continue;
        const cleaned = cleanRiotRichText(entry.description);
        const iconFile = entry.image?.full || `${id}.png`;
        next[id] = {
          id,
          name,
          iconUrl: `https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${iconFile}`,
          price: typeof entry.gold?.total === 'number' ? entry.gold.total : undefined,
          types: Array.isArray(entry.tags) ? entry.tags : undefined,
          statsText: cleaned.statsText,
          description: cleaned.description || entry.plaintext || undefined,
        };
      }

      this.itemsVersion = version;
      this.items = next;

      await mkdir(this.cacheDir, { recursive: true });
      await writeFile(
        this.itemsCachePath,
        JSON.stringify({
          schemaVersion: ITEMS_SCHEMA_VERSION,
          version,
          fetchedAt: Date.now(),
          items: next,
        } satisfies CachedItemsFile),
        'utf8',
      );
      console.log(`[DDragonMeta] 已同步 ${version} 装备词条库 (${Object.keys(next).length} 件)`);
    })().finally(() => {
      this.itemsRefreshPromise = null;
    });

    await this.itemsRefreshPromise;
    return Object.keys(this.items).length;
  }

  getItemMeta(id: string | number): RichItemMeta | undefined {
    const key = String(id);
    if (this.items[key]) return this.items[key];
    // Arena / Mayhem variant IDs sometimes prefix 12xxxx or 22xxxx over base 4-digit IDs
    if (key.length === 6 && (key.startsWith('12') || key.startsWith('22') || key.startsWith('32'))) {
      const base = key.slice(2);
      if (this.items[base]) {
        return { ...this.items[base], id: key };
      }
    }
    return undefined;
  }

  pickItemMetaMap(ids: ReadonlyArray<string | number>): Record<string, RichItemMeta> {
    const out: Record<string, RichItemMeta> = {};
    for (const rawId of ids) {
      const key = String(rawId);
      if (out[key]) continue;
      const meta = this.getItemMeta(key);
      if (meta) out[key] = meta;
    }
    return out;
  }

  getItemsVersion(): string {
    return this.itemsVersion;
  }

  async getChampionSpells(champion: ChampionInfo, version: string): Promise<ChampionSpellMeta[]> {
    const slug = champion.slug;
    const mem = this.spellsMemory.get(slug);
    if (
      mem &&
      (this.offlineMode ||
        (mem.schemaVersion === SPELLS_SCHEMA_VERSION &&
          (!version || mem.version === version) &&
          Date.now() - mem.fetchedAt < SPELLS_TTL_MS))
    ) {
      return mem.spells;
    }

    let staleSpells: ChampionSpellMeta[] | null = mem?.spells ?? null;
    if (!staleSpells) {
      try {
        const raw = await readFile(path.join(this.spellsCacheDir, `${slug}.json`), 'utf8');
        const parsed = JSON.parse(raw) as CachedChampionSpellsFile;
        if (Array.isArray(parsed?.spells) && parsed.spells.length > 0) {
          this.spellsMemory.set(slug, parsed);
          if (
            this.offlineMode ||
            (parsed.schemaVersion === SPELLS_SCHEMA_VERSION &&
              (!version || parsed.version === version) &&
              Date.now() - parsed.fetchedAt < SPELLS_TTL_MS)
          ) {
            return parsed.spells;
          }
          staleSpells = parsed.spells;
        }
      } catch {
        // Disk cache miss.
      }
    }

    if (this.offlineMode || !version) {
      return staleSpells ?? [];
    }

    const existing = this.spellsInFlight.get(slug);
    if (existing) {
      return staleSpells ?? existing;
    }

    const promise = this.fetchAndCacheChampionSpells(champion, version)
      .then((fresh) => (fresh.length > 0 ? fresh : (staleSpells ?? [])))
      .catch(() => staleSpells ?? [])
      .finally(() => {
        this.spellsInFlight.delete(slug);
      });
    this.spellsInFlight.set(slug, promise);

    if (staleSpells) {
      return staleSpells;
    }
    return promise;
  }

  private async fetchAndCacheChampionSpells(
    champion: ChampionInfo,
    version: string,
  ): Promise<ChampionSpellMeta[]> {
    const url = `https://ddragon.leagueoflegends.com/cdn/${encodeURIComponent(version)}/data/zh_CN/champion/${encodeURIComponent(champion.alias)}.json`;
    const raw = await fetchJsonWithTimeout<DDragonChampionDetailRaw>(url, 8000);
    const champData = raw?.data?.[champion.alias] ?? Object.values(raw?.data ?? {})[0];
    const rawSpells = champData?.spells ?? [];
    if (rawSpells.length === 0) return [];

    const spells: ChampionSpellMeta[] = rawSpells.slice(0, 4).map((sp, idx) => {
      const key = SKILL_KEYS[idx] ?? 'Q';
      const cleaned = cleanRiotRichText(sp.description);
      const imgFile = sp.image?.full || `${sp.id || `${champion.alias}${key}`}.png`;
      return {
        key,
        id: sp.id || `${champion.alias}${key}`,
        name: String(sp.name || key).trim(),
        iconUrl: `https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${imgFile}`,
        description: cleaned.description || cleaned.statsText,
        cooldown: sp.cooldownBurn && sp.cooldownBurn !== '0' ? sp.cooldownBurn : undefined,
      };
    });

    const entry: CachedChampionSpellsFile = {
      schemaVersion: SPELLS_SCHEMA_VERSION,
      version,
      fetchedAt: Date.now(),
      spells,
    };
    this.spellsMemory.set(champion.slug, entry);
    await mkdir(this.spellsCacheDir, { recursive: true });
    await writeFile(
      path.join(this.spellsCacheDir, `${champion.slug}.json`),
      JSON.stringify(entry),
      'utf8',
    );
    return spells;
  }
}
