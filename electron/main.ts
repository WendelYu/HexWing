import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  clipboard,
  dialog,
  globalShortcut,
  nativeImage,
  screen,
  shell,
} from 'electron';
import { type HexWingServerHandle, startHexWingServer } from '../server/index.js';
import { diagLogger } from '../server/logger.js';
import type { HotkeyConfig } from '../shared/types.js';
import { WindowsOcrService } from './augmentOcr.js';
import { ClientWindowTracker } from './clientWindow.js';
import { resolveDesktopDataDir } from './dataDir.js';
import { GameOverlayManager, loadOverlayPosition } from './overlay.js';
import { ElectronAppUpdater } from './updater.js';
import {
  computeOptimalWindowBounds,
  loadSavedWindowState,
  resolveStartupWindowState,
  saveWindowState,
} from './windowBounds.js';

// Keep Chromium GPU hardware compositing enabled so desktop scrolling, dragging, and charts run at native 60-144Hz without CPU software-rasterizer lag.
// Background throttling on the main window ensures 0% GPU/CPU contention while LoL is in the foreground.

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverHandle: HexWingServerHandle | null = null;
let updater: ElectronAppUpdater | null = null;
let overlayManager: GameOverlayManager | null = null;
let clientWindowTracker: ClientWindowTracker | null = null;
let ocrService: WindowsOcrService | null = null;
let ocrStartupCheckTimer: NodeJS.Timeout | null = null;
let unsubscribeState: (() => void) | null = null;
let isQuitting = false;
let lastSpellAlertKey = '';
let activeDataDir = '';
let windowSaveTimer: NodeJS.Timeout | null = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function resetMainWindowToOptimalBounds(): void {
  if (!serverHandle) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (activeDataDir) {
      const wa = screen.getPrimaryDisplay().workArea;
      const optimal = computeOptimalWindowBounds(wa);
      saveWindowState(activeDataDir, {
        x: optimal.x,
        y: optimal.y,
        width: optimal.width,
        height: optimal.height,
        isMaximized: optimal.shouldMaximize,
        userCustomized: false,
        displayWidth: wa.width,
        displayHeight: wa.height,
      });
    }
    createOrShowMainWindow();
    return;
  }
  const curDisplay = screen.getDisplayMatching(mainWindow.getBounds());
  const wa = curDisplay.workArea;
  const optimal = computeOptimalWindowBounds(wa);
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setBounds(
    { x: optimal.x, y: optimal.y, width: optimal.width, height: optimal.height },
    true,
  );
  if (optimal.shouldMaximize) mainWindow.maximize();
  if (activeDataDir) {
    saveWindowState(activeDataDir, {
      x: optimal.x,
      y: optimal.y,
      width: optimal.width,
      height: optimal.height,
      isMaximized: optimal.shouldMaximize,
      userCustomized: false,
      displayWidth: wa.width,
      displayHeight: wa.height,
    });
  }
  mainWindow.show();
  mainWindow.focus();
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
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const allWorkAreas = screen.getAllDisplays().map((d) => d.workArea);
  const savedState = activeDataDir ? loadSavedWindowState(activeDataDir) : null;
  const launch = resolveStartupWindowState(savedState, primaryWorkArea, allWorkAreas);

  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    x: launch.x,
    y: launch.y,
    width: launch.width,
    height: launch.height,
    minWidth: Math.min(960, primaryWorkArea.width),
    minHeight: Math.min(620, primaryWorkArea.height),
    show: false,
    backgroundColor: '#0b0f17',
    title: 'HexWing · 海克斯僚机',
    autoHideMenuBar: true,
    icon: iconPath,
    ...(isWin
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#0d1320',
            symbolColor: '#e2e8f0',
            height: 52,
          },
        }
      : isMac
        ? { titleBarStyle: 'hiddenInset' as const }
        : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: true,
    },
  });

  let revealed = false;
  const revealWindow = () => {
    if (revealed || !mainWindow || mainWindow.isDestroyed()) return;
    revealed = true;
    if (launch.maximize) {
      mainWindow.maximize();
    }
    mainWindow.show();
    mainWindow.focus();
  };

  mainWindow.once('ready-to-show', revealWindow);
  const fallbackRevealTimer = setTimeout(revealWindow, 1200);

  let readyToPersist = false;
  const persistArmTimer = setTimeout(() => {
    readyToPersist = true;
  }, 900);

  const schedulePersistWindowState = () => {
    if (!readyToPersist || !activeDataDir || !mainWindow || mainWindow.isDestroyed()) return;
    if (windowSaveTimer) clearTimeout(windowSaveTimer);
    windowSaveTimer = setTimeout(() => {
      windowSaveTimer = null;
      if (!mainWindow || mainWindow.isDestroyed() || !activeDataDir) return;
      const isMaximized = mainWindow.isMaximized();
      const b = mainWindow.getNormalBounds();
      const disp = screen.getDisplayMatching(b).workArea;
      saveWindowState(activeDataDir, {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        isMaximized,
        userCustomized: true,
        displayWidth: disp.width,
        displayHeight: disp.height,
      });
    }, 350);
  };

  mainWindow.on('resize', schedulePersistWindowState);
  mainWindow.on('move', schedulePersistWindowState);
  mainWindow.on('maximize', schedulePersistWindowState);
  mainWindow.on('unmaximize', schedulePersistWindowState);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', () => {
    clearTimeout(fallbackRevealTimer);
    clearTimeout(persistArmTimer);
    if (windowSaveTimer) {
      clearTimeout(windowSaveTimer);
      windowSaveTimer = null;
    }
    // Let the renderer destroy on close so background RAM/CPU stay near zero;
    // the Node LAN server + tray + HUD overlay keep running.
    mainWindow = null;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  diagLogger.info('Window', '启动主窗口最佳分辨率', {
    width: launch.width,
    height: launch.height,
    x: launch.x,
    y: launch.y,
    maximize: launch.maximize,
    usedSavedState: launch.usedSavedState,
    workArea: primaryWorkArea,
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
      label: '恢复最佳窗口分辨率',
      click: () => resetMainWindowToOptimalBounds(),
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
          ocrService.syncState(st.phase, item.checked, st.playerLevel, st.playerTakedowns ?? null);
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
      label: `游戏内出装悬浮窗${overlayLabel}`,
      type: 'checkbox',
      checked: overlayManager?.isVisible() ?? true,
      click: (item) => {
        overlayManager?.setVisible(item.checked);
        serverHandle?.setOverlayVisible(item.checked);
      },
    },
    {
      label: '选人界面英雄头像悬浮胜率与排名',
      type: 'checkbox',
      checked: overlayManager?.isChampSelectOverlayEnabled() ?? true,
      click: (item) => {
        overlayManager?.setChampSelectOverlayEnabled(item.checked);
        serverHandle?.setChampSelectOverlayEnabled(item.checked);
        const st = serverHandle?.getState();
        clientWindowTracker?.syncActive(Boolean(item.checked && st?.phase === 'ChampSelect'));
        refreshTrayMenu(primaryLanUrl);
      },
    },
    {
      label: '悬浮窗位置（可拖动调整）',
      submenu: [
        {
          label: '靠右显示（推荐 · 避开战绩与延迟）',
          type: 'radio',
          checked: (curState?.overlayPosition?.mode ?? 'right') === 'right',
          click: () => {
            if (!overlayManager || !serverHandle) return;
            const saved = overlayManager.setPosition({ mode: 'right' });
            serverHandle.setOverlayPosition(saved);
            refreshTrayMenu(serverHandle.primaryLanUrl);
          },
        },
        {
          label: '靠左显示',
          type: 'radio',
          checked: curState?.overlayPosition?.mode === 'left',
          click: () => {
            if (!overlayManager || !serverHandle) return;
            const saved = overlayManager.setPosition({ mode: 'left' });
            serverHandle.setOverlayPosition(saved);
            refreshTrayMenu(serverHandle.primaryLanUrl);
          },
        },
        {
          label:
            curState?.overlayPosition?.mode === 'custom'
              ? `自定义拖动 (${curState.overlayPosition.x ?? 0}, ${curState.overlayPosition.y ?? 0})`
              : '自定义位置（按住悬浮窗 ⋮⋮ 拖动）',
          type: 'radio',
          checked: curState?.overlayPosition?.mode === 'custom',
          enabled: false,
        },
      ],
    },
    {
      label: `检查更新 (v${app.getVersion()})`,
      click: () => {
        createOrShowMainWindow();
        void updater?.checkForUpdates();
      },
    },
    {
      label: '导出运行日志（排查问题）',
      click: () => {
        void exportDiagnosticLogWithDialog();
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

  if (warnings.length > 0) {
    diagLogger.warn('Hotkey', '部分全局快捷键注册受阻', { warnings });
  } else {
    diagLogger.info('Hotkey', '全局快捷键注册完成', hotkeys);
  }

  return warnings;
}

async function saveDiagnosticLogDialog(
  content: string,
  defaultFilename: string,
): Promise<{ saved: boolean; filePath?: string; canceled?: boolean; error?: string }> {
  try {
    const defaultPath = path.join(app.getPath('desktop'), defaultFilename);
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const options = {
      title: '导出 HexWing 诊断运行日志',
      defaultPath,
      filters: [
        { name: '日志文件 (*.log)', extensions: ['log', 'txt'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    };
    const res = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);

    if (res.canceled || !res.filePath) {
      return { saved: false, canceled: true };
    }
    await writeFile(res.filePath, content, 'utf8');
    shell.showItemInFolder(res.filePath);
    diagLogger.info('Logs', '用户已导出诊断日志到桌面/本地文件', { filePath: res.filePath });
    return { saved: true, filePath: res.filePath };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    diagLogger.error('Logs', '导出诊断日志失败', { error: message });
    return { saved: false, error: message };
  }
}

async function exportDiagnosticLogWithDialog(): Promise<void> {
  if (!serverHandle) return;
  const { filename, content } = await serverHandle.buildDiagnosticLogExport();
  await saveDiagnosticLogDialog(content, filename);
}

async function bootApp(): Promise<void> {
  const dataDirInfo = resolveDesktopDataDir({
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    userDataDir: app.getPath('userData'),
    envOverride: process.env.HEXWING_DATA_DIR,
  });
  const dataDir = dataDirInfo.dataDir;
  activeDataDir = dataDir;
  const webDistDir = path.join(app.getAppPath(), 'dist', 'web');

  ocrService = new WindowsOcrService({
    onAutoOcrResult: (result) =>
      serverHandle ? serverHandle.handleAutoOcrResult(result) : false,
    onAutoOcrClosed: () => {
      serverHandle?.handleAutoOcrClosed();
    },
    onStatusChanged: (st) => {
      serverHandle?.setOcrStatus(st);
    },
  });

  updater = new ElectronAppUpdater(async () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (ocrStartupCheckTimer) {
      clearTimeout(ocrStartupCheckTimer);
      ocrStartupCheckTimer = null;
    }
    if (windowSaveTimer) {
      clearTimeout(windowSaveTimer);
      windowSaveTimer = null;
    }
    updater?.dispose();
    ocrService?.dispose();
    clientWindowTracker?.dispose();
    overlayManager?.dispose();
    unsubscribeState?.();
    if (serverHandle) {
      const handle = serverHandle;
      serverHandle = null;
      await Promise.race([
        handle.close().catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 2000)),
      ]);
    }
    for (const win of BrowserWindow.getAllWindows()) {
      try {
        if (!win.isDestroyed()) win.destroy();
      } catch {
        // Ignore window destroy errors during update shutdown.
      }
    }
    mainWindow = null;
    if (tray) {
      try {
        tray.destroy();
      } catch {
        // Ignore tray destroy errors.
      }
      tray = null;
    }
  });

  const primaryDisplay = screen.getPrimaryDisplay();
  const initialAutoOcr = process.platform === 'win32';
  const initialOverlayPos = loadOverlayPosition(dataDir);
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
    initialOverlayPosition: initialOverlayPos,
    runtimeMeta: {
      isPackaged: app.isPackaged,
      electronVersion: process.versions.electron,
      dataDir,
      usingInstallDir: dataDirInfo.usingInstallDir,
      migratedLegacyFiles: dataDirInfo.migratedCount,
      dataDirFallbackReason: dataDirInfo.fallbackReason,
      display: {
        bounds: primaryDisplay.bounds,
        size: primaryDisplay.size,
        scaleFactor: primaryDisplay.scaleFactor,
      },
    },
    onSaveLogDialog: saveDiagnosticLogDialog,
    onTriggerOcrScan: () => ocrService!.scanOnce(),
    onToggleAutoOcr: (enabled) => {
      if (serverHandle && ocrService) {
        const st = serverHandle.getState();
        ocrService.syncState(st.phase, enabled, st.playerLevel, st.playerTakedowns ?? null);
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
    onToggleChampSelectOverlay: (enabled) => {
      overlayManager?.setChampSelectOverlayEnabled(enabled);
      const st = serverHandle?.getState();
      clientWindowTracker?.syncActive(Boolean(enabled && st?.phase === 'ChampSelect'));
      if (serverHandle) refreshTrayMenu(serverHandle.primaryLanUrl);
    },
    onOverlayPositionChanged: (pos) => {
      const saved = overlayManager ? overlayManager.setPosition(pos) : pos;
      if (serverHandle) refreshTrayMenu(serverHandle.primaryLanUrl);
      return saved;
    },
    onOpenCacheDir: async (cacheDir) => {
      const errMsg = await shell.openPath(cacheDir);
      return !errMsg;
    },
    onCopyImageDataUrl: (dataUrl) => {
      try {
        const img = nativeImage.createFromDataURL(dataUrl);
        if (img.isEmpty()) return false;
        clipboard.writeImage(img);
        return true;
      } catch {
        return false;
      }
    },
  });

  overlayManager = new GameOverlayManager(serverHandle.localUrl, dataDir, (pos) => {
    serverHandle?.setOverlayPosition(pos);
    if (serverHandle) refreshTrayMenu(serverHandle.primaryLanUrl);
  });
  overlayManager.init();
  clientWindowTracker = new ClientWindowTracker((rect) => {
    overlayManager?.setClientWindowRect(rect);
  });
  overlayManager.updateState(serverHandle.getState());
  unsubscribeState = serverHandle.subscribeState((nextState) => {
    overlayManager?.updateState(nextState);
    clientWindowTracker?.syncActive(
      Boolean(
        nextState.phase === 'ChampSelect' &&
          nextState.champSelectOverlayEnabled !== false &&
          (overlayManager?.isChampSelectOverlayEnabled() ?? true),
      ),
    );
    ocrService?.syncState(
      nextState.phase,
      nextState.autoOcrEnabled,
      nextState.playerLevel,
      nextState.playerTakedowns ?? null,
    );
    if (nextState.phase !== 'ChampSelect') {
      lastSpellAlertKey = '';
      return;
    }
    if (
      serverHandle &&
      nextState.currentChampionId &&
      nextState.equippedSpellIds &&
      nextState.equippedSpellIds.length > 0 &&
      Notification.isSupported()
    ) {
      void serverHandle.getChampSelectSpellReminder(nextState).then((rem) => {
        if (!rem || rem.status !== 'mismatch') return;
        const key = `${nextState.currentChampionId}:${rem.equipped.map((s) => s.id).join(',')}:${rem.recommended.map((s) => s.id).join(',')}`;
        if (key === lastSpellAlertKey) return;
        lastSpellAlertKey = key;
        try {
          new Notification({
            title: 'HexWing 召唤师技能提醒',
            body: `${rem.headline}（当前：${rem.equipped.map((s) => s.name).join(' + ')}）`,
          }).show();
        } catch {
          // Ignore OS toast failure.
        }
      });
    }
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
      ocrService?.syncState(
        st.phase,
        st.autoOcrEnabled,
        st.playerLevel,
        st.playerTakedowns ?? null,
      );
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
  clientWindowTracker?.dispose();
  overlayManager?.dispose();
});

app.on('before-quit', (event) => {
  if (isQuitting && serverHandle) {
    event.preventDefault();
    updater?.dispose();
    ocrService?.dispose();
    clientWindowTracker?.dispose();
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
