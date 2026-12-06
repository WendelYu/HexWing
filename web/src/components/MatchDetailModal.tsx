import { Crown, ExternalLink, Flame, Loader2, Shield, Sparkles, Swords, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  ChampionInfo,
  MatchDetailParticipant,
  MatchDetailPayload,
  SummonerRecentMatch,
} from '../../../shared/types';

const SPELL_KEYS: Record<number, { key: string; name: string }> = {
  1: { key: 'SummonerBoost', name: '净化' },
  3: { key: 'SummonerExhaust', name: '虚弱' },
  4: { key: 'SummonerFlash', name: '闪现' },
  6: { key: 'SummonerHaste', name: '疾跑' },
  7: { key: 'SummonerHeal', name: '治疗' },
  11: { key: 'SummonerSmite', name: '惩戒' },
  12: { key: 'SummonerTeleport', name: '传送' },
  13: { key: 'SummonerMana', name: '清晰术' },
  14: { key: 'SummonerDot', name: '引燃' },
  21: { key: 'SummonerBarrier', name: '屏障' },
  32: { key: 'SummonerSnowball', name: '雪球' },
  39: { key: 'SummonerSnowball', name: '雪球' },
};

interface MatchDetailModalProps {
  match: SummonerRecentMatch;
  championMap: Map<number, ChampionInfo>;
  ddragonVersion: string;
  subjectPuuid?: string;
  onClose: () => void;
  onSelectChampionGuide: (championId: number) => void;
  onSearchPlayer?: (puuid: string | undefined, name: string) => void;
}

