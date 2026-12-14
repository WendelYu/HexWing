import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  EyeOff,
  Flame,
  Footprints,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getVisibleAugmentStages } from '../../../shared/augmentStages';
import {
  buildPlaystyleOptions,
  isBootItem,
  isFatedWeaponActive,
  resolveActivePlaystyleIndex,
  selectFatedWeaponRecommendations,
} from '../../../shared/buildGuides';
import type {
  AugmentRarity,
  AugmentTier,
  CCHappyAugment,
  ChampionInfo,
  HeroAugmentStat,
  HeroModulesPayload,
  LiveState,
  RaritySource,
} from '../../../shared/types';
import { computeChampionTierGrade } from './ChampionTierHub';
import { ItemChipWithTooltip } from './ItemChipWithTooltip';
import { RichGuideNote } from './RichGuideNote';
import { SkillOrderCard } from './SkillOrderCard';
import { emitToast } from './ToastHost';

interface CustomCanvasViewProps {
  champion: ChampionInfo;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  onRequestModules: (championId: number) => void;
  onBackToTierList?: () => void;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
  onChangeGuide?: (payload: { guideIndex?: number | null; step?: 1 | -1 }) => Promise<void>;
  onRefreshData?: () => Promise<void>;
}

const RARITY_META: Record<AugmentRarity, { label: string; short: string; cls: string }> = {
  prismatic: { label: '棱彩海克斯', short: '棱彩', cls: 'prismatic' },
  gold: { label: '金色海克斯', short: '金色', cls: 'gold' },
  silver: { label: '银色海克斯', short: '银色', cls: 'silver' },
};

const SOURCE_LABEL: Record<RaritySource, string> = {
  none: '',
  screen: '局内自动识别',
  hotkey: '快捷键锁定',
  manual: '手动筛选',
};

const TIER_LABEL: Record<AugmentTier, string> = {
  'S+': '★ 必拿',
  S: 'S 强力',
  A: 'A 优质',
  B: 'B 可选',
  C: '避坑',
};

