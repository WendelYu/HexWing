import {
  Database,
  Download,
  FlaskConical,
  Home,
  MonitorSmartphone,
  QrCode,
  RotateCw,
  ScanSearch,
  Search,
  Settings2,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { ChampionInfo, LiveState, LocalDataStatus, UpdateState } from '../../../shared/types';

export type LayoutMode = 'auto' | 'portrait' | 'landscape';

interface TopBarProps {
  champion: ChampionInfo | null;
  isPreviewing: boolean;
  isOnHome: boolean;
  state: LiveState;
  update: UpdateState;
  localData: LocalDataStatus | null;
  wsConnected: boolean;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  layoutMode: LayoutMode;
  isLandscape: boolean;
  onGoHome: () => void;
  onCycleLayoutMode: () => void;
  onToggleWakeLock: () => void;
  onOpenSearch: () => void;
  onOpenOcrSetup: () => void;
  onOpenSimulator: () => void;
  onOpenLocalData: () => void;
  onOpenSites: () => void;
  onOpenUpdate: () => void;
  onOpenQr: () => void;
}

export function TopBar({
  champion,
  isPreviewing,
  isOnHome,
  state,
  update,
  localData,
  wsConnected,
  wakeLockActive,
  wakeLockSupported,
  layoutMode,
  isLandscape,
  onGoHome,
  onCycleLayoutMode,
  onToggleWakeLock,
  onOpenSearch,
  onOpenOcrSetup,
  onOpenSimulator,
  onOpenLocalData,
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
    statusText = state.source === 'lcu' ? '对局加载 / 进行中 · LCU' : '对局进行中 · Live API';
  } else if (state.phase === 'ChampSelect') {
    dotClass = 'live';
    statusText = '选人阶段 · LCU';
  } else if (state.lcuConnected) {
    dotClass = 'lcu';
    statusText = '客户端已连接 · 待机中';
  } else if (state.connectionHint) {
    dotClass = 'sim';
    statusText = '检测到客户端（点右上扫描图标查看连接状态）';
  }

  const hasUpdateDot =
    update.status === 'available' ||
    update.status === 'downloading' ||
    update.status === 'downloaded';

  const needsOcrAttention =
    state.ocrStatus.platform === 'win32' &&
    !state.ocrStatus.checking &&
    !state.ocrStatus.ready;

  const layoutLabel =
    layoutMode === 'auto'
      ? `自适应(${isLandscape ? '横' : '竖'})`
      : layoutMode === 'portrait'
        ? '模拟竖屏'
        : '模拟横屏';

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
        <button
          type="button"
          className={`home-nav-btn ${isOnHome ? 'active' : ''}`}
          onClick={onGoHome}
          title="返回软件首页查看个人胜率与近期战绩"
        >
          <Home size={14} />
          <span>首页战绩</span>
        </button>
        <button
          type="button"
          className={`layout-mode-btn ${layoutMode !== 'auto' ? 'active' : ''}`}
          onClick={onCycleLayoutMode}
          title="切换：自适应 / 模拟手机竖屏 (390×844) / 模拟手机横屏 (844×390)"
        >
          {layoutMode === 'landscape' ? (
            <MonitorSmartphone size={15} />
          ) : layoutMode === 'portrait' ? (
            <Smartphone size={15} />
          ) : (
            <RotateCw size={15} />
          )}
          <span className="layout-mode-text">{layoutLabel}</span>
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
        <button
          type="button"
          className="topbar-search-pill"
          onClick={onOpenSearch}
          title="快速搜索或切换英雄 (Ctrl+K)"
        >
          <Search size={15} />
          <span className="topbar-search-txt">搜英雄</span>
          <kbd className="topbar-kbd">Ctrl K</kbd>
        </button>
        <button
          type="button"
          className={`icon-btn icon-btn-badge ${state.autoOcrEnabled && state.ocrStatus.ready ? 'active' : ''}`}
          onClick={onOpenOcrSetup}
          title="海克斯自动识别与 OCR 环境设置"
        >
          <ScanSearch size={17} />
          {needsOcrAttention && <span className="update-badge-dot" style={{ background: '#fbbf24' }} />}
        </button>
        <button
          type="button"
          className={`icon-btn ${state.simulationActive ? 'active' : ''}`}
          onClick={onOpenSimulator}
          title="模拟选人测试"
        >
          <FlaskConical size={17} />
        </button>
        <button
          type="button"
          className={`icon-btn icon-btn-badge ${localData?.offlineMode || localData?.syncing ? 'active' : ''}`}
          onClick={onOpenLocalData}
          title={
            localData?.offlineMode
              ? '数据本地化中心（当前：纯离线模式）'
              : '数据本地化与全英雄离线缓存管理'
          }
        >
          <Database size={17} />
          {localData?.offlineMode && (
            <span className="update-badge-dot" style={{ background: '#4ade80' }} />
          )}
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
