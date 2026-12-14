import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChampionInfo } from '../../shared/types';
import { buildSiteUrl } from '../../shared/urlBuilder';
import { BenchStrip } from './components/BenchStrip';
import { ChampionPickerModal } from './components/ChampionPickerModal';
import { ChampionTierHub } from './components/ChampionTierHub';
import { DownloadCenterView } from './components/DownloadCenterView';
import { HomeDashboard } from './components/HomeDashboard';
import { LiveBattleView } from './components/LiveBattleView';
import { LocalDataModal } from './components/LocalDataModal';
import { OcrSetupModal } from './components/OcrSetupModal';
import { PinnedBuildBar } from './components/PinnedBuildBar';
import { QrModal } from './components/QrModal';
import { SiteManagerModal } from './components/SiteManagerModal';
import { SiteTabs } from './components/SiteTabs';
import { SiteViewer } from './components/SiteViewer';
import { ToastHost } from './components/ToastHost';
import { type AppNavView, TopBar } from './components/TopBar';
import { UpdateModal } from './components/UpdateModal';
import { useHexLink } from './hooks/useHexLink';

type ModalType = 'search' | 'ocr' | 'localData' | 'sites' | 'update' | 'qr' | null;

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
    liveBattle,
    wsConnected,
    heroModules,
    selectSite,
    saveSites,
    addSite,
    deleteSite,
    resetSites,
    refreshWinRates,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    setRarity,
    fetchHeroModules,
    triggerOcrScan,
    clearOcrChoices,
    pickAugment,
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

  const [selectedChampionId, setSelectedChampionId] = useState<number | null>(null);
  const [activeView, setActiveView] = useState<AppNavView>('home');
  const [pendingInspectPlayer, setPendingInspectPlayer] = useState<{
    puuid?: string;
    name: string;
    nonce: number;
  } | null>(null);
  const [modal, setModal] = useState<ModalType>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);
  const [dismissedOcrBanner, setDismissedOcrBanner] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [iframeReloadNonce, setIframeReloadNonce] = useState(0);
  const [isWideScreen, setIsWideScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 760 : true,
  );

  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const prevLiveChampRef = useRef<number | null>(null);

  const desktopChromeClass = useMemo(() => {
    if (typeof navigator === 'undefined') return '';
    const ua = navigator.userAgent || '';
    if (!ua.includes('Electron')) return '';
    return /Mac OS X|Macintosh/i.test(ua) ? 'desktop-mac' : 'desktop-win';
  }, []);

  const isDesktopClient = desktopChromeClass !== '';

  // Global keyboard shortcuts: Ctrl/Cmd+K quick hero search, Escape closes modals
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

  // Zero-thrash breakpoint listener: only updates React state when crossing 760px threshold!
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 760px)');
    const onChange = (ev: MediaQueryListEvent) => setIsWideScreen(ev.matches);
    setIsWideScreen(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Automatically jump to live champion strategy when entering ChampSelect or InGame
  useEffect(() => {
    const prevLive = prevLiveChampRef.current;
    const nextLive = state.currentChampionId;
    prevLiveChampRef.current = nextLive;

    if (nextLive && nextLive !== prevLive) {
      setSelectedChampionId(nextLive);
      setActiveView('champion');
    } else if (!nextLive && prevLive) {
      // Match finished: return cleanly to Home analytics if user was viewing the live match hero
      setSelectedChampionId((cur) => (cur === prevLive ? null : cur));
      setActiveView((cur) => (cur === 'champion' ? 'home' : cur));
    }
  }, [state.currentChampionId]);

  const handleSelectChampion = (id: number | null) => {
    if (id === null) {
      if (state.currentChampionId) {
        setSelectedChampionId(state.currentChampionId);
        setActiveView('champion');
      } else {
        setSelectedChampionId(null);
        setActiveView('tiers');
      }
      return;
    }
    setSelectedChampionId(id);
    setActiveView('champion');
  };

  const liveChampion = state.currentChampionId
    ? championMap.get(state.currentChampionId) ?? null
    : null;
  const effectiveChampionId = selectedChampionId ?? state.currentChampionId;
  const effectiveChampion = effectiveChampionId
    ? championMap.get(effectiveChampionId) ?? null
    : null;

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
    () => effectiveChampion ?? championMap.get(901) ?? champions[0] ?? null,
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
          wakeLock: {
            request: (type: 'screen') => Promise<{
              release: () => Promise<void>;
              addEventListener: (e: string, cb: () => void) => void;
            }>;
          };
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
    activeView !== 'downloads' &&
    (update.status === 'available' || update.status === 'downloaded');

  const showOcrSetupBanner =
    !dismissedOcrBanner &&
    state.ocrStatus.platform === 'win32' &&
    !state.ocrStatus.checking &&
    !state.ocrStatus.ready;

  const isChampionView = activeView === 'champion' && effectiveChampion !== null;

  return (
    <div
      className={`app-shell ${isWideScreen ? 'layout-landscape' : 'layout-portrait'} ${desktopChromeClass}`}
    >
      <TopBar
        activeView={isChampionView ? 'champion' : activeView === 'champion' ? 'tiers' : activeView}
        champion={effectiveChampion}
        liveChampion={liveChampion}
        liveBattle={liveBattle}
        state={state}
        update={update}
        localData={localData}
        wsConnected={wsConnected}
        wakeLockActive={wakeLockActive}
        wakeLockSupported={wakeLockSupported}
        isDesktopClient={isDesktopClient}
        onSelectView={(view) => {
          if (view === 'champion' && !effectiveChampion) {
            setActiveView('tiers');
          } else {
            setActiveView(view);
          }
        }}
        onToggleWakeLock={() => void toggleWakeLock()}
        onOpenSearch={() => setModal('search')}
        onOpenOcrSetup={() => setModal('ocr')}
        onOpenQr={() => setModal('qr')}
      />

      {showUpdateBanner && (
        <div className="update-banner">
          <span>
            {update.status === 'downloaded'
              ? `HexWing v${update.latestVersion} 已下载就绪，可一键静默升级并完整保留本地数据`
              : `发现新版本 v${update.latestVersion}，支持高速在线下载与一键覆盖升级`}
          </span>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="mini-btn active"
              onClick={() => setActiveView('downloads')}
            >
              前往在线更新
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setDismissedUpdateBanner(true)}
            >
              稍后提醒
            </button>
          </div>
        </div>
      )}

      {showOcrSetupBanner && (
        <div className="ocr-banner">
          <span>
            当前电脑尚未检测到简体中文 OCR 组件，局内海克斯三选一免按键自动识别需先安装该组件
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

      {isChampionView && (
        <SiteTabs
          sites={enabledSites}
          activeSite={activeSite}
          resolvedUrl={resolvedUrl}
          onSelectSite={selectSite}
          onReloadIframe={() => setIframeReloadNonce((n) => n + 1)}
        />
      )}

      {isChampionView && benchChampions.length > 0 && (
        <BenchStrip
          currentChampionId={state.currentChampionId}
          benchChampionIds={state.benchChampionIds}
          previewChampionId={
            effectiveChampion.id !== state.currentChampionId ? effectiveChampion.id : null
          }
          championMap={championMap}
          onSelectPreview={handleSelectChampion}
        />
      )}

      <main className="viewer-area">
        <div className="viewer-inner-stack">
          {isChampionView ? (
            <>
              <PinnedBuildBar
                champion={effectiveChampion}
                modules={heroModules[effectiveChampion.id]}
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
                site={activeSite}
                allEnabledSites={enabledSites}
                resolvedUrl={resolvedUrl}
                state={state}
                heroModules={heroModules[effectiveChampion.id]}
                iframeReloadNonce={iframeReloadNonce}
                onSelectSite={selectSite}
                onBackToTierList={() => setActiveView('tiers')}
                onRequestHeroModules={(id) => {
                  void fetchHeroModules(id);
                }}
                onSetRarity={(rarity, source) => {
                  void setRarity(rarity, source);
                }}
                onChangeGuide={setBuildGuide}
                onRefreshData={refreshWinRates}
                onOpenSites={() => setModal('sites')}
              />
            </>
          ) : activeView === 'battle' ? (
            <LiveBattleView
              battle={liveBattle}
              state={state}
              championMap={championMap}
              onSelectChampion={(id) => handleSelectChampion(id)}
              onInspectPlayer={(puuid, name) => {
                setPendingInspectPlayer({ puuid, name, nonce: Date.now() });
                setActiveView('home');
              }}
              onRefreshConnection={refreshConnection}
            />
          ) : activeView === 'tiers' || activeView === 'champion' ? (
            <ChampionTierHub
              champions={champions}
              benchChampions={benchChampions}
              state={state}
              hasWinRates={hasWinRates}
              winRatePatch={winRatePatch}
              onSelectChampion={(id) => handleSelectChampion(id)}
              onRefreshWinRates={refreshWinRates}
            />
          ) : activeView === 'downloads' ? (
            <DownloadCenterView
              update={update}
              localData={localData}
              state={state}
              hasWinRates={hasWinRates}
              winRatePatch={winRatePatch}
              onCheckUpdate={checkForUpdates}
              onDownloadUpdate={downloadUpdate}
              onInstallUpdate={installUpdate}
              onStartLocalSync={startLocalDataSync}
              onCancelLocalSync={cancelLocalDataSync}
              onSetOfflineMode={setOfflineMode}
              onOpenCacheDir={openLocalCacheDir}
              onRefreshWinRates={refreshWinRates}
              onToggleChampSelectOverlay={setChampSelectOverlayEnabled}
              onOpenOcrSetup={() => setModal('ocr')}
              onOpenSites={() => setModal('sites')}
            />
          ) : (
            <HomeDashboard
              state={state}
              liveChampion={liveChampion}
              summonerProfile={summonerProfile}
              liveBattle={liveBattle}
              localData={localData}
              championMap={championMap}
              ddragonVersion={championVersion}
              pendingInspectPlayer={pendingInspectPlayer}
              onSelectPreview={(id) => handleSelectChampion(id)}
              onReturnToLive={() => {
                if (state.currentChampionId) {
                  setSelectedChampionId(state.currentChampionId);
                  setActiveView('champion');
                }
              }}
              onRefreshSummoner={refreshSummonerProfile}
              onOpenLiveBattle={() => setActiveView('battle')}
              onOpenTierList={() => setActiveView('tiers')}
              onOpenSearch={() => setModal('search')}
              onOpenDownloads={() => setActiveView('downloads')}
            />
          )}
        </div>
      </main>

      {modal === 'search' && (
        <ChampionPickerModal
          champions={champions}
          onClose={() => setModal(null)}
          onSelectChampion={(id) => handleSelectChampion(id)}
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
