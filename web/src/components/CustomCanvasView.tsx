import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Flame,
  Layers,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getVisibleAugmentStages } from '../../../shared/augmentStages';
import { isFatedWeaponActive, selectFatedWeaponRecommendations } from '../../../shared/buildGuides';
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

interface CustomCanvasViewProps {
  champion: ChampionInfo;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  onRequestModules: (championId: number) => void;
  onBackToTierList?: () => void;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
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

export function CustomCanvasView({
  champion,
  modules,
  state,
  onRequestModules,
  onBackToTierList,
  onSetRarity,
}: CustomCanvasViewProps) {
  const [augTab, setAugTab] = useState<'overview' | AugmentRarity | 'traps'>(
    state.activeRarity ?? 'overview',
  );
  const [query, setQuery] = useState('');
  const [onlyTop, setOnlyTop] = useState(false);
  const [hideLow, setHideLow] = useState(true);
  const [sortBy, setSortBy] = useState<'winRate' | 'delta'>('winRate');
  const [expandedAugKey, setExpandedAugKey] = useState<string | null>(null);
  const [guideIdx, setGuideIdx] = useState(0);
  const [equipTab, setEquipTab] = useState<'core3' | 'single'>('core3');
  const augScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onRequestModules(champion.id);
    setGuideIdx(0);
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
  const guides = cc?.guides ?? [];
  const activeGuide = guides.length > 0 ? guides[Math.min(guideIdx, guides.length - 1)] : null;
  const defaultGuide = guides[0] ?? null;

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

  const followUps = useMemo(() => {
    if (!aram) return [];
    return [...aram.topItems].sort((a, b) => {
      if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
      return b.winRate - a.winRate;
    });
  }, [aram]);

  const heroGrade = computeChampionTierGrade(champion);
  const topSpellCombo = aram?.spells?.[0] ?? null;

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
            <span className="aug-rank">#{idx + 1}</span>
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
                    · 含实战解析 {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="aug-card-right">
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
        </div>

        {isExpanded && note && <div className="wb-aug-note">{note}</div>}
      </div>
    );
  };

  const displayStarting =
    activeGuide && activeGuide.startingItems.length > 0
      ? activeGuide.startingItems
      : (defaultGuide?.startingItems ?? []);
  const startingInherited =
    Boolean(activeGuide) && activeGuide!.startingItems.length === 0 && displayStarting.length > 0;
  const displaySpells =
    activeGuide && activeGuide.summonerSpells.length > 0
      ? activeGuide.summonerSpells
      : (defaultGuide?.summonerSpells ?? []);
  const enhance1 = activeGuide?.pentakillFirstSkill || defaultGuide?.pentakillFirstSkill || '';
  const enhance2 = activeGuide?.pentakillSecondSkill || defaultGuide?.pentakillSecondSkill || '';
  const itemGroups = activeGuide?.itemGroups?.filter((grp) => grp.items.length > 0) ?? [];

