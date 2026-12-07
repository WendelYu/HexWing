import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  ChevronDown,
  Copy,
  Crown,
  Database,
  Download,
  ExternalLink,
  FlaskConical,
  Gauge,
  Loader2,
  Maximize2,
  RefreshCw,
  Search,
  Sparkles,
  Swords,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useMemo, useState } from 'react';
import type {
  ChampionInfo,
  LiveState,
  LocalDataStatus,
  MatchDetailParticipant,
  MatchDetailPayload,
  SummonerProfilePayload,
  SummonerRecentMatch,
} from '../../../shared/types';
import { downloadStatsPosterPng } from '../utils/statsPoster';
import { AnimatedNumber } from './AnimatedNumber';
import { MatchDetailModal } from './MatchDetailModal';
import { emitToast } from './ToastHost';

type MatchFilter = 'all' | 'hextech' | 'aram' | 'other';

interface RecentSearchItem {
  label: string;
  query: string;
  puuid?: string;
}

const RECENT_SEARCH_KEY = 'hexwing.recentPlayerSearches';
const MAX_RECENT_SEARCHES = 6;

function readRecentSearches(): RecentSearchItem[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.label === 'string' && typeof x.query === 'string')
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearches(items: RecentSearchItem[]): void {
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage quota errors.
  }
}

