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
import { captureAndOcrAugmentCards } from './augmentOcr.js';
import { GameOverlayManager } from './overlay.js';
import { ElectronAppUpdater } from './updater.js';

// Disable Chromium GPU acceleration so HexWing never competes with LoL's DirectX FPS.
app.disableHardwareAcceleration();

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverHandle: HexWingServerHandle | null = null;
let updater: ElectronAppUpdater | null = null;
let overlayManager: GameOverlayManager | null = null;
let unsubscribeState: (() => void) | null = null;
let isQuitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function createOrShowMainWindow(): void {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  if (!serverHandle) return;

  const iconPath = path.join(app.getAppPath(), 'build', 'icon.png');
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

  mainWindow.on('close', () => {
    // Let the renderer destroy on close so background RAM/CPU stay near zero;
    // the Node LAN server + tray + HUD overlay keep running.
    mainWindow = null;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(serverHandle.localUrl);
}

function refreshTrayMenu(primaryLanUrl: string): void {
  if (!tray) return;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: '打开 HexWing 主界面',
      click: () => createOrShowMainWindow(),
    },
    {
      label: `复制手机访问地址 (${primaryLanUrl})`,
      click: () => clipboard.writeText(primaryLanUrl),
    },
    {
      label: '识别当前三选一海克斯 (F2 / Alt+Q)',
      click: () => {
        void serverHandle?.triggerOcrScan();
      },
    },
    {
      label: '左上角出装悬浮窗 (Alt+H)',
      type: 'checkbox',
      checked: overlayManager?.isVisible() ?? true,
      click: (item) => {
        overlayManager?.setVisible(item.checked);
        serverHandle?.setOverlayVisible(item.checked);
      },
    },
    {
      label: `检查更新 (v${app.getVersion()})`,
      click: () => {
        createOrShowMainWindow();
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
  tray.setContextMenu(contextMenu);
}

function createTray(primaryLanUrl: string): void {
  const trayIconPath = path.join(app.getAppPath(), 'build', 'tray.png');
  const icon = nativeImage.createFromPath(trayIconPath).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip(`HexWing 海克斯僚机 · ${primaryLanUrl}`);
  refreshTrayMenu(primaryLanUrl);
  tray.on('click', () => createOrShowMainWindow());
  tray.on('double-click', () => createOrShowMainWindow());
}

function registerHotkeys(): void {
  const tryReg = (accelerator: string, handler: () => void) => {
    try {
      globalShortcut.register(accelerator, handler);
    } catch {
      // Ignore shortcut conflicts with other apps.
    }
  };

  tryReg('F2', () => {
    void serverHandle?.triggerOcrScan();
  });
  tryReg('Alt+Q', () => {
    void serverHandle?.triggerOcrScan();
  });
  tryReg('Alt+H', () => {
    if (!overlayManager || !serverHandle) return;
    const next = !overlayManager.isVisible();
    overlayManager.setVisible(next);
    serverHandle.setOverlayVisible(next);
    refreshTrayMenu(serverHandle.primaryLanUrl);
  });

  tryReg('Alt+1', () => serverHandle?.setRarity('prismatic', 'hotkey'));
  tryReg('Alt+2', () => serverHandle?.setRarity('gold', 'hotkey'));
  tryReg('Alt+3', () => serverHandle?.setRarity('silver', 'hotkey'));
  tryReg('Alt+0', () => serverHandle?.setRarity(null, 'hotkey'));
}

async function bootApp(): Promise<void> {
  const dataDir = path.join(app.getPath('userData'), 'data');
  const webDistDir = path.join(app.getAppPath(), 'dist', 'web');

  updater = new ElectronAppUpdater(async () => {
    isQuitting = true;
    updater?.dispose();
    overlayManager?.dispose();
    unsubscribeState?.();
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
    rarityAutoDetectEnabled: false,
    overlayVisible: true,
    onTriggerOcrScan: () => captureAndOcrAugmentCards(),
    onToggleOverlay: (visible) => {
      overlayManager?.setVisible(visible);
      if (serverHandle) refreshTrayMenu(serverHandle.primaryLanUrl);
    },
  });

  overlayManager = new GameOverlayManager(serverHandle.localUrl);
  overlayManager.init();
  overlayManager.updateState(serverHandle.getState());
  unsubscribeState = serverHandle.subscribeState((nextState) => {
    overlayManager?.updateState(nextState);
  });

  createTray(serverHandle.primaryLanUrl);
  registerHotkeys();
  createOrShowMainWindow();
  updater.scheduleStartupCheck(6000);
}

app.on('second-instance', () => {
  createOrShowMainWindow();
});

app.whenReady().then(() => {
  void bootApp().catch((err) => {
    console.error('[HexWing Desktop] 启动失败:', err);
    isQuitting = true;
    app.quit();
  });

  app.on('activate', () => {
    createOrShowMainWindow();
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  unsubscribeState?.();
  overlayManager?.dispose();
});

app.on('before-quit', (event) => {
  if (isQuitting && serverHandle) {
    event.preventDefault();
    updater?.dispose();
    overlayManager?.dispose();
    unsubscribeState?.();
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
  // Keep running in system tray so the phone companion & top-left overlay stay alive.
});
