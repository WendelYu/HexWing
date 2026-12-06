import { ExternalLink, Settings2, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AugmentRarity,
  CanvasLayouts,
  ChampionInfo,
  HeroModulesPayload,
  LiveState,
  LocalDataStatus,
  RaritySource,
  SiteConfig,
  SummonerProfilePayload,
} from '../../../shared/types';
import { buildSiteUrl } from '../../../shared/urlBuilder';
import { CustomCanvasView } from './CustomCanvasView';
import { HomeDashboard } from './HomeDashboard';

interface SiteViewerProps {
  champion: ChampionInfo | null;
  liveChampion: ChampionInfo | null;
  site: SiteConfig | null;
  allEnabledSites: SiteConfig[];
  resolvedUrl: string | null;
  state: LiveState;
  heroModules: HeroModulesPayload | undefined;
  layouts: CanvasLayouts;
  isLandscape: boolean;
  benchChampions: ChampionInfo[];
  championMap: Map<number, ChampionInfo>;
  ddragonVersion: string;
  summonerProfile: SummonerProfilePayload | null;
  localData: LocalDataStatus | null;
  iframeReloadNonce: number;
  onSelectSite: (id: string) => void;
  onSelectPreview: (id: number | null) => void;
  onReturnToLive: () => void;
  onRequestHeroModules: (championId: number) => void;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
  onSaveLayouts: (next: CanvasLayouts) => Promise<void>;
  onResetLayouts: () => Promise<void>;
  onRefreshSummoner: () => Promise<void>;
  onStartRandomSim: () => void;
  onOpenSearch: () => void;
  onOpenSites: () => void;
  onOpenLocalData: () => void;
}

const RARITY_CN: Record<AugmentRarity, string> = {
  prismatic: '棱彩',
  gold: '金色',
  silver: '银色',
};

export function SiteViewer({
  champion,
  liveChampion,
  site,
  allEnabledSites,
  resolvedUrl,
  state,
  heroModules,
  layouts,
  isLandscape,
  benchChampions,
  championMap,
  ddragonVersion,
  summonerProfile,
  localData,
  iframeReloadNonce,
  onSelectSite,
  onSelectPreview,
  onReturnToLive,
  onRequestHeroModules,
  onSetRarity,
  onSaveLayouts,
  onResetLayouts,
  onRefreshSummoner,
  onStartRandomSim,
  onOpenSearch,
  onOpenSites,
  onOpenLocalData,
}: SiteViewerProps) {
  const [loadingFrame, setLoadingFrame] = useState(false);

  useEffect(() => {
    if (site?.mode === 'iframe' && resolvedUrl) {
      setLoadingFrame(true);
    } else {
      setLoadingFrame(false);
    }
  }, [resolvedUrl, site?.mode, iframeReloadNonce]);

  const nativeSite = allEnabledSites.find((s) => s.mode === 'native');

  if (!champion) {
    return (
      <HomeDashboard
        state={state}
        liveChampion={liveChampion}
        summonerProfile={summonerProfile}
        localData={localData}
        championMap={championMap}
        ddragonVersion={ddragonVersion}
        onSelectPreview={(id) => onSelectPreview(id)}
        onReturnToLive={onReturnToLive}
        onRefreshSummoner={onRefreshSummoner}
        onStartRandomSim={onStartRandomSim}
        onOpenSearch={onOpenSearch}
        onOpenLocalData={onOpenLocalData}
      />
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
      <CustomCanvasView
        champion={champion}
        modules={heroModules}
        state={state}
        benchChampions={benchChampions}
        layouts={layouts}
        isLandscape={isLandscape}
        onRequestModules={onRequestHeroModules}
        onSelectPreview={onSelectPreview}
        onSetRarity={(rarity, source) => onSetRarity(rarity, source)}
        onSaveLayouts={onSaveLayouts}
        onResetLayouts={onResetLayouts}
      />
    );
  }

  if (!resolvedUrl) {
    return null;
  }

  if (site.mode === 'iframe') {
    return (
      <div className="iframe-wrap">
        {loadingFrame && <div className="iframe-progress-bar" />}

        {state.activeRarity && nativeSite && (
          <button
            type="button"
            className={`iframe-rarity-toast ${state.activeRarity}`}
            onClick={() => onSelectSite(nativeSite.id)}
          >
            <Sparkles size={13} />
            <span>
              已识别【{RARITY_CN[state.activeRarity]}】海克斯 · 点此秒切自由拼装画布只看
              {RARITY_CN[state.activeRarity]}
            </span>
          </button>
        )}

        <iframe
          key={`${site.id}:${resolvedUrl}:${iframeReloadNonce}`}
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
