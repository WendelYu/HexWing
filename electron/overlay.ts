import path from 'node:path';
import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent } from 'electron';
import type { LiveState } from '../shared/types.js';

export class GameOverlayManager {
  private win: BrowserWindow | null = null;
  private visible = true;
  private lastState: LiveState | null = null;
  private lastHasChoices = false;
  private top20Expanded = false;
  private lastBoundsKey = '';

  private readonly handleClickableIpc = (event: IpcMainEvent, clickable: unknown): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    this.win.setIgnoreMouseEvents(!clickable, { forward: true });
  };

  private readonly handleTop20Ipc = (event: IpcMainEvent, expanded: unknown): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    this.top20Expanded = Boolean(expanded);
    this.syncVisibilityAndBounds();
  };

  constructor(private readonly localUrl: string) {}

  init(): void {
    if (this.win) return;
    ipcMain.on('overlay:set-clickable', this.handleClickableIpc);
    ipcMain.on('overlay:set-top20-expanded', this.handleTop20Ipc);

    this.win = new BrowserWindow({
      width: 440,
      height: 140,
      x: 14,
      y: 14,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: path.join(app.getAppPath(), 'electron', 'overlayPreload.cjs'),
      },
    });

    this.win.setIgnoreMouseEvents(true, { forward: true });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    void this.win.loadURL(`${this.localUrl}/overlay.html`);

    this.win.on('closed', () => {
      this.win = null;
    });
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.syncVisibilityAndBounds();
  }

  isVisible(): boolean {
    return this.visible;
  }

  updateState(state: LiveState): void {
    this.lastState = state;
    this.syncVisibilityAndBounds();
  }

  private syncVisibilityAndBounds(): void {
    if (!this.win) return;
    const state = this.lastState;
    const shouldShow =
      this.visible &&
      Boolean(state) &&
      state!.phase !== 'Idle' &&
      state!.currentChampionId !== null;

    if (!shouldShow) {
      if (this.win.isVisible()) {
        this.win.setIgnoreMouseEvents(true, { forward: true });
        this.win.hide();
      }
      return;
    }

    const hasChoices = (state!.detectedChoices?.length ?? 0) > 0;
    if (hasChoices !== this.lastHasChoices) {
      this.lastHasChoices = hasChoices;
      this.top20Expanded = hasChoices;
    }

    const workH = screen.getPrimaryDisplay().workAreaSize?.height ?? 900;
    const maxH = Math.max(240, workH - 28);
    let width = 440;
    let height = 140;
    if (hasChoices) {
      width = 485;
      height = this.top20Expanded ? Math.min(545, maxH) : Math.min(268, maxH);
    } else if (this.top20Expanded) {
      width = 440;
      height = Math.min(425, maxH);
    }

    const boundsKey = `${width}x${height}`;
    if (boundsKey !== this.lastBoundsKey) {
      this.lastBoundsKey = boundsKey;
      this.win.setSize(width, height);
    }

    if (!this.win.isVisible()) {
      this.win.showInactive();
      this.win.setAlwaysOnTop(true, 'screen-saver');
    }
  }

  dispose(): void {
    ipcMain.removeListener('overlay:set-clickable', this.handleClickableIpc);
    ipcMain.removeListener('overlay:set-top20-expanded', this.handleTop20Ipc);
    if (this.win) {
      this.win.destroy();
      this.win = null;
    }
  }
}
