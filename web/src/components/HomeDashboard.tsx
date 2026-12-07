import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  CloudDownload,
  Copy,
  Crown,
  Database,
  ExternalLink,
  Gauge,
  HelpCircle,
  Image as ImageIcon,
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
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { describeSummonerSpell } from '../../../shared/summonerSpells';
import type {
  AugmentRarity,
  ChampionInfo,
  LiveBattlePayload,
  LiveState,
  LocalDataStatus,
  MatchDetailParticipant,
  MatchDetailPayload,
  SummonerProfilePayload,
  SummonerRecentMatch,
} from '../../../shared/types';
import { copyPosterCanvasToClipboard, renderStatsPosterCanvas } from '../utils/statsPoster';
import { AnimatedNumber } from './AnimatedNumber';
import { LiveBattleStripCard } from './LiveBattleView';
import { MatchDetailModal } from './MatchDetailModal';
import { StatsPosterModal } from './StatsPosterModal';
import { emitToast } from './ToastHost';

type MatchFilter = 'all' | 'hextech' | 'aram' | 'other';

interface SavedAccountItem {
  label: string;
  query: string;
  puuid?: string;
}

const RECENT_SEARCH_KEY = 'hexwing.recentPlayerSearches';
const FAVORITE_ACCOUNTS_KEY = 'hexwing.favoriteAccounts';
const MAX_RECENT_SEARCHES = 6;
const MAX_FAVORITES = 20;

function readSavedList(key: string, max: number): SavedAccountItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.label === 'string' && typeof x.query === 'string')
      .slice(0, max);
  } catch {
    return [];
  }
}

function writeSavedList(key: string, items: SavedAccountItem[], max: number): void {
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, max)));
  } catch {
    // Ignore storage quota errors.
  }
}

