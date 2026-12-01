import path from 'node:path';
import { app, BrowserWindow, ipcMain, type IpcMainEvent } from 'electron';
import type { LiveState } from '../shared/types.js';

export class GameOverlayManager {
  private win: BrowserWindow | null = null;
  private visible = true;
  private lastState: LiveState | null = null;
  private lastHasChoices = false;

  private readonly handleClickableIpc = (event: IpcMainEvent, clickable: unknown): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    this.win.setIgnoreMouseEvents(!clickable, { forward: true });
  };

  constructor(private readonly localUrl: string) {}

  init(): void {
    if (this.win) return;
    ipcMain.on('overlay:set-clickable', this.handleClickableIpc);

    this.win = new BrowserWindow({
      width: 425,
      height: 114,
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
      this.win.setSize(hasChoices ? 475 : 425, hasChoices ? 255 : 114);
    }

    if (!this.win.isVisible()) {
      this.win.showInactive();
      this.win.setAlwaysOnTop(true, 'screen-saver');
    }
  }

  dispose(): void {
    ipcMain.removeListener('overlay:set-clickable', this.handleClickableIpc);
    if (this.win) {
      this.win.destroy();
      this.win = null;
    }
  }
}
