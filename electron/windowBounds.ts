import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SavedWindowState extends WindowRect {
  isMaximized?: boolean;
  /** True only after the user explicitly drags or resizes the window. */
  userCustomized?: boolean;
  displayWidth?: number;
  displayHeight?: number;
}

export interface ResolvedWindowLaunch extends WindowRect {
  maximize: boolean;
  usedSavedState: boolean;
}

const MIN_WINDOW_WIDTH = 420;
const MIN_WINDOW_HEIGHT = 540;
const WINDOW_STATE_FILE = 'window-state.json';

/**
 * Compute an optimal, centered desktop window rect for any monitor resolution & DPI workArea.
 * Targets the spacious 2-column + 8-stat dashboard sweet spot (~1360-1460 x 840-920 on wide screens)
 * while cleanly adapting to compact laptops without crowding the taskbar.
 */
export function computeOptimalWindowBounds(workArea: WindowRect): {
  x: number;
  y: number;
  width: number;
  height: number;
  shouldMaximize: boolean;
} {
  const waW = Math.max(MIN_WINDOW_WIDTH, Math.round(workArea.width));
  const waH = Math.max(MIN_WINDOW_HEIGHT, Math.round(workArea.height));

  let width: number;
  let height: number;
  let shouldMaximize = false;

  if (waW >= 1560) {
    // 1080p@100%, 2560x1600@150% (1707x1067), 1440p, 4K, Ultrawide
    width = Math.min(1460, Math.max(1340, Math.round(waW * 0.85)));
    height = Math.min(920, Math.max(820, Math.round(waH * 0.88)));
  } else if (waW >= 1220) {
    // 1366x768, 1440x900, 1920x1080@125% (1536x864) or @150% (1280x720)
    width = Math.round(waW * 0.92);
    height = Math.round(waH * 0.90);
  } else {
    // Compact displays: fill workArea cleanly and maximize if tight
    width = Math.max(MIN_WINDOW_WIDTH, waW - 20);
    height = Math.max(MIN_WINDOW_HEIGHT, waH - 20);
    shouldMaximize = waW <= 1120 || waH <= 680;
  }

  width = Math.min(waW, Math.max(MIN_WINDOW_WIDTH, width));
  height = Math.min(waH, Math.max(MIN_WINDOW_HEIGHT, height));

  const x = Math.round(workArea.x + (waW - width) / 2);
  const y = Math.round(workArea.y + Math.max(0, (waH - height) / 2));

  return { x, y, width, height, shouldMaximize };
}

function isRectVisibleOnDisplays(rect: WindowRect, displayWorkAreas: WindowRect[]): boolean {
  if (displayWorkAreas.length === 0) return false;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + Math.min(80, rect.height / 2);
  return displayWorkAreas.some(
    (d) => cx >= d.x && cx <= d.x + d.width && cy >= d.y && cy <= d.y + d.height,
  );
}

/**
 * Decide initial window geometry:
 * - Uses fresh optimal resolution by default (or when monitor resolution changed or saved window is off-screen).
 * - Preserves user's customized bounds / maximized state when valid on an active display.
 */
export function resolveStartupWindowState(
  saved: SavedWindowState | null,
  primaryWorkArea: WindowRect,
  allDisplayWorkAreas: WindowRect[] = [primaryWorkArea],
): ResolvedWindowLaunch {
  const optimal = computeOptimalWindowBounds(primaryWorkArea);

  if (
    !saved ||
    !saved.userCustomized ||
    !Number.isFinite(saved.width) ||
    !Number.isFinite(saved.height) ||
    !Number.isFinite(saved.x) ||
    !Number.isFinite(saved.y)
  ) {
    return {
      x: optimal.x,
      y: optimal.y,
      width: optimal.width,
      height: optimal.height,
      maximize: optimal.shouldMaximize,
      usedSavedState: false,
    };
  }

  // If the primary display resolution changed significantly (e.g. docked/undocked monitor),
  // re-fit to the optimal resolution for the new display.
  if (
    saved.displayWidth &&
    saved.displayHeight &&
    (Math.abs(saved.displayWidth - primaryWorkArea.width) > 120 ||
      Math.abs(saved.displayHeight - primaryWorkArea.height) > 120)
  ) {
    return {
      x: optimal.x,
      y: optimal.y,
      width: optimal.width,
      height: optimal.height,
      maximize: optimal.shouldMaximize,
      usedSavedState: false,
    };
  }

  // Upgrade legacy narrow mobile-sized saved windows (<900px) on roomy desktop monitors
  if (primaryWorkArea.width >= 1020 && saved.width < 900) {
    return {
      x: optimal.x,
      y: optimal.y,
      width: optimal.width,
      height: optimal.height,
      maximize: optimal.shouldMaximize,
      usedSavedState: false,
    };
  }

  const clampedW = Math.min(primaryWorkArea.width, Math.max(MIN_WINDOW_WIDTH, Math.round(saved.width)));
  const clampedH = Math.min(primaryWorkArea.height, Math.max(MIN_WINDOW_HEIGHT, Math.round(saved.height)));
  const candidate: WindowRect = {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width: clampedW,
    height: clampedH,
  };

  if (!isRectVisibleOnDisplays(candidate, allDisplayWorkAreas)) {
    return {
      x: optimal.x,
      y: optimal.y,
      width: optimal.width,
      height: optimal.height,
      maximize: optimal.shouldMaximize,
      usedSavedState: false,
    };
  }

  return {
    ...candidate,
    maximize: Boolean(saved.isMaximized),
    usedSavedState: true,
  };
}

export function loadSavedWindowState(dataDir: string): SavedWindowState | null {
  try {
    const filePath = path.join(dataDir, WINDOW_STATE_FILE);
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SavedWindowState>;
    if (
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number' &&
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number'
    ) {
      return parsed as SavedWindowState;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveWindowState(dataDir: string, state: SavedWindowState): void {
  try {
    mkdirSync(dataDir, { recursive: true });
    const filePath = path.join(dataDir, WINDOW_STATE_FILE);
    writeFileSync(filePath, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Ignore disk write failure.
  }
}
