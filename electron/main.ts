import path from 'node:path';
import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  globalShortcut,
  nativeImage,
  shell,
} from 'electron';
import { type HexWingServerHandle, startHexWingServer } from '../server/index.js';
import { ScreenRarityDetector } from './rarityDetector.js';
import { ElectronAppUpdater } from './updater.js';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverHandle: HexWingServerHandle | null = null;
let updater: ElectronAppUpdater | null = null;
let rarityDetector: ScreenRarityDetector | null = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function showMainWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray(primaryLanUrl: string): void {
  const trayIconPath = path.join(app.getAppPath(), 'build', 'tray.png');
  const icon = nativeImage.createFromPath(trayIconPath).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip(`HexWing 海克斯僚机 · ${primaryLanUrl}`);

  const buildMenu = () =>
    Menu.buildFromTemplate([
      {
        label: '打开 HexWing 主界面',
        click: () => showMainWindow(),
      },
      {
        label: `复制手机访问地址 (${primaryLanUrl})`,
        click: () => clipboard.writeText(primaryLanUrl),
      },
      {
        label: '自动识别银/金/彩海克斯',
        type: 'checkbox',
        checked: rarityDetector?.isEnabled() ?? true,
        click: (item) => {
          rarityDetector?.setEnabled(item.checked);
          serverHandle?.setRarityAutoDetectEnabled(item.checked);
        },
      },
      {
        label: `检查更新 (v${app.getVersion()})`,
        click: () => {
          showMainWindow();
          void updater?.checkForUpdates();
        },
      },
      { type: 'separator' },
      {
        label: '退出 HexWing',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);

  tray.setContextMenu(buildMenu());
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
}

function registerRarityHotkeys(): void {
  const bindings: Array<[string, 'prismatic' | 'gold' | 'silver' | null]> = [
    ['Alt+1', 'prismatic'],
    ['Alt+2', 'gold'],
    ['Alt+3', 'silver'],
    ['Alt+0', null],
  ];

  for (const [accelerator, rarity] of bindings) {
    try {
      globalShortcut.register(accelerator, () => {
        serverHandle?.setRarity(rarity, 'hotkey');
      });
    } catch {
      // Ignore shortcut conflicts with other apps.
    }
  }
}

async function createWindow(): Promise<void> {
  const dataDir = path.join(app.getPath('userData'), 'data');
  const webDistDir = path.join(app.getAppPath(), 'dist', 'web');
  const iconPath = path.join(app.getAppPath(), 'build', 'icon.png');

  updater = new ElectronAppUpdater(async () => {
    isQuitting = true;
    updater?.dispose();
    rarityDetector?.stop();
    if (serverHandle) {
      const handle = serverHandle;
      serverHandle = null;
      await handle.close();
    }
  });

  serverHandle = await startHexWingServer({
    port: 3000,
    host: '0.0.0.0',
    dataDir,
    webDistDir,
    printQr: false,
    updater,
    rarityAutoDetectEnabled: true,
    onToggleAutoDetect: (enabled) => {
      rarityDetector?.setEnabled(enabled);
    },
  });

  rarityDetector = new ScreenRarityDetector({
    shouldCapture: () => serverHandle?.getPhase() === 'InGame',
    onRarityDetected: (rarity) => {
      serverHandle?.setRarity(rarity, 'screen');
    },
  });
  rarityDetector.start();

  mainWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 420,
    minHeight: 540,
    backgroundColor: '#0b0f17',
    title: 'HexWing · 海克斯僚机',
    autoHideMenuBar: true,
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  createTray(serverHandle.primaryLanUrl);
  registerRarityHotkeys();
  await mainWindow.loadURL(serverHandle.localUrl);
  updater.scheduleStartupCheck(6000);
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(() => {
  void createWindow().catch((err) => {
    console.error('[HexWing Desktop] 启动失败:', err);
    isQuitting = true;
    app.quit();
  });

  app.on('activate', () => {
    if (mainWindow) {
      showMainWindow();
    } else {
      void createWindow();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  rarityDetector?.stop();
});

app.on('before-quit', (event) => {
  if (isQuitting && serverHandle) {
    event.preventDefault();
    updater?.dispose();
    rarityDetector?.stop();
    const handle = serverHandle;
    serverHandle = null;
    void handle.close().finally(() => {
      app.exit(0);
    });
    return;
  }
  isQuitting = true;
});

app.on('window-all-closed', () => {
  // Keep running in system tray so the phone companion stays connected.
});
