export type RegionGroup = 'cn-cross' | 'cn-classic' | 'global';

export interface LolRegionInfo {
  platformId: string;
  regionName: string;
  shortName: string;
  group: RegionGroup;
  aliases?: string[];
}

export const LOL_REGIONS: readonly LolRegionInfo[] = [
  // 国服核心/跨区大区（2024+ 腾讯合并大区 + 人气独立大区）
  { platformId: 'HN1', regionName: '艾欧尼亚', shortName: '艾欧尼亚', group: 'cn-cross', aliases: ['电信一', '电一', '一区'] },
  { platformId: 'HN10', regionName: '黑色玫瑰', shortName: '黑色玫瑰', group: 'cn-cross', aliases: ['黑玫', '电十'] },
  { platformId: 'BGP2', regionName: '峡谷之巅', shortName: '峡谷之巅', group: 'cn-cross', aliases: ['峡谷'] },
  { platformId: 'TJ100', regionName: '联盟一区', shortName: '联盟一区', group: 'cn-cross', aliases: ['联一', '跨一'] },
  { platformId: 'NJ100', regionName: '联盟二区', shortName: '联盟二区', group: 'cn-cross', aliases: ['联二', '跨二'] },
  { platformId: 'GZ100', regionName: '联盟三区', shortName: '联盟三区', group: 'cn-cross', aliases: ['联三', '跨三'] },
  { platformId: 'CQ100', regionName: '联盟四区', shortName: '联盟四区', group: 'cn-cross', aliases: ['联四', '跨四'] },
  { platformId: 'TJ101', regionName: '联盟五区', shortName: '联盟五区', group: 'cn-cross', aliases: ['联五', '跨五'] },
  { platformId: 'BGP1', regionName: '男爵领域', shortName: '男爵领域', group: 'cn-cross', aliases: ['男爵'] },

  // 国服经典电信/网通/教育网大区（保留用于历史/独立分片识别与手动绑定）
  { platformId: 'HN2', regionName: '祖安', shortName: '祖安', group: 'cn-classic' },
  { platformId: 'HN3', regionName: '诺克萨斯', shortName: '诺克萨斯', group: 'cn-classic' },
  { platformId: 'HN4', regionName: '班德尔城', shortName: '班德尔城', group: 'cn-classic' },
  { platformId: 'HN5', regionName: '皮尔特沃夫', shortName: '皮尔特沃夫', group: 'cn-classic' },
  { platformId: 'HN6', regionName: '战争学院', shortName: '战争学院', group: 'cn-classic' },
  { platformId: 'HN7', regionName: '巨神峰', shortName: '巨神峰', group: 'cn-classic' },
  { platformId: 'HN8', regionName: '雷瑟守备', shortName: '雷瑟守备', group: 'cn-classic' },
  { platformId: 'HN9', regionName: '裁决之地', shortName: '裁决之地', group: 'cn-classic' },
  { platformId: 'HN11', regionName: '暗影岛', shortName: '暗影岛', group: 'cn-classic' },
  { platformId: 'HN12', regionName: '钢铁烈阳', shortName: '钢铁烈阳', group: 'cn-classic' },
  { platformId: 'HN13', regionName: '水晶之痕', shortName: '水晶之痕', group: 'cn-classic' },
  { platformId: 'HN14', regionName: '均衡教派', shortName: '均衡教派', group: 'cn-classic' },
  { platformId: 'HN15', regionName: '影流', shortName: '影流', group: 'cn-classic' },
  { platformId: 'HN16', regionName: '守望之海', shortName: '守望之海', group: 'cn-classic' },
  { platformId: 'HN17', regionName: '征服之海', shortName: '征服之海', group: 'cn-classic' },
  { platformId: 'HN18', regionName: '卡拉曼达', shortName: '卡拉曼达', group: 'cn-classic' },
  { platformId: 'HN19', regionName: '皮城警备', shortName: '皮城警备', group: 'cn-classic' },
  { platformId: 'WT1', regionName: '比尔吉沃特', shortName: '比尔吉沃特', group: 'cn-classic' },
  { platformId: 'WT2', regionName: '德玛西亚', shortName: '德玛西亚', group: 'cn-classic' },
  { platformId: 'WT3', regionName: '弗雷尔卓德', shortName: '弗雷尔卓德', group: 'cn-classic' },
  { platformId: 'WT4', regionName: '无畏先锋', shortName: '无畏先锋', group: 'cn-classic' },
  { platformId: 'WT5', regionName: '恕瑞玛', shortName: '恕瑞玛', group: 'cn-classic' },
  { platformId: 'WT6', regionName: '扭曲丛林', shortName: '扭曲丛林', group: 'cn-classic' },
  { platformId: 'WT7', regionName: '巨龙之巢', shortName: '巨龙之巢', group: 'cn-classic' },
  { platformId: 'EDU1', regionName: '教育网专区', shortName: '教育网', group: 'cn-classic' },

  // 外服大区
  { platformId: 'KR', regionName: '韩服 (KR)', shortName: '韩服', group: 'global', aliases: ['韩服'] },
  { platformId: 'TW2', regionName: '台服 (TW)', shortName: '台服', group: 'global', aliases: ['TW', '台服'] },
  { platformId: 'JP1', regionName: '日服 (JP)', shortName: '日服', group: 'global', aliases: ['JP', '日服'] },
  { platformId: 'NA1', regionName: '美服 (NA)', shortName: '美服', group: 'global', aliases: ['NA', '美服'] },
  { platformId: 'EUW1', regionName: '欧西服 (EUW)', shortName: '欧西服', group: 'global', aliases: ['EUW', '欧西'] },
  { platformId: 'EUN1', regionName: '欧东服 (EUNE)', shortName: '欧东服', group: 'global', aliases: ['EUNE', '欧东'] },
  { platformId: 'OC1', regionName: '澳服 (OCE)', shortName: '澳服', group: 'global', aliases: ['OCE', '澳服'] },
  { platformId: 'SG2', regionName: '新加坡服 (SG)', shortName: '新加坡服', group: 'global', aliases: ['SG', '新加坡'] },
  { platformId: 'PBE1', regionName: '美测服 (PBE)', shortName: 'PBE', group: 'global', aliases: ['PBE', '美测服'] },
];

