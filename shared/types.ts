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

export type SiteMode = 'native' | 'iframe' | 'external';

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

export type AugmentRarity = 'prismatic' | 'gold' | 'silver';

export type RaritySource = 'none' | 'screen' | 'hotkey' | 'simulator' | 'manual';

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
  activeRarity: AugmentRarity | null;
  raritySource: RaritySource;
  rarityAutoDetectEnabled: boolean;
  updatedAt: number;
}

export type AugmentTier = 'S+' | 'S' | 'A' | 'B' | 'C';

export interface HeroAugmentStat {
  id: string;
  name: string;
  rarity: AugmentRarity;
  winRate: number;
  delta: number;
  games: number;
  lowSample: boolean;
  tier: AugmentTier;
  isMustPick: boolean;
  isTrap: boolean;
}

export interface CoreBuildItem {
  id: string;
  name: string;
  iconUrl: string;
}

export interface CoreBuildStat {
  items: CoreBuildItem[];
  winRate: number;
  pickRate: number;
  games: number;
}

export interface SpellInfo {
  id: string;
  name: string;
  iconUrl: string;
}

export interface SpellComboStat {
  spells: SpellInfo[];
  winRate: number;
  games: number;
}

export interface SingleItemStat {
  id: string;
  name: string;
  iconUrl: string;
  winRate: number;
  delta: number;
  games: number;
  lowSample: boolean;
}

export interface HeroHexDetail {
  championId: number;
  patch: string;
  heroWinRate?: number;
  heroRank?: number;
  heroGames?: number;
  augments: {
    prismatic: HeroAugmentStat[];
    gold: HeroAugmentStat[];
    silver: HeroAugmentStat[];
  };
  coreBuilds: CoreBuildStat[];
  spells: SpellComboStat[];
  topItems: SingleItemStat[];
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