interface HomeDashboardProps {
  state: LiveState;
  liveChampion: ChampionInfo | null;
  summonerProfile: SummonerProfilePayload | null;
  liveBattle: LiveBattlePayload | null;
  localData: LocalDataStatus | null;
  championMap: Map<number, ChampionInfo>;
  ddragonVersion: string;
  pendingInspectPlayer?: { puuid?: string; name: string; nonce: number } | null;
  onSelectPreview: (id: number) => void;
  onReturnToLive: () => void;
  onRefreshSummoner: () => Promise<void>;
  onOpenLiveBattle: () => void;
  onOpenTierList: () => void;
  onOpenSearch: () => void;
  onOpenDownloads: () => void;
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

function formatSigned(n: number, decimals = 0): string {
  const fixed = decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
  return n > 0 ? `+${fixed}` : fixed;
}

function perfScoreTone(score: number): 'god' | 'good' | 'mid' | 'low' {
  if (score >= 78) return 'god';
  if (score >= 62) return 'good';
  if (score >= 46) return 'mid';
  return 'low';
}

function rarityGlyph(r?: AugmentRarity): string {
  if (r === 'prismatic') return '✦';
  if (r === 'silver') return '◈';
  return '❂';
}

const CONFIDENCE_LABEL = {
  high: '高稳定性',
  medium: '中稳定性',
  low: '样本积累中',
} as const;

export function HomeDashboard({
  state,
  liveChampion,
  summonerProfile,
  liveBattle,
  localData,
  championMap,
  ddragonVersion,
  pendingInspectPlayer,
  onSelectPreview,
  onReturnToLive,
  onRefreshSummoner,
  onOpenLiveBattle,
  onOpenTierList,
  onOpenSearch,
  onOpenDownloads,
}: HomeDashboardProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [modalMatch, setModalMatch] = useState<SummonerRecentMatch | null>(null);
  const [showPosterModal, setShowPosterModal] = useState(false);
  const [quickCopyingPoster, setQuickCopyingPoster] = useState(false);
  const [showMmrExplain, setShowMmrExplain] = useState(false);

  // Any-player search & Favorite accounts (0/20)
  const [searchInput, setSearchInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchedProfile, setSearchedProfile] = useState<SummonerProfilePayload | null>(null);
  const [recentSearches, setRecentSearches] = useState<SavedAccountItem[]>(() =>
    readSavedList(RECENT_SEARCH_KEY, MAX_RECENT_SEARCHES),
  );
  const [favorites, setFavorites] = useState<SavedAccountItem[]>(() =>
    readSavedList(FAVORITE_ACCOUNTS_KEY, MAX_FAVORITES),
  );
  const [showFavDropdown, setShowFavDropdown] = useState(false);

  // Inline match accordion expansion + cached 10-player details
  const [expandedGameIds, setExpandedGameIds] = useState<Record<number, boolean>>({});
  const [detailCache, setDetailCache] = useState<Record<number, MatchDetailPayload>>({});
  const [detailLoading, setDetailLoading] = useState<Record<number, boolean>>({});
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});

  const [copiedId, setCopiedId] = useState(false);

  const activeProfile = searchedProfile ?? summonerProfile;
  const isViewingOther = searchedProfile !== null;
  const summoner = activeProfile?.summoner ?? null;
  const overall = activeProfile?.overall;
  const aram = activeProfile?.aram;
  const ranked = activeProfile?.ranked ?? [];
  const mmr = activeProfile?.mmrEstimate;
  const perfAvg = activeProfile?.performanceAverages;
  const persona = activeProfile?.persona;
  const highlight = activeProfile?.highlightMatch;
  const sideSplit = activeProfile?.sideSplit;
  const topChamps = activeProfile?.topChampions ?? [];
  const matches = activeProfile?.recentMatches ?? [];
  const version = ddragonVersion || '16.23.1';

  const recordSearchHistory = useCallback((item: SavedAccountItem) => {
    setRecentSearches((prev) => {
      const next = [
        item,
        ...prev.filter((x) => x.label !== item.label && (!item.puuid || x.puuid !== item.puuid)),
      ].slice(0, MAX_RECENT_SEARCHES);
      writeSavedList(RECENT_SEARCH_KEY, next, MAX_RECENT_SEARCHES);
      return next;
    });
  }, []);

  const executePlayerSearch = useCallback(
    async (opts: { q?: string; puuid?: string; labelHint?: string }) => {
      const q = (opts.q || '').trim();
      const puuid = (opts.puuid || '').trim();
      if (!q && !puuid) return;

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
          setSearchError(data.error || '未找到该玩家，请确认 游戏名称#编号 拼写正确且客户端已登录');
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

  // Handle jump-to-inspect requests from LiveBattleView
  useEffect(() => {
    if (!pendingInspectPlayer) return;
    void executePlayerSearch({
      puuid: pendingInspectPlayer.puuid,
      q: pendingInspectPlayer.name,
      labelHint: pendingInspectPlayer.name,
    });
  }, [pendingInspectPlayer, executePlayerSearch]);

  const isCurrentFavorited = useMemo(() => {
    if (!summoner) return false;
    return favorites.some(
      (f) =>
        (summoner.puuid && f.puuid === summoner.puuid) ||
        f.label.toLowerCase() === summoner.displayName.toLowerCase(),
    );
  }, [favorites, summoner]);

  const toggleFavoriteCurrent = () => {
    if (!summoner) return;
    if (isCurrentFavorited) {
      const next = favorites.filter(
        (f) =>
          !(summoner.puuid && f.puuid === summoner.puuid) &&
          f.label.toLowerCase() !== summoner.displayName.toLowerCase(),
      );
      setFavorites(next);
      writeSavedList(FAVORITE_ACCOUNTS_KEY, next, MAX_FAVORITES);
      emitToast(`已取消收藏：${summoner.displayName}`, 'info');
    } else {
      if (favorites.length >= MAX_FAVORITES) {
        emitToast(`最多收藏 ${MAX_FAVORITES} 个账号，请先移除旧收藏`, 'gold');
        return;
      }
      const next: SavedAccountItem[] = [
        { label: summoner.displayName, query: summoner.displayName, puuid: summoner.puuid },
        ...favorites,
      ];
      setFavorites(next);
      writeSavedList(FAVORITE_ACCOUNTS_KEY, next, MAX_FAVORITES);
      emitToast(`已收藏账号：${summoner.displayName}`, 'success');
    }
  };

  const removeFavoriteItem = (label: string) => {
    const next = favorites.filter((x) => x.label !== label);
    setFavorites(next);
    writeSavedList(FAVORITE_ACCOUNTS_KEY, next, MAX_FAVORITES);
  };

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
      writeSavedList(RECENT_SEARCH_KEY, next, MAX_RECENT_SEARCHES);
      return next;
    });
  };

  const clearHistory = () => {
    setRecentSearches([]);
    writeSavedList(RECENT_SEARCH_KEY, [], MAX_RECENT_SEARCHES);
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
      emitToast('已同步最新海斗隐藏分与对局明细', 'success');
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopySummonerId = () => {
    if (!summoner?.displayName) return;
    const text = summoner.displayName;
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(true);
    emitToast(`已复制游戏 ID：${text}`, 'info');
    window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleQuickCopyPoster = async () => {
    if (!activeProfile || quickCopyingPoster) return;
    setQuickCopyingPoster(true);
    try {
      const canvas = await renderStatsPosterCanvas(
        activeProfile,
        championMap,
        version,
        'parchment',
      );
      if (canvas) {
        const ok = await copyPosterCanvasToClipboard(canvas);
        if (ok) {
          emitToast('高清战绩卡已直接复制到剪贴板，可在微信/QQ Ctrl+V 粘贴！', 'success');
        } else {
          setShowPosterModal(true);
        }
      }
    } finally {
      setQuickCopyingPoster(false);
    }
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
  const perfScoreDec =
    perfAvg?.avgPerformanceScoreDecimal ??
    mmr?.performanceScore100 ??
    perfAvg?.avgPerformanceScore ??
    60;
  const perfTone = perfScoreTone(perfScoreDec);
  const highlightChamp = highlight ? championMap.get(highlight.championId) : null;
  const normConvRatio =
    perfAvg?.avgDamageConversionRatio ??
    (perfAvg && perfAvg.avgGoldShare > 0.02
      ? Number((perfAvg.avgDamageShare / perfAvg.avgGoldShare).toFixed(2))
      : undefined);

  const renderExpandedPlayerRow = (p: MatchDetailParticipant) => {
    const ch = championMap.get(p.championId);
    const isSubject = summoner?.puuid ? p.puuid === summoner.puuid : p.isLocal;
    const pScore = Math.round(p.performanceScoreDecimal ?? p.performanceScore100);
    const pTone = perfScoreTone(pScore);
    const [pName, pTag] = p.summonerName.includes('#')
      ? [
          p.summonerName.slice(0, p.summonerName.indexOf('#')),
          p.summonerName.slice(p.summonerName.indexOf('#')),
        ]
      : [p.summonerName, ''];
    const sp1 = p.spell1Id > 0 ? describeSummonerSpell(p.spell1Id, version) : null;
    const sp2 = p.spell2Id > 0 ? describeSummonerSpell(p.spell2Id, version) : null;

    return (
      <div
        key={p.participantId}
        className={`hx-exp-row ${isSubject ? 'is-subject' : ''}`}
      >
        <div className="hx-exp-main">
          <button
            type="button"
            className="hx-exp-avatar"
            title={ch ? `查看 ${ch.zhName} 双核攻略` : ''}
            onClick={() => ch && onSelectPreview(ch.id)}
          >
            {ch ? <img src={ch.iconUrl} alt={ch.zhName} /> : <div className="hm-p-avatar-fb" />}
            <span className="hm-p-lv">{p.champLevel}</span>
          </button>

          <div className="hx-exp-info">
            <div className="hx-exp-id-line">
              <button
                type="button"
                className="hx-exp-name-btn"
                disabled={!state.lcuConnected}
                title={`点击查询 ${p.summonerName} 的海斗隐藏分与战绩`}
                onClick={() =>
                  void executePlayerSearch({
                    puuid: p.puuid,
                    q: p.summonerName,
                    labelHint: p.summonerName,
                  })
                }
              >
                <strong>{pName}</strong>
                {pTag && <small>{pTag}</small>}
              </button>
              {isSubject && <span className="md-me-tag">{isViewingOther ? 'TA' : '我'}</span>}
              {p.isMvp && <span className="md-crown mvp">MVP</span>}
              {p.isSvp && <span className="md-crown svp">SVP</span>}
            </div>

            <div className="hx-exp-sub-line">
              <span className="hx-exp-hero-cn">{ch?.zhTitle || ch?.zhName || `#${p.championId}`}</span>
              <span className="hx-exp-micro">
                伤害 {(p.damageShare * 100).toFixed(0)}% · 参团 {(p.killParticipation * 100).toFixed(0)}%
              </span>
            </div>

            {/* Single-row unified gear strip: 2 Spells + 4 Augment Tiles + 6 Item Icons (Screenshot 5 style!) */}
            <div className="hx-gear-strip">
              {(sp1?.iconUrl || sp2?.iconUrl) && (
                <div className="hx-gear-spells">
                  {sp1?.iconUrl && <img src={sp1.iconUrl} alt={sp1.name} title={sp1.name} loading="lazy" />}
                  {sp2?.iconUrl && <img src={sp2.iconUrl} alt={sp2.name} title={sp2.name} loading="lazy" />}
                </div>
              )}

              {p.augments.length > 0 && (
                <div className="hx-gear-augs">
                  {p.augments.slice(0, 4).map((a) => (
                    <span
                      key={a.id}
                      className={`hx-aug-tile sm ${a.rarity || 'gold'}`}
                      title={`海克斯：${a.name}`}
                    >
                      <i>{rarityGlyph(a.rarity)}</i>
                    </span>
                  ))}
                </div>
              )}

              <div className="hx-gear-items">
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
          </div>
        </div>

        <div className="hx-exp-kda">
          <strong>
            {p.kills} / <span className="d">{p.deaths}</span> / {p.assists}
          </strong>
        </div>

        <div className="hx-exp-mmr" title={p.rankTierCn ? `折合 ${p.rankTierCn}` : ''}>
          <strong>{p.estimatedMmr ?? '—'}</strong>
        </div>

        <div className="hx-exp-score">
          <strong className={pTone}>{pScore}</strong>
          <div className="hx-mini-score-track">
            <div
              className={`hx-mini-score-fill ${pTone}`}
              style={{ width: `${Math.min(100, Math.max(8, pScore))}%` }}
            />
          </div>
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
                  当前{state.phase === 'ChampSelect' ? '选人中' : '对局进行中'}：{liveChampion.zhName}
                </div>
                <div className="home-live-sub">点击立即回到当前对局英雄的双核海克斯与出装工作台</div>
              </div>
            </div>
            <span className="home-live-cta">
              回到攻略 <ArrowRight size={14} />
            </span>
          </button>
        )}

        {/* Top Player Search & Favorites Bar (Screenshot 1 Editorial Search + Favorites 0/20) */}
        <section className="home-card hm-search-card">
          <div className="hm-search-head">
            <div className="hm-search-title-group">
              <Gauge size={17} color="#c8aa6e" />
              <div>
                <h2>海斗查分 · 隐藏分与战绩中心</h2>
                <span>
                  基于海克斯大乱斗匹配关系估算全员海斗分、16型海斗人格、8项均值与全场 10 人评分明细
                </span>
              </div>
            </div>

            <div className="hm-fav-toolbar">
              {summoner && (
                <button
                  type="button"
                  className={`mini-btn ${isCurrentFavorited ? 'active' : ''}`}
                  onClick={toggleFavoriteCurrent}
                  title={isCurrentFavorited ? '从收藏账号中移除' : '收藏当前账号，下次一键直查'}
                >
                  {isCurrentFavorited ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}
                  {isCurrentFavorited ? '已收藏账号' : '+ 收藏账号'}
                </button>
              )}

              <div className="hm-fav-drop-wrap">
                <button
                  type="button"
                  className={`mini-btn ${showFavDropdown ? 'active' : ''}`}
                  onClick={() => setShowFavDropdown((v) => !v)}
                >
                  <Bookmark size={12} />
                  收藏账号 {favorites.length}/{MAX_FAVORITES}
                  <ChevronDown size={12} />
                </button>
                {showFavDropdown && (
                  <div className="hm-fav-popover">
                    {favorites.length === 0 ? (
                      <div className="hm-fav-empty">
                        暂无收藏账号，查询好友或自己后点「+ 收藏账号」即可一键秒查
                      </div>
                    ) : (
                      favorites.map((fav) => (
                        <div key={fav.label} className="hm-fav-item">
                          <button
                            type="button"
                            className="hm-fav-pick"
                            disabled={!state.lcuConnected}
                            onClick={() => {
                              setShowFavDropdown(false);
                              void executePlayerSearch({
                                puuid: fav.puuid,
                                q: fav.query,
                                labelHint: fav.label,
                              });
                            }}
                          >
                            {fav.label}
                          </button>
                          <button
                            type="button"
                            className="hm-fav-del"
                            onClick={() => removeFavoriteItem(fav.label)}
                            aria-label="移除收藏"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {isViewingOther && (
                <button type="button" className="mini-btn active" onClick={handleReturnSelf}>
                  <ArrowLeft size={12} />
                  返回我的战绩
                </button>
              )}
            </div>
          </div>

          <form className="hm-search-form" onSubmit={handleSearchSubmit}>
            <div className="hm-search-input-wrap">
              <Search size={15} className="hm-search-ico" />
              <input
                type="text"
                className="hm-search-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="输入 游戏名称#编号 查分（例如 无风无月也无你#82968），或点击任意对局里的队友/对手名字直查"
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
              title={state.lcuConnected ? '立即查询海斗隐藏分与近期战绩' : '需启动英雄联盟客户端后才可查其他玩家'}
            >
              {searching ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
              {searching ? '查分中' : '查分'}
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
                    清空
                  </button>
                </div>
              )}
              {searchError && <div className="hm-search-err">{searchError}</div>}
            </div>
          )}
        </section>

        {/* Main 2-Column Esports Editorial Dashboard */}
        <div className="home-pro-grid">
          {/* LEFT SIDEBAR: Identity + Editorial MMR & Persona + Poster Share + Side Split + Top Champions */}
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
                        title="复制游戏 ID"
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
                      <span className="home-src-pill searched">玩家查分</span>
                    ) : activeProfile?.source === 'lcu' ? (
                      <span className="home-src-pill live">客户端实时</span>
                    ) : activeProfile?.source === 'cache' ? (
                      <span className="home-src-pill cache">离线缓存</span>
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
                  {refreshing ? '同步中' : '刷新查分'}
                </button>
                <button
                  type="button"
                  className="mini-btn"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={onOpenDownloads}
                >
                  {localData?.offlineMode ? <WifiOff size={12} /> : <Database size={12} />}
                  离线包 {cachedHeroes}/{totalHeroes}
                </button>
              </div>
            </section>

            {/* Editorial Hidden MMR + Hextech Persona + Poster Generator Card */}
            {mmr && (
              <section className="home-card hm-mmr-hero">
                <div className="hm-mmr-top">
                  <span className="hm-mmr-dot-title">
                    <span className="hm-live-dot" />
                    预估海斗隐藏分
                  </span>
                  <span className="home-mmr-conf">{CONFIDENCE_LABEL[mmr.confidence]}</span>
                </div>

                <div className="hm-mmr-num-row">
                  <strong className="hm-mmr-big editorial-serif">
                    <AnimatedNumber value={mmr.mmr} />
                  </strong>
                  <span className="hm-mmr-unc">±{mmr.uncertainty}</span>
                </div>

                <div className="hm-mmr-tier-line">
                  <span className="hm-tier-gold">
                    折合段位 {mmr.equivalentTier} · 本区约{mmr.percentileText}
                  </span>
                </div>

                {/* 0..4000 Distribution Histogram with Vertical Pin Marker */}
                {histBins.length > 0 && (
                  <div className="hm-hist-box" title="本区海斗隐藏分分布直方图（金色圆针为你的当前位置）">
                    <div className="hm-hist-bars">
                      {histBins.map((v, idx) => {
                        const isMine = idx === mmr.histogramMyBin;
                        const hPct = Math.max(10, Math.round((v / histMax) * 100));
                        return (
                          <div key={idx} className={`hm-hist-col ${isMine ? 'mine' : ''}`}>
                            {isMine && <span className="hm-hist-needle" />}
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

                {/* Hextech Combat Persona (海斗人格 — Screenshot 2 Showcase!) */}
                {persona && (
                  <div className="hm-persona-box">
                    <div className="hm-persona-head">
                      <span className="hm-persona-kicker">海斗人格</span>
                      <strong className="hm-persona-code editorial-serif">{persona.code}</strong>
                    </div>
                    <div className="hm-persona-title">{persona.title}</div>
                    <div className="hm-persona-motto">“{persona.motto}”</div>
                    <div className="hm-persona-tags">
                      {persona.tags.map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                  </div>
                )}

                {highlight && highlightChamp && (
                  <div className="hm-highlight-strip">
                    <img src={highlightChamp.iconUrl} alt={highlightChamp.zhName} />
                    <div>
                      <span>近期高光对局</span>
                      <strong>
                        {highlightChamp.zhName} · 单局评分 {highlight.scoreDecimal.toFixed(1)}
                      </strong>
                    </div>
                  </div>
                )}

                {/* Dual Action Poster Buttons: 1-Click Direct Copy + Full Preview/Save Modal */}
                <div className="hm-poster-btn-group">
                  <button
                    type="button"
                    className="hm-poster-btn"
                    style={{ flex: 1.2 }}
                    onClick={() => setShowPosterModal(true)}
                  >
                    <ImageIcon size={14} />
                    生成高清战绩卡
                  </button>
                  <button
                    type="button"
                    className="hm-poster-copy-quick"
                    disabled={quickCopyingPoster}
                    onClick={() => void handleQuickCopyPoster()}
                    title="无需打开预览，一键将高清宣纸金战绩卡直接复制到系统剪贴板"
                  >
                    {quickCopyingPoster ? (
                      <Loader2 size={13} className="spin" />
                    ) : (
                      <Copy size={13} />
                    )}
                    直接复制
                  </button>
                </div>
              </section>
            )}

            {/* Recent WinRate + Blue/Red Side Split */}
            {summoner && primaryStats && primaryStats.games > 0 && (
              <section className="home-card hm-side-card">
                <div className="hm-wr-head">
                  <span>近期战绩 · 近 {primaryStats.games} 场</span>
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
                  <div className="home-form-dots" title="最近 10 场胜负走势（从左到右为最近到更早）">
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
                <div className="home-sec-title">近期常用英雄（点击查双核攻略）</div>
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

          {/* RIGHT MAIN COLUMN: Live/Recent 10-Player Score Strip + 8-Metric Averages + Lobby Dual Ruler + 5v5 Match History */}
          <div className="home-pro-main">
            {/* Screenshot 4 Flagship Strip: 本局双方海斗分 (Live or Most Recent Game!) */}
            {!isViewingOther && liveBattle && liveBattle.mode !== 'empty' && (
              <LiveBattleStripCard
                battle={liveBattle}
                championMap={championMap}
                onSelectChampion={onSelectPreview}
                onOpenFullBattle={onOpenLiveBattle}
              />
            )}

            {/* 8-Stat Editorial Performance Averages Strip (Screenshot 2 Exact Metrics!) */}
            {summoner && (perfAvg || (overall && overall.games > 0)) && (
              <section className="home-card hm-stats-card">
                <div className="hm-sec-top">
                  <span className="home-sec-title">
                    近期局内表现均值（综合评分{' '}
                    <b style={{ color: '#fde047' }}>{perfScoreDec.toFixed(1)}</b> / 100）
                  </span>
                  <span className="hm-sec-note">
                    {perfAvg
                      ? `近 ${perfAvg.sampleCount} 场全量 10 人样本 · 伤害转化 = 伤害占比 ÷ 经济占比`
                      : `近 ${overall?.games ?? 0} 场场均`}
                  </span>
                </div>
                <div className="hm-stat8-grid">
                  <div className="hm-stat-box">
                    <span>平均本局评分</span>
                    <strong className={perfTone}>{perfScoreDec.toFixed(1)}</strong>
                    <em>满分 100 分制</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>评分变化</span>
                    <strong
                      className={
                        (perfAvg?.scoreDelta ?? 0) > 0.05
                          ? 'teal'
                          : (perfAvg?.scoreDelta ?? 0) < -0.05
                            ? 'neg-txt'
                            : ''
                      }
                    >
                      {perfAvg?.scoreDelta !== undefined
                        ? formatSigned(perfAvg.scoreDelta, 1)
                        : '0.0'}
                    </strong>
                    <em>近半局较前半局</em>
                  </div>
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
                    <span>伤害占比</span>
                    <strong className="orange">
                      {perfAvg ? `${(perfAvg.avgDamageShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队总输出</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>吸收占比</span>
                    <strong className="blue">
                      {perfAvg ? `${(perfAvg.avgDamageTakenShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队总承伤</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>经济占比</span>
                    <strong className="gold">
                      {perfAvg ? `${(perfAvg.avgGoldShare * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>占全队总经济</em>
                  </div>
                  <div className="hm-stat-box" title="伤害转化 = 伤害占比 ÷ 经济占比（>1.00 代表吃草挤奶高性价比）">
                    <span>伤害转化</span>
                    <strong className="purple">
                      {normConvRatio !== undefined ? normConvRatio.toFixed(2) : '--'}
                    </strong>
                    <em>伤害占比 ÷ 经济占比</em>
                  </div>
                  <div className="hm-stat-box">
                    <span>参团率</span>
                    <strong className="teal">
                      {perfAvg ? `${(perfAvg.avgKillParticipation * 100).toFixed(1)}%` : '--'}
                    </strong>
                    <em>场均 {perfAvg ? formatDuration(perfAvg.avgDurationSec) : '--'}</em>
                  </div>
                </div>
              </section>
            )}

            {/* Editorial Lobby Average MMR & Rug Plot (Screenshot 1 Dual-Track Visual!) */}
            {mmr?.lobby && mmr.lobby.totalSamples >= 4 && (
              <section className="home-card hm-lobby-card">
                <div className="hm-lobby-top">
                  <div className="hm-lobby-left">
                    <span className="hm-lobby-label">
                      近期对局均分
                      <button
                        type="button"
                        className="hm-explain-toggle"
                        onClick={() => setShowMmrExplain((v) => !v)}
                      >
                        <HelpCircle size={12} />
                        近期对局均分怎么算
                      </button>
                    </span>
                    <div className="hm-lobby-nums">
                      <strong className="editorial-serif">
                        <AnimatedNumber value={mmr.lobby.avgLobbyMmr} locale />
                      </strong>
                      <span>
                        大多在 {mmr.lobby.rangeLow.toLocaleString()}–{mmr.lobby.rangeHigh.toLocaleString()}
                      </span>
                    </div>
                    <div className="hm-lobby-legend">
                      <span>
                        <i className="lobby" /> 近期对局均分 {mmr.lobby.avgLobbyMmr.toLocaleString()}
                      </span>
                      <span>
                        <i className="mine" /> 你的海斗分 {mmr.mmr.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <div className="hm-lobby-right">
                    <span className="hm-lobby-rank">
                      同局位置 <b>第 {mmr.lobby.myRankInSamples} / {mmr.lobby.totalSamples}</b>
                    </span>
                    <span className="hm-lobby-med">
                      最近 {matches.length} 场 · 不含你本人的同局玩家样本
                    </span>
                  </div>
                </div>

                {showMmrExplain && (
                  <div className="hm-explain-box">
                    系统基于海克斯大乱斗同局匹配关系（结合同局玩家的排位段位锚点、近期大乱斗胜率与单局伤害/经济效率残差），在剔除你本人后统计全部同局玩家的海斗分四分位区间与中位数，真实反映你当前所处的隐藏匹配池强度。
                  </div>
                )}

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
                            title={`同局玩家海斗分 ${s}`}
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
                          title={`当前玩家海斗分 ${mmr.mmr}`}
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

            {/* Recent Matches List (Screenshot 5 & 6 Editorial Precision!) */}
            {matches.length > 0 ? (
              <section className="home-card hm-matches-card">
                <div className="home-sec-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="home-sec-title">
                      最近 {filteredMatches.length} 场
                    </span>
                    {filteredWinRate && (
                      <span className="home-filter-summary">
                        {filteredWinRate.wins}胜 {filteredWinRate.losses}负 ·{' '}
                        <b className={filteredWinRate.pct >= 50 ? 'pos' : 'neg'}>
                          {filteredWinRate.pct.toFixed(0)}%
                        </b>
                      </span>
                    )}
                    <span className="hm-expand-tip">点击任意对局原地展开蓝/红双方 5v5 全员海斗分与评分</span>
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
                    const scoreVal = Math.round(
                      m.performanceScoreDecimal ?? m.performanceScore100 ?? 60,
                    );
                    const sTone = perfScoreTone(scoreVal);
                    const blueCnt = m.blueKnownCount ?? 5;
                    const redCnt = m.redKnownCount ?? 5;

                    // Ensure Blue (100) is always left and Red (200) is always right in expanded 5v5 just like Screenshot 5!
                    const sortedTeams = detail
                      ? [...detail.teams].sort((a, b) => a.teamId - b.teamId)
                      : [];

                    return (
                      <div
                        key={m.gameId}
                        className={`hx-match-card ${m.win ? 'win' : 'loss'} ${isOpen ? 'open' : ''}`}
                      >
                        {/* Collapsed Summary Row (Screenshot 6 Clean 5-Zone Alignment!) */}
                        <div
                          role="button"
                          tabIndex={0}
                          className="hx-match-row"
                          onClick={() => void toggleMatchExpand(m.gameId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void toggleMatchExpand(m.gameId);
                            }
                          }}
                        >
                          {/* Zone 1: Circular Win/Loss Badge + Hero Avatar + Hero Name & Time */}
                          <div className="hx-m-hero-zone">
                            <span className={`hx-wl-circle ${m.win ? 'win' : 'loss'}`}>
                              {m.win ? '胜' : '负'}
                            </span>

                            <button
                              type="button"
                              className="hm-m-hero-btn"
                              title={ch ? `查看 ${ch.zhName} 双核攻略` : ''}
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

                            <div className="hx-m-title-col">
                              <div className="hx-m-name-line">
                                <strong>{ch?.zhTitle || ch?.zhName || `英雄 #${m.championId}`}</strong>
                                {m.multikillLabel && (
                                  <span className="home-multi-tag">{m.multikillLabel}</span>
                                )}
                              </div>
                              <div className="hx-m-time-line">
                                {m.gameCreation > 0 && (
                                  <span>{formatDateTimeShort(m.gameCreation)}</span>
                                )}
                                <span>· 时长 {formatDuration(m.gameDuration)}</span>
                              </div>
                            </div>
                          </div>

                          {/* Zone 2: 4 Augment Rarity Square Tiles (+ fallback items if non-hextech) */}
                          <div className="hx-m-augs-zone">
                            {m.augments && m.augments.length > 0 ? (
                              <div className="hx-aug-tiles-row">
                                {m.augments.slice(0, 4).map((a) => (
                                  <div
                                    key={a.id}
                                    className={`hx-aug-tile ${a.rarity || 'gold'}`}
                                    title={`${a.name}`}
                                  >
                                    <i>{rarityGlyph(a.rarity)}</i>
                                    <span>{a.name.slice(0, 4)}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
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
                            )}
                          </div>

                          {/* Zone 3: KDA Ratio + K / D / A */}
                          <div className="hx-m-kda-zone">
                            <span className="hx-kda-sub">KDA {kdaVal.toFixed(1)}</span>
                            <strong className="hx-kda-nums">
                              {m.kills} / <span className="d">{m.deaths}</span> / {m.assists}
                            </strong>
                          </div>

                          {/* Zone 4: 本局评分 + Mini Progress Bar */}
                          <div className="hx-m-score-zone">
                            <span className="hx-score-sub">本局评分</span>
                            <strong className={`hx-score-num ${sTone}`}>{scoreVal}</strong>
                            <div className="hx-mini-score-track">
                              <div
                                className={`hx-mini-score-fill ${sTone}`}
                                style={{ width: `${Math.min(100, Math.max(10, scoreVal))}%` }}
                              />
                            </div>
                          </div>

                          {/* Zone 5: Blue & Red Team Average Hextech MMR + 5/5人有分 */}
                          <div className="hx-m-teams-mmr">
                            {m.blueAvgMmr || m.redAvgMmr ? (
                              <>
                                <div className="hx-team-mmr-line">
                                  <i className="sq blue" />
                                  <span>
                                    蓝方平均海斗分 <b>{m.blueAvgMmr ?? '--'}</b> · {blueCnt}/5人有分
                                  </span>
                                </div>
                                <div className="hx-team-mmr-line">
                                  <i className="sq red" />
                                  <span>
                                    红方平均海斗分 <b>{m.redAvgMmr ?? '--'}</b> · {redCnt}/5人有分
                                  </span>
                                </div>
                              </>
                            ) : (
                              <span className="hm-m-mmr-empty">点击展开 10 人海斗分</span>
                            )}
                          </div>

                          {/* Zone 6: Square Expand Chevron Button */}
                          <span className={`hx-expand-sq ${isOpen ? 'open' : ''}`} aria-hidden="true">
                            <ChevronDown size={15} />
                          </span>
                        </div>

                        {/* Inline 5v5 Side-by-Side Expanded Scoreboard (Screenshot 5 Flagship Layout!) */}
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
                                <div className="hx-exp-topbar">
                                  <div className="hx-exp-lobby-avg">
                                    <span>本局对局均分</span>
                                    <strong className="editorial-serif">
                                      {(
                                        detail.lobbyAvgExcludeSelf ??
                                        Math.round(
                                          ((sortedTeams[0]?.avgMmr ?? 1650) +
                                            (sortedTeams[1]?.avgMmr ?? 1650)) /
                                            2,
                                        )
                                      ).toLocaleString()}
                                    </strong>
                                    <small>
                                      {detail.lobbyKnownExcludeSelf ?? 9}人有分，不含你
                                    </small>
                                  </div>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    {ch && (
                                      <button
                                        type="button"
                                        className="mini-btn"
                                        onClick={() => onSelectPreview(ch.id)}
                                      >
                                        <ExternalLink size={11} />
                                        {ch.zhName} 攻略
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="mini-btn active"
                                      onClick={() => setModalMatch(m)}
                                    >
                                      <Maximize2 size={11} />
                                      全屏承伤/高光对比
                                    </button>
                                  </div>
                                </div>

                                <div className="hx-exp-grid-2">
                                  {sortedTeams.map((team) => {
                                    const isBlue = team.teamId === 100;
                                    const known = team.rankedKnownCount ?? team.participants.length;
                                    return (
                                      <div
                                        key={team.teamId}
                                        className={`hx-team-box ${isBlue ? 'blue' : 'red'}`}
                                      >
                                        <div className="hx-team-box-head">
                                          <div className="hx-team-box-title">
                                            <strong>{isBlue ? '蓝方' : '红方'}</strong>
                                            <span className={team.win ? 'win' : 'loss'}>
                                              {team.win ? '胜' : '负'}
                                            </span>
                                            <small>
                                              {team.totalKills}/{team.totalDeaths}/{team.totalAssists}
                                            </small>
                                          </div>
                                          <div className="hx-team-box-mmr">
                                            <small>
                                              {known}/{team.participants.length}人有分
                                            </small>
                                            <strong className="editorial-serif">
                                              {team.avgMmr ?? '--'}
                                            </strong>
                                          </div>
                                        </div>

                                        <div className="hx-exp-col-labels">
                                          <span>召唤师 / 技能 · 符文 · 出装</span>
                                          <span>KDA</span>
                                          <span>海斗分</span>
                                          <span>本局评分</span>
                                        </div>

                                        <div className="hx-exp-rows">
                                          {team.participants.map((p) => renderExpandedPlayerRow(p))}
                                        </div>
                                      </div>
                                    );
                                  })}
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
                    ? '完成一局海克斯大乱斗后，点击「刷新查分」即可查看完整海斗隐藏分、海斗人格与 10 人评分数据。'
                    : '打开英雄联盟客户端登录后，HexWing 将自动同步你的海斗隐藏分、16型海斗人格、8项均值与近期 20 场完整 10 人战绩。'}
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
                  <span>对局内实时查分 (2999)</span>
                  <b style={{ color: state.liveClientConnected ? '#34d399' : '#94a3b8' }}>
                    {state.liveClientConnected ? '对局侦察中' : '待机'}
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
                <button type="button" className="primary-btn" style={{ flex: 1 }} onClick={onOpenTierList}>
                  <Crown size={15} />
                  查看全英雄梯度胜率榜
                </button>
                <button type="button" className="secondary-btn" onClick={onOpenLiveBattle}>
                  <Sparkles size={15} />
                  本局十人查分
                </button>
                <button type="button" className="secondary-btn" onClick={onOpenDownloads}>
                  <CloudDownload size={15} />
                  在线下载与更新
                </button>
                <button type="button" className="secondary-btn" onClick={onOpenSearch}>
                  <Search size={15} />
                  搜英雄 (Ctrl+K)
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

      {showPosterModal && activeProfile && (
        <StatsPosterModal
          profile={activeProfile}
          championMap={championMap}
          ddragonVersion={version}
          onClose={() => setShowPosterModal(false)}
        />
      )}
    </div>
  );
}
