import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AugmentRarity,
  AugmentStage,
  CanvasLayouts,
  ChampionInfo,
  ChampionsPayload,
  HeroHexDetail,
  HeroModulesPayload,
  HotkeyConfig,
  LiveState,
  LocalDataStatus,
  NetworkInfo,
  OverlayPositionConfig,
  RaritySource,
  SiteConfig,
  SummonerProfilePayload,
  UpdateState,
  WsServerMessage,
} from '../../../shared/types';

const DEFAULT_LAYOUTS: CanvasLayouts = {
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

const INITIAL_STATE: LiveState = {
  phase: 'Idle',
  source: 'none',
  lcuConnected: false,
  liveClientConnected: false,
  simulationActive: false,
  currentChampionId: null,
  playerLevel: null,
  playerTakedowns: null,
  benchChampionIds: [],
  allyChampionIds: [],
  enemyChampionIds: [],
  queueId: null,
  activeRarity: null,
  raritySource: 'none',
  currentStage: 1,
  stageRarities: {},
  rarityAutoDetectEnabled: false,
  detectedChoices: [],
  detectedCardCount: 3,
  detectedAt: null,
  ocrBusy: false,
  ocrError: null,
  lastOcrDebug: null,
  pickedAugmentIds: [],
  selectedGuideIndex: null,
  autoOcrEnabled: false,
  ocrStatus: {
    ready: false,
    checking: false,
    installing: false,
    platform: 'unknown',
    availableLanguages: [],
    installCommand: 'Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"',
  },
  hotkeys: {
    scanAugments: 'Alt+Q',
    cycleBuild: 'Alt+E',
    toggleOverlay: 'Alt+H',
  },
  overlayVisible: true,
  equippedSpellIds: [],
  overlayPosition: { mode: 'right' },
  updatedAt: 0,
};

const SELECTED_SITE_KEY = 'hexwing.selectedSiteId';

const INITIAL_UPDATE: UpdateState = {
  status: 'idle',
  currentVersion: '1.0.0',
  releaseUrl: 'https://github.com/WendelYu/HexWing/releases',
  isDesktopApp: false,
  canAutoInstall: false,
};

export function useHexLink() {
  const [state, setState] = useState<LiveState>(INITIAL_STATE);
  const [sites, setSites] = useState<SiteConfig[]>([]);
  const [champions, setChampions] = useState<ChampionInfo[]>([]);
  const [championVersion, setChampionVersion] = useState<string>('');
  const [hasWinRates, setHasWinRates] = useState(false);
  const [winRatePatch, setWinRatePatch] = useState<string | undefined>(undefined);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [update, setUpdate] = useState<UpdateState>(INITIAL_UPDATE);
  const [localData, setLocalData] = useState<LocalDataStatus | null>(null);
  const [summonerProfile, setSummonerProfile] = useState<SummonerProfilePayload | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [hexDetails, setHexDetails] = useState<Record<number, HeroHexDetail | null>>({});
  const [heroModules, setHeroModules] = useState<Record<number, HeroModulesPayload>>({});
  const [layouts, setLayouts] = useState<CanvasLayouts>(DEFAULT_LAYOUTS);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(() => {
    try {
      return localStorage.getItem(SELECTED_SITE_KEY) || '';
    } catch {
      return '';
    }
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const backoffRef = useRef(800);

  const fetchInitialData = useCallback(async () => {
    try {
      const [stateRes, champsRes, sitesRes, netRes, updateRes, layoutsRes, localRes, summonerRes] =
        await Promise.all([
          fetch('/api/state'),
          fetch('/api/champions'),
          fetch('/api/sites'),
          fetch('/api/network'),
          fetch('/api/update'),
          fetch('/api/layouts'),
          fetch('/api/local-data/status'),
          fetch('/api/summoner'),
        ]);

      if (stateRes.ok) {
        setState((await stateRes.json()) as LiveState);
      }
      if (champsRes.ok) {
        const data = (await champsRes.json()) as ChampionsPayload;
        setChampions(data.champions);
        setChampionVersion(data.version);
        setHasWinRates(data.hasWinRates);
        setWinRatePatch(data.winRatePatch);
      }
      if (sitesRes.ok) {
        const data = (await sitesRes.json()) as { sites: SiteConfig[] };
        setSites(data.sites);
      }
      if (netRes.ok) {
        setNetwork((await netRes.json()) as NetworkInfo);
      }
      if (updateRes.ok) {
        const data = (await updateRes.json()) as { update?: UpdateState };
        if (data.update) setUpdate(data.update);
      }
      if (layoutsRes.ok) {
        const data = (await layoutsRes.json()) as { layouts?: CanvasLayouts };
        if (data.layouts) setLayouts(data.layouts);
      }
      if (localRes.ok) {
        const data = (await localRes.json()) as { status?: LocalDataStatus };
        if (data.status) setLocalData(data.status);
      }
      if (summonerRes.ok) {
        const data = (await summonerRes.json()) as { profile?: SummonerProfilePayload };
        if (data.profile) setSummonerProfile(data.profile);
      }
    } catch {
      // Transient network hiccup on reconnect.
    }
  }, []);

  const connectWs = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const socket = new WebSocket(wsUrl);
    wsRef.current = socket;

    socket.onopen = () => {
      setWsConnected(true);
      backoffRef.current = 800;
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as WsServerMessage;
        if (msg.type === 'state') {
          setState(msg.state);
        } else if (msg.type === 'sites') {
          setSites(msg.sites);
        } else if (msg.type === 'layouts') {
          setLayouts(msg.layouts);
        } else if (msg.type === 'update') {
          setUpdate(msg.update);
        } else if (msg.type === 'local_data') {
          setLocalData(msg.status);
        } else if (msg.type === 'summoner') {
          setSummonerProfile(msg.profile);
        } else if (msg.type === 'champions_updated') {
          void fetch('/api/champions')
            .then((r) => r.json())
            .then((data: ChampionsPayload) => {
              setChampions(data.champions);
              setChampionVersion(data.version);
              setHasWinRates(data.hasWinRates);
              setWinRatePatch(data.winRatePatch);
              setHexDetails({});
              setHeroModules({});
            })
            .catch(() => undefined);
        }
      } catch {
        // Ignore malformed frames.
      }
    };

    socket.onclose = () => {
      setWsConnected(false);
      wsRef.current = null;
      const delay = backoffRef.current;
      backoffRef.current = Math.min(8000, Math.round(delay * 1.5));
      reconnectTimerRef.current = window.setTimeout(connectWs, delay);
    };

    socket.onerror = () => {
      socket.close();
    };
  }, []);

  useEffect(() => {
    void fetchInitialData();
    connectWs();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchInitialData();
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          connectWs();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connectWs, fetchInitialData]);

  const enabledSites = useMemo(() => sites.filter((s) => s.enabled), [sites]);

  const activeSite = useMemo(() => {
    if (enabledSites.length === 0) return sites[0] ?? null;
    return enabledSites.find((s) => s.id === selectedSiteId) ?? enabledSites[0];
  }, [enabledSites, selectedSiteId, sites]);

  const selectSite = useCallback((id: string) => {
    setSelectedSiteId(id);
    try {
      localStorage.setItem(SELECTED_SITE_KEY, id);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const championMap = useMemo(() => {
    const map = new Map<number, ChampionInfo>();
    for (const c of champions) map.set(c.id, c);
    return map;
  }, [champions]);

  const saveSites = useCallback(async (nextSites: SiteConfig[]) => {
    const res = await fetch('/api/sites', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sites: nextSites }),
    });
    const data = (await res.json()) as { sites?: SiteConfig[]; error?: string };
    if (!res.ok) throw new Error(data.error || '保存网站配置失败');
    if (data.sites) setSites(data.sites);
  }, []);

  const addSite = useCallback(async (site: Partial<SiteConfig>) => {
    const res = await fetch('/api/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(site),
    });
    const data = (await res.json()) as { sites?: SiteConfig[]; error?: string };
    if (!res.ok) throw new Error(data.error || '添加网站失败');
    if (data.sites) setSites(data.sites);
  }, []);

  const deleteSite = useCallback(async (id: string) => {
    const res = await fetch(`/api/sites/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = (await res.json()) as { sites?: SiteConfig[]; error?: string };
    if (!res.ok) throw new Error(data.error || '删除网站失败');
    if (data.sites) setSites(data.sites);
  }, []);

  const resetSites = useCallback(async () => {
    const res = await fetch('/api/sites/reset', { method: 'POST' });
    const data = (await res.json()) as { sites?: SiteConfig[] };
    if (data.sites) setSites(data.sites);
  }, []);

  const setSimulation = useCallback(
    async (payload: {
      enabled: boolean;
      phase?: 'ChampSelect' | 'InGame';
      championId?: number | null;
      benchChampionIds?: number[];
    }) => {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { state?: LiveState };
      if (data.state) setState(data.state);
    },
    [],
  );

  const triggerRandomSimulation = useCallback(async () => {
    const res = await fetch('/api/simulate/random', { method: 'POST' });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const stopSimulation = useCallback(async () => {
    await setSimulation({ enabled: false });
  }, [setSimulation]);

  const refreshWinRates = useCallback(async () => {
    const res = await fetch('/api/winrates/refresh', { method: 'POST' });
    const data = (await res.json()) as { ok?: boolean; error?: string; payload?: ChampionsPayload };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || '刷新胜率失败');
    }
    if (data.payload) {
      setChampions(data.payload.champions);
      setHasWinRates(data.payload.hasWinRates);
      setWinRatePatch(data.payload.winRatePatch);
    }
  }, []);

  const checkForUpdates = useCallback(async () => {
    const res = await fetch('/api/update/check', { method: 'POST' });
    const data = (await res.json()) as { update?: UpdateState };
    if (data.update) setUpdate(data.update);
  }, []);

  const downloadUpdate = useCallback(async () => {
    const res = await fetch('/api/update/download', { method: 'POST' });
    const data = (await res.json()) as { update?: UpdateState };
    if (data.update) setUpdate(data.update);
  }, []);

  const installUpdate = useCallback(async () => {
    const res = await fetch('/api/update/install', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      throw new Error(data.error || '启动安装失败');
    }
  }, []);

  const setRarity = useCallback(async (rarity: AugmentRarity | null, source: RaritySource = 'manual', stage?: AugmentStage) => {
    const res = await fetch('/api/rarity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rarity, source, stage }),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const setAutoDetect = useCallback(async (enabled: boolean) => {
    const res = await fetch('/api/rarity/auto-detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const fetchHeroHexDetail = useCallback(
    async (championId: number, force = false): Promise<HeroHexDetail | null> => {
      if (!force && championId in hexDetails) {
        return hexDetails[championId] ?? null;
      }
      const res = await fetch(`/api/heroes/${championId}/hexdata`);
      if (!res.ok) return null;
      const data = (await res.json()) as { detail: HeroHexDetail | null };
      setHexDetails((prev) => ({ ...prev, [championId]: data.detail }));
      return data.detail;
    },
    [hexDetails],
  );

  const fetchHeroModules = useCallback(
    async (championId: number, force = false): Promise<HeroModulesPayload | null> => {
      if (!force && championId in heroModules) {
        return heroModules[championId];
      }
      const res = await fetch(`/api/heroes/${championId}/modules`);
      if (!res.ok) return null;
      const data = (await res.json()) as HeroModulesPayload;
      setHeroModules((prev) => ({ ...prev, [championId]: data }));
      return data;
    },
    [heroModules],
  );

  const saveLayouts = useCallback(async (nextLayouts: CanvasLayouts) => {
    setLayouts(nextLayouts);
    const res = await fetch('/api/layouts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ layouts: nextLayouts }),
    });
    if (res.ok) {
      const data = (await res.json()) as { layouts?: CanvasLayouts };
      if (data.layouts) setLayouts(data.layouts);
    }
  }, []);

  const resetLayouts = useCallback(async () => {
    const res = await fetch('/api/layouts/reset', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { layouts?: CanvasLayouts };
      if (data.layouts) setLayouts(data.layouts);
    }
  }, []);

  const triggerOcrScan = useCallback(async () => {
    const res = await fetch('/api/ocr/scan', { method: 'POST' });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const triggerSimulateOcr = useCallback(async (rarity?: AugmentRarity) => {
    const res = await fetch('/api/ocr/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rarity ? { rarity } : {}),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const clearOcrChoices = useCallback(async () => {
    const res = await fetch('/api/ocr/clear', { method: 'POST' });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const pickAugment = useCallback(async (augmentId: string) => {
    const res = await fetch('/api/augments/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ augmentId }),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const toggleOverlay = useCallback(async (visible: boolean) => {
    const res = await fetch('/api/overlay/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visible }),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const setBuildGuide = useCallback(
    async (payload: { guideIndex?: number | null; step?: 1 | -1 }) => {
      const res = await fetch('/api/build-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { state?: LiveState };
      if (data.state) setState(data.state);
    },
    [],
  );

  const setAutoOcrEnabled = useCallback(async (enabled: boolean) => {
    const res = await fetch('/api/ocr/auto-toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const checkOcrEnv = useCallback(async () => {
    const res = await fetch('/api/ocr/check', { method: 'POST' });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const installOcrPack = useCallback(async () => {
    const res = await fetch('/api/ocr/install-pack', { method: 'POST' });
    const data = (await res.json()) as { started: boolean; message: string; state?: LiveState };
    if (data.state) setState(data.state);
    return { started: Boolean(data.started), message: data.message || '' };
  }, []);

  const saveHotkeys = useCallback(async (patch: Partial<HotkeyConfig>) => {
    const res = await fetch('/api/hotkeys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as {
      hotkeys?: HotkeyConfig;
      state?: LiveState;
      warnings?: string[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || '保存快捷键失败');
    }
    if (data.state) setState(data.state);
    return { warnings: data.warnings ?? [] };
  }, []);

  const resetHotkeys = useCallback(async () => {
    const res = await fetch('/api/hotkeys/reset', { method: 'POST' });
    const data = (await res.json()) as { state?: LiveState; warnings?: string[] };
    if (data.state) setState(data.state);
    return { warnings: data.warnings ?? [] };
  }, []);

  const refreshConnection = useCallback(async () => {
    const res = await fetch('/api/connection/refresh', { method: 'POST' });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const setOverlayPosition = useCallback(async (pos: OverlayPositionConfig) => {
    const res = await fetch('/api/overlay/position', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pos),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  const setOfflineMode = useCallback(async (offlineMode: boolean) => {
    const res = await fetch('/api/local-data/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offlineMode }),
    });
    const data = (await res.json()) as { status?: LocalDataStatus };
    if (data.status) setLocalData(data.status);
  }, []);

  const startLocalDataSync = useCallback(async () => {
    const res = await fetch('/api/local-data/sync', { method: 'POST' });
    const data = (await res.json()) as { status?: LocalDataStatus };
    if (data.status) setLocalData(data.status);
  }, []);

  const cancelLocalDataSync = useCallback(async () => {
    const res = await fetch('/api/local-data/cancel', { method: 'POST' });
    const data = (await res.json()) as { status?: LocalDataStatus };
    if (data.status) setLocalData(data.status);
  }, []);

  const openLocalCacheDir = useCallback(async () => {
    const res = await fetch('/api/local-data/open-dir', { method: 'POST' });
    return (await res.json()) as { ok: boolean; cacheDir?: string; error?: string };
  }, []);

  const refreshSummonerProfile = useCallback(async () => {
    const res = await fetch('/api/summoner/refresh', { method: 'POST' });
    const data = (await res.json()) as { profile?: SummonerProfilePayload };
    if (data.profile) setSummonerProfile(data.profile);
  }, []);

  const setChampSelectOverlayEnabled = useCallback(async (enabled: boolean) => {
    const res = await fetch('/api/champselect-overlay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = (await res.json()) as { state?: LiveState };
    if (data.state) setState(data.state);
  }, []);

  return {
    state,
    sites,
    enabledSites,
    activeSite,
    champions,
    championMap,
    championVersion,
    hasWinRates,
    winRatePatch,
    network,
    update,
    localData,
    summonerProfile,
    wsConnected,
    hexDetails,
    heroModules,
    layouts,
    selectSite,
    saveSites,
    addSite,
    deleteSite,
    resetSites,
    setSimulation,
    triggerRandomSimulation,
    stopSimulation,
    refreshWinRates,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    setRarity,
    setAutoDetect,
    fetchHeroHexDetail,
    fetchHeroModules,
    saveLayouts,
    resetLayouts,
    triggerOcrScan,
    triggerSimulateOcr,
    clearOcrChoices,
    pickAugment,
    toggleOverlay,
    setOverlayPosition,
    setChampSelectOverlayEnabled,
    setBuildGuide,
    setAutoOcrEnabled,
    checkOcrEnv,
    installOcrPack,
    saveHotkeys,
    resetHotkeys,
    refreshConnection,
    setOfflineMode,
    startLocalDataSync,
    cancelLocalDataSync,
    openLocalCacheDir,
    refreshSummonerProfile,
  };
}