interface HomeDashboardProps {
  state: LiveState;
  liveChampion: ChampionInfo | null;
  summonerProfile: SummonerProfilePayload | null;
  localData: LocalDataStatus | null;
  championMap: Map<number, ChampionInfo>;
  ddragonVersion: string;
  onSelectPreview: (id: number) => void;
  onReturnToLive: () => void;
  onRefreshSummoner: () => Promise<void>;
  onStartRandomSim: () => void;
  onOpenSearch: () => void;
  onOpenLocalData: () => void;
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatDateTimeShort(ts: number): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${mi}`;
  } catch {
    return '';
  }
}

function formatNumK(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function formatSigned(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

function perfScoreTone(score: number): 'god' | 'good' | 'mid' | 'low' {
  if (score >= 76) return 'god';
  if (score >= 60) return 'good';
  if (score >= 45) return 'mid';
  return 'low';
}

const CONFIDENCE_LABEL = {
  high: '高置信度',
  medium: '中置信度',
  low: '样本较少',
} as const;

export function HomeDashboard({
  state,
  liveChampion,
  summonerProfile,
  localData,
  championMap,
  ddragonVersion,
  onSelectPreview,
  onReturnToLive,
  onRefreshSummoner,
  onStartRandomSim,
  onOpenSearch,
  onOpenLocalData,
}: HomeDashboardProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [modalMatch, setModalMatch] = useState<SummonerRecentMatch | null>(null);

  // Any-player search state
  const [searchInput, setSearchInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchedProfile, setSearchedProfile] = useState<SummonerProfilePayload | null>(null);
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>(readRecentSearches);

  // Inline match accordion expansion + cached 10-player details
  const [expandedGameIds, setExpandedGameIds] = useState<Record<number, boolean>>({});
  const [detailCache, setDetailCache] = useState<Record<number, MatchDetailPayload>>({});
  const [detailLoading, setDetailLoading] = useState<Record<number, boolean>>({});
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});

  // Poster export & copy feedback
  const [posterNotice, setPosterNotice] = useState('');
  const [copiedId, setCopiedId] = useState(false);

  const activeProfile = searchedProfile ?? summonerProfile;
  const isViewingOther = searchedProfile !== null;
  const summoner = activeProfile?.summoner ?? null;
  const overall = activeProfile?.overall;
  const aram = activeProfile?.aram;
  const ranked = activeProfile?.ranked ?? [];
  const mmr = activeProfile?.mmrEstimate;
  const perfAvg = activeProfile?.performanceAverages;
  const sideSplit = activeProfile?.sideSplit;
  const topChamps = activeProfile?.topChampions ?? [];
  const matches = activeProfile?.recentMatches ?? [];
  const version = ddragonVersion || '16.23.1';

  const recordSearchHistory = useCallback((item: RecentSearchItem) => {
    setRecentSearches((prev) => {
      const next = [
        item,
        ...prev.filter((x) => x.label !== item.label && (!item.puuid || x.puuid !== item.puuid)),
      ].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(next);
      return next;
    });
  }, []);

  const executePlayerSearch = useCallback(
    async (opts: { q?: string; puuid?: string; labelHint?: string }) => {
      const q = (opts.q || '').trim();
      const puuid = (opts.puuid || '').trim();
      if (!q && !puuid) return;

      // If searching self, immediately jump back to own profile
      if (
        summonerProfile?.summoner &&
        ((puuid && summonerProfile.summoner.puuid === puuid) ||
          (q && summonerProfile.summoner.displayName.toLowerCase() === q.toLowerCase()))
      ) {
        setSearchedProfile(null);
        setSearchError('');
        setExpandedGameIds({});
        return;
      }

      setSearching(true);
      setSearchError('');
      try {
        const qs = puuid
          ? `puuid=${encodeURIComponent(puuid)}`
          : `q=${encodeURIComponent(q)}`;
        const res = await fetch(`/api/summoner/search?${qs}`);
        const data = (await res.json()) as { profile?: SummonerProfilePayload; error?: string };
        if (!res.ok || !data.profile || !data.profile.summoner) {
          setSearchError(data.error || '未找到该玩家，请确认 玩家名#Tag 拼写正确且客户端已登录');
          return;
        }
        setSearchedProfile(data.profile);
        setExpandedGameIds({});
        const displayName = data.profile.summoner.displayName || opts.labelHint || q;
        setSearchInput(displayName);
        recordSearchHistory({
          label: displayName,
          query: displayName,
          puuid: data.profile.summoner.puuid,
        });
      } catch {
        setSearchError('查询请求失败，请确认英雄联盟客户端已运行');
      } finally {
        setSearching(false);
      }
    },
    [recordSearchHistory, summonerProfile],
  );

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executePlayerSearch({ q: searchInput });
  };

  const handleReturnSelf = () => {
    setSearchedProfile(null);
    setSearchError('');
    setExpandedGameIds({});
  };

  const removeHistoryItem = (label: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((x) => x.label !== label);
      saveRecentSearches(next);
      return next;
    });
  };

  const clearHistory = () => {
    setRecentSearches([]);
    saveRecentSearches([]);
  };

  const toggleMatchExpand = useCallback(
    async (gameId: number) => {
      const currentlyOpen = Boolean(expandedGameIds[gameId]);
      if (currentlyOpen) {
        setExpandedGameIds((prev) => ({ ...prev, [gameId]: false }));
        return;
      }
      setExpandedGameIds((prev) => ({ ...prev, [gameId]: true }));
      if (detailCache[gameId] || detailLoading[gameId]) return;

      setDetailLoading((prev) => ({ ...prev, [gameId]: true }));
      setDetailErrors((prev) => ({ ...prev, [gameId]: '' }));
      try {
        const res = await fetch(`/api/matches/${encodeURIComponent(String(gameId))}`);
        const data = (await res.json()) as { detail?: MatchDetailPayload; error?: string };
        if (!res.ok || !data.detail) {
          setDetailErrors((prev) => ({
            ...prev,
            [gameId]: data.error || '暂无法加载本局 10 人数据',
          }));
        } else {
          setDetailCache((prev) => ({ ...prev, [gameId]: data.detail! }));
        }
      } catch {
        setDetailErrors((prev) => ({
          ...prev,
          [gameId]: '拉取对局详情失败，请确认客户端运行中',
        }));
      } finally {
        setDetailLoading((prev) => ({ ...prev, [gameId]: false }));
      }
    },
    [detailCache, detailLoading, expandedGameIds],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (isViewingOther && summoner) {
        await executePlayerSearch({
          puuid: summoner.puuid,
          q: summoner.displayName,
          labelHint: summoner.displayName,
        });
      } else {
        await onRefreshSummoner();
      }
      emitToast('已同步最新战绩与隐藏分数据', 'success');
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopySummonerId = () => {
    if (!summoner?.displayName) return;
    const text = summoner.displayName;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(true);
    emitToast(`已复制召唤师 ID：${text}`, 'info');
    window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleExportPoster = () => {
    if (!activeProfile) return;
    downloadStatsPosterPng(activeProfile, championMap);
    setPosterNotice('已生成战绩海报 PNG');
    emitToast('高清战绩海报 (PNG) 已保存到下载目录', 'gold');
    window.setTimeout(() => setPosterNotice(''), 2600);
  };

  const filterCounts = useMemo(() => {
    let hextech = 0;
    let aramCount = 0;
    let other = 0;
    for (const m of matches) {
      if (m.isHextechAram) hextech += 1;
      if (m.isAram) aramCount += 1;
      else other += 1;
    }
    return { all: matches.length, hextech, aram: aramCount, other };
  }, [matches]);

  const filteredMatches = useMemo(() => {
    if (matchFilter === 'all') return matches;
    if (matchFilter === 'hextech') return matches.filter((m) => m.isHextechAram);
    if (matchFilter === 'aram') return matches.filter((m) => m.isAram);
    return matches.filter((m) => !m.isAram);
  }, [matches, matchFilter]);

  const filteredWinRate = useMemo(() => {
    if (filteredMatches.length === 0) return null;
    const w = filteredMatches.filter((m) => m.win).length;
    return { wins: w, losses: filteredMatches.length - w, pct: (w / filteredMatches.length) * 100 };
  }, [filteredMatches]);

  const primaryStats = aram && aram.games > 0 ? aram : overall;
  const primaryWrPct = Math.round((primaryStats?.winRate ?? 0) * 1000) / 10;
  const cachedHeroes = localData?.cchappyCachedCount ?? 0;
  const totalHeroes = localData?.cchappyTotalCount || localData?.championsCount || 173;
  const recentForm = matches.slice(0, 10);

  const histBins = mmr?.histogramBins ?? [];
  const histMax = Math.max(1, ...histBins);
  const perfScore = mmr?.performanceScore100 ?? perfAvg?.avgPerformanceScore ?? 50;
  const perfTone = perfScoreTone(perfScore);

  const renderInlinePlayer = (
    p: MatchDetailParticipant,
    maxDmg: number,
  ) => {
    const ch = championMap.get(p.championId);
    const isSubject = summoner?.puuid ? p.puuid === summoner.puuid : p.isLocal;
    const pTone = perfScoreTone(p.performanceScore100);
    const dmgPct = Math.min(100, Math.max(4, Math.round((p.damageDealt / Math.max(1, maxDmg)) * 100)));

    return (
      <div
        key={p.participantId}
        className={`hm-p-row ${isSubject ? 'is-subject' : ''}`}
      >
        <button
          type="button"
          className="hm-p-avatar-btn"
          title={ch ? `查看 ${ch.zhName} 出装与海克斯攻略` : ''}
          onClick={() => ch && onSelectPreview(ch.id)}
        >
          {ch ? <img src={ch.iconUrl} alt={ch.zhName} /> : <div className="hm-p-avatar-fb" />}
          <span className="hm-p-lv">{p.champLevel}</span>
        </button>

        <div className="hm-p-ident">
          <div className="hm-p-name-line">
            <button
              type="button"
              className="hm-p-name-btn"
              title={`点击查询 ${p.summonerName} 的隐藏分与近期战绩`}
              disabled={!state.lcuConnected}
              onClick={() =>
                void executePlayerSearch({
                  puuid: p.puuid,
                  q: p.summonerName,
                  labelHint: p.summonerName,
                })
              }
            >
              {p.summonerName}
            </button>
            {isSubject && <span className="md-me-tag">{isViewingOther ? 'TA' : '我'}</span>}
            {p.isMvp && <span className="md-crown mvp">MVP</span>}
            {p.isSvp && <span className="md-crown svp">SVP</span>}
          </div>
          <div className="hm-p-sub-line">
            <span className="hm-p-hero">{ch?.zhName ?? `#${p.championId}`}</span>
            <span className="hm-p-dmg-txt" title={`对英雄伤害 ${p.damageDealt.toLocaleString()}`}>
              {formatNumK(p.damageDealt)} ({(p.damageShare * 100).toFixed(0)}%)
            </span>
          </div>
          <div className="hm-p-dmg-track">
            <div className="hm-p-dmg-fill" style={{ width: `${dmgPct}%` }} />
          </div>
        </div>

