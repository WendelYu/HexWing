import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChampionInfo } from '../../shared/types';
import { buildSiteUrl } from '../../shared/urlBuilder';
import { BenchStrip } from './components/BenchStrip';
import { ChampionPickerModal } from './components/ChampionPickerModal';
import { QrModal } from './components/QrModal';
import { SimulatorModal } from './components/SimulatorModal';
import { SiteManagerModal } from './components/SiteManagerModal';
import { SiteTabs } from './components/SiteTabs';
import { SiteViewer } from './components/SiteViewer';
import { type LayoutMode, TopBar } from './components/TopBar';
import { UpdateModal } from './components/UpdateModal';
import { useHexLink } from './hooks/useHexLink';

type ModalType = 'search' | 'simulator' | 'sites' | 'update' | 'qr' | null;
type ImmersivePref = 'auto' | 'on' | 'off';

const LAYOUT_MODE_KEY = 'hexwing.layoutMode';
const IMMERSIVE_PREF_KEY = 'hexwing.immersiveIframe';

function readInitialLayoutMode(): LayoutMode {
  try {
    const v = localStorage.getItem(LAYOUT_MODE_KEY);
    if (v === 'landscape' || v === 'portrait' || v === 'auto') return v;
  } catch {
    // Ignore storage errors.
  }
  return 'auto';
}

function readInitialImmersivePref(): ImmersivePref {
  try {
    const v = localStorage.getItem(IMMERSIVE_PREF_KEY);
    if (v === 'on' || v === 'off' || v === 'auto') return v;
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
    hasWinRates,
    winRatePatch,
    network,
    update,
    wsConnected,
    hexDetails,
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
  } = useHexLink();

  const [previewChampionId, setPreviewChampionId] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalType>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(readInitialLayoutMode);
  const [immersivePref, setImmersivePref] = useState<ImmersivePref>(readInitialImmersivePref);
  const [autoLandscape, setAutoLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(orientation: landscape) and (min-width: 560px)').matches;
  });

  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(orientation: landscape) and (min-width: 560px)');
    const onChange = () => setAutoLandscape(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => {
      mql.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
    };
  }, []);

  const isLandscape =
    layoutMode === 'landscape' ? true : layoutMode === 'portrait' ? false : autoLandscape;

  const cycleLayoutMode = () => {
    const next: LayoutMode =
      layoutMode === 'auto' ? 'landscape' : layoutMode === 'landscape' ? 'portrait' : 'auto';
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
  }, [state.currentChampionId]);

  const effectiveChampionId = previewChampionId ?? state.currentChampionId;
  const effectiveChampion = effectiveChampionId
    ? championMap.get(effectiveChampionId) ?? null
    : null;
  const isPreviewing =
    previewChampionId !== null && previewChampionId !== state.currentChampionId;

  const resolvedUrl = useMemo(() => {
    if (!effectiveChampion || !activeSite) return null;
    return buildSiteUrl(activeSite, effectiveChampion);
  }, [activeSite, effectiveChampion]);

  const canImmersive = activeSite?.mode === 'iframe' && Boolean(effectiveChampion);
  const immersiveActive =
    canImmersive && (immersivePref === 'on' || (immersivePref === 'auto' && isLandscape));

  const toggleImmersive = () => {
    const next: ImmersivePref = immersiveActive ? 'off' : 'on';
    setImmersivePref(next);
    try {
      localStorage.setItem(IMMERSIVE_PREF_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  };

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
    !immersiveActive &&
    !dismissedUpdateBanner &&
    (update.status === 'available' || update.status === 'downloaded');

  return (
    <div className={`app-shell ${isLandscape ? 'layout-landscape' : 'layout-portrait'}`}>
      {!immersiveActive && (
        <TopBar
          champion={effectiveChampion}
          isPreviewing={isPreviewing}
          state={state}
          update={update}
          wsConnected={wsConnected}
          wakeLockActive={wakeLockActive}
          wakeLockSupported={wakeLockSupported}
          layoutMode={layoutMode}
          isLandscape={isLandscape}
          canImmersive={canImmersive}
          onCycleLayoutMode={cycleLayoutMode}
          onToggleImmersive={toggleImmersive}
          onToggleWakeLock={() => void toggleWakeLock()}
          onOpenSearch={() => setModal('search')}
          onOpenSimulator={() => setModal('simulator')}
          onOpenSites={() => setModal('sites')}
          onOpenUpdate={() => setModal('update')}
          onOpenQr={() => setModal('qr')}
        />
      )}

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

      {!immersiveActive && (
        <>
          <SiteTabs
            sites={enabledSites}
            activeSite={activeSite}
            resolvedUrl={resolvedUrl}
            onSelectSite={selectSite}
          />

          <BenchStrip
            currentChampionId={state.currentChampionId}
            benchChampionIds={state.benchChampionIds}
            previewChampionId={previewChampionId}
            championMap={championMap}
            onSelectPreview={setPreviewChampionId}
          />
        </>
      )}

      <main className="viewer-area">
        <SiteViewer
          champion={effectiveChampion}
          site={activeSite}
          allEnabledSites={enabledSites}
          resolvedUrl={resolvedUrl}
          state={state}
          heroHexDetail={effectiveChampion ? hexDetails[effectiveChampion.id] : undefined}
          isLandscape={isLandscape}
          immersiveActive={immersiveActive}
          benchChampions={benchChampions}
          championMap={championMap}
          onSelectSite={selectSite}
          onSelectPreview={setPreviewChampionId}
          onRequestHeroDetail={(id) => {
            void fetchHeroHexDetail(id);
          }}
          onSetRarity={(rarity, source) => {
            void setRarity(rarity, source);
          }}
          onToggleImmersive={toggleImmersive}
          onCycleLayoutMode={cycleLayoutMode}
          onStartRandomSim={() => void triggerRandomSimulation()}
          onOpenSearch={() => setModal('search')}
          onOpenSites={() => setModal('sites')}
        />
      </main>

      {modal === 'search' && (
        <ChampionPickerModal
          champions={champions}
          onClose={() => setModal(null)}
          onPreviewLocal={(id) => setPreviewChampionId(id)}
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
    </div>
  );
}
