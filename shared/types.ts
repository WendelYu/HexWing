export interface ChampionInfo {
  id: number;
  alias: string;
  slug: string;
  kebab: string;
  zhName: string;
  zhTitle: string;
  iconUrl: string;
  winRate?: number;
  rank?: number;
  games?: number;
  pickRate?: number;
}

export type SiteMode = 'iframe' | 'external';

export interface SiteConfig {
  id: string;
  name: string;
  description?: string;
  urlTemplate: string;
  mode: SiteMode;
  enabled: boolean;
  builtIn?: boolean;
  slugOverrides?: Record<string, string>;
}

export type GamePhase = 'Idle' | 'ChampSelect' | 'InGame' | 'Simulated';

export interface LiveState {
  phase: GamePhase;
  source: 'none' | 'lcu' | 'liveclient' | 'simulator';
  lcuConnected: boolean;
  liveClientConnected: boolean;
  simulationActive: boolean;
  currentChampionId: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
  enemyChampionIds: number[];
  queueId: number | null;
  updatedAt: number;
}

export interface NetworkInfo {
  port: number;
  primaryUrl: string;
  allUrls: string[];
  qrDataUrl: string;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  releaseUrl: string;
  percent?: number;
  transferredBytes?: number;
  totalBytes?: number;
  bytesPerSecond?: number;
  error?: string;
  isDesktopApp: boolean;
  canAutoInstall: boolean;
  checkedAt?: number;
}

export type WsServerMessage =
  | { type: 'state'; state: LiveState }
  | { type: 'sites'; sites: SiteConfig[] }
  | { type: 'champions_updated'; version: string; count: number; hasWinRates: boolean }
  | { type: 'update'; update: UpdateState }
  | { type: 'pong'; ts: number };

export interface ChampionsPayload {
  version: string;
  hasWinRates: boolean;
  winRatePatch?: string;
  champions: ChampionInfo[];
}
