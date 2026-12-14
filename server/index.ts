import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildPlaystyleOptions,
  cyclePlaystyleIndex,
  resolveActivePlaystyleIndex,
} from '../shared/buildGuides.js';
import { evaluateSummonerSpellReminder, type SummonerSpellReminder } from '../shared/summonerSpells.js';
import {
  isSameRegion,
  normalizePlatformId,
  normalizeRiotIdQuery,
  resolveRegionInfo,
} from '../shared/regions.js';
import type {
  AugmentRarity,
  AugmentStage,
  GamePhase,
  HotkeyConfig,
  LiveBattlePayload,
  LiveBattlePlayer,
  LiveBattleTeam,
  LiveState,
  OcrEnvStatus,
  OverlayPositionConfig,
  RaritySource,
  SavedAccountItem,
  SiteConfig,
  WsServerMessage,
} from '../shared/types.js';
import { matchAugmentChoices, type OcrTextLine } from './augmentMatcher.js';
import { ChampionRegistry } from './champions.js';
import { CCHappyStore } from './cchappy.js';
import { DDragonMetaStore } from './ddragonMeta.js';
import { HexDataStore } from './hexData.js';
import { HotkeyStore } from './hotkeys.js';
import { LayoutStore } from './layouts.js';
import { LocalDataManager } from './localData.js';
import { diagLogger } from './logger.js';
import { LiveClientWatcher, type LiveClientSnapshot } from './lol/liveClient.js';
import { LcuWatcher, type LcuRosterMember, type LcuSnapshot } from './lol/lcu.js';
import { getNetworkInfo, printTerminalQr } from './network.js';
import { OpggBuildStore } from './opgg.js';
import { SavedAccountStore } from './savedAccounts.js';
import { SiteStore } from './sites.js';
import { LiveStateManager } from './state.js';
import {
  buildMatchDetail,
  buildRecentLiveBattleFromDetail,
  buildSummonerProfile,
  enrichProfileWithMatchDetails,
  estimatePlayerMmrFromHistoryAndRank,
  isHextechAramGame,
  mapMmrToTier,
  parseRankedStats,
  type RawLcuMatch,
  type RawLcuSummoner,
  SummonerStatsStore,
} from './summonerStats.js';
import { FallbackGithubUpdater, type UpdateBridge } from './updater.js';

export interface OcrScanInput {
  lines: OcrTextLine[];
  passUsed?: 'title-band' | 'slot-crops' | 'combined' | 'none';
  windowSource?: 'game-window' | 'primary-screen' | 'none';
  windowRect?: { x: number; y: number; w: number; h: number };
  meanLuma?: number;
}

export interface SaveLogDialogResult {
  saved: boolean;
  filePath?: string;
  canceled?: boolean;
  error?: string;
}

export interface StartHexWingOptions {
  port?: number;
  host?: string;
  dataDir?: string;
  webDistDir?: string;
  printQr?: boolean;
  disableWatchers?: boolean;
  updater?: UpdateBridge;
  rarityAutoDetectEnabled?: boolean;
  autoOcrEnabled?: boolean;
  initialOcrStatus?: Partial<OcrEnvStatus>;
  overlayVisible?: boolean;
  initialOverlayPosition?: OverlayPositionConfig;
  runtimeMeta?: Record<string, unknown>;
  onSaveLogDialog?: (content: string, defaultFilename: string) => Promise<SaveLogDialogResult>;
  onToggleAutoDetect?: (enabled: boolean) => void;
  onToggleAutoOcr?: (enabled: boolean) => void;
  onCheckOcrEnv?: () => Promise<OcrEnvStatus>;
  onInstallOcrPack?: () => Promise<{ started: boolean; message: string }>;
  onTriggerOcrScan?: () => Promise<OcrScanInput>;
  onHotkeysChanged?: (hotkeys: HotkeyConfig) => string[];
  onToggleOverlay?: (visible: boolean) => void;
  onToggleChampSelectOverlay?: (enabled: boolean) => void;
  onOverlayPositionChanged?: (pos: OverlayPositionConfig) => OverlayPositionConfig | void;
  onOpenCacheDir?: (cacheDir: string) => Promise<boolean> | boolean;
  onCopyImageDataUrl?: (dataUrl: string) => boolean;
}

export type StartHexLinkOptions = StartHexWingOptions;

export interface HexWingServerHandle {
  port: number;
  localUrl: string;
  primaryLanUrl: string;
  getPhase: () => GamePhase;
  getState: () => LiveState;
  setRarity: (rarity: AugmentRarity | null, source: RaritySource) => void;
  setRarityAutoDetectEnabled: (enabled: boolean) => void;
  setAutoOcrEnabled: (enabled: boolean) => void;
  setOcrStatus: (patch: Partial<OcrEnvStatus>) => void;
  setOverlayVisible: (visible: boolean) => void;
  setChampSelectOverlayEnabled: (enabled: boolean) => void;
  setOverlayPosition: (pos: OverlayPositionConfig) => void;
  handleAutoOcrResult: (result: OcrScanInput) => Promise<boolean>;
  handleAutoOcrClosed: () => void;
  cycleBuildGuide: (step?: 1 | -1) => Promise<LiveState>;
  triggerOcrScan: () => Promise<LiveState>;
  getChampSelectSpellReminder: (state: LiveState) => Promise<SummonerSpellReminder | null>;
  buildDiagnosticLogExport: () => Promise<{ filename: string; content: string }>;
  subscribeState: (listener: (state: LiveState) => void) => () => void;
  close: () => Promise<void>;
}

export type HexLinkServerHandle = HexWingServerHandle;

function readPackageVersion(): string {
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    if (existsSync(pkgPath)) {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
      if (parsed.version) return parsed.version;
    }
  } catch {
    // Fallback below.
  }
  return '1.1.0';
}

async function listenWithPortRetry(
  server: http.Server,
  host: string,
  basePort: number,
  maxAttempts = 20,
): Promise<number> {
  for (let offset = 0; offset <= maxAttempts; offset++) {
    const candidatePort = basePort + offset;
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidatePort, host);
      });
      const addr = server.address();
      return addr && typeof addr === 'object' ? addr.port : candidatePort;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' && offset < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
  throw new Error(`No available port found in range ${basePort}-${basePort + maxAttempts}`);
}

