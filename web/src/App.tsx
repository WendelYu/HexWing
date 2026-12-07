import { RotateCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChampionInfo } from '../../shared/types';
import { buildSiteUrl } from '../../shared/urlBuilder';
import { BenchStrip } from './components/BenchStrip';
import { ChampionPickerModal } from './components/ChampionPickerModal';
import { LocalDataModal } from './components/LocalDataModal';
import { OcrSetupModal } from './components/OcrSetupModal';
import { PinnedBuildBar } from './components/PinnedBuildBar';
import { QrModal } from './components/QrModal';
import { SimulatorModal } from './components/SimulatorModal';
import { SiteManagerModal } from './components/SiteManagerModal';
import { SiteTabs } from './components/SiteTabs';
import { SiteViewer } from './components/SiteViewer';
import { ToastHost } from './components/ToastHost';
import { type LayoutMode, TopBar } from './components/TopBar';
import { UpdateModal } from './components/UpdateModal';
import { useHexLink } from './hooks/useHexLink';

type ModalType = 'search' | 'ocr' | 'simulator' | 'localData' | 'sites' | 'update' | 'qr' | null;

const LAYOUT_MODE_KEY = 'hexwing.layoutMode';

function readInitialLayoutMode(): LayoutMode {
  try {
    const v = localStorage.getItem(LAYOUT_MODE_KEY);
    if (v === 'landscape' || v === 'portrait' || v === 'auto') return v;
  } catch {
    // Ignore storage errors.
  }
  return 'auto';
}

