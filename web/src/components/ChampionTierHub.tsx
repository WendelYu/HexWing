import { ArrowRight, ArrowUpDown, Crown, Flame, RefreshCw, Search, Swords, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChampionInfo, LiveState } from '../../../shared/types';
import { emitToast } from './ToastHost';

export type HeroTierGrade = 'T0' | 'T1' | 'T2' | 'T3' | 'T4';
type TierFilter = 'all' | HeroTierGrade;
type SortMode = 'winRateDesc' | 'rankAsc' | 'gamesDesc' | 'winRateAsc';

export function computeChampionTierGrade(champ: ChampionInfo): HeroTierGrade {
  const wr = champ.winRate ?? 0.5;
  const rank = champ.rank ?? 999;
  if (rank <= 15 || wr >= 0.54) return 'T0';
  if (rank <= 48 || wr >= 0.518) return 'T1';
  if (rank <= 108 || wr >= 0.495) return 'T2';
  if (rank <= 148 || wr >= 0.475) return 'T3';
  return 'T4';
}

const TIER_DESC: Record<HeroTierGrade, string> = {
  T0: '版本霸主',
  T1: '强势上分',
  T2: '稳定均衡',
  T3: '吃熟练度',
  T4: '版本慎选',
};

interface ChampionTierHubProps {
  champions: ChampionInfo[];
  benchChampions: ChampionInfo[];
  state: LiveState;
  hasWinRates: boolean;
  winRatePatch?: string;
  onSelectChampion: (id: number) => void;
  onRefreshWinRates: () => Promise<void>;
}

