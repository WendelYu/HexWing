import type {
  AugmentCardCount,
  AugmentRarity,
  AugmentStage,
  ChampSelectTeamSlot,
  DetectedAugmentChoice,
  HotkeyConfig,
  LiveState,
  OcrDebugInfo,
  OcrEnvStatus,
  OverlayPositionConfig,
  RaritySource,
  StageRarityMap,
} from '../shared/types.js';
import { resolveCurrentAugmentStage } from '../shared/augmentStages.js';
import { DEFAULT_HOTKEYS } from './hotkeys.js';

export const DEFAULT_OCR_INSTALL_COMMAND =
  'Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"';

export function createDefaultOcrStatus(patch?: Partial<OcrEnvStatus>): OcrEnvStatus {
  return {
    ready: false,
    checking: false,
    installing: false,
    platform: process.platform,
    availableLanguages: [],
    installCommand: DEFAULT_OCR_INSTALL_COMMAND,
    ...patch,
  };
}
import type { LiveClientSnapshot } from './lol/liveClient.js';
import type { LcuSnapshot } from './lol/lcu.js';
import { diagLogger } from './logger.js';

export interface SimulationConfig {
  enabled: boolean;
  phase?: 'ChampSelect' | 'InGame';
  championId: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
  enemyChampionIds: number[];
  equippedSpellIds?: number[];
}

export class LiveStateManager {
  private lcu: LcuSnapshot = {
    connected: false,
    gameflowPhase: null,
    queueId: null,
    currentChampionId: null,
    benchChampionIds: [],
    allyChampionIds: [],
  };

  private liveClient: LiveClientSnapshot = {
    connected: false,
    currentChampionId: null,
    allyChampionIds: [],
    enemyChampionIds: [],
    playerLevel: null,
    gameTime: null,
  };

  private simulation: SimulationConfig = {
    enabled: false,
    phase: 'ChampSelect',
    championId: null,
    benchChampionIds: [],
    allyChampionIds: [],
    enemyChampionIds: [],
    equippedSpellIds: [],
  };

  private activeRarity: AugmentRarity | null = null;
  private raritySource: RaritySource = 'none';
  private stageRarities: StageRarityMap = {};
  private completedStages = new Set<AugmentStage>();
  private activeChoiceStage: AugmentStage | null = null;
  private rarityAutoDetectEnabled: boolean;
  private detectedChoices: DetectedAugmentChoice[] = [];
  private detectedCardCount: AugmentCardCount = 3;
  private detectedAt: number | null = null;
  private ocrBusy = false;
  private ocrError: string | null = null;
  private lastOcrDebug: OcrDebugInfo | null = null;
  private pickedAugmentIds: string[] = [];
  private selectedGuideIndex: number | null = null;
  private autoOcrEnabled: boolean;
  private ocrStatus: OcrEnvStatus;
  private hotkeys: HotkeyConfig;
  private overlayVisible: boolean;
  private champSelectOverlayEnabled = true;
  private overlayPosition: OverlayPositionConfig;

  private listeners = new Set<(state: LiveState) => void>();
  private currentState: LiveState;
  private lastSignature = '';

  constructor(
    rarityAutoDetectEnabled = false,
    overlayVisible = false,
    autoOcrEnabled = false,
    initialOcrStatus?: Partial<OcrEnvStatus>,
    initialHotkeys?: HotkeyConfig,
    initialOverlayPosition?: OverlayPositionConfig,
  ) {
    this.rarityAutoDetectEnabled = rarityAutoDetectEnabled;
    this.overlayVisible = overlayVisible;
    this.autoOcrEnabled = autoOcrEnabled;
    this.ocrStatus = createDefaultOcrStatus(initialOcrStatus);
    this.hotkeys = initialHotkeys ? { ...initialHotkeys } : { ...DEFAULT_HOTKEYS };
    this.overlayPosition = initialOverlayPosition ? { ...initialOverlayPosition } : { mode: 'right' };
    this.currentState = this.computeState();
    this.lastSignature = this.signatureOf(this.currentState);
  }

  private currentStageValue(): AugmentStage {
    const level = this.liveClient.connected ? this.liveClient.playerLevel : null;
    return resolveCurrentAugmentStage(level, this.pickedAugmentIds.length);
  }

