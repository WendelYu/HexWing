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
import type { HotkeyConfig } from '../shared/types.js';
import { WindowsOcrService } from './augmentOcr.js';
import { GameOverlayManager } from './overlay.js';
import { ElectronAppUpdater } from './updater.js';

// Disable Chromium GPU acceleration so HexWing never competes with LoL's DirectX FPS.
app.disableHardwareAcceleration();

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverHandle: HexWingServerHandle | null = null;
let updater: ElectronAppUpdater | null = null;
let overlayManager: GameOverlayManager | null = null;
let ocrService: WindowsOcrService | null = null;
let ocrStartupCheckTimer: NodeJS.Timeout | null = null;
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
  const curState = serverHandle?.getState();
  const hk = curState?.hotkeys;
  const scanLabel = hk?.scanAugments ? ` (${hk.scanAugments})` : '';
  const buildLabel = hk?.cycleBuild ? ` (${hk.cycleBuild})` : '';
  const overlayLabel = hk?.toggleOverlay ? ` (${hk.toggleOverlay})` : '';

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
      label: '自动识别海克斯三选一（免快捷键）',
      type: 'checkbox',
      checked: curState?.autoOcrEnabled ?? (process.platform === 'win32'),
      click: (item) => {
        serverHandle?.setAutoOcrEnabled(item.checked);
        if (serverHandle && ocrService) {
          const st = serverHandle.getState();
          ocrService.syncState(st.phase, item.checked, st.playerLevel);
        }
      },
    },
    {
      label: `手动识别当前三选一海克斯${scanLabel}`,
      click: () => {
        void serverHandle?.triggerOcrScan();
      },
    },
    {
      label: `切换左上角流派出装${buildLabel}`,
      click: () => {
        void serverHandle?.cycleBuildGuide(1);
      },
    },
    {
      label: `左上角出装悬浮窗${overlayLabel}`,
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

function registerHotkeys(hotkeys: HotkeyConfig): string[] {
  globalShortcut.unregisterAll();
  const warnings: string[] = [];

  const tryReg = (accelerator: string, label: string, handler: () => void) => {
    if (!accelerator) return;
    try {
      const ok = globalShortcut.register(accelerator, handler);
      if (!ok) {
        warnings.push(`快捷键 ${accelerator}（${label}）已被其他程序占用，请在设置中更换组合键`);
      }
    } catch {
      warnings.push(`快捷键 ${accelerator}（${label}）注册失败，请更换组合键`);
    }
  };

  tryReg(hotkeys.scanAugments, '手动识图', () => {
    void serverHandle?.triggerOcrScan();
  });
  tryReg(hotkeys.cycleBuild, '切换流派', () => {
    void serverHandle?.cycleBuildGuide(1);
  });
  tryReg(hotkeys.toggleOverlay, '显隐悬浮窗', () => {
    if (!overlayManager || !serverHandle) return;
    const next = !overlayManager.isVisible();
    overlayManager.setVisible(next);
    serverHandle.setOverlayVisible(next);
    refreshTrayMenu(serverHandle.primaryLanUrl);
  });

  // Rarity quick-switch combos (Alt+1/2/3/0 do not conflict with LoL F-keys or QWER)
  tryReg('Alt+1', '棱彩栏', () => serverHandle?.setRarity('prismatic', 'hotkey'));
  tryReg('Alt+2', '金色栏', () => serverHandle?.setRarity('gold', 'hotkey'));
  tryReg('Alt+3', '银色栏', () => serverHandle?.setRarity('silver', 'hotkey'));
  tryReg('Alt+0', '清除栏', () => serverHandle?.setRarity(null, 'hotkey'));

  return warnings;
}

async function bootApp(): Promise<void> {
  const dataDir = path.join(app.getPath('userData'), 'data');
  const webDistDir = path.join(app.getAppPath(), 'dist', 'web');

  ocrService = new WindowsOcrService({
    onAutoOcrResult: (result) =>
      serverHandle ? serverHandle.handleAutoOcrResult(result) : false,
    onAutoOcrClosed: () => {
      serverHandle?.handleAutoOcrClosed();
    },
    onWorkerOcrMissing: () => {
      if (ocrService) {
        serverHandle?.setOcrStatus(ocrService.getStatus());
      }
    },
  });

  updater = new ElectronAppUpdater(async () => {
    isQuitting = true;
    updater?.dispose();
    ocrService?.dispose();
    overlayManager?.dispose();
    unsubscribeState?.();
    if (serverHandle) {
      const handle = serverHandle;
      serverHandle = null;
      await handle.close();
    }
  });

  const initialAutoOcr = process.platform === 'win32';
  serverHandle = await startHexWingServer({
    port: 3000,
    host: '0.0.0.0',
    dataDir,
    webDistDir,
    printQr: false,
    updater,
    rarityAutoDetectEnabled: false,
    autoOcrEnabled: initialAutoOcr,
    initialOcrStatus: ocrService.getStatus(),
    overlayVisible: true,
    onTriggerOcrScan: () => ocrService!.scanOnce(),
    onToggleAutoOcr: (enabled) => {
      if (serverHandle && ocrService) {
        const st = serverHandle.getState();
        ocrService.syncState(st.phase, enabled, st.playerLevel);
        refreshTrayMenu(serverHandle.primaryLanUrl);
      }
    },
    onCheckOcrEnv: () => ocrService!.checkEnvironment(),
    onInstallOcrPack: () => ocrService!.installLanguagePack(),
    onHotkeysChanged: (hotkeys) => {
      const warnings = registerHotkeys(hotkeys);
      if (serverHandle) refreshTrayMenu(serverHandle.primaryLanUrl);
      return warnings;
    },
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
    ocrService?.syncState(nextState.phase, nextState.autoOcrEnabled, nextState.playerLevel);
  });

  createTray(serverHandle.primaryLanUrl);
  registerHotkeys(serverHandle.getState().hotkeys);
  createOrShowMainWindow();
  updater.scheduleStartupCheck(6000);

  // Delay OCR PowerShell check slightly so startup LCU discovery never contends with it.
  ocrStartupCheckTimer = setTimeout(() => {
    ocrStartupCheckTimer = null;
    if (!ocrService) return;
    void ocrService.checkEnvironment().then((envStatus) => {
      if (!serverHandle) return;
      serverHandle.setOcrStatus(envStatus);
      const st = serverHandle.getState();
      ocrService?.syncState(st.phase, st.autoOcrEnabled, st.playerLevel);
      refreshTrayMenu(serverHandle.primaryLanUrl);
    });
  }, 3500);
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
  if (ocrStartupCheckTimer) {
    clearTimeout(ocrStartupCheckTimer);
    ocrStartupCheckTimer = null;
  }
  unsubscribeState?.();
  ocrService?.dispose();
  overlayManager?.dispose();
});

app.on('before-quit', (event) => {
  if (isQuitting && serverHandle) {
    event.preventDefault();
    updater?.dispose();
    ocrService?.dispose();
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
