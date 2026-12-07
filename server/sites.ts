import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SiteConfig } from '../shared/types.js';
import { validateUrlTemplate } from '../shared/urlBuilder.js';

export const DEFAULT_SITES: SiteConfig[] = [
  {
    id: 'hexwing-native',
    name: 'HexWing 双核攻略',
    description: '融合国服百万局海克斯胜率与高玩实战解析，自动切换流派与银/金/棱彩海克斯',
    urlTemplate: 'https://aramhex.com/data/hero/{alias}/',
    mode: 'native',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'cchappy',
    name: 'CCHappy 海克斯',
    description: '移动端适配佳，支持直接内嵌自动切换',
    urlTemplate: 'https://cchappy.top/heroes/{slug}',
    mode: 'iframe',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'aramhex',
    name: 'AramHex 国服数据',
    description: '国服数百万场对局海克斯胜率，支持内嵌',
    urlTemplate: 'https://aramhex.com/data/hero/{alias}/',
    mode: 'iframe',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'opgg',
    name: 'OP.GG 海克斯大乱斗',
    description: '全服海克斯大乱斗梯队与出装（原站禁止内嵌，采用极速外链）',
    urlTemplate: 'https://op.gg/zh-cn/lol/modes/aram-mayhem/{slug}/build',
    mode: 'external',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'lol101',
    name: '腾讯 101 英雄榜',
    description: '国服官方 101 数据站英雄详情',
    urlTemplate: 'https://101.qq.com/#/hero-detail?heroid={id}&datatype=aram',
    mode: 'external',
    enabled: true,
    builtIn: true,
  },
  {
    id: 'hexdata',
    name: 'HexData 海克斯',
    description: '海克斯大乱斗数据统计站（主页）',
    urlTemplate: 'https://hexdata.com.cn/',
    mode: 'external',
    enabled: false,
    builtIn: true,
  },
];

function cloneDefaults(): SiteConfig[] {
  return DEFAULT_SITES.map((s) => ({
    ...s,
    slugOverrides: s.slugOverrides ? { ...s.slugOverrides } : undefined,
  }));
}

function sanitizeSite(input: Partial<SiteConfig>, fallbackId?: string): SiteConfig {
  const name = (input.name ?? '').trim();
  if (!name) {
    throw new Error('网站名称不能为空');
  }
  const urlTemplate = (input.urlTemplate ?? '').trim();
  const check = validateUrlTemplate(urlTemplate);
  if (!check.ok) {
    throw new Error(check.error || 'URL 模板不合法');
  }
  const id = (input.id || fallbackId || `custom-${Date.now().toString(36)}`).trim();
  const mode =
    input.mode === 'native' ? 'native' : input.mode === 'iframe' ? 'iframe' : 'external';

  let slugOverrides: Record<string, string> | undefined;
  if (input.slugOverrides && typeof input.slugOverrides === 'object') {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(input.slugOverrides)) {
      const key = k.trim();
      const val = String(v).trim();
      if (key && val) cleaned[key] = val;
    }
    if (Object.keys(cleaned).length > 0) {
      slugOverrides = cleaned;
    }
  }

  return {
    id,
    name,
    description: input.description?.trim() || undefined,
    urlTemplate,
    mode,
    enabled: input.enabled ?? true,
    builtIn: Boolean(input.builtIn),
    slugOverrides,
  };
}

export class SiteStore {
  private sites: SiteConfig[] = cloneDefaults();
  private readonly dataDir: string;
  private readonly sitesPath: string;

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.sitesPath = path.join(this.dataDir, 'sites.json');
  }

  async init(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const raw = await readFile(this.sitesPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        this.sites = parsed.map((item, idx) => sanitizeSite(item as Partial<SiteConfig>, `site-${idx}`));
        if (!this.sites.some((s) => s.id === 'hexwing-native')) {
          this.sites = [cloneDefaults()[0], ...this.sites];
          await this.save();
        } else {
          const nativeSite = this.sites.find((s) => s.id === 'hexwing-native');
          if (
            nativeSite &&
            (nativeSite.name === '极速分栏(自动切银金彩)' || nativeSite.name === '自由拼装画布')
          ) {
            nativeSite.name = 'HexWing 双核攻略';
            nativeSite.description = cloneDefaults()[0].description;
            await this.save();
          }
        }
        return;
      }
    } catch {
      // First run or missing file: persist defaults.
    }
    await this.save();
  }

  private async save(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    await writeFile(this.sitesPath, JSON.stringify(this.sites, null, 2), 'utf8');
  }

  getAll(): SiteConfig[] {
    return this.sites;
  }

  async replaceAll(nextSites: SiteConfig[]): Promise<SiteConfig[]> {
    if (!Array.isArray(nextSites) || nextSites.length === 0) {
      throw new Error('网站列表不能为空');
    }
    const seen = new Set<string>();
    const validated = nextSites.map((item, idx) => {
      const s = sanitizeSite(item, `site-${idx}`);
      if (seen.has(s.id)) {
        throw new Error(`存在重复的网站 ID: ${s.id}`);
      }
      seen.add(s.id);
      return s;
    });
    this.sites = validated;
    await this.save();
    return this.sites;
  }

  async add(input: Partial<SiteConfig>): Promise<SiteConfig[]> {
    const idBase = (input.id || input.name || 'custom')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const id = idBase && !this.sites.some((s) => s.id === idBase) ? idBase : `custom-${Date.now().toString(36)}`;
    const site = sanitizeSite({ ...input, builtIn: false }, id);
    this.sites = [...this.sites, site];
    await this.save();
    return this.sites;
  }

  async update(id: string, patch: Partial<SiteConfig>): Promise<SiteConfig[]> {
    const idx = this.sites.findIndex((s) => s.id === id);
    if (idx === -1) {
      throw new Error(`未找到网站配置: ${id}`);
    }
    const updated = sanitizeSite({ ...this.sites[idx], ...patch, id }, id);
    this.sites = this.sites.map((s, i) => (i === idx ? updated : s));
    await this.save();
    return this.sites;
  }

  async remove(id: string): Promise<SiteConfig[]> {
    const target = this.sites.find((s) => s.id === id);
    if (!target) {
      throw new Error(`未找到网站配置: ${id}`);
    }
    if (target.builtIn) {
      throw new Error('内置网站不能删除，请直接关闭开关隐藏');
    }
    this.sites = this.sites.filter((s) => s.id !== id);
    await this.save();
    return this.sites;
  }

  async reset(): Promise<SiteConfig[]> {
    this.sites = cloneDefaults();
    await this.save();
    return this.sites;
  }
}
