import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HotkeyConfig } from '../shared/types.js';

export const DEFAULT_HOTKEYS: HotkeyConfig = {
  scanAugments: 'Alt+Q',
  cycleBuild: 'Alt+E',
  toggleOverlay: 'Alt+H',
};

const VALID_MODIFIERS = new Set(['Alt', 'Ctrl', 'Control', 'Shift', 'CommandOrControl']);
const ALLOWED_KEY_RE = /^([A-Z0-9]|Space|Tab|Up|Down|Left|Right|Minus|Equal|BracketLeft|BracketRight|Backquote)$/i;

/**
 * Validates and normalizes an Electron globalShortcut accelerator.
 * Strictly requires Alt or Ctrl/CommandOrControl and rejects bare F1-F12 keys
 * so HexWing never conflicts with League of Legends skills or camera hotkeys.
 */
export function validateHotkeyAccelerator(raw: string): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { ok: true, normalized: '' };
  }

  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return {
      ok: false,
      error: '快捷键必须包含 Alt 或 Ctrl 组合键（例如 Alt+Q、Ctrl+Shift+Q），不可单独绑定 F 区或字母键以免与游戏按键冲突。',
    };
  }

  const keyRaw = parts[parts.length - 1];
  const modsRaw = parts.slice(0, -1);

  if (/^F([1-9]|1[0-2])$/i.test(keyRaw)) {
    return {
      ok: false,
      error: '英雄联盟默认占用 F1–F12（切换镜头/系统键），请改用 Alt 或 Ctrl+Shift 加字母/数字组合键。',
    };
  }

  const normalizedMods: string[] = [];
  let hasAltOrCtrl = false;
  for (const m of modsRaw) {
    const cap = m.toLowerCase();
    if (cap === 'alt' || cap === 'option') {
      if (!normalizedMods.includes('Alt')) normalizedMods.push('Alt');
      hasAltOrCtrl = true;
    } else if (cap === 'ctrl' || cap === 'control' || cap === 'commandorcontrol') {
      if (!normalizedMods.includes('Ctrl')) normalizedMods.push('Ctrl');
      hasAltOrCtrl = true;
    } else if (cap === 'shift') {
      if (!normalizedMods.includes('Shift')) normalizedMods.push('Shift');
    } else if (!VALID_MODIFIERS.has(m)) {
      return { ok: false, error: `不支持的修饰键: ${m}（请使用 Alt / Ctrl / Shift）` };
    }
  }

  if (!hasAltOrCtrl) {
    return {
      ok: false,
      error: '快捷键必须包含 Alt 或 Ctrl（不能只用 Shift+字母），避免干扰游戏内技能与聊天。',
    };
  }

  if (!ALLOWED_KEY_RE.test(keyRaw)) {
    return {
      ok: false,
      error: `不支持的主键: ${keyRaw}（请使用字母 A-Z、数字 0-9 或方向键）`,
    };
  }

  const normalizedKey = keyRaw.length === 1 ? keyRaw.toUpperCase() : keyRaw[0].toUpperCase() + keyRaw.slice(1);
  return {
    ok: true,
    normalized: [...normalizedMods, normalizedKey].join('+'),
  };
}

export class HotkeyStore {
  private readonly filePath: string;
  private config: HotkeyConfig = { ...DEFAULT_HOTKEYS };

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.filePath = path.join(resolvedDir, 'hotkeys.json');
  }

  async init(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<HotkeyConfig>;
      this.config = this.sanitize(parsed);
    } catch {
      this.config = { ...DEFAULT_HOTKEYS };
    }
  }

  getAll(): HotkeyConfig {
    return { ...this.config };
  }

  private sanitize(patch: Partial<HotkeyConfig>): HotkeyConfig {
    const next: HotkeyConfig = { ...this.config };
    for (const field of ['scanAugments', 'cycleBuild', 'toggleOverlay'] as const) {
      if (typeof patch[field] === 'string') {
        const check = validateHotkeyAccelerator(patch[field]!);
        if (check.ok) {
          next[field] = check.normalized;
        }
      }
    }
    return next;
  }

  async save(patch: Partial<HotkeyConfig>): Promise<HotkeyConfig> {
    const next: HotkeyConfig = { ...this.config };
    for (const field of ['scanAugments', 'cycleBuild', 'toggleOverlay'] as const) {
      if (patch[field] !== undefined) {
        const check = validateHotkeyAccelerator(String(patch[field]));
        if (!check.ok) {
          throw new Error(check.error);
        }
        next[field] = check.normalized;
      }
    }

    const nonEmpty = Object.values(next).filter(Boolean);
    if (new Set(nonEmpty).size !== nonEmpty.length) {
      throw new Error('不同功能不能绑定相同的快捷键，请分别设置。');
    }

    this.config = next;
    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, JSON.stringify(this.config, null, 2), 'utf8');
    return this.getAll();
  }

  async reset(): Promise<HotkeyConfig> {
    return this.save({ ...DEFAULT_HOTKEYS });
  }
}
