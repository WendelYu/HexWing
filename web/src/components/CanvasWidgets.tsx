import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Flame,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AugmentRarity,
  AugmentStage,
  AugmentTier,
  CCHappyAugment,
  CanvasWidgetType,
  ChampionInfo,
  HeroAugmentStat,
  HeroModulesPayload,
  LiveState,
  RaritySource,
  StageRarityMap,
} from '../../../shared/types';
import { getVisibleAugmentStages } from '../../../shared/augmentStages';
import { isFatedWeaponActive, selectFatedWeaponRecommendations } from '../../../shared/buildGuides';

export interface WidgetCatalogEntry {
  type: CanvasWidgetType;
  label: string;
  sourceTag: 'CCHappy' | 'AramHex' | '通用';
  description: string;
  defaultColSpan: number;
  defaultHeightPx: number;
}

export const WIDGET_CATALOG: WidgetCatalogEntry[] = [
  {
    type: 'hero-banner',
    label: '双站英雄摘要卡片',
    sourceTag: '通用',
    description: '同时对比 AramHex 与 CCHappy 胜率排名，展示主副加点与推荐召唤师技能',
    defaultColSpan: 12,
    defaultHeightPx: 112,
  },
  {
    type: 'aramhex-augments',
    label: 'AramHex 强化胜率榜 (自动切银金彩)',
    sourceTag: 'AramHex',
    description: '支持画面识别/Alt+1/2/3自动切换银/金/棱彩，含必拿/避坑梯度与搜索筛选',
    defaultColSpan: 12,
    defaultHeightPx: 360,
  },
  {
    type: 'aramhex-core-builds',
    label: 'AramHex 核心三件套 + 技能',
    sourceTag: 'AramHex',
    description: '国服对局三件套胜率与登场率排行、召唤师技能胜率组合',
    defaultColSpan: 6,
    defaultHeightPx: 230,
  },
  {
    type: 'aramhex-top-items',
    label: 'AramHex 高胜率单件成装',
    sourceTag: 'AramHex',
    description: '高胜率成装排行与胜率加成',
    defaultColSpan: 6,
    defaultHeightPx: 240,
  },
  {
    type: 'cchappy-build',
    label: 'CCHappy 出装与技能加点',
    sourceTag: 'CCHappy',
    description: '出门装、核心成装、备选装备、召唤师技能及主副加点（支持多套路切换）',
    defaultColSpan: 12,
    defaultHeightPx: 230,
  },
  {
    type: 'cchappy-augments-prismatic',
    label: 'CCHappy 棱彩推荐 + 玩法攻略',
    sourceTag: 'CCHappy',
    description: '带图棱彩海克斯推荐，点击可展开实战玩法说明',
    defaultColSpan: 6,
    defaultHeightPx: 200,
  },
  {
    type: 'cchappy-augments-gold',
    label: 'CCHappy 金色推荐 + 玩法攻略',
    sourceTag: 'CCHappy',
    description: '带图金色海克斯推荐，点击可展开实战玩法说明',
    defaultColSpan: 6,
    defaultHeightPx: 200,
  },
  {
    type: 'cchappy-augments-silver',
    label: 'CCHappy 银色推荐 + 玩法攻略',
    sourceTag: 'CCHappy',
    description: '带图银色海克斯推荐，点击可展开实战玩法说明',
    defaultColSpan: 6,
    defaultHeightPx: 200,
  },
  {
    type: 'cchappy-traps',
    label: 'CCHappy 陷阱 / 特殊机制提醒',
    sourceTag: 'CCHappy',
    description: '展示该英雄避坑海克斯与特殊机制说明，防止选错掉胜率',
    defaultColSpan: 12,
    defaultHeightPx: 170,
  },
  {
    type: 'bench-quick',
    label: '备选池快速切换条',
    sourceTag: '通用',
    description: '选人阶段在画布内部一键切换预览备选池英雄',
    defaultColSpan: 12,
    defaultHeightPx: 118,
  },
];

const RARITY_META: Record<AugmentRarity, { label: string; short: string; cls: string }> = {
  prismatic: { label: '棱彩', short: '棱彩', cls: 'prismatic' },
  gold: { label: '金色', short: '金色', cls: 'gold' },
  silver: { label: '银色', short: '银色', cls: 'silver' },
};

