import {
  AlertCircle,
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
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Swords,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isSameRegion,
  LOL_REGIONS,
  normalizePlatformId,
  normalizeRiotIdQuery,
  resolveRegionName,
} from '../../../shared/regions';
import { describeSummonerSpell } from '../../../shared/summonerSpells';
import type {
  AugmentRarity,
  ChampionInfo,
  LiveBattlePayload,
  LiveState,
  LocalDataStatus,
  MatchDetailParticipant,
  MatchDetailPayload,
  SavedAccountItem,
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

interface RecentSearchItem {
  label: string;
  query: string;
  puuid?: string;
  platformId?: string;
  regionName?: string;
}

const RECENT_SEARCH_KEY = 'hexwing.recentPlayerSearches';
const FAVORITE_ACCOUNTS_KEY = 'hexwing.favoriteAccounts';
const MAX_RECENT_SEARCHES = 8;
const MAX_FAVORITES = 30;

function readRecentList(): RecentSearchItem[] {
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

function writeRecentList(items: RecentSearchItem[]): void {
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage quota errors.
  }
}

function readLegacyFavoriteList(): Array<Partial<SavedAccountItem>> {
  try {
    const raw = localStorage.getItem(FAVORITE_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x.label === 'string' && typeof x.query === 'string');
  } catch {
    return [];
  }
}

const CN_CROSS_REGIONS = LOL_REGIONS.filter((r) => r.group === 'cn-cross');
const CN_CLASSIC_REGIONS = LOL_REGIONS.filter((r) => r.group === 'cn-classic');
const GLOBAL_REGIONS = LOL_REGIONS.filter((r) => r.group === 'global');

function renderRegionOptGroups() {
  return (
    <>
      <optgroup label="国服热门 / 联盟跨区大区">
        {CN_CROSS_REGIONS.map((r) => (
          <option key={r.platformId} value={r.platformId}>
            {r.regionName} ({r.platformId})
          </option>
        ))}
      </optgroup>
      <optgroup label="国服经典电信 / 网通大区">
        {CN_CLASSIC_REGIONS.map((r) => (
          <option key={r.platformId} value={r.platformId}>
            {r.regionName} ({r.platformId})
          </option>
        ))}
      </optgroup>
      <optgroup label="外服大区">
        {GLOBAL_REGIONS.map((r) => (
          <option key={r.platformId} value={r.platformId}>
            {r.regionName}
          </option>
        ))}
      </optgroup>
    </>
  );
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

const RARITY_CN_LABEL: Record<AugmentRarity, string> = {
  prismatic: '棱彩强化',
  gold: '黄金强化',
  silver: '白银强化',
};

interface AugmentMetaMapEntry {
  name: string;
  rarity: AugmentRarity;
  iconUrl?: string;
}

interface OfflineSearchHint {
  query: string;
  platformId?: string;
  regionName?: string;
  offlineUncached?: boolean;
  regionMismatch?: boolean;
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
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('hextech');
  const [modalMatch, setModalMatch] = useState<SummonerRecentMatch | null>(null);
  const [showPosterModal, setShowPosterModal] = useState(false);
  const [quickCopyingPoster, setQuickCopyingPoster] = useState(false);
  const [showMmrExplain, setShowMmrExplain] = useState(false);

  // Any-player search & Region-bound Saved Accounts (0/30)
  const [searchInput, setSearchInput] = useState('');
  const [searchRegionId, setSearchRegionId] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [offlineHint, setOfflineHint] = useState<OfflineSearchHint | null>(null);
  const [retryingConn, setRetryingConn] = useState(false);
  const [searchedProfile, setSearchedProfile] = useState<SummonerProfilePayload | null>(null);
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>(() => readRecentList());
  const [favorites, setFavorites] = useState<SavedAccountItem[]>([]);
  const [favRegionFilter, setFavRegionFilter] = useState<'all' | 'current'>('all');
  const [showFavDropdown, setShowFavDropdown] = useState(false);
  const [showAddAccountForm, setShowAddAccountForm] = useState(false);
  const [addAccountQuery, setAddAccountQuery] = useState('');
  const [addAccountRegionId, setAddAccountRegionId] = useState('');
  const [addAccountNote, setAddAccountNote] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [editingRegionId, setEditingRegionId] = useState<string | null>(null);
  const [augmentMetaMap, setAugmentMetaMap] = useState<Record<string, AugmentMetaMapEntry>>({});
  const [jumpHighlightGameId, setJumpHighlightGameId] = useState<number | null>(null);
  const lastProfileKeyRef = useRef<string>('');
  const dashWrapRef = useRef<HTMLDivElement | null>(null);

  // Inline match accordion expansion + cached 10-player details
  const [expandedGameIds, setExpandedGameIds] = useState<Record<number, boolean>>({});
  const [detailCache, setDetailCache] = useState<Record<number, MatchDetailPayload>>({});
  const [detailLoading, setDetailLoading] = useState<Record<number, boolean>>({});
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});

  const [copiedId, setCopiedId] = useState(false);

  const activeProfile = searchedProfile ?? summonerProfile;
  const isViewingOther = searchedProfile !== null;
  const summoner = activeProfile?.summoner ?? null;
  const hextech = activeProfile?.hextech;
  const excludedNonHextechCount = activeProfile?.excludedNonHextechCount ?? 0;
  const ranked = activeProfile?.ranked ?? [];
  const mmr = activeProfile?.mmrEstimate;
  const perfAvg = activeProfile?.performanceAverages;
  const persona = activeProfile?.persona;
  const highlight = activeProfile?.highlightMatch;
  const sideSplit = activeProfile?.sideSplit;
  const topChamps = activeProfile?.topChampions ?? [];
  const matches = activeProfile?.recentMatches ?? [];
  const version = ddragonVersion || '16.23.1';

  const currentClientPlatformId =
    normalizePlatformId(state.lcuPlatformId) ||
    normalizePlatformId(summonerProfile?.summoner?.platformId) ||
    undefined;
  const currentClientRegionName =
    state.lcuRegionName ||
    (currentClientPlatformId ? resolveRegionName(currentClientPlatformId) : undefined) ||
    summonerProfile?.summoner?.regionName ||
    undefined;

  // Load saved accounts from backend & migrate any legacy localStorage favorites once
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const legacy = readLegacyFavoriteList();
        const res = legacy.length
          ? await fetch('/api/accounts/migrate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ items: legacy }),
            })
          : await fetch('/api/accounts');
        if (!res.ok) return;
        const data = (await res.json()) as { accounts?: SavedAccountItem[] };
        if (!cancelled && Array.isArray(data.accounts)) {
          setFavorites(data.accounts);
          if (legacy.length > 0) {
            try {
              localStorage.removeItem(FAVORITE_ACCOUNTS_KEY);
            } catch {
              // Ignore
            }
          }
        }
      } catch {
        // Ignore network errors on initial load.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load global Hextech augment metadata (real icons & rarity) once so every match row renders crisp augment artwork
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/augments/meta')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { augments?: Record<string, AugmentMetaMapEntry> } | null) => {
        if (!cancelled && data?.augments) {
          setAugmentMetaMap(data.augments);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-select detected client region as default in Add Account selector
  useEffect(() => {
    if (currentClientPlatformId && !addAccountRegionId) {
      setAddAccountRegionId(currentClientPlatformId);
    }
  }, [currentClientPlatformId, addAccountRegionId]);

  // Default match filter to 'hextech' whenever switching profiles (fall back to 'all' if 0 Hextech games)
  useEffect(() => {
    const key = `${summoner?.platformId ?? ''}:${summoner?.puuid ?? summoner?.displayName ?? ''}:${matches.length}`;
    if (key === lastProfileKeyRef.current) return;
    lastProfileKeyRef.current = key;
    const hasHex = matches.some((m) => m.isHextechAram);
    setMatchFilter(hasHex ? 'hextech' : 'all');
  }, [summoner?.platformId, summoner?.puuid, summoner?.displayName, matches]);

  const recordSearchHistory = useCallback((item: RecentSearchItem) => {
    setRecentSearches((prev) => {
      const next = [
        item,
        ...prev.filter(
          (x) =>
            !(
              (item.puuid && x.puuid === item.puuid && (!item.platformId || x.platformId === item.platformId)) ||
              (x.label.toLowerCase() === item.label.toLowerCase() &&
                (!item.platformId || !x.platformId || x.platformId === item.platformId))
            ),
        ),
      ].slice(0, MAX_RECENT_SEARCHES);
      writeRecentList(next);
      return next;
    });
  }, []);

  const executePlayerSearch = useCallback(
    async (opts: { q?: string; puuid?: string; labelHint?: string; platformId?: string }) => {
      const q = opts.q ? normalizeRiotIdQuery(opts.q) : '';
      const puuid = (opts.puuid || '').trim();
      const targetPlatformId = normalizePlatformId(opts.platformId);
      if (!q && !puuid) return;

      const selfSum = summonerProfile?.summoner;
      const isSelfRegionMatch =
        !targetPlatformId || !selfSum?.platformId || isSameRegion(targetPlatformId, selfSum.platformId);
      if (
        selfSum &&
        isSelfRegionMatch &&
        ((puuid && selfSum.puuid === puuid) ||
          (q && selfSum.displayName.toLowerCase() === q.toLowerCase()))
      ) {
        setSearchedProfile(null);
        setSearchError('');
        setExpandedGameIds({});
        return;
      }

      setSearching(true);
      setSearchError('');
      setOfflineHint(null);
      try {
        const params = new URLSearchParams();
        if (puuid) params.set('puuid', puuid);
        if (q) params.set('q', q);
        if (targetPlatformId) params.set('platformId', targetPlatformId);

        const res = await fetch(`/api/summoner/search?${params.toString()}`);
        const data = (await res.json()) as {
          profile?: SummonerProfilePayload;
          accounts?: SavedAccountItem[];
          crossRegionCached?: boolean;
          offlineCached?: boolean;
          offlineUncached?: boolean;
          regionMismatch?: boolean;
          targetPlatformId?: string;
          targetRegionName?: string;
          error?: string;
        };
        if (!res.ok || !data.profile || !data.profile.summoner) {
          setSearchError(data.error || '未找到该玩家，请确认 游戏名称#编号 拼写正确且客户端已登录对应大区');
          if (data.offlineUncached || data.regionMismatch) {
            setOfflineHint({
              query: q || opts.labelHint || '',
              platformId: data.targetPlatformId || targetPlatformId,
              regionName:
                data.targetRegionName ||
                (targetPlatformId ? resolveRegionName(targetPlatformId) : undefined),
              offlineUncached: data.offlineUncached,
              regionMismatch: data.regionMismatch,
            });
          }
          return;
        }
        setSearchedProfile(data.profile);
        setExpandedGameIds({});
        dashWrapRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        if (Array.isArray(data.accounts)) {
          setFavorites(data.accounts);
        }
        const displayName = data.profile.summoner.displayName || opts.labelHint || q;
        const resolvedPlat =
          normalizePlatformId(data.profile.summoner.platformId) || targetPlatformId || currentClientPlatformId;
        const resolvedRegionName =
          data.profile.summoner.regionName || (resolvedPlat ? resolveRegionName(resolvedPlat) : undefined);
        setSearchInput(displayName);
        recordSearchHistory({
          label: displayName,
          query: displayName,
          puuid: data.profile.summoner.puuid,
          platformId: resolvedPlat,
          regionName: resolvedRegionName,
        });
        if (data.crossRegionCached) {
          emitToast(`已加载【${resolvedRegionName || '跨区'}】历史缓存战绩`, 'gold');
        } else if (data.offlineCached) {
          emitToast('已加载本地缓存战绩快照', 'info');
        }
      } catch {
        setSearchError('查询请求失败，请确认 HexWing 服务运行正常');
      } finally {
        setSearching(false);
      }
    },
    [recordSearchHistory, summonerProfile, currentClientPlatformId],
  );

  // Handle jump-to-inspect requests from LiveBattleView
  useEffect(() => {
    if (!pendingInspectPlayer) return;
    void executePlayerSearch({
      puuid: pendingInspectPlayer.puuid,
      q: pendingInspectPlayer.name,
      labelHint: pendingInspectPlayer.name,
      platformId: currentClientPlatformId,
    });
  }, [pendingInspectPlayer, executePlayerSearch, currentClientPlatformId]);

  const currentAccountFavMatch = useMemo(() => {
    if (!summoner) return null;
    const curPlat = normalizePlatformId(summoner.platformId) || currentClientPlatformId;
    return (
      favorites.find((f) => {
        const fPlat = normalizePlatformId(f.platformId);
        const regionCompat = !curPlat || !fPlat || fPlat === curPlat;
        if (!regionCompat) return false;
        return (
          (Boolean(summoner.puuid) && f.puuid === summoner.puuid) ||
          f.label.toLowerCase() === summoner.displayName.toLowerCase()
        );
      }) ?? null
    );
  }, [favorites, summoner, currentClientPlatformId]);

  const isCurrentFavorited = currentAccountFavMatch !== null;

  const toggleFavoriteCurrent = async () => {
    if (!summoner) return;
    if (currentAccountFavMatch) {
      try {
        const res = await fetch(`/api/accounts/${encodeURIComponent(currentAccountFavMatch.id)}`, {
          method: 'DELETE',
        });
        const data = (await res.json()) as { accounts?: SavedAccountItem[] };
        if (Array.isArray(data.accounts)) setFavorites(data.accounts);
        emitToast(`已取消收藏：${summoner.displayName}`, 'info');
      } catch {
        emitToast('移除收藏失败', 'gold');
      }
    } else {
      if (favorites.length >= MAX_FAVORITES) {
        emitToast(`最多收藏 ${MAX_FAVORITES} 个账号，请先移除旧收藏`, 'gold');
        return;
      }
      const plat = normalizePlatformId(summoner.platformId) || currentClientPlatformId;
      const regName = summoner.regionName || (plat ? resolveRegionName(plat) : undefined);
      try {
        const res = await fetch('/api/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            label: summoner.displayName,
            query: summoner.displayName,
            puuid: summoner.puuid,
            platformId: plat,
            regionName: regName,
            profileIconId: summoner.profileIconId,
            profileIconUrl: summoner.profileIconUrl,
            lastMmr: mmr?.mmr,
            lastTierCn: mmr?.equivalentTier,
            hextechGames: hextech?.games,
            hextechWinRate: hextech && hextech.games > 0 ? hextech.winRate : undefined,
          }),
        });
        const data = (await res.json()) as { accounts?: SavedAccountItem[]; error?: string };
        if (!res.ok || !Array.isArray(data.accounts)) {
          emitToast(data.error || '收藏失败', 'gold');
          return;
        }
        setFavorites(data.accounts);
        emitToast(
          `已收藏账号：${summoner.displayName}${regName ? ` · 绑定【${regName}】` : ''}`,
          'success',
        );
      } catch {
        emitToast('收藏账号失败', 'gold');
      }
    }
  };

  const handleAddAccountSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanQuery = normalizeRiotIdQuery(addAccountQuery);
    if (!cleanQuery) return;
    if (!cleanQuery.includes('#')) {
      emitToast('请按「游戏名称#编号」格式填写（如 提莫#12345）', 'gold');
      return;
    }
    const chosenPlat = normalizePlatformId(addAccountRegionId || currentClientPlatformId);
    if (!chosenPlat) {
      emitToast('请先选择该账号对应的服务器大区', 'gold');
      return;
    }
    setAddingAccount(true);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: cleanQuery,
          query: cleanQuery,
          platformId: chosenPlat,
          note: addAccountNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { accounts?: SavedAccountItem[]; error?: string };
      if (!res.ok || !Array.isArray(data.accounts)) {
        emitToast(data.error || '添加账号失败', 'gold');
        return;
      }
      setFavorites(data.accounts);
      const regName = resolveRegionName(chosenPlat) || chosenPlat;
      emitToast(`已添加账号「${cleanQuery}」并绑定大区【${regName}】`, 'success');
      setAddAccountQuery('');
      setAddAccountNote('');
      setShowAddAccountForm(false);

      // If the added account is on the currently logged-in shard, immediately query its stats!
      if (state.lcuConnected && currentClientPlatformId && isSameRegion(chosenPlat, currentClientPlatformId)) {
        void executePlayerSearch({ q: cleanQuery, platformId: chosenPlat });
      }
    } catch {
      emitToast('添加账号请求失败', 'gold');
    } finally {
      setAddingAccount(false);
    }
  };

  const handleUpdateAccountRegion = async (accountId: string, newPlatformId: string) => {
    const plat = normalizePlatformId(newPlatformId);
    if (!plat) return;
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platformId: plat }),
      });
      const data = (await res.json()) as { accounts?: SavedAccountItem[]; error?: string };
      if (res.ok && Array.isArray(data.accounts)) {
        setFavorites(data.accounts);
        setEditingRegionId(null);
        emitToast(`已将账号绑定大区更新为【${resolveRegionName(plat) || plat}】`, 'success');
      }
    } catch {
      emitToast('更新绑定大区失败', 'gold');
    }
  };

  const removeFavoriteItem = async (id: string) => {
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = (await res.json()) as { accounts?: SavedAccountItem[] };
      if (Array.isArray(data.accounts)) {
        setFavorites(data.accounts);
      }
    } catch {
      // Ignore
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeRiotIdQuery(searchInput);
    if (!clean) return;
    if (!clean.includes('#')) {
      setSearchError('请输入完整的「游戏名称#编号」（包含 # 号及后面的数字编号，例如 提莫#12345）');
      return;
    }
    void executePlayerSearch({
      q: clean,
      platformId: searchRegionId || currentClientPlatformId,
    });
  };

  const handleReturnSelf = () => {
    setSearchedProfile(null);
    setSearchError('');
    setExpandedGameIds({});
  };

  const removeHistoryItem = (label: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((x) => x.label !== label);
      writeRecentList(next);
      return next;
    });
  };

  const clearHistory = () => {
    setRecentSearches([]);
    writeRecentList([]);
  };

  const visibleFavorites = useMemo(() => {
    if (favRegionFilter === 'current' && currentClientPlatformId) {
      return favorites.filter(
        (f) => f.platformId && isSameRegion(f.platformId, currentClientPlatformId),
      );
    }
    return favorites;
  }, [favorites, favRegionFilter, currentClientPlatformId]);

  const unboundFavoritesCount = useMemo(
    () => favorites.filter((f) => !f.platformId).length,
    [favorites],
  );

  const toggleMatchExpand = useCallback(
    async (gameId: number, forceOpen = false) => {
      const currentlyOpen = Boolean(expandedGameIds[gameId]);
      if (currentlyOpen && !forceOpen) {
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

  const jumpToMatch = useCallback(
    (gameId: number) => {
      const target = matches.find((m) => m.gameId === gameId);
      if (!target) return;
      if (matchFilter === 'hextech' && !target.isHextechAram) {
        setMatchFilter('all');
      } else if (matchFilter === 'aram' && !target.isAram) {
        setMatchFilter('all');
      } else if (matchFilter === 'other' && target.isAram) {
        setMatchFilter('all');
      }
      void toggleMatchExpand(gameId, true);
      setJumpHighlightGameId(gameId);
      window.setTimeout(() => {
        const el = document.getElementById(`hx-match-${gameId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      window.setTimeout(() => {
        setJumpHighlightGameId((cur) => (cur === gameId ? null : cur));
      }, 1700);
    },
    [matches, matchFilter, toggleMatchExpand],
  );

  const handleReconnectAndRetry = async () => {
    setRetryingConn(true);
    try {
      await fetch('/api/connection/refresh', { method: 'POST' });
      await new Promise((r) => window.setTimeout(r, 900));
      if (offlineHint?.query) {
        await executePlayerSearch({
          q: offlineHint.query,
          platformId: offlineHint.platformId,
        });
      } else {
        await onRefreshSummoner();
      }
    } finally {
      setRetryingConn(false);
    }
  };

  const handleQuickSaveFromOfflineHint = async () => {
    if (!offlineHint?.query) return;
    const plat = offlineHint.platformId || normalizePlatformId(searchRegionId);
    if (!plat) {
      setAddAccountQuery(offlineHint.query);
      setShowAddAccountForm(true);
      emitToast('请先在上方选择该账号对应的大区后点击保存', 'gold');
      return;
    }
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: offlineHint.query,
          query: offlineHint.query,
          platformId: plat,
        }),
      });
      const data = (await res.json()) as { accounts?: SavedAccountItem[]; error?: string };
      if (res.ok && Array.isArray(data.accounts)) {
        setFavorites(data.accounts);
        emitToast(
          `已将「${offlineHint.query}」绑定保存到【${resolveRegionName(plat) || plat}】`,
          'success',
        );
      } else {
        emitToast(data.error || '保存账号失败', 'gold');
      }
    } catch {
      emitToast('保存账号失败', 'gold');
    }
  };

  const handleOpenExternalLookup = () => {
    const q = offlineHint?.query || searchInput.trim();
    if (q) {
      void navigator.clipboard?.writeText(q).catch(() => undefined);
      emitToast(`已复制「${q}」，正在打开 Hexdata 网页端查分`, 'info');
    }
    window.open('https://hexdata.com.cn/', '_blank', 'noopener,noreferrer');
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (!state.lcuConnected) {
        await fetch('/api/connection/refresh', { method: 'POST' }).catch(() => undefined);
      }
      if (isViewingOther && summoner) {
        await executePlayerSearch({
          puuid: summoner.puuid,
          q: summoner.displayName,
          labelHint: summoner.displayName,
          platformId: summoner.platformId,
        });
      } else {
        await onRefreshSummoner();
      }
      emitToast('已尝试同步最新海斗隐藏分与对局明细', 'success');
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

  const primaryStats = hextech;
  const primaryWrPct = Math.round((primaryStats?.winRate ?? 0) * 1000) / 10;
  const cachedHeroes = localData?.cchappyCachedCount ?? 0;
  const totalHeroes = localData?.cchappyTotalCount || localData?.championsCount || 173;
  const hextechMatchesOnly = useMemo(() => matches.filter((m) => m.isHextechAram), [matches]);
  const recentForm = hextechMatchesOnly.slice(0, 10);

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

  const resolveAugmentVisual = (a: {
    id: string;
    name: string;
    rarity?: AugmentRarity;
    iconUrl?: string;
  }) => {
    const meta = augmentMetaMap[String(a.id)];
    const rarity: AugmentRarity = a.rarity || meta?.rarity || 'gold';
    const rawIcon = a.iconUrl || meta?.iconUrl;
    const iconUrl = rawIcon
      ? rawIcon.startsWith('/api/')
        ? rawIcon
        : `/api/ddragon-img?url=${encodeURIComponent(rawIcon)}`
      : undefined;
    const name = a.name || meta?.name || `强化 #${a.id}`;
    return { name, rarity, iconUrl };
  };

  const renderAugmentBadge = (
    a: { id: string; name: string; rarity?: AugmentRarity; iconUrl?: string },
    size: 'md' | 'sm' = 'md',
  ) => {
    const { name, rarity, iconUrl } = resolveAugmentVisual(a);
    const shortMonogram = name.replace(/[:：\s！!]/g, '').slice(0, 2);
    return (
      <span
        key={a.id}
        className={`hx-aug-icon-tile ${size} ${rarity}`}
        aria-label={`${RARITY_CN_LABEL[rarity]}：${name}`}
      >
        {iconUrl ? (
          <img
            src={iconUrl}
            alt={name}
            loading="lazy"
            onError={(e) => {
              const el = e.currentTarget;
              el.style.display = 'none';
              const fb = el.nextElementSibling as HTMLElement | null;
              if (fb) fb.style.display = 'inline-flex';
            }}
          />
        ) : null}
        <span className="hx-aug-fb" style={{ display: iconUrl ? 'none' : 'inline-flex' }}>
          {shortMonogram}
        </span>
        <span className="hx-aug-tip" role="tooltip">
          <em className={`hx-aug-tip-r ${rarity}`}>{RARITY_CN_LABEL[rarity]}</em>
          <strong>{name}</strong>
        </span>
      </span>
    );
  };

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
                title={`点击查询 ${p.summonerName} 的海斗隐藏分与战绩`}
                onClick={() =>
                  void executePlayerSearch({
                    puuid: p.puuid,
                    q: p.summonerName,
                    labelHint: p.summonerName,
                    platformId: summoner?.platformId || currentClientPlatformId,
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
                  {p.augments.slice(0, 4).map((a) => renderAugmentBadge(a, 'sm'))}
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
    <div className="home-dash-wrap" ref={dashWrapRef}>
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

        {/* Top Player Search & Region-Bound Saved Accounts Bar */}
        <section className="home-card hm-search-card">
          <div className="hm-search-head">
            <div className="hm-search-title-group">
              <Gauge size={17} color="#c8aa6e" />
              <div>
                <div className="hm-search-title-line">
                  <h2>海斗查分 · 隐藏分与战绩中心</h2>
                  {state.lcuConnected && currentClientRegionName ? (
                    <span
                      className="hm-client-region-pill connected"
                      title={`当前英雄联盟客户端登录大区：${currentClientRegionName} (${currentClientPlatformId || ''})`}
                    >
                      <Globe size={11} />
                      当前大区：{currentClientRegionName}
                    </span>
                  ) : (
                    <span className="hm-client-region-pill offline">
                      <WifiOff size={11} />
                      客户端未连接（可查历史缓存）
                    </span>
                  )}
                  <span
                    className="hm-hex-scope-pill"
                    title="所有隐藏分、8项均值、海斗人格、阵营胜率与同局均分均严格只统计海克斯大乱斗，自动过滤排位/匹配/斗魂/无限火力/普通大乱斗"
                  >
                    <ShieldCheck size={11} />
                    仅计海克斯大乱斗
                    {excludedNonHextechCount > 0 && ` · 已排除 ${excludedNonHextechCount} 场其他模式`}
                  </span>
                </div>
                <span>
                  每个收藏账号独立绑定大区并自动缓存战绩，跨区或离线也能一键回看，非海克斯模式绝不计入海斗分
                </span>
              </div>
            </div>

            <div className="hm-fav-toolbar">
              {summoner && (
                <button
                  type="button"
                  className={`mini-btn ${isCurrentFavorited ? 'active' : ''}`}
                  onClick={() => void toggleFavoriteCurrent()}
                  title={isCurrentFavorited ? '从收藏账号中移除' : '收藏当前账号并自动绑定对应大区'}
                >
                  {isCurrentFavorited ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}
                  {isCurrentFavorited ? '已收藏' : '+ 收藏当前'}
                </button>
              )}

              <button
                type="button"
                className={`mini-btn ${showAddAccountForm ? 'active' : ''}`}
                onClick={() => {
                  setShowAddAccountForm((v) => !v);
                  setShowFavDropdown(false);
                }}
                title="手动添加账号并绑定其所属服务器大区"
              >
                <Plus size={12} />
                添加账号
              </button>

              <div className="hm-fav-drop-wrap">
                <button
                  type="button"
                  className={`mini-btn ${showFavDropdown ? 'active' : ''}`}
                  onClick={() => {
                    setShowFavDropdown((v) => !v);
                    setShowAddAccountForm(false);
                  }}
                >
                  <Bookmark size={12} />
                  账号管理 {favorites.length}/{MAX_FAVORITES}
                  {unboundFavoritesCount > 0 && (
                    <span className="hm-unbound-dot" title={`${unboundFavoritesCount} 个旧收藏待绑定大区`} />
                  )}
                  <ChevronDown size={12} />
                </button>
                {showFavDropdown && (
                  <div className="hm-fav-popover wide">
                    <div className="hm-fav-pop-head">
                      <span>已绑定大区账号 ({visibleFavorites.length})</span>
                      {currentClientPlatformId && favorites.length > 0 && (
                        <div className="hm-fav-filter-pills">
                          <button
                            type="button"
                            className={favRegionFilter === 'all' ? 'active' : ''}
                            onClick={() => setFavRegionFilter('all')}
                          >
                            全部
                          </button>
                          <button
                            type="button"
                            className={favRegionFilter === 'current' ? 'active' : ''}
                            onClick={() => setFavRegionFilter('current')}
                          >
                            仅{currentClientRegionName || '本区'}
                          </button>
                        </div>
                      )}
                    </div>

                    {visibleFavorites.length === 0 ? (
                      <div className="hm-fav-empty">
                        {favorites.length === 0
                          ? '暂无收藏账号，可点「+ 添加账号」手动绑定大区，或查询玩家后点「+ 收藏当前」'
                          : `当前大区【${currentClientRegionName}】暂无收藏账号，切换「全部」可查看其他大区账号`}
                      </div>
                    ) : (
                      visibleFavorites.map((fav) => {
                        const favRegionLabel =
                          fav.regionName || (fav.platformId ? resolveRegionName(fav.platformId) : undefined);
                        const sameAsClient =
                          Boolean(fav.platformId && currentClientPlatformId) &&
                          isSameRegion(fav.platformId, currentClientPlatformId);
                        const isEditing = editingRegionId === fav.id;

                        return (
                          <div key={fav.id} className="hm-fav-item rich">
                            <button
                              type="button"
                              className="hm-fav-pick-rich"
                              onClick={() => {
                                setShowFavDropdown(false);
                                void executePlayerSearch({
                                  puuid: fav.puuid,
                                  q: fav.query,
                                  labelHint: fav.label,
                                  platformId: fav.platformId,
                                });
                              }}
                              title={
                                favRegionLabel
                                  ? sameAsClient
                                    ? `同区实时查询：${fav.label}（${favRegionLabel}）`
                                    : `跨区查看缓存：${fav.label}（绑定在 ${favRegionLabel}）`
                                  : `未绑定大区：${fav.label}（点击右侧按钮绑定对应大区）`
                              }
                            >
                              <div className="hm-fav-main-row">
                                <strong className="hm-fav-name">{fav.label}</strong>
                                {fav.note && <span className="hm-fav-note-tag">{fav.note}</span>}
                              </div>
                              <div className="hm-fav-sub-row">
                                {favRegionLabel ? (
                                  <span
                                    className={`hm-region-badge ${sameAsClient ? 'same' : 'other'}`}
                                  >
                                    <i />
                                    {favRegionLabel}
                                  </span>
                                ) : (
                                  <span className="hm-region-badge unbound">未绑定大区</span>
                                )}
                                {typeof fav.lastMmr === 'number' && (
                                  <span className="hm-fav-mmr-mini">
                                    {fav.lastMmr}分
                                    {typeof fav.hextechWinRate === 'number' &&
                                      ` · ${(fav.hextechWinRate * 100).toFixed(0)}%`}
                                  </span>
                                )}
                              </div>
                            </button>

                            <div className="hm-fav-row-ops">
                              {isEditing ? (
                                <select
                                  className="hm-inline-region-select"
                                  value={fav.platformId || ''}
                                  autoFocus
                                  onBlur={() => setEditingRegionId(null)}
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      void handleUpdateAccountRegion(fav.id, e.target.value);
                                    }
                                  }}
                                >
                                  <option value="" disabled>
                                    选择大区
                                  </option>
                                  {renderRegionOptGroups()}
                                </select>
                              ) : (
                                <button
                                  type="button"
                                  className={`hm-fav-region-edit ${!favRegionLabel ? 'warn' : ''}`}
                                  onClick={() => setEditingRegionId(fav.id)}
                                  title={favRegionLabel ? '修改该账号绑定大区' : '立即为该账号绑定对应大区'}
                                >
                                  <Globe size={11} />
                                  {!favRegionLabel && <span>绑定</span>}
                                </button>
                              )}
                              <button
                                type="button"
                                className="hm-fav-del"
                                onClick={() => void removeFavoriteItem(fav.id)}
                                aria-label="移除收藏"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })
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

          {showAddAccountForm && (
            <form className="hm-add-acct-panel" onSubmit={(e) => void handleAddAccountSubmit(e)}>
              <div className="hm-add-acct-grid">
                <input
                  type="text"
                  className="hm-add-input"
                  value={addAccountQuery}
                  onChange={(e) => setAddAccountQuery(e.target.value)}
                  placeholder="游戏名称#编号（如 提莫#12345）"
                  required
                />
                <select
                  className="hm-region-select"
                  value={addAccountRegionId}
                  onChange={(e) => setAddAccountRegionId(e.target.value)}
                  required
                  aria-label="选择绑定大区"
                >
                  <option value="" disabled>
                    选择对应大区（必选）
                  </option>
                  {renderRegionOptGroups()}
                </select>
                <input
                  type="text"
                  className="hm-add-input note"
                  value={addAccountNote}
                  onChange={(e) => setAddAccountNote(e.target.value)}
                  placeholder="备注（可选：大号/小号/好友）"
                  maxLength={24}
                />
                <button type="submit" className="hm-add-confirm-btn" disabled={addingAccount}>
                  {addingAccount ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
                  保存并绑定
                </button>
                <button
                  type="button"
                  className="hm-add-cancel-btn"
                  onClick={() => setShowAddAccountForm(false)}
                  aria-label="关闭"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="hm-add-acct-hint">
                提示：添加同区账号将立即自动查分；添加其他大区账号会先绑定大区保存，切到该大区登录查询一次后即可跨区随时查看缓存战绩。
              </div>
            </form>
          )}

          <form className="hm-search-form" onSubmit={handleSearchSubmit}>
            <select
              className="hm-region-select search"
              value={searchRegionId}
              onChange={(e) => setSearchRegionId(e.target.value)}
              title="选择查询目标所属大区（默认使用当前登录客户端大区；选其他大区时可回看本地缓存战绩）"
              aria-label="查询目标大区"
            >
              <option value="">
                {currentClientRegionName ? `当前大区 (${currentClientRegionName})` : '自动匹配大区'}
              </option>
              {renderRegionOptGroups()}
            </select>
            <div className="hm-search-input-wrap">
              <Search size={15} className="hm-search-ico" />
              <input
                type="text"
                className="hm-search-input"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="输入 游戏名称#编号 查分（如 提莫#12345），或点击任意对局里的队友/对手直查"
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
              disabled={searching || !searchInput.trim()}
              title={
                state.lcuConnected
                  ? '立即查询海克斯大乱斗隐藏分与近期战绩'
                  : '当前未连接客户端，将自动尝试加载本地缓存战绩'
              }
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
                    <span
                      key={`${item.platformId || 'any'}-${item.label}`}
                      className="hm-recent-chip"
                    >
                      <button
                        type="button"
                        className="hm-recent-chip-btn"
                        disabled={searching}
                        onClick={() =>
                          void executePlayerSearch({
                            puuid: item.puuid,
                            q: item.query,
                            labelHint: item.label,
                            platformId: item.platformId,
                          })
                        }
                      >
                        {item.regionName && (
                          <em className="hm-recent-region">{item.regionName}</em>
                        )}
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
              {searchError && (
                <div className="hm-search-err-wrap">
                  <div className="hm-search-err">{searchError}</div>
                  {offlineHint && (
                    <div className="hm-offline-actions">
                      {offlineHint.offlineUncached && (
                        <button
                          type="button"
                          className="mini-btn active"
                          disabled={retryingConn}
                          onClick={() => void handleReconnectAndRetry()}
                        >
                          <RefreshCw size={11} className={retryingConn ? 'spin' : ''} />
                          {retryingConn ? '正在检测客户端...' : '重新检测客户端并重试'}
                        </button>
                      )}
                      {offlineHint.query && (
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() => void handleQuickSaveFromOfflineHint()}
                        >
                          <Bookmark size={11} />
                          先保存到{offlineHint.regionName ? `【${offlineHint.regionName}】` : '账号库'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={handleOpenExternalLookup}
                      >
                        <ExternalLink size={11} />
                        复制 ID 去 Hexdata 查分
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeProfile?.cacheNotice && (
            <div className="hm-cache-notice-banner">
              <AlertCircle size={14} />
              <span>{activeProfile.cacheNotice}</span>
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
                    {summoner?.regionName && (
                      <span className="home-region-pill" title={`绑定大区：${summoner.regionName} (${summoner.platformId || ''})`}>
                        <Globe size={10} />
                        {summoner.regionName}
                      </span>
                    )}
                    {summoner && summoner.summonerLevel > 0 && (
                      <span className="home-lv-pill">Lv.{summoner.summonerLevel}</span>
                    )}
                    {isViewingOther ? (
                      <span className="home-src-pill searched">
                        {activeProfile?.source === 'cache' ? '缓存战绩' : '玩家查分'}
                      </span>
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
                  disabled={refreshing}
                  onClick={() => void handleRefresh()}
                  title={
                    state.lcuConnected
                      ? '立即同步最新海斗隐藏分与对局明细'
                      : '重新检测英雄联盟客户端并尝试刷新'
                  }
                >
                  <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
                  {refreshing ? '同步中' : state.lcuConnected ? '刷新查分' : '重连并刷新'}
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
            {mmr ? (
              <section className="home-card hm-mmr-hero">
                <div className="hm-mmr-top">
                  <span className="hm-mmr-dot-title">
                    <span className="hm-live-dot" />
                    预估海斗隐藏分
                    {mmr.scoredGames ? <small className="hm-mmr-scope-cnt">（近 {mmr.scoredGames} 场海克斯）</small> : null}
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
                  <button
                    type="button"
                    className="hm-highlight-strip clickable"
                    onClick={() => jumpToMatch(highlight.gameId)}
                    title="点击直接定位并展开该场高光对局的 10 人详情"
                  >
                    <img src={highlightChamp.iconUrl} alt={highlightChamp.zhName} />
                    <div className="hm-highlight-text">
                      <span>近期高光对局 · 点击直达</span>
                      <strong>
                        {highlightChamp.zhName} · 单局评分 {highlight.scoreDecimal.toFixed(1)}
                      </strong>
                    </div>
                    <ArrowRight size={14} className="hm-highlight-arrow" />
                  </button>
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
            ) : summoner ? (
              <section className="home-card hm-mmr-empty-hex">
                <div className="hm-mmr-top">
                  <span className="hm-mmr-dot-title">
                    <ShieldCheck size={13} color="#34d399" />
                    暂无海克斯大乱斗算分对局
                  </span>
                </div>
                <p>
                  {excludedNonHextechCount > 0
                    ? `近期仅检测到 ${excludedNonHextechCount} 场其他模式（排位/匹配/斗魂/普通大乱斗等），系统已自动排除不计入海斗分。完成至少 1 场海克斯大乱斗后将立即生成专属隐藏分与海斗人格。`
                    : '完成至少 1 场海克斯大乱斗后点击「刷新查分」，将自动估算海斗隐藏分与 16 型海斗人格。'}
                </p>
              </section>
            ) : null}

            {/* Recent WinRate + Blue/Red Side Split (Pure Hextech ARAM Only!) */}
            {summoner && primaryStats && primaryStats.games > 0 && (
              <section className="home-card hm-side-card">
                <div className="hm-wr-head">
                  <span>海克斯大乱斗 · 近 {primaryStats.games} 场</span>
                  <span className="hm-wr-wl">
                    <b className="pos">{primaryStats.wins}胜</b> · <b className="neg">{primaryStats.losses}负</b>
                  </span>
                </div>

                <div className="hm-wr-val-row">
                  <strong className={primaryWrPct >= 50 ? 'pos' : 'neg'}>
                    <AnimatedNumber value={primaryWrPct} decimals={1} suffix="%" />
                  </strong>
                  <span>海斗胜率</span>
                  {primaryStats.streakCount >= 2 && (
                    <span className={`hm-streak-chip ${primaryStats.streakType}`}>
                      {primaryStats.streakCount}
                      {primaryStats.streakType === 'win' ? '连胜' : '连败'}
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
                  <div className="home-form-dots" title="最近 10 场海克斯大乱斗胜负走势（点击圆点直达对应对局）">
                    {recentForm.map((m) => {
                      const dotChamp = championMap.get(m.championId);
                      const dotScore = Math.round(
                        m.performanceScoreDecimal ?? m.performanceScore100 ?? 60,
                      );
                      return (
                        <button
                          key={m.gameId}
                          type="button"
                          className={`home-form-dot ${m.win ? 'win' : 'loss'}`}
                          title={`${dotChamp?.zhName || '海克斯对局'} · ${m.kills}/${m.deaths}/${m.assists} · 评分 ${dotScore}（点击直达本局）`}
                          onClick={() => jumpToMatch(m.gameId)}
                        >
                          {m.win ? 'W' : 'L'}
                        </button>
                      );
                    })}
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

            {/* 8-Stat Editorial Performance Averages Strip (Pure Hextech ARAM Only!) */}
            {summoner && (perfAvg || (primaryStats && primaryStats.games > 0)) && (
              <section className="home-card hm-stats-card">
                <div className="hm-sec-top">
                  <span className="home-sec-title">
                    海克斯大乱斗局内表现均值（综合评分{' '}
                    <b style={{ color: '#fde047' }}>{perfScoreDec.toFixed(1)}</b> / 100）
                  </span>
                  <span className="hm-sec-note">
                    {perfAvg
                      ? `仅统计近 ${perfAvg.sampleCount} 场海克斯 10 人样本 · 伤害转化 = 伤害占比 ÷ 经济占比`
                      : `仅统计近 ${primaryStats?.games ?? 0} 场海克斯场均`}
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
                    <strong>{(perfAvg?.avgKdaRatio ?? primaryStats?.kdaRatio ?? 0).toFixed(2)}</strong>
                    <em>
                      {perfAvg?.avgKills ?? primaryStats?.avgKills ?? 0}/
                      {perfAvg?.avgDeaths ?? primaryStats?.avgDeaths ?? 0}/
                      {perfAvg?.avgAssists ?? primaryStats?.avgAssists ?? 0}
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
                      最近 {hextechMatchesOnly.length} 场海克斯 · 不含你本人的同局玩家样本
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
                        id={`hx-match-${m.gameId}`}
                        className={`hx-match-card ${m.win ? 'win' : 'loss'} ${isOpen ? 'open' : ''} ${
                          jumpHighlightGameId === m.gameId ? 'jump-flash' : ''
                        }`}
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
                                {!m.isHextechAram && (
                                  <span className="hx-queue-pill other">
                                    {m.queueLabel}·不计分
                                  </span>
                                )}
                              </div>
                              <div className="hx-m-time-line">
                                {m.gameCreation > 0 && (
                                  <span>{formatDateTimeShort(m.gameCreation)}</span>
                                )}
                                <span>· {formatDuration(m.gameDuration)}</span>
                              </div>
                            </div>
                          </div>

                          {/* Zone 2: 4 Real HD Hextech Augment Icon Badges (+ fallback items if non-hextech) */}
                          <div className="hx-m-augs-zone">
                            {m.augments && m.augments.length > 0 ? (
                              <div className="hx-aug-tiles-row">
                                {m.augments.slice(0, 4).map((a) => renderAugmentBadge(a, 'md'))}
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

                          {/* Zone 6: Quick Full-Modal Jump + Expand Chevron */}
                          <div className="hx-row-actions">
                            <button
                              type="button"
                              className="hx-modal-jump-btn"
                              title="直接弹出全屏 10 人战绩与承伤详情"
                              onClick={(e) => {
                                e.stopPropagation();
                                setModalMatch(m);
                              }}
                            >
                              <Maximize2 size={13} />
                            </button>
                            <span className={`hx-expand-sq ${isOpen ? 'open' : ''}`} aria-hidden="true">
                              <ChevronDown size={15} />
                            </span>
                          </div>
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
          onSearchPlayer={(puuid, name) => {
            setModalMatch(null);
            void executePlayerSearch({
              puuid,
              q: name,
              labelHint: name,
              platformId: summoner?.platformId || currentClientPlatformId,
            });
          }}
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