export function ChampionTierHub({
  champions,
  benchChampions,
  state,
  hasWinRates,
  winRatePatch,
  onSelectChampion,
  onRefreshWinRates,
}: ChampionTierHubProps) {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('winRateDesc');
  const [refreshing, setRefreshing] = useState(false);

  const enriched = useMemo(
    () =>
      champions.map((c) => ({
        champ: c,
        tier: computeChampionTierGrade(c),
      })),
    [champions],
  );

  const tierCounts = useMemo(() => {
    const counts: Record<TierFilter, number> = {
      all: enriched.length,
      T0: 0,
      T1: 0,
      T2: 0,
      T3: 0,
      T4: 0,
    };
    for (const item of enriched) {
      counts[item.tier] += 1;
    }
    return counts;
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = enriched.filter(({ champ, tier }) => {
      if (tierFilter !== 'all' && tier !== tierFilter) return false;
      if (!q) return true;
      return (
        champ.zhName.toLowerCase().includes(q) ||
        champ.zhTitle.toLowerCase().includes(q) ||
        champ.alias.toLowerCase().includes(q) ||
        champ.slug.includes(q) ||
        String(champ.id) === q
      );
    });

    list.sort((a, b) => {
      if (sortMode === 'rankAsc') {
        return (a.champ.rank ?? 9999) - (b.champ.rank ?? 9999);
      }
      if (sortMode === 'gamesDesc') {
        return (b.champ.games ?? 0) - (a.champ.games ?? 0);
      }
      if (sortMode === 'winRateAsc') {
        return (a.champ.winRate ?? 1) - (b.champ.winRate ?? 1);
      }
      return (b.champ.winRate ?? -1) - (a.champ.winRate ?? -1);
    });

    return list;
  }, [enriched, query, sortMode, tierFilter]);

  const sortedBench = useMemo(() => {
    if (benchChampions.length === 0) return [];
    return [...benchChampions].sort((a, b) => (b.winRate ?? 0) - (a.winRate ?? 0));
  }, [benchChampions]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshWinRates();
      emitToast('已在线同步最新全英雄海克斯胜率榜', 'success');
    } catch (err) {
      emitToast(err instanceof Error ? err.message : '同步胜率失败，请检查网络连接', 'gold');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="tier-hub-wrap">
      <div className="tier-hub-inner">
        {sortedBench.length > 0 && (
          <section className="home-card tier-bench-spotlight">
            <div className="tier-bench-head">
              <div className="tier-bench-title">
                <Swords size={15} color="#2dd4bf" />
                <strong>当前选人池胜率对比（按胜率从高到低排序）</strong>
                <span>点击任意英雄直接打开海克斯与出装方案</span>
              </div>
            </div>
            <div className="tier-bench-cards">
              {sortedBench.map((bc, idx) => {
                const isPicked = bc.id === state.currentChampionId;
                const grade = computeChampionTierGrade(bc);
                const wrPct = bc.winRate !== undefined ? (bc.winRate * 100).toFixed(1) : '--';
                return (
                  <button
                    key={bc.id}
                    type="button"
                    className={`tier-bench-card ${isPicked ? 'is-current' : ''} ${idx === 0 ? 'is-best' : ''}`}
                    onClick={() => onSelectChampion(bc.id)}
                  >
                    <div className="tier-bench-top">
                      <span className={`hw-tier-pill ${grade.toLowerCase()}`}>{grade}</span>
                      {idx === 0 && <span className="tier-best-flag">★ 池内最高</span>}
                      {isPicked && <span className="tier-cur-flag">当前已选</span>}
                    </div>
                    <div className="tier-bench-hero">
                      <img src={bc.iconUrl} alt={bc.zhName} />
                      <div>
                        <div className="tier-bench-name">{bc.zhName}</div>
                        <div className="tier-bench-sub">
                          胜率 <b>{wrPct}%</b>
                          {bc.rank ? ` · #${bc.rank}` : ''}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="home-card tier-header-card">
          <div className="tier-header-top">
            <div className="tier-title-group">
              <Crown size={18} color="#c8aa6e" />
              <div>
                <h2>海克斯大乱斗 · 全英雄梯度胜率榜</h2>
                <span>
                  覆盖全部 {champions.length} 位英雄国服真实海克斯胜率、梯度评级与登场热度 · 点击任意英雄查看双核出装与强化解析
                </span>
              </div>
            </div>
            <div className="tier-header-right">
              {hasWinRates && winRatePatch && (
                <span className="tier-patch-badge">数据版本 {winRatePatch}</span>
              )}
              <button
                type="button"
                className="mini-btn active"
                disabled={refreshing}
                onClick={() => void handleRefresh()}
              >
                <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
                {refreshing ? '同步中...' : '在线刷新胜率'}
              </button>
            </div>
          </div>

          <div className="tier-controls-row">
            <div className="tier-search-box">
              <Search size={15} className="tier-search-ico" />
              <input
                type="text"
                className="tier-search-input"
                placeholder="搜索英雄中文名 / 称号 / 英文拼音（如 斯莫德、铸星龙王、Smolder）..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="hm-search-clear"
                  onClick={() => setQuery('')}
                  aria-label="清空"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="tier-filter-pills">
              {(
                [
                  { key: 'all', label: `全部 (${tierCounts.all})` },
                  { key: 'T0', label: `T0 霸主 (${tierCounts.T0})` },
                  { key: 'T1', label: `T1 强势 (${tierCounts.T1})` },
                  { key: 'T2', label: `T2 均衡 (${tierCounts.T2})` },
                  { key: 'T3', label: `T3 一般 (${tierCounts.T3})` },
                  { key: 'T4', label: `T4 慎选 (${tierCounts.T4})` },
                ] as Array<{ key: TierFilter; label: string }>
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`mini-btn ${tierFilter === item.key ? 'active' : ''}`}
                  onClick={() => setTierFilter(item.key)}
                >
                  {item.key === 'T0' && <Flame size={11} />}
                  {item.label}
                </button>
              ))}
            </div>

            <div className="tier-sort-pills">
              <ArrowUpDown size={13} color="#94a3b8" />
              {(
                [
                  { key: 'winRateDesc', label: '胜率最高' },
                  { key: 'rankAsc', label: '排名最前' },
                  { key: 'gamesDesc', label: '登场最多' },
                  { key: 'winRateAsc', label: '胜率最低' },
                ] as Array<{ key: SortMode; label: string }>
              ).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className={`mini-btn ${sortMode === s.key ? 'active' : ''}`}
                  onClick={() => setSortMode(s.key)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="home-card tier-table-card">
          <div className="tier-table-head">
            <span>排名</span>
            <span>梯度</span>
            <span>英雄</span>
            <span>海克斯胜率</span>
            <span>对局样本</span>
            <span style={{ textAlign: 'right' }}>操作</span>
          </div>

          <div className="tier-table-body">
            {filtered.map(({ champ, tier }, idx) => {
              const wr = champ.winRate;
              const wrPct = wr !== undefined ? wr * 100 : null;
              const barPct =
                wrPct !== null ? Math.min(100, Math.max(8, ((wrPct - 42) / 18) * 100)) : 0;
              const wrCls =
                wrPct === null
                  ? 'muted'
                  : wrPct >= 53
                    ? 'god'
                    : wrPct >= 50
                      ? 'pos'
                      : wrPct < 48
                        ? 'neg'
                        : 'mid';

              return (
                <div
                  key={champ.id}
                  role="button"
                  tabIndex={0}
                  className="tier-row"
                  onClick={() => onSelectChampion(champ.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectChampion(champ.id);
                    }
                  }}
                >
                  <div className="tier-col-rank">
                    {(() => {
                      const rk = champ.rank ?? idx + 1;
                      const medalCls =
                        rk === 1 ? 'medal-1' : rk === 2 ? 'medal-2' : rk === 3 ? 'medal-3' : rk <= 10 ? 'top10' : '';
                      return (
                        <span className={`tier-rank-num ${medalCls}`}>
                          {rk <= 3 ? `★ #${rk}` : `#${rk}`}
                        </span>
                      );
                    })()}
                  </div>

                  <div className="tier-col-grade">
                    <span className={`hw-tier-pill ${tier.toLowerCase()}`} title={TIER_DESC[tier]}>
                      {tier}
                    </span>
                  </div>

                  <div className="tier-col-hero">
                    <img src={champ.iconUrl} alt={champ.zhName} loading="lazy" />
                    <div className="tier-hero-txt">
                      <strong>{champ.zhName}</strong>
                      <span>
                        {champ.zhTitle} · {champ.alias}
                      </span>
                    </div>
                  </div>

                  <div className="tier-col-wr">
                    <div className="tier-wr-line">
                      <strong className={wrCls}>
                        {wrPct !== null ? `${wrPct.toFixed(2)}%` : '--'}
                      </strong>
                    </div>
                    <div className="tier-wr-track">
                      <div className={`tier-wr-fill ${wrCls}`} style={{ width: `${barPct}%` }} />
                    </div>
                  </div>

                  <div className="tier-col-games">
                    <span>
                      {champ.games
                        ? champ.games >= 10000
                          ? `${(champ.games / 10000).toFixed(1)} 万场`
                          : `${champ.games.toLocaleString()} 场`
                        : '--'}
                    </span>
                    {champ.pickRate !== undefined && (
                      <em>登场 {(champ.pickRate * 100).toFixed(1)}%</em>
                    )}
                  </div>

                  <div className="tier-col-cta">
                    <span className="tier-open-btn">
                      攻略详情 <ArrowRight size={13} />
                    </span>
                  </div>
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div className="cw-empty" style={{ padding: '36px 16px' }}>
                未找到匹配的英雄，请尝试更换搜索词或筛选条件
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