  return (
    <div className="wb-shell">
      {/* Hero Commercial Summary Header */}
      <div className="wb-hero-header">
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
          <img className="wb-hero-avatar" src={champion.iconUrl} alt={champion.zhName} />
          <div className="wb-hero-meta">
            <div className="wb-hero-title-row">
              <h1>{champion.zhName}</h1>
              <span className="wb-hero-subtitle">{champion.zhTitle}</span>
              <span className={`hw-tier-pill ${heroGrade.toLowerCase()}`}>{heroGrade}</span>
              {cc?.tier && cc.tier !== heroGrade && (
                <span className="cw-tier-chip">攻略 {cc.tier}</span>
              )}
              {defaultGuide?.primarySkill && (
                <span className="cw-skill-chip">
                  主{defaultGuide.primarySkill}副{defaultGuide.secondarySkill || '-'}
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
                  统计样本{' '}
                  <b>
                    {champion.games >= 10000
                      ? `${(champion.games / 10000).toFixed(1)}万场`
                      : `${champion.games}场`}
                  </b>
                </span>
              )}
              {aram?.patch && <span>数据版本 {aram.patch}</span>}
            </div>
          </div>
        </div>

        {topSpellCombo && (
          <div className="wb-hero-spells">
            <span className="wb-spells-label">
              推荐技能 ({(topSpellCombo.winRate * 100).toFixed(1)}%)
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
      </div>

      {/* Main 2-Column Responsive Workbench */}
      <div className="wb-grid">
        {/* LEFT COLUMN: Dual-Source Augment Intelligence Center */}
        <section className="home-card wb-col-augments">
          <div className="wb-card-head">
            <div className="wb-card-title">
              <Sparkles size={15} color="#c8aa6e" />
              <strong>海克斯强化双核决策榜</strong>
              <span>融合国服百万局真实胜率 + 高玩实战玩法解析</span>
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
                              {trap.gameplay || trap.description}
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

        {/* RIGHT COLUMN: Playstyle Builds, Fated Weapon & Equipment Meta */}
        <div className="wb-col-builds">
          {/* Playstyle & Skill Build Card */}
          <section className="home-card wb-build-card">
            <div className="wb-card-head">
              <div className="wb-card-title">
                <Swords size={15} color="#2dd4bf" />
                <strong>实战流派出装与强化技能</strong>
                <span>局内按 {state.hotkeys?.cycleBuild || 'Alt+E'} 可同步切换悬浮窗流派</span>
              </div>
            </div>

            {!cc && !aram ? (
              <div className="cw-empty">正在加载英雄出装攻略...</div>
            ) : activeGuide ? (
              <div className="wb-build-body">
                {guides.length > 1 && (
                  <div className="cw-guide-tabs">
                    {guides.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`mini-btn ${idx === guideIdx ? 'active' : ''}`}
                        onClick={() => setGuideIdx(idx)}
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                )}

                {(enhance1 || enhance2) && (
                  <div className="cw-enhance-banner">
                    <span className="cw-enhance-title">⚡ 五杀摇滚强化技能推荐</span>
                    <div className="cw-enhance-keys">
                      {enhance1 && (
                        <span className="cw-enhance-key">
                          1级强化 <b>{enhance1}</b>
                        </span>
                      )}
                      {enhance2 && (
                        <span className="cw-enhance-key">
                          18级强化 <b>{enhance2}</b>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="cw-cc-build-meta">
                  {activeGuide.primarySkill && (
                    <span className="cw-skill-chip">
                      常规加点 主{activeGuide.primarySkill}副{activeGuide.secondarySkill || '-'}
                    </span>
                  )}
                  {displaySpells.map((sp) => (
                    <span key={sp.id} className="spell-pill">
                      {sp.iconUrl && <img src={sp.iconUrl} alt={sp.name} />}
                      <span>{sp.name}</span>
                    </span>
                  ))}
                </div>

                {activeGuide.notes && <div className="cw-guide-notes">实战贴士：{activeGuide.notes}</div>}

                {displayStarting.length > 0 && (
                  <div className="cw-item-row">
                    <span className="cw-row-label">{startingInherited ? '出门(参考)' : '出门装'}</span>
                    <div className="cw-item-chips">
                      {displayStarting.map((it) => (
                        <div key={it.id} className="core-item-chip" title={it.description || it.name}>
                          <img src={it.iconUrl} alt={it.name} className="core-item-icon" loading="lazy" />
                          <span className="core-item-name">{it.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {itemGroups.length > 0 ? (
                  itemGroups.map((grp) => (
                    <div key={grp.id} className="cw-group-box">
                      <div className="cw-group-head">{grp.title}</div>
                      <div className="cw-item-chips">
                        {grp.items.map((it, idx) => (
                          <div key={`${it.id}-${idx}`} className="cw-item-with-tip">
                            <div className="core-item-chip" title={it.tip || it.description || it.name}>
                              <img src={it.iconUrl} alt={it.name} className="core-item-icon" loading="lazy" />
                              <span className="core-item-name">{it.name}</span>
                            </div>
                            {it.tip && <span className="cw-item-tip">{it.tip}</span>}
                          </div>
                        ))}
                      </div>
                      {grp.optionalItems.length > 0 && (
                        <div className="cw-item-row" style={{ marginTop: 6 }}>
                          <span className="cw-row-label">{grp.optionalTitle || '备选装'}</span>
                          <div className="cw-item-chips">
                            {grp.optionalItems.map((it, idx) => (
                              <div key={`${it.id}-${idx}`} className="core-item-chip" title={it.description || it.name}>
                                <img src={it.iconUrl} alt={it.name} className="core-item-icon" loading="lazy" />
                                <span className="core-item-name">{it.name}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <>
                    {activeGuide.coreItems.length > 0 && (
                      <div className="cw-item-row">
                        <span className="cw-row-label">核心六神</span>
                        <div className="cw-item-chips">
                          {activeGuide.coreItems.map((it) => (
                            <div key={it.id} className="core-item-chip" title={it.description || it.name}>
                              <img src={it.iconUrl} alt={it.name} className="core-item-icon" loading="lazy" />
                              <span className="core-item-name">{it.name}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeGuide.optionalItems.length > 0 && (
                      <div className="cw-item-row">
                        <span className="cw-row-label">针对备选</span>
                        <div className="cw-item-chips">
                          {activeGuide.optionalItems.map((it) => (
                            <div key={it.id} className="core-item-chip" title={it.description || it.name}>
                              <img src={it.iconUrl} alt={it.name} className="core-item-icon" loading="lazy" />
                              <span className="core-item-name">{it.name}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="cw-empty">该英雄暂以国服大数据三件套推荐为主（见下方榜单）</div>
            )}
          </section>

          {/* Fated Weapon Optimal Adaptation Card */}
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

          {/* Big-Data Core 3-Item Combos & Top Single Items */}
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
                  高胜率单件 ({aram?.topItems.length ?? 0})
                </button>
              </div>
            </div>

            {!aram ? (
              <div className="cw-empty">正在加载装备统计...</div>
            ) : equipTab === 'core3' ? (
              <div className="core-builds-box">
                {aram.coreBuilds.map((b, idx) => {
                  const coreIds = new Set(b.items.map((x) => String(x.id)));
                  const coreNames = new Set(b.items.map((x) => x.name));
                  const extras = followUps
                    .filter((it) => !coreIds.has(String(it.id)) && !coreNames.has(it.name))
                    .slice(0, 3);
                  return (
                    <div key={idx} className="core-build-row">
                      <div className="core-build-items" style={{ flexWrap: 'wrap' }}>
                        <span className="cw-core-tag">核心{b.items.length}件</span>
                        {b.items.map((item) => (
                          <div key={item.id} className="core-item-chip" title={item.name}>
                            <img src={item.iconUrl} alt={item.name} className="core-item-icon" loading="lazy" />
                            <span className="core-item-name">{item.name}</span>
                          </div>
                        ))}
                        {extras.length > 0 && (
                          <>
                            <span className="cw-core-tag followup">推荐补装</span>
                            {extras.map((ex) => (
                              <div
                                key={ex.id}
                                className="core-item-chip followup"
                                title={`${ex.name} · 胜率 ${(ex.winRate * 100).toFixed(1)}%`}
                              >
                                <img src={ex.iconUrl} alt={ex.name} className="core-item-icon" loading="lazy" />
                                <span className="core-item-name">{ex.name}</span>
                              </div>
                            ))}
                          </>
                        )}
                      </div>
                      <div className="core-build-stats">
                        <span className="core-build-wr">{(b.winRate * 100).toFixed(1)}%</span>
                        <span className="core-build-pick">登场 {(b.pickRate * 100).toFixed(1)}%</span>
                      </div>
                    </div>
                  );
                })}
                {aram.coreBuilds.length === 0 && <div className="cw-empty">暂无三件套统计</div>}
              </div>
            ) : (
              <div className="cw-items-grid">
                {aram.topItems.map((it) => {
                  const deltaPct = (it.delta * 100).toFixed(1);
                  const pos = it.delta >= 0;
                  return (
                    <div key={it.id} className="single-item-card">
                      <div className="single-item-left">
                        <img src={it.iconUrl} alt={it.name} className="core-item-icon" loading="lazy" />
                        <div style={{ minWidth: 0 }}>
                          <div className="single-item-name">{it.name}</div>
                          <div className="aug-games">
                            {it.games >= 10000 ? `${(it.games / 10000).toFixed(1)}万局` : `${it.games}局`}
                          </div>
                        </div>
                      </div>
                      <div className="aug-card-right">
                        <span className="aug-wr good">{(it.winRate * 100).toFixed(1)}%</span>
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