export function App() {
  const {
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
  } = useHexLink();

  const [previewChampionId, setPreviewChampionId] = useState<number | null>(null);
  const [activeView, setActiveView] = useState<'home' | 'champion'>('home');
  const [modal, setModal] = useState<ModalType>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);
  const [dismissedOcrBanner, setDismissedOcrBanner] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [iframeReloadNonce, setIframeReloadNonce] = useState(0);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(readInitialLayoutMode);
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => {
    if (typeof window === 'undefined') return { width: 390, height: 844 };
    return { width: window.innerWidth, height: window.innerHeight };
  });

  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const desktopChromeClass = useMemo(() => {
    if (typeof navigator === 'undefined') return '';
    const ua = navigator.userAgent || '';
    if (!ua.includes('Electron')) return '';
    return /Mac OS X|Macintosh/i.test(ua) ? 'desktop-mac' : 'desktop-win';
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal((prev) => (prev === 'search' ? null : 'search'));
      } else if (e.key === 'Escape') {
        setModal((prev) => (prev !== null ? null : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const autoLandscape = viewport.width >= 560 && viewport.width > viewport.height;
  const isLandscape =
    layoutMode === 'landscape' ? true : layoutMode === 'portrait' ? false : autoLandscape;

  // Show centered phone frame when simulating portrait/landscape on a wide desktop screen.
  const showDeviceSimFrame = layoutMode !== 'auto' && viewport.width >= 600;
  const simDeviceWidth = layoutMode === 'landscape' ? 844 : 390;
  const simDeviceHeight = layoutMode === 'landscape' ? 390 : 760;
  const availWidth = Math.max(320, viewport.width - 32);
  const availHeight = Math.max(320, viewport.height - 150);
  const simFrameScale = showDeviceSimFrame
    ? Math.min(1, availWidth / simDeviceWidth, availHeight / (simDeviceHeight + 30))
    : 1;

  const cycleLayoutMode = () => {
    const next: LayoutMode =
      layoutMode === 'auto' ? 'portrait' : layoutMode === 'portrait' ? 'landscape' : 'auto';
    setLayoutMode(next);
    try {
      localStorage.setItem(LAYOUT_MODE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  };

  // Reset local bench/search preview whenever the live game champion changes.
  useEffect(() => {
    setPreviewChampionId(null);
    if (state.currentChampionId) {
      setActiveView('champion');
    } else {
      setActiveView('home');
    }
  }, [state.currentChampionId]);

  const handleSelectPreview = (id: number | null) => {
    setPreviewChampionId(id);
    if (id !== null || state.currentChampionId !== null) {
      setActiveView('champion');
    } else {
      setActiveView('home');
    }
  };

  const handleGoHome = () => {
    setPreviewChampionId(null);
    setActiveView('home');
  };

  const liveChampion = state.currentChampionId
    ? championMap.get(state.currentChampionId) ?? null
    : null;
  const effectiveChampionId = previewChampionId ?? state.currentChampionId;
  const effectiveChampion =
    activeView === 'home'
      ? null
      : effectiveChampionId
        ? championMap.get(effectiveChampionId) ?? null
        : null;
  const isOnHome = activeView === 'home' || !effectiveChampion;
  const isPreviewing =
    !isOnHome && previewChampionId !== null && previewChampionId !== state.currentChampionId;

  const resolvedUrl = useMemo(() => {
    if (!effectiveChampion || !activeSite) return null;
    return buildSiteUrl(activeSite, effectiveChampion);
  }, [activeSite, effectiveChampion]);

  const benchChampions = useMemo(() => {
    const ids: number[] = [];
    const seen = new Set<number>();
    if (state.currentChampionId) {
      seen.add(state.currentChampionId);
      ids.push(state.currentChampionId);
    }
    for (const id of state.benchChampionIds) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    return ids
      .map((id) => championMap.get(id))
      .filter((c): c is ChampionInfo => Boolean(c));
  }, [championMap, state.benchChampionIds, state.currentChampionId]);

  const sampleChampion = useMemo(
    () =>
      effectiveChampion ??
      championMap.get(901) ??
      champions[0] ??
      null,
    [championMap, champions, effectiveChampion],
  );

  const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  const toggleWakeLock = async () => {
    if (!wakeLockSupported) return;
    if (wakeLockRef.current) {
      await wakeLockRef.current.release().catch(() => undefined);
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    try {
      const sentinel = await (
        navigator as unknown as {
          wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener: (e: string, cb: () => void) => void }> };
        }
      ).wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setWakeLockActive(false);
    }
  };

  const showUpdateBanner =
    !dismissedUpdateBanner &&
    (update.status === 'available' || update.status === 'downloaded');

  const showOcrSetupBanner =
    !dismissedOcrBanner &&
    state.ocrStatus.platform === 'win32' &&
    !state.ocrStatus.checking &&
    !state.ocrStatus.ready;

  const viewerNode = (
    <div
      key={isOnHome ? 'view-home' : `view-hero-${effectiveChampionId ?? 0}`}
      className="viewer-inner-stack view-transition-stage"
    >
      <PinnedBuildBar
        champion={effectiveChampion}
        modules={effectiveChampion ? heroModules[effectiveChampion.id] : undefined}
        state={state}
        onRequestModules={(id) => {
          void fetchHeroModules(id);
        }}
        onChangeGuide={setBuildGuide}
        onTriggerOcr={triggerOcrScan}
        onClearChoices={clearOcrChoices}
        onPickAugment={pickAugment}
        onSetRarity={(rarity, source, stage) => {
          void setRarity(rarity, source, stage);
        }}
        onOpenOcrSetup={() => setModal('ocr')}
      />
      <SiteViewer
        champion={effectiveChampion}
        liveChampion={liveChampion}
        site={activeSite}
        allEnabledSites={enabledSites}
        resolvedUrl={resolvedUrl}
        state={state}
        heroModules={effectiveChampion ? heroModules[effectiveChampion.id] : undefined}
        layouts={layouts}
        isLandscape={isLandscape}
        benchChampions={benchChampions}
        championMap={championMap}
        ddragonVersion={championVersion}
        summonerProfile={summonerProfile}
        localData={localData}
        iframeReloadNonce={iframeReloadNonce}
        onSelectSite={selectSite}
        onSelectPreview={handleSelectPreview}
        onReturnToLive={() => setActiveView('champion')}
        onRequestHeroModules={(id) => {
          void fetchHeroModules(id);
        }}
        onSetRarity={(rarity, source) => {
          void setRarity(rarity, source);
        }}
        onSaveLayouts={saveLayouts}
        onResetLayouts={resetLayouts}
        onRefreshSummoner={refreshSummonerProfile}
        onStartRandomSim={() => void triggerRandomSimulation()}
        onOpenSearch={() => setModal('search')}
        onOpenSites={() => setModal('sites')}
        onOpenLocalData={() => setModal('localData')}
      />
    </div>
  );

  return (
    <div
      className={`app-shell ${isLandscape ? 'layout-landscape' : 'layout-portrait'} ${desktopChromeClass}`}
    >
      <TopBar
        champion={effectiveChampion}
        isPreviewing={isPreviewing}
        isOnHome={isOnHome}
        state={state}
        update={update}
        localData={localData}
        wsConnected={wsConnected}
        wakeLockActive={wakeLockActive}
        wakeLockSupported={wakeLockSupported}
        layoutMode={layoutMode}
        isLandscape={isLandscape}
        onGoHome={handleGoHome}
        onCycleLayoutMode={cycleLayoutMode}
        onToggleWakeLock={() => void toggleWakeLock()}
        onOpenSearch={() => setModal('search')}
        onOpenOcrSetup={() => setModal('ocr')}
        onOpenSimulator={() => setModal('simulator')}
        onOpenLocalData={() => setModal('localData')}
        onOpenSites={() => setModal('sites')}
        onOpenUpdate={() => setModal('update')}
        onOpenQr={() => setModal('qr')}
      />

      {showUpdateBanner && (
        <div className="update-banner">
          <span>
            {update.status === 'downloaded'
              ? `HexWing v${update.latestVersion} 已下载完成，可立即安装`
              : `发现 HexWing 新版本 v${update.latestVersion}，支持应用内在线更新`}
          </span>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button type="button" className="mini-btn active" onClick={() => setModal('update')}>
              查看更新
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setDismissedUpdateBanner(true)}
            >
              忽略
            </button>
          </div>
        </div>
      )}

      {showOcrSetupBanner && (
        <div className="ocr-banner">
          <span>
            当前电脑尚未检测到简体中文 OCR 组件，自动识别海克斯三选一需先安装该组件
          </span>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button type="button" className="mini-btn active" onClick={() => setModal('ocr')}>
              一键安装 / 教程
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setDismissedOcrBanner(true)}
            >
              忽略
            </button>
          </div>
        </div>
      )}

      {!isOnHome && (
        <SiteTabs
          sites={enabledSites}
          activeSite={activeSite}
          resolvedUrl={resolvedUrl}
          onSelectSite={selectSite}
          onReloadIframe={() => setIframeReloadNonce((n) => n + 1)}
        />
      )}

      {!isOnHome && (
        <BenchStrip
          currentChampionId={state.currentChampionId}
          benchChampionIds={state.benchChampionIds}
          previewChampionId={previewChampionId}
          championMap={championMap}
          onSelectPreview={handleSelectPreview}
        />
      )}

      <main className="viewer-area">
        {showDeviceSimFrame ? (
          <div className="sim-stage">
            <div
              className="sim-device-shell"
              style={{
                width: `${simDeviceWidth}px`,
                height: `${simDeviceHeight + 32}px`,
                transform: simFrameScale < 1 ? `scale(${simFrameScale})` : undefined,
              }}
            >
              <div className="sim-device-bezel">
                <span>
                  {layoutMode === 'landscape'
                    ? `手机横屏模拟 (${simDeviceWidth}×${simDeviceHeight})`
                    : `手机竖屏模拟 (${simDeviceWidth}×${simDeviceHeight})`}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="mini-btn active"
                    onClick={() => {
                      const next: LayoutMode = layoutMode === 'landscape' ? 'portrait' : 'landscape';
                      setLayoutMode(next);
                      try {
                        localStorage.setItem(LAYOUT_MODE_KEY, next);
                      } catch {}
                    }}
                  >
                    <RotateCw size={11} />
                    切换{layoutMode === 'landscape' ? '竖屏' : '横屏'}
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => {
                      setLayoutMode('auto');
                      try {
                        localStorage.setItem(LAYOUT_MODE_KEY, 'auto');
                      } catch {}
                    }}
                  >
                    退出模拟
                  </button>
                </div>
              </div>
              <div className="sim-device-viewport">{viewerNode}</div>
            </div>
          </div>
        ) : (
          viewerNode
        )}
      </main>

      {modal === 'search' && (
        <ChampionPickerModal
          champions={champions}
          onClose={() => setModal(null)}
          onPreviewLocal={(id) => handleSelectPreview(id)}
          onSyncAllSimulated={(id) =>
            void setSimulation({
              enabled: true,
              phase: 'ChampSelect',
              championId: id,
              benchChampionIds: state.benchChampionIds,
            })
          }
        />
      )}

      {modal === 'ocr' && (
        <OcrSetupModal
          state={state}
          onClose={() => setModal(null)}
          onCheckOcrEnv={checkOcrEnv}
          onInstallOcrPack={installOcrPack}
          onToggleAutoOcr={setAutoOcrEnabled}
          onTriggerOcr={triggerOcrScan}
          onSaveHotkeys={saveHotkeys}
          onResetHotkeys={resetHotkeys}
          onRefreshConnection={refreshConnection}
          onSetOverlayPosition={setOverlayPosition}
        />
      )}

      {modal === 'simulator' && (
        <SimulatorModal
          state={state}
          champions={champions}
          championMap={championMap}
          onClose={() => setModal(null)}
          onRandomSim={triggerRandomSimulation}
          onUpdateSim={setSimulation}
          onStopSim={stopSimulation}
          onSetRarity={setRarity}
          onSetAutoDetect={setAutoDetect}
          onSimulateOcr={triggerSimulateOcr}
          onToggleOverlay={toggleOverlay}
          onToggleAutoOcr={setAutoOcrEnabled}
          onOpenOcrSetup={() => setModal('ocr')}
        />
      )}

      {modal === 'localData' && (
        <LocalDataModal
          status={localData}
          state={state}
          onClose={() => setModal(null)}
          onSetOfflineMode={setOfflineMode}
          onStartSync={startLocalDataSync}
          onCancelSync={cancelLocalDataSync}
          onOpenCacheDir={openLocalCacheDir}
          onToggleChampSelectOverlay={setChampSelectOverlayEnabled}
        />
      )}

      {modal === 'sites' && (
        <SiteManagerModal
          sites={sites}
          sampleChampion={sampleChampion}
          hasWinRates={hasWinRates}
          winRatePatch={winRatePatch}
          onClose={() => setModal(null)}
          onSaveSites={saveSites}
          onAddSite={addSite}
          onDeleteSite={deleteSite}
          onResetSites={resetSites}
          onRefreshWinRates={refreshWinRates}
        />
      )}

      {modal === 'update' && (
        <UpdateModal
          update={update}
          onClose={() => setModal(null)}
          onCheck={checkForUpdates}
          onDownload={downloadUpdate}
          onInstall={installUpdate}
        />
      )}

      {modal === 'qr' && <QrModal network={network} onClose={() => setModal(null)} />}

      <ToastHost />
    </div>
  );
}