const BY_PLATFORM_ID = new Map<string, LolRegionInfo>();
const BY_ALIAS = new Map<string, LolRegionInfo>();

for (const r of LOL_REGIONS) {
  BY_PLATFORM_ID.set(r.platformId.toUpperCase(), r);
  BY_ALIAS.set(r.regionName.toLowerCase(), r);
  BY_ALIAS.set(r.shortName.toLowerCase(), r);
  for (const al of r.aliases ?? []) {
    BY_ALIAS.set(al.toLowerCase(), r);
  }
}

const GENERIC_REGION_VALUES = new Set(['TENCENT', 'CN', 'UNKNOWN', 'NONE', 'DEFAULT', 'LIVE', '']);

export function normalizePlatformId(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let clean = String(raw).trim().toUpperCase();
  if (!clean) return undefined;
  // Strip common Tencent LCU suffixes like HN1_NEW, BGP2_NEW, TJ100_1
  clean = clean.replace(/_NEW$/i, '').replace(/\.PVP\.NET$/i, '');
  if (GENERIC_REGION_VALUES.has(clean)) return undefined;

  if (BY_PLATFORM_ID.has(clean)) {
    return BY_PLATFORM_ID.get(clean)!.platformId;
  }
  const byAlias = BY_ALIAS.get(raw.trim().toLowerCase());
  if (byAlias) return byAlias.platformId;

  // Map Riot shorthand region codes returned by /riotclient/region-locale
  if (clean === 'NA') return 'NA1';
  if (clean === 'EUW') return 'EUW1';
  if (clean === 'EUNE') return 'EUN1';
  if (clean === 'JP') return 'JP1';
  if (clean === 'TW') return 'TW2';
  if (clean === 'SG') return 'SG2';
  if (clean === 'OCE' || clean === 'OC') return 'OC1';
  if (clean === 'PBE') return 'PBE1';

  // Accept valid alphanumeric platform IDs (e.g. BR1, LA1, LA2, VN2, PH2, TH2, TR1, RU)
  if (/^[A-Z]{2,4}\d{0,3}$/.test(clean)) {
    return clean;
  }
  return undefined;
}

export function resolveRegionInfo(raw?: string | null): { platformId: string; regionName: string } | null {
  const normalized = normalizePlatformId(raw);
  if (!normalized) return null;
  const known = BY_PLATFORM_ID.get(normalized);
  if (known) {
    return { platformId: known.platformId, regionName: known.regionName };
  }
  return { platformId: normalized, regionName: normalized };
}

export function resolveRegionName(raw?: string | null): string | undefined {
  return resolveRegionInfo(raw)?.regionName;
}

export function isSameRegion(a?: string | null, b?: string | null): boolean {
  const na = normalizePlatformId(a);
  const nb = normalizePlatformId(b);
  if (!na || !nb) return false;
  return na === nb;
}

export function normalizeRiotIdQuery(raw: string): string {
  const clean = raw.trim().replace(/＃/g, '#');
  const hashIdx = clean.indexOf('#');
  if (hashIdx > 0 && hashIdx < clean.length - 1) {
    const name = clean.slice(0, hashIdx).trim();
    const tag = clean.slice(hashIdx + 1).trim();
    if (name && tag) return `${name}#${tag}`;
  }
  return clean;
}
