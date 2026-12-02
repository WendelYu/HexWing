import type { CCHappyHeroData, GamePhase, HeroHexDetail } from './types.js';

export interface CatalogSpellInfo {
  id: number;
  key: string;
  name: string;
  iconUrl: string;
}

export const SUMMONER_SPELL_CATALOG: Record<number, { key: string; name: string }> = {
  1: { key: 'SummonerBoost', name: '净化' },
  3: { key: 'SummonerExhaust', name: '虚弱' },
  4: { key: 'SummonerFlash', name: '闪现' },
  6: { key: 'SummonerHaste', name: '疾跑' },
  7: { key: 'SummonerHeal', name: '治疗' },
  13: { key: 'SummonerMana', name: '清晰术' },
  14: { key: 'SummonerDot', name: '引燃' },
  21: { key: 'SummonerBarrier', name: '屏障' },
  32: { key: 'SummonerSnowball', name: '雪球' },
};

export function normalizeSummonerSpellId(rawId: number): number {
  const n = Number(rawId);
  if (n === 39) return 32; // Legacy King Poro / ARAM Snowball alias
  return n;
}

export function buildSpellIconUrl(key: string, ddragonVersion = '16.23.1'): string {
  return key ? `https://ddragon.leagueoflegends.com/cdn/${ddragonVersion}/img/spell/${key}.png` : '';
}

export function describeSummonerSpell(rawId: number, ddragonVersion = '16.23.1'): CatalogSpellInfo {
  const id = normalizeSummonerSpellId(rawId);
  const meta = SUMMONER_SPELL_CATALOG[id];
  return {
    id,
    key: meta?.key ?? '',
    name: meta?.name ?? `技能#${id}`,
    iconUrl: meta ? buildSpellIconUrl(meta.key, ddragonVersion) : '',
  };
}

export interface SummonerSpellReminder {
  status: 'ok' | 'mismatch';
  equipped: CatalogSpellInfo[];
  recommended: CatalogSpellInfo[];
  missing: CatalogSpellInfo[];
  extra: CatalogSpellInfo[];
  missingSnowball: boolean;
  missingFlash: boolean;
  source: 'cchappy' | 'aramhex';
  winRate?: number;
  headline: string;
}

export function evaluateSummonerSpellReminder(params: {
  phase: GamePhase;
  equippedSpellIds: number[] | undefined;
  cchappy: CCHappyHeroData | null;
  aramhex: HeroHexDetail | null;
  ddragonVersion?: string;
}): SummonerSpellReminder | null {
  const { phase, equippedSpellIds, cchappy, aramhex, ddragonVersion = '16.23.1' } = params;
  const rawEquipped = (equippedSpellIds ?? [])
    .map((id) => normalizeSummonerSpellId(id))
    .filter((id) => Number.isFinite(id) && id > 0);
  if (rawEquipped.length === 0) return null;
  if (phase !== 'ChampSelect' && phase !== 'Simulated') return null;

  const uniqueEquippedIds = [...new Set(rawEquipped)];
  const equipped = uniqueEquippedIds.map((id) => describeSummonerSpell(id, ddragonVersion));

  let recommended: CatalogSpellInfo[] = [];
  let source: 'cchappy' | 'aramhex' = 'aramhex';
  let winRate: number | undefined;

  const ccSpells = cchappy?.guides?.[0]?.summonerSpells ?? [];
  const validCc = ccSpells
    .map((sp) => normalizeSummonerSpellId(sp.id))
    .filter((id) => Number.isFinite(id) && id > 0);

  if (validCc.length >= 2) {
    source = 'cchappy';
    recommended = ccSpells.slice(0, 2).map((sp) => {
      const id = normalizeSummonerSpellId(sp.id);
      const fallback = describeSummonerSpell(id, ddragonVersion);
      return {
        id,
        key: sp.key || fallback.key,
        name: SUMMONER_SPELL_CATALOG[id]?.name || sp.name || fallback.name,
        iconUrl: sp.iconUrl || fallback.iconUrl,
      };
    });
    const ccKey = [...new Set(recommended.map((s) => s.id))].sort((a, b) => a - b).join('+');
    const matchingCombo = aramhex?.spells?.find((combo) => {
      const ids = combo.spells.map((s) => normalizeSummonerSpellId(Number(s.id))).sort((a, b) => a - b);
      return ids.join('+') === ccKey;
    });
    winRate = matchingCombo?.winRate;
  } else if (aramhex?.spells?.[0]?.spells?.length) {
    source = 'aramhex';
    const top = aramhex.spells[0];
    winRate = top.winRate;
    recommended = top.spells.slice(0, 2).map((sp) => {
      const id = normalizeSummonerSpellId(Number(sp.id));
      const fallback = describeSummonerSpell(id, ddragonVersion);
      return {
        id,
        key: fallback.key,
        name: SUMMONER_SPELL_CATALOG[id]?.name || sp.name || fallback.name,
        iconUrl: sp.iconUrl || fallback.iconUrl,
      };
    });
  }

  if (recommended.length === 0) return null;

  const equippedSet = new Set(uniqueEquippedIds);
  const recIds = [...new Set(recommended.map((s) => s.id))];
  const recSet = new Set(recIds);

  const missing = recommended.filter((s) => !equippedSet.has(s.id));
  const extra = equipped.filter((s) => !recSet.has(s.id));

  if (missing.length === 0 && extra.length === 0) {
    return {
      status: 'ok',
      equipped,
      recommended,
      missing: [],
      extra: [],
      missingSnowball: false,
      missingFlash: false,
      source,
      winRate,
      headline: `✓ 召唤师技能已对齐推荐（${recommended.map((s) => s.name).join(' + ')}）`,
    };
  }

  const missingSnowball = missing.some((s) => s.id === 32);
  const missingFlash = missing.some((s) => s.id === 4);
  const recNames = recommended.map((s) => s.name).join(' + ');
  let prefix = '⚠ 召唤师技能建议调整！';
  if (missingSnowball && missingFlash) {
    prefix = '⚠ 忘记带雪球和闪现！';
  } else if (missingSnowball) {
    prefix = '⚠ 忘记带雪球！';
  } else if (missingFlash) {
    prefix = '⚠ 忘记带闪现！';
  }

  return {
    status: 'mismatch',
    equipped,
    recommended,
    missing,
    extra,
    missingSnowball,
    missingFlash,
    source,
    winRate,
    headline: `${prefix}推荐：${recNames}`,
  };
}
