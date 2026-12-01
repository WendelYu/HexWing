import { AlertTriangle, Check, ScanSearch, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  CCHappyHeroData,
  ChampionInfo,
  HeroModulesPayload,
  LiveState,
} from '../../../shared/types';

interface PinnedBuildBarProps {
  champion: ChampionInfo | null;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  onRequestModules: (championId: number) => void;
  onTriggerOcr: () => Promise<void>;
  onClearChoices: () => Promise<void>;
  onPickAugment: (augmentId: string) => Promise<void>;
}

function matchBestGuideIndex(cchappy: CCHappyHeroData | null, pickedIds: string[]): number {
  if (!cchappy || cchappy.guides.length <= 1 || pickedIds.length === 0) return 0;
  const set = new Set(pickedIds.map(String));
  let bestIdx = 0;
  let bestHits = -1;
  cchappy.guides.forEach((g, idx) => {
    const all = [...g.prismaticAugments, ...g.goldAugments, ...g.silverAugments];
    let hits = 0;
    for (const a of all) {
      if (set.has(String(a.id))) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

export function PinnedBuildBar({
  champion,
  modules,
  state,
  onRequestModules,
  onTriggerOcr,
  onClearChoices,
  onPickAugment,
}: PinnedBuildBarProps) {
  const [manualGuideIdx, setManualGuideIdx] = useState<number | null>(null);

  useEffect(() => {
    if (champion) {
      onRequestModules(champion.id);
    }
    setManualGuideIdx(null);
  }, [champion?.id, onRequestModules]);

  useEffect(() => {
    setManualGuideIdx(null);
  }, [state.pickedAugmentIds.length]);

  const cchappy = modules?.cchappy ?? null;
  const aramhex = modules?.aramhex ?? null;

  const autoGuideIdx = useMemo(
    () => matchBestGuideIndex(cchappy, state.pickedAugmentIds),
    [cchappy, state.pickedAugmentIds],
  );

  if (!champion) return null;

  const guides = cchappy?.guides ?? [];
  const activeGuideIdx =
    manualGuideIdx !== null && manualGuideIdx < guides.length ? manualGuideIdx : autoGuideIdx;
  const activeGuide = guides[activeGuideIdx] ?? null;

  const guideLabel = activeGuide
    ? activeGuide.name
    : aramhex?.coreBuilds.length
      ? '高胜率核心'
      : '加载出装中';

  const skillText = activeGuide?.primarySkill
    ? `主${activeGuide.primarySkill}副${activeGuide.secondarySkill || '-'}`
    : '';

  const spells = activeGuide?.summonerSpells.length
    ? activeGuide.summonerSpells
    : (aramhex?.spells[0]?.spells ?? []);

  const items = activeGuide?.coreItems.length
    ? activeGuide.coreItems.slice(0, 6)
    : (aramhex?.coreBuilds[0]?.items.slice(0, 6) ?? []);

  return (
    <section className="pinned-build-wrap">
      <div className="pinned-build-bar">
        <div className="pinned-build-left">
          <button
            type="button"
            className="pinned-playstyle-btn"
            onClick={() => {
              if (guides.length > 1) {
                setManualGuideIdx((activeGuideIdx + 1) % guides.length);
              }
            }}
            title={guides.length > 1 ? '点击切换流派出装' : '当前流派最佳出装'}
          >
            {guideLabel}
            {guides.length > 1 ? ` (${activeGuideIdx + 1}/${guides.length})` : ''}
          </button>

          {skillText && <span className="cw-skill-chip">{skillText}</span>}

          {spells.length > 0 && (
            <div className="pinned-spells">
              {spells.map((sp) =>
                sp.iconUrl ? (
                  <img key={sp.id} src={sp.iconUrl} alt={sp.name} title={sp.name} />
                ) : null,
              )}
            </div>
          )}

          <div className="pinned-items">
            {items.map((it) => (
              <img key={it.id} src={it.iconUrl} alt={it.name} title={it.name} />
            ))}
          </div>
        </div>

        <button
          type="button"
          className={`mini-btn active ${state.ocrBusy ? 'busy' : ''}`}
          disabled={state.ocrBusy}
          onClick={() => void onTriggerOcr()}
          title="识别电脑屏幕当前海克斯三选一 (快捷键 F2 / Alt+Q)"
        >
          <ScanSearch size={12} />
          {state.ocrBusy ? '识别中...' : '识别三选一'}
        </button>
      </div>

      {state.ocrError && (
        <div className="ocr-error-bar">
          <span>{state.ocrError}</span>
          <button type="button" onClick={() => void onClearChoices()} aria-label="关闭提示">
            <X size={13} />
          </button>
        </div>
      )}

      {state.detectedChoices.length > 0 && (
        <div className="ocr-panel">
          <div className="ocr-panel-head">
            <span className="ocr-panel-title">
              <Sparkles size={13} />
              海克斯三选一推荐（点「选这个」自动匹配流派）
            </span>
            <button
              type="button"
              className="cw-tool-btn"
              onClick={() => void onClearChoices()}
              title="收起推荐"
            >
              <X size={12} />
            </button>
          </div>

          <div className="ocr-grid">
            {state.detectedChoices.map((ch) => {
              const wrStr =
                typeof ch.winRate === 'number' ? `${(ch.winRate * 100).toFixed(1)}%` : '--';
              const deltaStr =
                typeof ch.delta === 'number'
                  ? `${ch.delta >= 0 ? '+' : ''}${(ch.delta * 100).toFixed(1)}%`
                  : '';

              return (
                <div
                  key={`${ch.slot}-${ch.augmentId}`}
                  className={`ocr-card ${ch.recommended ? 'best' : ''} ${ch.isTrap ? 'trap' : ''}`}
                >
                  <div className="ocr-card-top">
                    {ch.recommended ? (
                      <span className="ocr-badge best">★ 推荐选这个</span>
                    ) : ch.isTrap ? (
                      <span className="ocr-badge trap">
                        <AlertTriangle size={10} /> 避坑
                      </span>
                    ) : (
                      <span className="ocr-badge">备选</span>
                    )}
                    {ch.tier && <span className="ocr-tier">{ch.tier}</span>}
                  </div>

                  <div className="ocr-name" title={ch.name}>
                    {ch.name}
                  </div>

                  <div className="ocr-stats">
                    <span className="ocr-wr">{wrStr}</span>
                    {deltaStr && (
                      <span className={`aug-delta ${(ch.delta ?? 0) >= 0 ? 'pos' : 'neg'}`}>
                        {deltaStr}
                      </span>
                    )}
                  </div>

                  <div className="ocr-meta">
                    {ch.games
                      ? `${ch.games >= 10000 ? `${(ch.games / 10000).toFixed(1)}万局` : `${ch.games}局`}`
                      : ''}
                    {ch.lowSample ? ' · 样本少' : ''}
                  </div>

                  {ch.cchappyNote && <div className="ocr-note">{ch.cchappyNote}</div>}

                  <button
                    type="button"
                    className={`mini-btn ${ch.recommended ? 'active' : ''}`}
                    style={{ width: '100%', justifyContent: 'center', marginTop: 'auto' }}
                    onClick={() => void onPickAugment(ch.augmentId)}
                  >
                    <Check size={11} />
                    选这个
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
