import {
  CheckCircle2,
  CloudDownload,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  RefreshCw,
  RotateCw,
  ScanSearch,
  Settings2,
  ShieldCheck,
  Sparkles,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import type { LiveState, LocalDataStatus, UpdateState } from '../../../shared/types';
import { emitToast } from './ToastHost';

interface DownloadCenterViewProps {
  update: UpdateState;
  localData: LocalDataStatus | null;
  state: LiveState;
  hasWinRates: boolean;
  winRatePatch?: string;
  onCheckUpdate: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onStartLocalSync: () => Promise<void>;
  onCancelLocalSync: () => Promise<void>;
  onSetOfflineMode: (enabled: boolean) => Promise<void>;
  onOpenCacheDir: () => Promise<{ ok: boolean; cacheDir?: string; error?: string }>;
  onRefreshWinRates: () => Promise<void>;
  onToggleChampSelectOverlay: (enabled: boolean) => Promise<void>;
  onOpenOcrSetup: () => void;
  onOpenSites: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSyncTime(ts: number | null | undefined): string {
  if (!ts) return '尚未全量下载';
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '已同步';
  }
}

const SYNC_STAGE_TEXT: Record<string, string> = {
  idle: '就绪',
  champions: '阶段 1/4 · 正在同步 Data Dragon 英雄、装备词条与国服胜率...',
  aramhex: '阶段 2/4 · 正在下载国服海克斯强化、鞋子与命定武器全量包...',
  cchappy: '阶段 3/4 · 正在批量下载全英雄高玩流派攻略...',
  opgg: '阶段 4/4 · 正在批量同步全英雄 OP.GG 实时加点与出装数据...',
  done: '全量三核离线数据包下载完成',
  error: '同步遇到异常',
};

export function DownloadCenterView({
  update,
  localData,
  state,
  hasWinRates,
  winRatePatch,
  onCheckUpdate,
  onDownloadUpdate,
  onInstallUpdate,
  onStartLocalSync,
  onCancelLocalSync,
  onSetOfflineMode,
  onOpenCacheDir,
  onRefreshWinRates,
  onToggleChampSelectOverlay,
  onOpenOcrSetup,
  onOpenSites,
}: DownloadCenterViewProps) {
  const [installErr, setInstallErr] = useState<string | null>(null);
  const [refreshingWr, setRefreshingWr] = useState(false);
  const [togglingOffline, setTogglingOffline] = useState(false);
  const [dirMsg, setDirMsg] = useState('');

  const cachedHeroes = localData?.cchappyCachedCount ?? 0;
  const totalHeroes = localData?.cchappyTotalCount || localData?.championsCount || 173;
  const coveragePct =
    totalHeroes > 0 ? Math.min(100, Math.round((cachedHeroes / totalHeroes) * 100)) : 0;
  const syncPct =
    localData?.syncing && localData.syncTotal > 0
      ? Math.min(100, Math.round((localData.syncDone / localData.syncTotal) * 100))
      : localData?.syncStage === 'aramhex'
        ? 22
        : localData?.syncStage === 'champions'
          ? 10
          : coveragePct;

  const updateStatusLabel: Record<UpdateState['status'], string> = {
    idle: '点击「检查最新版本」可在线检测并一键升级',
    checking: '正在连接更新服务器检测新版本...',
    available: `发现新版本 v${update.latestVersion} · 支持应用内高速在线下载与静默升级`,
    'not-available': `当前已是最新版本 (v${update.currentVersion})`,
    downloading: `正在高速下载更新包 (${update.percent ?? 0}%)...`,
    downloaded: `新版本 v${update.latestVersion} 已下载就绪，点击即可一键覆盖安装`,
    error: update.error || '检查或下载更新受阻，可使用下方国内加速直链下载',
    unsupported: update.error || '当前运行模式请通过安装包链接更新',
  };

  const handleInstall = async () => {
    setInstallErr(null);
    try {
      await onInstallUpdate();
    } catch (err) {
      setInstallErr(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRefreshWr = async () => {
    setRefreshingWr(true);
    try {
      await onRefreshWinRates();
      emitToast('国服海克斯胜率与强化数据已更新至最新', 'success');
    } catch (err) {
      emitToast(err instanceof Error ? err.message : '更新胜率失败', 'gold');
    } finally {
      setRefreshingWr(false);
    }
  };

  const handleToggleOffline = async () => {
    if (!localData) return;
    setTogglingOffline(true);
    try {
      const next = !localData.offlineMode;
      await onSetOfflineMode(next);
      emitToast(next ? '已切换至纯本地离线模式（零外网请求）' : '已恢复本地优先 + 在线同步模式', 'info');
    } finally {
      setTogglingOffline(false);
    }
  };

  const handleOpenDir = async () => {
    setDirMsg('');
    const res = await onOpenCacheDir();
    if (!res.ok) {
      setDirMsg(res.error || (res.cacheDir ? `数据目录路径：${res.cacheDir}` : '无法打开本地目录'));
    }
  };

  return (
    <div className="dl-center-wrap">
      <div className="dl-center-inner">
        <section className="home-card dl-hero-banner">
          <div className="dl-hero-left">
            <div className="dl-hero-icon">
              <CloudDownload size={22} color="#2dd4bf" />
            </div>
            <div>
              <h2>在线下载与版本更新中心</h2>
              <span>
                一站式管理客户端在线升级、173 位全英雄海克斯离线数据包下载、国服实时胜率同步与系统识图组件安装
              </span>
            </div>
          </div>
          <div className="dl-hero-badges">
            <span className="tier-patch-badge">客户端 v{update.currentVersion}</span>
            {winRatePatch && <span className="tier-patch-badge">数据 Patch {winRatePatch}</span>}
          </div>
        </section>

        <div className="dl-grid-2">
          {/* CARD 1: Client Software Online Update */}
          <section className="home-card dl-section-card">
            <div className="dl-sec-head">
              <div className="dl-sec-title">
                <Sparkles size={16} color="#c8aa6e" />
                <strong>客户端版本在线更新</strong>
              </div>
              <span
                className={`dl-status-pill ${
                  update.status === 'available' || update.status === 'downloaded'
                    ? 'new'
                    : update.status === 'not-available'
                      ? 'ok'
                      : ''
                }`}
              >
                {update.status === 'available' || update.status === 'downloaded'
                  ? `新版本 v${update.latestVersion}`
                  : update.status === 'downloading'
                    ? `下载中 ${update.percent ?? 0}%`
                    : `当前 v${update.currentVersion}`}
              </span>
            </div>

            <div className="dl-status-box">
              {update.status === 'not-available' && <CheckCircle2 size={16} color="#34d399" />}
              <span>{updateStatusLabel[update.status]}</span>
            </div>

            {update.status === 'downloading' && (
              <div className="local-progress-card">
                <div className="local-progress-head">
                  <span>正在下载新版本安装包...</span>
                  <strong style={{ color: '#2dd4bf' }}>{update.percent ?? 0}%</strong>
                </div>
                <div className="local-progress-track">
                  <div
                    className="local-progress-fill"
                    style={{ width: `${Math.min(100, Math.max(2, update.percent ?? 0))}%` }}
                  />
                </div>
                <div className="dl-progress-sub">
                  <span>
                    {formatBytes(update.transferredBytes)}
                    {update.totalBytes ? ` / ${formatBytes(update.totalBytes)}` : ''}
                  </span>
                  <span>
                    {update.bytesPerSecond ? `${formatBytes(update.bytesPerSecond)}/s` : '加速传输中'}
                  </span>
                </div>
              </div>
            )}

            {update.releaseNotes && (
              <div className="dl-notes-box">
                <div className="dl-notes-title">新版本更新内容</div>
                <div className="dl-notes-body">{update.releaseNotes}</div>
              </div>
            )}

            {installErr && <div className="hm-search-err">{installErr}</div>}

            <div className="dl-action-stack">
              {update.status === 'downloaded' && update.canAutoInstall && (
                <button type="button" className="primary-btn" onClick={() => void handleInstall()}>
                  <RotateCw size={15} />
                  立即重启并静默安装 v{update.latestVersion}（保留全部本地数据）
                </button>
              )}

              {update.status === 'available' && update.isDesktopApp && (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => void onDownloadUpdate()}
                >
                  <Download size={15} />
                  立即在线下载 v{update.latestVersion} 更新包（自动加速通道）
                </button>
              )}

              <div className="dl-btn-row">
                <button
                  type="button"
                  className={
                    update.status === 'available' || update.status === 'downloaded'
                      ? 'secondary-btn'
                      : 'primary-btn'
                  }
                  style={{ flex: 1 }}
                  disabled={update.status === 'checking' || update.status === 'downloading'}
                  onClick={() => void onCheckUpdate()}
                >
                  <RefreshCw size={14} className={update.status === 'checking' ? 'spin' : ''} />
                  {update.status === 'checking' ? '正在检查新版本...' : '在线检查最新版本'}
                </button>

                {update.mirrorDownloadUrl && (
                  <a
                    className="secondary-btn"
                    href={update.mirrorDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="通过国内加速镜像直接下载 Windows 安装包"
                  >
                    <CloudDownload size={14} />
                    国内镜像直链下载
                  </a>
                )}

                <a
                  className="secondary-btn"
                  href={update.releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} />
                  GitHub 发布页
                </a>
              </div>
            </div>
          </section>

          {/* CARD 2: Full Hero Strategy & Augment Offline Pack Online Download */}
          <section className="home-card dl-section-card">
            <div className="dl-sec-head">
              <div className="dl-sec-title">
                <Database size={16} color="#0ac8b9" />
                <strong>全英雄数据与攻略在线下载（本地极速包）</strong>
              </div>
              <button
                type="button"
                className={`mini-btn ${localData?.offlineMode ? 'active' : ''}`}
                disabled={togglingOffline || !localData}
                onClick={() => void handleToggleOffline()}
              >
                {localData?.offlineMode ? <WifiOff size={11} /> : <ShieldCheck size={11} />}
                {localData?.offlineMode ? '当前：纯离线极速' : '当前：本地优先+自动更新'}
              </button>
            </div>

            <div className="local-stats-grid">
              <div className="local-stat-box">
                <span className="local-stat-label">全英雄基础库</span>
                <span className="local-stat-val">{localData?.championsCount ?? 0} 位</span>
                <span className="local-stat-sub">DDragon v{localData?.ddragonVersion || '--'}</span>
              </div>
              <div className="local-stat-box">
                <span className="local-stat-label">海克斯与命定武器</span>
                <span className="local-stat-val">{localData?.aramhexAugmentCount ?? 0} 条</span>
                <span className="local-stat-sub">
                  {hasWinRates ? `版本 ${localData?.aramhexPatch || winRatePatch || '--'}` : '待同步'}
                  {localData?.aramhexMatches
                    ? ` · ${(localData.aramhexMatches / 10000).toFixed(0)}万局`
                    : ` · 命定 ${localData?.fatedWeaponHeroCount ?? 0} 英雄`}
                </span>
              </div>
              <div className="local-stat-box">
                <span className="local-stat-label">高玩攻略 / OP.GG 加点</span>
                <span className="local-stat-val">
                  {cachedHeroes} / {localData?.opggCachedCount ?? 0}
                </span>
                <span className="local-stat-sub">
                  攻略 {coveragePct}% · OP.GG {localData?.opggPatch ? `v${localData.opggPatch}` : '按需同步'}
                </span>
              </div>
              <div className="local-stat-box">
                <span className="local-stat-label">本地占用 · 自动版本监测</span>
                <span className="local-stat-val">{formatBytes(localData?.totalSizeBytes)}</span>
                <span className="local-stat-sub">
                  每 {localData?.autoRefreshIntervalMin ?? 30} 分钟自动检测新版本 · {formatSyncTime(localData?.lastFullSyncAt)}
                </span>
              </div>
            </div>

            <div className="local-progress-card">
              <div className="local-progress-head">
                <span>
                  {localData?.syncing
                    ? SYNC_STAGE_TEXT[localData.syncStage] || '正在在线下载数据包...'
                    : `全英雄离线攻略包就绪度 (${cachedHeroes}/${totalHeroes})`}
                </span>
                <strong style={{ color: '#0ac8b9' }}>
                  {localData?.syncing && localData.syncTotal > 0
                    ? `${localData.syncDone}/${localData.syncTotal} (${syncPct}%)`
                    : `${syncPct}%`}
                </strong>
              </div>
              <div className="local-progress-track">
                <div className="local-progress-fill" style={{ width: `${syncPct}%` }} />
              </div>
              {localData?.syncWarning && !localData.syncing && (
                <div style={{ fontSize: 11.5, color: '#fde68a' }}>
                  提示：{localData.syncWarning}
                </div>
              )}
              {localData?.syncError && (
                <div style={{ fontSize: 11.5, color: '#fca5a5' }}>
                  下载异常：{localData.syncError}
                </div>
              )}
            </div>

            <div className="dl-btn-row">
              {localData?.syncing ? (
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ flex: 1 }}
                  onClick={() => void onCancelLocalSync()}
                >
                  <RefreshCw size={14} className="spin" />
                  停止下载
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-btn"
                  style={{ flex: 1 }}
                  onClick={() => void onStartLocalSync()}
                >
                  <Download size={15} />
                  一键在线下载全量数据包
                </button>
              )}

              <button
                type="button"
                className="secondary-btn"
                disabled={refreshingWr}
                onClick={() => void handleRefreshWr()}
              >
                <RefreshCw size={14} className={refreshingWr ? 'spin' : ''} />
                刷新胜率榜
              </button>

              <button type="button" className="secondary-btn" onClick={() => void handleOpenDir()}>
                <FolderOpen size={14} />
                打开数据目录
              </button>
            </div>

            {localData?.dataDir && (
              <div className="local-dir-box">
                <div className="local-dir-line" title={localData.dataDir}>
                  <HardDrive size={12} />
                  <span>存储位置：{localData.dataDir}（升级版本自动保留）</span>
                </div>
              </div>
            )}
            {dirMsg && <div style={{ fontSize: 11.5, color: '#fde68a' }}>{dirMsg}</div>}
          </section>
        </div>

        {/* CARD 3: Game Companion Engine, OCR Language Pack & Data Source Settings */}
        <section className="home-card dl-tools-strip">
          <div className="dl-tool-item">
            <div className="dl-tool-info">
              <div className="dl-tool-title">
                <ScanSearch size={15} color="#c8aa6e" />
                <strong>Windows 简体中文 OCR 识图组件 & 局内快捷键</strong>
              </div>
              <span>
                状态：
                {state.ocrStatus.ready
                  ? `中文识图组件已就绪 (${state.ocrStatus.selectedLanguage || 'zh-CN'}) · 局内三/四选一免按键自动识别`
                  : state.ocrStatus.platform === 'win32'
                    ? '尚未检测到简体中文 OCR 语言包，点击右侧可一键在线安装'
                    : '桌面端自动识图仅在 Windows 系统生效'}
              </span>
            </div>
            <button type="button" className="secondary-btn" onClick={onOpenOcrSetup}>
              <Wrench size={14} />
              OCR 组件安装与快捷键设置
            </button>
          </div>

          <div className="dl-tool-item">
            <div className="dl-tool-info">
              <div className="dl-tool-title">
                <Sparkles size={15} color="#2dd4bf" />
                <strong>选人界面英雄头像悬浮胜率与排名</strong>
              </div>
              <span>
                在英雄联盟选人阶段，自动将己方 5 人与上方备选池所有英雄的胜率与排名悬浮在头像上（切出客户端自动隐藏）
              </span>
            </div>
            <button
              type="button"
              className={`mini-btn ${state.champSelectOverlayEnabled !== false ? 'active' : ''}`}
              onClick={() =>
                void onToggleChampSelectOverlay(state.champSelectOverlayEnabled === false)
              }
            >
              {state.champSelectOverlayEnabled !== false ? '已开启' : '已关闭'}
            </button>
          </div>

          <div className="dl-tool-item">
            <div className="dl-tool-info">
              <div className="dl-tool-title">
                <Settings2 size={15} color="#94a3b8" />
                <strong>第三方大数据网站源管理</strong>
              </div>
              <span>
                管理英雄攻略顶部的多站点切换栏（CCHappy / AramHex / OP.GG / 腾讯 101）或添加自定义攻略站点
              </span>
            </div>
            <button type="button" className="secondary-btn" onClick={onOpenSites}>
              <Settings2 size={14} />
              配置数据源网站
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
