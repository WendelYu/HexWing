import {
  Download,
  FlaskConical,
  Maximize2,
  MonitorSmartphone,
  QrCode,
  RotateCw,
  Search,
  Settings2,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { ChampionInfo, LiveState, UpdateState } from '../../../shared/types';

export type LayoutMode = 'auto' | 'landscape' | 'portrait';

interface TopBarProps {
  champion: ChampionInfo | null;
  isPreviewing: boolean;
  state: LiveState;
  update: UpdateState;
  wsConnected: boolean;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  layoutMode: LayoutMode;
  isLandscape: boolean;
  canImmersive: boolean;
  onCycleLayoutMode: () => void;
  onToggleImmersive: () => void;
  onToggleWakeLock: () => void;
  onOpenSearch: () => void;
  onOpenSimulator: () => void;
  onOpenSites: () => void;
  onOpenUpdate: () => void;
  onOpenQr: () => void;
}

export function TopBar({
  champion,
  isPreviewing,
  state,
  update,
  wsConnected,
  wakeLockActive,
  wakeLockSupported,
  layoutMode,
  isLandscape,
  canImmersive,
  onCycleLayoutMode,
  onToggleImmersive,
  onToggleWakeLock,
  onOpenSearch,
  onOpenSimulator,
  onOpenSites,
  onOpenUpdate,
  onOpenQr,
}: TopBarProps) {
  let dotClass = 'idle';
  let statusText = '等待游戏客户端';

  if (!wsConnected) {
    dotClass = 'idle';
    statusText = '正在重连服务...';
  } else if (state.phase === 'Simulated') {
    dotClass = 'sim';
    statusText = '模拟测试模式';
  } else if (state.phase === 'InGame') {
    dotClass = 'live';
    statusText = '对局进行中 · Live API';
  } else if (state.phase === 'ChampSelect') {
    dotClass = 'live';
    statusText = '选人阶段 · LCU';
  } else if (state.lcuConnected) {
    dotClass = 'lcu';
    statusText = '客户端已连接 · 待机中';
  }

  const hasUpdateDot =
    update.status === 'available' ||
    update.status === 'downloading' ||
    update.status === 'downloaded';

  const layoutTitle =
    layoutMode === 'auto'
      ? `排版：自动(${isLandscape ? '横屏' : '竖屏'})，点击切换为横屏`
      : layoutMode === 'landscape'
        ? '排版：强制横屏（点击切换为竖屏）'
        : '排版：强制竖屏（点击切换为自动）';

  return (
    <header className="topbar">
      <div className="topbar-left" onClick={onOpenSearch} role="button" tabIndex={0}>
        {champion ? (
          <img className="hero-avatar" src={champion.iconUrl} alt={champion.zhName} />
        ) : (
          <img className="hero-avatar" src="/logo.png" alt="HexWing" />
        )}
        <div className="hero-meta">
          <div className="hero-name-row">
            <span className="hero-name">
              {champion ? champion.zhName : 'HexWing 海克斯僚机'}
            </span>
            {isPreviewing && <span className="wr-pill">预览中</span>}
            {champion?.winRate !== undefined && (
              <span className="wr-pill">
                {(champion.winRate * 100).toFixed(1)}%
                {champion.rank ? ` · #${champion.rank}` : ''}
              </span>
            )}
          </div>
          <div className="status-row">
            <span className={`status-dot ${dotClass}`} />
            <span>{statusText}</span>
          </div>
        </div>
      </div>

      <div className="topbar-actions">
        {canImmersive && (
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleImmersive}
            title="沉浸全屏查看内嵌网页"
          >
            <Maximize2 size={16} />
          </button>
        )}
        <button
          type="button"
          className={`icon-btn ${layoutMode !== 'auto' ? 'active' : ''}`}
          onClick={onCycleLayoutMode}
          title={layoutTitle}
        >
          {layoutMode === 'landscape' ? (
            <MonitorSmartphone size={16} />
          ) : layoutMode === 'portrait' ? (
            <Smartphone size={16} />
          ) : (
            <RotateCw size={16} />
          )}
        </button>
        {wakeLockSupported && (
          <button
            type="button"
            className={`icon-btn ${wakeLockActive ? 'active' : ''}`}
            onClick={onToggleWakeLock}
            title={wakeLockActive ? '常亮已开启（点击关闭）' : '开启屏幕常亮'}
          >
            <Sun size={17} />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={onOpenSearch} title="搜索或切换英雄">
          <Search size={17} />
        </button>
        <button
          type="button"
          className={`icon-btn ${state.simulationActive ? 'active' : ''}`}
          onClick={onOpenSimulator}
          title="模拟选人测试"
        >
          <FlaskConical size={17} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenSites} title="管理大数据网站">
          <Settings2 size={17} />
        </button>
        <button
          type="button"
          className={`icon-btn icon-btn-badge ${hasUpdateDot ? 'active' : ''}`}
          onClick={onOpenUpdate}
          title="在线检查更新"
        >
          <Download size={17} />
          {hasUpdateDot && <span className="update-badge-dot" />}
        </button>
        <button type="button" className="icon-btn" onClick={onOpenQr} title="手机扫码连接">
          <QrCode size={17} />
        </button>
      </div>
    </header>
  );
}
