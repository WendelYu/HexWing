import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent, type Rectangle } from 'electron';
import { computeCardBadgeStripLayout } from '../shared/augmentStages.js';
import { isFatedWeaponActive } from '../shared/buildGuides.js';
import type { LiveState, OverlayPositionConfig } from '../shared/types.js';
import type { ClientWindowRect } from './clientWindow.js';

const OVERLAY_WIDTH = 324;

function positionFilePath(dataDir: string): string {
  return path.join(dataDir, 'overlay-position.json');
}

export function sanitizeOverlayPosition(raw: unknown): OverlayPositionConfig {
  if (!raw || typeof raw !== 'object') return { mode: 'right' };
  const obj = raw as { mode?: unknown; x?: unknown; y?: unknown };
  if (
    obj.mode === 'custom' &&
    typeof obj.x === 'number' &&
    Number.isFinite(obj.x) &&
    typeof obj.y === 'number' &&
    Number.isFinite(obj.y)
  ) {
    return { mode: 'custom', x: Math.round(obj.x), y: Math.round(obj.y) };
  }
  if (obj.mode === 'left') return { mode: 'left' };
  return { mode: 'right' };
}

export function loadOverlayPosition(dataDir?: string): OverlayPositionConfig {
  if (!dataDir) return { mode: 'right' };
  try {
    const raw = readFileSync(positionFilePath(dataDir), 'utf8');
    return sanitizeOverlayPosition(JSON.parse(raw));
  } catch {
    return { mode: 'right' };
  }
}

export function saveOverlayPosition(dataDir: string | undefined, pos: OverlayPositionConfig): void {
  if (!dataDir) return;
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(positionFilePath(dataDir), JSON.stringify(pos, null, 2), 'utf8');
  } catch {
    // Ignore disk write failure for non-critical UI preference.
  }
}

export class GameOverlayManager {
  private win: BrowserWindow | null = null;
  private badgeWin: BrowserWindow | null = null;
  private champSelectWin: BrowserWindow | null = null;
  private visible = true;
  private champSelectOverlayEnabled = true;
  private clientRect: ClientWindowRect | null = null;
  private lastState: LiveState | null = null;
  private lastHasChoices = false;
  private top20Expanded = false;
  private scoresExpanded = false;
  private lastBoundsKey = '';
  private lastBadgeBoundsKey = '';
  private lastChampSelectBoundsKey = '';
  private position: OverlayPositionConfig;
  private dragOrigin: Rectangle | null = null;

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

