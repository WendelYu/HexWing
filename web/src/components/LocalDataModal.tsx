import { Database, Download, FolderOpen, HardDrive, RefreshCw, ShieldCheck, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import type { LiveState, LocalDataStatus } from '../../../shared/types';

interface LocalDataModalProps {
  status: LocalDataStatus | null;
  state: LiveState;
  onClose: () => void;
  onSetOfflineMode: (enabled: boolean) => Promise<void>;
  onStartSync: () => Promise<void>;
  onCancelSync: () => Promise<void>;
  onOpenCacheDir: () => Promise<{ ok: boolean; cacheDir?: string; error?: string }>;
  onToggleChampSelectOverlay: (enabled: boolean) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts: number | null): string {
  if (!ts) return '尚未全量同步';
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

const STAGE_LABEL: Record<string, string> = {
  idle: '就绪',
  champions: '正在同步 Data Dragon 英雄、装备词条与胜率榜...',
  aramhex: '正在同步 AramHex 海克斯、鞋子与命定武器数据...',
  cchappy: '正在批量下载全英雄高玩攻略到本地...',
  opgg: '正在批量同步全英雄 OP.GG 实时加点与出装数据...',
  done: '全量三核本地化同步已完成',
  error: '同步遇到异常',
};

export function LocalDataModal({
  status,
  state,
  onClose,
  onSetOfflineMode,
  onStartSync,
  onCancelSync,
  onOpenCacheDir,
  onToggleChampSelectOverlay,
}: LocalDataModalProps) {
  const [msg, setMsg] = useState<string>('');
  const [busyMode, setBusyMode] = useState(false);

  const cachedHeroes = status?.cchappyCachedCount ?? 0;
  const totalHeroes = status?.cchappyTotalCount || status?.championsCount || 173;
  const coveragePct = totalHeroes > 0 ? Math.min(100, Math.round((cachedHeroes / totalHeroes) * 100)) : 0;
  const syncPct =
    status?.syncing && status.syncTotal > 0
      ? Math.min(100, Math.round((status.syncDone / status.syncTotal) * 100))
      : status?.syncStage === 'aramhex'
        ? 18
        : status?.syncStage === 'champions'
          ? 8
          : 0;

  const handleToggleOffline = async () => {
    if (!status) return;
    setBusyMode(true);
    setMsg('');
    try {
      await onSetOfflineMode(!status.offlineMode);
    } finally {
      setBusyMode(false);
    }
  };

  const handleOpenDir = async () => {
    setMsg('');
    const res = await onOpenCacheDir();
    if (!res.ok) {
      setMsg(res.error || (res.cacheDir ? `缓存目录：${res.cacheDir}` : '无法打开缓存目录'));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet local-data-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Database size={17} color="#0ac8b9" />
            <h3>数据本地化与离线缓存中心</h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={`ocr-status-card ${status?.offlineMode ? 'ok' : ''}`}>
            <div className="ocr-status-top">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {status?.offlineMode ? (
                  <WifiOff size={16} color="#4ade80" />
                ) : (
                  <ShieldCheck size={16} color="#0ac8b9" />
                )}
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: '#f0e6d2' }}>
                    {status?.offlineMode ? '纯本地离线模式已开启' : '本地优先 + 自动缓存模式'}
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>
                    {status?.offlineMode
                      ? '严格仅读取本地磁盘缓存，不发起外网请求，切英雄零延迟'
                      : '命中本地缓存时瞬间渲染，后台静默更新；可一键全量离线化'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={`mini-btn ${status?.offlineMode ? 'active' : ''}`}
                disabled={busyMode || !status}
                onClick={() => void handleToggleOffline()}
              >
                {status?.offlineMode ? '切回在线优先' : '开启纯本地模式'}
              </button>
            </div>
          </div>

          <div className="local-stats-grid">
            <div className="local-stat-box">
              <span className="local-stat-label">DDragon 英雄库</span>
              <span className="local-stat-val">{status?.championsCount ?? 0} 位</span>
              <span className="local-stat-sub">v{status?.ddragonVersion || '--'}</span>
            </div>
            <div className="local-stat-box">
              <span className="local-stat-label">AramHex 海克斯</span>
              <span className="local-stat-val">{status?.aramhexAugmentCount ?? 0} 条</span>
              <span className="local-stat-sub">
                版本 {status?.aramhexPatch || '--'} · 命定武器 {status?.fatedWeaponHeroCount ?? 0} 英雄
              </span>
            </div>
            <div className="local-stat-box">
              <span className="local-stat-label">CCHappy 本地攻略</span>
              <span className="local-stat-val">
                {cachedHeroes} / {totalHeroes}
              </span>
              <span className="local-stat-sub">覆盖率 {coveragePct}%</span>
            </div>
            <div className="local-stat-box">
              <span className="local-stat-label">本地占用与同步</span>
              <span className="local-stat-val">{formatBytes(status?.totalSizeBytes ?? 0)}</span>
              <span className="local-stat-sub">{formatTime(status?.lastFullSyncAt ?? null)}</span>
            </div>
          </div>

          <div className="local-progress-card">
            <div className="local-progress-head">
              <span>
                {status?.syncing
                  ? STAGE_LABEL[status.syncStage] || '同步中...'
                  : `全英雄本地离线包覆盖度 (${cachedHeroes}/${totalHeroes})`}
              </span>
              <span style={{ color: '#0ac8b9', fontWeight: 800 }}>
                {status?.syncing
                  ? status.syncTotal > 0
                    ? `${status.syncDone}/${status.syncTotal} (${syncPct}%)`
                    : `${syncPct}%`
                  : `${coveragePct}%`}
              </span>
            </div>
            <div className="local-progress-track">
              <div
                className="local-progress-fill"
                style={{ width: `${status?.syncing ? syncPct : coveragePct}%` }}
              />
            </div>
            {status?.syncStage === 'done' && !status.syncing && (
              <div style={{ fontSize: 11, color: '#4ade80' }}>
                ✓ 全量本地数据已就绪
                {status.syncFailedCount > 0
                  ? `（${status.syncFailedCount} 位冷门英雄暂无攻略已跳过）`
                  : ''}
              </div>
            )}
            {status?.syncWarning && !status.syncing && (
              <div style={{ fontSize: 11, color: '#fde68a' }}>
                ⚠ 部分数据源提示：{status.syncWarning}
              </div>
            )}
            {status?.syncError && (
              <div style={{ fontSize: 11, color: '#fca5a5' }}>同步异常：{status.syncError}</div>
            )}
          </div>

          <div className="local-toggle-row">
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f0e6d2' }}>
                选人界面英雄头像悬浮胜率与排名
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                在 LoL 选人界面中，将所有己方与备选池英雄的胜率与排名直接悬浮在头像上（仅客户端前台时显示）
              </div>
            </div>
            <button
              type="button"
              className={`mini-btn ${state.champSelectOverlayEnabled !== false ? 'active' : ''}`}
              onClick={() => void onToggleChampSelectOverlay(state.champSelectOverlayEnabled === false)}
            >
              {state.champSelectOverlayEnabled !== false ? '已开启' : '已关闭'}
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {status?.syncing ? (
              <button type="button" className="secondary-btn" style={{ flex: 1 }} onClick={() => void onCancelSync()}>
                <RefreshCw size={15} className="spin" />
                取消同步
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn"
                style={{ flex: 1 }}
                onClick={() => void onStartSync()}
              >
                <Download size={15} />
                一键全量下载到本地
              </button>
            )}
            <button type="button" className="secondary-btn" onClick={() => void handleOpenDir()}>
              <FolderOpen size={15} />
              打开本地目录
            </button>
          </div>

          {status?.dataDir && (
            <div className="local-dir-box">
              <div className="local-dir-line" title={status.dataDir}>
                <HardDrive size={12} />
                <span>数据目录：{status.dataDir}</span>
              </div>
              {status.logDir && (
                <div className="local-dir-line" title={status.logDir}>
                  <HardDrive size={12} />
                  <span>日志目录：{status.logDir}</span>
                </div>
              )}
            </div>
          )}
          {msg && <div style={{ fontSize: 11.5, color: '#fde68a' }}>{msg}</div>}
        </div>
      </div>
    </div>
  );
}
