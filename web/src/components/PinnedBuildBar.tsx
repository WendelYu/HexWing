import { AlertTriangle, Check, ChevronLeft, ChevronRight, ScanSearch, Sparkles, Trophy, Wrench, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildRarityTopAugments,
  evaluateRerollAdvice,
  getVisibleAugmentStages,
} from '../../../shared/augmentStages';
import {
  buildPlaystyleOptions,
  getNextLevelSkillHint,
  isBootItem,
  isFatedWeaponActive,
  resolveActivePlaystyleIndex,
  selectFatedWeaponRecommendations,
} from '../../../shared/buildGuides';
import { evaluateSummonerSpellReminder } from '../../../shared/summonerSpells';
import type {
  AugmentRarity,
  AugmentStage,
  ChampionInfo,
  HeroModulesPayload,
  LiveState,
  RaritySource,
} from '../../../shared/types';
import { ItemChipWithTooltip } from './ItemChipWithTooltip';

const RARITY_LABELS: Record<AugmentRarity, string> = {
  prismatic: '棱彩',
  gold: '金色',
  silver: '银色',
};

interface PinnedBuildBarProps {
  champion: ChampionInfo | null;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  onRequestModules: (championId: number) => void;
  onChangeGuide: (payload: { guideIndex?: number | null; step?: 1 | -1 }) => Promise<void>;
  onTriggerOcr: () => Promise<void>;
  onClearChoices: () => Promise<void>;
  onPickAugment: (augmentId: string) => Promise<void>;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource, stage?: AugmentStage) => void;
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
  onSetRarity,
  onOpenOcrSetup,
}: PinnedBuildBarProps) {
  const [showTop20, setShowTop20] = useState(false);

  useEffect(() => {
    if (champion) {
      onRequestModules(champion.id);
    }
  }, [champion?.id, onRequestModules]);

  useEffect(() => {
    if (state.detectedChoices.length > 0) {
      setShowTop20(true);
    }
  }, [state.detectedChoices.length]);

  const cchappy = modules?.cchappy ?? null;
  const aramhex = modules?.aramhex ?? null;
  const opgg = modules?.opgg ?? null;
  const itemMeta = modules?.itemMeta;

  const options = useMemo(() => {
    if (modules?.playstyles && modules.playstyles.length > 0) {
      return modules.playstyles;
    }
    return buildPlaystyleOptions(aramhex, cchappy, opgg, itemMeta, {
      preferDataFirst: true,
      includeOpggReference: true,
      championId: champion?.id,
      ddragonVersion: modules?.ddragonVersion,
    });
  }, [aramhex, cchappy, champion?.id, itemMeta, modules?.ddragonVersion, modules?.playstyles, opgg]);

  const activeGuideIdx = useMemo(
    () => resolveActivePlaystyleIndex(options, state.selectedGuideIndex, state.pickedAugmentIds),
    [options, state.selectedGuideIndex, state.pickedAugmentIds],
  );

  const effectiveRarity: AugmentRarity =
    state.activeRarity ??
    state.stageRarities?.[state.currentStage] ??
    state.detectedChoices[0]?.rarity ??
    'prismatic';

  const top20List = useMemo(
    () => buildRarityTopAugments(aramhex, effectiveRarity, 20),
    [aramhex, effectiveRarity],
  );

  const isFourCards =
    state.detectedCardCount === 4 ||
    state.detectedChoices.length >= 4 ||
    state.detectedChoices.some((c) => c.slot === 3);

  const rerollAdvice = useMemo(
    () => evaluateRerollAdvice(state.detectedChoices, aramhex, effectiveRarity, 20),
    [state.detectedChoices, aramhex, effectiveRarity],
  );

  const spellReminder = useMemo(
    () =>
      evaluateSummonerSpellReminder({
        phase: state.phase,
        equippedSpellIds: state.equippedSpellIds,
        cchappy,
        aramhex,
      }),
    [state.phase, state.equippedSpellIds, cchappy, aramhex],
  );

  const fatedWeaponState = useMemo(
    () => isFatedWeaponActive(state.detectedChoices, state.pickedAugmentIds),
    [state.detectedChoices, state.pickedAugmentIds],
  );

  const fatedWeaponRecs = useMemo(
    () => selectFatedWeaponRecommendations(aramhex?.fatedWeaponItems, 4),
    [aramhex?.fatedWeaponItems],
  );

  if (!champion) return null;

  const activeOption = options[activeGuideIdx] ?? null;
  const guideLabel = activeOption ? activeOption.name : '加载出装中';
  const skillText = activeOption?.skillText ?? '';
  const nextSkillHint =
    state.phase === 'InGame' && champion.id === state.currentChampionId
      ? getNextLevelSkillHint(activeOption?.skillOrder, state.playerLevel)
      : null;
  const spells = activeOption?.spells ?? [];
  const primaryBoot = activeOption?.boots?.[0] ?? null;
  const items = (activeOption?.items ?? []).filter(
    (it) => !primaryBoot || !isBootItem(it.id, itemMeta?.[String(it.id)]?.types),
  );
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

          {skillText && (
            <span
              className="cw-skill-chip"
              title={
                activeOption?.skillPriority?.length
                  ? `加点优先级：${activeOption.skillPriority.join(' > ')}`
                  : skillText
              }
            >
              {activeOption?.skillPriority?.length
                ? activeOption.skillPriority.join('▸')
                : skillText}
            </span>
          )}

          {nextSkillHint && (
            <span
              className={`pinned-next-skill key-${nextSkillHint.key.toLowerCase()}`}
              title={`当前 Lv.${nextSkillHint.level} 推荐升级 ${nextSkillHint.key}`}
            >
              Lv.{nextSkillHint.level}升<b>{nextSkillHint.key}</b>
            </span>
          )}

          {(activeOption?.enhanceFirstSkill || activeOption?.enhanceSecondSkill) && (
            <span
              className="pinned-enhance-pill"
              title={
                activeOption.enhanceFromFallback
                  ? '基于主副加点推导的强化技能参考'
                  : '五杀摇滚强化技能推荐（1级强化基础技能，18级可强化第2个或R技能）'
              }
            >
              <span className="pinned-enhance-title">⚡ 强化</span>
              {activeOption.enhanceFirstSkill && (
                <span
                  className={`pinned-enhance-key ${(state.playerLevel ?? 0) <= 4 ? 'active-now' : ''}`}
                >
                  1级<b>{activeOption.enhanceFirstSkill}</b>
                </span>
              )}
              {activeOption.enhanceSecondSkill && (
                <span
                  className={`pinned-enhance-key ${(state.playerLevel ?? 0) >= 17 ? 'active-now' : ''}`}
                >
                  18级<b>{activeOption.enhanceSecondSkill}</b>
                </span>
              )}
            </span>
          )}

          {spells.length > 0 && (
            <div className="pinned-spells">
              {spells.map((sp) =>
                sp.iconUrl ? (
                  <img key={String(sp.id)} src={sp.iconUrl} alt={sp.name} title={sp.name} />
                ) : null,
              )}
            </div>
          )}

          {(activeOption?.startingTip || (activeOption?.startingItems?.length ?? 0) > 0) && (
            <div className="pinned-sub-items">
              <span className="pinned-gear-tag start">出门</span>
              {activeOption?.startingTip ? (
                <span className="pinned-tip-chip" title={activeOption.startingTip}>
                  {activeOption.startingTip}
                </span>
              ) : (
                activeOption?.startingItems?.map((it, idx) => (
                  <img
                    key={`start-${it.id}-${idx}`}
                    src={it.iconUrl}
                    alt={it.name}
                    title={`出门装 · ${it.name}`}
                  />
                ))
              )}
            </div>
          )}

          {primaryBoot && (
            <div className="pinned-sub-items">
              <span className="pinned-gear-tag boot">鞋</span>
              <ItemChipWithTooltip
                item={primaryBoot}
                meta={itemMeta?.[String(primaryBoot.id)]}
                variant="compact"
              />
            </div>
          )}

          <div className="pinned-items">
            {items.map((it, idx) => {
              const coreCutoff = activeOption?.coreCount ?? 0;
              const isFollowup = coreCutoff > 0 && idx >= coreCutoff;
              return (
                <span key={`${it.id}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  {coreCutoff > 0 && idx === coreCutoff && <span className="pinned-item-sep" title="后3件高胜率补装推荐" />}
                  <ItemChipWithTooltip
                    item={it}
                    meta={itemMeta?.[String(it.id)]}
                    variant="compact"
                    className={isFollowup ? 'is-followup' : ''}
                  />
                </span>
              );
            })}
          </div>

          {(activeOption?.optionalItems?.length ?? 0) > 0 && (
            <div className="pinned-sub-items">
              <span className="pinned-gear-tag opt">备选</span>
              {activeOption?.optionalItems?.slice(0, 3).map((it, idx) => (
                <ItemChipWithTooltip
                  key={`opt-${it.id}-${idx}`}
                  item={it}
                  meta={itemMeta?.[String(it.id)]}
                  variant="compact"
                />
              ))}
            </div>
          )}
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

      {spellReminder && (
        <div className={`spell-reminder-bar ${spellReminder.status}`}>
          <div className="spell-reminder-left">
            <span className="spell-reminder-headline">{spellReminder.headline}</span>
            {typeof spellReminder.winRate === 'number' && (
              <span className="spell-reminder-wr">胜率 {(spellReminder.winRate * 100).toFixed(1)}%</span>
            )}
          </div>
          <div className="spell-reminder-right">
            {spellReminder.status === 'mismatch' && (
              <>
                <span className="spell-mini-row" title="当前已带召唤师技能">
                  当前
                  {spellReminder.equipped.map((sp) =>
                    sp.iconUrl ? <img key={sp.id} src={sp.iconUrl} alt={sp.name} title={sp.name} /> : null,
                  )}
                </span>
                <span style={{ color: '#fbbf24', fontWeight: 800 }}>→</span>
              </>
            )}
            <span className="spell-mini-row" title="推荐召唤师技能">
              推荐
              {spellReminder.recommended.map((sp) =>
                sp.iconUrl ? <img key={sp.id} src={sp.iconUrl} alt={sp.name} title={sp.name} /> : null,
              )}
            </span>
          </div>
        </div>
      )}

      {fatedWeaponState.active && fatedWeaponRecs.length > 0 && (
        <div className="fated-weapon-bar">
          <div className="fated-weapon-head">
            <span className="fated-weapon-title">⚔ 命定武器适配最佳出装</span>
            <span className="fated-weapon-pill">
              {fatedWeaponState.source === 'picked' ? '已选命运之武器' : '出现命运之武器'}
            </span>
          </div>
          <div className="fated-weapon-list">
            {fatedWeaponRecs.map((it) => (
              <div
                key={`fw-${it.style}-${it.id}`}
                className="fated-weapon-chip"
                title={`${it.style !== '通用' ? `[${it.style}] ` : ''}${it.name} · 胜率 ${(it.winRate * 100).toFixed(1)}% (${it.delta >= 0 ? '+' : ''}${(it.delta * 100).toFixed(1)}%)`}
              >
                <img src={it.iconUrl} alt={it.name} />
                <div className="fated-weapon-meta">
                  <span className="fated-weapon-name">
                    {it.style !== '通用' && <em className="fated-style-tag">{it.style}</em>}
                    {it.name}
                  </span>
                  <span className="fated-weapon-wr">
                    {(it.winRate * 100).toFixed(1)}%{' '}
                    <small className={it.delta >= 0 ? 'pos' : 'neg'}>
                      {it.delta >= 0 ? '+' : ''}
                      {(it.delta * 100).toFixed(1)}%
                    </small>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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
              {isFourCards
                ? '海克斯四选一推荐（点「选这个」自动匹配流派）'
                : '海克斯三选一推荐（点「选这个」自动匹配流派）'}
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

          {rerollAdvice.summary && (
            <div className={`ocr-reroll-banner ${rerollAdvice.verdict}`}>
              {rerollAdvice.summary}
            </div>
          )}

          <div className={`ocr-grid ${isFourCards ? 'cols-4' : ''}`}>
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {typeof ch.rankInRarity === 'number' && (
                        <span className={`ocr-rank-pill ${ch.rankInRarity <= 20 ? 'in-top' : ''}`}>
                          同色 #{ch.rankInRarity}
                        </span>
                      )}
                      {ch.tier && <span className="ocr-tier">{ch.tier}</span>}
                    </div>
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

      <div className="stage-bar">
        <div className="stage-chips">
          {getVisibleAugmentStages(state.currentStage, state.stageRarities).map((st) => {
            const color = state.stageRarities?.[st.stage];
            const isCurrent = state.currentStage === st.stage;
            return (
              <button
                key={st.stage}
                type="button"
                className={`stage-chip ${color ?? 'empty'} ${isCurrent ? 'current' : ''}`}
                onClick={() => {
                  if (color) onSetRarity(color, 'manual');
                  setShowTop20(true);
                }}
                title={`${st.label}（${st.levelHint}）：${color ? RARITY_LABELS[color] : '待识别，点击可查颜色排行'}`}
              >
                <span>{st.label}</span>
                <span className="stage-chip-level">{st.levelHint}</span>
                <span className="stage-chip-color">{color ? RARITY_LABELS[color] : '待定'}</span>
              </button>
            );
          })}
        </div>

        <div className="stage-tools">
          {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => (
            <button
              key={r}
              type="button"
              className={`stage-rarity-btn ${r} ${effectiveRarity === r ? 'active' : ''}`}
              onClick={() => {
                onSetRarity(r, 'manual');
                setShowTop20(true);
              }}
            >
              {RARITY_LABELS[r]}
            </button>
          ))}
          <button
            type="button"
            className={`mini-btn ${showTop20 ? 'active' : ''}`}
            onClick={() => setShowTop20((v) => !v)}
          >
            <Trophy size={11} />
            {showTop20 ? '收起Top20' : '胜率Top20'}
          </button>
        </div>
      </div>

      {showTop20 && (
        <div className={`top20-panel ${effectiveRarity}`}>
          <div className="top20-panel-head">
            <span className="top20-panel-title">
              <Trophy size={13} />
              {champion.zhName} · {RARITY_LABELS[effectiveRarity]}海克斯胜率 Top 20（刷新参考）
            </span>
            <button
              type="button"
              className="cw-tool-btn"
              onClick={() => setShowTop20(false)}
              title="收起 Top 20 榜单"
            >
              <X size={12} />
            </button>
          </div>
          {top20List.length > 0 ? (
            <div className="top20-grid">
              {top20List.map((aug, idx) => {
                const isOffered = state.detectedChoices.some(
                  (c) => String(c.augmentId) === String(aug.id),
                );
                const isPicked = state.pickedAugmentIds.includes(String(aug.id));
                const wrPct = (aug.winRate * 100).toFixed(1);
                const deltaPct = `${aug.delta >= 0 ? '+' : ''}${(aug.delta * 100).toFixed(1)}%`;
                return (
                  <div
                    key={aug.id}
                    className={`top20-row ${idx < 3 ? 'top3' : ''} ${isOffered ? 'offered' : ''} ${isPicked ? 'picked' : ''}`}
                  >
                    <span className="top20-rank">#{idx + 1}</span>
                    <span className="top20-name" title={aug.name}>
                      {aug.name}
                    </span>
                    {isOffered && <span className="top20-tag offered">备选</span>}
                    {!isOffered && isPicked && <span className="top20-tag picked">已选</span>}
                    <span className="top20-wr">{wrPct}%</span>
                    <span className={`top20-delta ${aug.delta >= 0 ? 'pos' : 'neg'}`}>
                      {deltaPct}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="cw-empty" style={{ padding: '8px 0' }}>
              正在加载 {champion.zhName} {RARITY_LABELS[effectiveRarity]}海克斯胜率榜...
            </div>
          )}
        </div>
      )}
    </section>
  );
}