  private computeState(): LiveState {
    const playerLevel = this.liveClient.connected ? this.liveClient.playerLevel : null;
    const playerTakedowns = this.liveClient.connected
      ? (this.liveClient.playerTakedowns ?? null)
      : null;
    const levelStage = resolveCurrentAugmentStage(playerLevel, this.pickedAugmentIds.length);
    const currentStage = (
      this.detectedChoices.length > 0 && this.activeChoiceStage !== null
        ? Math.max(levelStage, this.activeChoiceStage)
        : levelStage
    ) as AugmentStage;
    const base = {
      lcuConnected: this.lcu.connected,
      liveClientConnected: this.liveClient.connected,
      simulationActive: this.simulation.enabled,
      queueId: this.lcu.queueId,
      playerLevel,
      playerTakedowns,
      currentStage,
      stageRarities: { ...this.stageRarities },
      rarityAutoDetectEnabled: this.rarityAutoDetectEnabled,
      detectedChoices: this.detectedChoices,
      detectedCardCount: this.detectedCardCount,
      detectedAt: this.detectedAt,
      ocrBusy: this.ocrBusy,
      ocrError: this.ocrError,
      lastOcrDebug: this.lastOcrDebug,
      pickedAugmentIds: [...this.pickedAugmentIds],
      selectedGuideIndex: this.selectedGuideIndex,
      autoOcrEnabled: this.autoOcrEnabled,
      ocrStatus: { ...this.ocrStatus },
      hotkeys: { ...this.hotkeys },
      connectionHint: this.lcu.hint,
      equippedSpellIds: [] as number[],
      myTeamSlots: [] as ChampSelectTeamSlot[],
      overlayVisible: this.overlayVisible,
      champSelectOverlayEnabled: this.champSelectOverlayEnabled,
      overlayPosition: { ...this.overlayPosition },
    };

    if (this.simulation.enabled) {
      const simTeamSlots: ChampSelectTeamSlot[] = [];
      if (this.simulation.championId) {
        simTeamSlots.push({ cellId: 0, championId: this.simulation.championId, isLocal: true });
      }
      this.simulation.allyChampionIds.slice(0, 4).forEach((id, idx) => {
        if (id > 0) simTeamSlots.push({ cellId: idx + 1, championId: id, isLocal: false });
      });
      return {
        ...base,
        phase: 'Simulated',
        source: 'simulator',
        currentChampionId: this.simulation.championId,
        benchChampionIds:
          this.simulation.phase === 'InGame' ? [] : [...this.simulation.benchChampionIds],
        allyChampionIds: [...this.simulation.allyChampionIds],
        enemyChampionIds: [...this.simulation.enemyChampionIds],
        myTeamSlots: this.simulation.phase === 'InGame' ? [] : simTeamSlots,
        equippedSpellIds: [...(this.simulation.equippedSpellIds ?? [])],
        activeRarity: this.activeRarity,
        raritySource: this.raritySource,
        updatedAt: Date.now(),
      };
    }

    if (this.liveClient.connected) {
      return {
        ...base,
        phase: 'InGame',
        source: 'liveclient',
        currentChampionId: this.liveClient.currentChampionId ?? this.lcu.currentChampionId,
        benchChampionIds: [],
        allyChampionIds: [...this.liveClient.allyChampionIds],
        enemyChampionIds: [...this.liveClient.enemyChampionIds],
        activeRarity: this.activeRarity,
        raritySource: this.raritySource,
        updatedAt: Date.now(),
      };
    }

    if (
      this.lcu.connected &&
      (this.lcu.gameflowPhase === 'InProgress' ||
        this.lcu.gameflowPhase === 'GameStart' ||
        this.lcu.gameflowPhase === 'Reconnect')
    ) {
      return {
        ...base,
        phase: 'InGame',
        source: 'lcu',
        currentChampionId: this.lcu.currentChampionId,
        benchChampionIds: [],
        allyChampionIds: [...this.lcu.allyChampionIds],
        enemyChampionIds: [],
        activeRarity: this.activeRarity,
        raritySource: this.raritySource,
        updatedAt: Date.now(),
      };
    }

    if (this.lcu.connected && this.lcu.gameflowPhase === 'ChampSelect') {
      return {
        ...base,
        phase: 'ChampSelect',
        source: 'lcu',
        currentChampionId: this.lcu.currentChampionId,
        benchChampionIds: [...this.lcu.benchChampionIds],
        allyChampionIds: [...this.lcu.allyChampionIds],
        myTeamSlots: [...(this.lcu.myTeamSlots ?? [])],
        enemyChampionIds: [],
        equippedSpellIds: [...(this.lcu.equippedSpellIds ?? [])],
        activeRarity: this.activeRarity,
        raritySource: this.raritySource,
        updatedAt: Date.now(),
      };
    }

    return {
      ...base,
      phase: 'Idle',
      source: this.lcu.connected ? 'lcu' : 'none',
      currentChampionId: null,
      benchChampionIds: [],
      allyChampionIds: [],
      enemyChampionIds: [],
      activeRarity: this.activeRarity,
      raritySource: this.raritySource,
      updatedAt: Date.now(),
    };
  }

  private signatureOf(state: LiveState): string {
    const { updatedAt: _ignored, ...rest } = state;
    return JSON.stringify(rest);
  }

