import { AlertTriangle, Check, ChevronLeft, ChevronRight, ScanSearch, Sparkles, Wrench, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import {
  buildPlaystyleOptions,
  resolveActivePlaystyleIndex,
} from '../../../shared/buildGuides';
import type {
  ChampionInfo,
  HeroModulesPayload,
  LiveState,
} from '../../../shared/types';

interface PinnedBuildBarProps {
  champion: ChampionInfo | null;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  onRequestModules: (championId: number) => void;
  onChangeGuide: (payload: { guideIndex?: number | null; step?: 1 | -1 }) => Promise<void>;
  onTriggerOcr: () => Promise<void>;
  onClearChoices: () => Promise<void>;
  onPickAugment: (augmentId: string) => Promise<void>;
  onOpenOcrSetup: () => void;
}

export function PinnedBuildBar({
  champion,
  modules,
  state,
  onRequestModules,
  onChangeGuide,
  onTriggerOcr,
  onClearChoices,
  onPickAugment,
  onOpenOcrSetup,
}: PinnedBuildBarProps) {
  useEffect(() => {
    if (champion) {
      onRequestModules(champion.id);
    }
  }, [champion?.id, onRequestModules]);

  const cchappy = modules?.cchappy ?? null;
  const aramhex = modules?.aramhex ?? null;

  const options = useMemo(
    () => buildPlaystyleOptions(aramhex, cchappy),
    [aramhex, cchappy],
  );

  const activeGuideIdx = useMemo(
    () => resolveActivePlaystyleIndex(options, state.selectedGuideIndex, state.pickedAugmentIds),
    [options, state.selectedGuideIndex, state.pickedAugmentIds],
  );

  if (!champion) return null;

  const activeOption = options[activeGuideIdx] ?? null;
  const guideLabel = activeOption ? activeOption.name : '加载出装中';
  const skillText = activeOption?.skillText ?? '';
  const spells = activeOption?.spells ?? [];
  const items = activeOption?.items ?? [];
  const totalGuides = options.length;

  const ocrMissingWin =
    state.ocrStatus.platform === 'win32' && !state.ocrStatus.checking && !state.ocrStatus.ready;
  const autoOcrReady = state.autoOcrEnabled && state.ocrStatus.ready;

  return (
    <section className="pinned-build-wrap">
      <div className="pinned-build-bar">
        <div className="pinned-build-left">
          {totalGuides > 1 ? (
            <div className="pinned-guide-switcher">
              <button
                type="button"
                className="pinned-guide-step"
                onClick={() => void onChangeGuide({ step: -1 })}
                title="上一个流派出装 (桌面与手机同步)"
                aria-label="上一个流派出装"
              >
                <ChevronLeft size={12} />
              </button>
              <button
                type="button"
                className="pinned-playstyle-btn in-group"
                onClick={() => void onChangeGuide({ guideIndex: (activeGuideIdx + 1) % totalGuides })}
                title={`点击切换流派出装${state.hotkeys?.cycleBuild ? ` (快捷键 ${state.hotkeys.cycleBuild})` : ''}`}
              >
                {guideLabel} ({activeGuideIdx + 1}/{totalGuides})
              </button>
              <button
                type="button"
                className="pinned-guide-step"
                onClick={() => void onChangeGuide({ step: 1 })}
                title="下一个流派出装 (桌面与手机同步)"
                aria-label="下一个流派出装"
              >
                <ChevronRight size={12} />
              </button>
            </div>
          ) : (
            <span className="pinned-playstyle-btn">{guideLabel}</span>
          )}

          {skillText && <span className="cw-skill-chip">{skillText}</span>}

          {spells.length > 0 && (
            <div className="pinned-spells">
              {spells.map((sp) =>
                sp.iconUrl ? (
                  <img key={String(sp.id)} src={sp.iconUrl} alt={sp.name} title={sp.name} />
                ) : null,
              )}
            </div>
          )}

          <div className="pinned-items">
            {items.map((it) => (
              <img key={String(it.id)} src={it.iconUrl} alt={it.name} title={it.name} />
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {ocrMissingWin ? (
            <button
              type="button"
              className="mini-btn"
              style={{ borderColor: 'rgba(251, 191, 36, 0.55)', color: '#fde68a' }}
              onClick={onOpenOcrSetup}
              title="点击查看中文 OCR 一键修复与教程"
            >
              <Wrench size={11} />
              配OCR
            </button>
          ) : autoOcrReady ? (
            <button
              type="button"
              className="mini-btn active"
              onClick={onOpenOcrSetup}
              title="对局中免快捷键自动识别海克斯中（点击设置）"
            >
              自动识图
            </button>
          ) : null}

          <button
            type="button"
            className={`mini-btn active ${state.ocrBusy ? 'busy' : ''}`}
            disabled={state.ocrBusy}
            onClick={() => void onTriggerOcr()}
            title={`立即识别电脑屏幕当前海克斯三选一${state.hotkeys?.scanAugments ? ` (快捷键 ${state.hotkeys.scanAugments})` : ''}`}
          >
            <ScanSearch size={12} />
            {state.ocrBusy ? '识别中...' : '识别三选一'}
          </button>
        </div>
      </div>

      {state.ocrError && (
        <div className="ocr-error-bar">
          <span>{state.ocrError}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="ocr-fix-link"
              onClick={onOpenOcrSetup}
            >
              一键修复 / 教程
            </button>
            <button type="button" onClick={() => void onClearChoices()} aria-label="关闭提示">
              <X size={13} />
            </button>
          </div>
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
