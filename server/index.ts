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
import type {
  AugmentRarity,
  AugmentStage,
  GamePhase,
  HotkeyConfig,
  LiveState,
  OcrEnvStatus,
  OverlayPositionConfig,
  RaritySource,
  SiteConfig,
  WsServerMessage,
} from '../shared/types.js';
import { matchAugmentChoices, type OcrTextLine } from './augmentMatcher.js';
import { ChampionRegistry } from './champions.js';
import { CCHappyStore } from './cchappy.js';
import { HexDataStore } from './hexData.js';
import { HotkeyStore } from './hotkeys.js';
import { LayoutStore } from './layouts.js';
import { LocalDataManager } from './localData.js';
import { diagLogger } from './logger.js';
import { LiveClientWatcher } from './lol/liveClient.js';
import { LcuWatcher } from './lol/lcu.js';
import { getNetworkInfo, printTerminalQr } from './network.js';
import { SiteStore } from './sites.js';
import { LiveStateManager } from './state.js';
import {
  buildMatchDetail,
  buildSummonerProfile,
  enrichProfileWithMatchDetails,
  estimatePlayerMmrFromRanked,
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
      return candidatePort;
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
  const localDataManager = new LocalDataManager(registry, hexDataStore, cchappyStore, options.dataDir);
  const summonerStatsStore = new SummonerStatsStore(options.dataDir);
  const siteStore = new SiteStore(options.dataDir);
  const layoutStore = new LayoutStore(options.dataDir);
  const hotkeyStore = new HotkeyStore(options.dataDir);
  // Load offlineMode config before initializing data stores so offlineMode skips startup remote fetches.
  await localDataManager.init();
  await Promise.all([
    registry.init(),
    hexDataStore.init(),
    summonerStatsStore.init(),
    siteStore.init(),
    layoutStore.init(),
    hotkeyStore.init(),
  ]);

  const stateManager = new LiveStateManager(
    Boolean(options.rarityAutoDetectEnabled),
    Boolean(options.overlayVisible),
    Boolean(options.autoOcrEnabled),
    options.initialOcrStatus,
    hotkeyStore.getAll(),
    options.initialOverlayPosition,
  );

  const app = express();
  app.use(express.json({ limit: '1mb' }));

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

  const unsubscribeSummoner = summonerStatsStore.subscribe((profile) => {
    broadcast({ type: 'summoner', profile });
  });

  wss.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'state', state: stateManager.getState() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'sites', sites: siteStore.getAll() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'layouts', layouts: layoutStore.getAll() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'update', update: updater.getState() } satisfies WsServerMessage));
    socket.send(JSON.stringify({ type: 'summoner', profile: summonerStatsStore.getProfile() } satisfies WsServerMessage));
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

  app.get('/api/heroes/:id/hexdata', (req, res) => {
    const id = Number(req.params.id);
    const champ = Number.isFinite(id) ? registry.getById(id) : undefined;
    if (!champ) {
      res.status(404).json({ error: 'Champion not found' });
      return;
    }
    const detail = hexDataStore.getHeroDetail(champ, registry.getVersion());
    res.json({ detail, patch: hexDataStore.getPatch() });
  });

  app.get('/api/heroes/:id/modules', async (req, res) => {
    const id = Number(req.params.id);
    const champ = Number.isFinite(id) ? registry.getById(id) : undefined;
    if (!champ) {
      res.status(404).json({ error: 'Champion not found' });
      return;
    }
    const aramhex = hexDataStore.getHeroDetail(champ, registry.getVersion());
    const cchappy = await cchappyStore.getHeroData(champ);
    res.json({
      championId: champ.id,
      aramhex,
      cchappy,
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
      const [result] = await Promise.all([registry.refreshWinRates(), hexDataStore.refresh()]);
      broadcast({
        type: 'champions_updated',
        version: registry.getVersion(),
        count: registry.getAll().length,
        hasWinRates: registry.hasWinRates(),
      });
      res.json({ ok: true, ...result, payload: registry.getPayload() });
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
      return stateManager.setOcrError('当前在命令行模式下运行，请使用桌面版自动识别 / 按 Alt+Q 识别或点击“模拟识别三选一”');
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
    if (cur.phase !== 'InGame' || cur.simulationActive || !cur.currentChampionId) {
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
    const aramhex = hexDataStore.getHeroDetail(champ, registry.getVersion());
    const cchappy = await cchappyStore.getHeroData(champ);
    const playstyles = buildPlaystyleOptions(aramhex, cchappy);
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

  app.post('/api/ocr/simulate', async (req, res) => {
    const body = (req.body ?? {}) as { rarity?: AugmentRarity; count?: 3 | 4 };
    const cardCount: 3 | 4 = body.count === 4 ? 4 : 3;
    const currentId = stateManager.getState().currentChampionId ?? 901;
    const champ = registry.getById(currentId) ?? registry.getAll()[0];
    if (!champ) {
      res.status(400).json({ error: 'No champion available' });
      return;
    }
    if (!stateManager.getState().currentChampionId) {
      stateManager.setSimulation({ enabled: true, phase: 'InGame', championId: champ.id });
    }
    const aramhex = hexDataStore.getHeroDetail(champ, registry.getVersion());
    const cchappy = await cchappyStore.getHeroData(champ);
    const rarities: AugmentRarity[] = ['prismatic', 'gold', 'silver'];
    const targetRarity =
      body.rarity && rarities.includes(body.rarity)
        ? body.rarity
        : rarities[Math.floor(Math.random() * rarities.length)];
    const pool = [...(aramhex?.augments[targetRarity] ?? [])];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const sample = pool.slice(0, cardCount);
    const cx3 = [0.25, 0.5, 0.75];
    const cx4 = [0.21, 0.4, 0.6, 0.79];
    const lines: OcrTextLine[] = sample.map((a, idx) => ({
      text: a.name,
      cx: (cardCount === 4 ? cx4 : cx3)[idx] ?? 0.5,
    }));
    const { choices, inferredRarity, cardCount: matchedCount } = matchAugmentChoices(
      lines,
      aramhex,
      cchappy,
    );
    const state = stateManager.setDetectedChoices(
      choices,
      inferredRarity ?? targetRarity,
      'simulator',
      matchedCount,
    );
    res.json({ state });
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
      hexDataStore.getAllAugmentMeta().map((a) => [String(a.id), { name: a.name, rarity: a.rarity }]),
    );
    const rawByGameId = new Map<number, RawLcuMatch>();
    const gameIds = matches
      .map((m) => Number(m.gameId) || 0)
      .filter((id) => id > 0)
      .slice(0, 20);

    // 1. Load cached details first, fetch missing ones in parallel (concurrency 5)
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
    await Promise.all(Array.from({ length: Math.min(5, missingIds.length) }, () => fetchWorker()));

    // 2. Optionally probe ranked tiers of lobby players from the latest 6 matches for real lobby MMR!
    const puuidMmrMap = new Map<string, { mmr: number; tierCn: string }>();
    if (probeLobbyRanked) {
      const puuidSet = new Set<string>();
      for (const gid of gameIds.slice(0, 6)) {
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
      const puuids = Array.from(puuidSet).slice(0, 36);
      let pCursor = 0;
      const rankWorker = async () => {
        while (pCursor < puuids.length) {
          const puuid = puuids[pCursor++];
          const rRaw = await lcuWatcher!.fetchRankedStatsByPuuid(puuid);
          const parsed = parseRankedStats(rRaw);
          const est = estimatePlayerMmrFromRanked(parsed);
          if (est) puuidMmrMap.set(puuid, est);
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, puuids.length) }, () => rankWorker()));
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
        const detailsMap = await hydrateMatchDetails(fetched.matches, fetched.summoner, true);
        await summonerStatsStore.updateFromLcu(
          fetched.summoner,
          fetched.matches,
          registry.getVersion(),
          fetched.ranked,
          detailsMap,
        );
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

  app.get('/api/summoner/search', async (req, res) => {
    if (!lcuWatcher) {
      res.status(503).json({ error: '未连接英雄联盟客户端，无法查询其他玩家战绩' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const puuid = typeof req.query.puuid === 'string' ? req.query.puuid.trim() : '';
    if (!q && !puuid) {
      res.status(400).json({ error: '请输入玩家名称#Tag（例如 召唤师示例#12345）' });
      return;
    }
    try {
      const summoner = puuid
        ? await lcuWatcher.fetchSummonerByPuuid(puuid)
        : await lcuWatcher.lookupSummoner(q);
      if (!summoner) {
        res.status(404).json({ error: `未在本区找到召唤师「${q || puuid}」` });
        return;
      }
      const fetched = await lcuWatcher.fetchMatchesAndRankedForSummoner(summoner);
      if (!fetched) {
        res.status(404).json({ error: '该玩家近期战绩不可见或暂未开放' });
        return;
      }
      const detailsMap = await hydrateMatchDetails(fetched.matches, fetched.summoner, true);
      let profile = buildSummonerProfile(
        fetched.summoner,
        fetched.matches,
        registry.getVersion(),
        fetched.ranked,
      );
      profile.isSelf = Boolean(
        summonerStatsStore.getProfile().summoner?.puuid &&
          summonerStatsStore.getProfile().summoner?.puuid === summoner.puuid,
      );
      if (detailsMap.size > 0) {
        profile = enrichProfileWithMatchDetails(profile, detailsMap);
      }
      res.json({ profile });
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
      hexDataStore.getAllAugmentMeta().map((a) => [String(a.id), { name: a.name, rarity: a.rarity }]),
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

  app.post('/api/simulate', (req, res) => {
    const body = (req.body ?? {}) as {
      enabled?: boolean;
      phase?: 'ChampSelect' | 'InGame';
      championId?: number | null;
      benchChampionIds?: number[];
      allyChampionIds?: number[];
      enemyChampionIds?: number[];
    };

    if (body.enabled === false) {
      const state = stateManager.clearSimulation();
      res.json({ state });
      return;
    }

    const fallbackChamp = registry.getById(901) ?? registry.getAll()[0];
    const state = stateManager.setSimulation({
      enabled: true,
      phase: body.phase === 'InGame' ? 'InGame' : 'ChampSelect',
      championId: body.championId ?? fallbackChamp?.id ?? null,
      benchChampionIds: Array.isArray(body.benchChampionIds) ? body.benchChampionIds : undefined,
      allyChampionIds: Array.isArray(body.allyChampionIds) ? body.allyChampionIds : undefined,
      enemyChampionIds: Array.isArray(body.enemyChampionIds) ? body.enemyChampionIds : undefined,
    });
    res.json({ state });
  });

  app.post('/api/simulate/random', (_req, res) => {
    const pool = [...registry.getAll()];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const picked = pool[0];
    const bench = pool.slice(1, 7).map((c) => c.id);
    const allies = pool.slice(7, 11).map((c) => c.id);
    const state = stateManager.setSimulation({
      enabled: true,
      phase: 'ChampSelect',
      championId: picked?.id ?? null,
      benchChampionIds: bench,
      allyChampionIds: allies,
      enemyChampionIds: [],
    });
    res.json({ state });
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
      stateManager.updateLcu(snap);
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
      lcuWatcher?.setPaused(snap.connected && snap.currentChampionId !== null);
      stateManager.updateLiveClient(snap);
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
    if (summonerRefreshTimer) {
      clearTimeout(summonerRefreshTimer);
      summonerRefreshTimer = null;
    }
    unsubscribeState();
    unsubscribeUpdater();
    unsubscribeLocalData();
    unsubscribeSummoner();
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
