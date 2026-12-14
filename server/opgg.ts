import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  ChampionInfo,
  OpggHeroBuildData,
  OpggItemComboEntry,
  OpggSingleItemEntry,
  OpggSkillMasteryEntry,
  OpggSkillOrderEntry,
  SkillKey,
} from '../shared/types.js';

const OPGG_TTL_MS = 6 * 60 * 60 * 1000;
const OPGG_SCHEMA_VERSION = 1;

const VALID_SKILL_KEYS = new Set<SkillKey>(['Q', 'W', 'E', 'R']);

function toSkillKey(raw: unknown): SkillKey | null {
  const s = String(raw ?? '').trim().toUpperCase();
  return VALID_SKILL_KEYS.has(s as SkillKey) ? (s as SkillKey) : null;
}

function toSkillArray(raw: unknown): SkillKey[] {
  if (!Array.isArray(raw)) return [];
  const out: SkillKey[] = [];
  for (const item of raw) {
    const k = toSkillKey(item);
    if (k) out.push(k);
  }
  return out;
}

function safeRate(win: number, play: number): number {
  if (!Number.isFinite(play) || play <= 0) return 0;
  return Math.max(0, Math.min(1, win / play));
}

function mapSkillOrderList(raw: unknown): OpggSkillOrderEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: OpggSkillOrderEntry[] = [];
  for (const entry of raw) {
    const o = (entry ?? {}) as Record<string, unknown>;
    const order = toSkillArray(o.order);
    const play = Number(o.play) || 0;
    const win = Number(o.win) || 0;
    const pickRate = Number(o.pick_rate) || 0;
    if (order.length < 6 || play <= 0) continue;
    out.push({
      order: order.slice(0, 18),
      play,
      win,
      winRate: safeRate(win, play),
      pickRate,
    });
  }
  return out.sort((a, b) => b.play - a.play);
}

function mapItemComboList(raw: unknown): OpggItemComboEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: OpggItemComboEntry[] = [];
  for (const entry of raw) {
    const o = (entry ?? {}) as Record<string, unknown>;
    const ids = Array.isArray(o.ids)
      ? o.ids.map((x) => String(x)).filter((s) => /^\d+$/.test(s))
      : [];
    const play = Number(o.play) || 0;
    const win = Number(o.win) || 0;
    const pickRate = Number(o.pick_rate) || 0;
    if (ids.length === 0 || play <= 0) continue;
    out.push({
      ids,
      play,
      win,
      winRate: safeRate(win, play),
      pickRate,
    });
  }
  return out.sort((a, b) => b.play - a.play);
}

function mapSingleItemList(raw: unknown): OpggSingleItemEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: OpggSingleItemEntry[] = [];
  for (const entry of raw) {
    const o = (entry ?? {}) as Record<string, unknown>;
    const ids = Array.isArray(o.ids)
      ? o.ids.map((x) => String(x)).filter((s) => /^\d+$/.test(s))
      : typeof o.id === 'number' || typeof o.id === 'string'
        ? [String(o.id)]
        : [];
    const id = ids[0];
    const play = Number(o.play) || 0;
    const win = Number(o.win) || 0;
    const pickRate = Number(o.pick_rate) || 0;
    if (!id || play <= 0) continue;
    out.push({
      id,
      play,
      win,
      winRate: safeRate(win, play),
      pickRate,
    });
  }
  return out.sort((a, b) => b.play - a.play);
}

/**
 * Parses raw OP.GG champion ARAM telemetry response into clean HexWing structures.
 */
export function parseOpggAramPayload(
  championId: number,
  payload: unknown,
): OpggHeroBuildData | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as {
    data?: Record<string, unknown>;
    meta?: { version?: string; cached_at?: string };
  };
  const data = root.data;
  if (!data || typeof data !== 'object') return null;

  const patch = String(root.meta?.version ?? '').trim();
  const cachedAt = typeof root.meta?.cached_at === 'string' ? root.meta.cached_at : undefined;

  const rawMasteries = Array.isArray(data.skill_masteries) ? data.skill_masteries : [];
  const skillMasteries: OpggSkillMasteryEntry[] = [];
  for (const raw of rawMasteries) {
    const o = (raw ?? {}) as Record<string, unknown>;
    const ids = toSkillArray(o.ids);
    const play = Number(o.play) || 0;
    const win = Number(o.win) || 0;
    const pickRate = Number(o.pick_rate) || 0;
    if (ids.length < 2 || play <= 0) continue;
    skillMasteries.push({
      ids,
      play,
      win,
      winRate: safeRate(win, play),
      pickRate,
      builds: mapSkillOrderList(o.builds).slice(0, 3),
    });
  }
  skillMasteries.sort((a, b) => b.play - a.play);

  const skillOrders = mapSkillOrderList(data.skills).slice(0, 5);

  const rawEvolves = Array.isArray(data.skill_evolves) ? data.skill_evolves : [];
  const skillEvolves = rawEvolves
    .map((ev) => {
      const o = (ev ?? {}) as Record<string, unknown>;
      const ids = toSkillArray(o.ids);
      const play = Number(o.play) || 0;
      const win = Number(o.win) || 0;
      const pickRate = Number(o.pick_rate) || 0;
      return { ids, play, win, winRate: safeRate(win, play), pickRate };
    })
    .filter((e) => e.ids.length >= 2 && e.play > 0)
    .sort((a, b) => b.play - a.play)
    .slice(0, 3);

  const starterItems = mapItemComboList(data.starter_items).slice(0, 4);
  const boots = mapSingleItemList(data.boots).slice(0, 4);
  const coreItems = mapItemComboList(data.core_items).slice(0, 5);
  const lastItems = mapSingleItemList(data.last_items).slice(0, 12);
  const summonerSpells = mapItemComboList(data.summoner_spells).slice(0, 3);

  if (
    skillMasteries.length === 0 &&
    skillOrders.length === 0 &&
    coreItems.length === 0 &&
    boots.length === 0
  ) {
    return null;
  }

  return {
    championId,
    patch,
    cachedAt,
    sourceMode: 'aram',
    skillMasteries: skillMasteries.slice(0, 4),
    skillOrders,
    skillEvolves: skillEvolves.length > 0 ? skillEvolves : undefined,
    starterItems,
    boots,
    coreItems,
    lastItems,
    summonerSpells,
  };
}

