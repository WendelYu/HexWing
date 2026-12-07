import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { diagLogger } from '../server/logger.js';
import type { UpdateState } from '../shared/types.js';
import {
  FallbackGithubUpdater,
  GITHUB_RELEASES_URL,
  type UpdateBridge,
} from '../server/updater.js';

const { autoUpdater } = electronUpdater;

function normalizeReleaseNotes(notes: unknown): string | undefined {
  if (!notes) return undefined;
  if (typeof notes === 'string') return notes.replace(/<[^>]+>/g, '').trim() || undefined;
  if (Array.isArray(notes)) {
    const joined = notes
      .map((entry) => {
        if (typeof entry === 'string') return entry;
        if (entry && typeof entry === 'object' && 'note' in entry) {
          return String((entry as { note?: unknown }).note ?? '');
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
    return joined.replace(/<[^>]+>/g, '').trim() || undefined;
  }
  return undefined;
}

export class ElectronAppUpdater implements UpdateBridge {
  private state: UpdateState;
  private listeners = new Set<(state: UpdateState) => void>();
  private fallback: FallbackGithubUpdater | null = null;
  private lastProgressEmit = 0;
  private startupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly onBeforeInstall: () => Promise<void>) {
    const currentVersion = app.getVersion();
    const canAutoInstall = app.isPackaged && process.platform === 'win32';

    this.state = {
      status: 'idle',
      currentVersion,
      releaseUrl: GITHUB_RELEASES_URL,
      isDesktopApp: true,
      canAutoInstall,
    };

    if (!app.isPackaged) {
      this.fallback = new FallbackGithubUpdater(currentVersion, true);
      this.fallback.subscribe((next) => {
        this.state = next;
        this.emit();
      });
      return;
    }

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.disableWebInstaller = true;

    autoUpdater.on('checking-for-update', () => {
      this.setState({ status: 'checking', error: undefined });
    });

    autoUpdater.on('update-available', (info) => {
      const latestVersion = info.version.replace(/^v/i, '');
      diagLogger.info('Updater', '发现新版本', { currentVersion, latestVersion });
      this.setState({
        status: 'available',
        latestVersion,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes),
        releaseUrl: `${GITHUB_RELEASES_URL}/tag/v${latestVersion}`,
        checkedAt: Date.now(),
        error: undefined,
      });
    });

    autoUpdater.on('update-not-available', (info) => {
      this.setState({
        status: 'not-available',
        latestVersion: info.version.replace(/^v/i, ''),
        checkedAt: Date.now(),
        error: undefined,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      const now = Date.now();
      if (now - this.lastProgressEmit < 300 && progress.percent < 99.5) return;
      this.lastProgressEmit = now;
      this.setState({
        status: 'downloading',
        percent: Math.round(progress.percent * 10) / 10,
        transferredBytes: progress.transferred,
        totalBytes: progress.total,
        bytesPerSecond: progress.bytesPerSecond,
        error: undefined,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      const latestVersion = info.version.replace(/^v/i, '');
      diagLogger.info('Updater', '更新包下载完成', { latestVersion });
      this.setState({
        status: 'downloaded',
        latestVersion,
        percent: 100,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes) ?? this.state.releaseNotes,
        releaseUrl: `${GITHUB_RELEASES_URL}/tag/v${latestVersion}`,
        error: undefined,
      });
    });

    autoUpdater.on('error', (err) => {
      const message = err instanceof Error ? err.message : String(err);
      diagLogger.error('Updater', '自动更新异常', { error: message });
      this.setState({
        status: 'error',
        error: `自动更新出错: ${message}`,
        checkedAt: Date.now(),
      });
    });
  }

  scheduleStartupCheck(delayMs = 6000): void {
    if (!app.isPackaged) return;
    if (this.startupTimer) clearTimeout(this.startupTimer);
    this.startupTimer = setTimeout(() => {
      void this.checkForUpdates().catch(() => undefined);
    }, delayMs);
  }

  dispose(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private setState(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.emit();
    return this.state;
  }

  getState(): UpdateState {
    return this.state;
  }

  subscribe(listener: (state: UpdateState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async checkForUpdates(): Promise<UpdateState> {
    if (this.fallback) {
      return this.fallback.checkForUpdates();
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.setState({
        status: 'error',
        error: `检查更新失败: ${message}`,
        checkedAt: Date.now(),
      });
    }
    return this.state;
  }

  async downloadUpdate(): Promise<UpdateState> {
    if (this.fallback) {
      return this.fallback.downloadUpdate();
    }
    if (this.state.status === 'downloading' || this.state.status === 'downloaded') {
      return this.state;
    }
    try {
      this.setState({ status: 'downloading', percent: 0, error: undefined });
      await autoUpdater.downloadUpdate();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.setState({
        status: 'error',
        error: `下载更新失败: ${message}`,
      });
    }
    return this.state;
  }

  async quitAndInstall(): Promise<void> {
    if (!app.isPackaged) {
      throw new Error('开发模式不支持应用内安装');
    }
    if (!this.state.canAutoInstall) {
      throw new Error('当前平台未签名构建不支持应用内静默替换，请使用页面链接下载最新版镜像安装');
    }
    diagLogger.info('Updater', '准备退出并静默安装更新', {
      currentVersion: this.state.currentVersion,
      latestVersion: this.state.latestVersion,
    });
    await this.onBeforeInstall();
    // Silent in-place upgrade (/S --updated --force-run) with automatic relaunch
    autoUpdater.quitAndInstall(true, true);
  }
}
