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

export type AugmentStage = 1 | 2 | 3 | 4 | 5 | 6;

export type StageRarityMap = Partial<Record<AugmentStage, AugmentRarity>>;

export type RaritySource = 'none' | 'screen' | 'hotkey' | 'simulator' | 'manual';

export type OverlayDockMode = 'right' | 'left' | 'custom';

export interface OverlayPositionConfig {
  mode: OverlayDockMode;
  x?: number;
  y?: number;
}

export type AugmentSlotIndex = 0 | 1 | 2 | 3;

export type AugmentCardCount = 3 | 4;

export interface DetectedAugmentChoice {
  slot: AugmentSlotIndex;
  augmentId: string;
  name: string;
  rarity: AugmentRarity;
  rawText: string;
  confidence: number;
  winRate?: number;
  delta?: number;
  games?: number;
  lowSample?: boolean;
  tier?: AugmentTier;
  isMustPick?: boolean;
  isTrap?: boolean;
  cchappyNote?: string;
  rankInRarity?: number;
  rarityPoolSize?: number;
  recommended: boolean;
  reason: string;
}

export interface HotkeyConfig {
  scanAugments: string;
  cycleBuild: string;
  toggleOverlay: string;
}

export interface OcrDebugInfo {
  timestamp: number;
  mode: 'auto' | 'manual';
  passUsed: 'title-band' | 'slot-crops' | 'combined' | 'none';
  windowSource: 'game-window' | 'primary-screen' | 'none';
  windowRect?: { x: number; y: number; w: number; h: number };
  rawLines: Array<{
    text: string;
    cx: number;
    cy?: number;
    dxH?: number;
    slotHint?: number;
    layoutHint?: AugmentCardCount;
  }>;
  matchedCount: number;
  cardCount?: AugmentCardCount;
}

export interface OcrEnvStatus {
  ready: boolean;
  checking: boolean;
  installing: boolean;
  platform: string;
  selectedLanguage?: string;
  availableLanguages: string[];
  error?: string;
  installCommand: string;
  workerState?: 'stopped' | 'starting' | 'running' | 'error';
  workerError?: string;
}

export interface LiveState {
  phase: GamePhase;
  source: 'none' | 'lcu' | 'liveclient' | 'simulator';
  lcuConnected: boolean;
  liveClientConnected: boolean;
  simulationActive: boolean;
  currentChampionId: number | null;
  playerLevel: number | null;
  playerTakedowns?: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
  enemyChampionIds: number[];
  queueId: number | null;
  activeRarity: AugmentRarity | null;
  raritySource: RaritySource;
  currentStage: AugmentStage;
  stageRarities: StageRarityMap;
  rarityAutoDetectEnabled: boolean;
  detectedChoices: DetectedAugmentChoice[];
  detectedCardCount?: AugmentCardCount;
  detectedAt: number | null;
  ocrBusy: boolean;
  ocrError: string | null;
  lastOcrDebug: OcrDebugInfo | null;
  pickedAugmentIds: string[];
  selectedGuideIndex: number | null;
  autoOcrEnabled: boolean;
  ocrStatus: OcrEnvStatus;
  hotkeys: HotkeyConfig;
  connectionHint?: string;
  equippedSpellIds: number[];
  overlayVisible: boolean;
  overlayPosition: OverlayPositionConfig;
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

export interface CCHappyItem {
  id: number;
  name: string;
  iconUrl: string;
  price?: number;
  description?: string;
  tip?: string;
}

export interface CCHappyItemGroup {
  id: string;
  title: string;
  items: CCHappyItem[];
  optionalTitle?: string;
  optionalItems: CCHappyItem[];
}

export interface CCHappySpell {
  id: number;
  key: string;
  name: string;
  iconUrl: string;
}

export interface CCHappyAugment {
  id: number;
  name: string;
  iconUrl: string;
  rarity: AugmentRarity;
  description?: string;
  gameplay?: string;
  hasGameplay?: boolean;
  isMustPick?: boolean;
}

export interface CCHappyGuide {
  id: string;
  name: string;
  primarySkill?: string;
  secondarySkill?: string;
  pentakillFirstSkill?: string;
  pentakillSecondSkill?: string;
  notes?: string;
  startingItems: CCHappyItem[];
  summonerSpells: CCHappySpell[];
  coreItems: CCHappyItem[];
  optionalItems: CCHappyItem[];
  itemGroups?: CCHappyItemGroup[];
  prismaticAugments: CCHappyAugment[];
  goldAugments: CCHappyAugment[];
  silverAugments: CCHappyAugment[];
  trapAugments: CCHappyAugment[];
}

export interface CCHappyHeroData {
  championId: string;
  slug: string;
  rank?: number;
  winRate?: number;
  tier?: string;
  statsUpdateTime?: string;
  guides: CCHappyGuide[];
}

export interface HeroModulesPayload {
  championId: number;
  aramhex: HeroHexDetail | null;
  cchappy: CCHappyHeroData | null;
}

export type CanvasWidgetType =
  | 'hero-banner'
  | 'aramhex-augments'
  | 'aramhex-core-builds'
  | 'aramhex-top-items'
  | 'cchappy-build'
  | 'cchappy-augments-prismatic'
  | 'cchappy-augments-gold'
  | 'cchappy-augments-silver'
  | 'cchappy-traps'
  | 'bench-quick';

export interface CanvasWidgetConfig {
  id: string;
  type: CanvasWidgetType;
  colSpan: number;
  heightPx: number;
  scale: number;
}

export interface CanvasLayouts {
  portrait: CanvasWidgetConfig[];
  landscape: CanvasWidgetConfig[];
}

export type WsServerMessage =
  | { type: 'state'; state: LiveState }
  | { type: 'sites'; sites: SiteConfig[] }
  | { type: 'layouts'; layouts: CanvasLayouts }
  | { type: 'champions_updated'; version: string; count: number; hasWinRates: boolean }
  | { type: 'update'; update: UpdateState }
  | { type: 'pong'; ts: number };

export interface ChampionsPayload {
  version: string;
  hasWinRates: boolean;
  winRatePatch?: string;
  champions: ChampionInfo[];
}