        <div className="hm-p-kda">
          <strong>
            {p.kills}/<span className="d">{p.deaths}</span>/{p.assists}
          </strong>
          <span>参团 {(p.killParticipation * 100).toFixed(0)}%</span>
        </div>

        <div className="hm-p-gear">
          {p.augments.length > 0 && (
            <div className="hm-p-augs">
              {p.augments.slice(0, 4).map((a) => (
                <span key={a.id} className={`hm-aug-dot ${a.rarity || ''}`} title={a.name}>
                  {a.name.slice(0, 4)}
                </span>
              ))}
            </div>
          )}
          <div className="hm-p-items">
            {p.items.slice(0, 6).map((itemId, idx) => (
              <img
                key={`${p.participantId}-${itemId}-${idx}`}
                src={`https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${itemId}.png`}
                alt=""
                loading="lazy"
              />
            ))}
          </div>
        </div>

        <div className="hm-p-scores">
          <span
            className="hm-p-mmr"
            title={p.rankTierCn ? `排位 ${p.rankTierCn} 推算海斗分` : '暂无排位样本'}
          >
            {p.estimatedMmr ? p.estimatedMmr : '—'}
          </span>
          <span className={`hm-p-perf ${pTone}`} title={`本局表现分 ${p.performanceScore100}/100`}>
            {p.performanceScore100}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="home-dash-wrap">
      <div className="home-dash-inner pro">
        {/* Live Match Return Banner */}
        {liveChampion && (
          <button type="button" className="home-live-banner" onClick={onReturnToLive}>
            <div className="home-live-left">
              <img src={liveChampion.iconUrl} alt={liveChampion.zhName} />
              <div>
                <div className="home-live-title">
                  当前
                  {state.phase === 'ChampSelect'
                    ? '选人中'
                    : state.phase === 'Simulated'
                      ? '模拟测试中'
                      : '对局进行中'}
                  ：{liveChampion.zhName}
                </div>
                <div className="home-live-sub">点击立即回到英雄大数据与出装攻略界面</div>
              </div>
            </div>
            <span className="home-live-cta">
              回到攻略 <ArrowRight size={14} />
            </span>
          </button>
        )}

        {/* Top Player Search Bar (Any-Player Hidden MMR & Match Lookup) */}
        <section className="home-card hm-search-card">
          <div className="hm-search-head">
            <div className="hm-search-title-group">
              <Gauge size={16} color="#2dd4bf" />
              <div>
                <h2>隐藏分与战绩中心</h2>
                <span>查询自己或任意同区玩家的隐藏分 (MMR)、同局分布、8项场均表现与 10 人对局明细</span>
              </div>
            </div>
            {isViewingOther && (
              <button type="button" className="mini-btn active" onClick={handleReturnSelf}>
                <ArrowLeft size={12} />
                返回我的战绩
              </button>
            )}
          </div>

