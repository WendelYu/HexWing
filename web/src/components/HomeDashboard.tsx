import {
  ArrowRight,
  Award,
  ChevronRight,
  Database,
  Flame,
  FlaskConical,
  Gauge,
  RefreshCw,
  Search,
  Sparkles,
  Swords,
  Trophy,
  WifiOff,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ChampionInfo,
  LiveState,
  LocalDataStatus,
  SummonerProfilePayload,
  SummonerRecentMatch,
} from '../../../shared/types';
import { MatchDetailModal } from './MatchDetailModal';

type MatchFilter = 'all' | 'hextech' | 'aram' | 'other';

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

function formatNumK(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function formatRelativeTime(ts: number): string {
  if (!ts) return '';
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}小时前`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}天前`;
}

function formatSigned(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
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
  const [selectedMatch, setSelectedMatch] = useState<SummonerRecentMatch | null>(null);

  const summoner = summonerProfile?.summoner ?? null;
  const overall = summonerProfile?.overall;
  const aram = summonerProfile?.aram;
  const ranked = summonerProfile?.ranked ?? [];
  const mmr = summonerProfile?.mmrEstimate;
  const topChamps = summonerProfile?.topChampions ?? [];
  const matches = summonerProfile?.recentMatches ?? [];
  const version = ddragonVersion || '16.23.1';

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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshSummoner();
    } finally {
      setRefreshing(false);
    }
  };

  const primaryStats = aram && aram.games > 0 ? aram : overall;
  const primaryWrPct = Math.round(((primaryStats?.winRate ?? 0) * 100) * 10) / 10;
  const cachedHeroes = localData?.cchappyCachedCount ?? 0;
  const totalHeroes = localData?.cchappyTotalCount || localData?.championsCount || 173;
  const recentForm = matches.slice(0, 10);

  return (
    <div className="home-dash-wrap">
      <div className="home-dash-inner">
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

        {/* Top Hero Summoner Card */}
        <section className="home-card home-summoner-card">
          <div className="home-summoner-head">
            <div className="home-summoner-id">
              {summoner ? (
                <img
                  className="home-avatar"
                  src={summoner.profileIconUrl}
                  alt={summoner.displayName}
                />
              ) : (
                <div className="home-avatar placeholder">
                  <Swords size={22} color="#c8aa6e" />
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div className="home-summoner-name-row">
                  <h2>{summoner ? summoner.displayName : '等待英雄联盟客户端登录'}</h2>
                  {summoner && summoner.summonerLevel > 0 && (
                    <span className="home-lv-pill">Lv.{summoner.summonerLevel}</span>
                  )}
                  {summonerProfile?.source === 'lcu' && (
                    <span className="home-src-pill live">客户端实时</span>
                  )}
                  {summonerProfile?.source === 'cache' && (
                    <span className="home-src-pill cache">本地缓存战绩</span>
                  )}
                </div>
                <div className="home-ranked-row">
                  {ranked.length > 0 ? (
                    ranked.map((rq) => (
                      <span key={rq.queueType} className={`home-rank-pill tier-${rq.tier.toLowerCase()}`}>
                        <Award size={11} />
                        {rq.label} · {rq.tierCn}
                        {rq.division ? ` ${rq.division}` : ''} {rq.leaguePoints}LP
                        {rq.wins + rq.losses > 0 && (
                          <em> ({(rq.winRate * 100).toFixed(0)}%)</em>
                        )}
                      </span>
                    ))
                  ) : (
                    <p className="home-summoner-sub" style={{ margin: 0 }}>
                      {summoner
                        ? `最近 ${overall?.games ?? 0} 场有效对局${aram && aram.games > 0 ? ` · 含 ${aram.games} 场大乱斗` : ''}`
                        : '启动英雄联盟客户端后将自动同步你的排位段位、大乱斗隐藏分评估与全场 10 人战绩明细'}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="home-head-actions">
              <button
                type="button"
                className="mini-btn active"
                disabled={refreshing || !state.lcuConnected}
                onClick={() => void handleRefresh()}
                title={state.lcuConnected ? '立即从客户端刷新最新战绩与隐藏分' : '需先启动英雄联盟客户端'}
              >
                <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
                {refreshing ? '同步中' : '刷新战绩'}
              </button>
              <button type="button" className="mini-btn" onClick={onOpenLocalData}>
                {localData?.offlineMode ? <WifiOff size={12} /> : <Database size={12} />}
                本地数据 ({cachedHeroes}/{totalHeroes})
              </button>
            </div>
          </div>

          {/* Hidden MMR & 5-Axis Combat Evaluation */}
          {mmr && (
            <div className="home-mmr-panel">
              <div className="home-mmr-main">
                <div className="home-mmr-head">
                  <span className="home-mmr-label">
                    <Gauge size={13} color="#fde047" />
                    大乱斗隐藏分评估 (HexWing MMR)
                  </span>
                  <span className="home-mmr-conf">{CONFIDENCE_LABEL[mmr.confidence]}</span>
                </div>
                <div className="home-mmr-val-row">
                  <strong className="home-mmr-score">{mmr.mmr}</strong>
                  <span className={`home-mmr-tier tier-${mmr.equivalentTierKey.toLowerCase()}`}>
                    {mmr.equivalentTier} 水准
                  </span>
                  <span className="home-mmr-pct">{mmr.percentileText}</span>
                </div>
                <div className="home-mmr-breakdown">
                  <span>排位基准 {mmr.breakdown.baseFromRank}</span>
                  <span className={mmr.breakdown.winRateDelta >= 0 ? 'pos' : 'neg'}>
                    胜率修正 {formatSigned(mmr.breakdown.winRateDelta)}
                  </span>
                  <span className={mmr.breakdown.performanceDelta >= 0 ? 'pos' : 'neg'}>
                    表现加成 {formatSigned(mmr.breakdown.performanceDelta)}
                  </span>
                  {mmr.breakdown.streakDelta !== 0 && (
                    <span className={mmr.breakdown.streakDelta >= 0 ? 'pos' : 'neg'}>
                      势头 {formatSigned(mmr.breakdown.streakDelta)}
                    </span>
                  )}
                </div>
                <div className="home-mmr-note">{mmr.summaryNote}</div>
              </div>

              <div className="home-radar-bars">
                {[
                  { label: '胜率稳定', val: mmr.radar.winRate, cls: 'teal' },
                  { label: 'KDA 效率', val: mmr.radar.kda, cls: 'gold' },
                  { label: '输出火力', val: mmr.radar.damage, cls: 'orange' },
                  { label: '生存控制', val: mmr.radar.survival, cls: 'blue' },
                  { label: '近期势头', val: mmr.radar.momentum, cls: 'purple' },
                ].map((axis) => (
                  <div key={axis.label} className="home-radar-row">
                    <span className="home-radar-label">{axis.label}</span>
                    <div className="home-radar-track">
                      <div
                        className={`home-radar-fill ${axis.cls}`}
                        style={{ width: `${axis.val}%` }}
                      />
                    </div>
                    <span className="home-radar-val">{axis.val}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {summoner && overall && overall.games > 0 && (
            <div className="home-kpi-grid">
              <div className="home-kpi-box accent">
                <span className="home-kpi-label">
                  <Sparkles size={12} />
                  {aram && aram.games > 0 ? '海克斯 / 大乱斗胜率' : '近期总胜率'}
                </span>
                <div className="home-kpi-val-row">
                  <span className={`home-kpi-big ${primaryWrPct >= 50 ? 'pos' : 'neg'}`}>
                    {primaryWrPct.toFixed(1)}%
                  </span>
                  <span className="home-kpi-wl">
                    {primaryStats?.wins ?? 0}胜 {primaryStats?.losses ?? 0}负
                  </span>
                </div>
                <div className="home-wr-bar">
                  <div
                    className={`home-wr-fill ${primaryWrPct >= 50 ? 'pos' : 'neg'}`}
                    style={{ width: `${Math.min(100, Math.max(4, primaryWrPct))}%` }}
                  />
                </div>
                {aram && (aram.hextechGames ?? 0) > 0 && (
                  <span className="home-kpi-sub">含海克斯大乱斗 {aram.hextechGames} 场</span>
                )}
              </div>

              <div className="home-kpi-box">
                <span className="home-kpi-label">
                  <Trophy size={12} />
                  近 {overall.games} 场总胜率
                </span>
                <div className="home-kpi-val-row">
                  <span className={`home-kpi-big ${overall.winRate >= 0.5 ? 'pos' : 'neg'}`}>
                    {(overall.winRate * 100).toFixed(1)}%
                  </span>
                  <span className="home-kpi-wl">
                    {overall.wins}胜 {overall.losses}负
                  </span>
                </div>
                <div className="home-wr-bar">
                  <div
                    className={`home-wr-fill ${overall.winRate >= 0.5 ? 'pos' : 'neg'}`}
                    style={{ width: `${Math.min(100, Math.max(4, overall.winRate * 100))}%` }}
                  />
                </div>
                <span className="home-kpi-sub">已自动排除重开对局</span>
              </div>

              <div className="home-kpi-box">
                <span className="home-kpi-label">场均 KDA / 输出</span>
                <div className="home-kpi-val-row">
                  <span className="home-kpi-big neutral">{overall.kdaRatio.toFixed(2)}</span>
                  <span className="home-kpi-wl">
                    {overall.avgKills}/{overall.avgDeaths}/{overall.avgAssists}
                  </span>
                </div>
                <span className="home-kpi-sub">
                  {overall.avgDamage && overall.avgDamage > 0
                    ? `场均对英雄伤害 ${formatNumK(overall.avgDamage)}`
                    : '平均击杀 / 死亡 / 助攻'}
                </span>
              </div>

              <div className="home-kpi-box">
                <span className="home-kpi-label">
                  <Flame size={12} />
                  近期走势（近{recentForm.length}场）
                </span>
                <div className="home-kpi-val-row">
                  <span
                    className={`home-kpi-big ${
                      overall.streakType === 'win'
                        ? 'pos'
                        : overall.streakType === 'loss'
                          ? 'neg'
                          : 'neutral'
                    }`}
                  >
                    {overall.streakCount > 0
                      ? `${overall.streakCount}${overall.streakType === 'win' ? '连胜' : '连败'}`
                      : '--'}
                  </span>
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
              </div>
            </div>
          )}

          {topChamps.length > 0 && (
            <div className="home-top-champs">
              <div className="home-sec-title">近期常用英雄（点击直接查大数据攻略）</div>
              <div className="home-champ-strip">
                {topChamps.map((tc) => {
                  const ch = championMap.get(tc.championId);
                  if (!ch) return null;
                  const kda = ((tc.avgKills + tc.avgAssists) / Math.max(1, tc.avgDeaths)).toFixed(1);
                  return (
                    <button
                      key={tc.championId}
                      type="button"
                      className="home-champ-chip"
                      onClick={() => onSelectPreview(tc.championId)}
                    >
                      <img src={ch.iconUrl} alt={ch.zhName} />
                      <div className="home-champ-meta">
                        <span className="home-champ-name">{ch.zhName}</span>
                        <span className="home-champ-stat">
                          <b className={tc.winRate >= 0.5 ? 'pos' : 'neg'}>
                            {(tc.winRate * 100).toFixed(0)}%
                          </b>{' '}
                          · {tc.wins}胜{tc.games - tc.wins}负 · KDA {kda}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Recent Matches List */}
        {matches.length > 0 && (
          <section className="home-card">
            <div className="home-sec-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="home-sec-title">近期对局战绩（点开查看全场 10 人表现、MVP 与伤害占比）</span>
                {filteredWinRate && (
                  <span className="home-filter-summary">
                    {filteredWinRate.wins}胜 {filteredWinRate.losses}负 ·{' '}
                    <b className={filteredWinRate.pct >= 50 ? 'pos' : 'neg'}>
                      {filteredWinRate.pct.toFixed(0)}%
                    </b>
                  </span>
                )}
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

            <div className="home-match-list">
              {filteredMatches.map((m) => {
                const ch = championMap.get(m.championId);
                const dmgStr = formatNumK(m.damageDealt);
                return (
                  <button
                    key={m.gameId}
                    type="button"
                    className={`home-match-row ${m.win ? 'win' : 'loss'}`}
                    onClick={() => setSelectedMatch(m)}
                    title="点击查看本局全部 10 位玩家评分、伤害占比与出装明细"
                  >
                    <div className="home-match-left">
                      <span className={`home-match-badge ${m.win ? 'win' : 'loss'}`}>
                        {m.win ? '胜' : '负'}
                      </span>
                      {ch ? (
                        <img className="home-match-icon" src={ch.iconUrl} alt={ch.zhName} />
                      ) : (
                        <div className="home-match-icon" />
                      )}
                      <div className="home-match-hero">
                        <div className="home-match-name-line">
                          <span className="home-match-hero-name">
                            {ch?.zhName ?? `英雄 #${m.championId}`}
                          </span>
                          <span
                            className={`home-mode-tag ${m.isHextechAram ? 'hex' : m.isAram ? 'aram' : ''}`}
                          >
                            {m.queueLabel}
                          </span>
                          {m.multikillLabel && (
                            <span className="home-multi-tag">{m.multikillLabel}</span>
                          )}
                        </div>
                        <span className="home-match-time">
                          {formatDuration(m.gameDuration)}
                          {dmgStr ? ` · 伤害 ${dmgStr}` : ''}
                          {m.gameCreation ? ` · ${formatRelativeTime(m.gameCreation)}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="home-match-kda">
                      <strong>
                        {m.kills} / <span className="d">{m.deaths}</span> / {m.assists}
                      </strong>
                      <span>
                        KDA {((m.kills + m.assists) / Math.max(1, m.deaths)).toFixed(1)}
                      </span>
                    </div>

                    <div className="home-match-items">
                      {m.items.slice(0, 6).map((itemId, idx) => (
                        <img
                          key={`${m.gameId}-${itemId}-${idx}`}
                          src={`https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${itemId}.png`}
                          alt=""
                          loading="lazy"
                        />
                      ))}
                    </div>

                    <span className="home-match-detail-hint">
                      详情 <ChevronRight size={13} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Diagnostics & Quick Actions */}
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

      {selectedMatch && (
        <MatchDetailModal
          match={selectedMatch}
          championMap={championMap}
          ddragonVersion={version}
          onClose={() => setSelectedMatch(null)}
          onSelectChampionGuide={(id) => onSelectPreview(id)}
        />
      )}
    </div>
  );
}
