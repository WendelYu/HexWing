import type { AugmentRarity, LiveState, RaritySource } from '../shared/types.js';
import type { LiveClientSnapshot } from './lol/liveClient.js';
import type { LcuSnapshot } from './lol/lcu.js';

export interface SimulationConfig {
  enabled: boolean;
  phase?: 'ChampSelect' | 'InGame';
  championId: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
  enemyChampionIds: number[];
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
  };

  private simulation: SimulationConfig = {
    enabled: false,
    phase: 'ChampSelect',
    championId: null,
    benchChampionIds: [],
    allyChampionIds: [],
    enemyChampionIds: [],
  };

  private activeRarity: AugmentRarity | null = null;
  private raritySource: RaritySource = 'none';
  private rarityAutoDetectEnabled: boolean;

  private listeners = new Set<(state: LiveState) => void>();
  private currentState: LiveState;
  private lastSignature = '';

  constructor(rarityAutoDetectEnabled = false) {
    this.rarityAutoDetectEnabled = rarityAutoDetectEnabled;
    this.currentState = this.computeState();
    this.lastSignature = this.signatureOf(this.currentState);
  }

  private computeState(): LiveState {
    const base = {
      lcuConnected: this.lcu.connected,
      liveClientConnected: this.liveClient.connected,
      simulationActive: this.simulation.enabled,
      queueId: this.lcu.queueId,
      rarityAutoDetectEnabled: this.rarityAutoDetectEnabled,
    };

    if (this.simulation.enabled) {
      return {
        ...base,
        phase: 'Simulated',
        source: 'simulator',
        currentChampionId: this.simulation.championId,
        benchChampionIds:
          this.simulation.phase === 'InGame' ? [] : [...this.simulation.benchChampionIds],
        allyChampionIds: [...this.simulation.allyChampionIds],
        enemyChampionIds: [...this.simulation.enemyChampionIds],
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

    if (this.lcu.connected && this.lcu.gameflowPhase === 'ChampSelect') {
      return {
        ...base,
        phase: 'ChampSelect',
        source: 'lcu',
        currentChampionId: this.lcu.currentChampionId,
        benchChampionIds: [...this.lcu.benchChampionIds],
        allyChampionIds: [...this.lcu.allyChampionIds],
        enemyChampionIds: [],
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

  private recomputeAndNotify(): void {
    const prevPhase = this.currentState?.phase ?? 'Idle';
    let next = this.computeState();
    if (prevPhase !== 'Idle' && next.phase === 'Idle') {
      this.activeRarity = null;
      this.raritySource = 'none';
      next = this.computeState();
    }
    const sig = this.signatureOf(next);
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;
    this.currentState = next;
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
    };
    this.activeRarity = null;
    this.raritySource = 'none';
    this.recomputeAndNotify();
    return this.currentState;
  }

  setRarity(rarity: AugmentRarity | null, source: RaritySource): LiveState {
    this.activeRarity = rarity;
    this.raritySource = rarity ? source : 'none';
    this.recomputeAndNotify();
    return this.currentState;
  }

  setRarityAutoDetectEnabled(enabled: boolean): LiveState {
    this.rarityAutoDetectEnabled = enabled;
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