interface CachedOpggFile {
  schemaVersion: number;
  fetchedAt: number;
  data: OpggHeroBuildData;
}

export function normalizeMajorMinorPatch(version?: string): string {
  if (!version) return '';
  const m = String(version).trim().match(/^(\d+\.\d+)/);
  return m ? m[1] : String(version).trim();
}

export class OpggBuildStore {
  private readonly cacheDir: string;
  private readonly memory = new Map<number, CachedOpggFile>();
  private readonly inFlight = new Map<number, Promise<OpggHeroBuildData | null>>();
  private offlineMode = false;
  private latestPatch = '';
  private expectedPatch = '';

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.cacheDir = path.join(resolvedDir, 'cache', 'opgg');
  }

  setOfflineMode(enabled: boolean): void {
    this.offlineMode = Boolean(enabled);
  }

  setExpectedPatch(patch: string): void {
    const norm = normalizeMajorMinorPatch(patch);
    if (norm) this.expectedPatch = norm;
  }

  getLatestPatch(): string {
    return this.latestPatch;
  }

  async getCachedCount(): Promise<number> {
    try {
      const files = await readdir(this.cacheDir);
      return files.filter((f) => f.endsWith('.json')).length;
    } catch {
      return 0;
    }
  }

  private isEntryFresh(entry: CachedOpggFile): boolean {
    if (entry.schemaVersion !== OPGG_SCHEMA_VERSION) return false;
    if (Date.now() - (entry.fetchedAt || 0) >= OPGG_TTL_MS) return false;
    if (this.expectedPatch && entry.data.patch) {
      const entryPatch = normalizeMajorMinorPatch(entry.data.patch);
      if (entryPatch && entryPatch !== this.expectedPatch) {
        return false;
      }
    }
    return true;
  }

  async getHeroData(champion: ChampionInfo): Promise<OpggHeroBuildData | null> {
    const id = champion.id;
    const mem = this.memory.get(id);
    if (mem && (this.offlineMode || this.isEntryFresh(mem))) {
      return mem.data;
    }

    let staleData: OpggHeroBuildData | null = mem?.data ?? null;
    if (!staleData) {
      try {
        const raw = await readFile(path.join(this.cacheDir, `${id}.json`), 'utf8');
        const parsed = JSON.parse(raw) as CachedOpggFile;
        if (parsed?.data) {
          this.memory.set(id, parsed);
          if (parsed.data.patch && !this.latestPatch) {
            this.latestPatch = parsed.data.patch;
          }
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

    const existing = this.inFlight.get(id);
    if (existing) {
      return staleData ?? existing;
    }

    const promise = this.fetchAndCache(champion)
      .then((fresh) => fresh ?? staleData)
      .catch(() => staleData)
      .finally(() => {
        this.inFlight.delete(id);
      });
    this.inFlight.set(id, promise);

    // Serve disk cache immediately while refreshing in background when stale.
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

  private async fetchAndCache(champion: ChampionInfo): Promise<OpggHeroBuildData | null> {
    const urls = [
      `https://lol-api-champion.op.gg/api/global/champions/aram/${champion.id}/none`,
      `https://lol-api-champion.op.gg/api/kr/champions/aram/${champion.id}/none`,
    ];

    for (const url of urls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) HexWing/1.13.0',
          },
        });
        if (!res.ok) continue;
        const json = (await res.json()) as unknown;
        const parsed = parseOpggAramPayload(champion.id, json);
        if (!parsed) continue;

        if (parsed.patch) {
          this.latestPatch = parsed.patch;
        }
        const entry: CachedOpggFile = {
          schemaVersion: OPGG_SCHEMA_VERSION,
          fetchedAt: Date.now(),
          data: parsed,
        };
        this.memory.set(champion.id, entry);
        await mkdir(this.cacheDir, { recursive: true });
        await writeFile(
          path.join(this.cacheDir, `${champion.id}.json`),
          JSON.stringify(entry),
          'utf8',
        );
        return parsed;
      } catch {
        // Try next region mirror.
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }
}
