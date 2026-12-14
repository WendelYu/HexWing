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

export type GamePhase = 'Idle' | 'ChampSelect' | 'InGame';

export type AugmentRarity = 'prismatic' | 'gold' | 'silver';

export type AugmentStage = 1 | 2 | 3 | 4 | 5 | 6;

export type StageRarityMap = Partial<Record<AugmentStage, AugmentRarity>>;

export type RaritySource = 'none' | 'screen' | 'hotkey' | 'manual';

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

export interface ChampSelectTeamSlot {
  cellId: number;
  championId: number;
  isLocal: boolean;
}

export interface LiveState {
  phase: GamePhase;
  source: 'none' | 'lcu' | 'liveclient';
  lcuConnected: boolean;
  lcuPlatformId?: string | null;
  lcuRegionName?: string | null;
  liveClientConnected: boolean;
  currentChampionId: number | null;
  playerLevel: number | null;
  playerTakedowns?: number | null;
  benchChampionIds: number[];
  allyChampionIds: number[];
  enemyChampionIds: number[];
  myTeamSlots?: ChampSelectTeamSlot[];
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
  champSelectOverlayEnabled?: boolean;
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
  price?: number;
  types?: string[];
  description?: string;
  tag?: string;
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
  pickRate?: number;
  score?: number;
  price?: number;
  types?: string[];
  description?: string;
  lowSample: boolean;
}

export interface FatedWeaponItemStat {
  id: string;
  name: string;
  iconUrl: string;
  style: string;
  winRate: number;
  controlWinRate: number;
  delta: number;
  games: number;
  lowSample: boolean;
}

export interface HeroHexDetail {
  championId: number;
  patch: string;
  snapshotAt?: string;
  totalMatches?: number;
  equipGames?: number;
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
  boots?: SingleItemStat[];
  starterItems?: SingleItemStat[];
  fatedWeaponItems?: FatedWeaponItemStat[];
}

export type SkillKey = 'Q' | 'W' | 'E' | 'R';

export interface ChampionSpellMeta {
  key: SkillKey;
  id: string;
  name: string;
  iconUrl: string;
  description?: string;
  cooldown?: string;
}

export interface OpggSkillOrderEntry {
  order: SkillKey[];
  play: number;
  win: number;
  winRate: number;
  pickRate: number;
}

export interface OpggSkillMasteryEntry {
  ids: SkillKey[];
  play: number;
  win: number;
  winRate: number;
  pickRate: number;
  builds: OpggSkillOrderEntry[];
}

export interface OpggItemComboEntry {
  ids: string[];
  play: number;
  win: number;
  winRate: number;
  pickRate: number;
}

export interface OpggSingleItemEntry {
  id: string;
  play: number;
  win: number;
  winRate: number;
  pickRate: number;
}

export interface OpggHeroBuildData {
  championId: number;
  patch: string;
  cachedAt?: string;
  sourceMode: 'aram';
  skillMasteries: OpggSkillMasteryEntry[];
  skillOrders: OpggSkillOrderEntry[];
  skillEvolves?: Array<{
    ids: SkillKey[];
    play: number;
    win: number;
    winRate: number;
    pickRate: number;
  }>;
  starterItems: OpggItemComboEntry[];
  boots: OpggSingleItemEntry[];
  coreItems: OpggItemComboEntry[];
  lastItems: OpggSingleItemEntry[];
  summonerSpells: OpggItemComboEntry[];
}

export interface RichItemMeta {
  id: string;
  name: string;
  iconUrl: string;
  price?: number;
  types?: string[];
  statsText?: string;
  description?: string;
}

