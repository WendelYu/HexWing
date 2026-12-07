import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { stat, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { diagLogger } from '../server/logger.js';
import type { UpdateState } from '../shared/types.js';
import {
  buildInstallerDownloadUrls,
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
  private mirrorProbe: FallbackGithubUpdater;
  private mirrorDownloadedExe: string | null = null;
  private usedMirrorFallback = false;
  private lastProgressEmit = 0;
  private startupTimer: NodeJS.Timeout | null = null;

  constructor(private readonly onBeforeInstall: () => Promise<void>) {
    const currentVersion = app.getVersion();
    const canAutoInstall = app.isPackaged && process.platform === 'win32';
    this.mirrorProbe = new FallbackGithubUpdater(currentVersion, true);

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
      this.usedMirrorFallback = false;
      this.mirrorDownloadedExe = null;
      diagLogger.info('Updater', '发现新版本', { currentVersion, latestVersion });
      this.setState({
        status: 'available',
        latestVersion,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes),
        releaseUrl: `${GITHUB_RELEASES_URL}/tag/v${latestVersion}`,
        ...buildInstallerDownloadUrls(latestVersion),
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
        ...buildInstallerDownloadUrls(latestVersion),
        error: undefined,
      });
    });

    autoUpdater.on('error', (err) => {
      const message = err instanceof Error ? err.message : String(err);
      diagLogger.warn('Updater', '官方更新通道受阻，可切换镜像容灾', { error: message });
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
      if (this.state.status !== 'error') {
        return this.state;
      }
    } catch (err) {
      diagLogger.warn('Updater', '直连 GitHub 检查更新失败，自动尝试国内 CDN 镜像探测', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // Fallback to multi-mirror version probe (GitHub API + jsDelivr CDN)
    const probed = await this.mirrorProbe.checkForUpdates();
    if (probed.status === 'available' && probed.latestVersion) {
      this.usedMirrorFallback = true;
      return this.setState({
        status: 'available',
        latestVersion: probed.latestVersion,
        releaseNotes: probed.releaseNotes,
        releaseUrl: probed.releaseUrl,
        directDownloadUrl: probed.directDownloadUrl,
        mirrorDownloadUrl: probed.mirrorDownloadUrl,
        checkedAt: Date.now(),
        error: undefined,
      });
    }
    if (probed.status === 'not-available') {
      return this.setState({
        status: 'not-available',
        latestVersion: probed.latestVersion ?? this.state.currentVersion,
        checkedAt: Date.now(),
        error: undefined,
      });
    }
    return this.setState({
      status: 'error',
      error: probed.error || '检查更新失败，请检查网络连接或点击镜像下载链接',
      checkedAt: Date.now(),
    });
  }

  private async downloadInstallerFromMirror(version: string): Promise<string> {
    const urls = buildInstallerDownloadUrls(version);
    const candidates = [urls.mirrorDownloadUrl, urls.directDownloadUrl].filter(
      (u): u is string => Boolean(u),
    );
    const destPath = path.join(os.tmpdir(), `HexWing-Setup-${version}-win-x64.exe`);
    let lastErr = '下载源连接失败';

    for (const url of candidates) {
      try {
        await unlink(destPath).catch(() => undefined);
        diagLogger.info('Updater', '正在通过加速通道在线下载更新包', { url });
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 180_000);
        try {
          const res = await fetch(url, {
            signal: ctrl.signal,
            headers: { 'User-Agent': `HexWing/${this.state.currentVersion}` },
          });
          if (!res.ok || !res.body) {
            throw new Error(`HTTP ${res.status}`);
          }
          const total = Number(res.headers.get('content-length') || 0);
          let transferred = 0;
          const startedAt = Date.now();
          const out = createWriteStream(destPath);
          const reader = res.body.getReader();

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              transferred += value.byteLength;
              if (!out.write(Buffer.from(value))) {
                await new Promise<void>((resolve) => out.once('drain', resolve));
              }
              const now = Date.now();
              if (now - this.lastProgressEmit >= 260) {
                this.lastProgressEmit = now;
                const elapsedSec = Math.max(0.2, (now - startedAt) / 1000);
                const pct = total > 0 ? Math.min(99.5, Math.round((transferred / total) * 1000) / 10) : 50;
                this.setState({
                  status: 'downloading',
                  percent: pct,
                  transferredBytes: transferred,
                  totalBytes: total > 0 ? total : undefined,
                  bytesPerSecond: Math.round(transferred / elapsedSec),
                  error: undefined,
                });
              }
            }
          }
          await new Promise<void>((resolve, reject) => {
            out.end(() => resolve());
            out.once('error', reject);
          });
          const st = await stat(destPath);
          if (st.size < 2 * 1024 * 1024) {
            throw new Error('下载文件体积异常偏小');
          }
          return destPath;
        } finally {
          clearTimeout(timeout);
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
        diagLogger.warn('Updater', '加速下载源尝试未成功，切换备用源', { url, error: lastErr });
      }
    }
    throw new Error(lastErr);
  }

  async downloadUpdate(): Promise<UpdateState> {
    if (this.fallback) {
      return this.fallback.downloadUpdate();
    }
    if (this.state.status === 'downloading' || this.state.status === 'downloaded') {
      return this.state;
    }
    this.mirrorDownloadedExe = null;
    this.setState({ status: 'downloading', percent: 0, error: undefined });

    if (!this.usedMirrorFallback) {
      try {
        await autoUpdater.downloadUpdate();
        if (this.getState().status === 'downloaded') {
          return this.state;
        }
      } catch (err) {
        diagLogger.warn('Updater', '直连下载更新受阻，自动切换国内高速镜像通道', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (process.platform === 'win32' && this.state.latestVersion) {
      try {
        const exePath = await this.downloadInstallerFromMirror(this.state.latestVersion);
        this.mirrorDownloadedExe = exePath;
        diagLogger.info('Updater', '镜像通道安装包下载完成', { exePath });
        return this.setState({
          status: 'downloaded',
          percent: 100,
          canAutoInstall: true,
          error: undefined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return this.setState({
          status: 'error',
          error: `在线下载受阻 (${message})，可点击下方「镜像直链下载」手动安装`,
        });
      }
    }

    return this.setState({
      status: 'error',
      error: '当前平台无法自动拉取更新包，请点击下方链接前往下载最新版本',
    });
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
      mirrorExe: Boolean(this.mirrorDownloadedExe),
    });
    await this.onBeforeInstall();
    if (this.mirrorDownloadedExe) {
      const child = spawn(this.mirrorDownloadedExe, ['/S', '--updated', '--force-run'], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      app.exit(0);
      return;
    }
    // Silent in-place upgrade (/S --updated --force-run) with automatic relaunch
    autoUpdater.quitAndInstall(true, true);
  }
}
