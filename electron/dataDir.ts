import { copyFileSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface ResolvedDataDirInfo {
  dataDir: string;
  usingInstallDir: boolean;
  migratedCount: number;
  fallbackReason?: string;
}

function isDirWritable(dirPath: string): boolean {
  try {
    mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.hexwing-write-probe-${process.pid}`);
    writeFileSync(probe, 'ok', 'utf8');
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

const MIGRATE_FILES = [
  'sites.json',
  'layouts.json',
  'hotkeys.json',
  'overlay-position.json',
  'local-data-config.json',
  path.join('cache', 'summoner-profile.json'),
  path.join('cache', 'champions.json'),
  path.join('cache', 'winrates.json'),
  path.join('cache', 'hexdata.json'),
];

function migrateLegacyFilesIfNeeded(legacyDir: string, targetDir: string): number {
  if (!legacyDir || path.resolve(legacyDir) === path.resolve(targetDir)) return 0;
  if (!existsSync(legacyDir)) return 0;
  let copied = 0;
  for (const rel of MIGRATE_FILES) {
    const src = path.join(legacyDir, rel);
    const dst = path.join(targetDir, rel);
    if (!existsSync(src) || existsSync(dst)) continue;
    try {
      mkdirSync(path.dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      copied += 1;
    } catch {
      // Ignore individual copy error.
    }
  }
  return copied;
}

/**
 * Resolves the writable data directory for HexWing Desktop.
 * Prefers `<installDir>/data` when packaged so logs and offline caches live
 * inside the software installation directory, falling back to `userData/data`
 * only if the install directory is read-only (e.g. restricted Program Files).
 */
export function resolveDesktopDataDir(params: {
  isPackaged: boolean;
  execPath: string;
  userDataDir: string;
  envOverride?: string;
}): ResolvedDataDirInfo {
  const envDir = params.envOverride?.trim();
  if (envDir) {
    mkdirSync(envDir, { recursive: true });
    return { dataDir: envDir, usingInstallDir: false, migratedCount: 0 };
  }

  const legacyDir = path.join(params.userDataDir, 'data');
  if (!params.isPackaged) {
    const devDir = path.resolve(process.cwd(), 'data');
    mkdirSync(devDir, { recursive: true });
    return { dataDir: devDir, usingInstallDir: true, migratedCount: 0 };
  }

  const installDataDir = path.join(path.dirname(params.execPath), 'data');
  if (isDirWritable(installDataDir)) {
    const migratedCount = migrateLegacyFilesIfNeeded(legacyDir, installDataDir);
    return {
      dataDir: installDataDir,
      usingInstallDir: true,
      migratedCount,
    };
  }

  mkdirSync(legacyDir, { recursive: true });
  return {
    dataDir: legacyDir,
    usingInstallDir: false,
    migratedCount: 0,
    fallbackReason: `安装目录不可写 (${installDataDir})，已自动回退到用户数据目录`,
  };
}
