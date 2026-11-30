import {
  ExternalLink,
  FlaskConical,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCw,
  Search,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AugmentRarity,
  ChampionInfo,
  HeroHexDetail,
  LiveState,
  RaritySource,
  SiteConfig,
} from '../../../shared/types';
import { buildSiteUrl } from '../../../shared/urlBuilder';
import { NativeHexView } from './NativeHexView';

interface SiteViewerProps {
  champion: ChampionInfo | null;
  site: SiteConfig | null;
  allEnabledSites: SiteConfig[];
  resolvedUrl: string | null;
  state: LiveState;
  heroHexDetail: HeroHexDetail | null | undefined;
  isLandscape: boolean;
  immersiveActive: boolean;
  benchChampions: ChampionInfo[];
  championMap: Map<number, ChampionInfo>;
  onSelectSite: (id: string) => void;
  onSelectPreview: (id: number | null) => void;
  onRequestHeroDetail: (championId: number) => void;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
  onToggleImmersive: () => void;
  onCycleLayoutMode: () => void;
  onStartRandomSim: () => void;
  onOpenSearch: () => void;
  onOpenSites: () => void;
}

const RARITY_CN: Record<AugmentRarity, string> = {
  prismatic: '棱彩',
  gold: '金色',
  silver: '银色',
};