          <form className="hm-search-form" onSubmit={handleSearchSubmit}>
            <div className="hm-search-input-wrap">
              <Search size={15} className="hm-search-ico" />
              <input
                type="text"
                className="hm-search-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="输入 玩家名称#Tag 查询（例如 召唤师示例#12345），或点击任意对局里的队友/对手名字直查"
                disabled={searching}
              />
              {searchInput && (
                <button
                  type="button"
                  className="hm-search-clear"
                  onClick={() => setSearchInput('')}
                  aria-label="清空输入"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="hm-search-submit"
              disabled={searching || !searchInput.trim() || !state.lcuConnected}
              title={state.lcuConnected ? '查询该玩家的隐藏分与近期 20 场对局' : '需启动英雄联盟客户端后才可查其他玩家'}
            >
              {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
              {searching ? '查询中' : '查询'}
            </button>
          </form>

          {(recentSearches.length > 0 || searchError) && (
            <div className="hm-search-foot">
              {recentSearches.length > 0 && (
                <div className="hm-recent-bar">
                  <span className="hm-recent-label">最近查询：</span>
                  {recentSearches.map((item) => (
                    <span key={item.label} className="hm-recent-chip">
                      <button
                        type="button"
                        className="hm-recent-chip-btn"
                        disabled={searching || !state.lcuConnected}
                        onClick={() =>
                          void executePlayerSearch({
                            puuid: item.puuid,
                            q: item.query,
                            labelHint: item.label,
                          })
                        }
                      >
                        {item.label}
                      </button>
                      <button
                        type="button"
                        className="hm-recent-chip-x"
                        onClick={() => removeHistoryItem(item.label)}
                        aria-label="删除历史"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                  <button type="button" className="hm-clear-hist-btn" onClick={clearHistory}>
                    <Trash2 size={11} />
                    清空历史
                  </button>
                </div>
              )}
              {searchError && <div className="hm-search-err">{searchError}</div>}
            </div>
          )}
        </section>

        {/* Main 2-Column Esports Dashboard Grid */}
        <div className="home-pro-grid">
          {/* LEFT SIDEBAR: Summoner + MMR Hero + Poster + Side Split + Top Champions */}
          <aside className="home-pro-sidebar">
            {/* Identity Card */}
            <section className="home-card hm-side-card">
              <div className="hm-id-row">
                {summoner ? (
                  <img
                    className="home-avatar sm"
                    src={summoner.profileIconUrl}
                    alt={summoner.displayName}
                  />
                ) : (
                  <div className="home-avatar sm placeholder">
                    <Swords size={20} color="#c8aa6e" />
                  </div>
                )}
                <div className="hm-id-meta">
                  <div className="hm-id-name-row">
                    <div className="hm-id-name" title={summoner?.displayName || ''}>
                      {summoner ? summoner.displayName : '等待客户端登录'}
                    </div>
                    {summoner && (
                      <button
                        type="button"
                        className={`hm-copy-btn ${copiedId ? 'copied' : ''}`}
                        onClick={handleCopySummonerId}
                        title="一键复制召唤师 ID"
                      >
                        {copiedId ? <Check size={11} /> : <Copy size={11} />}
                      </button>
                    )}
                  </div>
                  <div className="hm-id-tags">
                    {summoner && summoner.summonerLevel > 0 && (
                      <span className="home-lv-pill">Lv.{summoner.summonerLevel}</span>
                    )}
                    {isViewingOther ? (
                      <span className="home-src-pill searched">玩家查询</span>
                    ) : activeProfile?.source === 'lcu' ? (
                      <span className="home-src-pill live">客户端实时</span>
                    ) : activeProfile?.source === 'cache' ? (
                      <span className="home-src-pill cache">本地缓存</span>
                    ) : null}
                  </div>
                </div>
              </div>

              {ranked.length > 0 && (
                <div className="home-ranked-row">
                  {ranked.map((rq) => (
                    <span key={rq.queueType} className={`home-rank-pill tier-${rq.tier.toLowerCase()}`}>
                      <Award size={10} />
                      {rq.label} · {rq.tierCn}
                      {rq.division ? ` ${rq.division}` : ''} {rq.leaguePoints}LP
                    </span>
                  ))}
                </div>
              )}

              <div className="hm-side-actions">
                <button
                  type="button"
                  className="mini-btn active"
                  style={{ flex: 1, justifyContent: 'center' }}
                  disabled={refreshing || !state.lcuConnected}
                  onClick={() => void handleRefresh()}
                >
                  <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
                  {refreshing ? '同步中' : '刷新战绩'}
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={onOpenLocalData}
                >
                  {localData?.offlineMode ? <WifiOff size={12} /> : <Database size={12} />}
                  数据 {cachedHeroes}/{totalHeroes}
                </button>
              </div>
            </section>

            {/* Hidden MMR Hero Card */}
            {mmr && (
              <section className="home-card hm-mmr-hero">
                <div className="hm-mmr-top">
                  <span className="hm-mmr-dot-title">
                    <span className="hm-live-dot" />
                    当前隐藏分
                  </span>
                  <span className="home-mmr-conf">{CONFIDENCE_LABEL[mmr.confidence]}</span>
                </div>

                <div className="hm-mmr-num-row">
                  <strong className="hm-mmr-big">
                    <AnimatedNumber value={mmr.mmr} />
                  </strong>
                  <span className="hm-mmr-unc">±{mmr.uncertainty}</span>
                  <span className={`home-mmr-tier tier-${mmr.equivalentTierKey.toLowerCase()}`}>
                    {mmr.equivalentTier}
                  </span>
                </div>

                <div className="hm-mmr-pct-row">
                  <span className="hm-mmr-pct">{mmr.percentileText}</span>
                  {activeProfile?.updatedAt && (
                    <span className="hm-mmr-time">
                      更新 {formatDateTimeShort(activeProfile.updatedAt)}
                    </span>
                  )}
                </div>

                {/* 0..4000 Distribution Histogram */}
                {histBins.length > 0 && (
                  <div className="hm-hist-box" title="本区海克斯隐藏分分布直方图（金色标杆为当前位置）">
                    <div className="hm-hist-bars">
                      {histBins.map((v, idx) => {
                        const isMine = idx === mmr.histogramMyBin;
                        const hPct = Math.max(10, Math.round((v / histMax) * 100));
                        return (
                          <div key={idx} className={`hm-hist-col ${isMine ? 'mine' : ''}`}>
                            {isMine && <span className="hm-hist-pin" />}
                            <div className="hm-hist-bar" style={{ height: `${hPct}%` }} />
                          </div>
                        );
                      })}
                    </div>
                    <div className="hm-hist-axis">
                      <span>0</span>
                      <span>2,000</span>
                      <span>4,000</span>
                    </div>
                  </div>
                )}

                {/* Performance Score 0..100 */}
                <div className="hm-perf-box">
                  <div className="hm-perf-head">
                    <span>表现分</span>
                    <div className="hm-perf-val">
                      <strong className={perfTone}>
                        <AnimatedNumber value={perfScore} />
                      </strong>
                      <em>/100</em>
                    </div>
                  </div>
                  <div className="hm-perf-track">
                    <div
                      className={`hm-perf-fill ${perfTone}`}
                      style={{ width: `${Math.min(100, Math.max(4, perfScore))}%` }}
                    />
                  </div>
                  <div className="hm-perf-foot">
                    <span className={`hm-perf-pill ${perfTone}`}>{mmr.performanceLabel}</span>
                    <span className="hm-perf-sub">
                      {mmr.breakdown.lobbyAvgUsed
                        ? `同局均分 ${mmr.breakdown.lobbyAvgUsed}`
                        : `基准 ${mmr.breakdown.baseFromRank}`}
                      {' · 修正 '}
                      {formatSigned(mmr.breakdown.winRateDelta + mmr.breakdown.performanceDelta)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="hm-poster-btn"
                  onClick={handleExportPoster}
                >
                  <Download size={14} />
                  {posterNotice || '生成可分享战绩海报 (PNG)'}
                </button>
              </section>
            )}

            {/* Recent WinRate + Blue/Red Side Split */}
            {summoner && primaryStats && primaryStats.games > 0 && (
              <section className="home-card hm-side-card">
                <div className="hm-wr-head">
                  <span>
                    近期战绩 · 近 {primaryStats.games} 场
                  </span>
                  <span className="hm-wr-wl">
                    <b className="pos">{primaryStats.wins}胜</b> · <b className="neg">{primaryStats.losses}负</b>
                  </span>
                </div>

                <div className="hm-wr-val-row">
                  <strong className={primaryWrPct >= 50 ? 'pos' : 'neg'}>
                    <AnimatedNumber value={primaryWrPct} decimals={1} suffix="%" />
                  </strong>
                  <span>胜率</span>
                  {overall && overall.streakCount >= 2 && (
                    <span className={`hm-streak-chip ${overall.streakType}`}>
                      {overall.streakCount}
                      {overall.streakType === 'win' ? '连胜' : '连败'}
                    </span>
                  )}
                </div>

                <div className="home-wr-bar">
                  <div
                    className={`home-wr-fill ${primaryWrPct >= 50 ? 'pos' : 'neg'}`}
                    style={{ width: `${Math.min(100, Math.max(4, primaryWrPct))}%` }}
                  />
                </div>

                {recentForm.length > 0 && (
                  <div className="home-form-dots" title="从左到右为最近到更早对局">
                    {recentForm.map((m) => (
                      <span
                        key={m.gameId}
                        className={`home-form-dot ${m.win ? 'win' : 'loss'}`}
                      >
                        {m.win ? 'W' : 'L'}
                      </span>
                    ))}
                  </div>
                )}

                {sideSplit && (sideSplit.blue.games > 0 || sideSplit.red.games > 0) && (
                  <div className="hm-side-split">
                    <div className="hm-split-head">
                      <span>阵营</span>
                      <span>战绩</span>
                      <span>占比</span>
                      <span>胜率</span>
                    </div>
                    <div className="hm-split-row">
                      <span className="hm-split-side blue">
                        <i /> 蓝方
                      </span>
                      <span>
                        {sideSplit.blue.games}场 <b className="pos">{sideSplit.blue.wins}胜</b>{' '}
                        <b className="neg">{sideSplit.blue.losses}负</b>
                      </span>
                      <span>{(sideSplit.blue.share * 100).toFixed(1)}%</span>
                      <span className={sideSplit.blue.winRate >= 0.5 ? 'pos b' : 'neg b'}>
                        {(sideSplit.blue.winRate * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="hm-split-row">
                      <span className="hm-split-side red">
                        <i /> 红方
                      </span>
                      <span>
                        {sideSplit.red.games}场 <b className="pos">{sideSplit.red.wins}胜</b>{' '}
                        <b className="neg">{sideSplit.red.losses}负</b>
                      </span>
                      <span>{(sideSplit.red.share * 100).toFixed(1)}%</span>
                      <span className={sideSplit.red.winRate >= 0.5 ? 'pos b' : 'neg b'}>
                        {(sideSplit.red.winRate * 100).toFixed(1)}%
                      </span>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Frequent Champions */}
            {topChamps.length > 0 && (
              <section className="home-card hm-side-card">
                <div className="home-sec-title">近期常用英雄（点击查攻略）</div>
                <div className="hm-top-champ-list">
                  {topChamps.slice(0, 5).map((tc) => {
                    const ch = championMap.get(tc.championId);
                    if (!ch) return null;
                    const kda = ((tc.avgKills + tc.avgAssists) / Math.max(1, tc.avgDeaths)).toFixed(1);
                    return (
                      <button
                        key={tc.championId}
                        type="button"
                        className="hm-tc-row"
                        onClick={() => onSelectPreview(tc.championId)}
                      >
                        <img src={ch.iconUrl} alt={ch.zhName} />
                        <div className="hm-tc-mid">
                          <span className="hm-tc-name">{ch.zhName}</span>
                          <span className="hm-tc-sub">
                            {tc.avgKills}/{tc.avgDeaths}/{tc.avgAssists} · KDA {kda}
                          </span>
                        </div>
                        <div className="hm-tc-right">
                          <b className={tc.winRate >= 0.5 ? 'pos' : 'neg'}>
                            {(tc.winRate * 100).toFixed(0)}%
                          </b>
                          <span>
                            {tc.wins}胜{tc.games - tc.wins}负
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </aside>

          {/* RIGHT MAIN COLUMN: 8-Stat Strip + Lobby Rug Plot + Inline Accordion Match History */}
          <div className="home-pro-main">
            {/* 8-Stat Performance Averages Strip */}
            {summoner && (perfAvg || (overall && overall.games > 0)) && (
              <section className="home-card hm-stats-card">
                <div className="hm-sec-top">
                  <span className="home-sec-title">表现统计</span>
                  <span className="hm-sec-note">
                    {perfAvg
                      ? `近 ${perfAvg.sampleCount} 场全量场均`
                      : `近 ${overall?.games ?? 0} 场场均`}
                  </span>
                </div>
                <div className="hm-stat8-grid">
                  <div className="hm-stat-box">
                    <span>场均 KDA</span>
                    <strong>{(perfAvg?.avgKdaRatio ?? overall?.kdaRatio ?? 0).toFixed(2)}</strong>
                    <em>
                      {perfAvg?.avgKills ?? overall?.avgKills ?? 0}/
                      {perfAvg?.avgDeaths ?? overall?.avgDeaths ?? 0}/
                      {perfAvg?.avgAssists ?? overall?.avgAssists ?? 0}
                    </em>
                  </div>
                  <div className="hm-stat-box">
                    <span>参团率</span>
                    <strong className="teal">
                      {perfAvg ? `${(perfAvg.avgKillParticipation * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>击杀参与比例</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>伤害比</span>
                    <strong className="orange">
                      {perfAvg ? `${(perfAvg.avgDamageShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队输出</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>承伤比</span>
                    <strong className="blue">
                      {perfAvg ? `${(perfAvg.avgDamageTakenShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队承伤</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>经济比</span>
                    <strong className="gold">
                      {perfAvg ? `${(perfAvg.avgGoldShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队经济</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>补刀比</span>
                    <strong>
                      {perfAvg ? `${(perfAvg.avgCsShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队补兵</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>伤害转化</span>
                    <strong className="purple">
                      {perfAvg ? `${(perfAvg.avgDamageConversion * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>伤害 / 经济</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>场均时长</span>
                    <strong>{perfAvg ? formatDuration(perfAvg.avgDurationSec) : '--'}</strong>
                    <em>平均每局用时</em>
                  </div>
                </div>
              </section>
            )}

            {/* Lobby Average MMR & Horizontal Rug Plot (Hexdata Style) */}
            {mmr?.lobby && mmr.lobby.totalSamples >= 4 && (
              <section className="home-card hm-lobby-card">
                <div className="hm-lobby-top">
                  <div className="hm-lobby-left">
                    <span className="hm-lobby-label">近期对局均分</span>
                    <div className="hm-lobby-nums">
                      <strong>
                        <AnimatedNumber value={mmr.lobby.avgLobbyMmr} locale />
                      </strong>
                      <span>
                        大多在 {mmr.lobby.rangeLow.toLocaleString()}–{mmr.lobby.rangeHigh.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <div className="hm-lobby-right">
                    <span className="hm-lobby-rank">
                      同局位置 <b>第 {mmr.lobby.myRankInSamples} / {mmr.lobby.totalSamples}</b>
                    </span>
                    <span className="hm-lobby-med">
                      中位数 {mmr.lobby.medianLobbyMmr.toLocaleString()}
                    </span>
                  </div>
                </div>

                {(() => {
                  const lb = mmr.lobby!;
                  const span = Math.max(100, lb.maxLobbyMmr - lb.minLobbyMmr);
                  const toPct = (v: number) =>
                    Math.max(1, Math.min(99, ((v - lb.minLobbyMmr) / span) * 100));
                  const lowPct = toPct(lb.rangeLow);
                  const highPct = toPct(lb.rangeHigh);
                  const medPct = toPct(lb.medianLobbyMmr);
                  const myPct = toPct(mmr.mmr);
                  return (
                    <div className="hm-rug-wrap">
                      <div className="hm-rug-track">
                        <div
                          className="hm-rug-iqr"
                          style={{
                            left: `${lowPct}%`,
                            width: `${Math.max(2, highPct - lowPct)}%`,
                          }}
                        />
                        {lb.samples.map((s, idx) => (
                          <span
                            key={`${s}-${idx}`}
                            className="hm-rug-tick"
                            style={{ left: `${toPct(s)}%` }}
                            title={`同局玩家预估分 ${s}`}
                          />
                        ))}
                        <span
                          className="hm-rug-med"
                          style={{ left: `${medPct}%` }}
                          title={`同局中位数 ${lb.medianLobbyMmr}`}
                        />
                        <span
                          className="hm-rug-me"
                          style={{ left: `${myPct}%` }}
                          title={`当前玩家预估分 ${mmr.mmr}`}
                        >
                          <i />
                        </span>
                      </div>
                      <div className="hm-rug-axis">
                        <span>{lb.minLobbyMmr.toLocaleString()}</span>
                        <span>中位数 {lb.medianLobbyMmr.toLocaleString()}</span>
                        <span>{lb.maxLobbyMmr.toLocaleString()}</span>
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

            {/* Recent Matches List with Inline 5v5 Accordion Expansion */}
            {matches.length > 0 ? (
              <section className="home-card hm-matches-card">
                <div className="home-sec-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="home-sec-title">
                      近期对局 ({filteredMatches.length})
                    </span>
                    {filteredWinRate && (
                      <span className="home-filter-summary">
                        {filteredWinRate.wins}胜 {filteredWinRate.losses}负 ·{' '}
                        <b className={filteredWinRate.pct >= 50 ? 'pos' : 'neg'}>
                          {filteredWinRate.pct.toFixed(0)}%
                        </b>
                      </span>
                    )}
                    <span className="hm-expand-tip">点击任意对局原地展开 5v5 全员详情</span>
                  </div>
                  <div className="home-filter-tabs">
                    <button
                      type="button"
                      className={`mini-btn ${matchFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setMatchFilter('all')}
                    >
                      全部 ({filterCounts.all})
                    </button>
                    {filterCounts.hextech > 0 && (
                      <button
                        type="button"
                        className={`mini-btn ${matchFilter === 'hextech' ? 'active' : ''}`}
                        onClick={() => setMatchFilter('hextech')}
                      >
                        海克斯 ({filterCounts.hextech})
                      </button>
                    )}
                    {filterCounts.aram > 0 && (
                      <button
                        type="button"
                        className={`mini-btn ${matchFilter === 'aram' ? 'active' : ''}`}
                        onClick={() => setMatchFilter('aram')}
                      >
                        大乱斗 ({filterCounts.aram})
                      </button>
                    )}
                    {filterCounts.other > 0 && (
                      <button
                        type="button"
                        className={`mini-btn ${matchFilter === 'other' ? 'active' : ''}`}
                        onClick={() => setMatchFilter('other')}
                      >
                        其他 ({filterCounts.other})
                      </button>
                    )}
                  </div>
                </div>

                <div className="hm-match-list">
                  {filteredMatches.map((m) => {
                    const ch = championMap.get(m.championId);
                    const isOpen = Boolean(expandedGameIds[m.gameId]);
                    const detail = detailCache[m.gameId];
                    const isLoading = Boolean(detailLoading[m.gameId]);
                    const errMsg = detailErrors[m.gameId];
                    const kdaVal = (m.kills + m.assists) / Math.max(1, m.deaths);
                    const matchAvgMmr =
                      m.blueAvgMmr && m.redAvgMmr
                        ? Math.round((m.blueAvgMmr + m.redAvgMmr) / 2)
                        : m.myTeamAvgMmr || m.enemyTeamAvgMmr;
                    const score100 = m.performanceScore100;

                    return (
                      <div
                        key={m.gameId}
                        className={`hm-match-card ${m.win ? 'win' : 'loss'} ${isOpen ? 'open' : ''}`}
                      >
                        {/* Summary Row */}
                        <div
                          role="button"
                          tabIndex={0}
                          className="hm-match-head"
                          onClick={() => void toggleMatchExpand(m.gameId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void toggleMatchExpand(m.gameId);
                            }
                          }}
                        >
                          <div className="hm-m-left">
                            <span className={`hm-m-result ${m.win ? 'win' : 'loss'}`}>
                              {m.win ? '胜利' : '失败'}
                            </span>

                            <button
                              type="button"
                              className="hm-m-hero-btn"
                              title={ch ? `点击查看 ${ch.zhName} 大数据出装与海克斯` : ''}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (ch) onSelectPreview(ch.id);
                              }}
                            >
                              {ch ? (
                                <img src={ch.iconUrl} alt={ch.zhName} />
                              ) : (
                                <div className="hm-m-hero-fb" />
                              )}
                            </button>

                            <div className="hm-m-meta">
                              <div className="hm-m-name-row">
                                <span className="hm-m-hero-name">
                                  {ch?.zhName ?? `英雄 #${m.championId}`}
                                </span>
                                <span
                                  className={`home-mode-tag ${
                                    m.isHextechAram ? 'hex' : m.isAram ? 'aram' : ''
                                  }`}
                                >
                                  {m.queueLabel}
                                </span>
                                {m.teamId && (
                                  <span className={`hm-side-tag ${m.teamId === 100 ? 'blue' : 'red'}`}>
                                    {m.teamId === 100 ? '蓝方' : '红方'}
                                  </span>
                                )}
                                {score100 !== undefined && (
                                  <span className={`hm-m-perf-tag ${perfScoreTone(score100)}`}>
                                    表现分 {score100}
                                  </span>
                                )}
                                {m.multikillLabel && (
                                  <span className="home-multi-tag">{m.multikillLabel}</span>
                                )}
                              </div>
                              <div className="hm-m-sub">
                                {m.gameCreation > 0 && <span>{formatDateTimeShort(m.gameCreation)}</span>}
                                <span>{formatDuration(m.gameDuration)}</span>
                                {m.damageDealt && m.damageDealt > 0 && (
                                  <span>伤害 {formatNumK(m.damageDealt)}</span>
                                )}
                                {m.killParticipation !== undefined && (
                                  <span>参团 {(m.killParticipation * 100).toFixed(0)}%</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="hm-m-kda">
                            <strong>
                              {m.kills}/<span className="d">{m.deaths}</span>/{m.assists}
                            </strong>
                            <span>
                              KDA {kdaVal.toFixed(2)}
                              {m.damageConversion ? ` · 伤转 ${(m.damageConversion * 100).toFixed(0)}%` : ''}
                            </span>
                          </div>

                          <div className="hm-m-gear">
                            {m.augments && m.augments.length > 0 && (
                              <div className="hm-m-augs">
                                {m.augments.slice(0, 4).map((a) => (
                                  <span
                                    key={a.id}
                                    className={`md-aug-chip ${a.rarity || ''}`}
                                    title={a.name}
                                  >
                                    {a.name}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="hm-m-items">
                              {m.items.slice(0, 6).map((itemId, idx) => (
                                <img
                                  key={`${m.gameId}-${itemId}-${idx}`}
                                  src={`https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${itemId}.png`}
                                  alt=""
                                  loading="lazy"
                                />
                              ))}
                            </div>
                          </div>

                          <div className="hm-m-mmr">
                            {matchAvgMmr ? (
                              <>
                                <div className="hm-m-mmr-line">
                                  <span>均 <b>{matchAvgMmr}</b></span>
                                  {m.mmrDiff !== undefined && (
                                    <span className={m.mmrDiff >= 0 ? 'pos' : 'neg'}>
                                      差 {formatSigned(m.mmrDiff)}
                                    </span>
                                  )}
                                </div>
                                <div className="hm-m-mmr-line sub">
                                  {m.myTeamAvgMmr && <span>队 {m.myTeamAvgMmr}</span>}
                                  {m.enemyTeamAvgMmr && <span>敌 {m.enemyTeamAvgMmr}</span>}
                                </div>
                              </>
                            ) : (
                              <span className="hm-m-mmr-empty">展开看10人</span>
                            )}
                          </div>

                          <span className={`hm-m-chevron ${isOpen ? 'open' : ''}`} aria-hidden="true">
                            <ChevronDown size={16} />
                          </span>
                        </div>

                        {/* Inline 5v5 Side-by-Side Expanded Panel */}
                        {isOpen && (
                          <div className="hm-expand-body">
                            {isLoading && (
                              <div className="hm-skel-grid" aria-label="正在加载 10 人数据">
                                {[0, 1].map((side) => (
                                  <div key={side} className="hm-skel-col">
                                    <div className="hm-skel-bar head" />
                                    {[0, 1, 2, 3, 4].map((row) => (
                                      <div key={row} className="hm-skel-row">
                                        <span className="hm-skel-avatar" />
                                        <span className="hm-skel-bar mid" />
                                        <span className="hm-skel-bar short" />
                                      </div>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            )}

                            {!isLoading && errMsg && (
                              <div className="hm-expand-state err">{errMsg}</div>
                            )}

                            {!isLoading && detail && (
                              <>
                                <div className="hm-teams-grid">
                                  {detail.teams.map((team) => {
                                    const isBlue = team.teamId === 100;
                                    return (
                                      <div
                                        key={team.teamId}
                                        className={`hm-team-col ${isBlue ? 'blue' : 'red'} ${
                                          team.win ? 'win' : 'loss'
                                        }`}
                                      >
                                        <div className="hm-team-head">
                                          <div className="hm-team-title">
                                            <span className={`md-team-dot ${isBlue ? 'blue' : 'red'}`} />
                                            <strong>
                                              {isBlue ? '蓝方队伍' : '红方队伍'}
                                            </strong>
                                            <span className={`hm-team-wl ${team.win ? 'win' : 'loss'}`}>
                                              {team.win ? '胜' : '负'}
                                            </span>
                                            <span className="hm-team-kda">
                                              {team.totalKills}/{team.totalDeaths}/{team.totalAssists}
                                            </span>
                                          </div>
                                          <div className="hm-team-mmr">
                                            {team.avgMmr ? `均分 ${team.avgMmr}` : `输出 ${formatNumK(team.totalDamage)}`}
                                          </div>
                                        </div>

                                        <div className="hm-team-players">
                                          {team.participants.map((p) =>
                                            renderInlinePlayer(p, detail.maxDamage),
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="hm-expand-foot">
                                  <span className="hm-expand-hint">
                                    <Sparkles size={11} />
                                    点击任意玩家名字可直接查 TA 的隐藏分，点击英雄头像查攻略
                                  </span>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    {ch && (
                                      <button
                                        type="button"
                                        className="mini-btn"
                                        onClick={() => onSelectPreview(ch.id)}
                                      >
                                        <ExternalLink size={11} />
                                        查 {ch.zhName} 攻略
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="mini-btn active"
                                      onClick={() => setModalMatch(m)}
                                    >
                                      <Maximize2 size={11} />
                                      全屏深度对比
                                    </button>
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : (
              <section className="home-card hm-empty-card">
                <Crown size={28} color="#c8aa6e" />
                <h3>{summoner ? '暂无近期有效对局记录' : '等待英雄联盟客户端连接'}</h3>
                <p>
                  {summoner
                    ? '完成一局海克斯大乱斗后，点击「刷新战绩」即可查看完整隐藏分、同局分布与 10 人数据。'
                    : '打开英雄联盟客户端登录后，HexWing 将自动同步你的隐藏分、8项场均表现与近期 20 场完整 10 人战绩，并自动离线缓存。'}
                </p>
              </section>
            )}

            {/* Compact Diagnostics & Quick Actions */}
            <section className="home-card home-footer-card">
              <div className="home-diag-row">
                <div className="home-diag-pill">
                  <span>客户端选人监听 (LCU)</span>
                  <b style={{ color: state.lcuConnected ? '#34d399' : '#94a3b8' }}>
                    {state.lcuConnected ? '已连接' : '未检测到'}
                  </b>
                </div>
                <div className="home-diag-pill">
                  <span>对局内识别 (2999)</span>
                  <b style={{ color: state.liveClientConnected ? '#34d399' : '#94a3b8' }}>
                    {state.liveClientConnected ? '对局中' : '待机'}
                  </b>
                </div>
                <div className="home-diag-pill">
                  <span>本地数据模式</span>
                  <b style={{ color: localData?.offlineMode ? '#4ade80' : '#0ac8b9' }}>
                    {localData?.offlineMode ? '纯离线' : `已缓存 ${cachedHeroes}/${totalHeroes}`}
                  </b>
                </div>
              </div>

              <div className="home-quick-actions">
                <button type="button" className="primary-btn" style={{ flex: 1 }} onClick={onStartRandomSim}>
                  <FlaskConical size={15} />
                  开启模拟选人测试
                </button>
                <button type="button" className="secondary-btn" onClick={onOpenSearch}>
                  <Search size={15} />
                  手动查英雄
                </button>
                <button type="button" className="secondary-btn" onClick={onOpenLocalData}>
                  <Database size={15} />
                  数据本地化管理
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>

      {modalMatch && (
        <MatchDetailModal
          match={modalMatch}
          championMap={championMap}
          ddragonVersion={version}
          subjectPuuid={summoner?.puuid}
          onClose={() => setModalMatch(null)}
          onSelectChampionGuide={(id) => onSelectPreview(id)}
          onSearchPlayer={
            state.lcuConnected
              ? (puuid, name) => {
                  setModalMatch(null);
                  void executePlayerSearch({ puuid, q: name, labelHint: name });
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