function formatNumK(n: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '--';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

function formatDateTime(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function MatchDetailModal({
  match,
  championMap,
  ddragonVersion,
  subjectPuuid,
  onClose,
  onSelectChampionGuide,
  onSearchPlayer,
}: MatchDetailModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [detail, setDetail] = useState<MatchDetailPayload | null>(null);

  const version = ddragonVersion || '16.23.1';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setDetail(null);

    fetch(`/api/matches/${encodeURIComponent(String(match.gameId))}`)
      .then(async (res) => {
        const data = (await res.json()) as { detail?: MatchDetailPayload; error?: string };
        if (!active) return;
        if (!res.ok || !data.detail) {
          setError(data.error || '暂无法加载该场 10 人对局明细');
        } else {
          setDetail(data.detail);
        }
      })
      .catch(() => {
        if (active) setError('读取对局详情失败，请确认客户端已运行');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [match.gameId]);

  const localPlayer: MatchDetailParticipant | null = (() => {
    if (!detail) return null;
    for (const t of detail.teams) {
      const found = t.participants.find((p) =>
        subjectPuuid ? p.puuid === subjectPuuid : p.isLocal,
      );
      if (found) return found;
    }
    return null;
  })();

  const myChamp = championMap.get(match.championId);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet match-detail-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header match-detail-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className={`md-result-pill ${match.win ? 'win' : 'loss'}`}>
              {match.win ? '胜利' : '失败'}
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="md-title-line">
                <h3>{match.queueLabel} · 全场 10 人战绩表现</h3>
                {detail?.source === 'cache' && <span className="home-src-pill cache">本地缓存</span>}
              </div>
              <div className="md-sub-line">
                <span>时长 {formatDuration(match.gameDuration)}</span>
                {match.gameCreation > 0 && <span> · {formatDateTime(match.gameCreation)}</span>}
                <span> · 对局 #{match.gameId}</span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {myChamp && (
              <button
                type="button"
                className="mini-btn active"
                onClick={() => {
                  onSelectChampionGuide(myChamp.id);
                  onClose();
                }}
              >
                <ExternalLink size={12} />
                查 {myChamp.zhName} 攻略
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body md-body">
          {loading && (
            <div className="md-state-box">
              <Loader2 size={22} className="spin" color="#0ac8b9" />
              <span>正在从客户端拉取全场 10 人伤害、承伤与评分明细...</span>
            </div>
          )}

          {!loading && error && (
            <div className="md-state-box error">
              <span>{error}</span>
              <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                提示：只要在英雄联盟客户端在线时点开过一次，系统就会自动永久缓存到本地离线查看。
              </span>
            </div>
          )}

          {!loading && detail && (
            <>
              {/* Team VS Summary + My Spotlight */}
              {detail.teams.length >= 2 && (
                <div className="md-vs-banner">
                  <div className={`md-vs-side ${detail.teams[0].win ? 'win' : 'loss'}`}>
                    <span className="md-vs-label">{detail.teams[0].label}（{detail.teams[0].win ? '胜' : '负'}）</span>
                    <strong className="md-vs-kills">{detail.teams[0].totalKills}</strong>
                    <span className="md-vs-meta">
                      输出 {formatNumK(detail.teams[0].totalDamage)} · 经济 {formatNumK(detail.teams[0].totalGold)}
                    </span>
                  </div>
                  <div className="md-vs-mid">VS</div>
                  <div className={`md-vs-side right ${detail.teams[1].win ? 'win' : 'loss'}`}>
                    <span className="md-vs-label">{detail.teams[1].label}（{detail.teams[1].win ? '胜' : '负'}）</span>
                    <strong className="md-vs-kills">{detail.teams[1].totalKills}</strong>
                    <span className="md-vs-meta">
                      输出 {formatNumK(detail.teams[1].totalDamage)} · 经济 {formatNumK(detail.teams[1].totalGold)}
                    </span>
                  </div>
                </div>
              )}

              {localPlayer && (
                <div className="md-spotlight">
                  <div className="md-spot-score">
                    <span className="md-spot-label">本局综合评分</span>
                    <div className="md-spot-val-row">
                      <strong>{localPlayer.score.toFixed(1)}</strong>
                      {localPlayer.isMvp && <span className="md-crown mvp"><Crown size={11} /> MVP</span>}
                      {localPlayer.isSvp && <span className="md-crown svp"><Crown size={11} /> SVP</span>}
                      <span className="md-rank-chip">全场 #{localPlayer.rankInMatch}</span>
                    </div>
                  </div>
                  <div className="md-spot-metrics">
                    <div className="md-spot-item">
                      <span><Flame size={11} /> 团队输出占比</span>
                      <b>{(localPlayer.damageShare * 100).toFixed(1)}% ({formatNumK(localPlayer.damageDealt)})</b>
                    </div>
                    <div className="md-spot-item">
                      <span><Shield size={11} /> 团队承伤占比</span>
                      <b>{(localPlayer.damageTakenShare * 100).toFixed(1)}% ({formatNumK(localPlayer.damageTaken)})</b>
                    </div>
                    <div className="md-spot-item">
                      <span><Swords size={11} /> 参团率</span>
                      <b>{(localPlayer.killParticipation * 100).toFixed(0)}%</b>
                    </div>
                    {localPlayer.badges.length > 0 && (
                      <div className="md-spot-badges">
                        {localPlayer.badges.map((b) => (
                          <span key={b} className="md-highlight-pill">{b}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Both Teams 10-Player Table */}
              <div className="md-teams-stack">
                {detail.teams.map((team) => (
                  <section key={team.teamId} className={`md-team-card ${team.win ? 'win' : 'loss'}`}>
                    <div className="md-team-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`md-team-dot ${team.teamId === 100 ? 'blue' : 'red'}`} />
                        <strong>
                          {team.label} · {team.win ? '胜利方' : '失败方'}
                        </strong>
                        <span className="md-team-kda">
                          {team.totalKills} / {team.totalDeaths} / {team.totalAssists}
                        </span>
                      </div>
                      <span className="md-team-totals">
                        {team.avgMmr ? `均分 ${team.avgMmr} · ` : ''}
                        总输出 {formatNumK(team.totalDamage)} · 总承伤 {formatNumK(team.totalDamageTaken)} · 经济 {formatNumK(team.totalGold)}
                      </span>
                    </div>

                    <div className="md-player-list">
                      {team.participants.map((p) => {
                        const ch = championMap.get(p.championId);
                        const sp1 = SPELL_KEYS[p.spell1Id];
                        const sp2 = SPELL_KEYS[p.spell2Id];
                        const dmgPctOfMax = Math.min(100, Math.max(4, Math.round((p.damageDealt / detail.maxDamage) * 100)));
                        const tankPctOfMax = Math.min(100, Math.max(4, Math.round((p.damageTaken / detail.maxDamageTaken) * 100)));

                        const isSubject = subjectPuuid ? p.puuid === subjectPuuid : p.isLocal;
                        return (
                          <div
                            key={p.participantId}
                            className={`md-player-row ${isSubject ? 'is-local' : ''}`}
                          >
                            {/* Hero + Spells + Name */}
                            <div className="md-col-player">
                              <button
                                type="button"
                                className="md-hero-btn"
                                title={ch ? `查看 ${ch.zhName} 大数据攻略` : ''}
                                onClick={() => {
                                  if (ch) {
                                    onSelectChampionGuide(ch.id);
                                    onClose();
                                  }
                                }}
                              >
                                {ch ? (
                                  <img src={ch.iconUrl} alt={ch.zhName} />
                                ) : (
                                  <div className="md-hero-fallback" />
                                )}
                                <span className="md-lv-badge">{p.champLevel}</span>
                              </button>

                              <div className="md-spells-col">
                                {sp1 && (
                                  <img
                                    src={`https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${sp1.key}.png`}
                                    alt={sp1.name}
                                    title={sp1.name}
                                  />
                                )}
                                {sp2 && (
                                  <img
                                    src={`https://ddragon.leagueoflegends.com/cdn/${version}/img/spell/${sp2.key}.png`}
                                    alt={sp2.name}
                                    title={sp2.name}
                                  />
                                )}
                              </div>

                              <div className="md-name-col">
                                <div className="md-name-top">
                                  {onSearchPlayer ? (
                                    <button
                                      type="button"
                                      className="md-player-name-btn"
                                      title={`点击查询 ${p.summonerName} 隐藏分与战绩`}
                                      onClick={() => onSearchPlayer(p.puuid, p.summonerName)}
                                    >
                                      {p.summonerName}
                                    </button>
                                  ) : (
                                    <span className="md-player-name" title={p.summonerName}>
                                      {p.summonerName}
                                    </span>
                                  )}
                                  {isSubject && <span className="md-me-tag">我</span>}
                                  {p.isMvp && <span className="md-crown mvp">MVP</span>}
                                  {p.isSvp && <span className="md-crown svp">SVP</span>}
                                </div>
                                <div className="md-name-sub">
                                  <span>{ch?.zhName ?? `#${p.championId}`}</span>
                                  {p.estimatedMmr && (
                                    <span className="md-mmr-badge" title={p.rankTierCn || '预估海斗分'}>
                                      MMR {p.estimatedMmr}
                                    </span>
                                  )}
                                  {p.badges.slice(0, 2).map((b) => (
                                    <span key={b} className="md-mini-badge">{b}</span>
                                  ))}
                                </div>
                              </div>
                            </div>

                            {/* Score + KDA */}
                            <div className="md-col-kda">
                              <div className="md-score-row">
                                <span
                                  className={`md-score-pill ${
                                    p.isMvp ? 'mvp' : p.isSvp ? 'svp' : p.score >= 10 ? 'high' : ''
                                  }`}
                                >
                                  {p.score.toFixed(1)}
                                </span>
                                <span className="md-kda-nums">
                                  {p.kills}/<b className="d">{p.deaths}</b>/{p.assists}
                                </span>
                              </div>
                              <div className="md-kda-sub">
                                表现 {p.performanceScore100} · 参团 {(p.killParticipation * 100).toFixed(0)}%
                              </div>
                            </div>

                            {/* Damage & Tanking Bars */}
                            <div className="md-col-bars">
                              <div className="md-bar-row" title={`对英雄伤害 ${p.damageDealt.toLocaleString()} (团队 ${(p.damageShare * 100).toFixed(1)}%)`}>
                                <span className="md-bar-num dmg">{formatNumK(p.damageDealt)}</span>
                                <div className="md-bar-track">
                                  <div className="md-bar-fill dmg" style={{ width: `${dmgPctOfMax}%` }} />
                                </div>
                                <span className="md-bar-pct">{(p.damageShare * 100).toFixed(0)}%</span>
                              </div>
                              <div className="md-bar-row" title={`承受伤害 ${p.damageTaken.toLocaleString()} (团队 ${(p.damageTakenShare * 100).toFixed(1)}%)`}>
                                <span className="md-bar-num tank">{formatNumK(p.damageTaken)}</span>
                                <div className="md-bar-track">
                                  <div className="md-bar-fill tank" style={{ width: `${tankPctOfMax}%` }} />
                                </div>
                                <span className="md-bar-pct">{(p.damageTakenShare * 100).toFixed(0)}%</span>
                              </div>
                            </div>

                            {/* Gold + Items + Augments */}
                            <div className="md-col-gear">
                              <div className="md-items-row">
                                {p.items.slice(0, 6).map((itemId, idx) => (
                                  <img
                                    key={`${p.participantId}-${itemId}-${idx}`}
                                    src={`https://ddragon.leagueoflegends.com/cdn/${version}/img/item/${itemId}.png`}
                                    alt=""
                                    loading="lazy"
                                  />
                                ))}
                                <span className="md-gold-text">{formatNumK(p.goldEarned)}金</span>
                              </div>
                              {p.augments.length > 0 && (
                                <div className="md-augs-row">
                                  <Sparkles size={10} color="#c084fc" />
                                  {p.augments.map((aug) => (
                                    <span key={aug.id} className={`md-aug-chip ${aug.rarity || ''}`}>
                                      {aug.name}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
