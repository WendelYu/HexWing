import {
  CloudDownload,
  Crown,
  Gauge,
  QrCode,
  Radar,
  ScanSearch,
  Search,
  Sun,
  Swords,
} from 'lucide-react';
import type {
  ChampionInfo,
  LiveBattlePayload,
  LiveState,
  LocalDataStatus,
  UpdateState,
} from '../../../shared/types';

export type AppNavView = 'home' | 'battle' | 'tiers' | 'champion' | 'downloads';

interface TopBarProps {
  activeView: AppNavView;
  champion: ChampionInfo | null;
  liveChampion: ChampionInfo | null;
  liveBattle: LiveBattlePayload | null;
  state: LiveState;
  update: UpdateState;
  localData: LocalDataStatus | null;
  wsConnected: boolean;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  isDesktopClient: boolean;
  onSelectView: (view: AppNavView) => void;
  onToggleWakeLock: () => void;
  onOpenSearch: () => void;
  onOpenOcrSetup: () => void;
  onOpenQr: () => void;
}

export function TopBar({
  activeView,
  champion,
  liveChampion,
  liveBattle,
  state,
  update,
  localData,
  wsConnected,
  wakeLockActive,
  wakeLockSupported,
  isDesktopClient,
  onSelectView,
  onToggleWakeLock,
  onOpenSearch,
  onOpenOcrSetup,
  onOpenQr,
}: TopBarProps) {
  let dotClass = 'idle';
  let statusText = '等待游戏客户端';

  if (!wsConnected) {
    dotClass = 'idle';
    statusText = '正在重连本地服务...';
  } else if (state.phase === 'InGame') {
    dotClass = 'live';
    statusText = state.playerLevel
      ? `对局进行中 · Lv.${state.playerLevel}`
      : '对局进行中';
  } else if (state.phase === 'ChampSelect') {
    dotClass = 'live';
    statusText = '选人阶段 · 自动同步中';
  } else if (state.lcuConnected) {
    dotClass = 'lcu';
    statusText = '客户端已连接';
  } else if (state.connectionHint) {
    dotClass = 'lcu';
    statusText = '检测到客户端（点局内助手查看权限）';
  }

  const hasUpdateBadge =
    update.status === 'available' ||
    update.status === 'downloading' ||
    update.status === 'downloaded';

  const isSyncingData = Boolean(localData?.syncing);

  const needsOcrAttention =
    state.ocrStatus.platform === 'win32' &&
    !state.ocrStatus.checking &&
    !state.ocrStatus.ready;

  const targetHero = champion ?? liveChampion;

  return (
    <header className="topbar">
      {/* Brand + Live Status (Draggable on desktop) */}
      <div className="topbar-brand">
        <img className="topbar-logo" src="/logo.png" alt="HexWing" draggable={false} />
        <div className="topbar-brand-meta">
          <div className="topbar-brand-row">
            <span className="topbar-brand-name">HexWing</span>
            <span className="topbar-brand-sub">海克斯僚机</span>
          </div>
          <div className="status-row">
            <span className={`status-dot ${dotClass}`} />
            <span>{statusText}</span>
          </div>
        </div>
      </div>

      {/* Primary Commercial Navigation Tabs */}
      <nav className="topbar-nav" aria-label="主导航">
        <button
          type="button"
          className={`topbar-nav-tab ${activeView === 'home' ? 'active' : ''}`}
          onClick={() => onSelectView('home')}
        >
          <Gauge size={14} />
          <span>海斗查分</span>
        </button>

        <button
          type="button"
          className={`topbar-nav-tab ${activeView === 'battle' ? 'active' : ''} ${
            liveBattle?.mode === 'live' ? 'has-live' : ''
          }`}
          onClick={() => onSelectView('battle')}
          title="查看本局双方 10 名玩家的实时海斗隐藏分、头号威胁与突破口"
        >
          <Radar size={14} />
          <span>对战十人分</span>
          {liveBattle?.mode === 'live' && <span className="topbar-tab-dot" style={{ background: '#34d399' }} />}
        </button>

        <button
          type="button"
          className={`topbar-nav-tab ${activeView === 'tiers' ? 'active' : ''}`}
          onClick={() => onSelectView('tiers')}
        >
          <Crown size={14} />
          <span>英雄梯度榜</span>
        </button>

        <button
          type="button"
          className={`topbar-nav-tab ${activeView === 'champion' ? 'active' : ''} ${liveChampion ? 'has-live' : ''}`}
          onClick={() => {
            if (targetHero) {
              onSelectView('champion');
            } else {
              onOpenSearch();
            }
          }}
          title={
            targetHero
              ? `查看 ${targetHero.zhName} 的海克斯强化与出装攻略`
              : '点击搜索并查看任意英雄攻略'
          }
        >
          {targetHero ? (
            <img className="topbar-tab-avatar" src={targetHero.iconUrl} alt={targetHero.zhName} />
          ) : (
            <Swords size={14} />
          )}
          <span>{targetHero ? `${targetHero.zhName} 攻略` : '英雄攻略'}</span>
          {targetHero?.winRate !== undefined && (
            <em className="topbar-tab-wr">{(targetHero.winRate * 100).toFixed(1)}%</em>
          )}
        </button>

        <button
          type="button"
          className={`topbar-nav-tab ${activeView === 'downloads' ? 'active' : ''}`}
          onClick={() => onSelectView('downloads')}
          title="客户端版本在线更新、全英雄离线数据包下载与数据源管理"
        >
          <CloudDownload size={14} />
          <span>
            {update.status === 'downloading'
              ? `下载更新 ${update.percent ?? 0}%`
              : isSyncingData
                ? '同步数据中'
                : '下载与更新'}
          </span>
          {(hasUpdateBadge || isSyncingData) && <span className="topbar-tab-dot" />}
        </button>
      </nav>

      {/* Dedicated Unobstructed Native Window Drag Zone */}
      <div className="topbar-drag-spacer" aria-hidden="true" />

      {/* Right Quick Utilities (Safely clear of Windows native caption controls) */}
      <div className="topbar-actions">
        <button
          type="button"
          className="topbar-search-pill"
          onClick={onOpenSearch}
          title="快速搜索或切换英雄攻略 (Ctrl+K)"
        >
          <Search size={14} />
          <span className="topbar-search-txt">搜英雄</span>
          <kbd className="topbar-kbd">Ctrl K</kbd>
        </button>

        <button
          type="button"
          className={`topbar-util-btn ${state.autoOcrEnabled && state.ocrStatus.ready ? 'active' : ''}`}
          onClick={onOpenOcrSetup}
          title="海克斯自动识图、局内悬浮窗位置与快捷键设置"
        >
          <ScanSearch size={15} />
          <span className="topbar-util-txt">局内助手</span>
          {needsOcrAttention && (
            <span className="update-badge-dot" style={{ background: '#fbbf24' }} />
          )}
        </button>

        <button
          type="button"
          className="topbar-util-btn"
          onClick={onOpenQr}
          title="手机局域网扫码开启第二副屏实时同步"
        >
          <QrCode size={15} />
          <span className="topbar-util-txt">手机副屏</span>
        </button>

        {!isDesktopClient && wakeLockSupported && (
          <button
            type="button"
            className={`icon-btn ${wakeLockActive ? 'active' : ''}`}
            onClick={onToggleWakeLock}
            title={wakeLockActive ? '手机屏幕常亮已开启' : '开启手机屏幕常亮'}
          >
            <Sun size={16} />
          </button>
        )}
      </div>
    </header>
  );
}