  private clearPerMatchState(): void {
    this.activeRarity = null;
    this.raritySource = 'none';
    this.stageRarities = {};
    this.completedStages.clear();
    this.activeChoiceStage = null;
    this.detectedChoices = [];
    this.detectedCardCount = 3;
    this.detectedAt = null;
    this.ocrError = null;
    this.pickedAugmentIds = [];
    this.selectedGuideIndex = null;
  }

  private recomputeAndNotify(): void {
    const prevPhase = this.currentState?.phase ?? 'Idle';
    const prevChampId = this.currentState?.currentChampionId ?? null;
    let next = this.computeState();

    if ((prevPhase !== 'Idle' && next.phase === 'Idle') || (prevChampId !== null && next.currentChampionId !== null && prevChampId !== next.currentChampionId)) {
      this.clearPerMatchState();
      next = this.computeState();
    }

    const sig = this.signatureOf(next);
    if (sig === this.lastSignature) return;
    const prev = this.currentState;
    this.lastSignature = sig;
    this.currentState = next;

    if (
      !prev ||
      prev.phase !== next.phase ||
      prev.source !== next.source ||
      prev.currentChampionId !== next.currentChampionId ||
      prev.playerLevel !== next.playerLevel ||
      prev.activeRarity !== next.activeRarity ||
      JSON.stringify(prev.stageRarities) !== JSON.stringify(next.stageRarities) ||
      prev.ocrStatus.ready !== next.ocrStatus.ready ||
      prev.ocrStatus.workerState !== next.ocrStatus.workerState ||
      prev.detectedChoices.length !== next.detectedChoices.length ||
      prev.detectedCardCount !== next.detectedCardCount ||
      prev.ocrError !== next.ocrError
    ) {
      diagLogger.info('State', '状态变更', {
        phase: next.phase,
        source: next.source,
        championId: next.currentChampionId,
        playerLevel: next.playerLevel,
        currentStage: next.currentStage,
        activeRarity: next.activeRarity,
        stageRarities: next.stageRarities,
        lcu: next.lcuConnected,
        liveApi: next.liveClientConnected,
        autoOcr: next.autoOcrEnabled,
        ocrReady: next.ocrStatus.ready,
        workerState: next.ocrStatus.workerState,
        choices: next.detectedChoices.length,
        cardCount: next.detectedChoices.length > 0 ? next.detectedCardCount : undefined,
        ocrError: next.ocrError || undefined,
      });
    }

    for (const listener of this.listeners) {
      listener(next);
    }
  }

  updateLcu(snapshot: LcuSnapshot): void {
    this.lcu = snapshot;
    this.recomputeAndNotify();
  }

  updateLiveClient(snapshot: LiveClientSnapshot): void {
    this.liveClient = snapshot;
    this.recomputeAndNotify();
  }

  setSimulation(patch: Partial<SimulationConfig>): LiveState {
    this.simulation = {
      ...this.simulation,
      ...patch,
      benchChampionIds: patch.benchChampionIds ?? this.simulation.benchChampionIds,
      allyChampionIds: patch.allyChampionIds ?? this.simulation.allyChampionIds,
      enemyChampionIds: patch.enemyChampionIds ?? this.simulation.enemyChampionIds,
      equippedSpellIds: patch.equippedSpellIds ?? this.simulation.equippedSpellIds,
    };
    this.recomputeAndNotify();
    return this.currentState;
  }

  clearSimulation(): LiveState {
    this.simulation = {
      enabled: false,
      phase: 'ChampSelect',
      championId: null,
      benchChampionIds: [],
      allyChampionIds: [],
      enemyChampionIds: [],
      equippedSpellIds: [],
    };
    this.clearPerMatchState();
    this.recomputeAndNotify();
    return this.currentState;
  }

  setRarity(rarity: AugmentRarity | null, source: RaritySource, stage?: AugmentStage): LiveState {
    this.activeRarity = rarity;
    this.raritySource = rarity ? source : 'none';
    if (rarity !== null && (stage !== undefined || source === 'screen' || source === 'hotkey' || source === 'simulator')) {
      const targetStage = stage ?? this.currentStageValue();
      this.stageRarities = { ...this.stageRarities, [targetStage]: rarity };
    }
    this.recomputeAndNotify();
    return this.currentState;
  }

