import { ArrowDown, ArrowUp, Plus, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChampionInfo, SiteConfig, SiteMode } from '../../../shared/types';
import { buildSiteUrl, validateUrlTemplate } from '../../../shared/urlBuilder';

interface SiteManagerModalProps {
  sites: SiteConfig[];
  sampleChampion: ChampionInfo | null;
  hasWinRates: boolean;
  winRatePatch?: string;
  onClose: () => void;
  onSaveSites: (sites: SiteConfig[]) => Promise<void>;
  onAddSite: (site: Partial<SiteConfig>) => Promise<void>;
  onDeleteSite: (id: string) => Promise<void>;
  onResetSites: () => Promise<void>;
  onRefreshWinRates: () => Promise<void>;
}

const TOKEN_HELPERS = ['{slug}', '{alias}', '{kebab}', '{id}', '{zhName}', '{zhTitle}'];

export function SiteManagerModal({
  sites,
  sampleChampion,
  hasWinRates,
  winRatePatch,
  onClose,
  onSaveSites,
  onAddSite,
  onDeleteSite,
  onResetSites,
  onRefreshWinRates,
}: SiteManagerModalProps) {
  const [name, setName] = useState('');
  const [urlTemplate, setUrlTemplate] = useState('https://cchappy.top/heroes/{slug}');
  const [mode, setMode] = useState<SiteMode>('iframe');
  const [overridesText, setOverridesText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const previewUrl = useMemo(() => {
    if (!sampleChampion) return '';
    const check = validateUrlTemplate(urlTemplate);
    if (!check.ok) return check.error || '';
    return buildSiteUrl(
      {
        id: 'preview',
        name: name || '预览',
        urlTemplate,
        mode,
        enabled: true,
      },
      sampleChampion,
    );
  }, [mode, name, sampleChampion, urlTemplate]);

  const moveSite = async (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= sites.length) return;
    const copy = [...sites];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    await onSaveSites(copy);
  };

  const toggleEnabled = async (id: string) => {
    const copy = sites.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s));
    await onSaveSites(copy);
  };

  const toggleMode = async (id: string) => {
    const copy = sites.map((s) => {
      if (s.id !== id || s.mode === 'native') return s;
      return { ...s, mode: (s.mode === 'iframe' ? 'external' : 'iframe') as SiteMode };
    });
    await onSaveSites(copy);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const check = validateUrlTemplate(urlTemplate);
    if (!check.ok) {
      setError(check.error || 'URL 模板不合法');
      return;
    }

    let slugOverrides: Record<string, string> | undefined;
    if (overridesText.trim()) {
      slugOverrides = {};
      for (const line of overridesText.split('\n')) {
        const [k, v] = line.split('=').map((p) => p.trim());
        if (k && v) slugOverrides[k] = v;
      }
    }

    setBusy(true);
    try {
      await onAddSite({
        name: name.trim(),
        urlTemplate: urlTemplate.trim(),
        mode,
        enabled: true,
        slugOverrides,
      });
      setName('');
      setOverridesText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshWr = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRefreshWinRates();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">大数据网站管理与自定义</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: 'rgba(248, 113, 113, 0.14)',
                border: '1px solid rgba(248, 113, 113, 0.4)',
                color: '#fca5a5',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          )}

          <div className="diag-item">
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>备选池胜率缓存 (aramhex-data)</div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                {hasWinRates ? `已同步版本 ${winRatePatch ?? ''}` : '暂未加载'}
              </div>
            </div>
            <button type="button" className="mini-btn" disabled={busy} onClick={() => void handleRefreshWr()}>
              <RefreshCw size={12} />
              更新胜率
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sites.map((site, idx) => (
              <div key={site.id} className="site-card">
                <div className="site-card-top">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: '#f0e6d2' }}>{site.name}</div>
                    {site.description && (
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                        {site.description}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => void moveSite(idx, -1)}
                      disabled={idx === 0}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => void moveSite(idx, 1)}
                      disabled={idx === sites.length - 1}
                    >
                      <ArrowDown size={12} />
                    </button>
                  </div>
                </div>

                <div className="url-box">{site.urlTemplate}</div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`mini-btn ${site.enabled ? 'active' : ''}`}
                    onClick={() => void toggleEnabled(site.id)}
                  >
                    {site.enabled ? '已启用' : '已停用'}
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={site.mode === 'native'}
                    onClick={() => void toggleMode(site.id)}
                  >
                    模式：
                    {site.mode === 'native'
                      ? '原生分栏 (自动切银金彩)'
                      : site.mode === 'iframe'
                        ? '直嵌页面 (Iframe)'
                        : '极速外链 (External)'}
                  </button>
                  {!site.builtIn && (
                    <button
                      type="button"
                      className="mini-btn"
                      style={{ color: '#f87171' }}
                      onClick={() => void onDeleteSite(site.id)}
                    >
                      <Trash2 size={12} />
                      删除
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form className="site-card" onSubmit={(e) => void handleAdd(e)}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#f0e6d2' }}>
              添加自定义大数据网站
            </div>
            <input
              className="field-input"
              placeholder="站点名称（如：某海克斯数据站）"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <input
              className="field-input"
              placeholder="URL 模板，例如 https://example.com/hero/{slug}"
              value={urlTemplate}
              onChange={(e) => setUrlTemplate(e.target.value)}
              required
            />
            <div className="token-chips">
              {TOKEN_HELPERS.map((token) => (
                <button
                  key={token}
                  type="button"
                  className="token-chip"
                  onClick={() => setUrlTemplate((v) => `${v}${token}`)}
                >
                  + {token}
                </button>
              ))}
            </div>
            <select
              className="field-select"
              value={mode}
              onChange={(e) => setMode(e.target.value === 'iframe' ? 'iframe' : 'external')}
            >
              <option value="iframe">直嵌页面 (Iframe) — 若目标站拒绝嵌入可随时切换为外链</option>
              <option value="external">极速外链 (External) — 一键跳转到手机浏览器</option>
            </select>
            <textarea
              className="field-textarea"
              rows={2}
              placeholder="可选别名覆盖，每行一条，例如：MonkeyKing=wukong"
              value={overridesText}
              onChange={(e) => setOverridesText(e.target.value)}
            />
            {sampleChampion && previewUrl && (
              <div className="url-box">
                预览 ({sampleChampion.zhName}): {previewUrl}
              </div>
            )}
            <button type="submit" className="primary-btn" disabled={busy}>
              <Plus size={16} />
              添加到列表
            </button>
          </form>

          <button
            type="button"
            className="secondary-btn"
            onClick={() => void onResetSites()}
          >
            <RotateCcw size={14} />
            恢复默认内置网站列表
          </button>
        </div>
      </div>
    </div>
  );
}
