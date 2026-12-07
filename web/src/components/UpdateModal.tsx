import { CheckCircle2, Download, ExternalLink, RefreshCw, RotateCw, X } from 'lucide-react';
import { useState } from 'react';
import type { UpdateState } from '../../../shared/types';

interface UpdateModalProps {
  update: UpdateState;
  onClose: () => void;
  onCheck: () => Promise<void>;
  onDownload: () => Promise<void>;
  onInstall: () => Promise<void>;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal({
  update,
  onClose,
  onCheck,
  onDownload,
  onInstall,
}: UpdateModalProps) {
  const [actionError, setActionError] = useState<string | null>(null);

  const statusText: Record<UpdateState['status'], string> = {
    idle: '尚未检查更新',
    checking: '正在连接 GitHub Releases 检查最新版本...',
    available: `发现新版本 v${update.latestVersion}`,
    'not-available': '当前已是最新版本',
    downloading: `正在在线下载更新 (${update.percent ?? 0}%)...`,
    downloaded: `新版本 v${update.latestVersion} 已下载完成`,
    error: update.error || '检查或下载更新失败',
    unsupported: update.error || '当前环境不支持应用内更新',
  };

  const handleInstall = async () => {
    setActionError(null);
    try {
      await onInstall();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">HexWing · 在线版本更新</h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <div className="modal-body">
          <div className="external-hero-head">
            <img src="/logo.png" alt="HexWing Logo" />
            <div>
              <div style={{ fontSize: 17, fontWeight: 700, color: '#f0e6d2' }}>
                HexWing 海克斯僚机
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
                当前版本：v{update.currentVersion}
                {update.latestVersion ? ` · 最新版本：v${update.latestVersion}` : ''}
              </div>
            </div>
          </div>

          <div className="diag-item">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {update.status === 'not-available' && <CheckCircle2 size={15} color="#34d399" />}
              <span>{statusText[update.status]}</span>
            </span>
          </div>

          {update.status === 'downloading' && (
            <div className="site-card">
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.min(100, Math.max(0, update.percent ?? 0))}%` }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#94a3b8' }}>
                <span>
                  {formatBytes(update.transferredBytes)} / {formatBytes(update.totalBytes)}
                </span>
                <span>
                  {update.bytesPerSecond ? `${formatBytes(update.bytesPerSecond)}/s` : ''}
                </span>
              </div>
            </div>
          )}

          {update.releaseNotes && (
            <div className="site-card">
              <div style={{ fontSize: 12, fontWeight: 700, color: '#c8aa6e' }}>更新说明</div>
              <div style={{ fontSize: 12, color: '#cbd5e1', whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
                {update.releaseNotes}
              </div>
            </div>
          )}

          {(actionError || (update.status === 'error' && update.error)) && (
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
              {actionError || update.error}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {update.status === 'downloaded' && update.canAutoInstall && (
              <button type="button" className="primary-btn" onClick={() => void handleInstall()}>
                <RotateCw size={16} />
                立即重启并安装 v{update.latestVersion}
              </button>
            )}

            {update.status === 'available' && update.isDesktopApp && (
              <button type="button" className="primary-btn" onClick={() => void onDownload()}>
                <Download size={16} />
                立即在线下载更新
              </button>
            )}

            {update.status === 'downloaded' && !update.canAutoInstall && (
              <a
                className="primary-btn"
                href={update.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} />
                前往 GitHub Release 下载新安装包
              </a>
            )}

            <button
              type="button"
              className="secondary-btn"
              disabled={update.status === 'checking' || update.status === 'downloading'}
              onClick={() => void onCheck()}
            >
              <RefreshCw size={15} />
              {update.status === 'checking' ? '正在检查...' : '检查更新'}
            </button>

            {update.mirrorDownloadUrl && (
              <a
                className="secondary-btn"
                href={update.mirrorDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Download size={14} />
                国内加速镜像直链下载安装包
              </a>
            )}

            <a
              className="secondary-btn"
              href={update.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={14} />
              在 GitHub Releases 查看全部版本
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
