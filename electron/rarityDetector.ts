import { desktopCapturer } from 'electron';
import type { AugmentRarity } from '../shared/types.js';
import { classifyAugmentScreenColors } from '../server/rarityClassifier.js';

export interface ScreenRarityDetectorOptions {
  shouldCapture: () => boolean;
  onRarityDetected: (rarity: AugmentRarity) => void;
  intervalMs?: number;
}

export class ScreenRarityDetector {
  private timer: NodeJS.Timeout | null = null;
  private enabled = true;
  private scanning = false;
  private pendingVote: AugmentRarity | null = null;
  private consecutiveHits = 0;
  private lastEmitted: AugmentRarity | null = null;

  constructor(private readonly options: ScreenRarityDetectorOptions) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.intervalMs ?? 800);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.pendingVote = null;
    this.consecutiveHits = 0;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pendingVote = null;
      this.consecutiveHits = 0;
      this.lastEmitted = null;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private async tick(): Promise<void> {
    if (!this.enabled || this.scanning || !this.options.shouldCapture()) {
      return;
    }

    this.scanning = true;
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 320, height: 180 },
      });
      const primary = sources[0];
      if (!primary) return;

      const size = primary.thumbnail.getSize();
      if (size.width <= 0 || size.height <= 0) return;

      const bitmap = primary.thumbnail.toBitmap();
      const detected = classifyAugmentScreenColors(bitmap, size.width, size.height);
      if (!detected) {
        this.pendingVote = null;
        this.consecutiveHits = 0;
        return;
      }

      if (this.pendingVote === detected) {
        this.consecutiveHits += 1;
      } else {
        this.pendingVote = detected;
        this.consecutiveHits = 1;
      }

      if (this.consecutiveHits >= 2 && this.lastEmitted !== detected) {
        this.lastEmitted = detected;
        this.options.onRarityDetected(detected);
      }
    } catch {
      // Missing screen recording permission or transient capture failure; fail quietly.
    } finally {
      this.scanning = false;
    }
  }
}