const SOURCE_LABEL: Record<RaritySource, string> = {
  none: '',
  screen: '画面自动识别',
  hotkey: '快捷键切换',
  simulator: '模拟触发',
  manual: '手动锁定',
};

const TIER_LABEL: Record<AugmentTier, string> = {
  'S+': '★ 必拿',
  S: 'S',
  A: 'A',
  B: 'B',
  C: '陷 避坑',
};

interface CanvasWidgetBodyProps {
  type: CanvasWidgetType;
  champion: ChampionInfo;
  modules: HeroModulesPayload | undefined;
  state: LiveState;
  benchChampions: ChampionInfo[];
  onSelectPreview: (id: number | null) => void;
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
}

export function CanvasWidgetBody({
  type,
  champion,
  modules,
  state,
  benchChampions,
  onSelectPreview,
  onSetRarity,
}: CanvasWidgetBodyProps) {
  const aram = modules?.aramhex ?? null;
  const cc = modules?.cchappy ?? null;

  if (type === 'hero-banner') {
    const g = cc?.guides[0];
    const topSpell = aram?.spells[0];
    return (
      <div className="cw-hero-banner">
        <div className="cw-hero-left">
          <img className="cw-hero-img" src={champion.iconUrl} alt={champion.zhName} />
          <div style={{ minWidth: 0 }}>
            <div className="cw-hero-title">
              <span>{champion.zhName}</span>
              {cc?.tier && <span className="cw-tier-chip">{cc.tier}</span>}
              {g?.primarySkill && (
                <span className="cw-skill-chip">
                  主{g.primarySkill}副{g.secondarySkill || '-'}
                </span>
              )}
            </div>
            <div className="cw-hero-sub">
              <span>
                AramHex:{' '}
                {champion.winRate !== undefined
                  ? `${(champion.winRate * 100).toFixed(1)}% (#${champion.rank ?? '-'})`
                  : '--'}
              </span>
              <span> · </span>
              <span>
                CCHappy:{' '}
                {cc?.winRate !== undefined ? `${cc.winRate.toFixed(1)}% (#${cc.rank ?? '-'})` : '--'}
              </span>
            </div>
          </div>
        </div>
        {topSpell && (
          <div className="cw-banner-spells">
            {topSpell.spells.map((s) => (
              <img key={s.id} src={s.iconUrl} alt={s.name} title={s.name} />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (type === 'aramhex-augments') {
    return (
      <AramHexAugmentsWidget
        aram={aram}
        activeRarity={state.activeRarity}
        raritySource={state.raritySource}
        currentStage={state.currentStage}
        stageRarities={state.stageRarities}
        offeredIds={state.detectedChoices.map((c) => String(c.augmentId))}
        onSetRarity={onSetRarity}
        onClearRarity={() => onSetRarity(null, 'manual')}
      />
    );
  }

  if (type === 'aramhex-core-builds') {
    if (!aram) return <div className="cw-empty">正在加载 AramHex 出装数据...</div>;
    const followUps = [...aram.topItems].sort((a, b) => {
      if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
      return b.winRate - a.winRate;
    });
    const fatedState = isFatedWeaponActive(state.detectedChoices, state.pickedAugmentIds);
    const fatedRecs = selectFatedWeaponRecommendations(aram.fatedWeaponItems, 4);
    return (
      <div className="cw-scroll-list">
        {fatedRecs.length > 0 && (
          <div className={`fated-weapon-bar compact ${fatedState.active ? 'active-glow' : ''}`} style={{ marginBottom: 6 }}>
            <div className="fated-weapon-head">
              <span className="fated-weapon-title">⚔ 命定武器（命运之武器）适配最佳出装</span>
              {fatedState.active && (
                <span className="fated-weapon-pill">
                  {fatedState.source === 'picked' ? '已选生效' : '当前出现'}
                </span>
              )}
            </div>
            <div className="fated-weapon-list">
              {fatedRecs.map((it) => (
                <div key={`cw-fw-${it.style}-${it.id}`} className="fated-weapon-chip">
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
        {aram.spells.length > 0 && (
          <div className="spells-strip" style={{ marginBottom: 6 }}>
            <div className="spells-strip-left">
              <span className="spells-label">召唤师技能配比</span>
              <div className="spells-icons">
                {aram.spells[0].spells.map((sp) => (
                  <span key={sp.id} className="spell-pill">
                    {sp.iconUrl && <img src={sp.iconUrl} alt={sp.name} />}
                    <span>{sp.name}</span>
                  </span>
                ))}
              </div>
            </div>
            <span className="spells-wr">{(aram.spells[0].winRate * 100).toFixed(1)}%</span>
          </div>
        )}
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
                      <img src={item.iconUrl} alt={item.name} className="core-item-icon" />
                      <span className="core-item-name">{item.name}</span>
                    </div>
                  ))}
                  {extras.length > 0 && (
                    <>
                      <span className="cw-core-tag followup">后续补装</span>
                      {extras.map((ex) => (
                        <div
                          key={ex.id}
                          className="core-item-chip followup"
                          title={`${ex.name} · 胜率 ${(ex.winRate * 100).toFixed(1)}%`}
                        >
                          <img src={ex.iconUrl} alt={ex.name} className="core-item-icon" />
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
      </div>
    );
  }

  if (type === 'aramhex-top-items') {
    if (!aram) return <div className="cw-empty">正在加载 AramHex 单件装备...</div>;
    return (
      <div className="cw-scroll-list">
        <div className="cw-items-grid">
          {aram.topItems.map((it) => {
            const deltaPct = (it.delta * 100).toFixed(1);
            const pos = it.delta >= 0;
            return (
              <div key={it.id} className="single-item-card">
                <div className="single-item-left">
                  <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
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
      </div>
    );
  }

  if (type === 'cchappy-build') {
    return <CCHappyBuildWidget cchappy={cc} />;
  }

  if (
    type === 'cchappy-augments-prismatic' ||
    type === 'cchappy-augments-gold' ||
    type === 'cchappy-augments-silver'
  ) {
    const guide = cc?.guides[0];
    const list =
      type === 'cchappy-augments-prismatic'
        ? guide?.prismaticAugments ?? []
        : type === 'cchappy-augments-gold'
          ? guide?.goldAugments ?? []
          : guide?.silverAugments ?? [];
    const rarity: AugmentRarity =
      type === 'cchappy-augments-prismatic'
        ? 'prismatic'
        : type === 'cchappy-augments-gold'
          ? 'gold'
          : 'silver';
    return <CCHappyAugmentList list={list} rarity={rarity} loading={!modules} />;
  }

  if (type === 'cchappy-traps') {
    const list = cc?.guides[0]?.trapAugments ?? [];
    return <CCHappyAugmentList list={list} isTrap loading={!modules} />;
  }

  if (type === 'bench-quick') {
    if (benchChampions.length === 0) {
      return <div className="cw-empty">当前不在选人备选阶段（开启模拟选人可预览备选池）</div>;
    }
    return (
      <div className="bench-scroll" style={{ paddingTop: 4 }}>
        {benchChampions.map((bc) => {
          const isCurrent = bc.id === state.currentChampionId;
          const isActive = bc.id === champion.id;
          return (
            <button
              key={bc.id}
              type="button"
              className={`bench-card ${isActive ? 'active' : ''} ${isCurrent ? 'current' : ''}`}
              onClick={() => onSelectPreview(bc.id === state.currentChampionId ? null : bc.id)}
            >
              <img src={bc.iconUrl} alt={bc.zhName} />
              <span className="bench-card-name">{bc.zhName}</span>
              <span className="bench-wr mid">
                {bc.winRate !== undefined ? `${(bc.winRate * 100).toFixed(1)}%` : '备选'}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return null;
}

function AramHexAugmentsWidget({
  aram,
  activeRarity,
  raritySource,
  currentStage,
  stageRarities,
  offeredIds,
  onSetRarity,
  onClearRarity,
}: {
  aram: HeroModulesPayload['aramhex'];
  activeRarity: AugmentRarity | null;
  raritySource: RaritySource;
  currentStage: AugmentStage;
  stageRarities: StageRarityMap;
  offeredIds: string[];
  onSetRarity: (rarity: AugmentRarity | null, source?: RaritySource) => void;
  onClearRarity: () => void;
}) {
  const [subTab, setSubTab] = useState<'overview' | AugmentRarity>(activeRarity ?? 'overview');
  const [query, setQuery] = useState('');
  const [onlyTop, setOnlyTop] = useState(false);
  const [hideLow, setHideLow] = useState(true);
  const [sortBy, setSortBy] = useState<'winRate' | 'delta'>('winRate');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeRarity) {
      setSubTab(activeRarity);
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }
  }, [activeRarity]);

  const filterList = (list: HeroAugmentStat[]) => {
    const q = query.trim().toLowerCase();
    const out = list.filter((a) => {
      if (hideLow && a.lowSample) return false;
      if (onlyTop && a.tier !== 'S+' && a.tier !== 'S') return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...out].sort((a, b) => (sortBy === 'delta' ? b.delta - a.delta : b.winRate - a.winRate));
  };

  const singleList = useMemo(() => {
    if (!aram || subTab === 'overview') return [];
    return filterList(aram.augments[subTab] ?? []);
  }, [aram, hideLow, onlyTop, query, sortBy, subTab]);

  if (!aram) {
    return <div className="cw-empty">正在加载 AramHex 强化数据...</div>;
  }

  const renderCard = (aug: HeroAugmentStat, idx: number) => {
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
    const isOffered = offeredIds.includes(String(aug.id));
    return (
      <div key={aug.id} className={`aug-card ${RARITY_META[aug.rarity].cls} ${isOffered ? 'offered-highlight' : ''}`}>
        <div className="aug-card-left">
          <span className="aug-rank">#{idx + 1}</span>
          <div className="aug-title-col">
            <div className="aug-name-line">
              <span className={`aug-tier-badge ${tierCls}`}>{TIER_LABEL[aug.tier]}</span>
              <span className="aug-name">{aug.name}</span>
              {isOffered && <span className="top20-tag offered">当前</span>}
              {aug.lowSample && <span className="aug-low-tag">样本少</span>}
            </div>
            <div className="aug-games">
              {aug.games >= 10000 ? `${(aug.games / 10000).toFixed(1)}万局` : `${aug.games}局`}
            </div>
          </div>
        </div>
        <div className="aug-card-right">
          <span className={`aug-wr ${aug.winRate >= 0.55 ? 'top' : aug.winRate >= 0.5 ? 'good' : 'muted'}`}>
            {wrPct}%
          </span>
          <span className={`aug-delta ${pos ? 'pos' : 'neg'}`}>
            {pos ? `+${deltaPct}%` : `${deltaPct}%`}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="cw-aramhex-wrap">
      {activeRarity && (
        <div className={`detected-pill ${RARITY_META[activeRarity].cls}`}>
          <span>
            {SOURCE_LABEL[raritySource] || '已切换'}：{RARITY_META[activeRarity].label}
          </span>
          <button type="button" onClick={onClearRarity}>
            <X size={12} />
          </button>
        </div>
      )}

      <div className="stage-chips" style={{ marginBottom: 4 }}>
        {getVisibleAugmentStages(currentStage, stageRarities).map((st) => {
          const c = stageRarities?.[st.stage];
          const isCur = currentStage === st.stage;
          return (
            <button
              key={st.stage}
              type="button"
              className={`stage-chip ${c ?? 'empty'} ${isCur ? 'current' : ''}`}
              onClick={() => {
                if (c) {
                  setSubTab(c);
                  onSetRarity(c, 'manual');
                }
              }}
              title={`${st.label}（${st.levelHint}）：${c ? RARITY_META[c].label : '待识别'}`}
            >
              <span>{st.shortLabel}</span>
              <span className="stage-chip-color">{c ? RARITY_META[c].short : '-'}</span>
            </button>
          );
        })}
      </div>

      <div className="cw-subtabs-4">
        <button
          type="button"
          className={`rarity-tab overview ${subTab === 'overview' ? 'active' : ''}`}
          onClick={() => setSubTab('overview')}
        >
          总览
        </button>
        {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => (
          <button
            key={r}
            type="button"
            className={`rarity-tab ${RARITY_META[r].cls} ${subTab === r ? 'active' : ''}`}
            onClick={() => setSubTab(r)}
          >
            <span className="rarity-tab-name">
              {activeRarity === r && <Sparkles size={11} />}
              {RARITY_META[r].short}
            </span>
            <span className="rarity-tab-count">{aram.augments[r].length}</span>
          </button>
        ))}
      </div>

      <div className="cw-mini-toolbar">
        <div className="native-search-wrap" style={{ flex: 1 }}>
          <Search size={12} className="native-search-icon" style={{ top: 8 }} />
          <input
            className="field-input"
            style={{ height: 28, fontSize: 11, paddingLeft: 26, paddingRight: 22 }}
            placeholder="搜海克斯..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="native-clear-btn" style={{ top: 4 }} onClick={() => setQuery('')}>
              <X size={12} />
            </button>
          )}
        </div>
        <button type="button" className={`mini-btn ${onlyTop ? 'active' : ''}`} onClick={() => setOnlyTop((v) => !v)}>
          <Flame size={10} />
          必拿/S
        </button>
        <button
          type="button"
          className={`mini-btn ${sortBy === 'delta' ? 'active' : ''}`}
          onClick={() => setSortBy((s) => (s === 'winRate' ? 'delta' : 'winRate'))}
        >
          <ArrowUpDown size={10} />
          {sortBy === 'winRate' ? '胜率' : '加成'}
        </button>
        <button type="button" className={`mini-btn ${hideLow ? 'active' : ''}`} onClick={() => setHideLow((v) => !v)}>
          <EyeOff size={10} />
          藏低
        </button>
      </div>

      <div className="cw-scroll-list" ref={scrollRef}>
        {subTab === 'overview' ? (
          <div className="overview-sections">
            {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => {
              const top = filterList(aram.augments[r]).slice(0, 5);
              if (top.length === 0) return null;
              return (
                <div key={r} className="overview-section">
                  <div className="overview-section-head">
                    <span className={`overview-title ${RARITY_META[r].cls}`}>{RARITY_META[r].label}海克斯</span>
                    <button type="button" className="mini-btn" onClick={() => setSubTab(r)}>
                      全部 ({aram.augments[r].length})
                    </button>
                  </div>
                  <div className="native-aug-grid portrait">{top.map((a, i) => renderCard(a, i))}</div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="native-aug-grid portrait">
            {singleList.map((a, i) => renderCard(a, i))}
            {singleList.length === 0 && <div className="cw-empty">无匹配强化</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function CCHappyBuildWidget({ cchappy }: { cchappy: HeroModulesPayload['cchappy'] }) {
  const [guideIdx, setGuideIdx] = useState(0);
  useEffect(() => {
    setGuideIdx(0);
  }, [cchappy?.slug]);

  if (!cchappy) return <div className="cw-empty">正在加载 CCHappy 出装攻略...</div>;
  const guides = cchappy.guides;
  if (guides.length === 0) return <div className="cw-empty">CCHappy 暂无该英雄攻略数据</div>;
  const g = guides[Math.min(guideIdx, guides.length - 1)];
  const itemGroups = g.itemGroups?.filter((grp) => grp.items.length > 0) ?? [];
  const defaultGuide = guides[0];
  const displayStarting =
    g.startingItems.length > 0 ? g.startingItems : (defaultGuide?.startingItems ?? []);
  const startingInherited = g.startingItems.length === 0 && displayStarting.length > 0;
  const displaySpells =
    g.summonerSpells.length > 0 ? g.summonerSpells : (defaultGuide?.summonerSpells ?? []);
  const enhance1 =
    g.pentakillFirstSkill || defaultGuide?.pentakillFirstSkill || g.primarySkill || defaultGuide?.primarySkill;
  const enhance2 =
    g.pentakillSecondSkill || defaultGuide?.pentakillSecondSkill || g.secondarySkill || defaultGuide?.secondarySkill;
  const enhanceIsFallback =
    !g.pentakillFirstSkill &&
    !g.pentakillSecondSkill &&
    !defaultGuide?.pentakillFirstSkill &&
    !defaultGuide?.pentakillSecondSkill;

  return (
    <div className="cw-scroll-list">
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
          <span className="cw-enhance-title">
            ⚡ 强化技能推荐（{enhanceIsFallback ? '主副加点参考' : '五杀摇滚'}）
          </span>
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
        {g.primarySkill && (
          <span className="cw-skill-chip">
            常规加点 主{g.primarySkill}副{g.secondarySkill || '-'}
          </span>
        )}
        {displaySpells.map((sp) => (
          <span key={sp.id} className="spell-pill">
            {sp.iconUrl && <img src={sp.iconUrl} alt={sp.name} />}
            <span>{sp.name}</span>
          </span>
        ))}
      </div>

      {g.notes && <div className="cw-guide-notes">提示：{g.notes}</div>}

      {displayStarting.length > 0 && (
        <div className="cw-item-row">
          <span className="cw-row-label">{startingInherited ? '出门(参考)' : '出门'}</span>
          <div className="cw-item-chips">
            {displayStarting.map((it) => (
              <div key={it.id} className="core-item-chip" title={it.description}>
                <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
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
                    <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
                    <span className="core-item-name">{it.name}</span>
                  </div>
                  {it.tip && <span className="cw-item-tip">{it.tip}</span>}
                </div>
              ))}
            </div>
            {grp.optionalItems.length > 0 && (
              <div className="cw-item-row" style={{ marginTop: 4 }}>
                <span className="cw-row-label">{grp.optionalTitle || '备选'}</span>
                <div className="cw-item-chips">
                  {grp.optionalItems.map((it, idx) => (
                    <div key={`${it.id}-${idx}`} className="core-item-chip" title={it.description || it.name}>
                      <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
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
          {g.coreItems.length > 0 && (
            <div className="cw-item-row">
              <span className="cw-row-label">核心</span>
              <div className="cw-item-chips">
                {g.coreItems.map((it) => (
                  <div key={it.id} className="core-item-chip" title={it.description}>
                    <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
                    <span className="core-item-name">{it.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {g.optionalItems.length > 0 && (
            <div className="cw-item-row">
              <span className="cw-row-label">备选</span>
              <div className="cw-item-chips">
                {g.optionalItems.map((it) => (
                  <div key={it.id} className="core-item-chip" title={it.description}>
                    <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
                    <span className="core-item-name">{it.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CCHappyAugmentList({
  list,
  rarity,
  isTrap,
  loading,
}: {
  list: CCHappyAugment[];
  rarity?: AugmentRarity;
  isTrap?: boolean;
  loading: boolean;
}) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  if (loading && list.length === 0) return <div className="cw-empty">正在加载 CCHappy 模块...</div>;
  if (list.length === 0) {
    return <div className="cw-empty">{isTrap ? '暂无特别陷阱海克斯记录' : '暂无该品质推荐'}</div>;
  }

  return (
    <div className="cw-scroll-list">
      <div className="cw-cc-aug-list">
        {list.map((aug, idx) => {
          const isOpen = expandedId === aug.id;
          const note = aug.gameplay || aug.description;
          const cls = isTrap ? 'trap' : (rarity ?? aug.rarity);
          return (
            <div key={`${aug.id}-${idx}`} className={`cw-cc-aug-item ${cls}`}>
              <button
                type="button"
                className="cw-cc-aug-head"
                onClick={() => setExpandedId(isOpen ? null : aug.id)}
              >
                <div className="cw-cc-aug-left">
                  <span className="aug-rank">#{idx + 1}</span>
                  {aug.iconUrl && <img src={aug.iconUrl} alt={aug.name} className="cw-cc-aug-icon" />}
                  <span className="cw-cc-aug-name">{aug.name}</span>
                  {aug.isMustPick && <span className="aug-tier-badge tier-sp">★ 必拿</span>}
                  {isTrap && <AlertTriangle size={12} color="#f87171" />}
                </div>
                {note && (isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
              </button>
              {isOpen && note && <div className="cw-cc-aug-note">{note}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