export function SiteViewer({
  champion,
  site,
  allEnabledSites,
  resolvedUrl,
  state,
  heroHexDetail,
  isLandscape,
  immersiveActive,
  benchChampions,
  onSelectSite,
  onSelectPreview,
  onRequestHeroDetail,
  onSetRarity,
  onToggleImmersive,
  onCycleLayoutMode,
  onStartRandomSim,
  onOpenSearch,
  onOpenSites,
}: SiteViewerProps) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadingFrame, setLoadingFrame] = useState(false);
  const [dockOpen, setDockOpen] = useState(false);

  useEffect(() => {
    if (site?.mode === 'iframe' && resolvedUrl) {
      setLoadingFrame(true);
    } else {
      setLoadingFrame(false);
    }
  }, [resolvedUrl, site?.mode, reloadNonce]);

  useEffect(() => {
    if (!immersiveActive) {
      setDockOpen(false);
    }
  }, [immersiveActive]);

  const nativeSite = allEnabledSites.find((s) => s.mode === 'native');

  if (!champion) {
    return (
      <div className="center-card-wrap">
        <div className="panel-card">
          <div>
            <h2 style={{ margin: '0 0 6px', fontSize: 18, color: '#f0e6d2' }}>
              等待识别当前英雄
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: '#94a3b8', lineHeight: 1.6 }}>
              当你进入海克斯大乱斗选人阶段或游戏对局时，手机会自动跳转到对应英雄的大数据页面；弹出银/金/棱彩海克斯三选一时可自动切换到对应那一栏。
            </p>
          </div>

          <div className="diag-list">
            <div className="diag-item">
              <span>客户端选人监听 (LCU API)</span>
              <span style={{ color: state.lcuConnected ? '#34d399' : '#94a3b8', fontWeight: 700 }}>
                {state.lcuConnected ? '已连接' : '未检测到'}
              </span>
            </div>
            <div className="diag-item">
              <span>对局内识别 (Live Client 2999)</span>
              <span
                style={{
                  color: state.liveClientConnected ? '#34d399' : '#94a3b8',
                  fontWeight: 700,
                }}
              >
                {state.liveClientConnected ? '对局中' : '待机'}
              </span>
            </div>
            <div className="diag-item">
              <span>海克斯品质自动识别</span>
              <span
                style={{
                  color: state.rarityAutoDetectEnabled ? '#0ac8b9' : '#94a3b8',
                  fontWeight: 700,
                }}
              >
                {state.rarityAutoDetectEnabled ? '已开启 (桌面端)' : '仅快捷键/手动'}
              </span>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: 12, color: '#94a3b8', lineHeight: 1.55 }}>
            游戏内快捷键：Alt+1 棱彩 · Alt+2 金色 · Alt+3 银色。建议游戏设为「无边框模式」以开启画面颜色自动识别。
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="primary-btn" style={{ flex: 1 }} onClick={onStartRandomSim}>
              <FlaskConical size={16} />
              开启模拟选人测试
            </button>
            <button type="button" className="secondary-btn" onClick={onOpenSearch}>
              <Search size={15} />
              手动查英雄
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!site) {
    return (
      <div className="center-card-wrap">
        <div className="panel-card">
          <p style={{ margin: 0, fontSize: 14 }}>暂无启用的数据源网站，请先在网站设置中启用至少一个网站。</p>
          <button type="button" className="primary-btn" onClick={onOpenSites}>
            <Settings2 size={16} />
            打开网站配置
          </button>
        </div>
      </div>
    );
  }

  if (site.mode === 'native') {
    return (
      <NativeHexView
        champion={champion}
        detail={heroHexDetail}
        activeRarity={state.activeRarity}
        raritySource={state.raritySource}
        isLandscape={isLandscape}
        onRequestDetail={onRequestHeroDetail}
        onClearRarity={() => onSetRarity(null, 'manual')}
      />
    );
  }

  if (!resolvedUrl) {
    return null;
  }

  if (site.mode === 'iframe') {
    return (
      <div className={`iframe-wrap ${immersiveActive ? 'immersive' : ''}`}>
        {loadingFrame && <div className="iframe-progress-bar" />}

        {state.activeRarity && nativeSite && (
          <button
            type="button"
            className={`iframe-rarity-toast ${state.activeRarity} ${immersiveActive ? 'floating' : ''}`}
            onClick={() => onSelectSite(nativeSite.id)}
          >
            <Sparkles size={13} />
            <span>
              已识别【{RARITY_CN[state.activeRarity]}】海克斯 · 点此秒切极速分栏只看
              {RARITY_CN[state.activeRarity]}
            </span>
          </button>
        )}

        <iframe
          key={`${site.id}:${resolvedUrl}:${reloadNonce}`}
          className="site-iframe"
          src={resolvedUrl}
          title={`${site.name} - ${champion.zhName}`}
          onLoad={() => setLoadingFrame(false)}
          referrerPolicy="no-referrer-when-downgrade"
        />

        {immersiveActive && (
          <div className="floating-dock-anchor">
            {dockOpen && (
              <div className="floating-dock-popover">
                <div className="floating-dock-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <img className="floating-dock-avatar" src={champion.iconUrl} alt={champion.zhName} />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#f0e6d2' }}>
                        {champion.zhName}
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{site.name}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setDockOpen(false)}
                    title="收起"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="floating-dock-section">
                  <div className="floating-dock-label">切换数据源</div>
                  <div className="floating-dock-chips">
                    {allEnabledSites.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className={`mini-btn ${s.id === site.id ? 'active' : ''}`}
                        onClick={() => {
                          onSelectSite(s.id);
                          setDockOpen(false);
                        }}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                </div>

                {benchChampions.length > 0 && (
                  <div className="floating-dock-section">
                    <div className="floating-dock-label">备选池快速预览</div>
                    <div className="floating-dock-chips">
                      {benchChampions.map((bc) => (
                        <button
                          key={bc.id}
                          type="button"
                          className={`mini-btn ${bc.id === champion.id ? 'active' : ''}`}
                          onClick={() => {
                            onSelectPreview(bc.id === state.currentChampionId ? null : bc.id);
                            setDockOpen(false);
                          }}
                        >
                          {bc.zhName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="floating-dock-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => {
                      setReloadNonce((n) => n + 1);
                      setDockOpen(false);
                    }}
                  >
                    <RefreshCw size={12} />
                    刷新页面
                  </button>
                  <button type="button" className="mini-btn" onClick={onCycleLayoutMode}>
                    <RotateCw size={12} />
                    横/竖屏
                  </button>
                  <a
                    className="mini-btn"
                    href={resolvedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: 'none' }}
                  >
                    <ExternalLink size={12} />
                    新窗口
                  </a>
                  <button
                    type="button"
                    className="mini-btn active"
                    onClick={() => {
                      setDockOpen(false);
                      onToggleImmersive();
                    }}
                  >
                    <Minimize2 size={12} />
                    退出全屏
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              className="floating-dock-pill"
              onClick={() => setDockOpen((v) => !v)}
              title="沉浸快捷菜单"
            >
              <img src={champion.iconUrl} alt={champion.zhName} />
              <span>{site.name.split(' ')[0]}</span>
              <Maximize2 size={13} />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="center-card-wrap">
      <div className="panel-card">
        <div className="external-hero-head">
          <img src={champion.iconUrl} alt={champion.zhName} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#f0e6d2' }}>
              {champion.zhName} · {champion.zhTitle}
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
              ID {champion.id} · {champion.alias}
            </div>
          </div>
        </div>

        <div className="stat-grid">
          <div className="stat-box">
            <div className="stat-label">海克斯胜率</div>
            <div className="stat-value">
              {champion.winRate !== undefined ? `${(champion.winRate * 100).toFixed(2)}%` : '--'}
            </div>
          </div>
          <div className="stat-box">
            <div className="stat-label">英雄排名</div>
            <div className="stat-value">{champion.rank ? `#${champion.rank}` : '--'}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">统计场次</div>
            <div className="stat-value">
              {champion.games ? `${(champion.games / 10000).toFixed(1)}万` : '--'}
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.5 }}>
          {site.name} 出于原站安全策略禁止被内嵌，点击下方按钮可直接在手机浏览器跳转到该英雄的精确页面：
        </div>

        <div className="url-box">{resolvedUrl}</div>

        <a className="primary-btn" href={resolvedUrl} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} />
          在浏览器打开 {site.name}
        </a>

        {allEnabledSites.length > 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>或快速直达其他数据站：</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {allEnabledSites
                .filter((s) => s.id !== site.id)
                .map((other) => {
                  const otherUrl = buildSiteUrl(other, champion);
                  return other.mode !== 'external' ? (
                    <button
                      key={other.id}
                      type="button"
                      className="secondary-btn"
                      onClick={() => onSelectSite(other.id)}
                    >
                      查看 {other.name}
                    </button>
                  ) : (
                    <a
                      key={other.id}
                      className="secondary-btn"
                      href={otherUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={13} />
                      {other.name}
                    </a>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
