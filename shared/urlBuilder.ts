import type { ChampionInfo, SiteConfig } from './types.js';

/**
 * Convert Riot alias (e.g. "AurelionSol", "KSante", "LeeSin") to kebab-case ("aurelion-sol", "k-sante", "lee-sin").
 */
export function toKebabSlug(alias: string): string {
  return alias
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

export function validateUrlTemplate(urlTemplate: string): { ok: boolean; error?: string } {
  const trimmed = urlTemplate.trim();
  if (!trimmed) {
    return { ok: false, error: 'URL 模板不能为空' };
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return { ok: false, error: 'URL 模板必须以 http:// 或 https:// 开头' };
  }
  return { ok: true };
}

export function buildSiteUrl(site: SiteConfig, champ: ChampionInfo): string {
  const override =
    site.slugOverrides?.[champ.alias] ??
    site.slugOverrides?.[champ.slug] ??
    site.slugOverrides?.[String(champ.id)];

  const slugValue = override ?? champ.slug;
  const kebabValue = override ?? champ.kebab;

  return site.urlTemplate
    .trim()
    .replaceAll('{slug}', encodeURIComponent(slugValue))
    .replaceAll('{kebab}', encodeURIComponent(kebabValue))
    .replaceAll('{alias}', encodeURIComponent(champ.alias))
    .replaceAll('{id}', String(champ.id))
    .replaceAll('{zhName}', encodeURIComponent(champ.zhName))
    .replaceAll('{zhTitle}', encodeURIComponent(champ.zhTitle));
}
