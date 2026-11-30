import { ExternalLink, FlaskConical, RefreshCw, Search, Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChampionInfo, LiveState, SiteConfig } from '../../../shared/types';
import { buildSiteUrl } from '../../../shared/urlBuilder';

interface SiteViewerProps {
  champion: ChampionInfo | null;
  site: SiteConfig | null;
  allEnabledSites: SiteConfig[];
  resolvedUrl: string | null;
  state: LiveState;
  onSelectSite: (id: string) => void;
  onStartRandomSim: () => void;
  onOpenSearch: () => void;
  onOpenSites: () => void;
}

export function SiteViewer({
  champion,
  site,
  allEnabledSites,
  resolvedUrl,
  state,
  onSelectSite,
  onStartRandomSim,
  onOpenSearch,
  onOpenSites,
}: SiteViewerProps) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadingFrame, setLoadingFrame] = useState(false);

  useEffect(() => {
    if (site?.mode === 'iframe' && resolvedUrl) {
      setLoadingFrame(true);
    } else {
      setLoadingFrame(false);
    }
  }, [resolvedUrl, site?.mode, reloadNonce]);

  if (!champion) {
    return (
      <div className="center-card-wrap">
        <div className="panel-card">
          <div>
            <h2 style={{ margin: '0 0 6px', fontSize: 18, color: '#f0e6d2' }}>
              等待识别当前英雄
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: '#94a3b8', lineHeight: 1.6 }}>
              当你进入海克斯大乱斗选人阶段或游戏对局时，手机会自动跳转到对应英雄的大数据页面。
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
          </div>

          <p style={{ margin: 0, fontSize: 12, color: '#94a3b8', lineHeight: 1.55 }}>
            国服提示：若 WeGame 以管理员权限运行，请右键用管理员身份启动本服务以便选人阶段自动同步；进入对局后 2999 端口无需管理员权限即可识别。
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

  if (!site || !resolvedUrl) {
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

  if (site.mode === 'iframe') {
    return (
      <div className="iframe-wrap">
        <div className="iframe-tip-bar">
          <span>
            当前嵌入：{site.name} · 若页面空白拒绝嵌入，可点右侧刷新或切换外链模式
          </span>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setReloadNonce((n) => n + 1)}
              title="重新加载页面"
            >
              <RefreshCw size={11} />
              刷新
            </button>
            <button type="button" className="mini-btn" onClick={onOpenSites}>
              切模式
            </button>
          </div>
        </div>
        {loadingFrame && <div className="iframe-loading">正在加载 {champion.zhName} 数据...</div>}
        <iframe
          key={`${site.id}:${resolvedUrl}:${reloadNonce}`}
          className="site-iframe"
          src={resolvedUrl}
          title={`${site.name} - ${champion.zhName}`}
          onLoad={() => setLoadingFrame(false)}
          referrerPolicy="no-referrer-when-downgrade"
        />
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
                  return other.mode === 'iframe' ? (
                    <button
                      key={other.id}
                      type="button"
                      className="secondary-btn"
                      onClick={() => onSelectSite(other.id)}
                    >
                      内嵌查看 {other.name}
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
