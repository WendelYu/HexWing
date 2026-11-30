import { ArrowUpDown, ChevronDown, ChevronUp, EyeOff, Search, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AugmentRarity,
  ChampionInfo,
  HeroHexDetail,
  RaritySource,
} from '../../../shared/types';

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

export function NativeHexView({
  champion,
  detail,
  activeRarity,
  raritySource,
  isLandscape,
  onRequestDetail,
  onClearRarity,
}: NativeHexViewProps) {
  const [selectedRarity, setSelectedRarity] = useState<AugmentRarity>(activeRarity ?? 'prismatic');
  const [query, setQuery] = useState('');
  const [hideLowSample, setHideLowSample] = useState(true);
  const [sortBy, setSortBy] = useState<'winRate' | 'delta'>('winRate');
  const [buildsExpanded, setBuildsExpanded] = useState(false);

  const listScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    onRequestDetail(champion.id);
  }, [champion.id, onRequestDetail]);

  // Auto-switch visible tab whenever computer detects/pushes a rarity.
  useEffect(() => {
    if (activeRarity) {
      setSelectedRarity(activeRarity);
      if (listScrollRef.current) {
        listScrollRef.current.scrollTop = 0;
      }
    }
  }, [activeRarity]);

  const currentList = useMemo(() => {
    if (!detail) return [];
    const base = detail.augments[selectedRarity] ?? [];
    const q = query.trim().toLowerCase();
    const filtered = base.filter((a) => {
      if (hideLowSample && a.lowSample) return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === 'delta') return b.delta - a.delta;
      return b.winRate - a.winRate;
    });
  }, [detail, hideLowSample, query, selectedRarity, sortBy]);

  const counts = {
    prismatic: detail?.augments.prismatic.length ?? 0,
    gold: detail?.augments.gold.length ?? 0,
    silver: detail?.augments.silver.length ?? 0,
  };

  const renderRarityTabs = () => (
    <div className={`rarity-tabs ${isLandscape ? 'vertical' : 'horizontal'}`}>
      {(['prismatic', 'gold', 'silver'] as AugmentRarity[]).map((r) => {
        const meta = RARITY_META[r];
        const isCurrent = selectedRarity === r;
        const isDetected = activeRarity === r;
        return (
          <button
            key={r}
            type="button"
            className={`rarity-tab ${meta.className} ${isCurrent ? 'active' : ''}`}
            onClick={() => {
              setSelectedRarity(r);
              if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
            }}
          >
            <span className="rarity-tab-name">
              {isDetected && <Sparkles size={12} />}
              {isLandscape ? meta.label : meta.shortLabel}
            </span>
            <span className="rarity-tab-count">{counts[r]}</span>
          </button>
        );
      })}
    </div>
  );

  const renderCoreBuilds = () => {
    if (!detail || detail.coreBuilds.length === 0) return null;
    return (
      <div className="core-builds-box">
        {detail.coreBuilds.slice(0, 3).map((b, idx) => (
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
              <span className="core-build-pick">登场 {(b.pickRate * 100).toFixed(1)}%</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderControls = () => (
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
          className={`mini-btn ${sortBy === 'winRate' ? 'active' : ''}`}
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
          隐藏低样本
        </button>
      </div>
    </div>
  );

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

          {renderRarityTabs()}
          {renderControls()}

          {detail.coreBuilds.length > 0 && (
            <div className="native-sidebar-builds">
              <div className="native-section-label">核心三件套</div>
              {renderCoreBuilds()}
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

          {renderRarityTabs()}
          {renderControls()}

          {detail.coreBuilds.length > 0 && (
            <div className="portrait-builds-accordion">
              <button
                type="button"
                className="portrait-builds-toggle"
                onClick={() => setBuildsExpanded((v) => !v)}
              >
                <span>推荐核心三件套（点击{buildsExpanded ? '收起' : '展开'}）</span>
                {buildsExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {buildsExpanded && renderCoreBuilds()}
            </div>
          )}
        </div>
      )}

      <div className="native-aug-scroll" ref={listScrollRef}>
        <div className={`native-aug-grid ${isLandscape ? 'landscape' : 'portrait'}`}>
          {currentList.map((aug, idx) => {
            const wrPct = (aug.winRate * 100).toFixed(1);
            const deltaPct = (aug.delta * 100).toFixed(1);
            const deltaPositive = aug.delta >= 0;
            const wrTier =
              aug.winRate >= 0.55 ? 'top' : aug.winRate >= 0.5 ? 'good' : 'muted';

            return (
              <div
                key={aug.id}
                className={`aug-card ${RARITY_META[aug.rarity].className}`}
              >
                <div className="aug-card-left">
                  <span className="aug-rank">#{idx + 1}</span>
                  <div className="aug-title-col">
                    <div className="aug-name-line">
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
          })}

          {currentList.length === 0 && (
            <div className="aug-empty">
              没有符合条件的海克斯强化（可尝试关闭「隐藏低样本」或清空搜索词）。
            </div>
          )}
        </div>

        <div className="native-footer">
          统计数据来自 github.com/czgreat/aramhex-data (CC BY-NC 4.0) · 版本 {detail.patch || '-'}
        </div>
      </div>
    </div>
  );
}