  private readonly handleScoresIpc = (event: IpcMainEvent, expanded: unknown): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    this.scoresExpanded = Boolean(expanded);
    this.syncVisibilityAndBounds();
  };

  private readonly handleDragStartIpc = (event: IpcMainEvent): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    this.dragOrigin = this.win.getBounds();
  };

  private readonly handleDragMoveIpc = (
    event: IpcMainEvent,
    payload: { dx?: unknown; dy?: unknown } | undefined,
  ): void => {
    if (!this.win || this.win.isDestroyed() || !this.dragOrigin) return;
    if (event.sender !== this.win.webContents) return;
    const dx = typeof payload?.dx === 'number' && Number.isFinite(payload.dx) ? payload.dx : 0;
    const dy = typeof payload?.dy === 'number' && Number.isFinite(payload.dy) ? payload.dy : 0;
    const rawX = Math.round(this.dragOrigin.x + dx);
    const rawY = Math.round(this.dragOrigin.y + dy);
    const wa = screen.getDisplayNearestPoint({ x: rawX, y: rawY }).workArea;
    const clampedX = Math.max(wa.x, Math.min(wa.x + Math.max(0, wa.width - this.dragOrigin.width), rawX));
    const clampedY = Math.max(wa.y, Math.min(wa.y + Math.max(0, wa.height - this.dragOrigin.height), rawY));
    this.win.setPosition(clampedX, clampedY);
  };

  private readonly handleDragEndIpc = (event: IpcMainEvent): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    const b = this.win.getBounds();
    this.dragOrigin = null;
    const saved = this.setPosition({ mode: 'custom', x: b.x, y: b.y });
    this.onPositionChanged?.(saved);
  };

  private readonly handleDockModeIpc = (event: IpcMainEvent, mode: unknown): void => {
    if (!this.win || this.win.isDestroyed()) return;
    if (event.sender !== this.win.webContents) return;
    if (mode === 'right' || mode === 'left') {
      const saved = this.setPosition({ mode });
      this.onPositionChanged?.(saved);
    }
  };

  constructor(
    private readonly localUrl: string,
    private readonly dataDir?: string,
    private readonly onPositionChanged?: (pos: OverlayPositionConfig) => void,
  ) {
    this.position = loadOverlayPosition(dataDir);
  }

  getPosition(): OverlayPositionConfig {
    return { ...this.position };
  }

  setPosition(pos: OverlayPositionConfig): OverlayPositionConfig {
    this.position = sanitizeOverlayPosition(pos);
    saveOverlayPosition(this.dataDir, this.position);
    this.syncVisibilityAndBounds();
    return this.getPosition();
  }

  private initialized = false;

  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    ipcMain.on('overlay:set-clickable', this.handleClickableIpc);
    ipcMain.on('overlay:set-top20-expanded', this.handleTop20Ipc);
    ipcMain.on('overlay:set-scores-expanded', this.handleScoresIpc);
    ipcMain.on('overlay:drag-start', this.handleDragStartIpc);
    ipcMain.on('overlay:drag-move', this.handleDragMoveIpc);
    ipcMain.on('overlay:drag-end', this.handleDragEndIpc);
    ipcMain.on('overlay:set-dock-mode', this.handleDockModeIpc);
  }

  private ensureMainWin(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const initial = this.computeBounds(false, false);
    this.win = new BrowserWindow({
      width: initial.width,
      height: initial.height,
      x: initial.x,
      y: initial.y,
      frame: false,
      transparent: true,
      resizable: false,
      movable: true,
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
    return this.win;
  }

  private ensureBadgeWin(): BrowserWindow {
    if (this.badgeWin && !this.badgeWin.isDestroyed()) return this.badgeWin;
    this.badgeWin = new BrowserWindow({
      title: 'HexWing Card Badges',
      width: 1007,
      height: 206,
      x: 350,
      y: 12,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      focusable: false,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
    });
    this.badgeWin.setIgnoreMouseEvents(true);
    this.badgeWin.setAlwaysOnTop(true, 'screen-saver');
    void this.badgeWin.loadURL(`${this.localUrl}/card-badges.html`);
    this.badgeWin.on('closed', () => {
      this.badgeWin = null;
    });
    return this.badgeWin;
  }

  private ensureChampSelectWin(): BrowserWindow {
    if (this.champSelectWin && !this.champSelectWin.isDestroyed()) return this.champSelectWin;
    this.champSelectWin = new BrowserWindow({
      title: 'HexWing ChampSelect Badges',
      width: 1280,
      height: 720,
      x: 100,
      y: 100,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      focusable: false,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
    });
    this.champSelectWin.setIgnoreMouseEvents(true);
    this.champSelectWin.setAlwaysOnTop(true, 'screen-saver');
    void this.champSelectWin.loadURL(`${this.localUrl}/champselect-badges.html`);
    this.champSelectWin.on('closed', () => {
      this.champSelectWin = null;
    });
    return this.champSelectWin;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.syncVisibilityAndBounds();
  }

  isVisible(): boolean {
    return this.visible;
  }

  setChampSelectOverlayEnabled(enabled: boolean): void {
    this.champSelectOverlayEnabled = Boolean(enabled);
    this.syncVisibilityAndBounds();
  }

  isChampSelectOverlayEnabled(): boolean {
    return this.champSelectOverlayEnabled;
  }

  setClientWindowRect(rect: ClientWindowRect | null): void {
    this.clientRect = rect;
    this.syncChampSelectOverlay();
  }

  updateState(state: LiveState): void {
    this.lastState = state;
    this.syncVisibilityAndBounds();
  }

  private computeBounds(
    hasChoices: boolean,
    top20Expanded: boolean,
    hasSpellReminder = false,
    hasFatedWeapon = false,
  ): Rectangle {
    const wa =
      this.position.mode === 'custom' &&
      typeof this.position.x === 'number' &&
      typeof this.position.y === 'number'
        ? screen.getDisplayNearestPoint({ x: this.position.x, y: this.position.y }).workArea
        : screen.getPrimaryDisplay().workArea;

    const width = OVERLAY_WIDTH;
    const maxH = Math.max(240, wa.height - 28);
    let height = 170;
    if (hasChoices) {
      height = top20Expanded ? Math.min(487, maxH) : Math.min(204, maxH);
    } else if (top20Expanded) {
      height = Math.min(457, maxH);
    }
    if (hasSpellReminder) {
      height = Math.min(height + 34, maxH);
    }
    if (hasFatedWeapon) {
      height = Math.min(height + 54, maxH);
    }
    if (this.scoresExpanded) {
      height = Math.min(height + 104, maxH);
    }

    let rawX: number;
    let rawY: number;
    if (
      this.position.mode === 'custom' &&
      typeof this.position.x === 'number' &&
      typeof this.position.y === 'number'
    ) {
      rawX = this.position.x;
      rawY = this.position.y;
    } else if (this.position.mode === 'left') {
      rawX = wa.x + 12;
      rawY = wa.y + 14;
    } else {
      // Dock on top-right just below LoL's scoreboard/FPS/ping bar (y = 0..48)
      rawX = wa.x + wa.width - width - 12;
      rawY = wa.y + 58;
    }

    const x = Math.max(wa.x, Math.min(wa.x + Math.max(0, wa.width - width), Math.round(rawX)));
    const y = Math.max(wa.y, Math.min(wa.y + Math.max(0, wa.height - height), Math.round(rawY)));
    return { x, y, width, height };
  }

  private computeBadgeBounds(state: LiveState): Rectangle {
    const primary = screen.getPrimaryDisplay();
    let dipRect: Rectangle = primary.bounds;
    const wr = state.lastOcrDebug?.windowRect;
    if (wr && wr.w > 0 && wr.h > 0) {
      const physRect: Rectangle = { x: wr.x, y: wr.y, width: wr.w, height: wr.h };
      if (process.platform === 'win32') {
        try {
          dipRect = screen.screenToDipRect(this.badgeWin ?? this.win, physRect);
        } catch {
          const sf = primary.scaleFactor || 1;
          dipRect = {
            x: Math.round(physRect.x / sf),
            y: Math.round(physRect.y / sf),
            width: Math.round(physRect.width / sf),
            height: Math.round(physRect.height / sf),
          };
        }
      } else {
        dipRect = physRect;
      }
    }
    const cardCount: 3 | 4 =
      state.detectedCardCount === 4 ||
      (state.detectedChoices?.length ?? 0) >= 4 ||
      (state.detectedChoices?.some((c) => c.slot === 3) ?? false)
        ? 4
        : 3;
    const layout = computeCardBadgeStripLayout(dipRect, cardCount);
    return {
      x: layout.x,
      y: layout.y,
      width: layout.width,
      height: layout.height,
    };
  }

  private syncVisibilityAndBounds(): void {
    if (!this.initialized) return;
    const state = this.lastState;
    const shouldShow =
      this.visible &&
      Boolean(state) &&
      state!.phase !== 'Idle' &&
      state!.currentChampionId !== null;

    if (!shouldShow) {
      if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
        this.win.setIgnoreMouseEvents(true, { forward: true });
        this.win.hide();
      }
      if (this.badgeWin && !this.badgeWin.isDestroyed() && this.badgeWin.isVisible()) {
        this.badgeWin.hide();
      }
      this.syncChampSelectOverlay();
      return;
    }

    const win = this.ensureMainWin();
    const hasChoices = (state!.detectedChoices?.length ?? 0) > 0;
    const hasSpellReminder =
      state!.phase === 'ChampSelect' &&
      (state!.equippedSpellIds?.length ?? 0) > 0;
    const hasFatedWeapon = isFatedWeaponActive(
      state!.detectedChoices,
      state!.pickedAugmentIds,
    ).active;
    if (hasChoices !== this.lastHasChoices) {
      this.lastHasChoices = hasChoices;
      this.top20Expanded = false;
    }

    if (!this.dragOrigin) {
      const nextBounds = this.computeBounds(
        hasChoices,
        this.top20Expanded,
        hasSpellReminder,
        hasFatedWeapon,
      );
      const boundsKey = `${nextBounds.x},${nextBounds.y},${nextBounds.width}x${nextBounds.height}`;
      if (boundsKey !== this.lastBoundsKey) {
        this.lastBoundsKey = boundsKey;
        win.setBounds(nextBounds);
      }
    }

    if (!win.isVisible()) {
      win.showInactive();
      win.setAlwaysOnTop(true, 'screen-saver');
    }

    if (!hasChoices) {
      if (this.badgeWin && !this.badgeWin.isDestroyed() && this.badgeWin.isVisible()) {
        this.badgeWin.hide();
      }
    } else {
      const badgeWin = this.ensureBadgeWin();
      const badgeBounds = this.computeBadgeBounds(state!);
      const badgeKey = `${badgeBounds.x},${badgeBounds.y},${badgeBounds.width}x${badgeBounds.height}`;
      if (badgeKey !== this.lastBadgeBoundsKey) {
        this.lastBadgeBoundsKey = badgeKey;
        badgeWin.setBounds(badgeBounds);
      }
      if (!badgeWin.isVisible()) {
        badgeWin.showInactive();
        badgeWin.setAlwaysOnTop(true, 'screen-saver');
      }
    }

    this.syncChampSelectOverlay();
  }

  private syncChampSelectOverlay(): void {
    if (!this.initialized) return;
    const state = this.lastState;
    const rect = this.clientRect;
    const shouldShow =
      this.visible &&
      this.champSelectOverlayEnabled &&
      Boolean(state) &&
      state!.phase === 'ChampSelect' &&
      state!.champSelectOverlayEnabled !== false &&
      Boolean(rect?.visible) &&
      Boolean(rect?.foreground) &&
      (rect?.w ?? 0) >= 640 &&
      (rect?.h ?? 0) >= 360;

    if (!shouldShow || !rect) {
      if (this.champSelectWin && !this.champSelectWin.isDestroyed() && this.champSelectWin.isVisible()) {
        this.champSelectWin.hide();
      }
      return;
    }

    const csWin = this.ensureChampSelectWin();
    const physRect: Rectangle = { x: rect.x, y: rect.y, width: rect.w, height: rect.h };
    let dipRect: Rectangle = physRect;
    if (process.platform === 'win32') {
      try {
        dipRect = screen.screenToDipRect(csWin, physRect);
      } catch {
        const sf = screen.getPrimaryDisplay().scaleFactor || 1;
        dipRect = {
          x: Math.round(physRect.x / sf),
          y: Math.round(physRect.y / sf),
          width: Math.round(physRect.width / sf),
          height: Math.round(physRect.height / sf),
        };
      }
    }

    const key = `${dipRect.x},${dipRect.y},${dipRect.width}x${dipRect.height}`;
    if (key !== this.lastChampSelectBoundsKey) {
      this.lastChampSelectBoundsKey = key;
      csWin.setBounds(dipRect);
    }
    if (!csWin.isVisible()) {
      csWin.showInactive();
      csWin.setAlwaysOnTop(true, 'screen-saver');
    }
  }

  dispose(): void {
    ipcMain.removeListener('overlay:set-clickable', this.handleClickableIpc);
    ipcMain.removeListener('overlay:set-top20-expanded', this.handleTop20Ipc);
    ipcMain.removeListener('overlay:set-scores-expanded', this.handleScoresIpc);
    ipcMain.removeListener('overlay:drag-start', this.handleDragStartIpc);
    ipcMain.removeListener('overlay:drag-move', this.handleDragMoveIpc);
    ipcMain.removeListener('overlay:drag-end', this.handleDragEndIpc);
    ipcMain.removeListener('overlay:set-dock-mode', this.handleDockModeIpc);
    if (this.win) {
      this.win.destroy();
      this.win = null;
    }
    if (this.badgeWin) {
      this.badgeWin.destroy();
      this.badgeWin = null;
    }
    if (this.champSelectWin) {
      this.champSelectWin.destroy();
      this.champSelectWin = null;
    }
  }
}
