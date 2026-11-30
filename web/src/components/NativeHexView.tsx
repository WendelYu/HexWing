import {
  ArrowUpDown,
  ChevronRight,
  EyeOff,
  Flame,
  Package,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AugmentRarity,
  AugmentTier,
  ChampionInfo,
  HeroAugmentStat,
  HeroHexDetail,
  RaritySource,
} from '../../../shared/types';

type NativeSubTab = 'overview' | AugmentRarity | 'builds';

interface NativeHexViewProps {
  champion: ChampionInfo;
  detail: HeroHexDetail | null | undefined;
  activeRarity: AugmentRarity | null;
  raritySource: RaritySource;
  isLandscape: boolean;
  onRequestDetail: (championId: number) => void;
  onClearRarity: () => void;
}

const RARITY_META: Record<
  AugmentRarity,
  { label: string; shortLabel: string; className: string }
> = {
  prismatic: { label: '棱彩海克斯', shortLabel: '棱彩', className: 'prismatic' },
  gold: { label: '金色海克斯', shortLabel: '金色', className: 'gold' },
  silver: { label: '银色海克斯', shortLabel: '银色', className: 'silver' },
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

export function NativeHexView({
  champion,
  detail,
  activeRarity,
  raritySource,
  isLandscape,
  onRequestDetail,
  onClearRarity,
}: NativeHexViewProps) {
  const [subTab, setSubTab] = useState<NativeSubTab>(activeRarity ?? 'overview');
  const [query, setQuery] = useState('');
  const [hideLowSample, setHideLowSample] = useState(true);
  const [onlyTopTier, setOnlyTopTier] = useState(false);
  const [sortBy, setSortBy] = useState<'winRate' | 'delta'>('winRate');

  const listScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onRequestDetail(champion.id);
  }, [champion.id, onRequestDetail]);

  // Auto-switch visible tab whenever computer detects/pushes a rarity.
  useEffect(() => {
    if (activeRarity) {
      setSubTab(activeRarity);
      if (listScrollRef.current) {
        listScrollRef.current.scrollTop = 0;
      }
    }
  }, [activeRarity]);

  const filterAndSort = (list: HeroAugmentStat[]): HeroAugmentStat[] => {
    const q = query.trim().toLowerCase();
    const filtered = list.filter((a) => {
      if (hideLowSample && a.lowSample) return false;
      if (onlyTopTier && a.tier !== 'S+' && a.tier !== 'S') return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === 'delta') return b.delta - a.delta;
      return b.winRate - a.winRate;
    });
  };

  const singleRarityList = useMemo(() => {
    if (!detail || subTab === 'overview' || subTab === 'builds') return [];
    return filterAndSort(detail.augments[subTab] ?? []);
  }, [detail, hideLowSample, onlyTopTier, query, sortBy, subTab]);

  const overviewGroups = useMemo(() => {
    if (!detail) return null;
    const pickTop = (rarity: AugmentRarity) =>
      filterAndSort(detail.augments[rarity] ?? []).slice(0, 6);
    return {
      prismatic: pickTop('prismatic'),
      gold: pickTop('gold'),
      silver: pickTop('silver'),
    };
  }, [detail, hideLowSample, onlyTopTier, query, sortBy]);

  const counts = {
    prismatic: detail?.augments.prismatic.length ?? 0,
    gold: detail?.augments.gold.length ?? 0,
    silver: detail?.augments.silver.length ?? 0,
  };

  const switchTab = (next: NativeSubTab) => {
    setSubTab(next);
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  };

  const renderAugmentCard = (aug: HeroAugmentStat, rankIdx: number) => {
    const wrPct = (aug.winRate * 100).toFixed(1);
    const deltaPct = (aug.delta * 100).toFixed(1);
    const deltaPositive = aug.delta >= 0;
    const wrTier = aug.winRate >= 0.55 ? 'top' : aug.winRate >= 0.5 ? 'good' : 'muted';
    const tierClass =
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
      <div key={aug.id} className={`aug-card ${RARITY_META[aug.rarity].className}`}>
        <div className="aug-card-left">
          <span className="aug-rank">#{rankIdx + 1}</span>
          <div className="aug-title-col">
            <div className="aug-name-line">
              <span className={`aug-tier-badge ${tierClass}`}>{TIER_LABEL[aug.tier]}</span>
              <span className="aug-name">{aug.name}</span>
              {aug.lowSample && <span className="aug-low-tag">样本少</span>}
            </div>
            <div className="aug-games">
              {aug.games >= 10000
                ? `${(aug.games / 10000).toFixed(1)}万局`
                : `${aug.games}局`}
            </div>
          </div>
        </div>

        <div className="aug-card-right">
          <span className={`aug-wr ${wrTier}`}>{wrPct}%</span>
          <span className={`aug-delta ${deltaPositive ? 'pos' : 'neg'}`}>
            {deltaPositive ? `+${deltaPct}%` : `${deltaPct}%`}
          </span>
        </div>
      </div>
    );
  };

  const renderSubTabs = () => (
    <div className={`rarity-tabs-5 ${isLandscape ? 'vertical' : 'horizontal'}`}>
      <button
        type="button"
        className={`rarity-tab overview ${subTab === 'overview' ? 'active' : ''}`}
        onClick={() => switchTab('overview')}
      >
        <span className="rarity-tab-name">总览</span>
      </button>

      {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => {
        const meta = RARITY_META[r];
        const isCurrent = subTab === r;
        const isDetected = activeRarity === r;
        return (
          <button
            key={r}
            type="button"
            className={`rarity-tab ${meta.className} ${isCurrent ? 'active' : ''}`}
            onClick={() => switchTab(r)}
          >
            <span className="rarity-tab-name">
              {isDetected && <Sparkles size={11} />}
              {isLandscape ? meta.label : meta.shortLabel}
            </span>
            <span className="rarity-tab-count">{counts[r]}</span>
          </button>
        );
      })}

      <button
        type="button"
        className={`rarity-tab builds ${subTab === 'builds' ? 'active' : ''}`}
        onClick={() => switchTab('builds')}
      >
        <span className="rarity-tab-name">
          <Package size={12} />
          出装
        </span>
      </button>
    </div>
  );

  const renderControls = () =>
    subTab !== 'builds' ? (
      <div className="native-controls">
        <div className="native-search-wrap">
          <Search size={14} className="native-search-icon" />
          <input
            className="field-input native-search-input"
            placeholder="搜海克斯名称..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="native-clear-btn"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="native-filter-row">
          <button
            type="button"
            className={`mini-btn ${onlyTopTier ? 'active' : ''}`}
            onClick={() => setOnlyTopTier((v) => !v)}
          >
            <Flame size={11} />
            只看必拿/S
          </button>
          <button
            type="button"
            className={`mini-btn ${sortBy === 'delta' ? 'active' : ''}`}
            onClick={() => setSortBy((s) => (s === 'winRate' ? 'delta' : 'winRate'))}
          >
            <ArrowUpDown size={11} />
            {sortBy === 'winRate' ? '按胜率' : '按加成'}
          </button>
          <button
            type="button"
            className={`mini-btn ${hideLowSample ? 'active' : ''}`}
            onClick={() => setHideLowSample((v) => !v)}
          >
            <EyeOff size={11} />
            藏低样本
          </button>
        </div>
      </div>
    ) : null;

  const renderSpellsStrip = () => {
    if (!detail || detail.spells.length === 0) return null;
    const top = detail.spells[0];
    return (
      <div className="spells-strip">
        <div className="spells-strip-left">
          <span className="spells-label">召唤师技能</span>
          <div className="spells-icons">
            {top.spells.map((sp) => (
              <span key={sp.id} className="spell-pill">
                {sp.iconUrl && <img src={sp.iconUrl} alt={sp.name} />}
                <span>{sp.name}</span>
              </span>
            ))}
          </div>
        </div>
        <span className="spells-wr">{(top.winRate * 100).toFixed(1)}%</span>
      </div>
    );
  };

  const renderBuildsContent = () => {
    if (!detail) return null;
    return (
      <div className="builds-tab-wrap">
        {detail.spells.length > 0 && (
          <div className="builds-section">
            <div className="builds-section-title">推荐召唤师技能组合</div>
            <div className="spells-list">
              {detail.spells.map((combo, idx) => (
                <div key={idx} className="core-build-row">
                  <div className="core-build-items">
                    {combo.spells.map((sp) => (
                      <span key={sp.id} className="spell-pill">
                        {sp.iconUrl && <img src={sp.iconUrl} alt={sp.name} />}
                        <span>{sp.name}</span>
                      </span>
                    ))}
                  </div>
                  <div className="core-build-stats">
                    <span className="core-build-wr">{(combo.winRate * 100).toFixed(1)}%</span>
                    <span className="core-build-pick">{combo.games}局</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {detail.coreBuilds.length > 0 && (
          <div className="builds-section">
            <div className="builds-section-title">核心三件套排行</div>
            <div className="core-builds-box">
              {detail.coreBuilds.map((b, idx) => (
                <div key={idx} className="core-build-row">
                  <div className="core-build-items">
                    {b.items.map((item) => (
                      <div key={item.id} className="core-item-chip" title={item.name}>
                        <img src={item.iconUrl} alt={item.name} className="core-item-icon" />
                        <span className="core-item-name">{item.name}</span>
                      </div>
                    ))}
                  </div>
                  <div className="core-build-stats">
                    <span className="core-build-wr">{(b.winRate * 100).toFixed(1)}%</span>
                    <span className="core-build-pick">登场 {(b.pickRate * 100).toFixed(1)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {detail.topItems.length > 0 && (
          <div className="builds-section">
            <div className="builds-section-title">高胜率单件成装</div>
            <div className={`single-items-grid ${isLandscape ? 'landscape' : 'portrait'}`}>
              {detail.topItems.map((it) => {
                const deltaPct = (it.delta * 100).toFixed(1);
                const pos = it.delta >= 0;
                return (
                  <div key={it.id} className="single-item-card">
                    <div className="single-item-left">
                      <img src={it.iconUrl} alt={it.name} className="core-item-icon" />
                      <div style={{ minWidth: 0 }}>
                        <div className="single-item-name">{it.name}</div>
                        <div className="aug-games">
                          {it.games >= 10000
                            ? `${(it.games / 10000).toFixed(1)}万局`
                            : `${it.games}局`}
                          {it.lowSample ? ' · 样本少' : ''}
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
        )}
      </div>
    );
  };

  if (detail === undefined) {
    return (
      <div className="center-card-wrap">
        <div className="panel-card">
          <div style={{ fontSize: 14, color: '#f0e6d2' }}>
            正在加载 {champion.zhName} 的海克斯大乱斗数据...
          </div>
        </div>
      </div>
    );
  }

  if (detail === null) {
    return (
      <div className="center-card-wrap">
        <div className="panel-card">
          <div style={{ fontSize: 14, color: '#f0e6d2', fontWeight: 700 }}>
            暂无本地海克斯强化数据缓存
          </div>
          <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.6 }}>
            可能网络暂未连通 GitHub `aramhex-data`，你可以先切换到上方「CCHappy 海克斯」或「AramHex 国服数据」查看。
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`native-hex-shell ${isLandscape ? 'landscape' : 'portrait'}`}>
      {isLandscape ? (
        <aside className="native-sidebar">
          {activeRarity && (
            <div className={`detected-pill ${RARITY_META[activeRarity].className}`}>
              <span>
                {SOURCE_LABEL[raritySource] || '已切换'}：{RARITY_META[activeRarity].shortLabel}
              </span>
              <button type="button" onClick={onClearRarity} title="清除锁定">
                <X size={12} />
              </button>
            </div>
          )}

          {renderSubTabs()}
          {renderControls()}
          {renderSpellsStrip()}

          {detail.coreBuilds.length > 0 && subTab !== 'builds' && (
            <div className="native-sidebar-builds">
              <div className="native-section-label">核心三件套</div>
              <div className="core-builds-box">
                {detail.coreBuilds.slice(0, 2).map((b, idx) => (
                  <div key={idx} className="core-build-row">
                    <div className="core-build-items">
                      {b.items.map((item) => (
                        <img
                          key={item.id}
                          src={item.iconUrl}
                          alt={item.name}
                          title={item.name}
                          className="core-item-icon"
                        />
                      ))}
                    </div>
                    <div className="core-build-stats">
                      <span className="core-build-wr">{(b.winRate * 100).toFixed(1)}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      ) : (
        <div className="native-portrait-top">
          {activeRarity && (
            <div className={`detected-pill ${RARITY_META[activeRarity].className}`}>
              <span>
                {SOURCE_LABEL[raritySource] || '已自动切栏'} · 当前为【
                {RARITY_META[activeRarity].label}】
              </span>
              <button type="button" onClick={onClearRarity} title="清除锁定">
                <X size={12} />
              </button>
            </div>
          )}

          {renderSubTabs()}
          {renderControls()}
          {subTab === 'overview' && renderSpellsStrip()}
        </div>
      )}

      <div className="native-aug-scroll" ref={listScrollRef}>
        {subTab === 'builds' ? (
          renderBuildsContent()
        ) : subTab === 'overview' && overviewGroups ? (
          <div className="overview-sections">
            {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((rarity) => {
              const items = overviewGroups[rarity];
              if (items.length === 0) return null;
              return (
                <section key={rarity} className="overview-section">
                  <div className="overview-section-head">
                    <span className={`overview-title ${RARITY_META[rarity].className}`}>
                      {RARITY_META[rarity].label}
                    </span>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => switchTab(rarity)}
                    >
                      查看全部 ({counts[rarity]})
                      <ChevronRight size={12} />
                    </button>
                  </div>
                  <div className={`native-aug-grid ${isLandscape ? 'landscape' : 'portrait'}`}>
                    {items.map((aug, idx) => renderAugmentCard(aug, idx))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className={`native-aug-grid ${isLandscape ? 'landscape' : 'portrait'}`}>
            {singleRarityList.map((aug, idx) => renderAugmentCard(aug, idx))}
            {singleRarityList.length === 0 && (
              <div className="aug-empty">
                没有符合条件的海克斯强化（可尝试关闭「只看必拿/S」或「藏低样本」）。
              </div>
            )}
          </div>
        )}

        <div className="native-footer">
          统计数据来自 github.com/czgreat/aramhex-data (CC BY-NC 4.0) · 版本 {detail.patch || '-'}
        </div>
      </div>
    </div>
  );
}
