import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizePlatformId, normalizeRiotIdQuery, resolveRegionName } from '../shared/regions.js';
import type { SavedAccountItem, SummonerProfilePayload } from '../shared/types.js';

const MAX_SAVED_ACCOUNTS = 30;

function makeAccountId(platformId: string | undefined, puuid: string | undefined, query: string): string {
  const shard = platformId || 'UNBOUND';
  if (puuid && puuid.trim()) {
    return `${shard}::puuid:${puuid.trim().toLowerCase()}`;
  }
  return `${shard}::q:${normalizeRiotIdQuery(query).toLowerCase()}`;
}

export class SavedAccountStore {
  private readonly filePath: string;
  private readonly dataDir: string;
  private accounts: SavedAccountItem[] = [];

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.filePath = path.join(this.dataDir, 'saved-accounts.json');
  }

  async init(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        this.accounts = parsed
          .map((item) => this.sanitize(item))
          .filter((item): item is SavedAccountItem => item !== null)
          .slice(0, MAX_SAVED_ACCOUNTS);
      }
    } catch {
      this.accounts = [];
    }
  }

  private sanitize(raw: unknown): SavedAccountItem | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Partial<SavedAccountItem>;
    const query = normalizeRiotIdQuery(String(obj.query || obj.label || '').trim());
    const label = String(obj.label || query).trim();
    if (!query || !label) return null;
    const platformId = normalizePlatformId(obj.platformId);
    const regionName =
      (platformId ? resolveRegionName(platformId) : undefined) ||
      (typeof obj.regionName === 'string' && obj.regionName.trim() ? obj.regionName.trim() : undefined);
    const puuid = typeof obj.puuid === 'string' && obj.puuid.trim() ? obj.puuid.trim() : undefined;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : makeAccountId(platformId, puuid, query);

    return {
      id,
      label,
      query,
      puuid,
      platformId,
      regionName,
      note: typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim().slice(0, 40) : undefined,
      profileIconId: typeof obj.profileIconId === 'number' ? obj.profileIconId : undefined,
      profileIconUrl: typeof obj.profileIconUrl === 'string' ? obj.profileIconUrl : undefined,
      lastMmr: typeof obj.lastMmr === 'number' && Number.isFinite(obj.lastMmr) ? Math.round(obj.lastMmr) : undefined,
      lastTierCn: typeof obj.lastTierCn === 'string' ? obj.lastTierCn : undefined,
      hextechGames: typeof obj.hextechGames === 'number' ? obj.hextechGames : undefined,
      hextechWinRate: typeof obj.hextechWinRate === 'number' ? obj.hextechWinRate : undefined,
      updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : undefined,
    };
  }

  private async persist(): Promise<void> {
    try {
      await mkdir(this.dataDir, { recursive: true });
      await writeFile(this.filePath, JSON.stringify(this.accounts, null, 2), 'utf8');
    } catch {
      // Non-fatal persistence failure.
    }
  }

  getAll(): SavedAccountItem[] {
    return this.accounts.map((a) => ({ ...a }));
  }

  private findMatchIndex(candidate: {
    id?: string;
    puuid?: string;
    query?: string;
    platformId?: string;
  }): number {
    const normPlat = normalizePlatformId(candidate.platformId);
    const normQuery = candidate.query ? normalizeRiotIdQuery(candidate.query).toLowerCase() : '';
    const normPuuid = candidate.puuid?.trim().toLowerCase() || '';

    if (candidate.id) {
      const byId = this.accounts.findIndex((a) => a.id === candidate.id);
      if (byId >= 0) return byId;
    }

    return this.accounts.findIndex((a) => {
      const aPlat = normalizePlatformId(a.platformId);
      // Match strictly within same region when both have a bound region;
      // also upgrade legacy unbound entries that match the exact puuid/query.
      const compatibleRegion =
        (normPlat && aPlat && normPlat === aPlat) ||
        (!aPlat && Boolean(normPlat)) ||
        (!normPlat && !aPlat);
      if (!compatibleRegion) return false;
      if (normPuuid && a.puuid && a.puuid.toLowerCase() === normPuuid) return true;
      if (normQuery && normalizeRiotIdQuery(a.query).toLowerCase() === normQuery) return true;
      return false;
    });
  }

  async upsert(input: Partial<SavedAccountItem>): Promise<SavedAccountItem[]> {
    const query = normalizeRiotIdQuery(String(input.query || input.label || '').trim());
    if (!query) {
      throw new Error('请输入有效的游戏名称#编号');
    }
    const label = String(input.label || query).trim();
    const platformId = normalizePlatformId(input.platformId);
    const regionName = platformId ? resolveRegionName(platformId) : undefined;
    const puuid = typeof input.puuid === 'string' && input.puuid.trim() ? input.puuid.trim() : undefined;

    const idx = this.findMatchIndex({
      id: input.id,
      puuid,
      query,
      platformId,
    });

    if (idx >= 0) {
      const prev = this.accounts[idx];
      const finalPlat = platformId ?? prev.platformId;
      const finalPuuid = puuid ?? prev.puuid;
      const updated: SavedAccountItem = {
        ...prev,
        id: makeAccountId(finalPlat, finalPuuid, query),
        label,
        query,
        puuid: finalPuuid,
        platformId: finalPlat,
        regionName: finalPlat ? resolveRegionName(finalPlat) : prev.regionName,
        note: input.note !== undefined ? (input.note.trim().slice(0, 40) || undefined) : prev.note,
        profileIconId: input.profileIconId ?? prev.profileIconId,
        profileIconUrl: input.profileIconUrl ?? prev.profileIconUrl,
        lastMmr: input.lastMmr ?? prev.lastMmr,
        lastTierCn: input.lastTierCn ?? prev.lastTierCn,
        hextechGames: input.hextechGames ?? prev.hextechGames,
        hextechWinRate: input.hextechWinRate ?? prev.hextechWinRate,
        updatedAt: input.updatedAt ?? Date.now(),
      };
      this.accounts.splice(idx, 1);
      this.accounts.unshift(updated);
    } else {
      if (this.accounts.length >= MAX_SAVED_ACCOUNTS) {
        throw new Error(`最多保存 ${MAX_SAVED_ACCOUNTS} 个账号，请先移除不常用的账号`);
      }
      const created: SavedAccountItem = {
        id: makeAccountId(platformId, puuid, query),
        label,
        query,
        puuid,
        platformId,
        regionName,
        note: input.note?.trim().slice(0, 40) || undefined,
        profileIconId: input.profileIconId,
        profileIconUrl: input.profileIconUrl,
        lastMmr: input.lastMmr,
        lastTierCn: input.lastTierCn,
        hextechGames: input.hextechGames,
        hextechWinRate: input.hextechWinRate,
        updatedAt: input.updatedAt ?? Date.now(),
      };
      this.accounts.unshift(created);
    }

    await this.persist();
    return this.getAll();
  }

  async updateAccount(
    id: string,
    patch: { platformId?: string; note?: string; label?: string },
  ): Promise<SavedAccountItem[]> {
    const idx = this.accounts.findIndex((a) => a.id === id);
    if (idx < 0) {
      throw new Error('未找到该收藏账号');
    }
    const prev = this.accounts[idx];
    const nextPlat =
      patch.platformId !== undefined ? normalizePlatformId(patch.platformId) : prev.platformId;
    const nextLabel =
      patch.label !== undefined && patch.label.trim() ? patch.label.trim() : prev.label;
    const nextNote =
      patch.note !== undefined ? (patch.note.trim().slice(0, 40) || undefined) : prev.note;

    this.accounts[idx] = {
      ...prev,
      id: makeAccountId(nextPlat, prev.puuid, prev.query),
      label: nextLabel,
      platformId: nextPlat,
      regionName: nextPlat ? resolveRegionName(nextPlat) : undefined,
      note: nextNote,
      updatedAt: Date.now(),
    };
    await this.persist();
    return this.getAll();
  }

  async remove(id: string): Promise<SavedAccountItem[]> {
    const before = this.accounts.length;
    this.accounts = this.accounts.filter((a) => a.id !== id && a.label !== id);
    if (this.accounts.length !== before) {
      await this.persist();
    }
    return this.getAll();
  }

  async migrateLegacy(items: Array<Partial<SavedAccountItem>>): Promise<SavedAccountItem[]> {
    if (!Array.isArray(items) || items.length === 0) return this.getAll();
    let changed = false;
    for (const raw of items) {
      const clean = this.sanitize(raw);
      if (!clean) continue;
      const existing = this.findMatchIndex({
        id: clean.id,
        puuid: clean.puuid,
        query: clean.query,
        platformId: clean.platformId,
      });
      if (existing < 0 && this.accounts.length < MAX_SAVED_ACCOUNTS) {
        this.accounts.push(clean);
        changed = true;
      }
    }
    if (changed) {
      await this.persist();
    }
    return this.getAll();
  }

  async syncMetricsFromProfile(profile: SummonerProfilePayload): Promise<boolean> {
    const s = profile.summoner;
    if (!s) return false;
    const plat = normalizePlatformId(s.platformId);
    const idx = this.findMatchIndex({
      puuid: s.puuid,
      query: s.displayName,
      platformId: plat,
    });
    if (idx < 0) return false;

    const prev = this.accounts[idx];
    const finalPlat = plat ?? prev.platformId;
    const hex = profile.hextech;
    this.accounts[idx] = {
      ...prev,
      id: makeAccountId(finalPlat, s.puuid ?? prev.puuid, s.displayName || prev.query),
      label: s.displayName || prev.label,
      query: s.displayName || prev.query,
      puuid: s.puuid ?? prev.puuid,
      platformId: finalPlat,
      regionName: finalPlat ? resolveRegionName(finalPlat) : prev.regionName,
      profileIconId: s.profileIconId ?? prev.profileIconId,
      profileIconUrl: s.profileIconUrl ?? prev.profileIconUrl,
      lastMmr: profile.mmrEstimate?.mmr ?? prev.lastMmr,
      lastTierCn: profile.mmrEstimate?.equivalentTier ?? prev.lastTierCn,
      hextechGames: hex ? hex.games : prev.hextechGames,
      hextechWinRate: hex && hex.games > 0 ? hex.winRate : prev.hextechWinRate,
      updatedAt: Date.now(),
    };
    await this.persist();
    return true;
  }
}
