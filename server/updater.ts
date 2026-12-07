import type { UpdateState } from '../shared/types.js';

export const GITHUB_RELEASES_URL = 'https://github.com/WendelYu/HexWing/releases';
const GITHUB_LATEST_API = 'https://api.github.com/repos/WendelYu/HexWing/releases/latest';
const JSDELIVR_PKG_URLS = [
  'https://cdn.jsdelivr.net/gh/WendelYu/HexWing@main/package.json',
  'https://fastly.jsdelivr.net/gh/WendelYu/HexWing@main/package.json',
];

export function buildInstallerDownloadUrls(version?: string): {
  directDownloadUrl?: string;
  mirrorDownloadUrl?: string;
} {
  const clean = (version || '').trim().replace(/^v/i, '');
  if (!clean) return {};
  const direct = `https://github.com/WendelYu/HexWing/releases/download/v${clean}/HexWing-Setup-${clean}-win-x64.exe`;
  return {
    directDownloadUrl: direct,
    mirrorDownloadUrl: `https://ghfast.top/${direct}`,
  };
}

export interface UpdateBridge {
  getState(): UpdateState;
  subscribe(listener: (state: UpdateState) => void): () => void;
  checkForUpdates(): Promise<UpdateState>;
  downloadUpdate(): Promise<UpdateState>;
  quitAndInstall(): Promise<void>;
}

/**
 * Compare two semver strings (e.g. "1.0.0" vs "v1.2.0").
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

interface GithubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  body?: string;
}

export class FallbackGithubUpdater implements UpdateBridge {
  private state: UpdateState;
  private listeners = new Set<(state: UpdateState) => void>();

  constructor(currentVersion: string, isDesktopApp = false) {
    this.state = {
      status: 'idle',
      currentVersion,
      releaseUrl: GITHUB_RELEASES_URL,
      isDesktopApp,
      canAutoInstall: false,
    };
  }

  private setState(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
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
    this.setState({ status: 'checking', error: undefined });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(GITHUB_LATEST_API, {
        signal: controller.signal,
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `HexWing/${this.state.currentVersion}`,
        },
      });
      if (res.status === 404) {
        return this.setState({
          status: 'not-available',
          latestVersion: this.state.currentVersion,
          checkedAt: Date.now(),
        });
      }
      if (!res.ok) {
        throw new Error(`GitHub API HTTP ${res.status}`);
      }

      const data = (await res.json()) as GithubReleaseResponse;
      const latestTag = (data.tag_name || '').replace(/^v/i, '').trim();
      const releaseUrl = data.html_url || GITHUB_RELEASES_URL;
      const releaseNotes = data.body?.trim() || undefined;
      const dlUrls = buildInstallerDownloadUrls(latestTag);

      if (latestTag && compareSemver(latestTag, this.state.currentVersion) > 0) {
        return this.setState({
          status: 'available',
          latestVersion: latestTag,
          releaseNotes,
          releaseUrl,
          ...dlUrls,
          checkedAt: Date.now(),
        });
      }

      return this.setState({
        status: 'not-available',
        latestVersion: latestTag || this.state.currentVersion,
        releaseNotes,
        releaseUrl,
        ...dlUrls,
        checkedAt: Date.now(),
      });
    } catch (err) {
      // Domestic network fallback: check latest published version via jsDelivr CDN mirrors
      for (const mirrorUrl of JSDELIVR_PKG_URLS) {
        try {
          const mCtrl = new AbortController();
          const mTimer = setTimeout(() => mCtrl.abort(), 5000);
          const mRes = await fetch(mirrorUrl, { signal: mCtrl.signal });
          clearTimeout(mTimer);
          if (!mRes.ok) continue;
          const pkg = (await mRes.json()) as { version?: string };
          const latestTag = (pkg.version || '').replace(/^v/i, '').trim();
          if (!latestTag) continue;
          const dlUrls = buildInstallerDownloadUrls(latestTag);
          const releaseUrl = `${GITHUB_RELEASES_URL}/tag/v${latestTag}`;
          if (compareSemver(latestTag, this.state.currentVersion) > 0) {
            return this.setState({
              status: 'available',
              latestVersion: latestTag,
              releaseUrl,
              ...dlUrls,
              checkedAt: Date.now(),
              error: undefined,
            });
          }
          return this.setState({
            status: 'not-available',
            latestVersion: latestTag,
            releaseUrl,
            ...dlUrls,
            checkedAt: Date.now(),
            error: undefined,
          });
        } catch {
          // Try next mirror
        }
      }

      const message = err instanceof Error ? err.message : String(err);
      return this.setState({
        status: 'error',
        error: `检查更新失败: ${message}`,
        checkedAt: Date.now(),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async downloadUpdate(): Promise<UpdateState> {
    return this.setState({
      status: this.state.status === 'available' ? 'available' : 'unsupported',
      error: '当前运行环境不支持应用内静默安装，请点击前往 GitHub Release 下载最新安装包。',
    });
  }

  async quitAndInstall(): Promise<void> {
    throw new Error('当前运行环境不支持应用内重启安装');
  }
}
