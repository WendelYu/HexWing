import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  CanvasLayouts,
  CanvasWidgetConfig,
  CanvasWidgetType,
} from '../shared/types.js';

const ALLOWED_TYPES = new Set<CanvasWidgetType>([
  'hero-banner',
  'aramhex-augments',
  'aramhex-core-builds',
  'aramhex-top-items',
  'cchappy-build',
  'cchappy-augments-prismatic',
  'cchappy-augments-gold',
  'cchappy-augments-silver',
  'cchappy-traps',
  'bench-quick',
]);

export const DEFAULT_LAYOUTS: CanvasLayouts = {
  portrait: [
    { id: 'p-hero', type: 'hero-banner', colSpan: 12, heightPx: 112, scale: 1 },
    { id: 'p-aramhex-aug', type: 'aramhex-augments', colSpan: 12, heightPx: 380, scale: 1 },
    { id: 'p-cchappy-build', type: 'cchappy-build', colSpan: 12, heightPx: 230, scale: 1 },
    { id: 'p-cchappy-traps', type: 'cchappy-traps', colSpan: 12, heightPx: 180, scale: 1 },
  ],
  landscape: [
    { id: 'l-aramhex-aug', type: 'aramhex-augments', colSpan: 7, heightPx: 310, scale: 0.95 },
    { id: 'l-cchappy-build', type: 'cchappy-build', colSpan: 5, heightPx: 170, scale: 0.9 },
    {
      id: 'l-cchappy-prism',
      type: 'cchappy-augments-prismatic',
      colSpan: 5,
      heightPx: 170,
      scale: 0.9,
    },
    { id: 'l-cchappy-traps', type: 'cchappy-traps', colSpan: 7, heightPx: 150, scale: 0.9 },
  ],
};

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function sanitizeWidgetList(list: unknown, prefix: string): CanvasWidgetConfig[] {
  if (!Array.isArray(list)) return [];
  const out: CanvasWidgetConfig[] = [];
  list.forEach((raw, idx) => {
    const w = (raw ?? {}) as Partial<CanvasWidgetConfig>;
    if (!w.type || !ALLOWED_TYPES.has(w.type)) return;
    const id = typeof w.id === 'string' && w.id.trim() ? w.id.trim() : `${prefix}-${idx}-${w.type}`;
    out.push({
      id,
      type: w.type,
      colSpan: Math.round(clamp(Number(w.colSpan ?? 12), 3, 12)),
      heightPx: Math.round(clamp(Number(w.heightPx ?? 240), 110, 800)),
      scale: Math.round(clamp(Number(w.scale ?? 1), 0.7, 1.4) * 100) / 100,
    });
  });
  return out;
}

function cloneDefaults(): CanvasLayouts {
  return {
    portrait: DEFAULT_LAYOUTS.portrait.map((w) => ({ ...w })),
    landscape: DEFAULT_LAYOUTS.landscape.map((w) => ({ ...w })),
  };
}

export class LayoutStore {
  private readonly dataDir: string;
  private readonly layoutsPath: string;
  private layouts: CanvasLayouts = cloneDefaults();

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ||
      process.env.HEXWING_DATA_DIR ||
      process.env.HEXLINK_DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.layoutsPath = path.join(this.dataDir, 'layouts.json');
  }

  async init(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const raw = await readFile(this.layoutsPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CanvasLayouts>;
      const portrait = sanitizeWidgetList(parsed.portrait, 'p');
      const landscape = sanitizeWidgetList(parsed.landscape, 'l');
      if (portrait.length > 0 || landscape.length > 0) {
        this.layouts = {
          portrait: portrait.length > 0 ? portrait : cloneDefaults().portrait,
          landscape: landscape.length > 0 ? landscape : cloneDefaults().landscape,
        };
        return;
      }
    } catch {
      // First run: save defaults.
    }
    await this.saveToDisk();
  }

  private async saveToDisk(): Promise<void> {
    await mkdir(this.dataDir, { recursive: true });
    await writeFile(this.layoutsPath, JSON.stringify(this.layouts, null, 2), 'utf8');
  }

  getAll(): CanvasLayouts {
    return this.layouts;
  }

  async save(next: Partial<CanvasLayouts>): Promise<CanvasLayouts> {
    const portrait =
      next.portrait !== undefined ? sanitizeWidgetList(next.portrait, 'p') : this.layouts.portrait;
    const landscape =
      next.landscape !== undefined
        ? sanitizeWidgetList(next.landscape, 'l')
        : this.layouts.landscape;

    this.layouts = {
      portrait: portrait.length > 0 ? portrait : this.layouts.portrait,
      landscape: landscape.length > 0 ? landscape : this.layouts.landscape,
    };
    await this.saveToDisk();
    return this.layouts;
  }

  async reset(): Promise<CanvasLayouts> {
    this.layouts = cloneDefaults();
    await this.saveToDisk();
    return this.layouts;
  }
}