  setRarityAutoDetectEnabled(enabled: boolean): LiveState {
    this.rarityAutoDetectEnabled = enabled;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setOcrBusy(busy: boolean): LiveState {
    this.ocrBusy = busy;
    if (busy) this.ocrError = null;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setDetectedChoices(
    choices: DetectedAugmentChoice[],
    inferredRarity: AugmentRarity | null,
    source: RaritySource = 'screen',
    cardCount?: AugmentCardCount,
  ): LiveState {
    const wasEmpty = this.detectedChoices.length === 0 || this.activeChoiceStage === null;
    let targetStage = this.activeChoiceStage ?? this.currentStageValue();
    if (wasEmpty) {
      const levelStage = this.currentStageValue();
      const lvl = this.liveClient.connected ? this.liveClient.playerLevel : null;
      const atBoundary =
        lvl !== null &&
        ((levelStage === 1 && lvl >= 6) ||
          (levelStage === 2 && lvl >= 10) ||
          (levelStage === 3 && lvl >= 14) ||
          (levelStage === 4 && lvl >= 20));
      if (!this.completedStages.has(levelStage)) {
        targetStage = levelStage;
      } else if (
        levelStage < 5 &&
        atBoundary &&
        !this.completedStages.has((levelStage + 1) as AugmentStage)
      ) {
        targetStage = (levelStage + 1) as AugmentStage;
      } else {
        const unusedBonus = ([5, 6] as const).find(
          (s) => !this.completedStages.has(s) && !this.stageRarities[s],
        );
        targetStage = unusedBonus ?? (this.stageRarities[5] ? 6 : 5);
      }
      this.activeChoiceStage = targetStage;
    }

    this.ocrBusy = false;
    this.ocrError = null;
    this.detectedChoices = choices;
    this.detectedCardCount =
      cardCount ?? (choices.length >= 4 || choices.some((c) => c.slot === 3) ? 4 : 3);
    this.detectedAt = choices.length > 0 ? Date.now() : null;
    if (inferredRarity) {
      this.activeRarity = inferredRarity;
      this.raritySource = source;
      this.stageRarities = { ...this.stageRarities, [targetStage]: inferredRarity };
    }
    this.recomputeAndNotify();
    return this.currentState;
  }

  setOcrError(error: string | null): LiveState {
    this.ocrBusy = false;
    this.ocrError = error;
    this.recomputeAndNotify();
    return this.currentState;
  }

  clearDetectedChoices(): LiveState {
    this.detectedChoices = [];
    this.detectedCardCount = 3;
    this.detectedAt = null;
    this.ocrError = null;
    this.recomputeAndNotify();
    return this.currentState;
  }

  clearAutoDetectedChoices(): LiveState {
    if (this.detectedChoices.length > 0 && this.raritySource === 'screen') {
      if (this.activeChoiceStage !== null) {
        this.completedStages.add(this.activeChoiceStage);
        this.activeChoiceStage = null;
      }
      this.detectedChoices = [];
      this.detectedCardCount = 3;
      this.detectedAt = null;
      this.ocrError = null;
      this.recomputeAndNotify();
    }
    return this.currentState;
  }

  addPickedAugment(augmentId: string): LiveState {
    const clean = String(augmentId).trim();
    if (clean && !this.pickedAugmentIds.includes(clean)) {
      this.pickedAugmentIds = [...this.pickedAugmentIds, clean];
    }
    if (this.activeChoiceStage !== null) {
      this.completedStages.add(this.activeChoiceStage);
      this.activeChoiceStage = null;
    }
    this.detectedChoices = [];
    this.detectedCardCount = 3;
    this.detectedAt = null;
    this.ocrError = null;
    this.selectedGuideIndex = null;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setSelectedGuideIndex(index: number | null): LiveState {
    this.selectedGuideIndex =
      index !== null && Number.isFinite(index) ? Math.max(0, Math.floor(index)) : null;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setAutoOcrEnabled(enabled: boolean): LiveState {
    this.autoOcrEnabled = enabled;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setOcrStatus(patch: Partial<OcrEnvStatus>): LiveState {
    this.ocrStatus = { ...this.ocrStatus, ...patch };
    this.recomputeAndNotify();
    return this.currentState;
  }

  setLastOcrDebug(debug: OcrDebugInfo | null): LiveState {
    this.lastOcrDebug = debug;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setHotkeys(hotkeys: HotkeyConfig): LiveState {
    this.hotkeys = { ...hotkeys };
    this.recomputeAndNotify();
    return this.currentState;
  }

  setOverlayVisible(visible: boolean): LiveState {
    this.overlayVisible = visible;
    this.recomputeAndNotify();
    return this.currentState;
  }

  setChampSelectOverlayEnabled(enabled: boolean): LiveState {
    this.champSelectOverlayEnabled = Boolean(enabled);
    this.recomputeAndNotify();
    return this.currentState;
  }

  setOverlayPosition(pos: OverlayPositionConfig): LiveState {
    this.overlayPosition =
      pos.mode === 'custom' && typeof pos.x === 'number' && typeof pos.y === 'number'
        ? { mode: 'custom', x: Math.round(pos.x), y: Math.round(pos.y) }
        : { mode: pos.mode === 'left' ? 'left' : 'right' };
    this.recomputeAndNotify();
    return this.currentState;
  }

  getState(): LiveState {
    return this.currentState;
  }

  subscribe(listener: (state: LiveState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