export interface PlaystyleOptionPayload {
  id: string;
  name: string;
  source: 'aramhex' | 'cchappy' | 'opgg';
  sourceLabel: string;
  badgeText?: string;
  winRate?: number;
  pickRate?: number;
  games?: number;
  skillText: string;
  skillPriority?: SkillKey[];
  skillOrder?: SkillKey[];
  skillWinRate?: number;
  skillPickRate?: number;
  skillSource?: 'opgg' | 'cchappy' | 'merged';
  skillEvolve?: SkillKey[];
  skillCorrectionNote?: string;
  pentakillText?: string;
  enhanceFirstSkill?: string;
  enhanceSecondSkill?: string;
  enhanceFromFallback?: boolean;
  startingTip?: string;
  notes?: string;
  groupTitle?: string;
  coreCount?: number;
  spells: Array<{ id: string | number; name: string; iconUrl: string }>;
  boots?: Array<{
    id: string | number;
    name: string;
    iconUrl: string;
    winRate?: number;
    pickRate?: number;
    games?: number;
    price?: number;
    description?: string;
  }>;
  items: Array<{
    id: string | number;
    name: string;
    iconUrl: string;
    price?: number;
    description?: string;
    tip?: string;
    winRate?: number;
    pickRate?: number;
    tag?: string;
  }>;
  optionalItems?: Array<{
    id: string | number;
    name: string;
    iconUrl: string;
    price?: number;
    description?: string;
    tag?: string;
    winRate?: number;
  }>;
  startingItems?: Array<{
    id: string | number;
    name: string;
    iconUrl: string;
    price?: number;
    description?: string;
  }>;
  augmentIds: string[];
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
  directDownloadUrl?: string;
  mirrorDownloadUrl?: string;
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
  ddragonVersion?: string;
  aramhex: HeroHexDetail | null;
  cchappy: CCHappyHeroData | null;
  opgg?: OpggHeroBuildData | null;
  championSpells?: ChampionSpellMeta[];
  itemMeta?: Record<string, RichItemMeta>;
  playstyles?: PlaystyleOptionPayload[];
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

export type LocalDataSyncStage = 'idle' | 'champions' | 'aramhex' | 'cchappy' | 'opgg' | 'done' | 'error';

export interface LocalDataStatus {
  offlineMode: boolean;
  dataDir: string;
  logDir?: string;
  championsCount: number;
  ddragonVersion: string;
  winRatePatch: string;
  aramhexPatch: string;
  aramhexSnapshotAt?: string;
  aramhexMatches?: number;
  aramhexAugmentCount: number;
  fatedWeaponHeroCount: number;
  cchappyCachedCount: number;
  cchappyTotalCount: number;
  opggCachedCount?: number;
  opggPatch?: string;
  lastPatchCheckAt?: number | null;
  autoRefreshIntervalMin?: number;
  totalSizeBytes: number;
  lastFullSyncAt: number | null;
  syncing: boolean;
  syncStage: LocalDataSyncStage;
  syncDone: number;
  syncTotal: number;
  syncFailedCount: number;
  syncError?: string;
  syncWarning?: string;
}

export interface SummonerIdentity {
  puuid?: string;
  summonerId?: number;
  gameName: string;
  tagLine?: string;
  displayName: string;
  summonerLevel: number;
  profileIconId: number;
  profileIconUrl: string;
  platformId?: string;
  regionName?: string;
}

export interface SavedAccountItem {
  id: string;
  label: string;
  query: string;
  puuid?: string;
  platformId?: string;
  regionName?: string;
  note?: string;
  profileIconId?: number;
  profileIconUrl?: string;
  lastMmr?: number;
  lastTierCn?: string;
  hextechGames?: number;
  hextechWinRate?: number;
  updatedAt?: number;
}

export interface SummonerAggregateStats {
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  kdaRatio: number;
  avgDamage?: number;
  avgGold?: number;
  streakType: 'win' | 'loss' | 'none';
  streakCount: number;
  hextechGames?: number;
}

export interface RankedQueueSummary {
  queueType: string;
  label: string;
  tier: string;
  tierCn: string;
  division: string;
  leaguePoints: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface SideRecord {
  games: number;
  wins: number;
  losses: number;
  share: number;
  winRate: number;
}

export interface SideSplitStats {
  blue: SideRecord;
  red: SideRecord;
}

export interface MatchPerformanceAverages {
  sampleCount: number;
  avgKdaRatio: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  avgKillParticipation: number;
  avgDamageShare: number;
  avgDamageTakenShare: number;
  avgGoldShare: number;
  avgCsShare: number;
  avgDamageConversion: number;
  /** Hexdata normalized damage conversion = avgDamageShare / avgGoldShare (typically ~0.70 - 1.45) */
  avgDamageConversionRatio?: number;
  avgDurationSec: number;
  avgPerformanceScore: number;
  avgPerformanceScoreDecimal?: number;
  /** Recent half vs earlier half score delta (e.g. +2.1 or -1.4) */
  scoreDelta?: number;
}

export interface HextechPersona {
  code: string;
  title: string;
  motto: string;
  tags: string[];
}

export interface HighlightMatchBrief {
  gameId: number;
  championId: number;
  scoreDecimal: number;
  kills: number;
  deaths: number;
  assists: number;
  win: boolean;
}

export interface LobbyMmrStats {
  avgLobbyMmr: number;
  medianLobbyMmr: number;
  minLobbyMmr: number;
  maxLobbyMmr: number;
  rangeLow: number;
  rangeHigh: number;
  samples: number[];
  myRankInSamples: number;
  totalSamples: number;
}

export interface HiddenMmrEstimate {
  mmr: number;
  uncertainty: number;
  equivalentTier: string;
  equivalentTierKey: string;
  percentileText: string;
  confidence: 'high' | 'medium' | 'low';
  performanceScore100: number;
  performanceLabel: string;
  histogramBins: number[];
  histogramMyBin: number;
  lobby?: LobbyMmrStats;
  breakdown: {
    baseFromRank: number;
    winRateDelta: number;
    performanceDelta: number;
    streakDelta: number;
    lobbyAvgUsed?: number;
  };
  radar: {
    winRate: number;
    kda: number;
    damage: number;
    survival: number;
    momentum: number;
  };
  summaryNote: string;
  scoredGames?: number;
  scope?: 'hextech' | 'aram' | 'overall';
}

export interface SummonerTopChampion {
  championId: number;
  games: number;
  wins: number;
  winRate: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
}

export interface SummonerRecentMatch {
  gameId: number;
  queueId: number;
  queueLabel: string;
  isAram: boolean;
  isHextechAram: boolean;
  championId: number;
  teamId?: 100 | 200;
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  gameDuration: number;
  gameCreation: number;
  items: number[];
  augments?: Array<{ id: string; name: string; rarity?: AugmentRarity; iconUrl?: string }>;
  damageDealt?: number;
  damageTaken?: number;
  goldEarned?: number;
  killParticipation?: number;
  damageShare?: number;
  damageTakenShare?: number;
  goldShare?: number;
  damageConversion?: number;
  damageConversionRatio?: number;
  performanceScore100?: number;
  performanceScoreDecimal?: number;
  blueAvgMmr?: number;
  redAvgMmr?: number;
  blueKnownCount?: number;
  redKnownCount?: number;
  lobbyAvgExcludeSelf?: number;
  myTeamAvgMmr?: number;
  enemyTeamAvgMmr?: number;
  mmrDiff?: number;
  detailCached?: boolean;
  multikillLabel?: string;
}

export interface MatchDetailParticipant {
  participantId: number;
  teamId: 100 | 200;
  isLocal: boolean;
  summonerName: string;
  puuid?: string;
  championId: number;
  champLevel: number;
  spell1Id: number;
  spell2Id: number;
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  kdaRatio: number;
  killParticipation: number;
  damageDealt: number;
  damageShare: number;
  damageTaken: number;
  damageTakenShare: number;
  healAndShield: number;
  goldEarned: number;
  goldShare?: number;
  cs: number;
  csShare?: number;
  damageConversion: number;
  damageConversionRatio?: number;
  items: number[];
  augments: Array<{ id: string; name: string; rarity?: AugmentRarity; iconUrl?: string }>;
  score: number;
  performanceScore100: number;
  performanceScoreDecimal?: number;
  estimatedMmr?: number;
  rankTierCn?: string;
  rankInMatch: number;
  isMvp: boolean;
  isSvp: boolean;
  badges: string[];
}

export interface MatchDetailTeam {
  teamId: 100 | 200;
  label: string;
  win: boolean;
  totalKills: number;
  totalDeaths: number;
  totalAssists: number;
  totalDamage: number;
  totalDamageTaken: number;
  totalGold: number;
  avgMmr?: number;
  rankedKnownCount?: number;
  participants: MatchDetailParticipant[];
}

export interface MatchDetailPayload {
  gameId: number;
  queueId: number;
  queueLabel: string;
  isAram: boolean;
  isHextechAram: boolean;
  gameDuration: number;
  gameCreation: number;
  maxDamage: number;
  maxDamageTaken: number;
  maxGold: number;
  lobbyAvgExcludeSelf?: number;
  lobbyKnownExcludeSelf?: number;
  teams: MatchDetailTeam[];
  localParticipantId?: number;
  source: 'lcu' | 'cache';
}

export interface SummonerProfilePayload {
  summoner: SummonerIdentity | null;
  overall: SummonerAggregateStats;
  aram: SummonerAggregateStats;
  hextech?: SummonerAggregateStats;
  excludedNonHextechCount?: number;
  ranked?: RankedQueueSummary[];
  mmrEstimate?: HiddenMmrEstimate;
  performanceAverages?: MatchPerformanceAverages;
  persona?: HextechPersona;
  highlightMatch?: HighlightMatchBrief;
  sideSplit?: SideSplitStats;
  topChampions: SummonerTopChampion[];
  recentMatches: SummonerRecentMatch[];
  source: 'lcu' | 'cache' | 'none';
  updatedAt: number | null;
  isSelf?: boolean;
  cacheNotice?: string;
  error?: string;
}

export type LiveBattleTagTone = 'ace' | 'hot' | 'tank' | 'weak' | 'self';

export interface LiveBattlePlayer {
  slotIndex: number;
  teamId: 100 | 200;
  isSelf: boolean;
  puuid?: string;
  summonerId?: number;
  summonerName: string;
  championId: number;
  spell1Id?: number;
  spell2Id?: number;
  estimatedMmr: number;
  tierCn: string;
  recentWinRate?: number;
  recentGames?: number;
  avgScoreDecimal?: number;
  kdaRatio?: number;
  streakText?: string;
  tagLabel?: string;
  tagTone?: LiveBattleTagTone;
  liveLevel?: number;
  liveKills?: number;
  liveDeaths?: number;
  liveAssists?: number;
}

export interface LiveBattleTeam {
  teamId: 100 | 200;
  isAllyTeam: boolean;
  label: string;
  avgMmr: number;
  knownCount: number;
  winProbPct: number;
  players: LiveBattlePlayer[];
}

export interface LiveBattlePayload {
  mode: 'live' | 'recent' | 'empty';
  phaseLabel: string;
  gameId?: number;
  queueLabel?: string;
  timestamp: number;
  allyTeam: LiveBattleTeam | null;
  enemyTeam: LiveBattleTeam | null;
  mmrDiff?: number;
  headline?: string;
}

export type WsServerMessage =
  | { type: 'state'; state: LiveState }
  | { type: 'sites'; sites: SiteConfig[] }
  | { type: 'layouts'; layouts: CanvasLayouts }
  | { type: 'champions_updated'; version: string; count: number; hasWinRates: boolean }
  | { type: 'update'; update: UpdateState }
  | { type: 'local_data'; status: LocalDataStatus }
  | { type: 'summoner'; profile: SummonerProfilePayload }
  | { type: 'live_battle'; battle: LiveBattlePayload }
  | { type: 'pong'; ts: number };

export interface ChampionsPayload {
  version: string;
  hasWinRates: boolean;
  winRatePatch?: string;
  champions: ChampionInfo[];
}