export async function startHexWingServer(
  options: StartHexWingOptions = {},
): Promise<HexWingServerHandle> {
  const basePort = options.port ?? (Number(process.env.PORT) || 3000);
  const host = options.host ?? (process.env.HOST || '0.0.0.0');
  const disableWatchers = options.disableWatchers ?? process.env.DISABLE_LOL_WATCHERS === '1';
  const printQr = options.printQr ?? true;

  const updater = options.updater ?? new FallbackGithubUpdater(readPackageVersion(), false);

  diagLogger.init(options.dataDir, {
    appVersion: updater.getState().currentVersion,
    disableWatchers,
    ...options.runtimeMeta,
  });

  const registry = new ChampionRegistry({ dataDir: options.dataDir });
  const hexDataStore = new HexDataStore(options.dataDir);
  const cchappyStore = new CCHappyStore(options.dataDir);
  const opggStore = new OpggBuildStore(options.dataDir);
  const ddragonMeta = new DDragonMetaStore(options.dataDir);
  const AUTO_REFRESH_INTERVAL_MIN = 30;
  let lastPatchCheckAt: number | null = null;
  const localDataManager = new LocalDataManager(registry, hexDataStore, cchappyStore, options.dataDir, {
    opggStore,
    ddragonMeta,
    getLastPatchCheckAt: () => lastPatchCheckAt,
    autoRefreshIntervalMin: AUTO_REFRESH_INTERVAL_MIN,
  });
  const summonerStatsStore = new SummonerStatsStore(options.dataDir);
  const savedAccountStore = new SavedAccountStore(options.dataDir);
  const siteStore = new SiteStore(options.dataDir);
  const layoutStore = new LayoutStore(options.dataDir);
  const hotkeyStore = new HotkeyStore(options.dataDir);
  // Load offlineMode config before initializing data stores so offlineMode skips startup remote fetches.
  await localDataManager.init();
  await Promise.all([
    registry.init(),
    hexDataStore.init(),
    summonerStatsStore.init(),
    savedAccountStore.init(),
    siteStore.init(),
    layoutStore.init(),
    hotkeyStore.init(),
  ]);
  const initialPatch = hexDataStore.getPatch() || registry.getWinRatePatch() || registry.getVersion();
  cchappyStore.setExpectedPatch(initialPatch);
  opggStore.setExpectedPatch(initialPatch);
  await ddragonMeta.init(registry.getVersion());

  const stateManager = new LiveStateManager(
    Boolean(options.rarityAutoDetectEnabled),
    Boolean(options.overlayVisible),
    Boolean(options.autoOcrEnabled),
    options.initialOcrStatus,
    hotkeyStore.getAll(),
    options.initialOverlayPosition,
  );

  const app = express();
  app.use(express.json({ limit: '16mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  let boundPort = basePort;

  const broadcast = (message: WsServerMessage): void => {
    const raw = JSON.stringify(message);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  };

  const unsubscribeState = stateManager.subscribe((state) => {
    broadcast({ type: 'state', state });
  });

  const unsubscribeUpdater = updater.subscribe((update) => {
    broadcast({ type: 'update', update });
  });

  const unsubscribeLocalData = localDataManager.subscribe((status) => {
    broadcast({ type: 'local_data', status });
  });

  const notifyDataRefresh = (): void => {
    const activePatch = hexDataStore.getPatch() || registry.getWinRatePatch() || registry.getVersion();
    cchappyStore.setExpectedPatch(activePatch);
    opggStore.setExpectedPatch(activePatch);
    const ddVer = registry.getVersion();
    if (ddVer && ddragonMeta.getItemsVersion() !== ddVer && !localDataManager.isOfflineMode()) {
      void ddragonMeta.refreshItems(ddVer).catch(() => undefined);
    }
    broadcast({
      type: 'champions_updated',
      version: ddVer,
      count: registry.getAll().length,
      hasWinRates: registry.hasWinRates(),
    });
    void localDataManager.broadcastStatus();
  };

  const unsubscribeRegistry = registry.onUpdated(() => {
    notifyDataRefresh();
  });

  const unsubscribeHexData = hexDataStore.onUpdated(() => {
    notifyDataRefresh();
  });

  const runAutoPatchCheck = async (): Promise<{ updated: boolean }> => {
    if (localDataManager.isOfflineMode()) return { updated: false };
    lastPatchCheckAt = Date.now();
    try {
      const [regRes, hexRes] = await Promise.all([
        registry.checkAndRefreshIfNewer(),
        hexDataStore.checkAndRefreshIfNewer(),
      ]);
      const updated = regRes.championsUpdated || regRes.winRatesUpdated || hexRes.updated;
      if (updated) {
        diagLogger.info('AutoPatch', '检测到新游戏版本/数据快照，已自动同步', {
          ddragonVersion: regRes.version,
          winRatePatch: regRes.winRatePatch,
          hexPatch: hexRes.patch,
        });
        notifyDataRefresh();
      } else {
        void localDataManager.broadcastStatus();
      }
      return { updated };
    } catch {
      return { updated: false };
    }
  };

  let autoPatchTimer: NodeJS.Timeout | null = null;
  if (!disableWatchers) {
    autoPatchTimer = setInterval(() => {
      void runAutoPatchCheck();
    }, AUTO_REFRESH_INTERVAL_MIN * 60 * 1000);
    autoPatchTimer.unref?.();
  }

  const unsubscribeSummoner = summonerStatsStore.subscribe((profile) => {
    broadcast({ type: 'summoner', profile });
    void refreshRecentBattleFallback();
  });

  // In-memory LRU image cache for CORS-clean Stats Card canvas rendering
  const imgProxyCache = new Map<string, { contentType: string; buf: Buffer }>();

  interface ScoutEntry {
    fetchedAt: number;
    puuid?: string;
    summonerName?: string;
    mmr: number;
    tierCn: string;
    winRate?: number;
    games?: number;
    kdaRatio?: number;
    avgScoreDecimal?: number;
    streakText?: string;
  }
  const playerScoutCache = new Map<string, ScoutEntry>();
  let latestRecentBattle: LiveBattlePayload = {
    mode: 'empty',
    phaseLabel: '等待进入对局或同步战绩',
    timestamp: Date.now(),
    allyTeam: null,
    enemyTeam: null,
  };
  let activeLiveBattle: LiveBattlePayload | null = null;
  let lastLcuSnap: LcuSnapshot | null = null;
  let lastLiveSnap: LiveClientSnapshot | null = null;
  let scoutingInFlight = false;

  const getCurrentLiveBattle = (): LiveBattlePayload => activeLiveBattle ?? latestRecentBattle;

  const refreshRecentBattleFallback = async (): Promise<void> => {
    const prof = summonerStatsStore.getProfile();
    const targetMatch =
      prof.recentMatches.find((m) => m.isHextechAram) ?? prof.recentMatches[0];
    if (!targetMatch) return;
    const det = await summonerStatsStore.getCachedMatchDetail(targetMatch.gameId);
    if (!det) return;
    latestRecentBattle = buildRecentLiveBattleFromDetail(det, prof);
    if (!activeLiveBattle) {
      broadcast({ type: 'live_battle', battle: latestRecentBattle });
    }
  };
  void refreshRecentBattleFallback();

  wss.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'state', state: stateManager.getState() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'sites', sites: siteStore.getAll() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'layouts', layouts: layoutStore.getAll() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'update', update: updater.getState() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'summoner', profile: summonerStatsStore.getProfile() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'live_battle', battle: getCurrentLiveBattle() } satisfies WsServerMessage));
    void localDataManager.getStatus().then((status) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'local_data', status } satisfies WsServerMessage));
      }
    });

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', ts: Date.now() } satisfies WsServerMessage));
        }
      } catch {
        // Ignore malformed client messages.
      }
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      app: 'HexWing',
      version: updater.getState().currentVersion,
      port: boundPort,
      champions: registry.getAll().length,
      ddragonVersion: registry.getVersion(),
      hasWinRates: registry.hasWinRates(),
    });
  });

  app.get('/api/state', (_req, res) => {
    res.json(stateManager.getState());
  });

  app.get('/api/champions', (_req, res) => {
    res.json(registry.getPayload());
  });

  app.get('/api/augments/meta', (_req, res) => {
    const map: Record<string, { name: string; rarity: AugmentRarity; iconUrl?: string }> = {};
    for (const a of hexDataStore.getAllAugmentMeta()) {
      map[String(a.id)] = {
        name: a.name,
        rarity: a.rarity,
        iconUrl: a.iconUrl ? `/api/ddragon-img?url=${encodeURIComponent(a.iconUrl)}` : undefined,
      };
    }
    res.json({ augments: map });
  });

  app.get('/api/heroes/:id/hexdata', (req, res) => {
    const id = Number(req.params.id);
    const champ = Number.isFinite(id) ? registry.getById(id) : undefined;
    if (!champ) {
      res.status(404).json({ error: 'Champion not found' });
      return;
    }
    const detail = hexDataStore.getHeroDetail(
      champ,
      registry.getVersion(),
      (itemId) => ddragonMeta.getItemMeta(itemId),
    );
    res.json({ detail, patch: hexDataStore.getPatch() });
  });

  app.get('/api/heroes/:id/modules', async (req, res) => {
    const id = Number(req.params.id);
    const champ = Number.isFinite(id) ? registry.getById(id) : undefined;
    if (!champ) {
      res.status(404).json({ error: 'Champion not found' });
      return;
    }
    const ddragonVersion = registry.getVersion();
    const aramhex = hexDataStore.getHeroDetail(
      champ,
      ddragonVersion,
      (itemId) => ddragonMeta.getItemMeta(itemId),
    );
    const [cchappy, opgg, championSpells] = await Promise.all([
      cchappyStore.getHeroData(champ),
      opggStore.getHeroData(champ),
      ddragonMeta.getChampionSpells(champ, ddragonVersion),
    ]);

    // Gather all referenced item IDs for compact rich tooltip metadata
    const referencedItemIds: Array<string | number> = [];
    if (aramhex) {
      for (const cb of aramhex.coreBuilds) for (const it of cb.items) referencedItemIds.push(it.id);
      for (const it of aramhex.topItems) referencedItemIds.push(it.id);
      for (const it of aramhex.boots ?? []) referencedItemIds.push(it.id);
      for (const it of aramhex.starterItems ?? []) referencedItemIds.push(it.id);
      for (const it of aramhex.fatedWeaponItems ?? []) referencedItemIds.push(it.id);
    }
    if (cchappy) {
      for (const g of cchappy.guides) {
        for (const it of g.startingItems) referencedItemIds.push(it.id);
        for (const it of g.coreItems) referencedItemIds.push(it.id);
        for (const it of g.optionalItems) referencedItemIds.push(it.id);
        for (const grp of g.itemGroups ?? []) {
          for (const it of grp.items) referencedItemIds.push(it.id);
          for (const it of grp.optionalItems) referencedItemIds.push(it.id);
        }
      }
    }
    if (opgg) {
      for (const st of opgg.starterItems) for (const iid of st.ids) referencedItemIds.push(iid);
      for (const bt of opgg.boots) referencedItemIds.push(bt.id);
      for (const cb of opgg.coreItems) for (const iid of cb.ids) referencedItemIds.push(iid);
      for (const li of opgg.lastItems) referencedItemIds.push(li.id);
    }

    const itemMeta = ddragonMeta.pickItemMetaMap(referencedItemIds);
    const playstyles = buildPlaystyleOptions(aramhex, cchappy, opgg, itemMeta, {
      preferDataFirst: true,
      includeOpggReference: true,
      championId: champ.id,
      ddragonVersion,
    });

    res.json({
      championId: champ.id,
      ddragonVersion,
      aramhex,
      cchappy,
      opgg,
      championSpells,
      itemMeta,
      playstyles,
    });
  });

  app.get('/api/layouts', (_req, res) => {
    res.json({ layouts: layoutStore.getAll() });
  });

  app.put('/api/layouts', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { layouts?: unknown };
      const layouts = await layoutStore.save((body.layouts ?? body) as Record<string, unknown>);
      broadcast({ type: 'layouts', layouts });
      res.json({ layouts });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/layouts/reset', async (_req, res) => {
    const layouts = await layoutStore.reset();
    broadcast({ type: 'layouts', layouts });
    res.json({ layouts });
  });

  app.post('/api/winrates/refresh', async (_req, res) => {
    try {
      const [, wrResult] = await Promise.all([
        registry.refreshChampions().catch(() => null),
        registry.refreshWinRates(),
        hexDataStore.refresh(),
      ]);
      await ddragonMeta.refreshItems(registry.getVersion()).catch(() => undefined);
      lastPatchCheckAt = Date.now();
      notifyDataRefresh();
      res.json({ ok: true, ...wrResult, payload: registry.getPayload() });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(502).json({ ok: false, error: message });
    }
  });

  app.post('/api/rarity', (req, res) => {
    const body = (req.body ?? {}) as {
      rarity?: AugmentRarity | null;
      source?: RaritySource;
      stage?: number;
    };
    const validRarity =
      body.rarity === 'prismatic' || body.rarity === 'gold' || body.rarity === 'silver'
        ? body.rarity
        : null;
    const validStage: AugmentStage | undefined =
      body.stage === 1 ||
      body.stage === 2 ||
      body.stage === 3 ||
      body.stage === 4 ||
      body.stage === 5 ||
      body.stage === 6
        ? body.stage
        : undefined;
    const source: RaritySource = body.source ?? 'manual';
    const state = stateManager.setRarity(validRarity, source, validStage);
    res.json({ state });
  });

  app.post('/api/rarity/auto-detect', (req, res) => {
    const body = (req.body ?? {}) as { enabled?: boolean };
    const enabled = Boolean(body.enabled);
    const state = stateManager.setRarityAutoDetectEnabled(enabled);
    options.onToggleAutoDetect?.(enabled);
    res.json({ state });
  });

  const runOcrScan = async (): Promise<LiveState> => {
    if (!options.onTriggerOcrScan) {
      return stateManager.setOcrError('当前在命令行模式下运行，请使用 HexWing 桌面客户端进行自动或快捷键海克斯识别');
    }
    if (stateManager.getState().ocrBusy) {
      return stateManager.getState();
    }
    stateManager.setOcrBusy(true);
    try {
      const scan = await options.onTriggerOcrScan();
      const champId = stateManager.getState().currentChampionId ?? 901;
      const champ = registry.getById(champId) ?? registry.getAll()[0];
      const aramhex = champ ? hexDataStore.getHeroDetail(champ, registry.getVersion()) : null;
      const cchappy = champ ? await cchappyStore.getHeroData(champ) : null;
      const allAugments = hexDataStore.getAllAugmentMeta();
      const { choices, inferredRarity, cardCount } = matchAugmentChoices(scan.lines, aramhex, cchappy, {
        minConfidence: 0.58,
        allAugments,
        windowRect: scan.windowRect,
      });

      stateManager.setLastOcrDebug({
        timestamp: Date.now(),
        mode: 'manual',
        passUsed: scan.passUsed ?? 'combined',
        windowSource: scan.windowSource ?? 'primary-screen',
        windowRect: scan.windowRect,
        rawLines: scan.lines.slice(0, 28),
        matchedCount: choices.length,
        cardCount,
      });

      diagLogger.info('OCRMatch', '手动识图匹配结果', {
        champId,
        allAugmentsCount: allAugments.length,
        meanLuma: scan.meanLuma,
        rawCount: scan.lines.length,
        cardCount,
        matched: choices.map((c) => ({ slot: c.slot, name: c.name, conf: c.confidence })),
      });

      if (choices.length === 0) {
        const previewTexts = scan.lines
          .map((l) => l.text)
          .filter(Boolean)
          .slice(0, 4)
          .join(' / ');
        const detail = previewTexts
          ? `（读到文字: ${previewTexts}；请确认游戏处于无边框模式且正显示三选一弹窗）`
          : '（未读取到文字；请确认游戏设为无边框模式，且海克斯三选一弹窗正显示在屏幕上）';
        return stateManager.setOcrError(`未匹配到海克斯卡片${detail}`);
      }
      return stateManager.setDetectedChoices(choices, inferredRarity, 'screen', cardCount);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return stateManager.setOcrError(message);
    }
  };

  let lastUnmatchedDebugAt = 0;

  const handleAutoOcrResult = async (scan: OcrScanInput): Promise<boolean> => {
    const cur = stateManager.getState();
    if (cur.phase !== 'InGame' || !cur.currentChampionId) {
      return false;
    }
    if (scan.lines.length === 0) {
      return false;
    }
    const champ = registry.getById(cur.currentChampionId);
    if (!champ) return false;
    const aramhex = hexDataStore.getHeroDetail(champ, registry.getVersion());
    const cchappy = await cchappyStore.getHeroData(champ);
    const allAugments = hexDataStore.getAllAugmentMeta();
    const { choices, inferredRarity, cardCount } = matchAugmentChoices(scan.lines, aramhex, cchappy, {
      minConfidence: 0.58,
      allAugments,
      windowRect: scan.windowRect,
    });

    const passesConfidenceGate =
      choices.length >= 2 &&
      (choices.length >= 3 || choices.some((c) => c.confidence >= 0.72));
    if (!passesConfidenceGate) {
      const now = Date.now();
      if (now - lastUnmatchedDebugAt >= 5000) {
        lastUnmatchedDebugAt = now;
        diagLogger.info('OCRMatch', '自动识图未过匹配门控', {
          champId: champ.id,
          allAugmentsCount: allAugments.length,
          meanLuma: scan.meanLuma,
          rawTexts: scan.lines.map((l) => l.text).slice(0, 12),
          partialMatched: choices.map((c) => ({ slot: c.slot, name: c.name, conf: c.confidence })),
        });
        stateManager.setLastOcrDebug({
          timestamp: now,
          mode: 'auto',
          passUsed: scan.passUsed ?? 'title-band',
          windowSource: scan.windowSource ?? 'game-window',
          windowRect: scan.windowRect,
          rawLines: scan.lines.slice(0, 28),
          matchedCount: choices.length,
          cardCount,
        });
      }
      return false;
    }

    diagLogger.info('OCRMatch', cardCount === 4 ? '自动识图命中海克斯四选一' : '自动识图命中海克斯三选一', {
      champId: champ.id,
      inferredRarity,
      cardCount,
      choices: choices.map((c) => ({
        slot: c.slot,
        name: c.name,
        conf: c.confidence,
        wr: c.winRate,
        rec: c.recommended,
      })),
    });

    stateManager.setLastOcrDebug({
      timestamp: Date.now(),
      mode: 'auto',
      passUsed: scan.passUsed ?? 'title-band',
      windowSource: scan.windowSource ?? 'game-window',
      windowRect: scan.windowRect,
      rawLines: scan.lines.slice(0, 28),
      matchedCount: choices.length,
      cardCount,
    });

    const prevKey = cur.detectedChoices
      .map((c) => `${c.slot}:${c.augmentId}`)
      .sort()
      .join(',');
    const nextKey = choices
      .map((c) => `${c.slot}:${c.augmentId}`)
      .sort()
      .join(',');
    if (prevKey && prevKey === nextKey && (cur.detectedCardCount ?? 3) === cardCount) return true;

    stateManager.setDetectedChoices(choices, inferredRarity, 'screen', cardCount);
    return true;
  };

  const cycleBuildGuide = async (step: 1 | -1 = 1): Promise<LiveState> => {
    const cur = stateManager.getState();
    if (!cur.currentChampionId) return cur;
    const champ = registry.getById(cur.currentChampionId);
    if (!champ) return cur;
    const ddragonVersion = registry.getVersion();
    const aramhex = hexDataStore.getHeroDetail(
      champ,
      ddragonVersion,
      (itemId) => ddragonMeta.getItemMeta(itemId),
    );
    const [cchappy, opgg] = await Promise.all([
      cchappyStore.getHeroData(champ),
      opggStore.getHeroData(champ),
    ]);
    const playstyles = buildPlaystyleOptions(aramhex, cchappy, opgg, undefined, {
      preferDataFirst: true,
      includeOpggReference: true,
      championId: champ.id,
      ddragonVersion,
    });
    if (playstyles.length <= 1) return cur;
    const currentIdx = resolveActivePlaystyleIndex(
      playstyles,
      cur.selectedGuideIndex,
      cur.pickedAugmentIds,
    );
    const nextIdx = cyclePlaystyleIndex(playstyles.length, currentIdx, step);
    return stateManager.setSelectedGuideIndex(nextIdx);
  };

  app.post('/api/ocr/scan', async (_req, res) => {
    const state = await runOcrScan();
    res.json({ state });
  });

  app.post('/api/ocr/auto-toggle', (req, res) => {
    const body = (req.body ?? {}) as { enabled?: boolean };
    const enabled = Boolean(body.enabled);
    const state = stateManager.setAutoOcrEnabled(enabled);
    options.onToggleAutoOcr?.(enabled);
    res.json({ state });
  });

  app.post('/api/ocr/check', async (_req, res) => {
    if (!options.onCheckOcrEnv) {
      res.json({
        state: stateManager.setOcrStatus({
          checking: false,
          error: '命令行模式不支持原生 OCR 检测，请使用桌面版 HexWing。',
        }),
      });
      return;
    }
    stateManager.setOcrStatus({ checking: true });
    const status = await options.onCheckOcrEnv();
    const state = stateManager.setOcrStatus(status);
    res.json({ state });
  });

  app.post('/api/ocr/install-pack', async (_req, res) => {
    if (!options.onInstallOcrPack) {
      res.json({
        started: false,
        message: '请在桌面版 HexWing 中点击一键安装，或用管理员 PowerShell 运行命令。',
        state: stateManager.getState(),
      });
      return;
    }
    stateManager.setOcrStatus({ installing: true });
    try {
      const result = await options.onInstallOcrPack();
      const state = stateManager.setOcrStatus({ installing: false });
      res.json({ ...result, state });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const state = stateManager.setOcrStatus({ installing: false });
      res.json({ started: false, message, state });
    }
  });

  app.post('/api/build-guide', async (req, res) => {
    const body = (req.body ?? {}) as { guideIndex?: number | null; step?: number };
    if (body.step === 1 || body.step === -1) {
      const state = await cycleBuildGuide(body.step);
      res.json({ state });
      return;
    }
    const idx =
      typeof body.guideIndex === 'number' && Number.isFinite(body.guideIndex)
        ? Math.max(0, Math.floor(body.guideIndex))
        : null;
    const state = stateManager.setSelectedGuideIndex(idx);
    res.json({ state });
  });

  app.get('/api/hotkeys', (_req, res) => {
    res.json({ hotkeys: hotkeyStore.getAll() });
  });

  app.post('/api/hotkeys', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Partial<HotkeyConfig>;
      const hotkeys = await hotkeyStore.save(body);
      const state = stateManager.setHotkeys(hotkeys);
      const warnings = options.onHotkeysChanged?.(hotkeys) ?? [];
      res.json({ hotkeys, state, warnings });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/hotkeys/reset', async (_req, res) => {
    const hotkeys = await hotkeyStore.reset();
    const state = stateManager.setHotkeys(hotkeys);
    const warnings = options.onHotkeysChanged?.(hotkeys) ?? [];
    res.json({ hotkeys, state, warnings });
  });

  app.post('/api/ocr/clear', (_req, res) => {
    const state = stateManager.clearDetectedChoices();
    res.json({ state });
  });

  app.post('/api/augments/pick', (req, res) => {
    const body = (req.body ?? {}) as { augmentId?: string };
    if (!body.augmentId) {
      res.status(400).json({ error: 'augmentId is required' });
      return;
    }
    const state = stateManager.addPickedAugment(body.augmentId);
    res.json({ state });
  });

  app.post('/api/overlay/toggle', (req, res) => {
    const body = (req.body ?? {}) as { visible?: boolean };
    const visible = Boolean(body.visible);
    const state = stateManager.setOverlayVisible(visible);
    options.onToggleOverlay?.(visible);
    res.json({ state });
  });

  app.post('/api/overlay/position', (req, res) => {
    const body = (req.body ?? {}) as { mode?: unknown; x?: unknown; y?: unknown };
    const mode =
      body.mode === 'left' || body.mode === 'custom' || body.mode === 'right'
        ? body.mode
        : 'right';
    const nextPos: OverlayPositionConfig =
      mode === 'custom' &&
      typeof body.x === 'number' &&
      Number.isFinite(body.x) &&
      typeof body.y === 'number' &&
      Number.isFinite(body.y)
        ? { mode: 'custom', x: Math.round(body.x), y: Math.round(body.y) }
        : { mode: mode === 'left' ? 'left' : 'right' };
    const normalized = options.onOverlayPositionChanged?.(nextPos) ?? nextPos;
    const state = stateManager.setOverlayPosition(normalized);
    res.json({ state, position: normalized });
  });

  app.get('/api/sites', (_req, res) => {
    res.json({ sites: siteStore.getAll() });
  });

  app.put('/api/sites', async (req, res) => {
    try {
      const sites = await siteStore.replaceAll((req.body as { sites: SiteConfig[] }).sites);
      broadcast({ type: 'sites', sites });
      res.json({ sites });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/sites', async (req, res) => {
    try {
      const sites = await siteStore.add(req.body as Partial<SiteConfig>);
      broadcast({ type: 'sites', sites });
      res.json({ sites });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.patch('/api/sites/:id', async (req, res) => {
    try {
      const sites = await siteStore.update(req.params.id, req.body as Partial<SiteConfig>);
      broadcast({ type: 'sites', sites });
      res.json({ sites });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/sites/:id', async (req, res) => {
    try {
      const sites = await siteStore.remove(req.params.id);
      broadcast({ type: 'sites', sites });
      res.json({ sites });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/sites/reset', async (_req, res) => {
    const sites = await siteStore.reset();
    broadcast({ type: 'sites', sites });
    res.json({ sites });
  });

  const buildDiagnosticLogExport = async (): Promise<{ filename: string; content: string }> => {
    const content = await diagLogger.buildExportText({
      liveState: stateManager.getState(),
      server: {
        port: boundPort,
        ddragonVersion: registry.getVersion(),
        championCount: registry.getAll().length,
        hasWinRates: registry.hasWinRates(),
        winRatePatch: registry.getWinRatePatch(),
        allAugmentsCount: hexDataStore.getAllAugmentMeta().length,
        hexDataPatch: hexDataStore.getPatch(),
      },
      update: updater.getState(),
    });
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    return { filename: `hexwing-diagnostic-${stamp}.log`, content };
  };

  app.get('/api/logs', (req, res) => {
    const limit = Number(req.query.limit) || 120;
    res.json({
      entries: diagLogger.getRecent(limit),
      logFilePath: diagLogger.getLogFilePath(),
      isDesktopExportSupported: Boolean(options.onSaveLogDialog),
    });
  });

  app.get('/api/logs/export', async (_req, res) => {
    const { filename, content } = await buildDiagnosticLogExport();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  });

  app.post('/api/logs/export-desktop', async (_req, res) => {
    const { filename, content } = await buildDiagnosticLogExport();
    if (!options.onSaveLogDialog) {
      res.json({
        saved: false,
        fallbackDownloadUrl: '/api/logs/export',
        filename,
      });
      return;
    }
    const result = await options.onSaveLogDialog(content, filename);
    res.json({ ...result, filename });
  });

  app.post('/api/logs/clear', async (_req, res) => {
    await diagLogger.clear();
    diagLogger.info('Logs', '用户手动清空了诊断日志');
    res.json({ ok: true });
  });

  app.post('/api/connection/refresh', (_req, res) => {
    diagLogger.info('Connection', '用户触发手动重连对局监听');
    lcuWatcher?.forceRefresh();
    liveClientWatcher?.forceRefresh();
    res.json({ ok: true, state: stateManager.getState() });
  });

  app.get('/api/local-data/status', async (_req, res) => {
    const status = await localDataManager.getStatus();
    res.json({ status });
  });

  app.post('/api/local-data/mode', async (req, res) => {
    const body = (req.body ?? {}) as { offlineMode?: boolean };
    const status = await localDataManager.setOfflineMode(Boolean(body.offlineMode));
    res.json({ status });
  });

  app.post('/api/local-data/sync', async (_req, res) => {
    const status = await localDataManager.startFullSync(() => {
      broadcast({
        type: 'champions_updated',
        version: registry.getVersion(),
        count: registry.getAll().length,
        hasWinRates: registry.hasWinRates(),
      });
    });
    res.json({ status });
  });

  app.post('/api/local-data/cancel', async (_req, res) => {
    localDataManager.cancelSync();
    const status = await localDataManager.getStatus();
    res.json({ status });
  });

  app.post('/api/local-data/open-dir', async (_req, res) => {
    const dataDir = localDataManager.getDataDir();
    if (!options.onOpenCacheDir) {
      res.json({ ok: false, cacheDir: dataDir, error: '仅桌面版支持直接打开本地文件夹' });
      return;
    }
    const ok = await options.onOpenCacheDir(dataDir);
    res.json({ ok: Boolean(ok), cacheDir: dataDir });
  });

  app.post('/api/champselect-overlay', (req, res) => {
    const body = (req.body ?? {}) as { enabled?: boolean };
    const enabled = Boolean(body.enabled);
    const state = stateManager.setChampSelectOverlayEnabled(enabled);
    options.onToggleChampSelectOverlay?.(enabled);
    res.json({ state });
  });

  const hydrateMatchDetails = async (
    matches: RawLcuMatch[],
    targetSummoner: RawLcuSummoner,
    probeLobbyRanked = true,
  ) => {
    const detailsMap = new Map<number, NonNullable<ReturnType<typeof buildMatchDetail>>>();
    if (!lcuWatcher || matches.length === 0) return detailsMap;

    const augLookup = new Map(
      hexDataStore.getAllAugmentMeta().map((a) => [
        String(a.id),
        {
          name: a.name,
          rarity: a.rarity,
          iconUrl: a.iconUrl ? `/api/ddragon-img?url=${encodeURIComponent(a.iconUrl)}` : undefined,
        },
      ]),
    );
    const rawByGameId = new Map<number, RawLcuMatch>();
    // Prioritize Hextech ARAM (queueId 2400 / mode KIWI) matches first; never waste lobby probes on non-Hextech games!
    const hexGameIds = matches
      .filter((m) => isHextechAramGame(m.queueId, m.gameMode))
      .map((m) => Number(m.gameId) || 0)
      .filter((id) => id > 0)
      .slice(0, 20);
    const otherGameIds = matches
      .filter((m) => !isHextechAramGame(m.queueId, m.gameMode))
      .map((m) => Number(m.gameId) || 0)
      .filter((id) => id > 0)
      .slice(0, Math.max(0, 20 - hexGameIds.length));
    const gameIds = [...hexGameIds, ...otherGameIds];

    // 1. Load cached details first, fetch missing ones in parallel (concurrency 3)
    const missingIds: number[] = [];
    for (const gid of gameIds) {
      const cached = await summonerStatsStore.getCachedMatchDetail(gid);
      if (cached) {
        detailsMap.set(gid, cached);
      } else {
        missingIds.push(gid);
      }
    }

    let cursor = 0;
    const fetchWorker = async () => {
      while (cursor < missingIds.length) {
        const gid = missingIds[cursor++];
        const raw = await lcuWatcher!.fetchMatchDetail(gid);
        if (raw) rawByGameId.set(gid, raw);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, missingIds.length) }, () => fetchWorker()));

    // 2. Optionally probe lobby players ONLY from the latest 5 Hextech ARAM matches for pure Hextech lobby MMR!
    const puuidMmrMap = new Map<string, { mmr: number; tierCn: string }>();
    if (probeLobbyRanked && hexGameIds.length > 0) {
      const puuidSet = new Set<string>();
      for (const gid of hexGameIds.slice(0, 5)) {
        const raw = rawByGameId.get(gid);
        if (raw?.participantIdentities) {
          for (const ident of raw.participantIdentities) {
            const p = ident.player?.puuid;
            if (p && p !== targetSummoner.puuid) puuidSet.add(p);
          }
        } else {
          const cached = detailsMap.get(gid);
          if (cached) {
            for (const t of cached.teams) {
              for (const part of t.participants) {
                if (part.puuid && part.puuid !== targetSummoner.puuid && !part.estimatedMmr) {
                  puuidSet.add(part.puuid);
                }
              }
            }
          }
        }
      }
      const selfHintMmr = summonerStatsStore.getProfile().mmrEstimate?.mmr ?? 1650;
      const puuids = Array.from(puuidSet).slice(0, 28);
      let pCursor = 0;
      const rankWorker = async () => {
        while (pCursor < puuids.length) {
          const puuid = puuids[pCursor++];
          const cachedScout = playerScoutCache.get(puuid);
          if (cachedScout && Date.now() - cachedScout.fetchedAt < 30 * 60 * 1000) {
            puuidMmrMap.set(puuid, { mmr: cachedScout.mmr, tierCn: cachedScout.tierCn });
            continue;
          }
          const [rRaw, briefMatches] = await Promise.all([
            lcuWatcher!.fetchRankedStatsByPuuid(puuid),
            lcuWatcher!.fetchRecentMatchesBriefByPuuid(puuid),
          ]);
          const parsed = parseRankedStats(rRaw);
          const est = estimatePlayerMmrFromHistoryAndRank(parsed, briefMatches, puuid, selfHintMmr);
          playerScoutCache.set(puuid, {
            fetchedAt: Date.now(),
            puuid,
            mmr: est.mmr,
            tierCn: est.tierCn,
            winRate: est.winRate,
            games: est.games,
            kdaRatio: est.kdaRatio,
            avgScoreDecimal: est.avgScoreDecimal,
            streakText: est.streakText,
          });
          puuidMmrMap.set(puuid, { mmr: est.mmr, tierCn: est.tierCn });
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, puuids.length) }, () => rankWorker()));
    }

    // 3. Build & cache newly fetched match details
    for (const [gid, raw] of rawByGameId.entries()) {
      const built = buildMatchDetail(raw, targetSummoner, augLookup, puuidMmrMap);
      if (built) {
        detailsMap.set(gid, built);
        void summonerStatsStore.saveMatchDetail(built);
      }
    }

    // Also patch cached details in-memory with newly probed lobby MMR if they lacked it
    if (puuidMmrMap.size > 0) {
      for (const gid of gameIds.slice(0, 6)) {
        const det = detailsMap.get(gid);
        if (!det || rawByGameId.has(gid)) continue;
        let touched = false;
        for (const team of det.teams) {
          let sum = 0;
          let cnt = 0;
          for (const part of team.participants) {
            if (!part.estimatedMmr && part.puuid && puuidMmrMap.has(part.puuid)) {
              const info = puuidMmrMap.get(part.puuid)!;
              part.estimatedMmr = info.mmr;
              part.rankTierCn = info.tierCn;
              touched = true;
            }
            if (typeof part.estimatedMmr === 'number' && part.estimatedMmr > 0) {
              sum += part.estimatedMmr;
              cnt += 1;
            }
          }
          if (cnt > 0) {
            team.avgMmr = Math.round(sum / cnt);
            team.rankedKnownCount = cnt;
          }
        }
        if (touched) {
          void summonerStatsStore.saveMatchDetail(det);
        }
      }
    }

    return detailsMap;
  };

  let summonerRefreshTimer: NodeJS.Timeout | null = null;
  let summonerFetching = false;
  const refreshSummonerStats = async (): Promise<void> => {
    if (!lcuWatcher || summonerFetching) return;
    summonerFetching = true;
    try {
      const fetched = await lcuWatcher.fetchSummonerAndMatches();
      if (fetched) {
        // Stage 1: Instant broadcast using already-cached match details (<50ms) so UI never waits!
        const cachedOnly = new Map<number, NonNullable<ReturnType<typeof buildMatchDetail>>>();
        const hexIds = fetched.matches
          .filter((m) => isHextechAramGame(m.queueId, m.gameMode))
          .map((m) => Number(m.gameId) || 0)
          .filter((id) => id > 0)
          .slice(0, 20);
        const otherIds = fetched.matches
          .filter((m) => !isHextechAramGame(m.queueId, m.gameMode))
          .map((m) => Number(m.gameId) || 0)
          .filter((id) => id > 0)
          .slice(0, Math.max(0, 20 - hexIds.length));
        const gameIds = [...hexIds, ...otherIds];
        let hasMissing = false;
        for (const gid of gameIds) {
          const c = await summonerStatsStore.getCachedMatchDetail(gid);
          if (c) cachedOnly.set(gid, c);
          else hasMissing = true;
        }
        const stage1Profile = await summonerStatsStore.updateFromLcu(
          fetched.summoner,
          fetched.matches,
          registry.getVersion(),
          fetched.ranked,
          cachedOnly,
        );
        void savedAccountStore.syncMetricsFromProfile(stage1Profile);
        // Stage 2: Gentle background hydration if any match details or lobby MMR are missing
        if (hasMissing || cachedOnly.size < gameIds.length) {
          const detailsMap = await hydrateMatchDetails(fetched.matches, fetched.summoner, true);
          const stage2Profile = await summonerStatsStore.updateFromLcu(
            fetched.summoner,
            fetched.matches,
            registry.getVersion(),
            fetched.ranked,
            detailsMap,
          );
          void savedAccountStore.syncMetricsFromProfile(stage2Profile);
        }
      }
    } finally {
      summonerFetching = false;
    }
  };

  app.get('/api/summoner', (_req, res) => {
    res.json({ profile: summonerStatsStore.getProfile() });
  });

  app.post('/api/summoner/refresh', async (_req, res) => {
    await refreshSummonerStats();
    res.json({ profile: summonerStatsStore.getProfile() });
  });

  app.get('/api/accounts', (_req, res) => {
    const currentRegion = lcuWatcher?.getCurrentRegion() ?? null;
    res.json({
      accounts: savedAccountStore.getAll(),
      currentRegion,
    });
  });

  app.post('/api/accounts', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Partial<SavedAccountItem>;
      const currentRegion = lcuWatcher?.getCurrentRegion();
      const accounts = await savedAccountStore.upsert({
        ...body,
        platformId: body.platformId || currentRegion?.platformId,
      });
      res.json({ accounts, currentRegion: currentRegion ?? null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.patch('/api/accounts/:id', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { platformId?: string; note?: string; label?: string };
      const accounts = await savedAccountStore.updateAccount(req.params.id, body);
      res.json({ accounts, currentRegion: lcuWatcher?.getCurrentRegion() ?? null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/accounts/:id', async (req, res) => {
    try {
      const accounts = await savedAccountStore.remove(req.params.id);
      res.json({ accounts, currentRegion: lcuWatcher?.getCurrentRegion() ?? null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/accounts/migrate', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { items?: Array<Partial<SavedAccountItem>> };
      const accounts = await savedAccountStore.migrateLegacy(body.items ?? []);
      res.json({ accounts, currentRegion: lcuWatcher?.getCurrentRegion() ?? null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/summoner/search', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const q = rawQ ? normalizeRiotIdQuery(rawQ) : '';
    const puuid = typeof req.query.puuid === 'string' ? req.query.puuid.trim() : '';
    const requestedPlatformId = normalizePlatformId(
      typeof req.query.platformId === 'string' ? req.query.platformId.trim() : undefined,
    );
    const requestedRegion = requestedPlatformId ? resolveRegionInfo(requestedPlatformId) : null;

    if (!q && !puuid) {
      res.status(400).json({ error: '请输入玩家名称#编号（例如 提莫#12345）' });
      return;
    }

    let lcuConnected = Boolean(lcuWatcher && stateManager.getState().lcuConnected);
    if (!lcuConnected && lcuWatcher) {
      lcuConnected = await lcuWatcher.tryQuickReconnect(1800);
    }
    const currentRegion = lcuWatcher?.getCurrentRegion() ?? null;

    // Cross-region protection: LCU can only live-query summoners on the currently logged-in shard.
    // Serve cached snapshot seamlessly when bound region differs from current client shard!
    if (
      requestedRegion &&
      currentRegion &&
      !isSameRegion(requestedRegion.platformId, currentRegion.platformId)
    ) {
      const cached = await summonerStatsStore.getCachedAccountProfile({
        puuid,
        query: q,
        platformId: requestedRegion.platformId,
        ddragonVersion: registry.getVersion(),
      });
      if (cached) {
        res.json({
          profile: {
            ...cached,
            source: 'cache',
            cacheNotice:
              cached.cacheNotice ||
              `该账号绑定在【${requestedRegion.regionName}】，当前客户端登录【${currentRegion.regionName}】· 已展示上次缓存战绩（切换客户端至【${requestedRegion.regionName}】后可实时刷新）`,
          },
          crossRegionCached: true,
        });
        return;
      }
      res.status(409).json({
        error: `该账号绑定在【${requestedRegion.regionName}】，但当前客户端登录的是【${currentRegion.regionName}】。客户端接口仅支持实时查询当前大区玩家，请切换客户端至【${requestedRegion.regionName}】后再查询（查询成功后将自动缓存，后续跨区也可随时回看）。`,
        regionMismatch: true,
        targetPlatformId: requestedRegion.platformId,
        targetRegionName: requestedRegion.regionName,
        currentRegionName: currentRegion.regionName,
      });
      return;
    }

    // Offline fallback: if LCU isn't connected, search local profile snapshots & cached 10-player matches!
    if (!lcuWatcher || !lcuConnected) {
      const cached = await summonerStatsStore.getCachedAccountProfile({
        puuid,
        query: q,
        platformId: requestedRegion?.platformId,
        ddragonVersion: registry.getVersion(),
      });
      if (cached) {
        res.json({
          profile: {
            ...cached,
            source: 'cache',
            cacheNotice:
              cached.cacheNotice ||
              '当前未检测到英雄联盟客户端，已为你展示本地缓存的海斗战绩快照',
          },
          offlineCached: true,
        });
        return;
      }
      const connHint = stateManager.getState().connectionHint;
      const regionDesc = requestedRegion ? `【${requestedRegion.regionName}】` : '';
      res.status(503).json({
        error: connHint
          ? `${connHint}；本地暂未缓存${regionDesc}「${q || puuid}」的历史战绩。请右键“以管理员身份运行”HexWing 后再查，或先绑定保存/前往网页端查看。`
          : `当前未检测到英雄联盟客户端，且本地暂未缓存${regionDesc}「${q || puuid}」的历史战绩。国服实时查分依赖本地客户端接口，请先启动客户端登录${regionDesc || '对应大区'}，或点下方按钮保存账号 / 前往网页端查分。`,
        offlineUncached: true,
        query: q,
        targetPlatformId: requestedRegion?.platformId,
        targetRegionName: requestedRegion?.regionName,
        connectionHint: connHint,
      });
      return;
    }

    try {
      let summoner = puuid
        ? await lcuWatcher.fetchSummonerByPuuid(puuid)
        : await lcuWatcher.lookupSummoner(q);
      if (!summoner && puuid && q) {
        summoner = await lcuWatcher.lookupSummoner(q);
      }
      if (!summoner) {
        const curName = currentRegion?.regionName;
        const regionHint = curName
          ? `未在当前登录大区【${curName}】找到召唤师「${q || puuid}」（请确认 名称#编号 拼写正确，或检查该账号是否属于其他大区）`
          : `未在本区找到召唤师「${q || puuid}」（请确认 名称#编号 拼写正确，含 # 后数字编号）`;
        res.status(404).json({ error: regionHint });
        return;
      }
      // Preserve caller's Riot ID hint if CN LCU returned empty gameName/displayName
      if (q && !summoner.gameName?.trim() && !summoner.displayName?.trim()) {
        const hIdx = q.indexOf('#');
        summoner = {
          ...summoner,
          gameName: hIdx > 0 ? q.slice(0, hIdx).trim() : q,
          tagLine: hIdx > 0 ? q.slice(hIdx + 1).trim() : summoner.tagLine,
          displayName: q,
        };
      }
      const fetched = await lcuWatcher.fetchMatchesAndRankedForSummoner(summoner);
      if (!fetched) {
        res.status(404).json({ error: '该玩家近期战绩不可见或暂未开放' });
        return;
      }
      if (!fetched.summoner.platformId && (requestedRegion?.platformId || currentRegion?.platformId)) {
        fetched.summoner.platformId = requestedRegion?.platformId || currentRegion?.platformId;
      }
      const detailsMap = await hydrateMatchDetails(fetched.matches, fetched.summoner, true);
      let profile = buildSummonerProfile(
        fetched.summoner,
        fetched.matches,
        registry.getVersion(),
        fetched.ranked,
      );
      const localSelf = summonerStatsStore.getProfile().summoner;
      profile.isSelf = Boolean(localSelf?.puuid && localSelf.puuid === summoner.puuid);
      if (detailsMap.size > 0) {
        profile = enrichProfileWithMatchDetails(profile, detailsMap);
      }
      await summonerStatsStore.saveAccountProfileSnapshot(profile);
      await savedAccountStore.syncMetricsFromProfile(profile);
      res.json({ profile, accounts: savedAccountStore.getAll() });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `查询玩家战绩失败: ${message}` });
    }
  });

  app.get('/api/matches/:gameId', async (req, res) => {
    const gameId = Number(req.params.gameId);
    if (!Number.isFinite(gameId) || gameId <= 0) {
      res.status(400).json({ error: '无效的对局 ID' });
      return;
    }

    const cached = await summonerStatsStore.getCachedMatchDetail(gameId);
    if (cached) {
      res.json({ detail: cached });
      return;
    }

    if (!lcuWatcher) {
      res.status(404).json({ error: '未连接英雄联盟客户端，无法拉取该对局的完整 10 人数据' });
      return;
    }

    const raw = await lcuWatcher.fetchMatchDetail(gameId);
    if (!raw) {
      res.status(404).json({ error: '客户端暂未返回该场对局详情（请确认英雄联盟客户端已打开）' });
      return;
    }

    const augLookup = new Map(
      hexDataStore.getAllAugmentMeta().map((a) => [
        String(a.id),
        {
          name: a.name,
          rarity: a.rarity,
          iconUrl: a.iconUrl ? `/api/ddragon-img?url=${encodeURIComponent(a.iconUrl)}` : undefined,
        },
      ]),
    );
    const localSummoner = summonerStatsStore.getProfile().summoner;
    const detail = buildMatchDetail(raw, localSummoner, augLookup);
    if (!detail) {
      res.status(404).json({ error: '对局详情数据解析为空' });
      return;
    }

    await summonerStatsStore.saveMatchDetail(detail);
    res.json({ detail });
  });

  // Build & broadcast real-time 10-player battle scouting board during ChampSelect / Loading / InGame
  let lastLiveBattleSig = '';
  const rebuildAndBroadcastLiveBattle = (): { pendingTargets: Array<{ key: string; puuid?: string; riotId?: string }> } => {
    const st = stateManager.getState();
    if (st.phase === 'Idle') {
      if (activeLiveBattle !== null) {
        activeLiveBattle = null;
        lastLiveBattleSig = '';
        broadcast({ type: 'live_battle', battle: latestRecentBattle });
      }
      return { pendingTargets: [] };
    }

    const prof = summonerStatsStore.getProfile();
    const selfMmr = prof.mmrEstimate?.mmr ?? 1650;
    const selfPuuid = prof.summoner?.puuid;
    const selfName = prof.summoner?.displayName || '我';

    const roster = lastLcuSnap?.rosterMembers ?? [];
    const livePlayers = lastLiveSnap?.connected ? (lastLiveSnap.livePlayers ?? []) : [];

    interface MergedSlot {
      teamId: 100 | 200;
      isSelf: boolean;
      puuid?: string;
      summonerId?: number;
      summonerName: string;
      riotId?: string;
      championId: number;
      spell1Id?: number;
      spell2Id?: number;
      liveLevel?: number;
      liveKills?: number;
      liveDeaths?: number;
      liveAssists?: number;
    }

    const merged: MergedSlot[] = [];
    const pendingTargets: Array<{ key: string; puuid?: string; riotId?: string }> = [];

    if (livePlayers.length > 0) {
      // Match port-2999 live players with LCU roster (by championId + team or self)
      const rosterByChamp = new Map<number, LcuRosterMember>();
      for (const r of roster) {
        if (r.championId > 0) rosterByChamp.set(r.championId, r);
      }
      for (const lp of livePlayers) {
        const matched = rosterByChamp.get(lp.championId);
        merged.push({
          teamId: lp.teamId,
          isSelf: lp.isSelf || Boolean(matched?.isLocal),
          puuid: matched?.puuid ?? (lp.isSelf ? selfPuuid : undefined),
          summonerId: matched?.summonerId,
          summonerName: lp.summonerName || matched?.summonerName || (lp.isSelf ? selfName : '召唤师'),
          riotId: lp.riotId,
          championId: lp.championId,
          spell1Id: matched?.spell1Id,
          spell2Id: matched?.spell2Id,
          liveLevel: lp.level,
          liveKills: lp.kills,
          liveDeaths: lp.deaths,
          liveAssists: lp.assists,
        });
      }
    } else if (roster.length > 0) {
      for (const r of roster) {
        merged.push({
          teamId: r.teamId,
          isSelf: r.isLocal,
          puuid: r.puuid ?? (r.isLocal ? selfPuuid : undefined),
          summonerId: r.summonerId,
          summonerName: r.summonerName || (r.isLocal ? selfName : '队友'),
          riotId: r.summonerName?.includes('#') ? r.summonerName : undefined,
          championId: r.championId,
          spell1Id: r.spell1Id,
          spell2Id: r.spell2Id,
        });
      }
    } else if (st.currentChampionId) {
      merged.push({
        teamId: 100,
        isSelf: true,
        puuid: selfPuuid,
        summonerName: selfName,
        championId: st.currentChampionId,
      });
    }

    const selfSlot = merged.find((m) => m.isSelf);
    const allyTeamId: 100 | 200 = selfSlot?.teamId ?? 100;
    const enemyTeamId: 100 | 200 = allyTeamId === 100 ? 200 : 100;

    const buildTeam = (tid: 100 | 200, isAlly: boolean): LiveBattleTeam | null => {
      const slots = merged.filter((m) => m.teamId === tid);
      if (slots.length === 0) return null;

      const players: LiveBattlePlayer[] = slots.map((slot, idx) => {
        const cacheKey = slot.puuid || (slot.riotId ? `riot:${slot.riotId.toLowerCase()}` : '');
        const scout = cacheKey ? playerScoutCache.get(cacheKey) : undefined;
        if (!slot.isSelf && !scout && (slot.puuid || slot.riotId)) {
          pendingTargets.push({ key: cacheKey, puuid: slot.puuid, riotId: slot.riotId });
        }

        const mmr = slot.isSelf ? selfMmr : (scout?.mmr ?? selfMmr);
        const tierCn = slot.isSelf
          ? (prof.mmrEstimate?.equivalentTier ?? mapMmrToTier(mmr).label)
          : (scout?.tierCn ?? mapMmrToTier(mmr).label);
        const selfHex = prof.hextech;
        const wr = slot.isSelf
          ? (selfHex && selfHex.games > 0 ? selfHex.winRate : undefined)
          : scout?.winRate;
        const games = slot.isSelf
          ? (selfHex && selfHex.games > 0 ? selfHex.games : undefined)
          : scout?.games;
        const avgScore = slot.isSelf
          ? (prof.performanceAverages?.avgPerformanceScoreDecimal ?? prof.mmrEstimate?.performanceScore100)
          : scout?.avgScoreDecimal;
        const kda = slot.isSelf ? (selfHex && selfHex.games > 0 ? selfHex.kdaRatio : undefined) : scout?.kdaRatio;
        const streak = slot.isSelf
          ? (selfHex && selfHex.streakCount >= 3
              ? `${selfHex.streakCount}${selfHex.streakType === 'win' ? '连胜' : '连败'}`
              : undefined)
          : scout?.streakText;

        return {
          slotIndex: idx,
          teamId: tid,
          isSelf: slot.isSelf,
          puuid: slot.puuid ?? scout?.puuid,
          summonerId: slot.summonerId,
          summonerName: scout?.summonerName || slot.summonerName,
          championId: slot.championId,
          spell1Id: slot.spell1Id,
          spell2Id: slot.spell2Id,
          estimatedMmr: mmr,
          tierCn,
          recentWinRate: wr,
          recentGames: games,
          avgScoreDecimal: avgScore,
          kdaRatio: kda,
          streakText: streak,
          liveLevel: slot.liveLevel,
          liveKills: slot.liveKills,
          liveDeaths: slot.liveDeaths,
          liveAssists: slot.liveAssists,
        };
      });

      const maxMmr = Math.max(...players.map((p) => p.estimatedMmr), 0);
      for (const p of players) {
        if (p.isSelf) {
          p.tagLabel = '我';
          p.tagTone = 'self';
        } else if (p.estimatedMmr === maxMmr && p.estimatedMmr >= selfMmr + 35) {
          p.tagLabel = isAlly ? '己方大腿' : '头号威胁';
          p.tagTone = 'ace';
        } else if (p.streakText?.includes('连胜') || (p.recentWinRate !== undefined && p.recentWinRate >= 0.6)) {
          p.tagLabel = p.streakText || '近期火热';
          p.tagTone = 'hot';
        } else if (p.streakText?.includes('连败') || (p.recentWinRate !== undefined && p.recentWinRate <= 0.42)) {
          p.tagLabel = isAlly ? '需多支援' : '突破口';
          p.tagTone = 'weak';
        }
      }

      const avgMmr = Math.round(players.reduce((s, p) => s + p.estimatedMmr, 0) / players.length);
      return {
        teamId: tid,
        isAllyTeam: isAlly,
        label: isAlly ? '己方' : '敌方',
        avgMmr,
        knownCount: players.length,
        winProbPct: 50,
        players,
      };
    };

    const allyTeam = buildTeam(allyTeamId, true);
    const enemyTeam = buildTeam(enemyTeamId, false);
    if (allyTeam && enemyTeam) {
      const diff = allyTeam.avgMmr - enemyTeam.avgMmr;
      const prob = Math.max(18, Math.min(82, Math.round(100 / (1 + Math.pow(10, -diff / 400)))));
      allyTeam.winProbPct = prob;
      enemyTeam.winProbPct = 100 - prob;
    }

    const phaseLabel =
      st.phase === 'ChampSelect'
        ? '选人阶段 · 实时己方海斗分'
        : livePlayers.length > 0
          ? '对局进行中 · 本局双方实时海斗分'
          : '对局加载中 · 本局双方实时海斗分';

    const payload: LiveBattlePayload = {
      mode: 'live',
      phaseLabel,
      timestamp: Date.now(),
      allyTeam,
      enemyTeam,
      mmrDiff: allyTeam && enemyTeam ? allyTeam.avgMmr - enemyTeam.avgMmr : undefined,
    };

    const sig = JSON.stringify({ ...payload, timestamp: 0 });
    activeLiveBattle = payload;
    if (sig !== lastLiveBattleSig) {
      lastLiveBattleSig = sig;
      broadcast({ type: 'live_battle', battle: payload });
    }
    return { pendingTargets };
  };

  const triggerLiveBattleScout = (): void => {
    const { pendingTargets } = rebuildAndBroadcastLiveBattle();
    if (!lcuWatcher || pendingTargets.length === 0 || scoutingInFlight) return;
    scoutingInFlight = true;
    const selfHintMmr = summonerStatsStore.getProfile().mmrEstimate?.mmr ?? 1650;

    void (async () => {
      try {
        let cursor = 0;
        const worker = async () => {
          while (cursor < pendingTargets.length) {
            const target = pendingTargets[cursor++];
            if (!target.key || playerScoutCache.has(target.key)) continue;
            let puuid = target.puuid;
            let resolvedName: string | undefined;
            if (!puuid && target.riotId) {
              const sum = await lcuWatcher!.lookupSummoner(target.riotId);
              if (sum?.puuid) {
                puuid = sum.puuid;
                const gn = sum.gameName?.trim();
                const tl = sum.tagLine?.trim();
                resolvedName = gn ? (tl ? `${gn}#${tl}` : gn) : sum.displayName;
              }
            } else if (puuid) {
              const sum = await lcuWatcher!.fetchSummonerByPuuid(puuid);
              if (sum) {
                const gn = sum.gameName?.trim();
                const tl = sum.tagLine?.trim();
                resolvedName = gn ? (tl ? `${gn}#${tl}` : gn) : sum.displayName;
              }
            }
            if (!puuid) {
              playerScoutCache.set(target.key, {
                fetchedAt: Date.now(),
                mmr: selfHintMmr,
                tierCn: mapMmrToTier(selfHintMmr).label,
              });
              continue;
            }
            const [rRaw, brief] = await Promise.all([
              lcuWatcher!.fetchRankedStatsByPuuid(puuid),
              lcuWatcher!.fetchRecentMatchesBriefByPuuid(puuid),
            ]);
            const parsed = parseRankedStats(rRaw);
            const est = estimatePlayerMmrFromHistoryAndRank(parsed, brief, puuid, selfHintMmr);
            const entry: ScoutEntry = {
              fetchedAt: Date.now(),
              puuid,
              summonerName: resolvedName,
              mmr: est.mmr,
              tierCn: est.tierCn,
              winRate: est.winRate,
              games: est.games,
              kdaRatio: est.kdaRatio,
              avgScoreDecimal: est.avgScoreDecimal,
              streakText: est.streakText,
            };
            playerScoutCache.set(target.key, entry);
            playerScoutCache.set(puuid, entry);
          }
        };
        await Promise.all(Array.from({ length: Math.min(3, pendingTargets.length) }, () => worker()));
      } finally {
        scoutingInFlight = false;
        rebuildAndBroadcastLiveBattle();
      }
    })();
  };

  app.get('/api/live-battle', (_req, res) => {
    res.json({ battle: getCurrentLiveBattle() });
  });

  app.post('/api/clipboard/image', (req, res) => {
    const body = (req.body ?? {}) as { dataUrl?: string };
    if (!body.dataUrl || !body.dataUrl.startsWith('data:image/')) {
      res.status(400).json({ ok: false, error: '无效的图片数据' });
      return;
    }
    const ok = Boolean(options.onCopyImageDataUrl?.(body.dataUrl));
    res.json({ ok });
  });

  app.get('/api/ddragon-img', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (
      !rawUrl.startsWith('https://ddragon.leagueoflegends.com/') &&
      !rawUrl.startsWith('https://raw.communitydragon.org/')
    ) {
      res.status(400).send('Forbidden image origin');
      return;
    }
    const hit = imgProxyCache.get(rawUrl);
    if (hit) {
      res.setHeader('Content-Type', hit.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(hit.buf);
      return;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const up = await fetch(rawUrl, { signal: ctrl.signal });
      clearTimeout(timer);
      if (up.ok) {
        const contentType = up.headers.get('content-type') || 'image/png';
        const buf = Buffer.from(await up.arrayBuffer());
        if (imgProxyCache.size >= 320) {
          const firstKey = imgProxyCache.keys().next().value;
          if (firstKey) imgProxyCache.delete(firstKey);
        }
        imgProxyCache.set(rawUrl, { contentType, buf });
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(buf);
        return;
      }
    } catch {
      // Fall through to local LCU game asset proxy below.
    }

    // Fallback: serve CommunityDragon augment icons directly from local LoL client (fast & reliable in CN!)
    if (rawUrl.startsWith('https://raw.communitydragon.org/') && lcuWatcher) {
      const lcuPath = hexDataStore.findLcuAssetPathForCdragonUrl(rawUrl);
      if (lcuPath) {
        const asset = await lcuWatcher.fetchGameDataAsset(lcuPath);
        if (asset) {
          if (imgProxyCache.size >= 320) {
            const firstKey = imgProxyCache.keys().next().value;
            if (firstKey) imgProxyCache.delete(firstKey);
          }
          imgProxyCache.set(rawUrl, asset);
          res.setHeader('Content-Type', asset.contentType);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.send(asset.buf);
          return;
        }
      }
    }
    res.status(502).send('Upstream image error');
  });

  app.get('/api/network', async (_req, res) => {
    const info = await getNetworkInfo(boundPort);
    res.json(info);
  });

  app.get('/api/update', (_req, res) => {
    res.json({ update: updater.getState() });
  });

  app.post('/api/update/check', async (_req, res) => {
    const update = await updater.checkForUpdates();
    res.json({ update });
  });

  app.post('/api/update/download', async (_req, res) => {
    const update = await updater.downloadUpdate();
    res.json({ update });
  });

  app.post('/api/update/install', async (_req, res) => {
    try {
      res.json({ ok: true });
      setTimeout(() => {
        void updater.quitAndInstall().catch(() => undefined);
      }, 120);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  const webDistDir = options.webDistDir || path.resolve(process.cwd(), 'dist', 'web');
  const indexHtmlPath = path.join(webDistDir, 'index.html');
  if (existsSync(indexHtmlPath)) {
    app.use(express.static(webDistDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.get('/', (_req, res) => {
      res.status(200).send(
        'HexWing API is running. In development, open Vite at http://localhost:5173 or run "npm run build".',
      );
    });
  }

  let lcuWatcher: LcuWatcher | null = null;
  let liveClientWatcher: LiveClientWatcher | null = null;

  let lastLcuConnected = false;
  let lastLcuPhase: string | null = null;

  if (!disableWatchers) {
    lcuWatcher = new LcuWatcher();
    liveClientWatcher = new LiveClientWatcher(registry);
    lcuWatcher.on('update', (snap) => {
      lastLcuSnap = snap;
      stateManager.updateLcu(snap);
      triggerLiveBattleScout();
      const justConnected = snap.connected && !lastLcuConnected;
      const justFinishedGame =
        snap.connected &&
        (lastLcuPhase === 'InProgress' || lastLcuPhase === 'WaitingForStats') &&
        snap.gameflowPhase !== 'InProgress';
      lastLcuConnected = snap.connected;
      lastLcuPhase = snap.gameflowPhase;
      if (justConnected || justFinishedGame) {
        if (summonerRefreshTimer) clearTimeout(summonerRefreshTimer);
        summonerRefreshTimer = setTimeout(() => {
          summonerRefreshTimer = null;
          void refreshSummonerStats();
        }, justFinishedGame ? 3200 : 1200);
      }
    });
    liveClientWatcher.on('update', (snap) => {
      lastLiveSnap = snap;
      lcuWatcher?.setPaused(snap.connected && snap.currentChampionId !== null);
      stateManager.updateLiveClient(snap);
      triggerLiveBattleScout();
    });
    lcuWatcher.start();
    liveClientWatcher.start();
  }

  boundPort = await listenWithPortRetry(server, host, basePort);
  const net = await getNetworkInfo(boundPort);
  const localUrl = `http://127.0.0.1:${boundPort}`;

  if (printQr) {
    console.log('');
    console.log('====================================================');
    console.log('  HexWing 海克斯僚机 已启动');
    console.log('====================================================');
    console.log(`  电脑访问:   ${localUrl}`);
    console.log(`  手机扫码/访问: ${net.primaryUrl}`);
    if (net.allUrls.length > 2) {
      console.log(`  其他网卡:   ${net.allUrls.slice(1, -1).join(', ')}`);
    }
    console.log(`  英雄数据:   ${registry.getVersion()} (${registry.getAll().length} 位英雄)`);
    console.log(
      `  胜率数据:   ${registry.hasWinRates() ? `aramhex-data (${registry.getWinRatePatch()})` : '暂未加载'}`,
    );
    console.log('----------------------------------------------------');
    console.log('  手机连接同一 Wi-Fi，用浏览器或微信/相机扫一扫即可:');
    printTerminalQr(net.primaryUrl);
    console.log('====================================================');
    console.log('');
  }

  const close = async (): Promise<void> => {
    if (autoPatchTimer) {
      clearInterval(autoPatchTimer);
      autoPatchTimer = null;
    }
    if (summonerRefreshTimer) {
      clearTimeout(summonerRefreshTimer);
      summonerRefreshTimer = null;
    }
    unsubscribeState();
    unsubscribeUpdater();
    unsubscribeLocalData();
    unsubscribeSummoner();
    unsubscribeRegistry();
    unsubscribeHexData();
    lcuWatcher?.stop();
    liveClientWatcher?.stop();
    for (const client of wss.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return {
    port: boundPort,
    localUrl,
    primaryLanUrl: net.primaryUrl,
    getPhase: () => stateManager.getState().phase,
    getState: () => stateManager.getState(),
    setRarity: (rarity, source) => {
      stateManager.setRarity(rarity, source);
    },
    setRarityAutoDetectEnabled: (enabled) => {
      stateManager.setRarityAutoDetectEnabled(enabled);
    },
    setAutoOcrEnabled: (enabled) => {
      stateManager.setAutoOcrEnabled(enabled);
    },
    setOcrStatus: (patch) => {
      stateManager.setOcrStatus(patch);
    },
    setOverlayVisible: (visible) => {
      stateManager.setOverlayVisible(visible);
    },
    setChampSelectOverlayEnabled: (enabled) => {
      stateManager.setChampSelectOverlayEnabled(enabled);
    },
    setOverlayPosition: (pos) => {
      stateManager.setOverlayPosition(pos);
    },
    handleAutoOcrResult: (result) => handleAutoOcrResult(result),
    handleAutoOcrClosed: () => {
      stateManager.clearAutoDetectedChoices();
    },
    cycleBuildGuide: (step = 1) => cycleBuildGuide(step),
    triggerOcrScan: () => runOcrScan(),
    getChampSelectSpellReminder: async (state) => {
      if (state.phase !== 'ChampSelect' || !state.currentChampionId) return null;
      if (!state.equippedSpellIds || state.equippedSpellIds.length === 0) return null;
      const champ = registry.getById(state.currentChampionId);
      if (!champ) return null;
      const aramhex = hexDataStore.getHeroDetail(champ, registry.getVersion());
      const cchappy = await cchappyStore.getHeroData(champ);
      return evaluateSummonerSpellReminder({
        phase: state.phase,
        equippedSpellIds: state.equippedSpellIds,
        cchappy,
        aramhex,
        ddragonVersion: registry.getVersion(),
      });
    },
    buildDiagnosticLogExport,
    subscribeState: (listener) => stateManager.subscribe(listener),
    close,
  };
}

export const startHexLinkServer = startHexWingServer;

const isCliEntry =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCliEntry) {
  startHexWingServer()
    .then((handle) => {
      const shutdown = () => {
        void handle.close().finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[HexWing] 启动失败:', err);
      process.exit(1);
    });
}