function normalizeAugName(name: string): string {
  return name.replace(/[\s·・:：\-—!！?？'"“”‘’()（）]/g, '').toLowerCase();
}

function formatSnapshotDate(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}-${m[3]}` : '';
}

export function CustomCanvasView({
  champion,
  modules,
  state,
  onRequestModules,
  onBackToTierList,
  onSetRarity,
  onChangeGuide,
  onRefreshData,
}: CustomCanvasViewProps) {
  const [augTab, setAugTab] = useState<'overview' | AugmentRarity | 'traps'>(
    state.activeRarity ?? 'overview',
  );
  const [query, setQuery] = useState('');
  const [onlyTop, setOnlyTop] = useState(false);
  const [hideLow, setHideLow] = useState(true);
  const [sortBy, setSortBy] = useState<'winRate' | 'delta'>('winRate');
  const [expandedAugKey, setExpandedAugKey] = useState<string | null>(null);
  const [localGuideIdx, setLocalGuideIdx] = useState<number | null>(null);
  const [equipTab, setEquipTab] = useState<'core3' | 'single' | 'boots'>('core3');
  const [copiedBuild, setCopiedBuild] = useState(false);
  const [refreshingData, setRefreshingData] = useState(false);
  const augScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onRequestModules(champion.id);
    setLocalGuideIdx(null);
    setExpandedAugKey(null);
  }, [champion.id, onRequestModules]);

  useEffect(() => {
    if (state.activeRarity) {
      setAugTab(state.activeRarity);
      if (augScrollRef.current) augScrollRef.current.scrollTop = 0;
    }
  }, [state.activeRarity]);

  const aram = modules?.aramhex ?? null;
  const cc = modules?.cchappy ?? null;
  const opgg = modules?.opgg ?? null;
  const itemMeta = modules?.itemMeta;
  const championSpells = modules?.championSpells;
  const defaultGuide = cc?.guides?.[0] ?? null;

  const playstyles = useMemo(() => {
    if (modules?.playstyles && modules.playstyles.length > 0) {
      return modules.playstyles;
    }
    return buildPlaystyleOptions(aram, cc, opgg, itemMeta, {
      preferDataFirst: true,
      includeOpggReference: true,
      championId: champion.id,
      ddragonVersion: modules?.ddragonVersion,
    });
  }, [aram, cc, champion.id, itemMeta, modules?.ddragonVersion, modules?.playstyles, opgg]);

  const isViewingLiveChamp = champion.id === state.currentChampionId;
  const effectiveSelectedIdx =
    isViewingLiveChamp && state.selectedGuideIndex !== null
      ? state.selectedGuideIndex
      : localGuideIdx;

  const activeGuideIdx = useMemo(
    () =>
      resolveActivePlaystyleIndex(
        playstyles,
        effectiveSelectedIdx,
        isViewingLiveChamp ? state.pickedAugmentIds : [],
      ),
    [effectiveSelectedIdx, isViewingLiveChamp, playstyles, state.pickedAugmentIds],
  );

  const activeOption = playstyles[activeGuideIdx] ?? null;

  const handleSelectPlaystyle = (idx: number) => {
    setLocalGuideIdx(idx);
    if (isViewingLiveChamp && onChangeGuide) {
      void onChangeGuide({ guideIndex: idx });
    }
  };

  // Build lookup of CCHappy curated augment notes & icons across all guides for dual-source fusion
  const ccAugmentLookup = useMemo(() => {
    const byId = new Map<string, CCHappyAugment & { isTrapRef?: boolean }>();
    const byName = new Map<string, CCHappyAugment & { isTrapRef?: boolean }>();
    if (!cc) return { byId, byName };
    for (const g of cc.guides) {
      const pools: Array<{ arr: CCHappyAugment[]; trap?: boolean }> = [
        { arr: g.prismaticAugments },
        { arr: g.goldAugments },
        { arr: g.silverAugments },
        { arr: g.trapAugments, trap: true },
      ];
      for (const p of pools) {
        for (const a of p.arr) {
          const entry = { ...a, isTrapRef: p.trap };
          const idKey = String(a.id);
          const nmKey = normalizeAugName(a.name);
          if (!byId.has(idKey) || (!byId.get(idKey)?.gameplay && a.gameplay)) {
            byId.set(idKey, entry);
          }
          if (nmKey && (!byName.has(nmKey) || (!byName.get(nmKey)?.gameplay && a.gameplay))) {
            byName.set(nmKey, entry);
          }
        }
      }
    }
    return { byId, byName };
  }, [cc]);

  const offeredIds = useMemo(
    () => new Set(state.detectedChoices.map((c) => String(c.augmentId))),
    [state.detectedChoices],
  );

  const filterAugments = (list: HeroAugmentStat[]) => {
    const q = query.trim().toLowerCase();
    const out = list.filter((a) => {
      if (hideLow && a.lowSample && !offeredIds.has(String(a.id))) return false;
      if (onlyTop && a.tier !== 'S+' && a.tier !== 'S' && !offeredIds.has(String(a.id))) return false;
      if (q) {
        const ccMatch =
          ccAugmentLookup.byId.get(String(a.id)) ??
          ccAugmentLookup.byName.get(normalizeAugName(a.name));
        const noteText = (ccMatch?.gameplay || ccMatch?.description || '').toLowerCase();
        if (!a.name.toLowerCase().includes(q) && !noteText.includes(q)) return false;
      }
      return true;
    });
    return [...out].sort((a, b) =>
      sortBy === 'delta' ? b.delta - a.delta : b.winRate - a.winRate,
    );
  };

  const activeRarityList = useMemo(() => {
    if (!aram || augTab === 'overview' || augTab === 'traps') return [];
    return filterAugments(aram.augments[augTab] ?? []);
  }, [aram, augTab, hideLow, onlyTop, query, sortBy, ccAugmentLookup, offeredIds]);

  const dataTraps = useMemo(() => {
    if (!aram) return [];
    const all = [
      ...aram.augments.prismatic,
      ...aram.augments.gold,
      ...aram.augments.silver,
    ];
    return all
      .filter((a) => !a.lowSample && (a.isTrap || a.tier === 'C' || a.delta <= -0.03))
      .sort((a, b) => a.delta - b.delta)
      .slice(0, 16);
  }, [aram]);

  const fatedState = useMemo(
    () => isFatedWeaponActive(state.detectedChoices, state.pickedAugmentIds),
    [state.detectedChoices, state.pickedAugmentIds],
  );
  const fatedRecs = useMemo(
    () => selectFatedWeaponRecommendations(aram?.fatedWeaponItems, 4),
    [aram?.fatedWeaponItems],
  );

  const heroGrade = computeChampionTierGrade(champion);
  const topSpellCombo = aram?.spells?.[0] ?? null;
  const splashUrl = `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${champion.alias}_0.jpg`;

  // Split activeOption items into non-boot Core (1..3) and Follow-ups (4..6) so boots stay cleanly in the Boots slot
  const { coreTimelineItems, followupTimelineItems } = useMemo(() => {
    if (!activeOption) return { coreTimelineItems: [], followupTimelineItems: [] };
    const nonBoots = activeOption.items.filter(
      (it) => !isBootItem(it.id, itemMeta?.[String(it.id)]?.types),
    );
    const cutoff =
      activeOption.coreCount && activeOption.coreCount > 0
        ? Math.min(activeOption.coreCount, nonBoots.length)
        : Math.min(3, nonBoots.length);
    return {
      coreTimelineItems: nonBoots.slice(0, cutoff),
      followupTimelineItems: nonBoots.slice(cutoff, 6),
    };
  }, [activeOption, itemMeta]);

  const handleCopyBuild = async () => {
    if (!activeOption) return;
    const bootName = activeOption.boots?.[0]?.name;
    const itemNames = [...coreTimelineItems, ...followupTimelineItems]
      .map((i) => i.name)
      .join(' → ');
    const skillStr = activeOption.skillPriority?.length
      ? `${activeOption.skillText} (${activeOption.skillPriority.join('>')})`
      : activeOption.skillText;
    const summary = [
      `【${champion.zhName} · ${activeOption.name}】`,
      skillStr ? `加点：${skillStr}` : '',
      bootName ? `鞋子：${bootName}` : '',
      itemNames ? `出装：${itemNames}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedBuild(true);
      emitToast('已复制出装与加点方案到剪贴板', 'success');
      window.setTimeout(() => setCopiedBuild(false), 1800);
    } catch {
      emitToast('复制失败，请手动选中复制', 'gold');
    }
  };

  const handleRefresh = async () => {
    if (!onRefreshData || refreshingData) return;
    setRefreshingData(true);
    try {
      await onRefreshData();
      emitToast('已同步最新版本海克斯、出装与加点数据', 'success');
    } catch (err) {
      emitToast(err instanceof Error ? err.message : '同步数据失败', 'gold');
    } finally {
      setRefreshingData(false);
    }
  };

  const renderMergedAugmentRow = (aug: HeroAugmentStat, idx: number) => {
    const ccInfo =
      ccAugmentLookup.byId.get(String(aug.id)) ??
      ccAugmentLookup.byName.get(normalizeAugName(aug.name));
    const note = ccInfo?.gameplay || ccInfo?.description || '';
    const rowKey = `${aug.rarity}-${aug.id}`;
    const isExpanded = expandedAugKey === rowKey;
    const isOffered = offeredIds.has(String(aug.id));
    const wrPct = (aug.winRate * 100).toFixed(1);
    const deltaPct = (aug.delta * 100).toFixed(1);
    const pos = aug.delta >= 0;
    const barPct = Math.min(100, Math.max(8, ((aug.winRate * 100 - 40) / 24) * 100));
    const tierCls =
      aug.tier === 'S+'
        ? 'tier-sp'
        : aug.tier === 'S'
          ? 'tier-s'
          : aug.tier === 'A'
            ? 'tier-a'
            : aug.tier === 'B'
              ? 'tier-b'
              : 'tier-c';

    return (
      <div
        key={rowKey}
        className={`wb-aug-card ${RARITY_META[aug.rarity].cls} ${isOffered ? 'offered-highlight' : ''} ${note ? 'has-note' : ''}`}
      >
        <div
          className="wb-aug-main"
          role={note ? 'button' : undefined}
          tabIndex={note ? 0 : undefined}
          onClick={() => note && setExpandedAugKey(isExpanded ? null : rowKey)}
          onKeyDown={(e) => {
            if (note && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setExpandedAugKey(isExpanded ? null : rowKey);
            }
          }}
        >
          <div className="wb-aug-left">
            <span className={`aug-rank ${idx < 3 ? 'top3' : ''}`}>#{idx + 1}</span>
            {ccInfo?.iconUrl && (
              <img src={ccInfo.iconUrl} alt={aug.name} className="wb-aug-icon" loading="lazy" />
            )}
            <div className="aug-title-col">
              <div className="aug-name-line">
                <span className={`aug-tier-badge ${tierCls}`}>{TIER_LABEL[aug.tier]}</span>
                <span className="aug-name">{aug.name}</span>
                {ccInfo && !ccInfo.isTrapRef && (
                  <span className="wb-pro-tag">
                    {ccInfo.isMustPick ? '高玩必拿' : '攻略推荐'}
                  </span>
                )}
                {ccInfo?.isTrapRef && <span className="wb-trap-tag">高玩避坑</span>}
                {isOffered && <span className="top20-tag offered">当前出现</span>}
                {aug.lowSample && <span className="aug-low-tag">样本少</span>}
              </div>
              <div className="aug-games">
                <span>
                  {aug.games >= 10000 ? `${(aug.games / 10000).toFixed(1)}万局` : `${aug.games}局`}
                </span>
                {note && (
                  <span className="wb-note-hint">
                    · 实战解析 {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="aug-card-right">
            <div className="aug-stat-nums">
              <span
                className={`aug-wr ${
                  aug.winRate >= 0.55 ? 'top' : aug.winRate >= 0.5 ? 'good' : 'muted'
                }`}
              >
                {wrPct}%
              </span>
              <span className={`aug-delta ${pos ? 'pos' : 'neg'}`}>
                {pos ? `+${deltaPct}%` : `${deltaPct}%`}
              </span>
            </div>
            <div className="aug-mini-bar">
              <div
                className={`aug-mini-fill ${pos ? (aug.tier === 'S+' ? 'sp' : 'pos') : 'neg'}`}
                style={{ width: `${barPct}%` }}
              />
            </div>
          </div>
        </div>

        {isExpanded && note && (
          <div className="wb-aug-note">
            <RichGuideNote text={note} />
          </div>
        )}
      </div>
    );
  };

  const snapLabel = formatSnapshotDate(aram?.snapshotAt);

  return (
    <div className="wb-shell">
      {/* Cinematic Splash Hero Header */}
      <div className="wb-hero-header has-splash">
        <div
          className="wb-hero-splash-bg"
          style={{ backgroundImage: `url(${splashUrl})` }}
          aria-hidden="true"
        />
        <div className="wb-hero-left">
          {onBackToTierList && (
            <button
              type="button"
              className="mini-btn wb-back-btn"
              onClick={onBackToTierList}
              title="返回全英雄海克斯梯度榜"
            >
              <ArrowLeft size={13} />
              <span>梯度榜</span>
            </button>
          )}
          <div className="wb-hero-avatar-wrap">
            <img className="wb-hero-avatar" src={champion.iconUrl} alt={champion.zhName} />
            <span className={`wb-avatar-grade ${heroGrade.toLowerCase()}`}>{heroGrade}</span>
          </div>
          <div className="wb-hero-meta">
            <div className="wb-hero-title-row">
              <h1>{champion.zhName}</h1>
              <span className="wb-hero-subtitle">{champion.zhTitle}</span>
              {activeOption?.skillText && (
                <span className="cw-skill-chip">{activeOption.skillText}</span>
              )}
              {aram?.patch && (
                <span className="wb-fresh-pill" title="已接入 Riot Data Dragon + AramHex 国服 + OP.GG 三核自动版本同步">
                  <span className="wb-fresh-dot" />
                  Patch {aram.patch}
                  {snapLabel ? ` · ${snapLabel}` : ''}
                </span>
              )}
            </div>
            <div className="wb-hero-metrics">
              <span>
                国服胜率{' '}
                <b className={(champion.winRate ?? 0.5) >= 0.5 ? 'pos' : 'neg'}>
                  {champion.winRate !== undefined ? `${(champion.winRate * 100).toFixed(2)}%` : '--'}
                </b>
              </span>
              {champion.rank && (
                <span>
                  全英雄排名 <b>#{champion.rank}</b>
                </span>
              )}
              {champion.games && (
                <span>
                  英雄样本{' '}
                  <b>
                    {champion.games >= 10000
                      ? `${(champion.games / 10000).toFixed(1)}万场`
                      : `${champion.games}场`}
                  </b>
                </span>
              )}
              {aram?.totalMatches && (
                <span>
                  版本总样本 <b>{(aram.totalMatches / 10000).toFixed(0)}万局</b>
                </span>
              )}
              {opgg?.patch && <span>OP.GG 加点 v{opgg.patch}</span>}
            </div>
          </div>
        </div>

        <div className="wb-hero-right">
          {topSpellCombo && (
            <div className="wb-hero-spells">
              <span className="wb-spells-label">
                最佳召唤师技能 ({(topSpellCombo.winRate * 100).toFixed(1)}%)
              </span>
              <div className="wb-spells-icons">
                {topSpellCombo.spells.map((s) => (
                  <span key={s.id} className="spell-pill">
                    {s.iconUrl && <img src={s.iconUrl} alt={s.name} />}
                    <span>{s.name}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {onRefreshData && (
            <button
              type="button"
              className="mini-btn wb-refresh-btn"
              disabled={refreshingData}
              onClick={() => void handleRefresh()}
              title="立即在线同步最新版本数据"
            >
              <RefreshCw size={12} className={refreshingData ? 'spin' : ''} />
              <span>{refreshingData ? '同步中' : '刷新版本'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Responsive Workbench */}
      <div className="wb-grid">
        {/* LEFT COLUMN: Dual-Source Augment Intelligence Center */}
        <section className="home-card wb-col-augments">
          <div className="wb-card-head">
            <div className="wb-card-title">
              <Sparkles size={15} color="#c8aa6e" />
              <strong>海克斯强化双核决策榜</strong>
              <span>融合国服千万局胜率 + 高玩图文实战解析</span>
            </div>
            {state.activeRarity && (
              <div className={`detected-pill ${RARITY_META[state.activeRarity].cls}`}>
                <span>
                  {SOURCE_LABEL[state.raritySource] || '已锁定'}：
                  {RARITY_META[state.activeRarity].short}
                </span>
                <button type="button" onClick={() => onSetRarity(null, 'manual')}>
                  <X size={12} />
                </button>
              </div>
            )}
          </div>

          <div className="stage-chips">
            {getVisibleAugmentStages(state.currentStage, state.stageRarities).map((st) => {
              const c = state.stageRarities?.[st.stage];
              const isCur = state.currentStage === st.stage;
              return (
                <button
                  key={st.stage}
                  type="button"
                  className={`stage-chip ${c ?? 'empty'} ${isCur ? 'current' : ''}`}
                  onClick={() => {
                    if (c) {
                      setAugTab(c);
                      onSetRarity(c, 'manual');
                    }
                  }}
                  title={`${st.label}（${st.levelHint}）：${c ? RARITY_META[c].label : '待局内识别'}`}
                >
                  <span>{st.shortLabel}</span>
                  <span className="stage-chip-color">{c ? RARITY_META[c].short : '-'}</span>
                </button>
              );
            })}
          </div>

          <div className="wb-aug-tabs">
            <button
              type="button"
              className={`rarity-tab overview ${augTab === 'overview' ? 'active' : ''}`}
              onClick={() => setAugTab('overview')}
            >
              <span className="rarity-tab-name">智能总览</span>
            </button>
            {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => (
              <button
                key={r}
                type="button"
                className={`rarity-tab ${RARITY_META[r].cls} ${augTab === r ? 'active' : ''}`}
                onClick={() => setAugTab(r)}
              >
                <span className="rarity-tab-name">
                  {state.activeRarity === r && <Sparkles size={11} />}
                  {RARITY_META[r].short}
                </span>
                <span className="rarity-tab-count">{aram?.augments[r]?.length ?? 0}</span>
              </button>
            ))}
            <button
              type="button"
              className={`rarity-tab trap-tab ${augTab === 'traps' ? 'active' : ''}`}
              onClick={() => setAugTab('traps')}
            >
              <span className="rarity-tab-name">
                <ShieldAlert size={11} />
                避坑指南
              </span>
            </button>
          </div>

          {augTab !== 'traps' && (
            <div className="cw-mini-toolbar">
              <div className="native-search-wrap" style={{ flex: 1 }}>
                <Search size={13} className="native-search-icon" style={{ top: 8 }} />
                <input
                  className="field-input"
                  style={{ height: 30, fontSize: 12, paddingLeft: 28, paddingRight: 24 }}
                  placeholder="搜索海克斯名称或机制关键词..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    className="native-clear-btn"
                    style={{ top: 5 }}
                    onClick={() => setQuery('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className={`mini-btn ${onlyTop ? 'active' : ''}`}
                onClick={() => setOnlyTop((v) => !v)}
              >
                <Flame size={11} />
                只看S+/S
              </button>
              <button
                type="button"
                className={`mini-btn ${sortBy === 'delta' ? 'active' : ''}`}
                onClick={() => setSortBy((s) => (s === 'winRate' ? 'delta' : 'winRate'))}
              >
                <ArrowUpDown size={11} />
                {sortBy === 'winRate' ? '按胜率' : '按提升'}
              </button>
              <button
                type="button"
                className={`mini-btn ${hideLow ? 'active' : ''}`}
                onClick={() => setHideLow((v) => !v)}
              >
                <EyeOff size={11} />
                滤低样本
              </button>
            </div>
          )}

          <div className="wb-aug-scroll" ref={augScrollRef}>
            {!aram ? (
              <div className="cw-empty">正在加载海克斯大数据...</div>
            ) : augTab === 'overview' ? (
              <div className="overview-sections">
                {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => {
                  const top = filterAugments(aram.augments[r]).slice(0, 6);
                  if (top.length === 0) return null;
                  return (
                    <div key={r} className="overview-section">
                      <div className="overview-section-head">
                        <span className={`overview-title ${RARITY_META[r].cls}`}>
                          {RARITY_META[r].label} · Top 推荐
                        </span>
                        <button type="button" className="mini-btn" onClick={() => setAugTab(r)}>
                          查看全部 ({aram.augments[r].length})
                        </button>
                      </div>
                      <div className="wb-aug-list">
                        {top.map((a, i) => renderMergedAugmentRow(a, i))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : augTab === 'traps' ? (
              <div className="overview-sections">
                {(defaultGuide?.trapAugments?.length ?? 0) > 0 && (
                  <div className="overview-section">
                    <div className="overview-section-head">
                      <span className="overview-title" style={{ color: '#fca5a5' }}>
                        ⚠ 高玩实测陷阱与特殊机制提醒
                      </span>
                    </div>
                    <div className="cw-cc-aug-list">
                      {defaultGuide!.trapAugments.map((trap, idx) => (
                        <div key={`${trap.id}-${idx}`} className="cw-cc-aug-item trap">
                          <div className="cw-cc-aug-head" style={{ cursor: 'default' }}>
                            <div className="cw-cc-aug-left">
                              <AlertTriangle size={13} color="#f87171" />
                              {trap.iconUrl && (
                                <img src={trap.iconUrl} alt={trap.name} className="cw-cc-aug-icon" />
                              )}
                              <span className="cw-cc-aug-name">{trap.name}</span>
                            </div>
                          </div>
                          {(trap.gameplay || trap.description) && (
                            <div className="cw-cc-aug-note">
                              <RichGuideNote text={trap.gameplay || trap.description || ''} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="overview-section">
                  <div className="overview-section-head">
                    <span className="overview-title" style={{ color: '#fda4af' }}>
                      国服大数据低胜率避坑海克斯（选后显著掉胜率）
                    </span>
                  </div>
                  <div className="wb-aug-list">
                    {dataTraps.map((a, i) => renderMergedAugmentRow(a, i))}
                    {dataTraps.length === 0 && (
                      <div className="cw-empty">该英雄暂无明显负收益陷阱海克斯</div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="wb-aug-list">
                {activeRarityList.map((a, i) => renderMergedAugmentRow(a, i))}
                {activeRarityList.length === 0 && (
                  <div className="cw-empty">无匹配的海克斯强化，请尝试放宽筛选条件</div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Verified Skill Matrix + 3-Source Coherent Build Progression + Fated Weapon + Equipment Big Data */}
        <div className="wb-col-builds">
          {/* 1. Flagship Interactive Skill Order Matrix Card */}
          <SkillOrderCard
            activeOption={activeOption}
            opgg={opgg}
            championSpells={championSpells}
            playerLevel={isViewingLiveChamp ? state.playerLevel : null}
          />

          {/* 2. Flagship 3-Source Visual Build Progression Workbench */}
          <section className="home-card wb-build-card">
            <div className="wb-card-head">
              <div className="wb-card-title">
                <Swords size={15} color="#2dd4bf" />
                <strong>三核融合推荐出装路线</strong>
                <span>按 {state.hotkeys?.cycleBuild || 'Alt+E'} 与悬浮窗实时同步</span>
              </div>
              {activeOption && (
                <button
                  type="button"
                  className={`mini-btn ${copiedBuild ? 'active' : ''}`}
                  onClick={() => void handleCopyBuild()}
                  title="一键复制当前出装与加点文字摘要"
                >
                  {copiedBuild ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedBuild ? '已复制' : '复制方案'}</span>
                </button>
              )}
            </div>

            {!aram && !cc && !opgg ? (
              <div className="cw-empty">正在融合国服大数据、OP.GG 与高玩攻略...</div>
            ) : activeOption ? (
              <div className="wb-build-body">
                {/* Playstyle Switcher Pills */}
                {playstyles.length > 1 && (
                  <div className="bp-style-tabs">
                    {playstyles.map((opt, idx) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`bp-style-tab src-${opt.source} ${idx === activeGuideIdx ? 'active' : ''}`}
                        onClick={() => handleSelectPlaystyle(idx)}
                      >
                        <span className={`bp-src-dot src-${opt.source}`} />
                        <span className="bp-style-name">{opt.name}</span>
                        {typeof opt.winRate === 'number' && !opt.name.includes('%') && (
                          <em className="bp-style-wr">{(opt.winRate * 100).toFixed(1)}%</em>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {/* Active Playstyle Meta Strip */}
                <div className="bp-meta-strip">
                  <span className={`bp-source-badge src-${activeOption.source}`}>
                    {activeOption.sourceLabel}
                  </span>
                  {typeof activeOption.winRate === 'number' && (
                    <span className="bp-meta-stat">
                      方案胜率 <b className={activeOption.winRate >= 0.5 ? 'pos' : ''}>{(activeOption.winRate * 100).toFixed(1)}%</b>
                    </span>
                  )}
                  {typeof activeOption.pickRate === 'number' && activeOption.pickRate > 0 && (
                    <span className="bp-meta-stat">
                      登场 <b>{(activeOption.pickRate * 100).toFixed(1)}%</b>
                    </span>
                  )}
                  {typeof activeOption.games === 'number' && activeOption.games > 0 && (
                    <span className="bp-meta-stat">
                      样本 <b>{activeOption.games >= 10000 ? `${(activeOption.games / 10000).toFixed(1)}万` : activeOption.games}</b>
                    </span>
                  )}
                  {activeOption.spells.length > 0 && (
                    <div className="bp-meta-spells">
                      {activeOption.spells.map((sp) => (
                        <span key={String(sp.id)} className="spell-pill">
                          {sp.iconUrl && <img src={sp.iconUrl} alt={sp.name} />}
                          <span>{sp.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {activeOption.notes && (
                  <div className="cw-guide-notes">
                    <RichGuideNote text={`**实战贴士：** ${activeOption.notes}`} />
                  </div>
                )}

                {/* Row 1: Starting Items + Recommended Boots Side-by-Side */}
                {((activeOption.startingItems?.length ?? 0) > 0 ||
                  activeOption.startingTip ||
                  (activeOption.boots?.length ?? 0) > 0) && (
                  <div className="bp-dual-row">
                    {((activeOption.startingItems?.length ?? 0) > 0 || activeOption.startingTip) && (
                      <div className="bp-stage-box">
                        <div className="bp-stage-head">
                          <span className="bp-stage-tag start">出门装</span>
                          {activeOption.startingTip && (
                            <span className="bp-stage-sub">{activeOption.startingTip}</span>
                          )}
                        </div>
                        {(activeOption.startingItems?.length ?? 0) > 0 && (
                          <div className="bp-chips-wrap">
                            {activeOption.startingItems!.map((it, idx) => (
                              <ItemChipWithTooltip
                                key={`st-${it.id}-${idx}`}
                                item={it}
                                meta={itemMeta?.[String(it.id)]}
                                variant="starter"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {(activeOption.boots?.length ?? 0) > 0 && (
                      <div className="bp-stage-box">
                        <div className="bp-stage-head">
                          <span className="bp-stage-tag boot">
                            <Footprints size={10} /> 推荐鞋子
                          </span>
                          <span className="bp-stage-sub">按胜率与选用优选</span>
                        </div>
                        <div className="bp-chips-wrap">
                          {activeOption.boots!.slice(0, 3).map((bt, idx) => (
                            <ItemChipWithTooltip
                              key={`bt-${bt.id}-${idx}`}
                              item={bt}
                              meta={itemMeta?.[String(bt.id)]}
                              orderBadge={idx === 0 ? '首推' : undefined}
                              variant="boot"
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Row 2: Ordered Core 1 -> 2 -> 3 Progression */}
                {coreTimelineItems.length > 0 && (
                  <div className="bp-stage-box is-core">
                    <div className="bp-stage-head">
                      <span className="bp-stage-tag core">核心出装顺序</span>
                      <span className="bp-stage-sub">
                        已自动过滤互斥被动（双耀光/双穿甲/双救主）与跨定位错配装备
                      </span>
                    </div>
                    <div className="bp-timeline">
                      {coreTimelineItems.map((it, idx) => (
                        <div key={`core-${it.id}-${idx}`} className="bp-timeline-step">
                          {idx > 0 && <ChevronRight size={14} className="bp-timeline-arrow" />}
                          <ItemChipWithTooltip
                            item={it}
                            meta={itemMeta?.[String(it.id)]}
                            orderBadge={`第${idx + 1}件`}
                            variant="core"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Row 3: Coherent Late-Game Follow-Ups (4th -> 5th -> 6th) */}
                {followupTimelineItems.length > 0 && (
                  <div className="bp-stage-box">
                    <div className="bp-stage-head">
                      <span className="bp-stage-tag followup">后期补强成装</span>
                      <span className="bp-stage-sub">同体系高胜率平滑衔接</span>
                    </div>
                    <div className="bp-chips-wrap">
                      {followupTimelineItems.map((it, idx) => (
                        <ItemChipWithTooltip
                          key={`fl-${it.id}-${idx}`}
                          item={it}
                          meta={itemMeta?.[String(it.id)]}
                          orderBadge={`第${coreTimelineItems.length + idx + 1}件`}
                          variant="followup"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Row 4: Situational Tactical Counters */}
                {(activeOption.optionalItems?.length ?? 0) > 0 && (
                  <div className="bp-stage-box">
                    <div className="bp-stage-head">
                      <span className="bp-stage-tag opt">局势针对备选</span>
                      <span className="bp-stage-sub">依敌方阵容灵活替换（重伤/解控/保命/穿透）</span>
                    </div>
                    <div className="bp-chips-wrap">
                      {activeOption.optionalItems!.map((it, idx) => (
                        <ItemChipWithTooltip
                          key={`opt-${it.id}-${idx}`}
                          item={it}
                          meta={itemMeta?.[String(it.id)]}
                          variant="optional"
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="cw-empty">该英雄暂以国服大数据装备推荐为主（见下方榜单）</div>
            )}
          </section>

          {/* 3. Fated Weapon Optimal Adaptation Card */}
          {fatedRecs.length > 0 && (
            <section className={`home-card wb-fated-card ${fatedState.active ? 'is-live' : ''}`}>
              <div className="fated-weapon-head">
                <span className="fated-weapon-title">⚔ 命定武器（命运之武器）专属最佳适配装</span>
                {fatedState.active && (
                  <span className="fated-weapon-pill">
                    {fatedState.source === 'picked' ? '已选生效中' : '当前选卡出现'}
                  </span>
                )}
              </div>
              <div className="fated-weapon-list" style={{ marginTop: 8 }}>
                {fatedRecs.map((it) => (
                  <div key={`wb-fw-${it.style}-${it.id}`} className="fated-weapon-chip">
                    <img src={it.iconUrl} alt={it.name} loading="lazy" />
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
            </section>
          )}

          {/* 4. Big-Data Core 3-Item Combos, Top Single Items & Boots */}
          <section className="home-card wb-equip-card">
            <div className="wb-card-head">
              <div className="wb-card-title">
                <Layers size={15} color="#0ac8b9" />
                <strong>国服高胜率装备大数据</strong>
              </div>
              <div className="wb-equip-tabs">
                <button
                  type="button"
                  className={`mini-btn ${equipTab === 'core3' ? 'active' : ''}`}
                  onClick={() => setEquipTab('core3')}
                >
                  核心三件套 ({aram?.coreBuilds.length ?? 0})
                </button>
                <button
                  type="button"
                  className={`mini-btn ${equipTab === 'single' ? 'active' : ''}`}
                  onClick={() => setEquipTab('single')}
                >
                  综合强力单件 ({aram?.topItems.length ?? 0})
                </button>
                {(aram?.boots?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    className={`mini-btn ${equipTab === 'boots' ? 'active' : ''}`}
                    onClick={() => setEquipTab('boots')}
                  >
                    鞋子胜率 ({aram?.boots?.length ?? 0})
                  </button>
                )}
              </div>
            </div>

            {!aram ? (
              <div className="cw-empty">正在加载装备统计...</div>
            ) : equipTab === 'core3' ? (
              <div className="core-builds-box">
                {aram.coreBuilds.map((b, idx) => (
                  <div key={idx} className="core-build-row">
                    <div className="bp-timeline">
                      <span className="cw-core-tag">#{idx + 1}</span>
                      {b.items.map((item, iIdx) => (
                        <div key={`${item.id}-${iIdx}`} className="bp-timeline-step">
                          {iIdx > 0 && <ChevronRight size={13} className="bp-timeline-arrow" />}
                          <ItemChipWithTooltip
                            item={item}
                            meta={itemMeta?.[String(item.id)]}
                            variant="core"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="core-build-stats">
                      <span className={`core-build-wr ${b.winRate >= 0.52 ? 'top' : ''}`}>
                        {(b.winRate * 100).toFixed(1)}%
                      </span>
                      <span className="core-build-pick">
                        登场 {(b.pickRate * 100).toFixed(1)}% ·{' '}
                        {b.games >= 10000 ? `${(b.games / 10000).toFixed(1)}万局` : `${b.games}局`}
                      </span>
                    </div>
                  </div>
                ))}
                {aram.coreBuilds.length === 0 && <div className="cw-empty">暂无三件套统计</div>}
              </div>
            ) : equipTab === 'boots' ? (
              <div className="cw-items-grid">
                {(aram.boots ?? []).map((bt) => {
                  const deltaPct = (bt.delta * 100).toFixed(1);
                  const pos = bt.delta >= 0;
                  return (
                    <div key={bt.id} className="single-item-card">
                      <ItemChipWithTooltip
                        item={bt}
                        meta={itemMeta?.[String(bt.id)]}
                        variant="boot"
                        className="in-grid"
                      />
                      <div className="aug-card-right">
                        <span className={`aug-wr ${bt.winRate >= 0.52 ? 'top' : 'good'}`}>
                          {(bt.winRate * 100).toFixed(1)}%
                        </span>
                        <span className={`aug-delta ${pos ? 'pos' : 'neg'}`}>
                          {pos ? `+${deltaPct}%` : `${deltaPct}%`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="cw-items-grid">
                {aram.topItems.slice(0, 14).map((it) => {
                  const deltaPct = (it.delta * 100).toFixed(1);
                  const pos = it.delta >= 0;
                  return (
                    <div key={it.id} className="single-item-card">
                      <div className="single-item-left">
                        <ItemChipWithTooltip
                          item={it}
                          meta={itemMeta?.[String(it.id)]}
                          variant="compact"
                        />
                        <div style={{ minWidth: 0 }}>
                          <div className="single-item-name">{it.name}</div>
                          <div className="aug-games">
                            {it.games >= 10000 ? `${(it.games / 10000).toFixed(1)}万局` : `${it.games}局`}
                            {typeof it.pickRate === 'number' && ` · 选用 ${(it.pickRate * 100).toFixed(1)}%`}
                          </div>
                        </div>
                      </div>
                      <div className="aug-card-right">
                        <span className={`aug-wr ${it.winRate >= 0.53 ? 'top' : 'good'}`}>
                          {(it.winRate * 100).toFixed(1)}%
                        </span>
                        <span className={`aug-delta ${pos ? 'pos' : 'neg'}`}>
                          {pos ? `+${deltaPct}%` : `${deltaPct}%`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
